import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../src/memory/store.js';
import { createMemoryWriter } from '../src/memory/writer.js';
import { createMemoryCommands } from '../src/memory/commands.js';

// 用真 store ':memory:'；writer 用真实现（无 embedFn，嵌入为 null 不影响逻辑）。
function makeStore() {
  return createMemoryStore({ file: ':memory:' });
}

function makeCommands(store, { writer, logger } = {}) {
  return createMemoryCommands({
    store,
    writer: writer ?? createMemoryWriter({ store }),
    logger: logger ?? { warn: () => {}, info: () => {} }
  });
}

// ---------- 回显 ----------

test('回显：命中返回清单 note——fact 按重要性排序且 ≤8 条 + stages + 统计', async () => {
  const store = makeStore();
  const archived = store.add({ kind: 'fact', text: '已归档的事', importance: 9 });
  store.archive(archived.id);
  store.add({ kind: 'fact', text: '主人在学吉他', importance: 8 });
  store.add({ kind: 'fact', text: '杂事A', importance: 6 });
  store.add({ kind: 'fact', text: '主人怕辣', importance: 5 });
  store.add({ kind: 'fact', text: '杂事B', importance: 4 });
  store.add({ kind: 'fact', text: '猫叫雪球', importance: 3 });
  store.add({ kind: 'fact', text: '杂事D', importance: 2.5 });
  store.add({ kind: 'fact', text: '杂事C', importance: 2 });
  store.add({ kind: 'fact', text: '垫底事实', importance: 1 });
  store.add({ kind: 'fact', text: '第9条', importance: 1.5 });
  store.upsertStage({ id: 's1', name: '刚认识', summary: '他总在深夜找我', at: 1 });
  store.upsertStage({ id: 's2', name: '熟络期', summary: '他开始说心里话', at: 2 });
  store.addLoop({ text: '上次说了一半的电影', at: 100 });
  store.addLoop({ text: '他搬家的事', at: 200 });

  const result = await makeCommands(store).handle('你记得我什么');
  assert.equal(result.handled, true);
  assert.ok(result.note.includes('主人在学吉他'), '含事实文本');
  // 重要性降序：8 > 6 > 5 > 4 > 3
  const order = ['主人在学吉他', '杂事A', '主人怕辣', '杂事B', '猫叫雪球'];
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(result.note.indexOf(order[i - 1]) < result.note.indexOf(order[i]), `按重要性排序 ${order[i - 1]} < ${order[i]}`);
  }
  assert.ok(!result.note.includes('垫底事实'), '9 条 active 只列前 8（垫底被截掉）');
  assert.ok(!result.note.includes('已归档的事'), 'archived 不进清单');
  assert.ok(result.note.includes('刚认识') && result.note.includes('熟络期'), '含 stage name+summary');
  assert.ok(result.note.includes('在记 9 条，归档 1 条，没放下的事 2 件'), '统计正确');
  assert.ok(result.note.includes('别念编号'), '含指令语');
  assert.ok(result.note.includes('用你自己的话'));
  store.close();
});

test('回显：称呼前缀与变体命中；疑问句「你记得我吗」不误触', async () => {
  const store = makeStore();
  const cmds = makeCommands(store);
  assert.equal((await cmds.handle('鱼鱼，你还记得我哪些')).handled, true);
  assert.equal((await cmds.handle('小鲸鱼 记得我')).handled, true);
  assert.equal((await cmds.handle('记得我啥')).handled, true);
  assert.equal((await cmds.handle('你记得我什么呀')).handled, true, '语气词尾不阻断');
  assert.equal(await cmds.handle('你记得我吗'), null, '是非问句交给正常对话');
  assert.equal(await cmds.handle('记得我吗'), null);
  store.close();
});

test('回显：空库给出「还没记下」清单 note', async () => {
  const store = makeStore();
  const result = await makeCommands(store).handle('你记得我啥');
  assert.equal(result.handled, true);
  assert.ok(result.note.includes('还没记下'));
  assert.ok(result.note.includes('在记 0 条'));
  store.close();
});

// ---------- 加权 ----------

test('加权：记住X很重要 → importance+2', async () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '主人养了一只叫雪球的猫', importance: 5 });
  const result = await makeCommands(store).handle('记住雪球很重要');
  assert.equal(result.handled, true);
  assert.ok(result.note.includes('看重点'));
  assert.equal(store.get(entry.id).importance, 7);
  store.close();
});

