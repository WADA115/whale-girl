import assert from 'node:assert/strict';
import { humanizeReply, sanitizeReply } from '../src/core/reply.js';

// P0-3 句号收尾抖动：输出 = 正文 + 尾标（无 | 。 | …… | ~ | ？）多选一，由 hash 决定。
// 旧断言只锁定正文，末句尾标用允许集合放行。
function withTrailing(body) {
  return new RegExp(`^${body}(。|……|~|？)?$`);
}

const cases = [
  {
    name: 'removes assistant template sentences',
    input: '首先，你需要先休息。其次，不要硬撑。总之，希望对你有所帮助。',
    body: '你需要先休息。不要硬撑'
  },
  {
    name: 'removes markdown and list markers',
    input: '**建议**：您可以先喝点水。\n\n- 早点睡\n- 别熬夜',
    exact: '你可以先喝点水。\n早点睡\n别熬夜'
  },
  {
    name: 'keeps ordinary short reply',
    input: '今天有点累的话，就先去躺一会儿。不用硬撑着。',
    body: '今天有点累的话，就先去躺一会儿。不用硬撑着'
  },
  {
    name: 'removes formal summary lead-ins but keeps content',
    input: '需要注意的是，这个问题比较复杂。总的来说，我们可以分三步解决。',
    body: '这个问题比较复杂。我们可以分三步解决'
  },
  {
    name: 'does not turn advice into empty text',
    input: '建议你早点睡。',
    body: '建议你早点睡'
  },
  {
    name: 'strips summary label but keeps the sentence',
    input: '总结就一句：先歇着，别硬撑。',
    body: '先歇着，别硬撑'
  }
];

for (const item of cases) {
  const actual = humanizeReply(item.input);
  if (item.exact !== undefined) {
    assert.equal(actual, item.exact, `${item.name}: ${JSON.stringify(actual)}`);
  } else {
    assert.match(actual, withTrailing(item.body), `${item.name}: ${JSON.stringify(actual)}`);
  }
}

assert.match(sanitizeReply('首先，好的。', 3), /^好的…?$/);
assert.equal(humanizeReply(''), '');
console.log(`humanize.test: ${cases.length + 2} assertions passed`);
