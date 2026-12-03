import assert from 'node:assert/strict';
import { createSelfModel } from '../src/character/self-model.js';
import { reviewReplyWithSelf } from '../src/runtime/self-review.js';

const selfModel = createSelfModel({});
selfModel.recordValue('不替他做决定，陪他想可以', { key: 'private:local' });

let calls = 0;
const router = {
  async generate() {
    calls += 1;
    return { text: '这个我不替你定。你想先按哪个方向？' };
  }
};
const revised = await reviewReplyWithSelf({
  textRouter: router,
  selfModel,
  draft: '那就按我说的做。',
  query: '你帮我决定吧，我不想定',
  key: 'private:local'
});
assert.match(revised, /不替你定/);
assert.equal(calls, 1);

const untouched = await reviewReplyWithSelf({
  textRouter: router,
  selfModel,
  draft: '今天天气不错。',
  query: '天气怎么样',
  key: 'private:local'
});
assert.equal(untouched, '今天天气不错。');
assert.equal(calls, 1);
console.log('self-review.test: assertions passed');
