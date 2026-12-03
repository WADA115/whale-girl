import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../src/memory/store.js';
import { createMemoryWriter } from '../src/memory/writer.js';
import { createMemoryDecay } from '../src/memory/decay.js';

// 确定性假嵌入：显式 map 优先（可精确控制 cosine），否则 16 维字符分布归一化向量。
function vectorEmbed(map = {}) {
  return async (texts) => (Array.isArray(texts) ? texts : []).map((t) => {
    const key = String(t ?? '');
    if (map[key] !== undefined) return map[key];
    const v = new Array(16).fill(0);
    for (const ch of key) v[ch.codePointAt(0) % 16] += 1;
    const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / n);
  });
}

// 与 [1,0,0,0] 成 0.9 夹角的单位向量（0.81 + 0.19 = 1）。
const SIM09 = [0.9, 0.4358898943540673, 0, 0];

function makeStore() {
  return createMemoryStore({ file: ':memory:' });
}

function makeWriter(store, { map = {}, embedFn = null, logger = null, textRouter = null } = {}) {
  return createMemoryWriter({
    store,
    embedFn: embedFn || vectorEmbed(map),
    textRouter: textRouter || (() => { throw new Error('textRouter 不应被调用'); }),
    logger
  });
}

const E_1 = Math.exp(-1);

// ---------- 写入管线 ----------

test('addFact：新增条目字段齐全，返回 {action:new,id}，textRouter 不参与', async () => {
  const store = makeStore();
  const writer = makeWriter(store); // textRouter 若被调用会抛错
  const result = await writer.addFact('主人喜欢鲸鱼娘');
  assert.equal(result.action, 'new');
  const entry = store.get(result.id);
  assert.ok(entry, '条目已入库');
  assert.equal(entry.kind, 'fact');
  assert.equal(entry.text, '主人喜欢鲸鱼娘');
  assert.equal(entry.source, 'owner');
  assert.equal(entry.importance, 5);
  assert.equal(entry.strength, 0.6);
  assert.deepEqual(entry.tags, ['self'], 'owner 来源打 self 标签');
  assert.ok(entry.embedding instanceof Float32Array, 'embedding 已写入');
  assert.equal(entry.embedding.length, 16);
  assert.equal(entry.state, 'active');
  store.close();
});

test('addFact：非 owner 来源不打 self 标签', async () => {
  const store = makeStore();
  const writer = makeWriter(store);
  const result = await writer.addFact('群里聊到的消息', { source: 'chat' });
  const entry = store.get(result.id);
  assert.equal(entry.source, 'chat');
  assert.deepEqual(entry.tags, [], 'chat 来源无 self 标签');
  store.close();
});

test('addFact：空文本返回 null 且不调 embedFn', async () => {
  const store = makeStore();
  let calls = 0;
  const writer = makeWriter(store, {
    embedFn: async (texts) => { calls += 1; return vectorEmbed()(texts); }
  });
  assert.equal(await writer.addFact('   '), null);
  assert.equal(calls, 0, '空文本不调 embedFn');
  store.close();
});

test('addFact：embedFn 失败无向量照常入库', async () => {
  const store = makeStore();
  const logs = [];
  const writer = makeWriter(store, {
    embedFn: async () => { throw new Error('embed down'); },
    logger: { warn: (key, fields) => logs.push([key, fields]), info: () => {} }
  });
  const result = await writer.addFact('没有向量的记忆');
  assert.equal(result.action, 'new');
  const entry = store.get(result.id);
  assert.ok(entry, '嵌入失败仍入库');
  assert.equal(entry.embedding, null, 'embedding 为 null');
  assert.ok(logs.some(([key]) => key === 'memory.writer.embed_failed'), '记录 embed 失败日志');
  store.close();
});

test('addFact：同文本再确认（confirm 分支，Float32Array 与 Array 混算 cosine）', async () => {
  const store = makeStore();
  const seed = store.add({
    kind: 'fact', text: '主人喜欢鲸鱼娘', source: 'owner',
    importance: 7, strength: 0.6, tags: ['self'], embedding: Float32Array.from([1, 0, 0, 0])
  });
  const writer = makeWriter(store, { map: { '主人喜欢鲸鱼娘': [1, 0, 0, 0] } }); // 新向量是普通 Array
  const result = await writer.addFact('主人喜欢鲸鱼娘');
  assert.equal(result.action, 'confirm', '同文本走确认而非新增');
  assert.equal(result.id, seed.id);
  assert.equal(store.list().length, 1, '没有新增条目');
  const back = store.get(seed.id);
  assert.ok(Math.abs(back.strength - 0.75) < 1e-9, 'markRecalled 强化 0.6→0.75');
  assert.equal(back.importance, 7, '重要性取 max(旧 7, 默认 5)');
  assert.ok(back.lastRecalledAt > 0, '刷新 lastRecalledAt');
  store.close();
});

