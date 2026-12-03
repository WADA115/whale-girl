import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../src/memory/store.js';
import { createMemoryWriter } from '../src/memory/writer.js';
import { createOpenLoops, buildOpeningText } from '../src/memory/open-loops.js';
import { createRehearsal, buildLinesPrompt, parseLines } from '../src/memory/rehearsal.js';

// 第三批：open loops（没说完的话）+ 间隔复述。

const DAY = 86400e3;

function makeStore() {
  return createMemoryStore({ file: ':memory:' });
}

function makeLoops(store) {
  return createOpenLoops({ store });
}

function makeRehearsal(store) {
  return createRehearsal({ store });
}

function vectorEmbed() {
  return async (texts) => (Array.isArray(texts) ? texts : []).map((t) => {
    const key = String(t ?? '');
    const v = new Array(16).fill(0);
    for (const ch of key) v[ch.codePointAt(0) % 16] += 1;
    const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / n);
  });
}

function makeWriter(store) {
  return createMemoryWriter({ store, embedFn: vectorEmbed(), logger: null });
}

// ---------- open loops：捕获 / 了结 ----------

test('capture：命中「没说完的话」规则 → 建 open loop，主题为原文截 60 字', () => {
  const store = makeStore();
  const loops = makeLoops(store);
  const hits = ['先不说这个', '回头聊', '下次讲', '改天说吧', '以后说', '有空再聊', '这个先记着', '这个先放着', '晚点再说', '之后再说'];
  for (const text of hits) {
    const result = loops.capture({ text, now: 1000 });
    assert.equal(result.captured, true, `${text} 应命中`);
    assert.ok(result.id, '返回 loop id');
  }
  const open = store.listLoops('open', 20);
  assert.equal(open.length, hits.length);
  assert.deepEqual(open.map((row) => row.text).sort(), [...hits].sort());
  store.close();
});

test('capture：不命中的文本不建 loop', () => {
  const store = makeStore();
  const loops = makeLoops(store);
  for (const text of ['明天见', '我出门了', '吃了吗', '再玩十分钟', '现在就说']) {
    const result = loops.capture({ text, now: 1000 });
    assert.equal(result.captured, false, `${text} 不应命中`);
    assert.equal(result.id, null);
  }
  assert.equal(store.listLoops('open').length, 0);
  store.close();
});

test('capture：主题截 60 字；store 幂等（同文本两次只一条）', () => {
  const store = makeStore();
  const loops = makeLoops(store);
  const long = `这个先记着：${'很'.repeat(100)}`;
  const first = loops.capture({ text: long, now: 1000 });
  const second = loops.capture({ text: long, now: 2000 });
  assert.equal(first.captured, true);
  assert.equal(second.captured, true);
  assert.equal(first.id, second.id, '同文本同 id（按文本哈希幂等）');
  const open = store.listLoops('open');
  assert.equal(open.length, 1, '同文本两次只一条');
  assert.equal(open[0].text.length, 60, '主题截 60 字');
  store.close();
});

test('settle：命中了结规则 → 关闭最新一条 open loop；不命中不关闭', () => {
  const store = makeStore();
  const loops = makeLoops(store);
  const a = loops.capture({ text: '话题A下次说', now: 1000 });
  const b = loops.capture({ text: '话题B回头聊', now: 2000 });

  const miss = loops.settle({ text: '随便聊聊天气', now: 3000 });
  assert.equal(miss.settled, false, '不命中不关闭');
  assert.equal(store.listLoops('open').length, 2);

  const hit = loops.settle({ text: '好了好了，搞定了', now: 4000 });
  assert.equal(hit.settled, true);
  assert.equal(hit.id, b.id, '关闭的是最新一条（at 最大的）');
  const open = store.listLoops('open');
  assert.equal(open.length, 1);
  assert.equal(open[0].id, a.id, '旧的一条仍 open');
  const closed = store.listLoops('closed');
  assert.equal(closed.length, 1);
  assert.equal(closed[0].id, b.id);
  store.close();
});

test('settle：了结词命中但没有任何 open loop → settled=false 不抛', () => {
  const store = makeStore();
  const loops = makeLoops(store);
  assert.deepEqual(loops.settle({ text: '那事过去了' }), { settled: false, id: null });
  store.close();
});

test('listOpen：默认 3 条上限，只返回 open', () => {
  const store = makeStore();
  const loops = makeLoops(store);
  for (let i = 1; i <= 5; i += 1) loops.capture({ text: `话题${i}回头聊`, now: i });
  assert.equal(loops.listOpen().length, 3);
  assert.equal(loops.listOpen(5).length, 5);
  store.close();
});

// ---------- open loops：开场白纯函数 ----------

test('buildOpeningText：有 open loops 时输出开场白；无则空串', () => {
  const text = buildOpeningText({ loops: [{ text: '没说完的话题甲' }, { text: '没说完的话题乙' }], limit: 2 });
  assert.ok(text.includes('上次还没说完的：'));
  assert.ok(text.includes('- 没说完的话题甲'));
  assert.ok(text.includes('- 没说完的话题乙'));
  assert.ok(text.includes('（只是记挂着，别硬问；他提起再说。）'));
  assert.equal(buildOpeningText({ loops: [] }), '', '无 loop 返回空串');
  assert.equal(buildOpeningText({ loops: null }), '', '非数组安全');
});

