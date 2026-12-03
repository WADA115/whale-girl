import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMemoryStore } from '../src/memory/store.js';
import { createMemorySearch } from '../src/memory/search.js';
import { buildSocialTools } from '../src/runtime/actor-social.js';
import { createToolExecutor } from '../src/runtime/actor-executor.js';
import { buildLeanActorSystem, buildActorSystem } from '../src/runtime/actor-prompt.js';
import { buildChatContext } from '../src/runtime/actor-context.js';
import { buildToolset } from '../src/runtime/actor-toolset.js';

// 确定性假嵌入：16 维字符分布向量（归一化），cosine 可算可断言
function fakeEmbed(texts) {
  return (Array.isArray(texts) ? texts : []).map((t) => {
    const v = new Array(16).fill(0);
    for (const ch of String(t ?? '')) v[ch.codePointAt(0) % 16] += 1;
    const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / n);
  });
}

const baseCard = { name: '鱼鱼', identity: '一只住在 QQ 里的蓝色小鲸鱼。', aliases: [] };

// ---------- 1. 存储中枢 + 迁移 ----------

test('记忆库：迁移 facts/diary/moments/milestones 进 entries', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-smoke-'));
  const factsFile = path.join(dir, 'facts.json');
  const diaryFile = path.join(dir, 'diary.json');
  const momentsFile = path.join(dir, 'moments.json');
  const milestonesFile = path.join(dir, 'milestones.json');
  fs.writeFileSync(factsFile, JSON.stringify({ items: [{ text: '我生日是3月5号', at: 1700000000000 }] }), 'utf8');
  fs.writeFileSync(diaryFile, JSON.stringify([{ text: '今天去看展了', at: 1700000000001, kind: 'daily', date: '2023-11-15' }]), 'utf8');
  fs.writeFileSync(momentsFile, JSON.stringify([{ what: '他给我带了奶茶', at: 1700000000002 }]), 'utf8');
  fs.writeFileSync(milestonesFile, JSON.stringify([{ what: '第一次语音通话', at: 1700000000003 }]), 'utf8');
  const store = createMemoryStore({ file: ':memory:', embedFn: fakeEmbed });
  const first = await store.migrateLegacy({ factsFile, diaryFile, momentsFile, milestonesFile });
  assert.equal(first.migrated, true);
  assert.equal(first.imported, 4);
  const all = store.all({ limit: 100 });
  assert.equal(all.length, 4);
  const byKind = Object.fromEntries(all.map((e) => [e.kind, e]));
  assert.equal(byKind.fact.text, '我生日是3月5号');
  assert.equal(byKind.fact.importance, 3);
  assert.equal(byKind.fact.source, 'owner');
  assert.equal(byKind.event.text, '今天去看展了');
  assert.equal(byKind.event.importance, 2);
  assert.equal(byKind.moment.text, '他给我带了奶茶');
  assert.equal(byKind.milestone.importance, 4);
  // 嵌入写入（BLOB 往返）
  assert.ok(byKind.fact.embedding instanceof Float32Array);
  assert.ok(byKind.fact.embedding.length === 16);
  // 备份文件生成
  const baks = fs.readdirSync(dir).filter((f) => f.includes('.bak-'));
  assert.equal(baks.length, 4);
  // 幂等：第二次不迁移
  const second = await store.migrateLegacy({ factsFile, diaryFile, momentsFile, milestonesFile });
  assert.equal(second.migrated, false);
  assert.equal(second.imported, 0);
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('记忆库：归档/恢复/强化/阶段/loop/复述 全链路', () => {
  const store = createMemoryStore({ file: ':memory:' });
  const e = store.add({ kind: 'fact', text: '他怕黑', source: 'owner', importance: 5, tags: ['self'], strength: 0.5 });
  assert.ok(e.id);
  assert.equal(store.list({ kind: 'fact' }).length, 1);
  store.archive(e.id);
  assert.equal(store.list({ kind: 'fact', state: 'active' }).length, 0);
  assert.equal(store.list({ kind: 'fact', state: 'archived' }).length, 1);
  store.restore(e.id);
  assert.equal(store.get(e.id).state, 'active');
  store.markRecalled(e.id, 1700000100000);
  assert.ok(store.get(e.id).strength > 0.5);
  assert.equal(store.get(e.id).lastRecalledAt, 1700000100000);
  store.upsertStage({ id: 's1', name: '刚认识', span: '2026-11', summary: '那会儿还很客气' });
  assert.equal(store.listStages().length, 1);
  const loopId = store.addLoop({ text: '他说想换工作，还没聊完' });
  assert.equal(store.listLoops('open').length, 1);
  store.closeLoop(loopId, 1700000200000);
  assert.equal(store.listLoops('open').length, 0);
  store.scheduleRehearsal({ entryId: e.id, dueAt: 1000, intervalDays: 3 });
  assert.equal(store.dueRehearsals(2000, 10).length, 1);
  store.removeRehearsal(store.dueRehearsals(2000, 10)[0].id);
  store.close();
});

test('记忆库：update 白名单 + 文件型重开读回一致', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-file-'));
  const file = path.join(dir, 'm.db');
  let store = createMemoryStore({ file });
  const e = store.add({ kind: 'event', text: '去海边', at: 1700000000000 });
  store.update(e.id, { importance: 7, tags: ['trip'], stage: 's2' });
  assert.equal(store.get(e.id).importance, 7);
  assert.deepEqual(store.get(e.id).tags, ['trip']);
  store.close();
  store = createMemoryStore({ file });
  const back = store.get(e.id);
  assert.equal(back.text, '去海边');
  assert.equal(back.importance, 7);
  assert.equal(back.stage, 's2');
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- 2. 统一检索 ----------

function seedStore() {
  const store = createMemoryStore({ file: ':memory:' });
  const now = 1700000000000;
  store.add({ kind: 'fact', text: '他生日是3月5号', source: 'owner', at: now, importance: 8, tags: ['self', 'affection'], embedding: fakeEmbed(['他生日是3月5号'])[0] });
  store.add({ kind: 'event', text: '上次一起去看海', source: 'chat', at: now - 40 * 86400e3, importance: 5, tags: ['trip'], embedding: fakeEmbed(['上次一起去看海'])[0] });
  store.add({ kind: 'moment', text: '他给我带了奶茶', source: 'owner', at: now - 2 * 86400e3, importance: 4, tags: ['affection'], embedding: fakeEmbed(['他给我带了奶茶'])[0] });
  return { store, now };
}

test('检索：相关度 + 新鲜度 + 重要度综合排序', async () => {
  const { store } = seedStore();
  const search = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => null });
  const r = await search.search({ query: '他生日是3月5号', now: 1700000000000 });
  assert.ok(r.results.length >= 1);
  assert.equal(r.results[0].text, '他生日是3月5号');
  assert.ok(r.results[0].score > 0);
  assert.ok(r.results[0].breakdown.relevance > 0.5);
});