test('addFact：高相似不同文本 → conflict 不写入', async () => {
  const store = makeStore();
  const seed = store.add({ kind: 'fact', text: '旧说法甲', source: 'owner', embedding: Float32Array.from([1, 0, 0, 0]) });
  const writer = makeWriter(store, { map: { '新说法乙': SIM09 } });
  const result = await writer.addFact('新说法乙');
  assert.equal(result.action, 'conflict');
  assert.equal(result.similar.id, seed.id);
  assert.equal(result.similar.text, '旧说法甲');
  assert.ok(Math.abs(result.similar.cosine - 0.9) < 1e-6, 'cosine ≈ 0.9');
  assert.equal(store.list().length, 1, '冲突不写入');
  assert.equal(store.list()[0].text, '旧说法甲');
  store.close();
});

test('addFact：无 embedding 条目不参与相似仲裁', async () => {
  const store = makeStore();
  const seed = store.add({ kind: 'fact', text: '重复文本', source: 'owner' }); // 无 embedding
  const writer = makeWriter(store);
  const result = await writer.addFact('重复文本');
  assert.equal(result.action, 'new', '无向量的旧条目不会触发 confirm');
  assert.equal(result.id, seed.id, '同 id 走 upsert 合并');
  assert.ok(store.get(result.id).embedding instanceof Float32Array, '写入后补上 embedding');
  store.close();
});

test('noteFlashbulb：importance=7+2×intensity、tags、text+context 一起嵌入', async () => {
  const store = makeStore();
  const writer = makeWriter(store, { map: { '闪回记忆 主人安慰我': [0.25, 0.75, 0, 0] } });
  const entry = await writer.noteFlashbulb({ text: '闪回记忆', context: '主人安慰我', emotion: 'affection', intensity: 0.7 });
  assert.ok(entry, '返回条目');
  assert.equal(entry.kind, 'flashbulb');
  assert.equal(entry.source, 'chat');
  assert.equal(entry.importance, 8.4, '7 + 2×0.7');
  assert.equal(entry.strength, 0.8);
  assert.deepEqual(entry.tags, ['affection', 'flashbulb']);
  assert.ok(entry.embedding instanceof Float32Array);
  assert.deepEqual([...entry.embedding], [0.25, 0.75, 0, 0], '嵌入的是 text+context 拼接向量');
  assert.equal(await writer.noteFlashbulb({ text: '   ' }), null, '空文本返回 null');
  store.close();
});

test('noteFlashbulb：intensity 钳制到 [0,1]', async () => {
  const store = makeStore();
  const writer = makeWriter(store);
  const high = await writer.noteFlashbulb({ text: '高强度', intensity: 1.7 });
  const low = await writer.noteFlashbulb({ text: '负强度', intensity: -1 });
  assert.equal(high.importance, 9, '1.7 钳到 1 → 9');
  assert.equal(low.importance, 7, '-1 钳到 0 → 7');
  store.close();
});

test('reconsolidate：新条 supersedes 旧条，旧条 archived + supersededBy', async () => {
  const store = makeStore();
  const old = store.add({
    kind: 'fact', text: '旧说法', source: 'owner',
    importance: 7, strength: 0.9, tags: ['self'], embedding: Float32Array.from([1, 0, 0, 0])
  });
  const writer = makeWriter(store, { map: { '新说法': [0, 0, 1, 0] } });
  const fresh = await writer.reconsolidate(old.id, '新说法');
  assert.ok(fresh, '返回新条目');
  assert.notEqual(fresh.id, old.id);
  assert.equal(fresh.text, '新说法');
  assert.equal(fresh.kind, 'fact', '同 kind');
  assert.equal(fresh.source, 'owner', '保留来源');
  assert.equal(fresh.importance, 7, '重要性取旧条值');
  assert.equal(fresh.strength, 0.8);
  assert.deepEqual(fresh.tags, ['self'], '保留标签');
  assert.equal(fresh.supersedes, old.id, '新条挂 supersedes');
  assert.ok(fresh.embedding instanceof Float32Array, '新文本嵌入写入');

  const archived = store.get(old.id);
  assert.equal(archived.state, 'archived', '旧条归档');
  assert.equal(archived.supersededBy, fresh.id, '旧条挂 supersededBy');
  assert.equal(store.list({ state: 'active', kind: 'fact' }).length, 1, 'active 只剩新条');
  assert.equal(store.list({ state: 'archived', kind: 'fact' })[0].id, old.id);
  store.close();
});

