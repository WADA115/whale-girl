// MemoryCore 统一检索层（unified retrieval layer）
// Node ESM / 零依赖。store、embedFn、getMood、getTraits 全部由外部注入；
// 任何外部依赖失败都会降级（embedFn 失败 → 词汇兜底；markRecalled 失败 → 跳过），
// 本模块对外绝不抛出异常。
//
// 评分公式（相关度为主因子，其余为乘性调节）：
//   score = relevance × recency × importance × mood × selfRef × traits
// - relevance：查询向量与条目 embedding 的 cosine；条目缺 embedding 或 embedFn
//   不可用时退化为 tokensOf 词汇重合（重合 token 数 / min(查询 token 数, 条目 token 数)）。
// - recency：exp(-(now - at) / τ)，τ = 30 天基线，截断到 ≤1（防时钟偏差放大）。
// - importance：clamp(importance / 10, 0.05, 1)，缺失时取中性 0.5。
// - mood：getMood() 的 emotion 命中条目 tags → ×1.3；查询文本命中五类情绪
//   关键词且条目 tags 含对应情绪 → ×1.25（两者可叠加）。
// - selfRef：selfRefBoost 为真且条目 source 含 'owner' 或 tags 含 'self' → ×1.2。
// - traits：traitFactor(traits, entry) 只读六维 baseline，特质谓词命中条目时乘
//   对应系数（单系数与最终乘积都 clamp [0.7, 1.5]）；getTraits 缺失/失败时恒为 1。
// top score < 0.35（或没有任何结果）→ lowConfidence = true。
// 每个结果附带 confidence 字段：按归一化 score 分三档
// （记得清楚/记得不太清/可能记混了），档位阈值见 CONFIDENCE_TIERS。

const TAU_MS = 30 * 86400e3; // recency 时间常数：30 天基线
const LOW_CONFIDENCE_SCORE = 0.35; // 低置信阈值（集成时可调）
const MOOD_BOOST = 1.3; // 当前情绪命中条目 tags
const QUERY_EMOTION_BOOST = 1.25; // 查询文本情绪关键词命中条目 tags
const SELF_REF_BOOST = 1.2; // 自我参照加权
const TRAIT_FACTOR_MIN = 0.7; // 特质系数下界（P0-5）
const TRAIT_FACTOR_MAX = 1.5; // 特质系数上界（P0-5）
const IMPORTANCE_MIN = 0.05;
const IMPORTANCE_MAX = 1;
const DEFAULT_IMPORTANCE = 0.5; // importance 缺失时的中性值（对应 importance=5）

// ---- P0-2：条目级检索置信档位（HOT-2 校准）----
// 档位阈值围绕整查询级 LOW_CONFIDENCE_SCORE（0.35，舌尖现象 TOT 阈值）设置：
// - high ≥ 0.5：乘积型评分要稳过 0.5，相关度与新鲜度/重要性都得中等偏上
//   （如 relevance 0.9 × recency 0.8 × importance 0.7 ≈ 0.5），才敢说"记得清楚"；
// - 0.25 ≤ score < 0.5：落在查询级阈值 0.35 上下的"模糊带"，记得但不牢；
// - < 0.25：比查询级阈值低一整档，多半是词汇巧合或陈旧条目，"可能记混了"。
export const CONFIDENCE_TIERS = Object.freeze({
  high: { min: 0.5, label: '记得清楚' },
  mid: { min: 0.25, label: '记得不太清' },
  low: { min: 0, label: '可能记混了' }
});

// 与 transcript-retrieval.js 相同的停用词与分词（中文二元 + 英文词）。
const STOP = new Set(['的', '了', '是', '在', '有', '和', '就', '都', '也', '还', '我', '你', '他', '她', '这', '那', '什么', '怎么', '为什么', '一下', '刚才', '然后', '但是', '因为', '所以', '不是']);