test('检索：情绪偏置——affection 情绪提升带 affection 标签条目', async () => {
  const { store } = seedStore();
  const plain = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => null });
  const moody = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => ({ emotion: 'affection', intensity: 0.8 }) });
  const a = await plain.search({ query: '奶茶', now: 1700000000000 });
  const b = await moody.search({ query: '奶茶', now: 1700000000000 });
  const idx = (r) => r.results.findIndex((x) => x.text === '他给我带了奶茶');
  // 情绪偏置下奶茶条目排名不落后于无偏置
  assert.ok(idx(b) <= idx(a));
  assert.ok(b.results[idx(b)].breakdown.mood > 1);
});

test('检索：自我参照加权 + 词汇兜底 + 低置信线索', async () => {
  const { store } = seedStore();
  const search = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => null });
  const self = await search.search({ query: '生日', selfRefBoost: true, now: 1700000000000 });
  const plain = await search.search({ query: '生日', now: 1700000000000 });
  assert.ok(self.results[0].breakdown.selfRef > plain.results[0].breakdown.selfRef);
  // 词汇兜底：embedFn 抛错也出结果
  const broken = createMemorySearch({ store, embedFn: async () => { throw new Error('down'); }, getMood: () => null });
  const b = await broken.search({ query: '生日', now: 1700000000000 });
  assert.ok(b.results.length >= 1);
  // 低置信：条目向量与查询向量正交 → 相关度 0 → lowConfidence + 线索
  const ortho = createMemoryStore({ file: ':memory:' });
  const base = new Array(16).fill(0);
  ortho.add({ kind: 'fact', text: '正交条目', at: 1700000000000, importance: 9, embedding: Float32Array.from(base.map((_, i) => (i === 0 ? 1 : 0))) });
  const orthoSearch = createMemorySearch({
    store: ortho,
    embedFn: async () => [Float32Array.from(base.map((_, i) => (i === 1 ? 1 : 0)))],
    getMood: () => null
  });
  const low = await orthoSearch.search({ query: '无关问题', now: 1700000000000 });
  assert.equal(low.lowConfidence, true);
  assert.ok(Array.isArray(low.clues));
  ortho.close();
});