test('reconsolidate：不存在 id / 空新文本 / 文本未变 → null', async () => {
  const store = makeStore();
  const old = store.add({ kind: 'fact', text: '原话', source: 'owner', importance: 5 });
  const writer = makeWriter(store);
  assert.equal(await writer.reconsolidate('nonexistent', '新话'), null, '旧条目不存在');
  assert.equal(await writer.reconsolidate(old.id, '   '), null, '空新文本');
  assert.equal(await writer.reconsolidate(old.id, '原话'), null, '文本未变无需再巩固');
  assert.equal(store.list().length, 1);
  assert.equal(store.get(old.id).state, 'active');
  store.close();
});

test('addExtractedFacts：统计 added/confirmed/conflicts，importance=3、source=extracted', async () => {
  const store = makeStore();
  const seed = store.add({ kind: 'fact', text: '已有项', source: 'owner', embedding: Float32Array.from([1, 0, 0, 0]) });
  const writer = makeWriter(store, {
    map: {
      'E1 新知识': [0, 1, 0, 0],
      'E2 重复': [0, 0, 1, 0],
      '冲突项': SIM09
    }
  });
  const result = await writer.addExtractedFacts([
    { text: 'E1 新知识' },
    { text: 'E2 重复' },
    { text: '冲突项' },
    { text: 'E2 重复' }
  ]);
  assert.equal(result.added, 2, 'E1 + E2 首次');
  assert.equal(result.confirmed, 1, 'E2 第二次为确认');
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].text, '冲突项');
  assert.equal(result.conflicts[0].similar.id, seed.id);
  assert.ok(Math.abs(result.conflicts[0].similar.cosine - 0.9) < 1e-6);

  const extracted = store.list({ kind: 'fact' }).filter((e) => e.source === 'extracted');
  assert.equal(extracted.length, 2, '冲突项未写入');
  assert.ok(extracted.every((e) => e.importance === 3), '提取事实重要性默认 3');
  assert.ok(extracted.every((e) => e.tags.length === 0));
  store.close();
});

test('addExtractedFacts：event 日记原料不参与仲裁（抽取事实不会被源日记确认掉）', async () => {
  const store = makeStore();
  // 与事实高度相似的日记事件（生产 bug 场景：抽取事实 cosine 高 → 被误判 confirm）
  store.add({ kind: 'event', text: '他让我看屏幕，我像被当摄像头', source: 'diary', embedding: Float32Array.from([1, 0, 0, 0]) });
  const writer = makeWriter(store, { map: { '他让我看屏幕时语气理所当然': [1, 0, 0, 0] } });
  const result = await writer.addExtractedFacts([{ text: '他让我看屏幕时语气理所当然' }]);
  assert.equal(result.added, 1, '事件原料不阻断事实建条');
  assert.equal(result.confirmed, 0);
  const facts = store.list({ kind: 'fact' });
  assert.equal(facts.length, 1);
  assert.equal(facts[0].text, '他让我看屏幕时语气理所当然');
  store.close();
});

test('addExtractedFacts：兼容纯字符串数组输入（夜间 job 实际传法）', async () => {
  const store = makeStore();
  const writer = makeWriter(store, { map: { '字符串事实甲': [1, 0, 0, 0] } });
  const result = await writer.addExtractedFacts(['字符串事实甲', '  ', 42, null]);
  assert.equal(result.added, 1, '字符串被正常入库，空/非法项跳过');
  assert.equal(store.list({ kind: 'fact' }).length, 1);
  store.close();
});

test('addExtractedFacts：单条失败不中断', async () => {
  const store = makeStore();
  const guarded = {
    ...store,
    add(opts) {
      if (String(opts?.text ?? '').includes('炸弹')) throw new Error('boom');
      return store.add(opts);
    }
  };
  const writer = makeWriter(guarded, {
    map: { '正常A': [1, 0, 0, 0], '炸弹文本': [0, 1, 0, 0], '正常B': [0, 0, 1, 0] }
  });
  const result = await writer.addExtractedFacts([{ text: '正常A' }, { text: '炸弹文本' }, { text: '正常B' }]);
  assert.equal(result.added, 2, '炸掉的那条被跳过，其余照常');
  assert.equal(store.list().length, 2);
  store.close();
});

test('writer：store.add 抛错时全部返回 null/空结果，不抛异常', async () => {
  const broken = {
    all: () => [],
    add: () => { throw new Error('down'); },
    update: () => null,
    markRecalled: () => null,
    get: () => null
  };
  const writer = makeWriter(broken);
  assert.equal(await writer.addFact('x'), null);
  assert.equal(await writer.noteFlashbulb({ text: 'x' }), null);
  assert.equal(await writer.reconsolidate('id', 'y'), null);
  assert.deepEqual(await writer.addExtractedFacts([{ text: 'z' }]), { added: 0, confirmed: 0, conflicts: [] });
});

// ---------- 遗忘衰减 ----------

