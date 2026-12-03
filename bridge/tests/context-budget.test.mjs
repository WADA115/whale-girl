import assert from 'node:assert/strict';
import { estimateTokens, prepareToolMessages } from '../src/core/context-budget.js';

const messages = [
  { role: 'system', content: '你是鱼鱼' },
  { role: 'user', content: '看看这个视频' },
  { role: 'assistant', content: null, tool_calls: [{ id: 'c1', function: { name: 'bili_video_content', arguments: '{}' } }] },
  { role: 'tool', tool_call_id: 'c1', content: '字幕'.repeat(20000) }
];

const result = prepareToolMessages(messages, {
  limits: { maxInputChars: 24000, maxToolResultChars: 4000, maxTotalToolResultChars: 8000 },
  toolsChars: 500
});

assert.equal(result.changed, true);
assert.equal(messages.at(-1).content.length <= 4000 + 40, true);
assert.equal(messages[1].content, '看看这个视频');
assert.equal(estimateTokens('你好') >= 2, true);
assert.equal(estimateTokens('hello') >= 1, true);

console.log('context-budget.test: assertions passed');