test('buildOpeningText：limit 截断；空文本 loop 跳过', () => {
  const text = buildOpeningText({ loops: [{ text: '甲' }, { text: '乙' }, { text: '   ' }], limit: 2 });
  assert.ok(text.includes('- 甲'));
  assert.ok(text.includes('- 乙'));
  assert.ok(!text.includes('-  '), '空文本不计入');
});

test('openLoops.buildOpeningText（工厂方法）：从 store 读 open loops 注入开场白', () => {
  const store = makeStore();
  const loops = makeLoops(store);
  assert.equal(loops.buildOpeningText({ limit: 2 }), '', '无 loop → 空串');
  loops.capture({ text: '那个话题以后说', now: 1000 });
  const text = loops.buildOpeningText({ limit: 2 });
  assert.ok(text.includes('上次还没说完的：'));
  assert.ok(text.includes('- 那个话题以后说'));
  store.close();
});

// ---------- 复述：排程 / prompt / 解析 ----------

test('scheduleForEntry：importance 4 不排、5 排（dueAt = at + 1 天，intervalDays 1）', () => {
  const store = makeStore();
  const rehearsal = makeRehearsal(store);
  const at = 1_000_000;
  assert.equal(rehearsal.scheduleForEntry({ entryId: 'low', importance: 4, at }), null);
  assert.equal(store.dueRehearsals(at + DAY, 10).length, 0, 'importance 4 无日程');

  const row = rehearsal.scheduleForEntry({ entryId: 'high', importance: 5, at });
  assert.ok(row, 'importance 5 排上日程');
  assert.equal(row.entryId, 'high');
  assert.equal(row.dueAt, at + DAY);
  assert.equal(row.intervalDays, 1);
  const due = store.dueRehearsals(at + DAY, 10);
  assert.equal(due.length, 1);
  assert.equal(due[0].entryId, 'high');
  store.close();
});

test('scheduleForEntry：空 entryId / 非数字 importance → null 不排', () => {
  const store = makeStore();
  const rehearsal = makeRehearsal(store);
  assert.equal(rehearsal.scheduleForEntry({ entryId: '', importance: 5, at: 1 }), null);
  assert.equal(rehearsal.scheduleForEntry({ entryId: 'x', importance: Number.NaN, at: 1 }), null);
  assert.equal(store.dueRehearsals(Date.now(), 10).length, 0);
  store.close();
});

test('buildLinesPrompt：system 含口吻指令、user 含全部条目与「不编号」要求', () => {
  const { system, user } = buildLinesPrompt([
    { id: 'a', text: '主人喜欢鲸鱼娘' },
    { id: 'b', text: '每周五晚一起打游戏' }
  ]);
  assert.ok(system.includes('自然想起'));
  assert.ok(system.includes('口吻'));
  assert.ok(system.includes('鱼鱼'));
  assert.ok(user.includes('主人喜欢鲸鱼娘'));
  assert.ok(user.includes('每周五晚一起打游戏'));
  assert.ok(user.includes('不要编号'));
  assert.ok(user.includes('一行'));
  assert.equal(typeof system, 'string');
  assert.equal(typeof user, 'string');
});

test('buildLinesPrompt：空/无文本条目被过滤', () => {
  const { user } = buildLinesPrompt([{ id: 'a', text: '   ' }, { id: 'b', text: '有效条目' }, null]);
  assert.ok(user.includes('有效条目'));
  assert.ok(!user.includes('undefined'));
});

test('parseLines：按行序对应 entries 顺序 → [{entryId, text}]', () => {
  const entries = [{ id: 'A' }, { id: 'B' }, { id: 'C' }];
  assert.deepEqual(parseLines('台词甲\n台词乙\n台词丙', entries), [
    { entryId: 'A', text: '台词甲' },
    { entryId: 'B', text: '台词乙' },
    { entryId: 'C', text: '台词丙' }
  ]);
});

test('parseLines：行数不足/多余时截断（以 entries 数为上限）', () => {
  const entries = [{ id: 'A' }, { id: 'B' }];
  assert.deepEqual(parseLines('只有一句', entries), [{ entryId: 'A', text: '只有一句' }]);
  assert.deepEqual(parseLines('甲\n乙\n丙\n丁', entries), [
    { entryId: 'A', text: '甲' },
    { entryId: 'B', text: '乙' }
  ]);
  assert.deepEqual(parseLines('', entries), []);
  assert.deepEqual(parseLines(null, entries), []);
});

test('parseLines：空行跳过但保持行序对应（空行占位不位移）', () => {
  const entries = [{ id: 'A' }, { id: 'B' }, { id: 'C' }];
  assert.deepEqual(parseLines('台词甲\n\n台词丙', entries), [
    { entryId: 'A', text: '台词甲' },
    { entryId: 'C', text: '台词丙' } // 第二行空 → B 无台词；第三行仍对应 C
  ]);
});