function tokensOf(text) {
  const value = String(text ?? '').toLowerCase();
  const out = new Set();
  for (const word of value.match(/[a-z0-9_.:/-]{2,}/g) || []) out.add(word);
  for (const run of value.match(/[\u3400-\u9fff]+/g) || []) {
    if (run.length <= 2) { if (!STOP.has(run)) out.add(run); continue; }
    for (let i = 0; i < run.length - 1; i += 1) {
      const gram = run.slice(i, i + 2);
      if (!STOP.has(gram)) out.add(gram);
    }
  }
  return [...out].slice(0, 80);
}

// 兼容 Array 与 Float32Array。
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

// 五类情绪关键词（与 pet-emotion.js 同源的本地常量，affection/angry/sad/anxious/calm）。
// 优先级与 pet-emotion 一致：affection > angry > sad > anxious，calm 兜底。
const EMOTION_KEYWORDS = {
  affection: ['笑死', '哈哈哈', '草', '喜欢', '爱你', '贴贴', '抱抱', '亲亲', '么么', 'mua', '啵啵', '好可爱'],
  angry: ['不服', '生气', '红温', '滚', '烦死', '烦人', '讨厌', '闭嘴', '欠揍', '垃圾', '辣鸡'],
  sad: ['委屈', '难过', '想哭', '哭了', '伤心', '好累', '心累', 'emo', '破防'],
  anxious: ['害怕', '担心', '焦虑', '不安', '紧张', '恐惧', '怕'],
  calm: ['平静', '淡定', '放松', '安心', '冷静']
};
const EMOTION_ORDER = ['affection', 'angry', 'sad', 'anxious', 'calm'];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

// 条目级档位判定纯函数：按归一化 score 返回档位文案；
// 非有限数值一律落低档（防御性兜底，避免非法 score 造成"记得清楚"误判）。
export function confidenceOf(score) {
  const value = Number(score);
  if (!Number.isFinite(value)) return CONFIDENCE_TIERS.low.label;
  if (value >= CONFIDENCE_TIERS.high.min) return CONFIDENCE_TIERS.high.label;
  if (value >= CONFIDENCE_TIERS.mid.min) return CONFIDENCE_TIERS.mid.label;
  return CONFIDENCE_TIERS.low.label;
}

function hasTag(tags, target) {
  if (!Array.isArray(tags)) return false;
  const want = String(target).toLowerCase();
  return tags.some((tag) => String(tag).toLowerCase() === want);
}

function emotionOfText(text) {
  const value = String(text ?? '').toLowerCase();
  for (const emotion of EMOTION_ORDER) {
    const words = EMOTION_KEYWORDS[emotion] || [];
    if (words.some((word) => value.includes(word.toLowerCase()))) return emotion;
  }
  return null;
}

