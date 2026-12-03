// P1-4 输出-输入因果模型 + P1-5 结构化注意 的测试。
// 独立可跑：node tests/cause-effect.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCauseEffect } from '../src/character/cause-effect.js';
import { createMetacognition } from '../src/character/metacognition.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-cause-'));

// —— record/stats：按 kind 分组、reaction 占比、情绪变化均值 ——
{
  const ce = createCauseEffect({ file: path.join(tmpDir, 'stats.json') });
  assert.equal(ce.record({ initiatedText: '早安', kind: 'initiated', reaction: 'positive', moodBefore: 'calm', moodAfter: 'affection' }) !== null, true); // +1
  assert.equal(ce.record({ initiatedText: '早安', kind: 'initiated', reaction: 'positive', moodBefore: 'sad', moodAfter: 'calm' }) !== null, true); // +2
  assert.equal(ce.record({ initiatedText: '晚安', kind: 'initiated', reaction: 'negative', moodBefore: 'calm', moodAfter: '奇怪label' }) !== null, true); // 未知 label → 不参与均值
  assert.equal(ce.record({ initiatedText: '嗯', kind: 'initiated', reaction: 'neutral', moodBefore: '奇怪label', moodAfter: 'calm' }) !== null, true); // 同上
  assert.equal(ce.record({ initiatedText: '回一句', kind: 'reply', reaction: 'ignored', moodBefore: 'anxious', moodAfter: 'sad' }) !== null, true); // -1
  const s = ce.stats();
  assert.equal(s.total, 5);
  assert.equal(s.initiated.total, 4);
  assert.deepEqual(s.initiated.reactions, { positive: 0.5, negative: 0.25, neutral: 0.25, ignored: 0 });
  assert.equal(s.initiated.moodDelta, 1.5); // 只取 (1+2)/2，未知 label 的两条被排除
  assert.equal(s.reply.total, 1);
  assert.equal(s.reply.reactions.ignored, 1);
  assert.equal(s.reply.reactions.positive, 0);
  assert.equal(s.reply.moodDelta, -1);
  // 三元组字段齐全（record 返回值即存下的条目）
  const last = ce.record({ initiatedText: '  嗨\n你好  ', kind: 'reply', reaction: 'neutral', moodBefore: ' CALM ', moodAfter: 'calm' });
  assert.deepEqual(Object.keys(last).sort(), ['at', 'initiatedText', 'kind', 'moodAfter', 'moodBefore', 'reaction']);
  assert.equal(last.initiatedText, '嗨 你好'); // 空白折叠 + 限长
  assert.equal(last.moodBefore, 'calm'); // label 统一小写
  assert.ok(Number.isFinite(last.at) && last.at > 0);
}

// —— stats：占比四舍五入到 3 位；无合法 label 对时 moodDelta 为 null ——
{
  const ce = createCauseEffect({ file: '' });
  ce.record({ initiatedText: 'a', kind: 'reply', reaction: 'positive' });
  ce.record({ initiatedText: 'b', kind: 'reply', reaction: 'negative' });
  ce.record({ initiatedText: 'c', kind: 'reply', reaction: 'negative' });
  const s = ce.stats();
  assert.equal(s.reply.reactions.positive, 0.333);
  assert.equal(s.reply.reactions.negative, 0.667);
  assert.equal(s.reply.moodDelta, null);
  assert.equal(s.initiated.total, 0);
  assert.equal(s.initiated.moodDelta, null);
}

