import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from '../runtime/atomic.js';

function dayKey() {
  return new Date().toLocaleDateString('sv-SE');
}

const BANNED_TYPE = /动画|番剧|电影|纪录片|电视剧|综艺|影视|国创|少儿|预告|短片|娱乐|人文历史/;
const COMMENTARY = /解说|吐槽|评论|盘点|影评|分析|科普|杂谈|讲解/;
const BANNED_WORD = /明星|艺人|偶像|饭圈|八卦|娱乐|绯闻|塌房|恋情|官宣|短剧|漫剧|电影|动画|纪录片|预告/;

export function blockedItem(item, { allowCommentary = true } = {}) {
  const title = String(item?.title ?? '');
  const tname = String(item?.tname ?? '');
  const tags = String(item?.tags ?? '');
  const commentary = allowCommentary && COMMENTARY.test(title);
  if (BANNED_WORD.test(title) && !commentary) return true;
  if (BANNED_WORD.test(tags) && !commentary) return true;
  if (BANNED_TYPE.test(tname) && !commentary) return true;
  if (BANNED_TYPE.test(title) && !commentary) return true;
  if (title.length < 4) return true;
  return false;
}

export function createAutonomy({
  config, bili, gateway, logger = null, stateFile,
  textRouter = null, getCharacter = null, getCorpus = null, getStyle = null,
  getSelfModel = null, getActivity = null, getMemoryItem = null,
  onSent = null
}) {
  let state = { day: dayKey(), count: 0, seen: {}, discoveries: [], lastSentAt: 0 };
  const lastActivity = new Map();
  try {
    if (stateFile && fs.existsSync(stateFile)) {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (parsed && typeof parsed === 'object') state = { ...state, ...parsed };
    }
  } catch (error) {
    logger?.warn('autonomy.load_failed', { error: String(error?.message ?? error) });
  }

  let saveTimer = null;
  let activityTickAt = 0;

  function saveNow() {
    if (!stateFile) return;
    try {
      atomicWriteJson(stateFile, state);
    } catch (error) {
      logger?.warn('autonomy.save_failed', { error: String(error?.message ?? error) });
    }
  }

  function save() {
    if (!stateFile || saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 500);
    saveTimer.unref?.();
  }

  function touch(key, at = Date.now()) {
    lastActivity.set(key, at);
    // 主动消息回复率：上一条主动消息 1 小时内被主人发消息 = 算被回应，清零连败。
    if (state.proactive && !state.proactive.replied && at - Number(state.proactive.sentAt || 0) < 60 * 60 * 1000) {
      state.proactive = { ...state.proactive, replied: true, streak: 0 };
      save();
      logger?.info('autonomy.proactive_replied', {});
    }
  }

  function quiet() {
    const hour = new Date().getHours();
    return hour >= Number(config.quietStart ?? 0) && hour < Number(config.quietEnd ?? 8);
  }

  async function collect() {
    if (!config.enabled) return [];
    const found = [];
    // 记忆连续性优先（On Being Remembered）：主人说过/值得记住的事，是主动消息的第一素材（"你上次说X，后来呢"）。
    if (config.sources?.memory !== false && typeof getMemoryItem === 'function') {
      try {
        const item = await getMemoryItem();
        if (item?.text) {
          found.push({
            id: `memory:${item.at}`,
            source: 'memory',
            title: String(item.text).slice(0, 200),
            url: '',
            owner: 'memory'
          });
        }
      } catch (error) {
        logger?.warn('autonomy.memory_failed', { error: String(error?.message ?? error) });
      }
    }
    if (config.sources?.bilibili === true && bili?.popular) {
      try {
        const list = await bili.popular(Number(config.maxItems) || 5);
        for (const item of list) {
          if (blockedItem(item, config)) continue;
          found.push({
            id: `bili:${item.bvid}`,
            source: 'bilibili',
            title: item.title,
            url: `https://www.bilibili.com/video/${item.bvid}`,
            owner: item.owner
          });
        }
      } catch (error) {
        logger?.warn('autonomy.bilibili_failed', { error: String(error?.message ?? error) });
      }
    }
    if (config.sources?.bilibiliSearch !== false && bili?.search) {
      const keywords = Array.isArray(config.keywords) ? config.keywords : [];
      for (const keyword of keywords.slice(0, 8)) {
        try {
          const list = await bili.search(keyword, 2);
          for (const item of list) {
            if (blockedItem(item, config)) continue;
            found.push({
              id: `bili:${item.bvid}`,
              source: 'bilibili-search',
              title: item.title,
              url: `https://www.bilibili.com/video/${item.bvid}`,
              owner: item.owner,
              keyword
            });
          }
        } catch (error) {
          logger?.warn('autonomy.search_failed', { keyword, error: String(error?.message ?? error) });
        }
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
    }
    if (config.sources?.qzone === true) {
      try {
        const result = await gateway.getQzoneFeeds({ count: Number(config.maxItems) || 5 });
        const feeds = result?.feeds ?? result?.data?.feeds ?? [];
        for (const item of feeds) {
          const content = String(item.content ?? '').slice(0, 120);
          if (blockedItem({ title: content }, config)) continue;
          found.push({
            id: `qzone:${item.tid}`,
            source: 'qzone',
            title: content,
            url: '',
            owner: item.nickname
          });
        }
      } catch (error) {
        logger?.warn('autonomy.qzone_failed', { error: String(error?.message ?? error) });
      }
    }
    if (config.sources?.selfConcerns !== false && typeof getSelfModel === 'function') {
      try {
        const model = getSelfModel?.();
        const owner = String(config.owner || '').trim();
        const snap = model?.snapshot?.() || {};
        const hot = model?.hotConcerns?.({ key: owner ? `private:${owner}` : '', limit: 4 }) || [];
        const threads = (hot.length ? hot : [...(snap.concerns || []), ...(snap.tensions || [])])
          .filter((item) => item?.text)
          .slice(-6);
        threads.forEach((item) => {
          found.push({
            id: `self:${item.id || String(item.text).slice(0, 60)}`,
            source: 'self',
            title: String(item.text).slice(0, 200),
            url: '',
            owner: 'self'
          });
        });
      } catch (error) {
        logger?.warn('autonomy.self_model_failed', { error: String(error?.message ?? error) });
      }
    }
    const fresh = found.filter((x) => x.id && !state.seen[x.id]);
    for (const item of fresh) state.seen[item.id] = Date.now();
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    state.seen = Object.fromEntries(Object.entries(state.seen)
      .filter(([, at]) => Number(at) >= cutoff)
      .sort((a, b) => Number(a[1]) - Number(b[1]))
      .slice(-500));
    if (fresh.length) {
      state.discoveries = [...fresh, ...state.discoveries].slice(0, 30);
      save();
      logger?.info('autonomy.discovered', { count: fresh.length });
    }
    return fresh;
  }

  function canNotify(owner, now) {
    if (!config.notifyOwner) return false;
    if (!owner) return false;
    if (quiet()) return false;
    if (state.day !== dayKey()) {
      state = { ...state, day: dayKey(), count: 0 };
    }
    if (state.count >= Number(config.maxPerDay || 1)) return false;
    if (now - Number(state.lastSentAt || 0) < Number(config.minGapMinutes || 360) * 60_000) return false;
    const last = Number(lastActivity.get(`private:${owner}`) || 0);
    if (now - last < Number(config.minIdleMinutes || 360) * 60_000) return false;
    // Don't send a message into an empty chair. "idle" here means no keyboard
    // or mouse input, not "hasn't messaged her".
    try {
      const snap = getActivity?.()?.current?.() || null;
      if (snap) {
        const idle = Number(snap.idleSeconds || 0) + Math.max(0, now - Number(snap.at || now)) / 1000;
        // 打断成本门（干预时机第一性规则）：主人正在用电脑（键鼠 60 秒内有动作）时绝不主动发。
        if (idle < 60) {
          logger?.info('autonomy.deferred_active', { idleSeconds: Math.floor(idle) });
          return false;
        }
        if (idle > 20 * 60) {
          logger?.info('autonomy.deferred_away', { minutes: Math.floor(idle / 60) });
          return false;
        }
      }
    } catch { /* activity is optional */ }
    // 质量退避：连续 2 条主动消息没被回应 → 停发，直到主人下次说话（touch 会清零连败）。
    const pro = state.proactive || {};
    if (pro.sentAt && !pro.replied && Number(pro.streak || 0) >= 2) {
      logger?.info('autonomy.deferred_unreplied', { streak: pro.streak });
      return false;
    }
    return true;
  }

  async function compose(item, owner) {
    if (!textRouter?.generate) return '';

    try {
      const card = getCharacter?.()?.card || null;
      const name = card?.name || '鱼鱼';
      const selfThread = item.source === 'self';
      const memoryThread = item.source === 'memory';
      const corpus = (selfThread || memoryThread) ? '' : (getCorpus?.()?.describe?.(`${item.title} ${item.keyword || ''}`, 4) || '');
      const style = getStyle?.()?.describe?.(`private:${owner}`) || '';
      const activityText = getActivity?.()?.describe?.() || '';
      const system = memoryThread
        ? [
          `你是${name}。你记起主人说过的一件事，想主动问一句进展或者关心一下。`,
          String(card?.identity || '').slice(0, 500),
          '用他自己的原话接，别像汇报、别总结、别客服腔。',
          '一句就够，可以短、可以只是问一句"后来呢"；细节记不清就只问，不要编。',
          activityText ? `你留意到：${activityText}。不要直接汇报你看到了什么；他在忙就短一点。` : '',
          style
        ].filter(Boolean).join('\n')
        : selfThread
        ? [
          `你是${name}。你心里有件还放不下的事，想给主人发一句。`,
          String(card?.identity || '').slice(0, 500),
          '不是提醒，不是汇报，不要总结，不要客服腔，不要贴链接。',
          '一句就够，可以犹豫、可以嘴硬、可以只是提一下；不想说就不发。',
          activityText ? `你留意到：${activityText}。不要直接汇报你看到了什么；他在忙就短一点。` : '',
          style
        ].filter(Boolean).join('\n')
        : [
          `你是${name}。你自己刷 B站时看到一条东西，想给主人发一句。`,
          String(card?.identity || '').slice(0, 500),
          '不是推荐语，不要列目录，不要总结，不要客服腔，不要贴链接。',
          '一句就够，可以短、可以只吐一个反应、可以带情绪；不想说就不发。',
          activityText ? `你留意到：${activityText}。不要直接汇报你看到了什么；他在忙就短一点。` : '',
          corpus,
          style
        ].filter(Boolean).join('\n');
      const user = memoryThread
        ? `你记起的事：${String(item.title || '').slice(0, 200)}\n给主人发一句。`
        : selfThread
        ? `你心里的事：${String(item.title || '').slice(0, 200)}\n给主人发一句。`
        : `标题：${String(item.title || '').slice(0, 200)}${item.keyword ? `\n关键词：${item.keyword}` : ''}${item.source ? `\n来源：${item.source}` : ''}\n给主人发一句。`;
      // DeepSeek reasoning models consume tokens before producing the answer;
      // 90 was too low and caused an empty-content fallback to raw title+link.
      const generated = await textRouter.generate({ system, user, maxTokens: 600, temperature: 0.75 });
      const line = String(generated?.text || '').trim().split('\n')[0].slice(0, 80);
      if (!line) return '';
      logger?.info('autonomy.voiced', { id: item.id, chars: line.length });
      return line;
    } catch (error) {
      logger?.warn('autonomy.voice_failed', { error: String(error?.message ?? error) });
      return '';
    }
  }

  function onActivity(next, previous) {
    if (!config.enabled || !config.notifyOwner) return;
    if (!next || !previous) return;
    const idle = Number(next.idleSeconds || 0);
    if (idle > 20 * 60) return;
    const changed = String(next.process || '') !== String(previous.process || '')
      || String(next.title || '') !== String(previous.title || '');
    const returned = Number(previous.idleSeconds || 0) >= 10 * 60 && idle < 60;
    if (!changed && !returned) return;
    const now = Date.now();
    if (now - activityTickAt < 10 * 60_000) return;
    activityTickAt = now;
    logger?.info('autonomy.activity_tick', {
      process: String(next.process || '').slice(0, 40),
      returned
    });
    tick({ trigger: 'activity' }).catch((error) => {
      logger?.warn('autonomy.activity_tick_failed', { error: String(error?.message ?? error) });
    });
  }

  async function tick(options = {}) {
    if (!config.enabled) return [];
    const force = options.force === true;
    const owner = String(config.owner || '').trim();
    const now = Date.now();
    // Only ever speak into the owner's private chat.
    if (!owner || !config.notifyOwner) return [];
    // Gate first; collecting does network calls and should not happen for a
    // notification that cannot be sent anyway.
    if (!force && !canNotify(owner, now)) return [];
    // 网关不可达（OneBot 断连）时直接跳过本轮，别白烧一次 LLM。
    // 没有 ws 句柄的 gateway（如测试 mock / 非 OneBot 实现）视为可用，行为与改动前一致。
    const hasWsState = gateway != null && gateway.ws !== undefined;
    const qqUp = hasWsState ? Boolean(gateway.selfId && gateway.ws?.readyState === 1) : true;
    if (!force && !qqUp) {
      if (!state.skippedOfflineAt) {
        state.skippedOfflineAt = now;
        save();
        logger?.info('autonomy.skipped_offline', {});
      }
      return [];
    }
    if (qqUp && state.skippedOfflineAt) {
      state.skippedOfflineAt = 0;
      save();
    }
    const fresh = await collect();
    const item = fresh[0] || (force ? (state.discoveries || [])[0] : null);
    if (!item) return [];
    const text = await compose(item, owner);
    if (!text) {
      logger?.info('autonomy.skipped_empty', { id: item.id });
      return [];
    }
    try {
      await gateway.sendText('private', owner, text);
      state.count += 1;
      state.lastSentAt = now;
      state.failStreak = 0;
      // 主动消息回复率统计：记录本次发送，等 touch() 判定是否被回应。
      state.proactive = { sentAt: now, replied: false, streak: (Number(state.proactive?.streak || 0)) + 1 };
      save();
      if (item.source === 'self') {
        try { getSelfModel?.()?.markConcernRaised?.(String(item.id || '').replace(/^self:/, '') || item.title); } catch { /* best-effort */ }
      }
      try { onSent?.({ owner, text, item }); } catch { /* best-effort */ }
      logger?.info('autonomy.notified', { id: item.id, owner, chars: text.length });
    } catch (error) {
      // 失败也计入节流：lastSentAt 顶到 now，复用 minGapMinutes 门做退避，
      // 否则 OneBot 不可达时每个 tick 都会白烧一次 LLM 再失败。
      state.failStreak = (Number(state.failStreak) || 0) + 1;
      state.lastSentAt = now;
      save();
      logger?.warn('autonomy.notify_failed', { error: String(error?.message ?? error), failStreak: state.failStreak });
    }
    return fresh;
  }

  function start() {
    const timer = setInterval(tick, Number(config.intervalMs || 1_800_000));
    timer.unref?.();
    return () => clearInterval(timer);
  }

  function status() {
    return {
      enabled: Boolean(config.enabled),
      notifyOwner: Boolean(config.notifyOwner),
      discoveries: state.discoveries.slice(0, 10),
      countToday: state.count,
      lastSentAt: state.lastSentAt,
      proactive: state.proactive || null
    };
  }

  return { start, tick, touch, collect, status, onActivity };
}