test('检索：空库 lowConfidence=true，检索即强化被调用', async () => {
  const store = createMemoryStore({ file: ':memory:' });
  const search = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => null });
  const r = await search.search({ query: '任何事', now: Date.now() });
  assert.equal(r.lowConfidence, true);
  assert.deepEqual(r.results, []);
  const e = store.add({ kind: 'fact', text: '他会做菜', embedding: fakeEmbed(['他会做菜'])[0], importance: 6, strength: 0.5 });
  await search.search({ query: '他会做菜', now: Date.now() });
  assert.ok(store.get(e.id).strength > 0.5);
  store.close();
});

// ---------- 3. 工具层 ----------

test('工具：search_memories 注册与结果格式化', async () => {
  const store = createMemoryStore({ file: ':memory:' });
  store.add({ kind: 'fact', text: '他生日3月5号', source: 'owner', importance: 6, embedding: fakeEmbed(['他生日3月5号'])[0] });
  const search = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => null });
  const tools = buildSocialTools({ knowledge: null, memewiki: null, tts: null, mansui: null, permissions: null, current: { kind: 'private' }, config: {}, logger: null, key: 'private:1', memorySearch: search });
  assert.ok(tools.searchMemoryTool);
  assert.equal(tools.searchMemoryTool.function.name, 'search_memories');
  const out = await tools.runSearchMemory({ query: '生日' });
  assert.ok(String(out).includes('备忘'));
  assert.ok(String(out).includes('他生日3月5号'));
  // 低置信 → 带"拿不准就问他"
  const fuzzy = await tools.runSearchMemory({ query: '火星基地' });
  assert.ok(String(fuzzy).includes('什么也没想起来') || String(fuzzy).includes('拿不准'));
  // 空 query → fail（fail 返回 {ok:false, action} 对象）
  const empty = await tools.runSearchMemory({});
  assert.equal(empty.ok, false);
  assert.equal(empty.action, 'empty');
  store.close();
});

test('工具：createToolExecutor 分派 search_memories', async () => {
  let called = false;
  const runSearchMemory = async () => { called = true; return '命中的记忆'; };
  const execute = createToolExecutor({ runSearchMemory });
  const out = await execute('search_memories', { query: 'x' });
  assert.equal(called, true);
  assert.equal(out, '命中的记忆');
  const noTool = createToolExecutor({});
  const failOut = await noTool('search_memories', { query: 'x' });
  assert.equal(failOut.ok, false);
  assert.equal(failOut.action, 'unavailable');
});

// ---------- 4. CAG 稳定前缀 ----------

test('CAG：system 与回合动态内容解耦，字节级稳定', () => {
  const args = {
    character: { card: baseCard },
    screen: null, permissions: null, contacts: null, diary: null, milestones: null, tts: null, mansui: null
  };
  const sysA = buildLeanActorSystem(args);
  const sysB = buildLeanActorSystem(args);
  assert.equal(sysA, sysB);
  assert.ok(sysA.includes('你叫鱼鱼'));
  assert.ok(sysA.includes('最后一条是当前要接的话'));
  // 动态内容必须不在 system 里
  assert.ok(!sysA.includes('你现在：'));
  assert.ok(!sysA.includes('主人让你记住的备忘'));
  assert.ok(!sysA.includes('临时许可'));
  // 旧版 buildActorSystem 不受影响（保留动态参数）
  const oldSys = buildActorSystem({ ...args, current: { kind: 'private' }, mood: '烦躁', facts: '备忘X', permissionText: '许可Y' });
  assert.ok(oldSys.includes('烦躁'));
});

