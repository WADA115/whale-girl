import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemorySearch, traitFactor, confidenceOf, CONFIDENCE_TIERS } from '../src/memory/search.js';

const DAY = 86400e3;
const NOW = 1_800_000_000_000; // 固定基准时间，保证 recency 可精确断言

// 确定性假 embedding：表内文本返回固定向量，其余按文本 hash 生成稳定归一向量。
const VECTORS = {
  '苹果': [1, 0, 0],
  '混合': [0.7, 0.3, 0],
  '考试': [0, 1, 0],
  '考试复习': [0, 1, 0],
  '生气考试': [0, 1, 0]
};

function hashVector(text, dim = 3) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const v = [];
  for (let i = 0; i < dim; i += 1) {
    h = (h * 1103515245 + 12345) >>> 0;
    v.push(((h % 2000) / 1000) - 1);
  }
  const norm = Math.sqrt(v.reduce((sum, x) => sum + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

function makeEmbedFn(calls = []) {
  return async (texts) => {
    calls.push(texts);
    return texts.map((t) => (VECTORS[t] ? VECTORS[t].slice() : hashVector(t)));
  };
}

function vec(text) {
  return new Float32Array(VECTORS[text] ?? hashVector(text));
}

function entry(id, fields = {}) {
  return {
    id,
    kind: 'fact',
    text: '',
    at: NOW - 5 * DAY,
    importance: 5,
    stage: 'stable',
    tags: [],
    embedding: null,
    state: 'active',
    ...fields
  };
}

function makeStore(entries) {
  const recalled = [];
  return {
    entries,
    all({ state = 'active' } = {}) {
      return entries.filter((e) => e.state === state);
    },
    get(id) {
      return entries.find((e) => e.id === id) ?? null;
    },
    markRecalled(id, at) {
      recalled.push({ id, at });
    },
    recalled
  };
}

const noMood = () => null;
const r2 = (x) => Math.round(x * 100) / 100;

test('向量相关度降序排序 + embedFn 只调一次', async () => {
  const store = makeStore([
    entry('b', { text: '混合', embedding: vec('混合') }),
    entry('a', { text: '苹果', embedding: vec('苹果') }),
    entry('c', { text: '考试', embedding: vec('考试') })
  ]);
  const calls = [];
  const searcher = createMemorySearch({ store, embedFn: makeEmbedFn(calls), getMood: noMood });
  const { results, lowConfidence } = await searcher.search({ query: '苹果', now: NOW });

  assert.deepEqual(results.map((r) => r.id), ['a', 'b', 'c']);
  assert.equal(lowConfidence, false); // 第一名 1 × e^(-5/30) × 0.5 ≈ 0.42 ≥ 0.35
  assert.ok(results[0].score > results[1].score && results[1].score > results[2].score);
  assert.equal(results[0].breakdown.relevance, 1);
  // [0.7,0.3,0] 未归一：cos([1,0,0], [0.7,0.3,0]) = 0.7 / √0.58 ≈ 0.92
  assert.equal(results[1].breakdown.relevance, r2(0.7 / Math.sqrt(0.7 * 0.7 + 0.3 * 0.3)));
  assert.equal(results[2].breakdown.relevance, 0);
  assert.deepEqual(calls, [['苹果']]);
});

test('recency 衰减：同相关度时旧的排后', async () => {
  const store = makeStore([
    entry('old', { text: '苹果', embedding: vec('苹果'), at: NOW - 90 * DAY }),
    entry('recent', { text: '苹果', embedding: vec('苹果'), at: NOW - 1 * DAY })
  ]);
  const searcher = createMemorySearch({ store, embedFn: makeEmbedFn(), getMood: noMood });
  const { results } = await searcher.search({ query: '苹果', now: NOW });

  assert.deepEqual(results.map((r) => r.id), ['recent', 'old']);
  assert.equal(results[0].breakdown.recency, r2(Math.exp(-1 / 30)));
  assert.equal(results[1].breakdown.recency, r2(Math.exp(-90 / 30)));
});

test('importance 加权：高重要度条目靠前', async () => {
  const store = makeStore([
    entry('low', { text: '苹果', embedding: vec('苹果'), importance: 2 }),
    entry('high', { text: '苹果', embedding: vec('苹果'), importance: 10 })
  ]);
  const searcher = createMemorySearch({ store, embedFn: makeEmbedFn(), getMood: noMood });
  const { results } = await searcher.search({ query: '苹果', now: NOW });

  assert.deepEqual(results.map((r) => r.id), ['high', 'low']);
  assert.equal(results[0].breakdown.importance, 1);
  assert.equal(results[1].breakdown.importance, 0.2);
});

test('getMood 情绪偏置：angry 情绪提升带 angry 标签的条目', async () => {
  const store = makeStore([
    entry('plain', { text: '苹果', embedding: vec('苹果') }),
    entry('angryTag', { text: '苹果', embedding: vec('苹果'), tags: ['angry'] })
  ]);
  const searcher = createMemorySearch({
    store,
    embedFn: makeEmbedFn(),
    getMood: () => ({ emotion: 'angry', intensity: 0.8 })
  });
  const { results } = await searcher.search({ query: '苹果', now: NOW });

  assert.deepEqual(results.map((r) => r.id), ['angryTag', 'plain']);
  assert.equal(results[0].breakdown.mood, 1.3);
  assert.equal(results[1].breakdown.mood, 1);
});

test('查询文本命中情绪关键词 → 对应标签条目 ×1.25', async () => {
  const store = makeStore([
    entry('plain', { text: '考试', embedding: vec('考试') }),
    entry('angry', { text: '考试', embedding: vec('考试'), tags: ['angry'] })
  ]);
  const searcher = createMemorySearch({ store, embedFn: makeEmbedFn(), getMood: noMood });
  const { results } = await searcher.search({ query: '生气考试', now: NOW });

  assert.deepEqual(results.map((r) => r.id), ['angry', 'plain']);
  assert.equal(results[0].breakdown.mood, 1.25);
  assert.equal(results[1].breakdown.mood, 1);
});

test('selfRefBoost：source 含 owner / tags 含 self 的条目 ×1.2', async () => {
  const store = makeStore([
    entry('normal', { text: '苹果', embedding: vec('苹果') }),
    entry('owner', { text: '苹果', embedding: vec('苹果'), source: 'owner:qq' }),
    entry('selfTag', { text: '苹果', embedding: vec('苹果'), tags: ['self'] })
  ]);
  const searcher = createMemorySearch({ store, embedFn: makeEmbedFn(), getMood: noMood });

  const boosted = await searcher.search({ query: '苹果', selfRefBoost: true, now: NOW });
  assert.deepEqual(boosted.results.map((r) => r.id), ['owner', 'selfTag', 'normal']);
  assert.deepEqual(boosted.results.map((r) => r.breakdown.selfRef), [1.2, 1.2, 1]);

  const plain = await searcher.search({ query: '苹果', selfRefBoost: false, now: NOW });
  assert.equal(plain.results[0].id, 'normal');
  for (const r of plain.results) assert.equal(r.breakdown.selfRef, 1);
});

test('无 embedding 条目走词汇重合兜底', async () => {
  const store = makeStore([
    entry('unrelated', { text: '今天天气不错', embedding: vec('苹果') }), // 向量与查询正交
    entry('lexical', { text: '明天考试要复习', embedding: null })
  ]);
  const searcher = createMemorySearch({ store, embedFn: makeEmbedFn(), getMood: noMood });
  const { results } = await searcher.search({ query: '考试复习', now: NOW });

  assert.deepEqual(results.map((r) => r.id), ['lexical', 'unrelated']);
  assert.equal(results[0].breakdown.relevance, 0.67); // 2 重合 / min(3, 6)
  assert.equal(results[1].breakdown.relevance, 0);
});

test('lowConfidence 触发与舌尖线索 clues（前三名）', async () => {
  const store = makeStore([
    entry('a', {
      kind: 'event',
      text: '很久以前吃过的苹果派很好吃',
      embedding: new Float32Array([0.2, 0.9, 0.1]),
      at: NOW - 90 * DAY,
      importance: 2,
      stage: 'fragile',
      tags: ['food']
    }),
    entry('b', { text: '昨天写作业写到很晚', embedding: new Float32Array([0.1, 0.9, 0.2]), at: NOW - 60 * DAY, importance: 2 }),
    entry('c', { text: '完全不相关的内容', embedding: new Float32Array([0.15, 0.8, 0.2]), at: NOW - 30 * DAY, importance: 2 })
  ]);
  const searcher = createMemorySearch({ store, embedFn: makeEmbedFn(), getMood: noMood });
  const { results, lowConfidence, clues } = await searcher.search({ query: '苹果', now: NOW });

  assert.ok(results.every((r) => r.score < 0.35));
  assert.equal(lowConfidence, true);
  assert.equal(clues.length, 3);
  // clues 严格对应结果前三名
  assert.deepEqual(
    clues.map((c) => c.kind),
    results.map((r) => r.kind)
  );
  assert.deepEqual(Object.keys(clues[0]).sort(), ['hint', 'kind', 'stage', 'tags']);
  assert.equal(clues[0].hint, String(results[0].text).slice(0, 12));
  const eventClue = clues.find((c) => c.kind === 'event');
  assert.equal(eventClue.stage, 'fragile');
  assert.deepEqual(eventClue.tags, ['food']);
  assert.equal(eventClue.hint, '很久以前吃过的苹果派很好'); // 前 12 字
});

test('embedFn 抛错 → 全部词汇兜底，不抛异常', async () => {
  const store = makeStore([
    entry('match', { text: '明天考试要复习', embedding: null }),
    entry('nomatch', { text: '今天天气不错', embedding: null })
  ]);
  const searcher = createMemorySearch({
    store,
    embedFn: async () => { throw new Error('ollama down'); },
    getMood: noMood
  });
  const { results } = await searcher.search({ query: '考试 复习', now: NOW });
  assert.equal(results.length, 2);
  assert.equal(results[0].id, 'match');
  assert.equal(results[0].breakdown.relevance, 1);
  assert.equal(results[1].breakdown.relevance, 0);
});

test('返回的前 limit 条被 markRecalled(id, now)', async () => {
  const store = makeStore([
    entry('a', { text: '苹果', embedding: vec('苹果') }),
    entry('b', { text: '混合', embedding: vec('混合') }),
    entry('c', { text: '考试', embedding: vec('考试') }),
    entry('d', { text: '苹果', embedding: vec('苹果') })
  ]);
  const searcher = createMemorySearch({ store, embedFn: makeEmbedFn(), getMood: noMood });
  const { results } = await searcher.search({ query: '苹果', limit: 2, now: NOW });

  assert.deepEqual(results.map((r) => r.id), ['a', 'd']);
  assert.deepEqual(store.recalled.map((r) => r.id), ['a', 'd']);
  assert.ok(store.recalled.every((r) => r.at === NOW));
});

test('store 无 markRecalled 时静默跳过', async () => {
  const rows = [entry('a', { text: '苹果', embedding: vec('苹果') })];
  const store = {
    all: async () => rows,
    get: (id) => rows.find((e) => e.id === id) ?? null
  };
  const searcher = createMemorySearch({ store, embedFn: makeEmbedFn(), getMood: noMood });
  const { results } = await searcher.search({ query: '苹果', now: NOW });
  assert.equal(results[0].id, 'a');
});

test('getMood 抛错不炸，情绪系数退化为 1', async () => {
  const store = makeStore([entry('a', { text: '苹果', embedding: vec('苹果'), tags: ['angry'] })]);
  const searcher = createMemorySearch({
    store,
    embedFn: makeEmbedFn(),
    getMood: () => { throw new Error('state io failed'); }
  });
  const { results } = await searcher.search({ query: '苹果', now: NOW });
  assert.equal(results[0].id, 'a');
  assert.equal(results[0].breakdown.mood, 1);
});

test('空查询直接返回空结果且不调 embedFn', async () => {
  const calls = [];
  const searcher = createMemorySearch({ store: makeStore([]), embedFn: makeEmbedFn(calls), getMood: noMood });
  const out = await searcher.search({ query: '   ', now: NOW });
  assert.deepEqual(out, { results: [], lowConfidence: false, clues: [] });
  assert.equal(calls.length, 0);
});

// ---- P0-5：六维特质偏置（traitFactor / getTraits） ----

const traitState = (dims) => ({ version: 1, dims, selfImageNote: '', voiceNotes: [], history: [] });
const approx = (actual, expected) => {
  assert.ok(Math.abs(actual - expected) < 1e-9, `期望 ≈ ${expected}，实际 ${actual}`);
};

test('traitFactor 纯函数：六维谓词、系数与 clamp（只读 baseline）', () => {
  const high = traitState({
    依恋: { baseline: 0.8 },
    戒备: { baseline: 0.9 },
    傲娇: { baseline: 0.8 },
    温柔: { baseline: 0.8 },
    活泼: { baseline: 0.2 }
  });
  // 依恋↑ → source 含 owner / tags 含 self、关系：×(1 + 0.4·依恋)
  approx(traitFactor(high, entry('a', { source: 'owner:qq' })), 1 + 0.4 * 0.8);
  approx(traitFactor(high, entry('a', { tags: ['self'] })), 1 + 0.4 * 0.8);
  approx(traitFactor(high, entry('a', { tags: ['关系'] })), 1 + 0.4 * 0.8);
  // 戒备↑ → tags 含 angry/sad 或文本命中 陌生人/风险/被说：×(1 + 0.3·戒备)
  approx(traitFactor(high, entry('a', { tags: ['angry'] })), 1 + 0.3 * 0.9);
  approx(traitFactor(high, entry('a', { tags: ['sad'] })), 1 + 0.3 * 0.9);
  approx(traitFactor(high, entry('a', { text: '被陌生人搭话' })), 1 + 0.3 * 0.9);
  approx(traitFactor(high, entry('a', { text: '他提到风险' })), 1 + 0.3 * 0.9);
  approx(traitFactor(high, entry('a', { text: '被说了几句' })), 1 + 0.3 * 0.9);
  // 傲娇↑ → tags 含 affection/praise：×(1 + 0.25·傲娇)
  approx(traitFactor(high, entry('a', { tags: ['affection'] })), 1 + 0.25 * 0.8);
  approx(traitFactor(high, entry('a', { tags: ['praise'] })), 1 + 0.25 * 0.8);
  // 温柔↑ → tags 含 emo/照顾：×(1 + 0.25·温柔)
  approx(traitFactor(high, entry('a', { tags: ['emo'] })), 1 + 0.25 * 0.8);
  approx(traitFactor(high, entry('a', { tags: ['照顾'] })), 1 + 0.25 * 0.8);
  // 活泼↓（0.2 < 0.4）→ tags 含 热闹/群体：×(0.7 + 0.6·活泼)
  approx(traitFactor(high, entry('a', { tags: ['热闹'] })), 0.7 + 0.6 * 0.2);
  approx(traitFactor(high, entry('a', { tags: ['群体'] })), 0.7 + 0.6 * 0.2);
  // 活泼 ≥ 0.4 不命中该谓词 → 1
  const mid = traitState({ 活泼: { baseline: 0.6 } });
  assert.equal(traitFactor(mid, entry('a', { tags: ['热闹'] })), 1);
  // 任何谓词不命中 → 1
  assert.equal(traitFactor(high, entry('a', { text: '普通内容' })), 1);
  // 多谓词叠加：1.36 × 1.225 ≈ 1.666 → 乘积 clamp 到 1.5
  const stack = traitState({ 依恋: { baseline: 0.9 }, 傲娇: { baseline: 0.9 } });
  assert.equal(traitFactor(stack, entry('a', { source: 'owner:qq', tags: ['affection'] })), 1.5);
  // baseline 越界 → 单系数 clamp：1 + 0.4×2 = 1.8 → 1.5
  assert.equal(traitFactor(traitState({ 依恋: { baseline: 2 } }), entry('a', { source: 'owner:qq' })), 1.5);
  // 活泼 baseline 为负 → 0.7 + 0.6×(-1) = 0.1 → clamp 到 0.7
  assert.equal(traitFactor(traitState({ 活泼: { baseline: -1 } }), entry('a', { tags: ['热闹'] })), 0.7);
  // traits 为 null / 非对象 / 无 dims → 中性 1
  assert.equal(traitFactor(null, entry('a', { source: 'owner:qq' })), 1);
  assert.equal(traitFactor(42, entry('a', { tags: ['angry'] })), 1);
  assert.equal(traitFactor({}, entry('a', { tags: ['热闹'] })), 1);
});

test('getTraits 依恋偏置：高依恋下 owner 条目分数高于低依恋场景', async () => {
  const make = (getTraits) => createMemorySearch({
    store: makeStore([
      entry('plain', { text: '苹果', embedding: vec('苹果') }),
      entry('owner', { text: '苹果', embedding: vec('苹果'), source: 'owner:qq' })
    ]),
    embedFn: makeEmbedFn(),
    getMood: noMood,
    getTraits
  });
  const high = await make(() => traitState({ 依恋: { baseline: 0.8 } })).search({ query: '苹果', now: NOW });
  const low = await make(() => traitState({ 依恋: { baseline: 0.1 } })).search({ query: '苹果', now: NOW });

  assert.deepEqual(high.results.map((r) => r.id), ['owner', 'plain']);
  const highOwner = high.results.find((r) => r.id === 'owner');
  const lowOwner = low.results.find((r) => r.id === 'owner');
  assert.equal(highOwner.breakdown.traits, r2(1 + 0.4 * 0.8)); // 1.32
  assert.equal(lowOwner.breakdown.traits, r2(1 + 0.4 * 0.1)); // 1.04
  assert.ok(highOwner.score > lowOwner.score);
  assert.equal(high.results.find((r) => r.id === 'plain').breakdown.traits, 1);
});

test('getTraits 戒备偏置：高戒备下 angry 标签条目加分靠前', async () => {
  const store = makeStore([
    entry('plain', { text: '苹果', embedding: vec('苹果') }),
    entry('angry', { text: '苹果', embedding: vec('苹果'), tags: ['angry'] })
  ]);
  const searcher = createMemorySearch({
    store,
    embedFn: makeEmbedFn(),
    getMood: noMood,
    getTraits: () => traitState({ 戒备: { baseline: 0.9 } })
  });
  const { results } = await searcher.search({ query: '苹果', now: NOW });

  assert.deepEqual(results.map((r) => r.id), ['angry', 'plain']);
  assert.equal(results[0].breakdown.traits, r2(1 + 0.3 * 0.9)); // 1.27
  assert.equal(results[1].breakdown.traits, 1);
});

test('getTraits 缺失时结果与现状一致，breakdown.traits 恒为 1', async () => {
  const store = makeStore([
    entry('a', { text: '苹果', embedding: vec('苹果'), source: 'owner:qq', tags: ['angry', 'self', '热闹'] }),
    entry('b', { text: '苹果', embedding: vec('苹果') })
  ]);
  const searcher = createMemorySearch({ store, embedFn: makeEmbedFn(), getMood: noMood }); // 不注入 getTraits
  const { results } = await searcher.search({ query: '苹果', now: NOW });

  assert.deepEqual(results.map((r) => r.id), ['a', 'b']);
  assert.ok(results.every((r) => 'traits' in r.breakdown && r.breakdown.traits === 1));
  // score 与 P0-5 之前一致：1 × e^(-5/30) × 0.5（importance=5 → 0.5）
  approx(results[0].score, Math.exp(-5 / 30) * 0.5);
});

test('getTraits 抛错不炸，特质系数退化为 1', async () => {
  const store = makeStore([entry('a', { text: '苹果', embedding: vec('苹果'), source: 'owner:qq' })]);
  const searcher = createMemorySearch({
    store,
    embedFn: makeEmbedFn(),
    getMood: noMood,
    getTraits: () => { throw new Error('traits io failed'); }
  });
  const { results } = await searcher.search({ query: '苹果', now: NOW });
  assert.equal(results[0].id, 'a');
  assert.equal(results[0].breakdown.traits, 1);
});

// ---- P0-2：条目级检索置信档位（confidence / confidenceOf / CONFIDENCE_TIERS） ----

test('confidenceOf 边界：0.5 高档 / 0.49 中档 / 0.25 中档 / 0.249 低档', () => {
  assert.equal(confidenceOf(0.5), '记得清楚');
  assert.equal(confidenceOf(1), '记得清楚');
  assert.equal(confidenceOf(0.49), '记得不太清');
  assert.equal(confidenceOf(0.25), '记得不太清');
  assert.equal(confidenceOf(0.249), '可能记混了');
  assert.equal(confidenceOf(0), '可能记混了');
  // 防御性兜底：非有限数值一律落低档，不误判"记得清楚"
  assert.equal(confidenceOf(NaN), '可能记混了');
  assert.equal(confidenceOf(undefined), '可能记混了');
  assert.equal(confidenceOf(Infinity), '可能记混了');
});

test('CONFIDENCE_TIERS 常量：高档下限 0.5、中档下限 0.25、文案三档', () => {
  assert.equal(CONFIDENCE_TIERS.high.min, 0.5);
  assert.equal(CONFIDENCE_TIERS.mid.min, 0.25);
  assert.equal(CONFIDENCE_TIERS.high.label, '记得清楚');
  assert.equal(CONFIDENCE_TIERS.mid.label, '记得不太清');
  assert.equal(CONFIDENCE_TIERS.low.label, '可能记混了');
});

test('检索结果按 score 标注 confidence：高/中/低三档各一条', async () => {
  const store = makeStore([
    entry('mid', { text: '苹果', embedding: vec('苹果') }), // 1 × e^(-5/30) × 0.5 ≈ 0.42 → 中档
    entry('high', { text: '苹果', embedding: vec('苹果'), importance: 10 }), // ≈ 0.85 → 高档
    entry('low', { text: '考试', embedding: vec('考试') }) // relevance 0 → score 0 → 低档
  ]);
  const searcher = createMemorySearch({ store, embedFn: makeEmbedFn(), getMood: noMood });
  const { results, lowConfidence } = await searcher.search({ query: '苹果', now: NOW });

  assert.deepEqual(results.map((r) => r.id), ['high', 'mid', 'low']);
  assert.equal(results[0].confidence, '记得清楚');
  assert.equal(results[1].confidence, '记得不太清');
  assert.equal(results[2].confidence, '可能记混了');
  // 每条 confidence 与 confidenceOf(score) 纯函数一致
  assert.ok(results.every((r) => r.confidence === confidenceOf(r.score)));
  // 整查询 lowConfidence 仍按 LOW_CONFIDENCE_SCORE=0.35 只盯第一名，行为不变
  assert.equal(lowConfidence, false);
  // 向后兼容：既有字段与 breakdown 原样保留
  assert.deepEqual(Object.keys(results[0].breakdown).sort(),
    ['importance', 'mood', 'recency', 'relevance', 'selfRef', 'traits']);
});
