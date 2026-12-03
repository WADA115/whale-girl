import { durationWord } from './time.js';
import { readGroupHistory } from '../runtime/group-history.js';
import { createWriteGate } from '../runtime/write-gate.js';

// P0-3 种子流：唤醒时读未过期夜间种子（readSeeds 已过滤过期），最多注入 2 条；失败静默。
function seedLines(mind) {
  try {
    const list = typeof mind?.readSeeds === 'function' ? mind.readSeeds(Date.now()) : [];
    return (Array.isArray(list) ? list : [])
      .map((seed) => String(seed?.text ?? '').trim())
      .filter(Boolean)
      .slice(0, 2);
  } catch {
    return [];
  }
}

export function createDaydream({
  mind,
  textRouter,
  storyStore = null,
  character = null,
  gateway = null,
  permissions = null,
  config = {},
  liveGroup = null,
  logger = null
}) {
  async function recentMemory() {
    if (!storyStore) return '';
    try {
      const keys = storyStore.listChats();
      if (!keys.length) return '';
      const key = keys[0].replace('_', ':');
      const story = storyStore.read(key, character?.card ?? null);
      return (story.episodes || []).slice(-2).map((item) => item.text).filter(Boolean).join('\n\n');
    } catch {
      return '';
    }
  }

  function groupName(groupId) {
    const key = `group:${groupId}`;
    return liveGroup?.name(key) || '一个群';
  }

  async function candidates() {
    const out = [];
    const owner = String(config?.autonomy?.owner || config?.allow?.private?.[0] || '').trim();
    if (owner) out.push({ label: '他', kind: 'private', id: owner });
    for (const groupId of (config?.character?.privateOnly ? [] : (config?.allow?.groups || []))) {
      let label = liveGroup?.name(`group:${groupId}`) || '';
      if (!label) {
        try { label = (await readGroupHistory({ gateway, groupId })).groupName || ''; } catch { /* best-effort */ }
      }
      out.push({ label: label || '一个群', kind: 'group', id: String(groupId) });
    }
    return out;
  }

  async function run() {
    const state = mind.read();
    const seeds = seedLines(mind);
    const lastContact = Number(state.presence?.lastContactAt) || 0;
    const elapsed = lastContact ? Date.now() - lastContact : NaN;
    const when = durationWord(elapsed);
    const memory = await recentMemory();
    const writeKey = String(config?.allow?.private?.[0] || '').trim();
    const writeGate = createWriteGate({ permissions, key: `private:${writeKey}`, kind: 'private', logger });
    const canWrite = Boolean(writeKey) && writeGate.canUse();
    const canReach = canWrite && Boolean(mind.canReach?.()) && gateway?.ws?.readyState === 1;
    const places = await candidates();
    const reachTool = canReach && places.length ? {
      type: 'function',
      function: {
        name: 'reach_out',
        description: '如果真的想找某个人或某个群说话，就用这个。大多数时候不要用。',
        parameters: {
          type: 'object',
          properties: {
            conversation: { type: 'string', description: '要发去哪里，用下面列出的名字' },
            text: { type: 'string', description: '你想说的话' }
          },
          required: ['conversation', 'text']
        }
      }
    } : null;
    // 发说说不再要临时授权（自己的空间、低风险、每天最多一次），只留每日/6h + 空闲 + QQ 在线闸；reach_out 仍要授权
    const canQzone = Boolean(writeKey) && Boolean(mind.canQzone?.()) && gateway?.ws?.readyState === 1;
    const qzoneTool = canQzone ? {
      type: 'function',
      function: {
        name: 'post_qzone',
        description: '真的想发一条 QQ 动态时使用。可以选择给好友看，或者所有人看。大多数时候不要用。',
        parameters: {
          type: 'object',
          properties: {
            text: { type: 'string', description: '动态内容' },
            visibility: { type: 'string', enum: ['friends', 'all'], description: 'friends 仅好友，all 所有人' }
          },
          required: ['text', 'visibility']
        }
      }
    } : null;
    const tools = [reachTool, qzoneTool].filter(Boolean);

    const system = [
      `你是${character?.card?.name || '她'}。`,
      '',
      '现在没有人说话。',
      when + '。',
      state.presence?.pendingWake ? `你刚从一段黑暗里醒来：${state.presence.pendingWake.word}。` : '',
      seeds.length ? `你睡前想过的：\n${seeds.map((line) => `- ${line}`).join('\n')}` : '',
      '你在这里。',
      '',
      state.now ? `你这边：\n${state.now}` : '',
      state.unfinished ? `没想完的：\n${state.unfinished}` : '',
      state.self ? `你一直带着的问题：\n${state.self.split('\n').slice(-6).join('\n')}` : '',
      state.worldview ? `你见过的：\n${state.worldview}` : '',
      memory ? `你还记得：\n${memory}` : '',
      state.seen ? `他给你看过的：\n${state.seen.slice(-4000)}` : '',
      state.undercurrent ? `你上一次的暗流：\n${state.undercurrent.split('\n').slice(-8).join('\n')}` : '',
      '',
      '你可以继续想，也可以什么都不做。',
      reachTool ? '你现在可以找：' : '',
      ...places.map((place) => `- ${place.label}（${place.kind === 'private' ? '私聊' : '群聊'}）`),
      reachTool ? '如果真的有话说，就用 reach_out；没有就留空。' : '',
      qzoneTool ? '如果想把一句话留在 QQ 动态里，就用 post_qzone，自己选仅好友还是所有人。' : ''
    ].filter(Boolean).join('\n');

    async function execute(name, args = {}) {
      if (name === 'post_qzone') {
        const text = String(args.text ?? '').trim();
        if (!text) return '没写。';
        const visibility = args.visibility === 'all' ? 'all' : 'friends';
        await gateway.sendQzoneMsg({ content: text, ugcRight: visibility === 'all' ? 1 : 4 });
        mind.noteQzone();
        logger?.info('mind.qzone_posted', { visibility, chars: text.length });
        return '发出去了。';
      }
      if (name !== 'reach_out') return '没有这个动作。';
      if (!writeGate.consume('reach_out')) return '没有授权，不能主动找人说。';
      const place = places.find((item) => item.label === String(args.conversation ?? '').trim());
      const text = String(args.text ?? '').trim();
      if (!place) return '没有这个地方。';
      if (!text) return '没说话。';
      await gateway.sendText(place.kind, place.id, text);
      mind.noteReach();
      logger?.info('mind.reached_out', { kind: place.kind, label: place.label, chars: text.length });
      return '发出去了。';
    }

    const request = { system, user: '' };
    const answer = tools.length && textRouter.generateWithTools
      ? await textRouter.generateWithTools({ ...request, tools, execute })
      : await textRouter.generate(request);
    const text = String(answer?.text ?? '').trim();
    if (text) mind.appendUndercurrent(text);
    mind.touchThought();
    logger?.info('mind.daydream', { chars: text.length, reach: Boolean(reachTool), qzone: Boolean(qzoneTool) });
    return { text, state: mind.read() };
  }

  let timer = null;
  function start({ intervalMs = 2 * 60 * 60 * 1000, idleMs = 2 * 60 * 60 * 1000 } = {}) {
    if (timer) return;
    timer = setInterval(async () => {
      try {
        const state = mind.read();
        const last = Number(state.presence?.lastContactAt || state.presence?.createdAt) || 0;
        if (!last || Date.now() - last < idleMs) return;
        await run();
      } catch (error) {
        logger?.warn('mind.daydream_failed', { error: String(error?.message ?? error) });
      }
    }, intervalMs);
    timer.unref?.();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { run, start, stop };
}