test('CAG：动态内容进 user 备注块', () => {
  const { chatUser } = buildChatContext({
    current: { kind: 'private' }, text: '在吗',
    kindNote: '你在 QQ 私聊里，和对方很熟。',
    moodText: '有点烦',
    attitudeText: '你现在不太高兴。',
    factsText: '主人让你记住的备忘：\n- 他生日3月5号',
    factNoteText: '他让你记住的事你已经存好了。',
    permissionText: '可以骂他一句'
  });
  assert.ok(chatUser.includes('你在 QQ 私聊里'));
  assert.ok(chatUser.includes('有点烦'));
  assert.ok(chatUser.includes('他生日3月5号'));
  assert.ok(chatUser.includes('可以骂他一句'));
  assert.ok(chatUser.includes('他刚才说：在吗'));
});

test('CAG：group 场景 kindNote 与群聊提示', () => {
  const { chatUser } = buildChatContext({
    current: { kind: 'group' }, text: '哈喽',
    kindNote: '你在 QQ 群里，能群里问就在群里问，私事私聊。'
  });
  assert.ok(chatUser.includes('你在 QQ 群里'));
});

// ---------- 5. 补充用例：存储层 ----------

test('存储：list 按 kind/stage/tags/beforeAt/limit 组合过滤', () => {
  const store = createMemoryStore({ file: ':memory:' });
  store.add({ kind: 'fact', text: 'A 喜欢咖啡', at: 1000, importance: 5, tags: ['taste'], stage: 's1' });
  store.add({ kind: 'fact', text: 'B 喜欢茶', at: 2000, importance: 5, tags: ['taste', 'self'], stage: 's2' });
  store.add({ kind: 'event', text: '去看电影', at: 3000, importance: 3, stage: 's1' });
  assert.equal(store.list({ kind: 'fact' }).length, 2);
  assert.equal(store.list({ stage: 's1' }).length, 2);
  assert.equal(store.list({ tags: ['self'] }).length, 1);
  assert.equal(store.list({ beforeAt: 1500 }).length, 1);
  assert.equal(store.list({ limit: 1 }).length, 1);
  store.close();
});

test('存储：upsertStage 更新已有阶段', () => {
  const store = createMemoryStore({ file: ':memory:' });
  store.upsertStage({ id: 's1', name: '初识', span: '11月', summary: 'a', at: 1 });
  store.upsertStage({ id: 's1', name: '初识', span: '11月', summary: 'b', at: 2 });
  assert.equal(store.listStages().length, 1);
  assert.equal(store.getStage('s1').summary, 'b');
  store.close();
});

test('存储：scheduleRehearsal 幂等（同 entryId+dueAt 只一条）', () => {
  const store = createMemoryStore({ file: ':memory:' });
  const e = store.add({ kind: 'fact', text: '要考潜水证' });
  store.scheduleRehearsal({ entryId: e.id, dueAt: 5000, intervalDays: 3 });
  store.scheduleRehearsal({ entryId: e.id, dueAt: 5000, intervalDays: 3 });
  store.scheduleRehearsal({ entryId: e.id, dueAt: 9000, intervalDays: 7 });
  assert.equal(store.dueRehearsals(10000, 10).length, 2);
  store.close();
});

test('存储：update 忽略白名单外字段（id 不可改）', () => {
  const store = createMemoryStore({ file: ':memory:' });
  const e = store.add({ kind: 'fact', text: '固定文本' });
  store.update(e.id, { id: 'hacked', state: 'archived' });
  const back = store.get(e.id);
  assert.equal(back.id, e.id);
  assert.equal(back.state, 'archived');
  assert.equal(store.get('hacked'), null);
  store.close();
});

test('存储：同 id 冲突合并为一条并刷新字段', () => {
  const store = createMemoryStore({ file: ':memory:' });
  store.add({ kind: 'fact', text: '他喜欢蓝色', importance: 3, embedding: Float32Array.from([1, 0]) });
  store.add({ kind: 'fact', text: '他喜欢蓝色', importance: 9, embedding: Float32Array.from([0, 1]) });
  const rows = store.list({ kind: 'fact' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].importance, 9);
  assert.ok(rows[0].embedding instanceof Float32Array);
  store.close();
});

