import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { splitBubbles, delayMs, sendHumanReply } from '../src/runtime/speech.js';
import { createRhythmStore, delayProfile } from '../src/runtime/rhythm.js';

test('没有换行就是一条', () => {
  assert.deepEqual(splitBubbles('在，咋了'), ['在，咋了']);
});

test('她写下的换行就是节奏', () => {
  assert.deepEqual(splitBubbles('在。\n刚看到消息。\n你那边怎么样？'), [
    '在。',
    '刚看到消息。',
    '你那边怎么样？'
  ]);
});

test('空文本不发送', () => {
  assert.deepEqual(splitBubbles('   '), []);
});
test('说到一半被新消息打断，剩余气泡不再发', async () => {
  const sent = [];
  let count = 0;
  const delivery = await sendHumanReply({
    gateway: { sendText: async (kind, id, text) => { sent.push(text); count += 1; } },
    kind: 'private',
    id: '1',
    text: '第一句\n第二句\n第三句',
    timing: false,
    interrupted: () => count > 0
  });
  assert.deepEqual(sent, ['第一句']);
  assert.equal(delivery.interrupted, true);
  assert.equal(delivery.deliveredText, '第一句');
});
test('表情主路径和 fallback 都失败时，文字仍算送达', async () => {
  const sent = [];
  const delivery = await sendHumanReply({
    gateway: {
      sendText: async (_kind, _id, text) => { sent.push(text); },
      sendMessage: async () => { throw new Error('sticker down'); }
    },
    kind: 'private',
    id: '1',
    text: '先回一句。',
    sticker: { md5: 'a'.repeat(32), desc: '表情' },
    timing: false
  });
  assert.deepEqual(sent, ['先回一句。']);
  assert.equal(delivery.stickerSent, false);
});
test('120 字长回复按标点拆泡且无超长单泡', () => {
  const text = Array.from({ length: 12 }, (_, i) => `第${i + 1}句话说得比较长一点。`).join('');
  assert.ok(text.length >= 120, `构造文本应 ≥120 字，实际 ${text.length}`);
  const bubbles = splitBubbles(text, { maxCharsPerBubble: 40 });
  assert.ok(bubbles.length > 1, '长文本应拆成多泡');
  for (const bubble of bubbles) assert.ok(bubble.length <= 40, `单泡超长：${bubble.length} 字`);
  assert.equal(bubbles.join(''), text, '按标点拆分不应丢字');
});
test('气泡超 maxBubbles 截断丢弃尾部，不压成一条长消息', () => {
  assert.deepEqual(splitBubbles('第一句\n第二句\n第三句\n第四句', { maxBubbles: 2 }), ['第一句', '第二句']);
  const text = Array.from({ length: 12 }, (_, i) => `第${i + 1}句话说得比较长一点。`).join('');
  const bubbles = splitBubbles(text, { maxBubbles: 2, maxCharsPerBubble: 28 });
  assert.equal(bubbles.length, 2);
  for (const bubble of bubbles) assert.ok(bubble.length <= 28, `单泡超长：${bubble.length} 字`);
  assert.ok(bubbles.join('').length < text.length, '尾部应被丢弃');
});
test('splitBubbles opts 缺省：不切长度、不限泡数（与现状一致）', () => {
  const text = Array.from({ length: 12 }, (_, i) => `第${i + 1}句话说得比较长一点。`).join('');
  assert.deepEqual(splitBubbles(text), [text]);
  assert.deepEqual(splitBubbles('在。\n刚看到消息。'), ['在。', '刚看到消息。']);
});
test('delayMs：深夜 pause 系数 1.25，hour 缺省不降速', () => {
  const chars = '今天过得怎么样呀，快跟我说说嘛。';
  const day = delayMs(chars, { mode: 'pause', hour: 14 });
  const night = delayMs(chars, { mode: 'pause', hour: 23 });
  assert.equal(night, Math.round(day * 1.25));
  assert.ok(night > day, '深夜应更慢');
  // 边界：23/6 点算深夜，22/7 点算日间
  assert.equal(delayMs(chars, { mode: 'pause', hour: 6 }), night);
  assert.equal(delayMs(chars, { mode: 'pause', hour: 22 }), day);
  assert.equal(delayMs(chars, { mode: 'pause', hour: 7 }), day);
  assert.equal(delayMs(chars, { mode: 'pause' }), day);
});
test('delayMs：深夜 typing 上限降到 1400', () => {
  const chars = '字'.repeat(60);
  assert.equal(delayMs(chars, { mode: 'typing', hour: 14 }), 2140);
  assert.equal(delayMs(chars, { mode: 'typing', hour: 23 }), 1400);
  assert.equal(delayMs(chars, { mode: 'typing' }), 2140);
});
test('sendHumanReply 带 opts：120 字回复 ≤2 泡且无超长单泡', async () => {
  const sent = [];
  const text = Array.from({ length: 12 }, (_, i) => `第${i + 1}句话说得比较长一点。`).join('');
  const delivery = await sendHumanReply({
    gateway: { sendText: async (_kind, _id, bubble) => { sent.push(bubble); } },
    kind: 'private',
    id: '1',
    text,
    timing: false,
    opts: { maxBubbles: 2, maxCharsPerBubble: 28 }
  });
  assert.equal(sent.length, 2);
  for (const bubble of sent) assert.ok(bubble.length <= 28, `单泡超长：${bubble.length} 字`);
  assert.equal(delivery.bubbles, 2);
  assert.equal(delivery.deliveredText, sent.join('\n'));
});
test('sendHumanReply 气泡超 maxBubbles 截断丢弃尾部', async () => {
  const sent = [];
  await sendHumanReply({
    gateway: { sendText: async (_kind, _id, bubble) => { sent.push(bubble); } },
    kind: 'private',
    id: '1',
    text: '第一句\n第二句\n第三句',
    timing: false,
    opts: { maxBubbles: 2 }
  });
  assert.deepEqual(sent, ['第一句', '第二句']);
});