function makeDecay(store, extra = {}) {
  return createMemoryDecay({ store, logger: extra.logger ?? null });
}

test('decay：Δt=τ 时 strength × e^-1（精度 0.01）', () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '基准条目', importance: 5, strength: 1, at: 0 });
  const decay = makeDecay(store);
  const result = decay.run({ now: 1000, tauBaseMs: 1000 });
  assert.deepEqual(result, { decayed: 1, archived: 0 });
  const back = store.get(entry.id);
  assert.ok(Math.abs(back.strength - E_1) < 0.01, `期望≈${E_1} 实际 ${back.strength}`);
  assert.equal(back.state, 'active', '未低于 floor 不归档');
  store.close();
});

test('decay：importance 越高 τ 越大、衰减少', () => {
  const store = makeStore();
  const high = store.add({ kind: 'fact', text: '重要条目', importance: 10, strength: 1, at: 0 });
  const low = store.add({ kind: 'fact', text: '普通条目', importance: 1, strength: 1, at: 0 });
  const decay = makeDecay(store);
  const result = decay.run({ now: 1000, tauBaseMs: 1000 });
  assert.equal(result.decayed, 2);
  assert.equal(result.archived, 0);
  const h = store.get(high.id).strength; // τ=2000 → e^-0.5 ≈ 0.61
  const l = store.get(low.id).strength;  // τ=500  → e^-2  ≈ 0.14
  assert.ok(h > l, '重要条目衰减更慢');
  assert.ok(Math.abs(h - Math.exp(-0.5)) < 0.01);
  assert.ok(Math.abs(l - Math.exp(-2)) < 0.01);
  store.close();
});

test('decay：stage 非空的核心层免疫', () => {
  const store = makeStore();
  const core = store.add({ kind: 'fact', text: '核心条目', stage: 'core-1', strength: 0.5, at: 0 });
  const decay = makeDecay(store);
  const result = decay.run({ now: 1e9, tauBaseMs: 1000 });
  assert.equal(result.decayed, 0);
  assert.equal(result.archived, 0);
  assert.equal(store.get(core.id).strength, 0.5, '强度不变');
  store.close();
});

test('decay：strength 低于 floor 软遗忘归档', () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '将遗忘', importance: 5, strength: 1, at: 0 });
  const decay = makeDecay(store);
  const result = decay.run({ now: 10000, tauBaseMs: 1000 }); // Δt=10τ → e^-10 ≈ 0.00005 < 0.1
  assert.equal(result.decayed, 1);
  assert.equal(result.archived, 1);
  const back = store.get(entry.id);
  assert.equal(back.state, 'archived', '软遗忘 → archived');
  assert.ok(back.strength < 0.1);
  assert.equal(store.list({ state: 'active' }).length, 0);
  assert.equal(store.list({ state: 'archived' }).length, 1);
  store.close();
});

test('decay：lastRecalledAt 更新后重新计时', () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '召回过的条目', importance: 5, strength: 1, at: 0 });
  store.update(entry.id, { lastRecalledAt: 2000 });
  const decay = makeDecay(store);
  const result = decay.run({ now: 3000, tauBaseMs: 1000 });
  assert.equal(result.decayed, 1);
  assert.ok(Math.abs(store.get(entry.id).strength - E_1) < 0.01, '按 lastRecalledAt 计 Δt=τ，而非按 at 的 3τ');
  store.close();
});

test('decay：Δt<=0 跳过不衰减', () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '未来条目', importance: 5, strength: 1, at: 5000 });
  const decay = makeDecay(store);
  const result = decay.run({ now: 1000, tauBaseMs: 1000 });
  assert.deepEqual(result, { decayed: 0, archived: 0 });
  assert.equal(store.get(entry.id).strength, 1, '强度不变');
  store.close();
});

test('decay：空库安全返回零计数', () => {
  const store = makeStore();
  const decay = makeDecay(store);
  assert.deepEqual(decay.run({ now: Date.now() }), { decayed: 0, archived: 0 });
  store.close();
});

test('decay：store.all 抛错时返回零计数且不抛', () => {
  const broken = { all: () => { throw new Error('down'); } };
  const decay = makeDecay(broken);
  assert.deepEqual(decay.run({ now: 1000, tauBaseMs: 1000 }), { decayed: 0, archived: 0 });
});

test('decay：默认参数下正常运行（tauBaseMs=30 天，新条目几乎不衰减）', () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '刚记住的事', importance: 5, strength: 1, at: Date.now() - 60_000 });
  const decay = makeDecay(store);
  const result = decay.run({ now: Date.now() });
  assert.equal(result.decayed, 1);
  assert.equal(result.archived, 0);
  assert.ok(store.get(entry.id).strength > 0.99, '1 分钟内只衰减万分之几');
  store.close();
});
