import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createPetEvents, attachPetEvents, getPetEventsHub } from '../src/runtime/pet-events.js';
import { createPanelHandler } from '../src/http/routes.js';

test('pet-events：seq 持久化——核心重启后序号单调不回退', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-seq-'));
  const file = path.join(dir, 'pet-events.seq');
  const first = createPetEvents({ file, waitMs: 50 });
  first.emit('say', { text: '一' });
  first.emit('say', { text: '二' });
  await new Promise((resolve) => setTimeout(resolve, 700)); // 等防抖持久化落盘
  // 模拟核心重启：新实例读回 seq，继续从 3 开始
  const second = createPetEvents({ file, waitMs: 50 });
  const e = second.emit('mood', { emotion: 'calm' });
  assert.equal(e.seq, 3);
  const snap = second.collect(0);
  assert.equal(snap.next, 3);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pet-events：emit/collect 游标与顺序', () => {
  const hub = createPetEvents({ waitMs: 50 });
  const a = hub.emit('say', { text: '第一句', via: 'qq-private' });
  const b = hub.emit('mood', { emotion: 'affection', intensity: 0.7 });
  assert.equal(a.seq, 1);
  assert.equal(b.seq, 2);
  const s1 = hub.collect(0);
  assert.equal(s1.events.length, 2);
  assert.equal(s1.events[0].kind, 'say');
  assert.equal(s1.events[0].text, '第一句');
  assert.equal(s1.next, 2);
  const s2 = hub.collect(a.seq);
  assert.equal(s2.events.length, 1);
  assert.equal(s2.events[0].kind, 'mood');
  assert.equal(s2.next, 2);
});

test('pet-events：字段清洗与上限', () => {
  const hub = createPetEvents({ maxEvents: 3, waitMs: 50 });
  hub.emit('say', { text: 'x'.repeat(1200), via: 'qq-private' });
  hub.emit('notify', { text: '钉住', pinned: true });
  hub.emit('mood', { emotion: 'calm', intensity: 3.5 });
  hub.emit('say', { text: '第四条' });
  const snap = hub.collect(0);
  assert.equal(snap.events.length, 3); // ring 上限 3，最旧的被挤掉
  assert.equal(snap.events[0].text, '钉住');
  assert.equal(snap.events[0].pinned, true);
  assert.equal(snap.events[1].intensity, 1); // 强度夹到 [0,1]
  assert.equal(snap.events[2].text, '第四条');
  // 独立清洗验证（不在 ring 内）：长文本截断
  const hub2 = createPetEvents({ maxEvents: 2, waitMs: 50 });
  const long = hub2.emit('incoming', { text: 'y'.repeat(1000) });
  assert.equal(long.text.length, 512);
});

test('pet-events：waitFor 立即返回与超时', async () => {
  const hub = createPetEvents({ waitMs: 40 });
  hub.emit('say', { text: '已有' });
  await hub.waitFor(0); // 已有新事件：立即 resolve
  const started = Date.now();
  await hub.waitFor(1, 30); // 无新事件：等超时
  assert.ok(Date.now() - started >= 20);
});

test('pet-events：waitFor 被新事件唤醒', async () => {
  const hub = createPetEvents({ waitMs: 5000 });
  const waiting = hub.waitFor(0);
  const woke = [];
  waiting.then(() => woke.push(Date.now()));
  const before = Date.now();
  setTimeout(() => hub.emit('mood', { emotion: 'sad', intensity: 0.6 }), 40);
  await waiting;
  assert.ok(Date.now() - before < 1000, '应在 emit 后立即醒来而不是等满 5s');
});

test('pet-events：hub 挂载（attachPetEvents/getPetEventsHub）', () => {
  const hub = createPetEvents({ waitMs: 50 });
  attachPetEvents(hub);
  assert.equal(getPetEventsHub(), hub);
  attachPetEvents(null);
  assert.equal(getPetEventsHub(), null);
});

test('pet-events：HTTP 长轮询端点（鉴权/立即返回/挂起唤醒）', async () => {
  const hub = createPetEvents({ waitMs: 300 });
  const ctx = {
    config: { mode: 'live', healthPort: 0 },
    root: '',
    panelToken: 'pet-token',
    petEvents: hub,
    logger: { info() {}, warn() {} }
  };
  const server = http.createServer(createPanelHandler(ctx));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  ctx.config.healthPort = server.address().port;
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    // 无 token → 403
    const denied = await fetch(url + '/api/pet/events?since=0');
    assert.equal(denied.status, 403);
    // 已有事件 → 立即回
    hub.emit('say', { text: '立刻', via: 'qq-private' });
    const instant = await (await fetch(url + '/api/pet/events?since=0', { headers: { 'x-panel-token': 'pet-token' } })).json();
    assert.equal(instant.ok, true);
    assert.equal(instant.events.length, 1);
    assert.equal(instant.events[0].text, '立刻');
    // 无新事件 → 挂起直到 emit 唤醒
    const pending = fetch(url + `/api/pet/events?since=${instant.next}&wait=2000`, { headers: { 'x-panel-token': 'pet-token' } });
    setTimeout(() => hub.emit('notify', { text: '醒来', pinned: true }), 60);
    const woke = await (await pending).json();
    assert.equal(woke.ok, true);
    assert.equal(woke.events.length, 1);
    assert.equal(woke.events[0].kind, 'notify');
    assert.equal(woke.events[0].pinned, true);
    // 命令端点：cockpit/quiet/clickthrough 转 command 事件；非法命令 400
    const cmdOk = await (await fetch(url + '/api/pet/command', {
      method: 'POST',
      headers: { 'x-panel-token': 'pet-token', 'content-type': 'application/json' },
      body: JSON.stringify({ cmd: 'cockpit' })
    })).json();
    assert.equal(cmdOk.ok, true);
    const tail = hub.collect(0);
    assert.equal(tail.events[tail.events.length - 1].kind, 'command');
    assert.equal(tail.events[tail.events.length - 1].text, 'cockpit');
    const bad = await fetch(url + '/api/pet/command', {
      method: 'POST',
      headers: { 'x-panel-token': 'pet-token', 'content-type': 'application/json' },
      body: JSON.stringify({ cmd: 'rm-rf' })
    });
    assert.equal(bad.status, 400);
  } finally {
    server.close();
  }
});
