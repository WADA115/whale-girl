import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSceneStore } from '../src/character/scene.js';
import { createConversationState } from '../src/character/conversation-state.js';
import { createConversationSummaries } from '../src/character/conversation-summary.js';
import { createTranscriptRetriever } from '../src/runtime/transcript-retrieval.js';
import { buildChatContext } from '../src/runtime/actor-context.js';
import { estimateTokens, prepareToolMessages } from '../src/core/context-budget.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-context-100-'));
const transcriptDir = path.join(dir, 'transcripts');
const scenes = createSceneStore({ file: path.join(dir, 'scenes.json'), transcriptDir, maxTurns: 200 });
const state = createConversationState({ file: path.join(dir, 'conversation-state.json') });
const summaries = createConversationSummaries({ file: path.join(dir, 'summary.json'), minTurns: 8, maxNewTurns: 20 });
const retriever = createTranscriptRetriever({ dir: transcriptDir, embedding: false });
let summaryCalls = 0;
const fakeRouter = {
  async generate() {
    summaryCalls += 1;
    return { text: '在聊 BLUE-47 项目，确认阈值 73.5%、端口 4567；后面继续在核对参数。' };
  }
};

const key = 'private:local';
for (let i = 0; i < 100; i += 1) {
  const seeded = {
    3: '项目代号是 BLUE-47，阈值 73.5%，端口 4567。',
    10: '数据库用 PostgreSQL 16。',
    20: '缓存用 Redis 7.2。',
    30: '视觉模型用 qwen3-vl:4b。'
  };
  const user = seeded[i] || `第 ${i} 轮，继续聊项目，补充一点细节。`;
  const reply = `收到第 ${i} 轮。`;
  scenes.pushTurn(key, 'user', user);
  scenes.pushTurn(key, 'assistant', reply);
  state.observe(key, { userText: user, assistantText: reply });
  if (i % 8 === 7) await summaries.maybeSummarize({ key, turns: scenes.get(key).turns, router: fakeRouter });
}

const scene = scenes.get(key);
const historyTurns = scene.turns.slice(0, -1).slice(-30);
const cutoff = historyTurns[0]?.at || 0;
const older = await retriever.search({ key, query: 'BLUE-47 阈值 端口', beforeAt: cutoff, maxChars: 500 });
assert.match(older, /BLUE-47/);

const historyText = historyTurns.slice(-8).map((turn) => `${turn.role === 'assistant' ? '我' : '对方'}：${turn.text}`).join('\n');
const { chatNotes, chatTail } = buildChatContext({
  historyText,
  current: { quoted: null },
  text: '刚才那个项目代号和阈值是多少？',
  conversationStateText: state.describe(key),
  conversationSummaryText: summaries.describe(key),
  olderTranscriptText: older,
  metacognitionText: ''
});
assert.match(chatNotes, /BLUE-47/);
assert.match(chatNotes, /73\.5%/);
assert.match(chatNotes, /PostgreSQL 16/);
assert.match(chatNotes, /Redis 7\.2/);
assert.match(chatNotes, /qwen3-vl:4b/);
assert.match(chatTail, /刚才那个项目代号/);

const messages = [
  { role: 'system', content: '系统' },
  { role: 'user', content: chatTail },
  { role: 'assistant', content: null, tool_calls: [{ id: 'x', function: { name: 't', arguments: '{}' } }] },
  { role: 'tool', tool_call_id: 'x', content: '长内容'.repeat(9000) }
];
prepareToolMessages(messages, { limits: { maxInputChars: 24000, maxToolResultChars: 4000, maxTotalToolResultChars: 8000 }, toolsChars: 1000 });
assert.equal(messages[1].content, chatTail);
assert.equal(messages.at(-1).content.length <= 4040, true);
assert.equal(estimateTokens(chatNotes + chatTail) < 24000, true);
assert.equal(summaryCalls > 0, true);

fs.rmSync(dir, { recursive: true, force: true });
console.log(`context-100-turn.test: passed (${summaryCalls} summaries)`);