// ── rhythm（P1-2 延迟镜像，与语音侧共享）──────────────────────────

test('rhythm：observe 记录 + medianDelay 中位数，无数据/其他 key 返回 null', () => {
  const store = createRhythmStore({ file: '' });
  assert.equal(store.medianDelay('u1'), null);
  store.observe('u1', 1000);
  store.observe('u1', 2000);
  store.observe('u1', 3000);
  assert.equal(store.medianDelay('u1'), 2000);
  assert.equal(store.medianDelay('other'), null);
  assert.equal(store.medianDelay(''), null);
  store.observe('', 500); // 空 key 不记录
  assert.equal(store.medianDelay(''), null);
});

test('rhythm：离群剔除（0、负数、>10min、非数字不记录；恰好 10min 记录）', () => {
  const store = createRhythmStore({ file: '' });
  store.observe('u1', 0);
  store.observe('u1', -5);
  store.observe('u1', 10 * 60 * 1000 + 1); // 600001 > 10min
  store.observe('u1', NaN);
  store.observe('u1', '十二秒');
  store.observe('u1', {});
  assert.equal(store.medianDelay('u1'), null);
  store.observe('u1', 10 * 60 * 1000); // 恰好 10min → 记录
  assert.equal(store.medianDelay('u1'), 600000);
  store.observe('u1', 1500);
  assert.equal(store.medianDelay('u1'), 300750); // (1500+600000)/2
});

test('rhythm：滚动只留最近 20 次，中位数取最近窗口', () => {
  const store = createRhythmStore({ file: '' });
  for (let i = 1; i <= 25; i += 1) store.observe('u1', i * 1000);
  // 最近 20 次 = 6s..25s，中位数 = (15+16)/2 = 15.5s
  assert.equal(store.medianDelay('u1'), 15500);
});

