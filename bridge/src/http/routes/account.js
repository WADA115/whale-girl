import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../../config.js';
import { createMemoryStore } from '../../memory/store.js';
import { createMoodEngine } from '../../persona/mood.js';
import { createAttitudeStore } from '../../persona/attitude.js';
import { createTraitEngine } from '../../persona/traits.js';
import { personaFromText, personaPrompt, personaChatPrompt } from '../persona.js';
import { getPetEmotionHub } from '../../character/pet-emotion.js';

// 人格面板数据源：优先复用 app.js 里的常驻引擎（ctx.moodEngine 等），
// 没有（独立测试/降级）就按请求临时开（文件相同，读写一致）。
function personaCore(ctx) {
  if (ctx.moodEngine && ctx.traitEngine) {
    return { mood: ctx.moodEngine, traits: ctx.traitEngine, attitude: ctx.attitudeStore || null };
  }
  const dir = path.join(String(ctx.root || ROOT), 'state', 'persona');
  return {
    mood: createMoodEngine({ file: path.join(dir, 'mood.json'), logger: ctx.logger }),
    traits: createTraitEngine({ file: path.join(dir, 'traits.json'), logger: ctx.logger }),
    attitude: createAttitudeStore({ file: path.join(dir, 'attitude.json'), logger: ctx.logger })
  };
}

// 记忆中枢面板数据源：优先复用 app.js 里的常驻 store（ctx.memoryStore），
// 没有（如独立测试/降级场景）就按面板请求临时开一个连接（busy_timeout 兜底并发）。
function memoryCoreStore(ctx) {
  if (ctx.memoryStore) return { store: ctx.memoryStore, close: null };
  const store = createMemoryStore({
    file: path.join(String(ctx.root || ROOT), 'state', 'memory', 'memory.db'),
    logger: ctx.logger
  });
  return { store, close: () => store.close() };
}

// 给面板的精简条目：去掉 embedding 等重字段，只留展示/操作需要的。
function shapeMemoryEntry(entry) {
  return {
    id: entry?.id ?? '',
    kind: entry?.kind ?? '',
    text: entry?.text ?? '',
    source: entry?.source ?? '',
    importance: entry?.importance ?? 0,
    strength: entry?.strength ?? 0,
    stage: entry?.stage ?? '',
    tags: Array.isArray(entry?.tags) ? entry.tags : [],
    at: entry?.at ?? 0,
    state: entry?.state ?? 'active'
  };
}