// ---------- 复述：consume 间隔推进 ----------

test('consume：移除 due 日程并按间隔 ×1.5 向上取整重排（1→2→3→5）', () => {
  const store = makeStore();
  const rehearsal = makeRehearsal(store);
  const entryId = 'entry-1';
  const at = 1_000_000;
  rehearsal.scheduleForEntry({ entryId, importance: 5, at });

  let now = at + DAY; // 第一次到期
  const growth = [];
  for (let round = 0; round < 3; round += 1) {
    const result = rehearsal.consume({ entryId, now });
    assert.equal(result.consumed, true);
    growth.push(result.intervalDays);
    assert.equal(result.nextDueAt, now + result.intervalDays * DAY);
    // 旧 due 日程已移除，新日程在 nextDueAt 到期
    assert.equal(store.dueRehearsals(now, 10).some((row) => row.entryId === entryId), false, '旧日程已移除');
    const next = store.dueRehearsals(result.nextDueAt, 10).filter((row) => row.entryId === entryId);
    assert.equal(next.length, 1);
    assert.equal(next[0].intervalDays, result.intervalDays);
    now = result.nextDueAt;
  }
  assert.deepEqual(growth, [2, 3, 5], '1→2、2→3、3→5');
  store.close();
});

test('consume：间隔上限 90 天', () => {
  const store = makeStore();
  const rehearsal = makeRehearsal(store);
  const at = 1_000_000;
  store.scheduleRehearsal({ entryId: 'old', dueAt: at, intervalDays: 80 });
  const result = rehearsal.consume({ entryId: 'old', now: at });
  assert.equal(result.consumed, true);
  assert.equal(result.intervalDays, 90, '80×1.5=120 → 上限 90');
  assert.equal(result.nextDueAt, at + 90 * DAY);
  store.close();
});

test('consume：没有 due 日程 → consumed=false 且不新建日程', () => {
  const store = makeStore();
  const rehearsal = makeRehearsal(store);
  const result = rehearsal.consume({ entryId: 'ghost', now: Date.now() });
  assert.equal(result.consumed, false);
  assert.equal(store.dueRehearsals(Date.now() + 90 * DAY, 10).length, 0);
  store.close();
});

// ---------- writer 钩子：重要新备忘自动排复述 ----------

test('writer 钩子：addFact（importance 5）入库后 dueRehearsals 有 1 天后的复述记录', async () => {
  const store = makeStore();
  const writer = makeWriter(store);
  const result = await writer.addFact('主人喜欢鲸鱼娘');
  assert.equal(result.action, 'new');
  const due = store.dueRehearsals(Date.now() + 2 * DAY, 10).filter((row) => row.entryId === result.id);
  assert.equal(due.length, 1, '新重要备忘自动排上复述日程');
  assert.equal(due[0].intervalDays, 1);
  assert.ok(due[0].dueAt <= Date.now() + 2 * DAY, 'dueAt 为写入时刻 + 1 天');
  store.close();
});

test('writer 钩子：importance 3 的提取事实不排复述；confirm 不重复排', async () => {
  const store = makeStore();
  const writer = makeWriter(store);
  const added = await writer.addExtractedFacts(['提取的低重要度事实']);
  assert.equal(added.added, 1);
  const extractedEntry = store.list({ kind: 'fact' })[0];
  assert.equal(
    store.dueRehearsals(Date.now() + 2 * DAY, 10).some((row) => row.entryId === extractedEntry.id),
    false,
    'importance 3 不排复述'
  );

  const first = await writer.addFact('主人喜欢鲸鱼娘');
  const second = await writer.addFact('主人喜欢鲸鱼娘');
  assert.equal(second.action, 'confirm', '同文本走确认');
  const due = store.dueRehearsals(Date.now() + 2 * DAY, 10).filter((row) => row.entryId === first.id);
  assert.equal(due.length, 1, 'confirm 分支不重复排日程');
  store.close();
});

// ---------- 异常防护 ----------

test('open-loops / rehearsal：store 抛错时全部安全返回，不抛异常', () => {
  const broken = {
    addLoop: () => { throw new Error('down'); },
    listLoops: () => { throw new Error('down'); },
    closeLoop: () => { throw new Error('down'); },
    scheduleRehearsal: () => { throw new Error('down'); },
    dueRehearsals: () => { throw new Error('down'); },
    removeRehearsal: () => { throw new Error('down'); }
  };
  const loops = createOpenLoops({ store: broken });
  assert.deepEqual(loops.capture({ text: '下次再说' }), { captured: false, id: null });
  assert.deepEqual(loops.settle({ text: '好了' }), { settled: false, id: null });
  assert.deepEqual(loops.listOpen(), []);
  assert.equal(loops.buildOpeningText(), '');

  const rehearsal = createRehearsal({ store: broken });
  assert.equal(rehearsal.scheduleForEntry({ entryId: 'x', importance: 5, at: 1 }), null);
  assert.deepEqual(rehearsal.consume({ entryId: 'x', now: 1 }), { consumed: false });
});