// —— advice：按胜率（positive 占比）排序，样本不足不进建议，limit 生效 ——
{
  const ce = createCauseEffect({ file: '' });
  const add = (text, kind, reactions) => {
    for (const reaction of reactions) ce.record({ initiatedText: text, kind, reaction, moodBefore: 'calm', moodAfter: reaction === 'positive' ? 'affection' : 'calm' });
  };
  add('A句式', 'initiated', ['positive', 'positive']); // 胜率 1.0，moodDelta +1
  add('B句式', 'initiated', ['positive', 'negative']); // 胜率 0.5
  add('E句式', 'initiated', ['positive', 'positive', 'negative', 'negative']); // 胜率 0.5，样本 4 > B 的 2
  add('C句式', 'reply', ['ignored', 'ignored']); // 胜率 0
  add('D句式', 'initiated', ['positive']); // 单样本 → 不进建议
  const list = ce.advice();
  assert.equal(list.length, 3);
  assert.deepEqual(list.map((x) => x.text), ['A句式', 'E句式', 'B句式']);
  assert.equal(list[0].positiveRate, 1);
  assert.equal(list[0].moodDelta, 1);
  assert.equal(list[1].positiveRate, 0.5);
  assert.equal(list[1].total, 4);
  assert.ok(!list.some((x) => x.text === 'D句式'));
  assert.equal(ce.advice(2).length, 2);
  assert.equal(ce.advice(1)[0].text, 'A句式');
  assert.equal(ce.advice(4).length, 4);
  assert.equal(ce.advice(4)[3].text, 'C句式');
  assert.equal(ce.advice(0).length, 0);
  assert.equal(ce.advice(-1).length, 0);
  assert.equal(ce.advice(NaN).length, 0);
  assert.deepEqual(ce.advice(Infinity), []);
  // hint 是一句可直接用给提示词的中文
  assert.match(list[0].hint, /A句式/);
  assert.match(list[0].hint, /正面反应 2\/2/);
  assert.match(list[0].hint, /情绪变化 \+1/);
  assert.ok(list[0].hint.startsWith('「A句式」'));
}

// —— 持久化：读回同一条目；原子写产物是合法 JSON；载入超限按 500 裁 ——
{
  const file = path.join(tmpDir, 'persist.json');
  const a = createCauseEffect({ file });
  a.record({ initiatedText: '持久化句式', kind: 'initiated', reaction: 'positive', moodBefore: 'calm', moodAfter: 'affection' });
  a.record({ initiatedText: '持久化句式', kind: 'initiated', reaction: 'neutral' });
  a.record({ initiatedText: '另一句', kind: 'reply', reaction: 'ignored' });
  const b = createCauseEffect({ file });
  assert.equal(b.stats().total, 3);
  assert.deepEqual(b.stats().initiated.reactions, a.stats().initiated.reactions);
  assert.equal(b.advice(1)[0].text, '持久化句式');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(Array.isArray(raw.entries));
  assert.equal(raw.entries.length, 3);
  // 载入时条目数超上限 → 只保留最新 500
  const bigFile = path.join(tmpDir, 'big.json');
  fs.writeFileSync(bigFile, JSON.stringify({ entries: Array.from({ length: 600 }, (_, i) => ({ initiatedText: `第${i}句`, kind: 'initiated', reaction: 'neutral', at: i })) }), 'utf8');
  const big = createCauseEffect({ file: bigFile });
  assert.equal(big.stats().total, 500);
}

// —— 滚动上限：record 超过 500 丢最旧，重载后仍是 500 ——
{
  const file = path.join(tmpDir, 'roll.json');
  const ce = createCauseEffect({ file });
  for (let i = 0; i < 505; i += 1) ce.record({ initiatedText: i % 2 ? 'B' : 'A', kind: 'initiated', reaction: 'neutral', at: i });
  assert.equal(ce.stats().total, 500);
  const reloaded = createCauseEffect({ file });
  assert.equal(reloaded.stats().total, 500);
  // 交替 A/B：505 条丢最旧的 5 条后，A、B 各 250
  const list = reloaded.advice(2);
  assert.equal(list.length, 2);
  assert.equal(list[0].total, 250);
  assert.equal(list[1].total, 250);
}