test('加权：X这条/这个/那事很重要 分支与「最」变体、10 封顶', async () => {
  const store = makeStore();
  const cmds = makeCommands(store);
  const guitar = store.add({ kind: 'fact', text: '主人在学吉他', importance: 9 });
  const spicy = store.add({ kind: 'fact', text: '主人怕辣', importance: 7 });
  assert.equal((await cmds.handle('吉他这条最重要')).handled, true);
  assert.equal(store.get(guitar.id).importance, 10, '9+2 封顶 10');
  assert.equal((await cmds.handle('怕辣这个很重要')).handled, true);
  assert.equal(store.get(spicy.id).importance, 9);
  store.close();
});

test('加权：称呼前缀命中', async () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '主人养了一只叫雪球的猫', importance: 5 });
  const result = await makeCommands(store).handle('鱼鱼，雪球这条很重要');
  assert.equal(result.handled, true);
  assert.equal(store.get(entry.id).importance, 7);
  store.close();
});

test('加权：未命中 → 问清楚 note，不改库', async () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '主人养了一只叫雪球的猫', importance: 5 });
  const result = await makeCommands(store).handle('记住麻将很重要');
  assert.equal(result.handled, true);
  assert.ok(result.note.includes('问清楚'));
  assert.equal(store.get(entry.id).importance, 5, '未命中不改重要性');
  store.close();
});

test('加权：仅指代无关键词（记住这条很重要）→ 不装记得', async () => {
  const store = makeStore();
  const result = await makeCommands(store).handle('记住这条很重要');
  assert.equal(result.handled, true);
  assert.ok(result.note.includes('问清楚'));
  store.close();
});

// ---------- 纠错（再巩固） ----------

test('纠错：文本包含关系命中 → reconsolidate 新条 active、旧条 archived', async () => {
  const store = makeStore();
  const old = store.add({ kind: 'fact', text: '主人养了一只猫', importance: 5 });
  const result = await makeCommands(store).handle('这条不对，主人养了两只猫');
  assert.equal(result.handled, true);
  assert.ok(result.note.includes('改过来了'));
  assert.equal(store.get(old.id).state, 'archived', '旧条归档');
  const active = store.list({ kind: 'fact', state: 'active' });
  assert.equal(active.length, 1);
  assert.equal(active[0].text, '主人养了两只猫');
  assert.equal(active[0].supersedes, old.id, '新条挂 supersedes');
  store.close();
});

test('纠错：关键词重合最多选中（而非仅共享「主人」的条目）', async () => {
  const store = makeStore();
  const drink = store.add({ kind: 'fact', text: '主人周末喜欢喝冰美式' });
  const fish = store.add({ kind: 'fact', text: '主人工作日要去钓鱼' });
  const result = await makeCommands(store).handle('那个不对，主人周末喝热拿铁');
  assert.equal(result.handled, true);
  assert.equal(store.get(drink.id).state, 'archived', '重合最多者被再巩固');
  assert.equal(store.get(fish.id).state, 'active', '仅共享「主人」的不动');
  store.close();
});

test('纠错：未命中（仅公共词重合）→ 说清楚点 note，不归档', async () => {
  const store = makeStore();
  const a = store.add({ kind: 'fact', text: '主人周末喜欢喝冰美式' });
  const b = store.add({ kind: 'fact', text: '主人工作日要去钓鱼' });
  const result = await makeCommands(store).handle('这条不对，主人其实怕高');
  assert.equal(result.handled, true);
  assert.ok(result.note.includes('说清楚点'));
  assert.equal(store.get(a.id).state, 'active');
  assert.equal(store.get(b.id).state, 'active');
  store.close();
});

test('纠错：纠正文本与原话相同 → reconsolidate 拒绝，note 说记得没错', async () => {
  const store = makeStore();
  const old = store.add({ kind: 'fact', text: '主人养了一只猫' });
  const result = await makeCommands(store).handle('这条不对，主人养了一只猫');
  assert.equal(result.handled, true);
  assert.ok(result.note.includes('其实一样'));
  assert.equal(store.get(old.id).state, 'active');
  store.close();
});

test('纠错：缺新文本或超 80 字 → 不命中（null）', async () => {
  const store = makeStore();
  const cmds = makeCommands(store);
  assert.equal(await cmds.handle('这条不对，'), null);
  assert.equal(await cmds.handle(`那个不对，${'长'.repeat(81)}`), null);
  store.close();
});

// ---------- 恢复 ----------

test('恢复：命中 → 归档条目回到 active', async () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '主人养了一只叫雪球的猫', importance: 5 });
  store.archive(entry.id);
  assert.equal(store.get(entry.id).state, 'archived');
  const result = await makeCommands(store).handle('恢复雪球');
  assert.equal(result.handled, true);
  assert.ok(result.note.includes('找回来了'));
  assert.equal(store.get(entry.id).state, 'active');
  store.close();
});