// 特质偏置因子（P0-5）：只读 traits.dims[*].baseline 的纯函数。特质→tag/来源谓词
// 加权表：谓词命中 → 乘对应系数，未命中该维为 1；单系数与最终乘积都 clamp
// [0.7, 1.5]；traits 为 null/非法/无 dims → 直接返回 1（中性，不改变排序）。
export function traitFactor(traits, entry) {
  try {
    const dims = traits && typeof traits === 'object' && !Array.isArray(traits) ? traits.dims : null;
    if (!dims || typeof dims !== 'object' || Array.isArray(dims)) return 1;

    // 维度缺失/数值非有限 → null（视为无信息，该维中性 1）。
    const baselineOf = (name) => {
      const dim = dims[name] && typeof dims[name] === 'object' ? dims[name] : null;
      const value = Number(dim?.baseline);
      return Number.isFinite(value) ? value : null;
    };
    const tags = Array.isArray(entry?.tags) ? entry.tags : [];
    const text = String(entry?.text ?? '').toLowerCase();
    const source = String(entry?.source ?? '').toLowerCase();

    let factor = 1;
    // 依恋↑：source 含 owner 或 tags 含 self/关系 → ×(1 + 0.4·依恋)
    if (source.includes('owner') || hasTag(tags, 'self') || hasTag(tags, '关系')) {
      factor *= clamp(1 + 0.4 * (baselineOf('依恋') ?? 0), TRAIT_FACTOR_MIN, TRAIT_FACTOR_MAX);
    }
    // 戒备↑：tags 含 angry/sad 或文本命中 陌生人/风险/被说 → ×(1 + 0.3·戒备)
    if (hasTag(tags, 'angry') || hasTag(tags, 'sad')
      || ['陌生人', '风险', '被说'].some((word) => text.includes(word))) {
      factor *= clamp(1 + 0.3 * (baselineOf('戒备') ?? 0), TRAIT_FACTOR_MIN, TRAIT_FACTOR_MAX);
    }
    // 傲娇↑：tags 含 affection/praise → ×(1 + 0.25·傲娇)
    if (hasTag(tags, 'affection') || hasTag(tags, 'praise')) {
      factor *= clamp(1 + 0.25 * (baselineOf('傲娇') ?? 0), TRAIT_FACTOR_MIN, TRAIT_FACTOR_MAX);
    }
    // 温柔↑：tags 含 emo/照顾 → ×(1 + 0.25·温柔)
    if (hasTag(tags, 'emo') || hasTag(tags, '照顾')) {
      factor *= clamp(1 + 0.25 * (baselineOf('温柔') ?? 0), TRAIT_FACTOR_MIN, TRAIT_FACTOR_MAX);
    }
    // 活泼↓（< 0.4）：tags 含 热闹/群体 → ×(0.7 + 0.6·活泼)
    const active = baselineOf('活泼');
    if (active !== null && active < 0.4 && (hasTag(tags, '热闹') || hasTag(tags, '群体'))) {
      factor *= clamp(0.7 + 0.6 * active, TRAIT_FACTOR_MIN, TRAIT_FACTOR_MAX);
    }
    return clamp(factor, TRAIT_FACTOR_MIN, TRAIT_FACTOR_MAX);
  } catch {
    return 1;
  }
}

// 词汇兜底：重合 token 数 / min(查询 token 数, 条目 token 数)。
function lexicalOverlap(queryTokens, text) {
  const entryTokens = tokensOf(text);
  if (!entryTokens.length || !queryTokens.length) return 0;
  const set = new Set(entryTokens);
  let common = 0;
  for (const token of queryTokens) if (set.has(token)) common += 1;
  return common / Math.min(queryTokens.length, entryTokens.length);
}