// —— 非法容错：非法输入丢弃不抛异常；损坏文件回退空态；垃圾条目不炸 stats ——
{
  const ce = createCauseEffect({ file: '' });
  assert.equal(ce.record(), null);
  assert.equal(ce.record(null), null);
  assert.equal(ce.record('文本'), null);
  assert.equal(ce.record(42), null);
  assert.equal(ce.record([]), null);
  assert.equal(ce.record({}), null);
  assert.equal(ce.record({ initiatedText: 'x' }), null); // 缺 kind/reaction
  assert.equal(ce.record({ initiatedText: 'x', kind: 'initiated', reaction: 'haha' }), null); // 非法 reaction
  assert.equal(ce.record({ initiatedText: 'x', kind: '不知道', reaction: 'positive' }), null); // 非法 kind
  assert.equal(ce.record({ initiatedText: '   ', kind: 'initiated', reaction: 'positive' }), null); // 空文本
  assert.deepEqual(ce.stats(), { initiated: { total: 0, reactions: { positive: 0, negative: 0, neutral: 0, ignored: 0 }, moodDelta: null }, reply: { total: 0, reactions: { positive: 0, negative: 0, neutral: 0, ignored: 0 }, moodDelta: null }, total: 0 });
  assert.deepEqual(ce.advice(), []);
  // 损坏文件：加载回退空态，之后 record 照常工作并覆盖写盘
  const badFile = path.join(tmpDir, 'bad.json');
  fs.writeFileSync(badFile, '{{{不是json', 'utf8');
  const broken = createCauseEffect({ file: badFile });
  assert.equal(broken.stats().total, 0);
  assert.equal(broken.record({ initiatedText: '还能记', kind: 'initiated', reaction: 'neutral' }) !== null, true);
  assert.equal(broken.stats().total, 1);
  // 可解析但条目是垃圾：不抛异常，非法 reaction 不计占比
  const mixedFile = path.join(tmpDir, 'mixed.json');
  fs.writeFileSync(mixedFile, JSON.stringify({ entries: [null, 'x', 42, { kind: 'initiated' }, { kind: 'initiated', reaction: 'weird', initiatedText: 'y' }] }), 'utf8');
  const mixed = createCauseEffect({ file: mixedFile });
  assert.equal(mixed.stats().total, 2); // 两个对象条目（哪怕 reaction 非法）也计入 total
  assert.equal(mixed.stats().initiated.reactions.positive, 0);
  assert.equal(mixed.stats().initiated.moodDelta, null);
  assert.deepEqual(mixed.advice(), []); // reaction 非法的条目不进建议
}

// —— metacognition：noteFocus 切换与刷新语义 ——
{
  const mc = createMetacognition({});
  assert.equal(mc.noteFocus('BLUE-47'), true); // 首次记焦点：旧焦点为空也算切换
  let snap = mc.snapshot();
  assert.equal(snap.focus.topic, 'BLUE-47');
  assert.equal(snap.focus.prevTopic, '');
  assert.ok(Number.isFinite(snap.focus.at) && snap.focus.at > 0);
  // 相同 topic 只刷新 at：返回 false，topic/prevTopic 不变
  const firstAt = snap.focus.at;
  const until = Date.now() + 5;
  while (Date.now() < until) { /* 空转等时钟前进 */ }
  assert.equal(mc.noteFocus('BLUE-47'), false);
  snap = mc.snapshot();
  assert.equal(snap.focus.topic, 'BLUE-47');
  assert.equal(snap.focus.prevTopic, '');
  assert.ok(snap.focus.at > firstAt);
  // 换话题才切换：prevTopic 记旧焦点；空白折叠、限长
  const until2 = Date.now() + 5;
  while (Date.now() < until2) { /* 空转等时钟前进 */ }
  assert.equal(mc.noteFocus('  换个\n话题  '), true);
  snap = mc.snapshot();
  assert.equal(snap.focus.topic, '换个 话题');
  assert.equal(snap.focus.prevTopic, 'BLUE-47');
  // 空话题忽略，不动现有焦点
  assert.equal(mc.noteFocus(''), false);
  assert.equal(mc.noteFocus('   '), false);
  assert.equal(mc.noteFocus(null), false);
  assert.equal(mc.snapshot().focus.topic, '换个 话题');
  // 超长 topic 截到 200
  assert.equal(mc.noteFocus('长'.repeat(250)), true);
  assert.equal(mc.snapshot().focus.topic.length, 200);
}

