import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseSticker, STICKER_EMOTION_TAGS, tagSticker, TEXT_REACTION_RULES } from '../src/character/expression.js';
import { matchSlang } from '../src/character/slang.js';

test('表情按关键词命中', () => {
  const stickers = [
    { desc: '笑死', url: 'https://x/1' },
    { desc: '睡觉猫', url: 'https://x/2' }
  ];
  assert.equal(chooseSticker('笑死我了', stickers)?.desc, '笑死');
  assert.equal(chooseSticker('晚安', stickers)?.desc, '睡觉猫');
  assert.equal(chooseSticker('普通聊天', stickers), null);
});

test('黑话命中并带解释', () => {
  const entries = [{ term: '捏', meaning: '语气词' }, { term: '冒泡', meaning: '出现' }];
  assert.match(matchSlang('出来冒泡捏', entries).join('；'), /冒泡.*出现/);
  assert.equal(matchSlang('普通聊天', entries).length, 0);
});

test('生气 mood：贴贴让位，库存无生气表情时宁可不发（B12）', () => {
  const stickers = [{ desc: '贴贴', url: 'https://x/tie' }];
  const text = '好生气，但是想抱抱';
  // mood 缺失回退现状：生气规则先命中但库存无生气表情 → 旧逻辑继续向下命中贴贴
  assert.equal(chooseSticker(text, stickers)?.desc, '贴贴');
  // angry mood：生气组规则权重 ×2 胜出，但库存无生气表情 → 不回退贴贴，宁可不发
  assert.equal(chooseSticker(text, stickers, { label: 'angry' }), null);
});

test('生气 mood 加权 ×2：生气组压过表序更前的笑死', () => {
  const stickers = [
    { desc: '笑死', url: 'https://x/laugh' },
    { desc: '生气', url: 'https://x/angry' }
  ];
  const text = '笑死了，越想越生气';
  assert.equal(chooseSticker(text, stickers)?.desc, '笑死');
  assert.equal(chooseSticker(text, stickers, { label: 'angry' })?.desc, '生气');
});

test('affection mood：贴贴规则加权 ×2 压过笑死', () => {
  const stickers = [
    { desc: '笑死', url: 'https://x/laugh' },
    { desc: '贴贴', url: 'https://x/tie' }
  ];
  const text = '笑死，好想贴贴';
  assert.equal(chooseSticker(text, stickers)?.desc, '笑死');
  assert.equal(chooseSticker(text, stickers, { label: 'affection' })?.desc, '贴贴');
});

test('mood 缺失/非法时回退现状（纯文本规则）', () => {
  const stickers = [
    { desc: '贴贴', url: 'https://x/tie' },
    { desc: '委屈猫', url: 'https://x/sad' }
  ];
  assert.equal(chooseSticker('想抱抱', stickers)?.desc, '贴贴');
  assert.equal(chooseSticker('想抱抱', stickers, null)?.desc, '贴贴');
  assert.equal(chooseSticker('想抱抱', stickers, { label: '开心' })?.desc, '贴贴');
  assert.equal(chooseSticker('好委屈', stickers, { label: 'calm' })?.desc, '委屈猫');
});

test('tagSticker：desc 关键词命中同义表（P1-5）', () => {
  assert.deepEqual(tagSticker('无语'), ['anxious', 'bored']);
  assert.deepEqual(tagSticker('生气'), ['angry']);
  assert.deepEqual(tagSticker('红温了'), ['angry']);
  assert.deepEqual(tagSticker('不服气'), ['angry']);
  assert.deepEqual(tagSticker('委屈猫'), ['sad']);
  assert.deepEqual(tagSticker('贴贴'), ['affection']);
  assert.deepEqual(tagSticker('笑死'), ['joy', 'funny']);
  // 多关键词合并去重（按表序）
  assert.deepEqual(tagSticker('笑死我了贴贴'), ['joy', 'funny', 'affection']);
  assert.deepEqual(tagSticker('红温了，真的生气'), ['angry']);
});

test('tagSticker：未知 desc 返回 []、非法输入容错', () => {
  assert.deepEqual(tagSticker('随便说点什么'), []);
  assert.deepEqual(tagSticker(''), []);
  assert.deepEqual(tagSticker(null), []);
  assert.deepEqual(tagSticker(undefined), []);
  assert.deepEqual(tagSticker(123), []);
});

test('STICKER_EMOTION_TAGS 覆盖 TEXT_REACTION_RULES 全部 desc 词（P1-5）', () => {
  const descs = new Set(TEXT_REACTION_RULES.flatMap((rule) => rule.desc));
  for (const desc of descs) {
    assert.ok(desc in STICKER_EMOTION_TAGS, `缺 desc 标签：${desc}`);
  }
});
