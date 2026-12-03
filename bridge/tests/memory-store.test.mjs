import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMemoryStore } from '../src/memory/store.js';

function makeStore(extra = {}) {
  return createMemoryStore({ file: ':memory:', ...extra });
}

test('add/get/update：条目入库、按 id 查回、patch 更新、同文去重', () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '主人喜欢鲸鱼娘', source: 'owner', importance: 3 });
  assert.ok(entry, 'add 返回条目');
  assert.match(entry.id, /^[0-9a-f]{24}$/, 'id 是 sha256 前 24 位十六进制');
  assert.equal(entry.kind, 'fact');
  assert.equal(entry.text, '主人喜欢鲸鱼娘');
  assert.equal(entry.state, 'active');
  assert.deepEqual(entry.tags, []);
  assert.equal(entry.embedding, null);

  assert.deepEqual(store.get(entry.id), entry, 'get 按 id 查回');

  const again = store.add({ kind: 'fact', text: '主人喜欢鲸鱼娘', source: 'owner' });
  assert.equal(again.id, entry.id, '同 kind+text+source 得到同一个 id，不重复建条目');
  assert.equal(store.list().length, 1);

  const updated = store.update(entry.id, { importance: 5, tags: ['喜好', '鲸鱼'], text: '主人喜欢鲸鱼娘（更新）' });
  assert.equal(updated.importance, 5);
  assert.deepEqual(updated.tags, ['喜好', '鲸鱼']);
  assert.equal(updated.text, '主人喜欢鲸鱼娘（更新）');
  assert.equal(store.get(entry.id).importance, 5, '更新已落库');
});

test('list：kind/stage/beforeAt/tags 过滤，按 at DESC 排序', () => {
  const store = makeStore();
  const old = store.add({ kind: 'fact', text: '早期事实', at: 100, stage: 's1', tags: ['猫'] });
  const mid = store.add({ kind: 'event', text: '中期事件', at: 200, stage: 's2', tags: ['狗'] });
  const latest = store.add({ kind: 'fact', text: '最新事实', at: 300, stage: 's1', tags: ['猫', '鲸鱼'] });

  const facts = store.list({ kind: 'fact' });
  assert.deepEqual(facts.map((e) => e.id), [latest.id, old.id], '按 kind 过滤且 at DESC');

  const s1 = store.list({ stage: 's1' });
  assert.deepEqual(s1.map((e) => e.id), [latest.id, old.id], '按 stage 过滤');

  const before = store.list({ beforeAt: 200 });
  assert.deepEqual(before.map((e) => e.id), [old.id], 'beforeAt 只保留更早的');

  const tagged = store.list({ tags: ['狗'] });
  assert.deepEqual(tagged.map((e) => e.id), [mid.id], 'tags 命中任一即返回');
  const multiTag = store.list({ tags: ['鲸鱼', '狗'] });
  assert.deepEqual(multiTag.map((e) => e.id).sort(), [mid.id, latest.id].sort(), '多个 tag 任一命中');

  assert.equal(store.list({ limit: 2 }).length, 2, 'limit 生效');
  assert.deepEqual(store.all({ state: 'active' }).map((e) => e.id), [latest.id, mid.id, old.id], 'all 返回全部');
  assert.equal(store.all({ state: 'active', limit: 1 }).length, 1, 'all 支持 limit');
});

test('archive/restore：切换 state 并在 list 过滤中生效', () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '要归档的事实' });
  assert.equal(store.list({ state: 'active' }).length, 1);

  const archived = store.archive(entry.id);
  assert.equal(archived.state, 'archived');
  assert.equal(store.list({ state: 'active' }).length, 0, 'active 列表不再含归档条目');
  assert.equal(store.list({ state: 'archived' }).length, 1, 'archived 列表包含它');

  const restored = store.restore(entry.id);
  assert.equal(restored.state, 'active');
  assert.equal(store.list({ state: 'active' }).length, 1);
  assert.equal(store.list({ state: 'archived' }).length, 0);
});

test('stages：upsert/查/列，重复 upsert 覆盖更新', () => {
  const store = makeStore();
  const s1 = store.upsertStage({ id: 'stage-a', name: '磨合期', span: '第1-30天', summary: '互相试探', at: 100 });
  assert.equal(s1.id, 'stage-a');
  assert.equal(s1.summary, '互相试探');
  assert.deepEqual(store.getStage('stage-a'), s1);

  const s2 = store.upsertStage({ id: 'stage-b', name: '熟悉期', summary: '话变多了', at: 200 });
  const list = store.listStages();
  assert.deepEqual(list.map((s) => s.id), ['stage-b', 'stage-a'], '按 at DESC 排列');

  const s1b = store.upsertStage({ id: 'stage-a', name: '磨合期（完）', summary: '更新后的总结', at: 300 });
  assert.equal(s1b.summary, '更新后的总结');
  assert.equal(store.listStages().length, 2, 'upsert 不新增重复 stage');
});