test('存储：db 打开失败时全 API 降级不抛', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-bad-'));
  const store = createMemoryStore({ file: dir }); // file 指向目录 → 打开失败
  assert.equal(store.add({ kind: 'fact', text: 'x' }), null);
  assert.deepEqual(store.all({}), []);
  assert.equal(store.get('any'), null);
  assert.deepEqual(store.listLoops('open'), []);
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- 6. 补充用例：检索层 ----------

test('检索：limit 钳制到 1..50', async () => {
  const { store } = seedStore();
  const search = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => null });
  const a = await search.search({ query: '生日', limit: 0, now: 1700000000000 });
  const b = await search.search({ query: '生日', limit: 999, now: 1700000000000 });
  assert.ok(a.results.length >= 1);
  assert.ok(b.results.length <= 50);
});

test('检索：空 query 不调 embedFn', async () => {
  const { store } = seedStore();
  let calls = 0;
  const search = createMemorySearch({ store, embedFn: async (t) => { calls += 1; return fakeEmbed(t); }, getMood: () => null });
  const r = await search.search({ query: '   ', now: 1700000000000 });
  assert.equal(r.lowConfidence, false);
  assert.equal(calls, 0);
});

test('检索：getMood 抛错时情绪系数退化为 1', async () => {
  const { store } = seedStore();
  const search = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => { throw new Error('boom'); } });
  const r = await search.search({ query: '奶茶', now: 1700000000000 });
  assert.ok(r.results.length >= 1);
  assert.equal(r.results[0].breakdown.mood, 1);
});

test('检索：calm 情绪标签同样参与偏置', async () => {
  const store = createMemoryStore({ file: ':memory:' });
  store.add({ kind: 'fact', text: '他今天很平静', at: 1700000000000, importance: 6, tags: ['calm'], embedding: fakeEmbed(['他今天很平静'])[0] });
  const search = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => ({ emotion: 'calm', intensity: 0.8 }) });
  const r = await search.search({ query: '他今天很平静', now: 1700000000000 });
  assert.ok(r.results[0].breakdown.mood > 1);
  store.close();
});

test('检索：recency 随天数指数衰减（τ=30 天）', async () => {
  const store = createMemoryStore({ file: ':memory:' });
  const v = fakeEmbed(['共同话题'])[0];
  store.add({ kind: 'event', text: '新的', at: 1700000000000, importance: 6, embedding: v });
  store.add({ kind: 'event', text: '旧的', at: 1700000000000 - 90 * 86400e3, importance: 6, embedding: v });
  const search = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => null });
  const r = await search.search({ query: '共同话题', now: 1700000000000 });
  const fresh = r.results.find((x) => x.text === '新的');
  const old = r.results.find((x) => x.text === '旧的');
  assert.ok(fresh.score > old.score);
  assert.ok(Math.abs(old.breakdown.recency - Math.exp(-3)) < 0.02);
  store.close();
});

test('检索：importance 非法值被存储层归一为 1（下限 0.05 钳制）', async () => {
  const store = createMemoryStore({ file: ':memory:' });
  const e = store.add({ kind: 'fact', text: '中性条目', at: 1700000000000, importance: NaN, embedding: fakeEmbed(['中性条目'])[0] });
  assert.equal(store.get(e.id).importance, 1);
  const search = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => null });
  const r = await search.search({ query: '中性条目', now: 1700000000000 });
  assert.equal(r.results[0].breakdown.importance, 0.1);
  store.close();
});

test('检索：clues 携带 hint 且非空', async () => {
  const ortho = createMemoryStore({ file: ':memory:' });
  const base = new Array(16).fill(0);
  ortho.add({ kind: 'fact', text: '线索条目内容', at: 1700000000000, importance: 9, embedding: Float32Array.from(base.map((_, i) => (i === 0 ? 1 : 0))) });
  const search = createMemorySearch({ store: ortho, embedFn: async () => [Float32Array.from(base.map((_, i) => (i === 1 ? 1 : 0)))], getMood: () => null });
  const r = await search.search({ query: '无关', now: 1700000000000 });
  assert.equal(r.lowConfidence, true);
  assert.ok(r.clues.length >= 1);
  assert.ok(r.clues.every((c) => typeof c.hint === 'string' && c.hint.length > 0));
  ortho.close();
});

