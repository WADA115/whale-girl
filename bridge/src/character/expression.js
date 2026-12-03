import fs from 'node:fs';

// Shared text-reaction rules. Also consumed by pet-emotion.js to derive the
// desktop pet's conversation emotion. Order and desc arrays are load-bearing
// for chooseSticker; do not reorder without checking both consumers.
export const TEXT_REACTION_RULES = [
  { re: /(笑死|哈哈哈|草)/, desc: ['笑死', '哈哈哈'] },
  { re: /(在吗|在不)/, desc: ['在吗'] },
  { re: /(难绷|绷不住)/, desc: ['难绷', '绷不住'] },
  { re: /(晚安|睡了|困了)/, desc: ['睡觉猫', '晚安', '困了'] },
  { re: /(委屈|难过|想哭)/, desc: ['委屈猫', '委屈'] },
  { re: /(猫猫|猫咪)/, desc: ['猫猫'] },
  { re: /(不服|生气|红温)/, desc: ['不服气', '生气', '红温了'] },
  { re: /(无语|离谱)/, desc: ['无语', '离谱'] },
  { re: /(喜欢|爱你|贴贴|抱抱)/, desc: ['喜欢', '爱你', '贴贴', '抱抱'] },
  { re: /(震惊|真的假的|好家伙)/, desc: ['震惊', '真的假的', '好家伙'] },
  { re: /(谢谢|多谢)/, desc: ['谢谢'] },
  { re: /(对不起|抱歉)/, desc: ['对不起'] },
  { re: /(摸鱼|偷懒)/, desc: ['摸鱼中'] },
  { re: /(好累|累了|心累)/, desc: ['好累', '心累'] },
  { re: /(饿了|干饭)/, desc: ['饿了', '干饭人'] },
  { re: /(早安|早上好)/, desc: ['早安'] }
];

export function loadStickers(file) {
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list.filter((x) => x?.url) : [];
  } catch {
    return [];
  }
}

// P0-5：mood.label → 情绪规则组（按规则 desc 关键词归属，不改 TEXT_REACTION_RULES 结构，
// rule.re / rule.desc 字段保持兼容，pet-emotion.js 的 shared() 引用不受影响）。
// 命中同组规则时权重 ×2；calm 不在此表 → 不加权。
const MOOD_RULE_DESC = {
  angry: ['不服', '生气', '红温'],
  sad: ['委屈', '难过'],
  affection: ['喜欢', '爱你', '贴贴', '抱抱'],
  anxious: ['无语', '离谱']
};

export function chooseSticker(text, stickers, mood = null) {
  const value = String(text ?? '');
  const label = mood && typeof mood === 'object' && !Array.isArray(mood)
    ? String(mood.label ?? '').toLowerCase()
    : '';
  const group = MOOD_RULE_DESC[label] ?? null;
  // 先按加权评分再选（替代“第一个命中即选”）：文本规则命中权重基数保持 1，
  // 同情绪组规则权重 ×2；只有最高分规则参与选择，mood 缺失/非法时全部同分，
  // 与旧“按表序第一个命中”行为完全一致。
  let best = 0;
  const scored = [];
  for (const rule of TEXT_REACTION_RULES) {
    if (!rule.re.test(value)) continue;
    const inGroup = group
      ? rule.desc.some((desc) => group.some((key) => String(desc).includes(key)))
      : false;
    const score = inGroup ? 2 : 1;
    scored.push({ rule, score });
    if (score > best) best = score;
  }
  // 最高分规则组内按表序取第一个有库存表情的；mood 组命中但库存无对应表情时
  // 宁可不发，不回退其他情绪组表情（B12：负面情绪别发可爱贴图）。
  for (const { rule, score } of scored) {
    if (score < best) continue;
    const hits = stickers.filter((x) => rule.desc.some((desc) => String(x.desc ?? '').includes(desc)));
    if (hits.length) return hits[Math.floor(Math.random() * hits.length)];
  }
  return null;
}

// P1-5：sticker desc 关键词 → 情绪标签同义表（语义辅助）。
// 关键词覆盖 TEXT_REACTION_RULES 的全部 desc 常见词；只供将来语义消歧与面板展示，
// chooseSticker 不消费本表，行为不变。
export const STICKER_EMOTION_TAGS = {
  笑死: ['joy', 'funny'],
  哈哈哈: ['joy', 'funny'],
  在吗: ['neutral', 'greet'],
  难绷: ['awkward', 'funny'],
  绷不住: ['awkward', 'funny'],
  睡觉猫: ['sleepy', 'calm'],
  晚安: ['sleepy', 'calm'],
  困了: ['sleepy', 'tired'],
  委屈猫: ['sad'],
  委屈: ['sad'],
  猫猫: ['cute', 'calm'],
  猫咪: ['cute', 'calm'],
  不服气: ['angry'],
  生气: ['angry'],
  红温了: ['angry'],
  红温: ['angry'],
  不服: ['angry'],
  无语: ['anxious', 'bored'],
  离谱: ['anxious', 'surprised'],
  喜欢: ['affection', 'joy'],
  爱你: ['affection'],
  贴贴: ['affection'],
  抱抱: ['affection'],
  震惊: ['surprised'],
  真的假的: ['surprised'],
  好家伙: ['surprised'],
  谢谢: ['grateful'],
  多谢: ['grateful'],
  对不起: ['sorry', 'sad'],
  抱歉: ['sorry', 'sad'],
  摸鱼中: ['relaxed', 'lazy'],
  好累: ['tired'],
  心累: ['tired'],
  饿了: ['hungry'],
  干饭人: ['hungry', 'joy'],
  早安: ['calm', 'cheerful'],
  早上好: ['calm', 'cheerful']
};

// 纯函数：desc → 情绪标签数组（按表序命中合并去重）；未知 desc 返回 []。
export function tagSticker(desc) {
  const value = String(desc ?? '');
  const tags = [];
  for (const [key, list] of Object.entries(STICKER_EMOTION_TAGS)) {
    if (!value.includes(key)) continue;
    for (const tag of list) {
      if (!tags.includes(tag)) tags.push(tag);
    }
  }
  return tags;
}
