// P2-2：LIWC 风格中文词典打分（“AI 味分”）。纯函数、零运行时依赖、不抛异常。
// 复用 text-stats.analyze 的句切分/标点统计与 reply.js 的书面词表；
// breakdown 明细供面板展示，阈值建议见 aiFlavorVerdict。
import { analyze } from './text-stats.js';
import { WRITTEN_WORDS } from './reply.js';

// reply.js 的同名正则未导出，这里按同一语义本地复制（客服模板句：希望对你有所帮助/如果你还有问题…）
const AI_FRAGMENT = /希望(?:这|以上内容|我的回答)?对你有(?:所)?帮助|如果你(?:还)?有(?:其他|任何)?(?:问题|需要)[，,]?\s*(?:随时|可以|欢迎)/g;

// 排比/结构词：全文任意位置出现都计（句首命中已由 AI_LEAD 计入 aiLeadHits，
// 这里是独立的“排比结构”轴，两者口径不同）
const STRUCT_WORDS = ['首先', '其次', '再次', '最后', '总之', '综上所述', '总而言之', '一方面', '另一方面', '不仅'];

// “不是…而是…”对比句式（中间最多跨 24 字，不跨句）
const CONTRAST = /不是[^。！？!?…]{1,24}而是/g;

// 各成分权重与上限（工程拍定；测试与面板展示共用同一口径）
const WEIGHTS = {
  writtenEach: 9, writtenCap: 36, // 书面词命中（WRITTEN_WORDS 键，权重高）
  leadEach: 7, leadCap: 21, // 句首 AI_LEAD / AI_META 命中
  fragmentEach: 8, fragmentCap: 16, // 客服模板句 AI_FRAGMENT 命中
  periodMax: 18, periodStart: 0.6, // 句号收尾率 >60% 起线性加分
  varianceMax: 15, varianceCv: 0.35, // 句长变异系数低于 0.35 起加分（越均匀分越高）
  structureEach: 4, structureCap: 16, // 排比/结构词
  contrastEach: 6, contrastCap: 12 // 连用“不是…而是…”
};

function compute(text, statsInput) {
  const value = String(text ?? '').trim();
  const usable = statsInput && typeof statsInput === 'object' && !Array.isArray(statsInput) ? statsInput : null;
  const stats = usable || analyze(value);
  const sentenceLengths = (Array.isArray(stats.sentenceLengths) ? stats.sentenceLengths : [])
    .map(Number)
    .filter(Number.isFinite);
  const sentences = sentenceLengths.length;

  // 书面词命中（高权重）
  const writtenHits = Math.max(0, Number(stats.writtenWordHits) || 0);
  const writtenList = [];
  for (const word of Object.keys(WRITTEN_WORDS)) {
    const hits = value ? value.split(word).length - 1 : 0;
    if (hits > 0) writtenList.push({ word, hits });
  }
  const writtenScore = Math.min(WEIGHTS.writtenCap, writtenHits * WEIGHTS.writtenEach);

  // 客服套话：句首 AI_LEAD/AI_META + 全文 AI_FRAGMENT
  const leadHits = Math.max(0, Number(stats.aiLeadHits) || 0);
  const leadScore = Math.min(WEIGHTS.leadCap, leadHits * WEIGHTS.leadEach);
  const fragmentHits = value ? (value.match(AI_FRAGMENT) || []).length : 0;
  const fragmentScore = Math.min(WEIGHTS.fragmentCap, fragmentHits * WEIGHTS.fragmentEach);

  // 句号收尾率偏高（>60% 起算，线性加到满分）
  const ratio = Math.max(0, Math.min(1, Number(stats.periodEndingRatio) || 0));
  const periodScore = sentences >= 2 && ratio > WEIGHTS.periodStart
    ? Math.min(WEIGHTS.periodMax, ((ratio - WEIGHTS.periodStart) / (1 - WEIGHTS.periodStart)) * WEIGHTS.periodMax)
    : 0;

  // 句长方差过低（变异系数越小越均匀、越像模板输出）
  const mean = sentences ? sentenceLengths.reduce((a, b) => a + b, 0) / sentences : 0;
  const variance = sentences ? sentenceLengths.reduce((a, b) => a + (b - mean) ** 2, 0) / sentences : 0;
  const cv = mean > 0 ? Math.sqrt(variance) / mean : 0;
  const varianceScore = sentences >= 3 && mean >= 4
    ? Math.max(0, Math.min(1, 1 - cv / WEIGHTS.varianceCv)) * WEIGHTS.varianceMax
    : 0;

  // 排比/结构词与“不是…而是…”连用
  let structureHits = 0;
  if (value) for (const word of STRUCT_WORDS) structureHits += value.split(word).length - 1;
  const structureScore = Math.min(WEIGHTS.structureCap, structureHits * WEIGHTS.structureEach);
  const contrastHits = value ? (value.match(CONTRAST) || []).length : 0;
  const contrastScore = Math.min(WEIGHTS.contrastCap, contrastHits * WEIGHTS.contrastEach);

  const parts = {
    written: { hits: writtenHits, words: writtenList, score: writtenScore },
    lead: { hits: leadHits, score: leadScore },
    fragment: { hits: fragmentHits, score: fragmentScore },
    period: { ratio, score: periodScore },
    variance: { cv: Math.round(cv * 1000) / 1000, score: varianceScore },
    structure: { hits: structureHits, score: structureScore },
    contrast: { hits: contrastHits, score: contrastScore }
  };
  const total = writtenScore + leadScore + fragmentScore + periodScore + varianceScore + structureScore + contrastScore;
  const score = Math.max(0, Math.min(100, Math.round(total)));
  return { score, total, chars: Number(stats.chars) || value.length, sentences, parts };
}

/**
 * AI 味分 0..100（0=最像人，100=最像 AI）。
 * 可传 { stats: analyze(text) } 复用已算好的文本特征，避免重复统计。
 * 阈值建议：<25 像人；25–45 可接受；>45 需调。
 */
export function aiFlavorScore(text, { stats = null } = {}) {
  return compute(text, stats).score;
}

// 成分明细（供面板展示）：各轴命中数、得分与总分
export function aiFlavorBreakdown(text) {
  const { score, total, chars, sentences, parts } = compute(text, null);
  return { score, total, chars, sentences, parts };
}

// 阈值标签：<25 像人；25–45 可接受；>45 需调（越界输入安全钳制到 0..100）
export function aiFlavorVerdict(score) {
  const s = Math.max(0, Math.min(100, Number(score) || 0));
  if (s < 25) return '像人';
  if (s <= 45) return '可接受';
  return '需调';
}