export function handleAccountRoutes({ ctx, req, res, json, readBody, pathname }) {
  const { logger } = ctx;
    if (req.url === '/api/milestones' && req.method === 'GET') {
      json(res, 200, { ok: true, entries: (ctx.milestones?.list?.() ?? []).slice(-30).reverse() });
    return true;
    }
    if (req.url === '/api/milestones/delete' && req.method === 'POST') {
      readBody(req).then((body) => {
        const ok = ctx.milestones?.remove?.(Number(body?.at)) ?? false;
        json(res, ok ? 200 : 404, { ok });
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (req.url === '/api/diary' && req.method === 'GET') {
      json(res, 200, { ok: true, entries: (ctx.diary?.list?.() ?? []).slice(-20).reverse() });
    return true;
    }
    if (req.url === '/api/diary/delete' && req.method === 'POST') {
      readBody(req).then((body) => {
        const ok = ctx.diary?.remove?.(Number(body?.at)) ?? false;
        json(res, ok ? 200 : 404, { ok });
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (req.url === '/api/social' && req.method === 'GET') {
      json(res, 200, { ok: true, people: ctx.socialGraph?.list?.() ?? [] });
    return true;
    }
    if (req.url === '/api/avatar-state' && req.method === 'GET') {
      const latest = (text) => {
        const source = String(text || '').trim();
        if (!source) return '';
        const chunks = source.split(/---+/).filter((x) => x.trim());
        const last = (chunks[chunks.length - 1] || source).trim();
        return last.slice(-260);
      };
      const mind = ctx.mind?.read?.() ?? {};
      const self = ctx.selfModel?.snapshot?.() ?? {};
      const people = ctx.socialGraph?.list?.() ?? [];
      const owner = people.find((person) => person.kind === 'owner')
        || people.slice().sort((a, b) => Number(b.directCount || 0) - Number(a.directCount || 0))[0]
        || null;
      const concerns = Array.isArray(self.concerns)
        ? self.concerns.filter((item) => Number(item.effectiveHeat || 0) >= 0.12).map((item) => item.text)
        : [];
      const text = [
        latest(mind.now),
        latest(mind.undercurrent),
        latest(mind.unfinished),
        latest(mind.held),
        ...concerns
      ].join('；');
      let emotion = 'calm';
      let intensity = 0;
      const set = (name, value) => { if (value > intensity) { emotion = name; intensity = value; } };
      const has = (pattern) => pattern.test(text);
      if (has(/不安|担心|害怕|失去|离开|焦虑/)) set('anxious', 0.72);
      if (has(/生气|烦|讨厌|愤怒|滚|闭嘴/)) set('angry', 0.78);
      if (has(/难过|哭|委屈|受伤|累/)) set('sad', 0.70);
      if (has(/喜欢|想他|亲近|温柔|爱他|抱抱/)) set('affection', 0.66);
      const affinity = owner ? Number(owner.affinity || 0) : 0;
      const trust = owner ? Number(owner.trust || 0) : 0;
      if (!intensity && affinity >= 65) set('affection', 0.35);
      // Fresh conversation emotion (from incoming messages and sent replies)
      // overrides the slow mind-text derivation while it is recent.
      const pet = getPetEmotionHub()?.current?.();
      let emotionSource = 'mind';
      if (pet && pet.emotion && Date.now() - (Number(pet.at) || 0) < 20 * 60 * 1000) {
        emotion = pet.emotion;
        intensity = Math.min(1, Number(pet.intensity) || 0);
        emotionSource = 'conversation';
      }
      const gesture = emotion === 'affection' && intensity >= 0.55 ? 'raised_hand' : '';
      json(res, 200, {
        ok: true,
        emotion,
        intensity: Math.round(Math.min(1, intensity) * 100) / 100,
        gesture,
        source: emotionSource,
        affinity: Math.round((affinity > 1.5 ? affinity / 100 : affinity) * 100) / 100,
        trust: Math.round((trust > 1.5 ? trust / 100 : trust) * 100) / 100,
        updatedAt: Date.now()
      });
    return true;
    }
    if (req.url === '/api/memory/contacts' && req.method === 'GET') {
      json(res, 200, { ok: true, contacts: ctx.contacts?.list?.() ?? [] });
    return true;
    }
    if (req.url === '/api/memory/forget' && req.method === 'POST') {
      readBody(req).then((body) => {
        const ok = ctx.contacts?.forget?.({ id: String(body?.id || ''), text: String(body?.text || '') }) ?? false;
        json(res, ok ? 200 : 404, { ok });
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (req.url === '/api/permissions' && req.method === 'GET') {
      const pending = ctx.permissions?.pending?.() ?? [];
      const active = ctx.permissions?.active?.() ?? [];
      json(res, 200, { ok: true, pending, active });
    return true;
    }
    if (req.url === '/api/permissions/action' && req.method === 'POST') {
      readBody(req).then((body) => {
        const action = String(body?.action || '');
        const id = String(body?.id || '');
        let item = null;
        if (action === 'approve' || action === 'deny') item = ctx.permissions?.decide?.(id, action === 'approve');
        else if (action === 'revoke') item = ctx.permissions?.decide?.(id, false);
        else if (action === 'adjust') item = ctx.permissions?.adjust?.(id, {
          addMinutes: Number(body?.addMinutes) || 0,
          setMinutes: Number(body?.setMinutes) || 0,
          exclude: Array.isArray(body?.exclude) ? body.exclude : []
        });
        if (!item) return json(res, 404, { error: 'no such permission' });
        json(res, 200, { ok: true, item });
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
  if (pathname === '/api/persona/draft' && req.method === 'POST') {
      readBody(req).then(async (body) => {
        if (!ctx.textRouter) return json(res, 503, { error: 'text model unavailable' });
        const brief = String(body?.brief ?? '').trim();
        if (!brief) return json(res, 400, { error: 'brief required' });
        try {
          const result = await ctx.textRouter.generate(personaPrompt(brief));
          const card = personaFromText(result.text, ctx.character?.card);
          logger.info('persona.drafted', { provider: result.provider });
          return json(res, 200, { ok: true, card });
        } catch (error) {
          logger.warn('persona.draft_failed', { error: String(error?.message ?? error) });
          return json(res, 502, { error: String(error?.message ?? error) });
        }
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (pathname === '/api/persona/refine' && req.method === 'POST') {
      readBody(req).then(async (body) => {
        if (!ctx.textRouter) return json(res, 503, { error: 'text model unavailable' });
        const instruction = String(body?.instruction ?? '').trim();
        if (!instruction) return json(res, 400, { error: 'instruction required' });
        const current = body?.card && typeof body.card === 'object' ? body.card : ctx.character?.card;
        if (!current) return json(res, 409, { error: 'character unavailable' });
        try {
          const result = await ctx.textRouter.generate(personaPrompt('', current, instruction));
          const card = personaFromText(result.text, current);
          logger.info('persona.refined', { provider: result.provider });
          return json(res, 200, { ok: true, card });
        } catch (error) {
          logger.warn('persona.refine_failed', { error: String(error?.message ?? error) });
          return json(res, 502, { error: String(error?.message ?? error) });
        }
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (pathname === '/api/persona/chat' && req.method === 'POST') {
      readBody(req).then(async (body) => {
        if (!ctx.textRouter) return json(res, 503, { error: 'text model unavailable' });
        const message = String(body?.message ?? '').trim();
        if (!message) return json(res, 400, { error: 'message required' });
        const current = body?.card && typeof body.card === 'object' ? body.card : ctx.character?.card;
        const history = Array.isArray(body?.history) ? body.history : [];
        try {
          const result = await ctx.textRouter.generate(personaChatPrompt({ history, message, current }));
          const raw = String(result?.text || '').trim();
          let card = null;
          if (raw.includes('{')) {
            try { card = personaFromText(raw, current); } catch { card = null; }
          }
          logger.info('persona.chatted', { provider: result.provider, card: Boolean(card) });
          return json(res, 200, { ok: true, reply: card ? '写好了，看看像不像。' : raw, card });
        } catch (error) {
          logger.warn('persona.chat_failed', { error: String(error?.message ?? error) });
          return json(res, 502, { error: String(error?.message ?? error) });
        }
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (req.url === '/api/character' && req.method === 'GET') {
      json(res, 200, { ok: true, card: ctx.character?.card ?? null });
    return true;
    }
    if (req.url === '/api/character' && req.method === 'POST') {
      readBody(req).then((body) => {
        if (!ctx.character) return json(res, 409, { error: 'character disabled' });
        const input = body?.card ?? body ?? {};
        const text = (value, max) => String(value ?? '').trim().slice(0, max);
        const list = (value, max) => (Array.isArray(value) ? value : String(value ?? '').split('\n'))
          .map((x) => String(x).trim()).filter(Boolean).slice(0, max);
        const card = {
          ...ctx.character.card,
          name: text(input.name, 40),
          identity: text(input.identity, 1200),
          drive: text(input.drive, 1200),
          voice: list(input.voice, 12),
          world: list(input.world, 20),
          boundaries: list(input.boundaries, 12),
          views: list(input.views, 12),
          taste: list(input.taste, 12),
          line: list(input.line, 12),
          selfImage: text(input.selfImage, 600),
          avatarImage: text(input.avatarImage, 1000),
          avatarCredit: text(input.avatarCredit, 600),
          examples: list(input.examples, 20)
        };
        if (!card.name) return json(res, 400, { error: 'name required' });
        if (ctx.character.cardFile && fs.existsSync(ctx.character.cardFile)) fs.copyFileSync(ctx.character.cardFile, `${ctx.character.cardFile}.bak`);
        if (ctx.character.cardFile) fs.writeFileSync(ctx.character.cardFile, JSON.stringify(card, null, 2) + '\n', 'utf8');
        ctx.character.card = card;
        try { ctx.mind?.syncCard?.(card); } catch { /* best-effort */ }
        logger.info('character.card_updated', { file: ctx.character.cardFile });
        return json(res, 200, { ok: true, card });
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (req.url === '/api/memory-core' && req.method === 'GET') {
      const { store, close } = memoryCoreStore(ctx);
      try {
        const entries = (store.list?.({ state: 'active', limit: 200 }) ?? []).map(shapeMemoryEntry);
        const archived = (store.list?.({ state: 'archived', limit: 100 }) ?? []).map(shapeMemoryEntry);
        const loops = store.listLoops?.('open', 100) ?? [];
        const stages = store.listStages?.() ?? [];
        json(res, 200, { ok: true, entries, archived, loops, stages });
      } finally {
        close?.();
      }
    return true;
    }
    if (req.url === '/api/memory-core/action' && req.method === 'POST') {
      readBody(req).then((body) => {
        const action = String(body?.action || '');
        const id = String(body?.id || '');
        if (!['restore', 'forget', 'edit', 'boost', 'closeLoop'].includes(action)) {
          return json(res, 400, { error: 'unknown action' });
        }
        if (!id) return json(res, 404, { error: 'no such item' });
        const { store, close } = memoryCoreStore(ctx);
        try {
          let item = null;
          if (action === 'restore') item = store.restore?.(id) ?? null;
          else if (action === 'forget') item = store.archive?.(id) ?? null;
          else if (action === 'edit') {
            const text = String(body?.text ?? '').trim();
            if (!text) return json(res, 400, { error: 'text required' });
            item = store.update?.(id, { text }) ?? null;
          } else if (action === 'boost') {
            const current = store.get?.(id) ?? null;
            if (current) {
              const importance = Math.min(10, Math.round(((Number(current.importance) || 0) + 2) * 10) / 10);
              item = store.update?.(id, { importance }) ?? null;
            }
          } else if (action === 'closeLoop') item = store.closeLoop?.(id) ?? null;
          if (!item) return json(res, 404, { error: 'no such item' });
          json(res, 200, { ok: true, item: action === 'closeLoop' ? item : shapeMemoryEntry(item) });
        } finally {
          close?.();
        }
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (req.url === '/api/persona-core' && req.method === 'GET') {
      const { mood, traits, attitude } = personaCore(ctx);
      try {
        json(res, 200, {
          ok: true,
          mood: mood?.get?.() ?? null,
          traits: traits?.get?.() ?? null,
          active: traits?.active?.() ?? [],
          attitude: attitude?.snapshot?.() ?? {}
        });
      } catch (error) {
        json(res, 500, { error: String(error?.message ?? error) });
      }
    return true;
    }
    if (req.url === '/api/persona-core/action' && req.method === 'POST') {
      readBody(req).then((body) => {
        const action = String(body?.action || '');
        const { mood } = personaCore(ctx);
        if (action === 'resetMood') {
          try { mood?.reset?.(); } catch { /* 失败也返回当前状态 */ }
          return json(res, 200, { ok: true, mood: mood?.get?.() ?? null });
        }
        return json(res, 400, { error: 'unknown action' });
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (req.url === '/api/text-metrics' && req.method === 'GET') {
      const report = (() => { try { return ctx.textMetrics?.describe?.() ?? ''; } catch { return ''; } })();
      const snap = (() => { try { return ctx.textMetrics?.snapshot?.() ?? {}; } catch { return {}; } })();
      const rolls = Array.isArray(snap.rolls) ? snap.rolls : [];
      const samples = rolls.slice(-8).map((r) => r?.stats?.text).filter(Boolean);
      // ai-flavor 模块是 wave1 新文件：动态 import 兜底（未落地时返回空打分列表）
      import('../../core/ai-flavor.js')
        .then(({ aiFlavorScore }) => {
          const flavor = samples.map((t) => ({ text: String(t).slice(0, 40), score: aiFlavorScore(String(t)) }));
          return json(res, 200, { ok: true, report, flavor });
        })
        .catch(() => json(res, 200, { ok: true, report, flavor: [] }));
    return true;
    }
    if (req.url === '/api/consciousness' && req.method === 'GET') {
      // 意识指标看板（Butlin 2023 指标属性，docs/consciousness-research.md §2）：
      // 静态装配进度表——done=已落地、partial=有雏形、todo=路线图 P1/P2 待做。
      const indicators = [
        { id: 'GWT-1', name: '模块并行', status: 'done', note: '记忆/情绪/特质/元认知/自我模型独立模块' },
        { id: 'GWT-2', name: '容量瓶颈+选择性注意', status: 'done', note: 'current-state 合成层 ≤600 字按优先级截断' },
        { id: 'GWT-3', name: '全局广播', status: 'done', note: '合成层把各模块状态在状态处交汇一次（P0-1）' },
        { id: 'GWT-4', name: '状态写回', status: 'partial', note: '强烈情绪写回 mind 快照；模块间事件订阅待 P2-1' },
        { id: 'HOT-1', name: '高阶监测', status: 'done', note: 'self-review 发前自审 + metacognition corrections' },
        { id: 'HOT-2', name: '元认知校准', status: 'partial', note: '检索置信档位已上；校准账本 wave1-cal 落地中' },
        { id: 'HOT-3', name: '信念随监测更新', status: 'partial', note: '被纠正处降置信钩子待接线' },
        { id: 'HOT-4', name: '模型层元表征', status: 'todo', note: '无训练约束，不硬凑（文档边界陈述）' },
        { id: 'PP-1', name: '预测加工', status: 'todo', note: '预期-实际预测误差待 P2-2' },
        { id: 'AST-1', name: '注意图式', status: 'todo', note: '结构化注意状态待 P1-5' },
        { id: 'AE-1', name: '主动行为', status: 'partial', note: '夜间思绪漫游+种子消费已上；因果模型待 P1-4' },
        { id: 'AE-2', name: '输出-输入因果模型', status: 'todo', note: 'P1-4' },
        { id: 'E-1', name: '自我模型连续性', status: 'done', note: '记忆/自我叙事/月度演化闭环' },
        { id: 'U-1', name: '统一性（时间连续自我）', status: 'partial', note: '情绪因果+牵挂+月度侧写；仲裁待 P1-1' }
      ];
      json(res, 200, { ok: true, indicators });
    return true;
    }
  return false;
}