// ---------- 7. 补充用例：工具层 ----------

test('工具：查询含"我"触发 selfRefBoost 仍正常返回', async () => {
  const store = createMemoryStore({ file: ':memory:' });
  store.add({ kind: 'fact', text: '我生日是3月5号', source: 'owner', importance: 8, embedding: fakeEmbed(['我生日是3月5号'])[0] });
  const search = createMemorySearch({ store, embedFn: fakeEmbed, getMood: () => null });
  const tools = buildSocialTools({ knowledge: null, memewiki: null, tts: null, mansui: null, permissions: null, current: { kind: 'private' }, config: {}, logger: null, key: 'private:1', memorySearch: search });
  const out = await tools.runSearchMemory({ query: '我的生日' });
  assert.ok(String(out).includes('备忘'));
  store.close();
});

test('工具：search 抛错时 runSearchMemory 返回 fail(failed)', async () => {
  const badSearch = { search: async () => { throw new Error('down'); } };
  const tools = buildSocialTools({ knowledge: null, memewiki: null, tts: null, mansui: null, permissions: null, current: { kind: 'private' }, config: {}, logger: null, key: 'private:1', memorySearch: badSearch });
  const out = await tools.runSearchMemory({ query: 'x' });
  assert.equal(out.ok, false);
  assert.equal(out.action, 'failed');
});

test('工具：无 memorySearch 时不注册 searchMemoryTool', () => {
  const tools = buildSocialTools({ knowledge: null, memewiki: null, tts: null, mansui: null, permissions: null, current: { kind: 'private' }, config: {}, logger: null, key: 'private:1' });
  assert.equal(tools.searchMemoryTool, null);
});

test('工具：buildToolset 收纳 search_memories 且名字唯一', () => {
  const memoryTool = { type: 'function', function: { name: 'search_memories' } };
  const knowledgeTool = { type: 'function', function: { name: 'search_local' } };
  const set = buildToolset({ knowledgeTool, searchMemoryTool: memoryTool });
  const names = set.map((x) => x.function.name);
  assert.ok(names.includes('search_memories'));
  assert.equal(new Set(names).size, names.length);
});

// ---------- 8. 补充用例：CAG ----------

test('CAG：两次完整组装——system 相同、user 随动态变化', () => {
  const args = { character: { card: baseCard }, screen: null, permissions: null, contacts: null, diary: null, milestones: null, tts: null, mansui: null };
  const base = { current: { kind: 'private' }, text: '在吗', kindNote: '你在 QQ 私聊里，和对方很熟。' };
  const a = { sys: buildLeanActorSystem(args), ctx: buildChatContext({ ...base, moodText: '开心', factsText: '备忘A' }) };
  const b = { sys: buildLeanActorSystem(args), ctx: buildChatContext({ ...base, moodText: '难过', factsText: '备忘B' }) };
  assert.equal(a.sys, b.sys);
  assert.notEqual(a.ctx.chatUser, b.ctx.chatUser);
});

test('CAG：动态参数为空时不残留空块', () => {
  const { chatUser } = buildChatContext({ current: { kind: 'private' }, text: '在吗' });
  assert.ok(!chatUser.includes('你现在：'));
  assert.ok(!chatUser.includes('临时许可'));
  assert.ok(!chatUser.includes('备忘'));
});

test('CAG：超长备忘被 clip 截断', () => {
  const longFacts = '主人让你记住的备忘：\n' + Array.from({ length: 100 }, (_, i) => `- 条目${i}：内容内容内容内容内容`).join('\n');
  const { chatUser } = buildChatContext({ current: { kind: 'private' }, text: 'x', factsText: longFacts });
  // 截断后不会包含完整末尾条目
  assert.ok(!chatUser.includes('条目99：内容内容内容内容内容'));
  assert.ok(chatUser.length < longFacts.length + 200);
});

test('CAG：permissionText 为空时不出现许可字样', () => {
  const { chatUser } = buildChatContext({ current: { kind: 'private' }, text: 'x', permissionText: '' });
  assert.ok(!chatUser.includes('许可'));
});