// —— metacognition：describe 末尾追加「你正在注意：<topic>」，旧前缀逐字不变 ——
{
  const file = path.join(tmpDir, 'focus-desc.json');
  fs.writeFileSync(file, JSON.stringify({ corrections: [{ text: '你错了', key: '', at: Date.now() }], focus: { topic: 'BLUE-47', at: 111, prevTopic: '旧话题' } }), 'utf8');
  const mc = createMetacognition({ file });
  const text = mc.describe();
  const sections = text.split('\n\n');
  assert.equal(sections.length, 2);
  assert.equal(sections[0], '他最近纠正过你：\n- 你错了'); // 前缀逐字不变
  assert.equal(sections[1], '你正在注意：BLUE-47');
  // 只有焦点时输出就是一行焦点，无多余换行
  const onlyFile = path.join(tmpDir, 'focus-only.json');
  fs.writeFileSync(onlyFile, JSON.stringify({ focus: { topic: 'a\nb   c' } }), 'utf8');
  assert.equal(createMetacognition({ file: onlyFile }).describe(), '你正在注意：a b c'); // 换行折叠，≤1 行
  // 无焦点：describe 与旧行为逐字一致
  const corrected = createMetacognition({});
  corrected.observeUser('你错了，不是这样的', 'private:x');
  assert.equal(corrected.describe(), '他最近纠正过你：\n- 你错了，不是这样的');
  assert.ok(!corrected.describe().includes('你正在注意'));
}

// —— metacognition：focus 惰性补齐 / 持久化 / 残缺与非法兜底 ——
{
  // 旧存档没有 focus → 补齐默认值
  const noFocus = path.join(tmpDir, 'no-focus.json');
  fs.writeFileSync(noFocus, JSON.stringify({ uncertainties: ['X'] }), 'utf8');
  const lazy = createMetacognition({ file: noFocus });
  assert.deepEqual(lazy.snapshot().focus, { topic: '', at: 0, prevTopic: '' });
  assert.ok(!lazy.describe().includes('你正在注意'));
  // 残缺字段补齐
  const partial = path.join(tmpDir, 'partial-focus.json');
  fs.writeFileSync(partial, JSON.stringify({ focus: { topic: 'T' } }), 'utf8');
  assert.deepEqual(createMetacognition({ file: partial }).snapshot().focus, { topic: 'T', at: 0, prevTopic: '' });
  // 非法类型兜底
  const badFocus = path.join(tmpDir, 'bad-focus.json');
  fs.writeFileSync(badFocus, JSON.stringify({ focus: '不是对象' }), 'utf8');
  assert.deepEqual(createMetacognition({ file: badFocus }).snapshot().focus, { topic: '', at: 0, prevTopic: '' });
  // noteFocus 落盘，重载读回
  const persist = path.join(tmpDir, 'focus-persist.json');
  const pf = createMetacognition({ file: persist });
  pf.noteFocus('持久化焦点');
  const reloaded = createMetacognition({ file: persist });
  assert.equal(reloaded.snapshot().focus.topic, '持久化焦点');
  assert.equal(reloaded.snapshot().focus.prevTopic, '');
  assert.ok(reloaded.snapshot().focus.at > 0);
  // snapshot 透出 focus，且原有字段（corrections 等）不受影响
  const full = createMetacognition({});
  full.observeUser('你错了，不是这样的', 'private:x');
  full.noteFocus('话题X');
  const snap = full.snapshot();
  assert.equal(snap.corrections.length, 1);
  assert.equal(snap.focus.topic, '话题X');
  assert.equal(snap.focus.prevTopic, '');
}

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log('cause-effect.test: assertions passed');
