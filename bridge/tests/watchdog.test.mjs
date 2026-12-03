import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

// 公开导出不含 scripts/，watchdog 脚本缺失时跳过（该测试要 spawn scripts/watchdog.mjs）。
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'watchdog.mjs');

test('watchdog 第二个实例会被锁挡住', { skip: !fs.existsSync(SCRIPT) }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'watchdog-test-'));
  const lock = path.join(root, 'watchdog.lock');
  const log = path.join(root, 'watchdog.log');
  const cfg = path.join(root, 'watchdog.json');
  fs.writeFileSync(cfg, JSON.stringify({ lockFile: lock, logFile: log, healthUrl: 'http://127.0.0.1:1/healthz' }));
  const script = SCRIPT;
  const env = { ...process.env, WATCHDOG_CONFIG: cfg, WATCHDOG_DRY: '1', WATCHDOG_HOLD_MS: '1800' };
  const first = spawn(process.execPath, [script], { cwd: path.resolve('.'), env, stdio: 'ignore' });
  // 等第一个实例真的拿到锁再启动第二个，避免 CI 上 node 冷启动慢导致两实例同时抢锁
  const lockDeadline = Date.now() + 10000;
  while (Date.now() < lockDeadline && !fs.existsSync(lock)) {
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(fs.existsSync(lock), 'first watchdog never took the lock');
  const started = Date.now();
  const second = spawn(process.execPath, [script], { cwd: path.resolve('.'), env, stdio: 'ignore' });
  const code = await new Promise((resolve) => second.on('exit', resolve));
  const elapsed = Date.now() - started;
  await new Promise((resolve) => first.on('exit', resolve));
  assert.equal(code, 0);
  assert.ok(elapsed < 10000, `second took ${elapsed}ms`);
  fs.rmSync(root, { recursive: true, force: true });
});
