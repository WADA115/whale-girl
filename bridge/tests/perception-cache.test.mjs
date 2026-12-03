import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPerceptionCache } from '../src/runtime/perception-cache.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-perception-'));
const file = path.join(dir, 'perception.json');
const cache = createPerceptionCache({ file, maxEntries: 10, maxFullChars: 12000 });

const item = cache.add({
  kind: 'screen',
  key: 'private:local',
  summary: '屏幕上是一个 IDE 窗口',
  full: 'VS Code\n终端报错 TS2345\n配置文件 tsconfig.json\n右侧是浏览器'
});
assert.ok(item.id);
const text = cache.describe({ query: 'TS2345 报错', key: 'private:local' });
assert.match(text, /TS2345/);
assert.equal(cache.describe({ query: '报错', key: 'private:other' }), '');
assert.equal(cache.get(item.id).kind, 'screen');

const reloaded = createPerceptionCache({ file, maxEntries: 10 });
assert.match(reloaded.describe({ query: 'tsconfig', key: 'private:local' }), /tsconfig/);

fs.rmSync(dir, { recursive: true, force: true });
console.log('perception-cache.test: assertions passed');
