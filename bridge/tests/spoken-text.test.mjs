// spoken-text 批次测试：P0-3 口语文本预处理（清洗/限长/情绪填充词/半句停）+ P0-4 脚本纯函数。
// 只依赖 node:test/node:assert，零外部依赖、不碰网络。运行: node tests/spoken-text.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toSpoken } from '../src/runtime/spoken-text.js';

// 公开导出不含 scripts/（部署脚本带本地路径），脚本纯函数测试在脚本缺失时跳过。
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'tts-emotion-selftest.mjs');

test('清洗：舞台指示（全角/半角括号）整体删除，嵌套靠两轮扫除', () => {
  assert.equal(toSpoken('（笑）你来啦', null), '你来啦');
  assert.equal(toSpoken('(笑)你来啦', null), '你来啦');
  assert.equal(toSpoken('他（小声）说（算了）', null), '他说');
  assert.equal(toSpoken('（他（小声）说）', null), '');
  assert.equal(toSpoken('【注意】别念括号外的字', null), '【注意】别念括号外的字'); // 方括号不是舞台指示
});

test('清洗：emoji 与颜文字符号删除，中文标点保留', () => {
  assert.equal(toSpoken('好耶😊🎉！', null), '好耶！');
  assert.equal(toSpoken('好耶≧▽≦', null), '好耶');
  assert.equal(toSpoken('嘿嘿(๑•̀ㅂ•́)و✧', null), '嘿嘿');
  assert.equal(toSpoken('啊？(д´Д｀)真的吗', null), '啊？真的吗');
  assert.equal(toSpoken('哭😭😭', null), '哭');
});

test('清洗：markdown 符号删除与多余空白/换行合并', () => {
  assert.equal(toSpoken('**你好** `世界` > 引用', null), '你好 世界 引用');
  assert.equal(toSpoken('  __强调__ #标题 ', null), '强调 标题');
  assert.equal(toSpoken('你  好\n\t吗？', null), '你 好 吗？');
});

test('限长：保留前 2 句、总长 ≤40 字、超长按句丢弃、单句超长截断', () => {
  assert.equal(toSpoken('第一句。第二句。第三句。', null), '第一句。第二句。');
  const s1 = '一二三四五六七八九十一二三四五六七八九十。'; // 21 字
  const s2 = '二二三四五六七八九十二二三四五六七八九十。'; // 21 字
  assert.equal(toSpoken(s1 + s2, null), s1); // 42 > 40 → 丢第二句
  assert.equal(toSpoken('啊'.repeat(50) + '。', null), '啊'.repeat(40)); // 单句 51 字 → 截 40
  // 起首省略号并入下一句，不单独立句："……嗯，我在听。"算一句
  assert.equal(toSpoken('……嗯，我在听。然后呢？', null), '……嗯，我在听。然后呢？');
});

test('opts：maxChars/maxSentences 可覆盖，非法值回默认 40/2', () => {
  const text = '一二三四五。六七八九十。';
  assert.equal(toSpoken(text, null, { maxSentences: 1 }), '一二三四五。');
  assert.equal(toSpoken('啊'.repeat(30) + '。', null, { maxChars: 10 }), '啊'.repeat(10));
  assert.equal(toSpoken(text, null, { maxChars: 'bad', maxSentences: 0 }), text); // 非法回默认
  assert.equal(toSpoken(text, null, null), text);
});

test('情绪填充词：angry 前插"啧，"（已以拟声开头不重复加）', () => {
  const angry = { label: 'angry', valence: -0.7, arousal: 0.8, intensity: 0.9 };
  assert.equal(toSpoken('你给我等着。', angry), '啧，你给我等着。');
  assert.equal(toSpoken('啧，你等着。', angry), '啧，你等着。');
  assert.equal(toSpoken('哼，行吧。', angry), '哼，行吧。');
  assert.equal(toSpoken('喂，别走。', angry), '喂，别走。');
});

