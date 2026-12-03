import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyze, createTextMetrics } from '../src/core/text-stats.js';
import { WRITTEN_WORDS } from '../src/core/reply.js';

test('analyze：基础字段', () => {
  const stats = analyze('在吗？');
  assert.equal(stats.chars, 3);
  assert.equal(stats.sentences, 1);
  assert.deepEqual(stats.sentenceLengths, [3]);
  assert.equal(stats.maxSentence, 3);
  assert.equal(stats.periodEndingRatio, 0);
  assert.equal(stats.aiLeadHits, 0);
  assert.equal(stats.writtenWordHits, 0);
  assert.deepEqual(stats.repeatWords, []);
});

test('analyze：句长按 。！？… 切分', () => {
  const stats = analyze('第一句。第二句很长！第三句……');
  assert.equal(stats.sentences, 3);
  assert.deepEqual(stats.sentenceLengths, [4, 6, 4]);
  assert.equal(stats.maxSentence, 6);
  assert.equal(stats.punct.period, 1);
  assert.equal(stats.punct.exclaim, 1);
  assert.equal(stats.punct.ellipsis, 2); // 原始文本两个 … 字符
});

test('analyze：periodEndingRatio 句号收尾占比', () => {
  assert.equal(analyze('好。行。去吧！').periodEndingRatio, 2 / 3);
  assert.equal(analyze('第一句。第二句。第三句。').periodEndingRatio, 1);
  assert.equal(analyze('在吗').periodEndingRatio, 0);
  assert.equal(analyze('').periodEndingRatio, 0);
});

test('analyze：repeatWords 长度≥2 且去停用词', () => {
  assert.deepEqual(analyze('先休息。先休息。').repeatWords, ['先休息']);
  assert.deepEqual(analyze('我觉得。我觉得。').repeatWords, []);
  assert.deepEqual(analyze('哈哈，哈哈，先休息。先休息。').repeatWords, ['先休息']);
});

test('analyze：writtenWordHits 与 reply.js 共用同一词表', () => {
  assert.equal(analyze('因此，此外，非常。').writtenWordHits, 3);
  assert.equal(analyze('没有书面词。').writtenWordHits, 0);
  assert.equal(WRITTEN_WORDS['因此'], '所以'); // 统计器 import 的正是替换表
});

test('analyze：aiLeadHits 复用 AI_LEAD/AI_META', () => {
  assert.equal(analyze('首先，你需要休息。').aiLeadHits, 1);
  assert.equal(analyze('希望对你有所帮助，可以随时联系。').aiLeadHits, 1); // AI_META
  assert.equal(analyze('你先休息。').aiLeadHits, 0);
});

test('createTextMetrics：note/聚合/describe', () => {
  const file = path.join(os.tmpdir(), `text-metrics-${process.pid}-${Date.now()}-a.json`);
  const metrics = createTextMetrics({ file });
  try {
    metrics.note({ key: 'group:1', kind: 'group', hour: 15, mood: 'calm', stats: analyze('你好。我也是。好的吧。') });
    metrics.note({ key: 'group:1', kind: 'group', hour: 2, stats: { chars: 60, sentenceLengths: [60], bubbles: 3, periodEndingRatio: 1, aiLeadHits: 2, writtenWordHits: 3 } });
    metrics.note({ key: 'private:1', kind: 'private', hour: 10, stats: analyze('在吗？') });
    const snap = metrics.snapshot();
    assert.equal(snap.rolls.length, 3);
    const group = snap.buckets.group;
    assert.equal(group.count, 2);
    assert.equal(group.sentenceMedian, 4); // [3,4,4,60] → (4+4)/2
    assert.equal(group.bubbleAvg, 3);
    assert.equal(group.periodRatio, 1);
    assert.equal(group.aiLeadHits, 2);
    assert.equal(group.aiLeadRate, 0.5);
    assert.equal(group.writtenHits, 3);
    assert.equal(group.writtenRate, 0.5);
    assert.equal(group.deepLong, 1); // hour=2（23..6）且 chars 60>40
    const priv = snap.buckets.private;
    assert.equal(priv.count, 1);
    assert.equal(priv.sentenceMedian, 3);
    assert.equal(priv.periodRatio, 0);
    const text = metrics.describe();
    assert.match(text, /群聊/);
    assert.match(text, /私聊/);
    assert.match(text, /深夜长文 1 次/);
    assert.match(text, /AI 味词命中率 50%/);
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(`${file}.tmp`, { force: true });
  }
});

test('createTextMetrics：滚动聚合只留最近 1000 条', () => {
  const metrics = createTextMetrics({ file: '' });
  for (let i = 0; i < 1005; i += 1) {
    metrics.note({ key: `k${i}`, kind: 'group', hour: 10, stats: { chars: 10, sentenceLengths: [10], periodEndingRatio: 1 } });
  }
  const snap = metrics.snapshot();
  assert.equal(snap.rolls.length, 1000);
  assert.equal(snap.buckets.group.count, 1000);
  assert.equal(snap.rolls[0].key, 'k5');
  assert.equal(snap.rolls[999].key, 'k1004');
});

test('createTextMetrics：持久化落盘可重载', () => {
  const file = path.join(os.tmpdir(), `text-metrics-${process.pid}-${Date.now()}-b.json`);
  const first = createTextMetrics({ file });
  first.note({ key: 'a', kind: 'group', hour: 3, stats: { chars: 50, sentenceLengths: [20, 30], periodEndingRatio: 1 } });
  const second = createTextMetrics({ file }); // 重新加载
  const snap = second.snapshot();
  assert.equal(snap.rolls.length, 1);
  assert.equal(snap.buckets.group.deepLong, 1); // hour=3 且 chars 50>40
  assert.equal(snap.buckets.group.sentenceMedian, 25);
  fs.rmSync(file, { force: true });
  fs.rmSync(`${file}.tmp`, { force: true });
});

test('createTextMetrics：空数据 describe 与 logger 异常静默', () => {
  const metrics = createTextMetrics({ file: '' });
  assert.match(metrics.describe(), /暂无数据/);
  const bad = createTextMetrics({ file: '', logger: { warn() { throw new Error('boom'); } } });
  bad.note({ key: 'x', kind: 'private', hour: 1, stats: {} });
  assert.equal(bad.snapshot().rolls.length, 1);
});