test('loops：开环、闭环、按状态查询', () => {
  const store = makeStore();
  const id = store.addLoop({ text: '他说要给我买显卡', at: 100 });
  assert.match(id, /^[0-9a-f]{24}$/);
  assert.equal(store.addLoop({ text: '他说要给我买显卡' }), id, '同文本返回同一个 loop id');

  const open = store.listLoops('open');
  assert.equal(open.length, 1);
  assert.equal(open[0].status, 'open');
  assert.equal(open[0].closedAt, 0);

  const closed = store.closeLoop(id, 500);
  assert.equal(closed.status, 'closed');
  assert.equal(closed.closedAt, 500);
  assert.equal(store.listLoops('open').length, 0);
  assert.equal(store.listLoops('closed').length, 1);
});

test('rehearsals：due 查询只出到期项，可移除', () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '要复习的事实' });
  const due = store.scheduleRehearsal({ entryId: entry.id, dueAt: 1000, intervalDays: 2 });
  assert.equal(due.entryId, entry.id);
  assert.equal(due.intervalDays, 2);

  const future = store.scheduleRehearsal({ entryId: entry.id, dueAt: 999999, intervalDays: 1 });
  const dueList = store.dueRehearsals(5000);
  assert.deepEqual(dueList.map((r) => r.id), [due.id], '只返回 dueAt <= at 的项，按 dueAt ASC');

  assert.equal(store.removeRehearsal(due.id), true);
  assert.equal(store.removeRehearsal(due.id), false, '重复删除返回 false');
  assert.equal(store.dueRehearsals(5000).length, 0);
  assert.equal(store.dueRehearsals(9999999).length, 1, '到期时未来项出现');
});

test('markRecalled：strength +0.15 封顶 1，lastRecalledAt 更新', () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '强化测试', strength: 0.5 });
  const recalled = store.markRecalled(entry.id, 1234);
  assert.ok(Math.abs(recalled.strength - 0.65) < 1e-9, '0.5 + 0.15 = 0.65');
  assert.equal(recalled.lastRecalledAt, 1234);

  const full = store.add({ kind: 'fact', text: '已满强度', strength: 1 });
  const capped = store.markRecalled(full.id, 1234);
  assert.equal(capped.strength, 1, '封顶 1 不再涨');
});

test('embedding：Float32Array 以 BLOB 存库并原样读回', () => {
  const store = makeStore();
  const vector = new Float32Array([1.5, -2.25, 3, 0.125]);
  const entry = store.add({ kind: 'fact', text: '带向量的条目', embedding: vector });
  const back = store.get(entry.id);
  assert.ok(back.embedding instanceof Float32Array, '读回是 Float32Array');
  assert.deepEqual([...back.embedding], [...vector], '数值逐位一致');

  const cleared = store.update(entry.id, { embedding: null });
  assert.equal(cleared.embedding, null, 'embedding 可清空为 NULL');

  const fromArray = store.add({ kind: 'fact', text: '数组向量', embedding: [0.5, 1.25] });
  assert.deepEqual([...store.get(fromArray.id).embedding], [0.5, 1.25], '普通数组也转 Float32 存');
});

