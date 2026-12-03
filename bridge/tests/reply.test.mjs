import assert from 'node:assert/strict';
import test from 'node:test';
import { humanizeReply, sanitizeReply, WRITTEN_WORDS, AI_LEAD, AI_META } from '../src/core/reply.js';

// P0-3 句号收尾抖动：输出 = 正文 + 尾标（无 | 。 | …… | ~ | ？）多选一，由 hash 决定。
// 断言只锁定正文与稳定性，不锁定 hash 桶。
function trailingPeriod(text) {
  return new RegExp(`^${text}(。|……|~|？)?$`);
}

test('保留她自己写下的换行', () => {
  assert.equal(sanitizeReply('第一句\n第二句'), '第一句\n第二句');
});

test('行内多余空白仍然收掉', () => {
  assert.equal(sanitizeReply('第一句    第二句'), '第一句 第二句');
});

test('P0-3：WRITTEN_WORDS 词表与 AI 正则完整导出', () => {
  assert.equal(WRITTEN_WORDS['因此'], '所以');
  assert.equal(WRITTEN_WORDS['此外'], '还有');
  assert.equal(WRITTEN_WORDS['非常'], '挺');
  assert.equal(WRITTEN_WORDS['进行'], '弄');
  assert.equal(WRITTEN_WORDS['关于'], '就');
  assert.equal(WRITTEN_WORDS['以及'], '还有');
  assert.equal(WRITTEN_WORDS['该'], '这');
  assert.equal(WRITTEN_WORDS['请'], '');
  assert.equal(WRITTEN_WORDS['立刻'], '马上');
  assert.equal(WRITTEN_WORDS['然而'], '不过');
  assert.equal(WRITTEN_WORDS['显然'], '明显是');
  assert.ok(AI_LEAD instanceof RegExp);
  assert.ok(AI_META instanceof RegExp);
});

test('P0-3：书面词替换', () => {
  assert.match(humanizeReply('因此，你先休息。'), trailingPeriod('所以，你先休息'));
  assert.match(humanizeReply('这件事因此很麻烦。'), trailingPeriod('这件事所以很麻烦'));
  assert.match(humanizeReply('我非常喜欢这个。'), trailingPeriod('我挺喜欢这个'));
  assert.match(humanizeReply('请您稍等。'), trailingPeriod('你稍等'));
  assert.match(humanizeReply('该问题稍后再看。'), trailingPeriod('这问题稍后再看'));
});

test('P0-3：引号内不替换', () => {
  assert.match(humanizeReply('他说"因此不用改"。'), trailingPeriod('他说"因此不用改"'));
  assert.match(humanizeReply('他写「非常好看」。'), trailingPeriod('他写「非常好看」'));
});

test('P0-3：复合词/口语用法不误伤', () => {
  assert.match(humanizeReply('这是一首进行曲。'), trailingPeriod('这是一首进行曲'));
  assert.match(humanizeReply('这是一个非常人。'), trailingPeriod('这是一个非常人'));
  assert.match(humanizeReply('你该睡了。'), trailingPeriod('你该睡了'));
});

test('P0-3：句号收尾抖动（hash 稳定，任何句数都生效）', () => {
  const evenInput = '第一句。第二句。第三句。';
  const once = humanizeReply(evenInput);
  const twice = humanizeReply(evenInput);
  assert.equal(once, twice, '同文本多次调用结果稳定');
  assert.match(once, trailingPeriod('第一句。第二句。第三句'));
  const oddInput = '甲乙丙。丁戊己。庚辛壬。';
  assert.match(humanizeReply(oddInput), trailingPeriod('甲乙丙。丁戊己。庚辛壬'));
});

test('P0-3：非句号收尾不动', () => {
  assert.equal(humanizeReply('好。行。第三句！'), '好。行。第三句！');
  assert.equal(humanizeReply('好。行。第三句……'), '好。行。第三句……');
  assert.equal(humanizeReply('好。行。第三句？'), '好。行。第三句？');
});

test('P0-3：短回复句号同样抖动', () => {
  assert.match(humanizeReply('好。行。'), trailingPeriod('好。行'));
  assert.match(humanizeReply('在。'), trailingPeriod('在'));
});

test('P0-3：句号+空格+句号归一', () => {
  assert.match(humanizeReply('第一句。 。第二句。第三句。'), trailingPeriod('第一句。第二句。第三句'));
});

test('P0-3：连续感叹号/问号保留（附 A #13）', () => {
  assert.equal(humanizeReply('不是吧！！！'), '不是吧！！！');
  assert.equal(humanizeReply('真的吗？？？'), '真的吗？？？');
  assert.equal(humanizeReply('啊。 。。行。'), humanizeReply('啊。 。。行。'));
});
