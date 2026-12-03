import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConversationState } from '../src/character/conversation-state.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-conversation-state-'));
const file = path.join(dir, 'state.json');
const state = createConversationState({ file });

state.observe('private:local', { userText: '项目代号是 BLUE-47，阈值 73.5%。' });
state.observe('private:local', { userText: '端口用 4567。还没定模型用哪个。' });
const text = state.describe('private:local');
state.observe('private:local', { userText: '刚才项目代号、阈值、端口分别是什么？' });
const afterQuestion = state.describe('private:local');
assert.doesNotMatch(afterQuestion, /刚才项目代号/);
assert.doesNotMatch(afterQuestion, /最后确认一下/);

assert.match(text, /BLUE-47/);
assert.match(text, /73\.5%/);
assert.match(text, /4567/);
assert.match(text, /还没定/);
assert.match(text, /当前话题/);

state.observe('private:local', { userText: '视觉模型用 qwen3-vl:4b。' });
state.observe('private:local', { userText: '视觉模型改用 qwen3-vl:8b。' });
const revised = state.describe('private:local');
assert.match(revised, /qwen3-vl:8b/);
assert.doesNotMatch(revised, /qwen3-vl:4b/);
assert.equal(state.snapshot().chats['private:local'].facts.some((x) => x.supersededBy), true);

const reloaded = createConversationState({ file });
assert.match(reloaded.describe('private:local'), /BLUE-47/);
fs.rmSync(dir, { recursive: true, force: true });
console.log('conversation-state.test: assertions passed');