export function createMemorySearch({ store, embedFn, getMood, getTraits = null, logger = null } = {}) {
  const warn = (event, error) => {
    try { logger?.warn?.(event, { error: String(error?.message ?? error) }); } catch { /* 日志失败不影响检索 */ }
  };
  const info = (event, fields) => {
    try { logger?.info?.(event, fields); } catch { /* 日志失败不影响检索 */ }
  };

  async function embedQuery(query) {
    try {
      if (typeof embedFn !== 'function') return null;
      const rows = await embedFn([query]);
      const vector = Array.isArray(rows) ? rows[0] : null;
      if ((Array.isArray(vector) || vector instanceof Float32Array) && vector.length > 0) return vector;
      return null;
    } catch (error) {
      warn('memory_search.embed_failed', error);
      return null;
    }
  }

  function currentMood() {
    try {
      if (typeof getMood !== 'function') return null;
      const mood = getMood();
      if (!mood || typeof mood !== 'object') return null;
      const emotion = String(mood.emotion ?? '').trim().toLowerCase();
      if (!EMOTION_ORDER.includes(emotion)) return null;
      return { emotion, intensity: Number(mood.intensity) || 0 };
    } catch (error) {
      warn('memory_search.get_mood_failed', error);
      return null;
    }
  }

  // 防御式读取特质状态：getTraits 缺失/抛错/返回非法 → null（traitFactor 退化为 1）。
  function currentTraits() {
    try {
      if (typeof getTraits !== 'function') return null;
      const traits = getTraits();
      if (!traits || typeof traits !== 'object' || Array.isArray(traits)) return null;
      return traits;
    } catch (error) {
      warn('memory_search.get_traits_failed', error);
      return null;
    }
  }

  async function search({ query = '', limit = 5, selfRefBoost = false, now = Date.now() } = {}) {
    try {
      const q = String(query ?? '').trim();
      if (!q) return { results: [], lowConfidence: false, clues: [] };

      const cap = clamp(Number(limit) || 5, 1, 50);
      const at = Number(now) || Date.now();
      const boostSelf = Boolean(selfRefBoost);

      let entries = [];
      try {
        const rows = await store.all({ state: 'active' });
        entries = Array.isArray(rows) ? rows : [];
      } catch (error) {
        warn('memory_search.store_all_failed', error);
        entries = [];
      }
      if (!entries.length) return { results: [], lowConfidence: true, clues: [] };

      const queryTokens = tokensOf(q);
      const queryVector = await embedQuery(q);
      const mood = currentMood();
      const traits = currentTraits();
      const queryEmotion = emotionOfText(q);

      const scored = [];
      for (const entry of entries) {
        const text = String(entry?.text ?? '').trim();
        const embedding = entry?.embedding;
        const hasVector = (Array.isArray(embedding) || embedding instanceof Float32Array) && embedding.length > 0;

        let relevance = 0;
        if (queryVector && hasVector) {
          relevance = clamp(cosine(queryVector, embedding), -1, 1);
        } else {
          relevance = lexicalOverlap(queryTokens, text);
        }

        const atMs = Number.isFinite(Number(entry?.at)) ? Number(entry.at) : at;
        const age = Math.max(0, at - atMs);
        const recency = Math.min(1, Math.exp(-age / TAU_MS));

        const rawImportance = Number(entry?.importance);
        const importance = Number.isFinite(rawImportance)
          ? clamp(rawImportance / 10, IMPORTANCE_MIN, IMPORTANCE_MAX)
          : DEFAULT_IMPORTANCE;

        let moodFactor = 1;
        if (mood && hasTag(entry?.tags, mood.emotion)) moodFactor *= MOOD_BOOST;
        if (queryEmotion && hasTag(entry?.tags, queryEmotion)) moodFactor *= QUERY_EMOTION_BOOST;

        const isSelfRef = String(entry?.source ?? '').toLowerCase().includes('owner') || hasTag(entry?.tags, 'self');
        const selfRef = boostSelf && isSelfRef ? SELF_REF_BOOST : 1;

        const traitsFactor = traitFactor(traits, entry);

        const score = relevance * recency * importance * moodFactor * selfRef * traitsFactor;
        scored.push({ entry, score, relevance, recency, importance, mood: moodFactor, selfRef, traits: traitsFactor, atMs });
      }

      scored.sort((a, b) => (b.score - a.score) || (b.relevance - a.relevance) || (b.atMs - a.atMs));
      const picked = scored.slice(0, cap);

      const results = picked.map((item) => ({
        id: item.entry?.id,
        kind: item.entry?.kind,
        text: item.entry?.text,
        score: item.score,
        confidence: confidenceOf(item.score), // P0-2：条目级置信档位标注
        at: item.entry?.at,
        stage: item.entry?.stage,
        tags: Array.isArray(item.entry?.tags) ? item.entry.tags : [],
        breakdown: {
          relevance: round2(item.relevance),
          recency: round2(item.recency),
          importance: round2(item.importance),
          mood: round2(item.mood),
          selfRef: round2(item.selfRef),
          traits: round2(item.traits)
        }
      }));

      // 检索即强化：对返回的前 limit 条做 markRecalled；store 无该方法或抛错时静默跳过。
      for (const result of results) {
        try {
          if (typeof store?.markRecalled === 'function') await store.markRecalled(result.id, at);
        } catch (error) {
          warn('memory_search.mark_recalled_failed', error);
        }
      }

      const lowConfidence = results.length === 0 || results[0].score < LOW_CONFIDENCE_SCORE;
      const clues = results.slice(0, 3).map((r) => ({
        kind: r.kind,
        stage: r.stage,
        tags: r.tags,
        hint: String(r.text ?? '').slice(0, 12)
      }));

      info('memory_search.done', { query: q.slice(0, 40), candidates: scored.length, picked: results.length, lowConfidence });
      return { results, lowConfidence, clues };
    } catch (error) {
      warn('memory_search.failed', error);
      return { results: [], lowConfidence: true, clues: [] };
    }
  }

  return { search };
}