test('恢复：称呼前缀与空格变体', async () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '主人养了一只叫雪球的猫' });
  store.archive(entry.id);
  const cmds = makeCommands(store);
  assert.equal((await cmds.handle('鱼鱼，找回 雪球')).handled, true);
  assert.equal(store.get(entry.id).state, 'active');
  store.close();
});

test('恢复：未命中 → 说清楚点 note', async () => {
  const store = makeStore();
  const entry = store.add({ kind: 'fact', text: '主人养了一只叫雪球的猫' });
  store.archive(entry.id);
  const result = await makeCommands(store).handle('恢复麻将');
  assert.equal(result.handled, true);
  assert.ok(result.note.includes('说清楚点'));
  assert.equal(store.get(entry.id).state, 'archived');
  assert.equal(await makeCommands(store).handle('恢复'), null, '缺关键词不命中');
  store.close();
});

// ---------- 了结 ----------

test('了结：关最新一条 open loop', async () => {
  const store = makeStore();
  store.addLoop({ text: '旧挂念', at: 1000 });
  store.addLoop({ text: '新挂念', at: 2000 });
  const result = await makeCommands(store).handle('那事过去了');
  assert.equal(result.handled, true);
  assert.ok(result.note.includes('翻篇'));
  assert.equal(store.listLoops('open').length, 1);
  assert.equal(store.listLoops('open')[0].text, '旧挂念');
  assert.equal(store.listLoops('closed')[0].text, '新挂念', '最新一条被关');
  store.close();
});

test('了结：各变体均命中；无 open loop 也不抛', async () => {
  for (const phrase of ['不聊这个了', '不聊那事了', '不聊它了', '别提了', '这事过去了', '那个过去了']) {
    const store = makeStore();
    store.addLoop({ text: '随便一件事' });
    const result = await makeCommands(store).handle(phrase);
    assert.equal(result.handled, true, `变体「${phrase}」命中`);
    assert.equal(store.listLoops('open').length, 0, 'loop 已关');
    store.close();
  }
  const empty = makeStore();
  assert.equal((await makeCommands(empty).handle('别提了')).handled, true, '无 open loop 仍返回 handled');
  empty.close();
});

test('了结：普通「过去了」不误触', async () => {
  const store = makeStore();
  store.addLoop({ text: '随便一件事' });
  assert.equal(await makeCommands(store).handle('都过去了'), null);
  assert.equal(await makeCommands(store).handle('不聊了'), null);
  assert.equal(store.listLoops('open').length, 1);
  store.close();
});

// ---------- 边缘与健壮性 ----------

test('空文本 / 非字符串 / 无匹配命令 → null', async () => {
  const store = makeStore();
  const cmds = makeCommands(store);
  assert.equal(await cmds.handle(''), null);
  assert.equal(await cmds.handle('   '), null);
  assert.equal(await cmds.handle(undefined), null);
  assert.equal(await cmds.handle(42), null);
  assert.equal(await cmds.handle('今天天气不错'), null);
  store.close();
});

test('store/writer 异常：全部不抛，logger.warn 记 memory.commands.*', async () => {
  const broken = {
    list: () => { throw new Error('down'); },
    all: () => { throw new Error('down'); },
    listStages: () => { throw new Error('down'); },
    listLoops: () => { throw new Error('down'); },
    update: () => { throw new Error('down'); },
    restore: () => { throw new Error('down'); },
    closeLoop: () => { throw new Error('down'); },
    get: () => { throw new Error('down'); }
  };
  const brokenWriter = { reconsolidate: async () => { throw new Error('down'); } };
  const logs = [];
  const logger = { warn: (key, fields) => logs.push([key, fields]), info: () => {} };
  const cmds = makeCommands(broken, { writer: brokenWriter, logger });

  const echo = await cmds.handle('你记得我什么');
  assert.equal(echo.handled, true, '回显兜底 note');
  assert.ok(echo.note.includes('别装记得'));
  const imp = await cmds.handle('记住雪球很重要');
  assert.equal(imp.handled, true);
  assert.ok(imp.note.includes('问清楚'));
  const fix = await cmds.handle('这条不对，主人养了两只猫');
  assert.equal(fix.handled, true);
  assert.ok(fix.note.includes('说清楚点'));
  const restore = await cmds.handle('恢复雪球');
  assert.equal(restore.handled, true);
  assert.ok(restore.note.includes('说清楚点'));
  const close = await cmds.handle('别提了');
  assert.equal(close.handled, true);
  assert.ok(close.note.includes('翻篇'));
  assert.ok(logs.some(([key]) => String(key).startsWith('memory.commands.')), '异常全部记 warn');
});