test('rhythm：持久化到文件，重开可读；写失败静默降级内存态', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rhythm-test-'));
  const file = path.join(dir, 'rhythm.json');
  const a = createRhythmStore({ file });
  a.observe('u1', 1000);
  a.observe('u1', 2000);
  a.observe('u1', 3000);
  const b = createRhythmStore({ file }); // 重开：从盘上读回
  assert.equal(b.medianDelay('u1'), 2000);
  assert.equal(b.snapshot().u1.samples.length, 3);
  // 写失败降级：file 的父路径是普通文件 → mkdir 失败 → 不抛异常、内存态照常、logger 收到告警
  const blocker = path.join(dir, 'blocker');
  fs.writeFileSync(blocker, 'x');
  const warns = [];
  const c = createRhythmStore({ file: path.join(blocker, 'rhythm.json'), logger: { warn: (...args) => warns.push(args) } });
  c.observe('u1', 500);
  assert.equal(c.medianDelay('u1'), 500);
  assert.ok(warns.length > 0, '写失败应记 warn');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('delayProfile：中位数 clamp 0.8s–8s，null/0/非法 → 不调整', () => {
  assert.equal(delayProfile(2000), 2000);
  assert.equal(delayProfile(800), 800);
  assert.equal(delayProfile(500), 800);      // 下界 clamp 0.8s
  assert.equal(delayProfile(8000), 8000);
  assert.equal(delayProfile(60000), 8000);   // 上界 clamp 8s
  assert.equal(delayProfile(null), null);
  assert.equal(delayProfile(undefined), null);
  assert.equal(delayProfile(0), null);
  assert.equal(delayProfile(-3), null);
  assert.equal(delayProfile(NaN), null);
  assert.equal(delayProfile('十秒'), null);
});

// ── delayMs baselineMs（P1-2 延迟基线）───────────────────────────

test('delayMs baselineMs：pause/typing 以 900ms 为中点整体平移，缺省不变', () => {
  const chars = '今天过得怎么样呀，快跟我说说嘛。';
  const day = delayMs(chars, { mode: 'pause', hour: 14 });
  assert.equal(delayMs(chars, { mode: 'pause', hour: 14, baselineMs: 3000 }), day + 2100); // 3000 − 900
  assert.equal(delayMs(chars, { mode: 'pause', hour: 14, baselineMs: 800 }), day - 100);  // 800 − 900
  const typing = delayMs('字'.repeat(60), { mode: 'typing', hour: 14 });
  assert.equal(delayMs('字'.repeat(60), { mode: 'typing', hour: 14, baselineMs: 3000 }), typing + 2100);
  // 缺省/非法基线：与现状逐字节一致
  assert.equal(delayMs(chars, { mode: 'pause', baselineMs: null }), delayMs(chars, { mode: 'pause' }));
  assert.equal(delayMs(chars, { mode: 'pause', baselineMs: undefined }), day);
  assert.equal(delayMs(chars, { mode: 'pause', baselineMs: NaN }), day);
  assert.equal(delayMs(chars, { mode: 'pause', baselineMs: 0 }), day);
  assert.equal(delayMs(chars, { mode: 'pause', baselineMs: -1 }), day);
});

test('delayMs baselineMs：上限 12s；深夜 typing 上限 1400 照旧生效', () => {
  const huge = delayMs('短', { mode: 'pause', hour: 14, baselineMs: 999_999 });
  assert.equal(huge, 12000);
  const hugeNightPause = delayMs('短', { mode: 'pause', hour: 23, baselineMs: 999_999 });
  assert.ok(hugeNightPause <= 12000, `深夜 pause 也应 ≤12s，实际 ${hugeNightPause}`);
  const nightTyping = delayMs('字'.repeat(60), { mode: 'typing', hour: 23, baselineMs: 999_999 });
  assert.equal(nightTyping, 1400); // 深夜 typing 硬上限优先
});

// ── backchannel（text P1-3 回执型半句）───────────────────────────

test('backchannel：先发回执再走正文气泡流，且不占 maxBubbles 配额', async () => {
  const sent = [];
  const delivery = await sendHumanReply({
    gateway: { sendText: async (_kind, _id, bubble) => { sent.push(bubble); } },
    kind: 'private',
    id: '1',
    text: '正文第一句\n正文第二句\n正文第三句',
    timing: false,
    backchannel: '嗯',
    opts: { maxBubbles: 2 }
  });
  assert.deepEqual(sent, ['嗯', '正文第一句', '正文第二句']);
  assert.equal(delivery.bubbles, 2); // 回执不计入正文气泡数
  assert.equal(delivery.backchannelSent, true);
  assert.equal(delivery.deliveredText, '正文第一句\n正文第二句');
  assert.equal(delivery.interrupted, false);
});

test('backchannel：缺省/空串不发回执，行为与现状一致', async () => {
  const sent = [];
  const delivery = await sendHumanReply({
    gateway: { sendText: async (_kind, _id, bubble) => { sent.push(bubble); } },
    kind: 'private',
    id: '1',
    text: '在，咋了',
    timing: false
  });
  assert.deepEqual(sent, ['在，咋了']);
  assert.equal(delivery.backchannelSent, false);
  const sent2 = [];
  const delivery2 = await sendHumanReply({
    gateway: { sendText: async (_kind, _id, bubble) => { sent2.push(bubble); } },
    kind: 'private',
    id: '1',
    text: '在，咋了',
    timing: false,
    backchannel: '   '
  });
  assert.deepEqual(sent2, ['在，咋了']);
  assert.equal(delivery2.backchannelSent, false);
});

test('backchannel：回执后被打断，正文不再发', async () => {
  const sent = [];
  let count = 0;
  const delivery = await sendHumanReply({
    gateway: { sendText: async (_kind, _id, bubble) => { sent.push(bubble); count += 1; } },
    kind: 'private',
    id: '1',
    text: '第一句\n第二句',
    timing: false,
    backchannel: '在听',
    interrupted: () => count > 0
  });
  assert.deepEqual(sent, ['在听']);
  assert.equal(delivery.interrupted, true);
  assert.equal(delivery.backchannelSent, true);
  assert.equal(delivery.bubbles, 0);
});

test('backchannel：正文为空只有回执也照发', async () => {
  const sent = [];
  const delivery = await sendHumanReply({
    gateway: { sendText: async (_kind, _id, bubble) => { sent.push(bubble); } },
    kind: 'private',
    id: '1',
    text: '   ',
    timing: false,
    backchannel: '然后呢'
  });
  assert.deepEqual(sent, ['然后呢']);
  assert.equal(delivery.backchannelSent, true);
  assert.equal(delivery.bubbles, 0);
  assert.equal(delivery.deliveredText, '');
});