test('migrateLegacy：facts/diary 导入、源文件备份、幂等', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-memory-migrate-'));
  const factsFile = path.join(dir, 'facts.json');
  const diaryFile = path.join(dir, 'diary.json');
  fs.writeFileSync(factsFile, JSON.stringify({ items: [{ text: '主人喜欢鲸鱼娘', at: 111 }] }), 'utf8');
  fs.writeFileSync(diaryFile, JSON.stringify([{ text: '今天一起看了动画', at: 222, kind: 'daily', date: '2026-11-27' }]), 'utf8');

  const embedCalls = [];
  const store = makeStore({
    embedFn: async (texts) => {
      embedCalls.push(texts);
      return texts.map(() => [0.1, 0.2, 0.3, 0.4]);
    }
  });

  const first = await store.migrateLegacy({ factsFile, diaryFile });
  assert.deepEqual(first, { imported: 2, migrated: true });
  assert.equal(store.list().length, 2);

  const fact = store.list({ kind: 'fact' })[0];
  assert.equal(fact.importance, 3);
  assert.equal(fact.source, 'owner');
  assert.equal(fact.at, 111);
  assert.ok(fact.embedding instanceof Float32Array, 'embedFn 的结果写进了条目');
  assert.equal(fact.embedding.length, 4);

  const event = store.list({ kind: 'event' })[0];
  assert.equal(event.importance, 2);
  assert.equal(event.source, 'diary');
  assert.equal(event.at, 222);

  assert.equal(embedCalls.length, 1, '2 条只打一批');
  assert.deepEqual(embedCalls[0], ['主人喜欢鲸鱼娘', '今天一起看了动画']);

  assert.equal(fs.existsSync(factsFile), false, 'facts.json 已 rename 走');
  assert.equal(fs.existsSync(diaryFile), false, 'diary.json 已 rename 走');
  const backups = fs.readdirSync(dir).filter((name) => name.includes('.bak-'));
  assert.equal(backups.length, 2, '两个源文件各留一份备份');
  const bakFacts = backups.find((name) => name.startsWith('facts.json.bak-'));
  assert.ok(bakFacts, '备份命名 <原文件名>.bak-<时间戳>');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, bakFacts), 'utf8')).items[0].text, '主人喜欢鲸鱼娘', '备份内容完整');
  assert.match(bakFacts, /^facts\.json\.bak-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/, '时间戳为 ISO 风格');

  const second = await store.migrateLegacy({ factsFile, diaryFile });
  assert.deepEqual(second, { imported: 0, migrated: false }, '第二次跑幂等跳过');
  assert.equal(store.list().length, 2, '条目数不变');
  assert.equal(embedCalls.length, 1, '第二次不再调 embedFn');
});

test('migrateLegacy：moments/milestones 存在时同样导入', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-memory-migrate2-'));
  const momentsFile = path.join(dir, 'moments.json');
  const milestonesFile = path.join(dir, 'milestones.json');
  fs.writeFileSync(momentsFile, JSON.stringify([{ what: '第一张合影', at: 333 }]), 'utf8');
  fs.writeFileSync(milestonesFile, JSON.stringify([{ what: '认识一百天', at: 444 }]), 'utf8');

  const store = makeStore();
  const result = await store.migrateLegacy({ momentsFile, milestonesFile });
  assert.equal(result.imported, 2);
  assert.equal(result.migrated, true);

  const moment = store.list({ kind: 'moment' })[0];
  assert.equal(moment.text, '第一张合影');
  assert.equal(moment.importance, 3);
  const milestone = store.list({ kind: 'milestone' })[0];
  assert.equal(milestone.text, '认识一百天');
  assert.equal(milestone.importance, 4);
});

test('migrateLegacy：embedFn 失败容忍，不阻断迁移', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-memory-migrate3-'));
  const factsFile = path.join(dir, 'facts.json');
  fs.writeFileSync(factsFile, JSON.stringify({ items: [{ text: '没有向量的条目', at: 1 }] }), 'utf8');

  const store = makeStore({ embedFn: async () => { throw new Error('embed down'); } });
  const result = await store.migrateLegacy({ factsFile });
  assert.deepEqual(result, { imported: 1, migrated: true }, '嵌入失败不影响导入');
  const entry = store.list({ kind: 'fact' })[0];
  assert.equal(entry.embedding, null, 'embedding 留 NULL');
  assert.equal(fs.existsSync(factsFile), false, '备份仍然执行');
});

test('migrateLegacy：空源文件不备份，但标记已迁移', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-memory-migrate4-'));
  const factsFile = path.join(dir, 'facts.json');
  fs.writeFileSync(factsFile, JSON.stringify({ items: [] }), 'utf8');

  const store = makeStore();
  const result = await store.migrateLegacy({ factsFile });
  assert.deepEqual(result, { imported: 0, migrated: true });
  assert.equal(fs.existsSync(factsFile), true, '空文件原样保留');

  const again = await store.migrateLegacy({ factsFile });
  assert.deepEqual(again, { imported: 0, migrated: false }, '已迁移标记生效');
});

test('close：可安全关闭，重复 close 不崩', () => {
  const store = makeStore();
  store.add({ kind: 'fact', text: '关闭前最后一条' });
  store.close();
  store.close();
  assert.equal(store.get('anything'), null, '关闭后查询安全返回 null');
});
