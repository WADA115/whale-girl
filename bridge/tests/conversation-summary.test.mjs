import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConversationSummaries } from '../src/character/conversation-summary.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-conversation-summary-'));
const file = path.join(dir, 'summary.json');
const store = createConversationSummaries({ file, minTurns: 4, maxNewTurns: 8 });
let calls = 0;
const router = {
  async generate({ system, user }) {
    calls += 1;
    assert.match(system, /记忆整理器/);
    assert.match(user, /BLUE-47/);
    assert.match(user, /PostgreSQL 16/);
    return { text: '在聊 BLUE-47，确认阈值 73.5%、端口 4567、PostgreSQL 16；模型还没定。' };
  }
};
const now = Date.now();
const turns = [
  { role: 'user', text: '项目代号 BLUE-47，阈值 73.5%', at: now - 3000 },
  { role: 'assistant', text: '记下了。', at: now - 2500 },
  { role: 'user', text: '端口 4567，模型还没定', at: now - 2000 },
  { role: 'assistant', text: '好。', at: now - 1500 }
];
const result = await store.maybeSummarize({ key: 'private:local', turns, router, facts: '数据库用 PostgreSQL 16' });
assert.match(result, /BLUE-47/);
assert.equal(calls, 1);
assert.match(store.describe('private:local'), /BLUE-47/);

const reloaded = createConversationSummaries({ file, minTurns: 4 });
assert.match(reloaded.describe('private:local'), /73\.5%/);

fs.rmSync(dir, { recursive: true, force: true });
console.log('conversation-summary.test: assertions passed');
