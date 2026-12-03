import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const scriptUrl = pathToFileURL(path.join(ROOT, 'scripts', 'weekly-archive.mjs')).href;

// 导入脚本本身：必须不触发主流程（守卫生效），只拿到纯函数导出。
const {
  PROFILE_SYSTEM,
  buildProfilePrompt,
  parseProfile,
  parsePersonaSummary,
  loadProfile
} = await import(scriptUrl);

// ---------- P2-5：月度心理侧写的「用户人格摘要」（personaSummary） ----------

test('导入 weekly-archive.mjs 不触发主流程，新增 parsePersonaSummary 可导出', () => {
  assert.equal(typeof parsePersonaSummary, 'function');
  assert.equal(typeof PROFILE_SYSTEM, 'string');
  assert.equal(typeof buildProfilePrompt, 'function');
  assert.equal(typeof parseProfile, 'function');
  assert.equal(typeof loadProfile, 'function');
});

test('PROFILE_SYSTEM：保留旧约束（观察者/依据/300 字/敏感话题），新增人格摘要要求', () => {
  assert.ok(PROFILE_SYSTEM.includes('观察者'));
  assert.ok(PROFILE_SYSTEM.includes('只写有依据的'));
  assert.ok(PROFILE_SYSTEM.includes('不确定留白'));
  assert.ok(PROFILE_SYSTEM.includes('300 字内'));
  assert.ok(PROFILE_SYSTEM.includes('敏感话题'));
  assert.ok(PROFILE_SYSTEM.includes('人格摘要'));
  assert.ok(PROFILE_SYSTEM.includes('120'));
  assert.ok(PROFILE_SYSTEM.includes('confidence'));
});

test('buildProfilePrompt：签名不变，指令含人格摘要要求；空素材不出现【月报】', () => {
  const withMaterial = buildProfilePrompt('月报内容', '素材内容');
  assert.ok(withMaterial.includes('月报内容'));
  assert.ok(withMaterial.includes('素材内容'));
  assert.ok(withMaterial.includes('【当月素材】'));
  assert.ok(withMaterial.includes('只写有依据'));
  assert.ok(withMaterial.includes('人格摘要'));
  assert.ok(withMaterial.includes('confidence'));
  const empty = buildProfilePrompt('');
  assert.ok(empty.includes('只写有依据'));
  assert.ok(!empty.includes('【月报】'));
});

test('parseProfile：旧行为原样（回归兜底，与既有断言一致）', () => {
  assert.equal(parseProfile('  情绪稳定  \n\n\n  沟通直接  \n\n'), '情绪稳定\n\n沟通直接');
  assert.equal(parseProfile('<think>内部推理</think>侧写正文'), '侧写正文');
  assert.equal(parseProfile('x'.repeat(800)).length, 400);
  assert.equal(parseProfile(null), '');
});

test('parsePersonaSummary：无摘要标记 → 正文原样、摘要空串、confidence 0（降级容忍）', () => {
  assert.deepEqual(parsePersonaSummary('侧写正文'), { body: '侧写正文', text: '', confidence: 0 });
  assert.deepEqual(parsePersonaSummary(''), { body: '', text: '', confidence: 0 });
  assert.deepEqual(parsePersonaSummary(null), { body: '', text: '', confidence: 0 });
});

test('parsePersonaSummary：剥出摘要与 confidence，正文与摘要分开', () => {
  const raw = '侧写正文。\n\n人格摘要：偏内敛但认真、对亲近的人很软、压力下容易焦虑（confidence 0.6）';
  const parsed = parsePersonaSummary(raw);
  assert.equal(parsed.body, '侧写正文。\n\n');
  assert.equal(parsed.text, '偏内敛但认真、对亲近的人很软、压力下容易焦虑');
  assert.equal(parsed.confidence, 0.6);
});

test('parsePersonaSummary：标记变体（【】、置信度中文、等号）都兼容', () => {
  const a = parsePersonaSummary('正文\n【人格摘要】大五风格标签 confidence: 0.8');
  assert.equal(a.body, '正文\n');
  assert.equal(a.text, '大五风格标签');
  assert.equal(a.confidence, 0.8);
  const b = parsePersonaSummary('正文人格摘要：标签（置信度 0.7）');
  assert.equal(b.text, '标签');
  assert.equal(b.confidence, 0.7);
  const c = parsePersonaSummary('正文\n人格摘要：标签 confidence=1');
  assert.equal(c.text, '标签');
  assert.equal(c.confidence, 1);
});

test('parsePersonaSummary：摘要截断 120 字（maxLen 可自定义）、剥 think、空摘要回落', () => {
  const long = `正文\n人格摘要：${'字'.repeat(200)}（confidence 0.5）`;
  const parsed = parsePersonaSummary(long);
  assert.equal(parsed.text.length, 120);
  assert.equal(parsed.confidence, 0.5);
  assert.equal(parsePersonaSummary('正文\n人格摘要：' + 'x'.repeat(10), 5).text.length, 5);
  const think = parsePersonaSummary('正文\n人格摘要：<think>内部</think>有效摘要（confidence 0.9）');
  assert.equal(think.text, '有效摘要');
  assert.equal(think.confidence, 0.9);
  // 只有标记、没有内容：摘要回落空串，confidence 0
  assert.deepEqual(parsePersonaSummary('正文\n人格摘要：'), { body: '正文\n', text: '', confidence: 0 });
});

test('parsePersonaSummary：confidence 越界 clamp、缺失默认 0、合法括号保留', () => {
  assert.equal(parsePersonaSummary('正文\n人格摘要：标签 confidence 1.9').confidence, 1);
  assert.equal(parsePersonaSummary('正文\n人格摘要：标签 confidence 0').confidence, 0);
  assert.equal(parsePersonaSummary('正文\n人格摘要：标签（没写把握）').confidence, 0);
  // 括号里是模型写的内容（不是 confidence 标注）→ 原样保留
  assert.equal(parsePersonaSummary('正文\n人格摘要：标签（没写把握）').text, '标签（没写把握）');
  assert.equal(parsePersonaSummary('正文\n人格摘要：标签（偏内敛）confidence 0.6').text, '标签（偏内敛）');
});

test('loadProfile：旧文件保持三字段输出（不凭空加 personaSummary 键）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-summary-'));
  const file = path.join(dir, 'profile.json');
  try {
    fs.writeFileSync(file, JSON.stringify({ month: '2026-10', at: 123, profile: '侧写' }), 'utf8');
    assert.deepEqual(loadProfile(file), { month: '2026-10', at: 123, profile: '侧写' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('loadProfile：新文件透出 personaSummary（text 归一、confidence clamp），损坏返回 null', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-summary-'));
  const file = path.join(dir, 'profile.json');
  try {
    fs.writeFileSync(file, JSON.stringify({
      month: '2026-11', at: 456, profile: '侧写',
      personaSummary: { text: ' 偏内敛但认真 ', confidence: 1.5 }
    }), 'utf8');
    assert.deepEqual(loadProfile(file), {
      month: '2026-11', at: 456, profile: '侧写',
      personaSummary: { text: '偏内敛但认真', confidence: 1 }
    });
    fs.writeFileSync(file, JSON.stringify({ month: '2026-12', at: 789, profile: '侧写', personaSummary: {} }), 'utf8');
    assert.deepEqual(loadProfile(file), {
      month: '2026-12', at: 789, profile: '侧写',
      personaSummary: { text: '', confidence: 0 }
    });
    assert.equal(loadProfile(file + '.missing'), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
