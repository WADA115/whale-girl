// MemoryCore 写入管线（write pipeline）：
// 新记忆入库前做相似度仲裁——与已有条目高度相似时，
// 要么视为"同一记忆再确认"（强化 + 抬升重要度，不新增条目），
// 要么视为"模式分离/冲突"（不写入，交调用方处置）。
// Node ESM / 零依赖；store、embedFn、textRouter、logger 全部外部注入。
// 本模块对外绝不抛出异常；任何失败 logger.warn 后降级。

// 参与仲裁的条目类型：只比对"事实类"条目（fact/flashbulb）。
// event（日记原料）不参与——否则从日记抽取的事实会被源日记"确认"掉而永远建不出条目。
const ARBITRATE_KINDS = new Set(['fact', 'flashbulb']);
const CONFIRM_THRESHOLD = 0.85; // 相似度仲裁触发阈值
const SAME_MEMORY_THRESHOLD = 0.95; // 视为同一记忆的更高阈值（或规范化文本相等）

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number(value)));
}

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

function round3(value) {
  return Math.round(Number(value) * 1000) / 1000;
}

// 余弦相似度（本地实现）：兼容 Array 与 Float32Array；长度不等/空向量 → 0。
function cosine(a, b) {
  if (!a || !b || typeof a.length !== 'number' || typeof b.length !== 'number' || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function hasVector(value) {
  return (Array.isArray(value) || value instanceof Float32Array) && value.length > 0;
}

// 规范化文本：小写 + 去掉空白与标点/符号（含中文全角标点），用于"文本几乎相同"判断。
// 注意：必须用 /u 与 \p{}，否则 ASCII 的 \W 会把 CJK 字符全删掉，两条中文永远判为"相同"。
function normalizeText(text) {
  return String(text ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

export function createMemoryWriter({ store, embedFn, textRouter, logger = null } = {}) {
  // textRouter 为本批预留的文本路由入口（后续用于 fact/event 分流），当前不调用。
  void textRouter;

  const warn = (event, error) => {
    try { logger?.warn?.(event, { error: String(error?.message ?? error) }); } catch { /* 日志失败不影响写入 */ }
  };
  const info = (event, fields) => {
    try { logger?.info?.(event, fields); } catch { /* 日志失败不影响写入 */ }
  };

  const canStore = () => Boolean(store && typeof store.all === 'function' && typeof store.add === 'function');

  async function embedOne(text) {
    try {
      if (typeof embedFn !== 'function') return null;
      const rows = await embedFn([String(text ?? '')]);
      const vector = Array.isArray(rows) ? rows[0] : null;
      return hasVector(vector) ? vector : null;
    } catch (error) {
      warn('memory.writer.embed_failed', error);
      return null;
    }
  }

  // 仲裁并写入一条 fact（addFact 与 addExtractedFacts 共用同一套逻辑）。
  async function arbitrateAndWrite(text, { source = '', importance = 5, tags = [], strength = 0.6 } = {}) {
    try {
      const value = String(text ?? '').trim();
      if (!value || !canStore()) return null;
      const now = Date.now();
      const vector = await embedOne(value); // 失败 → 无向量，跳过仲裁照常入库

      // 写入仲裁：只在拿到新向量时进行
      if (vector) {
        let candidates = [];
        try {
          candidates = store.all({ state: 'active', limit: 200 });
        } catch (error) {
          warn('memory.writer.all_failed', error);
          candidates = [];
        }
        let best = null;
        for (const entry of Array.isArray(candidates) ? candidates : []) {
          if (!entry || !ARBITRATE_KINDS.has(String(entry.kind ?? ''))) continue;
          if (!hasVector(entry.embedding)) continue; // 无 embedding 条目不参与仲裁
          const sim = cosine(vector, entry.embedding);
          if (Number.isFinite(sim) && (!best || sim > best.cosine)) {
            best = {
              id: entry.id,
              text: String(entry.text ?? ''),
              importance: Number(entry.importance),
              cosine: sim
            };
          }
        }
        if (best && best.cosine > CONFIRM_THRESHOLD) {
          const sameMemory = best.cosine > SAME_MEMORY_THRESHOLD || normalizeText(best.text) === normalizeText(value);
          if (sameMemory) {
            // 同一记忆再确认：强化强度、刷新召回时间、重要度取两者较大值，不新增条目
            try { store.markRecalled?.(best.id, now); } catch (error) { warn('memory.writer.recall_failed', error); }
            try {
              const oldImportance = Number.isFinite(best.importance) ? best.importance : importance;
              store.update?.(best.id, { importance: Math.max(oldImportance, importance), lastRecalledAt: now });
            } catch (error) {
              warn('memory.writer.confirm_update_failed', error);
            }
            return { action: 'confirm', id: best.id };
          }
          // 模式分离/冲突：不写入，由调用方（lead 的 actor-turn）问主人或记录
          return { action: 'conflict', similar: { id: best.id, text: best.text, cosine: round3(best.cosine) } };
        }
      }

      // 无冲突 → 入库
      const entry = store.add({
        kind: 'fact',
        text: value,
        source: String(source ?? ''),
        importance,
        strength,
        tags: Array.isArray(tags) ? tags : [],
        embedding: vector,
        at: now
      });
      if (!entry) return null;
      // 重要新备忘（importance >= 5）自动排复述日程：1 天后第一次「自然想起」（夜间 job 生成台词）。
      if (Number(entry.importance) >= 5) {
        try { store.scheduleRehearsal?.({ entryId: entry.id, dueAt: now + 1 * 86400e3, intervalDays: 1 }); } catch { /* 排程失败不影响入库 */ }
      }
      info('memory.writer.added', { id: entry.id, text: value.slice(0, 40), source: String(source ?? '') });
      return { action: 'new', id: entry.id };
    } catch (error) {
      warn('memory.writer.write_failed', error);
      return null;
    }
  }

  async function addFact(text, { source = 'owner' } = {}) {
    const s = String(source ?? 'owner').trim() || 'owner';
    const tags = s === 'owner' ? ['self'] : [];
    return arbitrateAndWrite(text, { source: s, importance: 5, tags, strength: 0.6 });
  }

  async function noteFlashbulb({ text, context = '', emotion = 'affection', intensity = 0.7 } = {}) {
    try {
      const value = String(text ?? '').trim();
      if (!value || !canStore()) return null;
      const importance = 7 + 2 * clamp(intensity, 0, 1);
      const emo = String(emotion ?? '').trim().toLowerCase() || 'affection';
      const combined = [value, String(context ?? '').trim()].filter(Boolean).join(' ');
      const embedding = await embedOne(combined); // text+context 一起嵌入
      return store.add({
        kind: 'flashbulb',
        text: value,
        source: 'chat',
        importance: round2(importance),
        strength: 0.8,
        tags: [emo, 'flashbulb'],
        embedding,
        at: Date.now()
      });
    } catch (error) {
      warn('memory.writer.flashbulb_failed', error);
      return null;
    }
  }

  // 记忆再巩固：以新文本重建条目（保留旧条目的 kind/source/tags/importance），
  // 旧条目归档并挂 supersededBy 指向新条目，形成新旧链。
  async function reconsolidate(id, newText) {
    try {
      if (!id || !canStore() || typeof store.get !== 'function') return null;
      const value = String(newText ?? '').trim();
      if (!value) return null;
      const old = store.get(String(id));
      if (!old) return null;
      if (normalizeText(value) === normalizeText(old.text)) return null; // 文本没变，无需再巩固

      let embedding = await embedOne(value);
      if (!embedding && hasVector(old.embedding)) embedding = old.embedding; // 嵌入失败沿用旧向量兜底

      const created = store.add({
        kind: String(old.kind ?? 'fact'),
        text: value,
        source: String(old.source ?? ''),
        at: Date.now(),
        importance: Number.isFinite(Number(old.importance)) ? Number(old.importance) : 5,
        strength: 0.8,
        tags: Array.isArray(old.tags) ? old.tags : [],
        embedding
      });
      if (!created) return null;

      let stamped = created;
      try { stamped = store.update(created.id, { supersedes: String(old.id) }) || created; }
      catch (error) { warn('memory.writer.reconsolidate_stamp_failed', error); }
      try { store.update(String(old.id), { supersededBy: created.id, state: 'archived' }); }
      catch (error) { warn('memory.writer.reconsolidate_archive_failed', error); }
      return stamped;
    } catch (error) {
      warn('memory.writer.reconsolidate_failed', error);
      return null;
    }
  }

  // 批量提取事实（夜间 job 用）：逐条走 addFact 的仲裁逻辑，单条失败不中断。
  async function addExtractedFacts(list) {
    const result = { added: 0, confirmed: 0, conflicts: [] };
    try {
      if (!canStore()) return result;
      const items = Array.isArray(list) ? list : [];
      for (const item of items) {
        try {
          // 兼容两种输入：{ text } 对象或纯字符串（夜间 job 传的是字符串数组）
          const text = (typeof item === 'string' ? item : String(item?.text ?? '')).trim();
          if (!text) continue;
          const outcome = await arbitrateAndWrite(text, { source: 'extracted', importance: 3, tags: [], strength: 0.6 });
          if (!outcome) continue;
          if (outcome.action === 'new') result.added += 1;
          else if (outcome.action === 'confirm') result.confirmed += 1;
          else if (outcome.action === 'conflict') result.conflicts.push({ text, similar: outcome.similar });
        } catch (error) {
          warn('memory.writer.extracted_item_failed', error); // 单条失败不中断
        }
      }
      return result;
    } catch (error) {
      warn('memory.writer.extracted_failed', error);
      return result;
    }
  }

  return { addFact, noteFlashbulb, reconsolidate, addExtractedFacts };
}
