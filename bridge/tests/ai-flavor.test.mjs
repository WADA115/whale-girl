// P2-2 ai-flavor 测试 + P1-1 style-store 画像断言（tests/style-store.test.mjs 不存在，
// 按分工约定把 style-store 相关断言并入本文件；run.mjs 未改动，本文件单独跑）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aiFlavorScore, aiFlavorBreakdown, aiFlavorVerdict } from '../src/core/ai-flavor.js';
import { analyze } from '../src/core/text-stats.js';
import { createStyleStore } from '../src/character/style-store.js';

// ---------- P2-2：ai-flavor ----------

test('aiFlavorScore：纯口语样本低分（<25）', () => {
  assert.ok(aiFlavorScore('在吗？哈哈，出去吃饭不') < 25);
  assert.ok(aiFlavorScore('笑死，这也能行') < 25);
  assert.ok(aiFlavorScore('晚安晚安') < 25);
});

test('aiFlavorScore：满书面词+客服套话样本高分（>45）', () => {
  const text = '首先，因此，此外，其次，综上所述，希望对你有所帮助。这不是问题，而是机会。';
  const score = aiFlavorScore(text);
  assert.ok(score > 45, `期望 >45，实际 ${score}`);
});

test('句号收尾率偏高加分、感叹号收尾不加分', () => {
  const period = '今天天气不错。下午去打球。晚上看电影。';
  const exclaim = '今天天气不错！下午去打球！晚上看电影！';
  const b1 = aiFlavorBreakdown(period);
  const b2 = aiFlavorBreakdown(exclaim);
  assert.equal(b1.parts.period.score, 18);
  assert.equal(b1.parts.period.ratio, 1);
  assert.equal(b2.parts.period.score, 0);
  assert.ok(b1.score > b2.score);
});

test('句长方差过低加分（每句都接近均值）', () => {
  const uniform = aiFlavorBreakdown('你好呀。你好呀。你好呀。');
  const varied = aiFlavorBreakdown('好。这个真的非常非常非常非常长的一句话。嗯。');
  assert.ok(uniform.parts.variance.score > 0);
  assert.ok(uniform.parts.variance.score > varied.parts.variance.score);
});

test('aiFlavorBreakdown：明细与总分一致', () => {
  const text = '首先，因此，此外，其次，综上所述，希望对你有所帮助。这不是问题，而是机会。';
  const breakdown = aiFlavorBreakdown(text);
  const sum = Object.values(breakdown.parts).reduce((acc, part) => acc + part.score, 0);
  assert.equal(breakdown.score, aiFlavorScore(text));
  assert.equal(breakdown.score, Math.max(0, Math.min(100, Math.round(breakdown.total))));
  assert.ok(Math.abs(breakdown.total - sum) < 1e-9);
  assert.equal(breakdown.parts.written.hits, 2);
  assert.deepEqual(breakdown.parts.written.words.map((x) => x.word), ['因此', '此外']);
  assert.equal(breakdown.parts.lead.hits, 1);
  assert.equal(breakdown.parts.fragment.hits, 1);
  assert.equal(breakdown.parts.structure.hits, 3);
  assert.equal(breakdown.parts.contrast.hits, 1);
  assert.equal(breakdown.sentences, 2);
});

test('aiFlavorScore：可复用 analyze 的 stats', () => {
  const text = '好。行。去吧！';
  const stats = analyze(text);
  assert.equal(aiFlavorScore(text, { stats }), aiFlavorScore(text));
});

test('aiFlavorVerdict：阈值 <25 像人 / 25-45 可接受 / >45 需调', () => {
  assert.equal(aiFlavorVerdict(0), '像人');
  assert.equal(aiFlavorVerdict(24), '像人');
  assert.equal(aiFlavorVerdict(25), '可接受');
  assert.equal(aiFlavorVerdict(45), '可接受');
  assert.equal(aiFlavorVerdict(46), '需调');
  assert.equal(aiFlavorVerdict(120), '需调'); // 越界钳制
  assert.equal(aiFlavorVerdict(-3), '像人');
});

test('aiFlavor 非法输入容错：不抛异常且分数落在 0..100', () => {
  const inputs = [null, undefined, 12345, {}, ['x'], '你好'];
  for (const value of inputs) {
    assert.doesNotThrow(() => aiFlavorScore(value));
    assert.doesNotThrow(() => aiFlavorBreakdown(value));
    const score = aiFlavorScore(value);
    assert.ok(score >= 0 && score <= 100, `score=${score} for ${String(value)}`);
  }
  assert.doesNotThrow(() => aiFlavorScore('文本', { stats: 'bad' }));
  assert.doesNotThrow(() => aiFlavorScore('文本', { stats: {} }));
  assert.equal(aiFlavorScore(''), 0);
});

// ---------- P1-1：style-store 统计画像 ----------

test('style-store describe：统计画像字段齐全且 ≤300 字（P1-1）', () => {
  const store = createStyleStore({ file: '' });
  store.observe({ key: 'a', text: '好的。' });
  store.observe({ key: 'a', text: '知道了。' });
  store.observe({ key: 'a', text: '行吧。' });
  const out = store.describe('a');
  assert.match(out, /对方节奏/);
  assert.match(out, /句长中位 3 字/);
  assert.match(out, /P25\/P75 3\/4/);
  assert.match(out, /最长 4/);
  assert.match(out, /句号收尾率 100%/);
  assert.match(out, /常分 1 条/);
  assert.ok(out.length <= 300, `输出超长：${out.length} 字`);
});

test('style-store describe：输出不含任何样本原文（P1-1 隐私）', () => {
  const store = createStyleStore({ file: '' });
  const samples = ['今天去爬山了', '明天开会吗', '我觉得挺好', '晚上看电影', '周六聚餐'];
  for (const sample of samples) store.observe({ key: 'p', text: sample });
  const out = store.describe('p');
  assert.match(out, /对方节奏/);
  for (const sample of samples) {
    assert.ok(!out.includes(sample), `画像泄漏原文：${sample}`);
  }
});

test('style-store describe：常用语气词 top5 来自统计而非原句', () => {
  const store = createStyleStore({ file: '' });
  store.observe({ key: 'k', text: '哈哈笑死了' });
  store.observe({ key: 'k', text: '哈哈好家伙' });
  store.observe({ key: 'k', text: '哈哈离谱' });
  const out = store.describe('k');
  assert.match(out, /常用语气词/);
  assert.match(out, /哈×\d+/);
  assert.match(out, /笑死/);
  assert.ok(!out.includes('哈哈笑死了'), '不应出现整句原文');
});

test('style-store describe：样本不足 3 条返回空串（旧行为保留）', () => {
  const store = createStyleStore({ file: '' });
  assert.equal(store.describe('nobody'), '');
  store.observe({ key: 'n', text: '在吗' });
  store.observe({ key: 'n', text: '在的' });
  assert.equal(store.describe('n'), '');
});

test('style-store：observe 存储结构不变（samples 原样保留）', () => {
  const file = path.join(os.tmpdir(), `style-profiles-${process.pid}-${Date.now()}.json`);
  const store = createStyleStore({ file });
  try {
    store.observe({ key: 's', text: '今天去爬山了' });
    store.observe({ key: 's', text: '明天开会吗' });
    store.observe({ key: 's', text: '我觉得挺好' });
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(saved.s.samples, ['今天去爬山了', '明天开会吗', '我觉得挺好']);
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(`${file}.tmp`, { force: true });
  }
});