test('情绪填充词：sad 无省略号尾加"……"，有省略号不加', () => {
  const sad = { label: 'sad', valence: -0.6, arousal: 0.15, intensity: 0.8 };
  assert.equal(toSpoken('我不想说话。', sad), '我不想说话。……');
  assert.equal(toSpoken('我……没事。', sad), '我……没事。');
  assert.equal(toSpoken('算了...', sad), '算了...'); // ASCII 三点也算省略号
});

test('情绪填充词：anxious 前插"那个…"，已有填充词/起首省略号不叠三连点', () => {
  const anxious = { label: 'anxious', valence: -0.2, arousal: 0.85, intensity: 0.8 };
  assert.equal(toSpoken('我有点慌。', anxious), '那个…我有点慌。');
  assert.equal(toSpoken('那个…我有点慌。', anxious), '那个…我有点慌。');
  assert.equal(toSpoken('……嗯，我在听。', anxious), '那个……嗯，我在听。');
});

test('情绪填充词：affection 结尾无"哈/啦/呀"时在句末标点前补"啦"', () => {
  const affection = { label: 'affection', valence: 0.6, arousal: 0.3, intensity: 0.7 };
  assert.equal(toSpoken('你真棒。', affection), '你真棒啦。');
  assert.equal(toSpoken('就这？真拿你没办法。', affection), '就这？真拿你没办法啦。');
  assert.equal(toSpoken('……嗯，我在听。', affection), '……嗯，我在听啦。');
  assert.equal(toSpoken('你好呀。', affection), '你好呀。');
  assert.equal(toSpoken('谢啦！', affection), '谢啦！');
  assert.equal(toSpoken('哈哈。', affection), '哈哈。');
});

test('calm 与 label 缺失不动文本；空串/异常透传；标点保留', () => {
  assert.equal(toSpoken('你说的这些，我都知道啦。', { label: 'calm' }), '你说的这些，我都知道啦。');
  assert.equal(toSpoken('就这？', null), '就这？');
  assert.equal(toSpoken('就这？', {}), '就这？');
  assert.equal(toSpoken('就这？', 'angry'), '就这？'); // mood 非对象 → 无 label
  assert.equal(toSpoken(''), '');
  assert.equal(toSpoken(null), '');
  assert.equal(toSpoken('（笑）'), ''); // 清洗后无内容
  assert.equal(toSpoken('你，说的…都对。', null), '你，说的…都对。'); // 逗号/省略号原样（半句停）
  assert.equal(toSpoken(123, null), '123'); // 非字符串按字符串处理
});

test('P0-4 脚本纯函数：buildSamples 15 条、blindName 命名、全链路抽查', { skip: !fs.existsSync(SCRIPT) }, async () => {
  const mod = await import('../scripts/tts-emotion-selftest.mjs');
  const samples = mod.buildSamples();
  assert.equal(samples.length, 15);
  const labels = ['calm', 'affection', 'angry', 'sad', 'anxious'];
  samples.forEach((sample, index) => {
    assert.equal(sample.label, labels[Math.floor(index / 3)], `第 ${index + 1} 条 label`);
    assert.ok(sample.text.length > 0);
    assert.ok(sample.spoken.length > 0);
    assert.equal(typeof sample.params.temperature, 'number');
    assert.deepEqual(sample.mood, { label: sample.label, valence: sample.mood.valence, arousal: sample.mood.arousal, intensity: sample.mood.intensity });
  });
  // 同句不同情绪：参数与 spoken 都应不同（填充词加戏、参数随情绪变）
  const calm2 = samples[1];       // calm × 句2
  const angry2 = samples[2 * 3 + 1]; // angry × 句2（angry 块 = 第 7~9 条）
  assert.equal(calm2.spoken, '就这？真拿你没办法。');
  assert.equal(angry2.spoken, '啧，就这？真拿你没办法。');
  assert.notDeepEqual(angry2.params, calm2.params);
  assert.equal(mod.blindName(1), 'b01');
  assert.equal(mod.blindName(15), 'b15');
});
