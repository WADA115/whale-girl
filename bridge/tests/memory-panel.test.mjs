import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createPanelHandler } from '../src/http/routes.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const scriptUrl = pathToFileURL(path.join(ROOT, 'scripts', 'weekly-archive.mjs')).href;

// 导入脚本本身：必须不触发主流程（守卫生效），只拿到纯函数导出。
const {
  MONTHLY_FAB,
  PROFILE_SYSTEM,
  buildProfilePrompt,
  parseProfile,
  loadProfile
} = await import(scriptUrl);

test('导入 weekly-archive.mjs 不触发主流程，纯函数可导出', () => {
  assert.equal(typeof buildProfilePrompt, 'function');
  assert.equal(typeof parseProfile, 'function');
  assert.equal(typeof loadProfile, 'function');
  assert.equal(typeof MONTHLY_FAB, 'string');
  assert.equal(typeof PROFILE_SYSTEM, 'string');
});

test('MONTHLY_FAB：玫瑰色叙事权重与红线', () => {
  assert.ok(MONTHLY_FAB.includes('正面、温暖的事多写'));
  assert.ok(MONTHLY_FAB.includes('不少于两倍'));
  assert.ok(MONTHLY_FAB.includes('已经解决'));
  assert.ok(MONTHLY_FAB.includes('不美化、不删除'));
  assert.ok(MONTHLY_FAB.includes('不编造没发生的'));
});

test('PROFILE_SYSTEM：观察者身份、依据要求与 300 字上限', () => {
  assert.ok(PROFILE_SYSTEM.includes('观察者'));
  assert.ok(PROFILE_SYSTEM.includes('只写有依据的'));
  assert.ok(PROFILE_SYSTEM.includes('不确定留白'));
  assert.ok(PROFILE_SYSTEM.includes('300 字内'));
  assert.ok(PROFILE_SYSTEM.includes('敏感话题'));
});

test('buildProfilePrompt：包含月报内容与「只写有依据」', () => {
  const monthly = '# 2026-10 月沉淀\n\n这个月她学会了做蛋糕。\n\n## 值得记住的事\n- 主人在十月拿到了新工作';
  const prompt = buildProfilePrompt(monthly);
  assert.ok(prompt.includes('这个月她学会了做蛋糕。'));
  assert.ok(prompt.includes('主人在十月拿到了新工作'));
  assert.ok(prompt.includes('# 2026-10 月沉淀'));
  assert.ok(prompt.includes('只写有依据'));
});

test('buildProfilePrompt：素材可缺省，传入时并入', () => {
  const empty = buildProfilePrompt('');
  assert.ok(empty.includes('只写有依据'));
  assert.ok(!empty.includes('【月报】'));
  const withMaterial = buildProfilePrompt('月报内容', '素材内容');
  assert.ok(withMaterial.includes('月报内容'));
  assert.ok(withMaterial.includes('素材内容'));
  assert.ok(withMaterial.includes('【当月素材】'));
});

test('parseProfile：去空白、折叠空行、保留单换行', () => {
  assert.equal(parseProfile('  情绪稳定  \n\n\n  沟通直接  \n\n'), '情绪稳定\n\n沟通直接');
  assert.equal(parseProfile(''), '');
  assert.equal(parseProfile(null), '');
  assert.equal(parseProfile('   \n\n  '), '');
});

test('parseProfile：按 maxLen 截断（默认 400）', () => {
  assert.equal(parseProfile('x'.repeat(800)).length, 400);
  assert.equal(parseProfile('x'.repeat(10), 5).length, 5);
  const tail = parseProfile('x'.repeat(800));
  assert.ok(!tail.includes('\n'), '截断后无换行残留');
});

test('parseProfile：剥离 <think> 推理块', () => {
  assert.equal(parseProfile('<think>内部推理</think>侧写正文'), '侧写正文');
  assert.equal(parseProfile('<think>没闭合的推理\n更多'), '', '未闭合的 think 整段剥掉');
});

test('loadProfile：不存在/损坏返回 null，正常解析', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-'));
  const file = path.join(dir, 'profile.json');
  try {
    assert.equal(loadProfile(file), null);
    fs.writeFileSync(file, '{bad json', 'utf8');
    assert.equal(loadProfile(file), null);
    fs.writeFileSync(file, JSON.stringify({ month: '2026-10', at: 123, profile: '侧写' }), 'utf8');
    assert.deepEqual(loadProfile(file), { month: '2026-10', at: 123, profile: '侧写' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 路由层：沿用 routes-smoke 的风格，独立构造 panel handler（内存中枢用临时 state 目录）。
test('GET /api/memory-core：空库返回空结构；无 token 403；action 校验', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-panel-'));
  const configPath = path.join(root, 'config.json');
  const config = { mode: 'live', healthPort: 0, models: { text: [] } };
  fs.writeFileSync(configPath, JSON.stringify(config), 'utf8');
  const ctx = {
    root,
    config,
    configPath,
    panelToken: 'smoke-token',
    logger: { info() {}, warn() {} },
    health: () => ({ ok: true }),
    snapshot: () => ({ mode: 'live' })
  };
  const server = http.createServer(createPanelHandler(ctx));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  config.healthPort = port;
  const url = `http://127.0.0.1:${port}`;
  try {
    // 无 token → 403（与 /api/character 一致，由面板层统一拦截）
    assert.equal((await fetch(url + '/api/memory-core')).status, 403);

    const res = await fetch(url + '/api/memory-core', { headers: { 'x-panel-token': 'smoke-token' } });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.deepEqual(data.entries, []);
    assert.deepEqual(data.archived, []);
    assert.deepEqual(data.loops, []);
    assert.deepEqual(data.stages, []);

    // 非法 action → 400；合法 action 但条目不存在 → 404
    const badAction = await fetch(url + '/api/memory-core/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-panel-token': 'smoke-token' },
      body: JSON.stringify({ action: 'nuke', id: 'x' })
    });
    assert.equal(badAction.status, 400);
    const missing = await fetch(url + '/api/memory-core/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-panel-token': 'smoke-token' },
      body: JSON.stringify({ action: 'boost', id: 'nope' })
    });
    assert.equal(missing.status, 404);
  } finally {
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
