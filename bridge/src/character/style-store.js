import fs from 'node:fs';
import path from 'node:path';
import { analyze } from '../core/text-stats.js';

/**
 * Lightweight, local style learner.
 * It only learns how the other person writes (length, punctuation, rhythm),
 * never copies their identity or facts.
 */

// P1-1：语气词表（多字词在前）。计数时按表序先长后短并移除已命中段，
// 避免“哈哈哈”被拆成 3 个“哈”重复计数。工程近似清单，仅用于高频语气词 top5 统计。
const TONE_WORDS = [
  '真的假的', '哈哈哈', '绷不住', '好家伙',
  '笑死', '卧槽', '离谱', '难绷', '麻了', '绝了',
  '嘿嘿', '呵呵', '嘻嘻', '呜呜', '啊啊', '嗯嗯', '哦哦', '哎哎',
  '哈', '嗯', '啊', '呀', '哦', '喔', '哎', '唉', '啧', '诶', '哼', '切', '哇', '靠', '淦',
  '呢', '嘛', '吧', '啦', '咯', '嘞'
];

// 最近邻秩百分位（n 较小时与中位数口径一致）
function percentile(list, p) {
  if (!list.length) return 0;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.round((sorted.length - 1) * p)];
}

function countToneWords(text) {
  const counts = new Map();
  let rest = text;
  for (const word of TONE_WORDS) {
    const n = rest.split(word).length - 1;
    if (n <= 0) continue;
    counts.set(word, n);
    rest = rest.split(word).join('');
  }
  return counts;
}

export function createStyleStore({ file = '', logger = null } = {}) {
  let data = {};
  try {
    if (file && fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
  } catch {
    data = {};
  }
  if (!data || typeof data !== 'object') data = {};

  function persist() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
    } catch (error) {
      logger?.warn('style.write_failed', { error: String(error?.message ?? error) });
    }
  }

  function clean(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
  }

  function observe({ key = '', text = '' } = {}) {
    const value = clean(text);
    if (!key || !value || value.length > 120) return;
    if (/^(https?:\/\/|\[图片|\[表情|\[语音)/.test(value)) return;
    const profile = data[key] || { samples: [] };
    profile.samples = Array.isArray(profile.samples) ? profile.samples : [];
    profile.samples.push(value);
    profile.samples = profile.samples.slice(-40);
    profile.at = Date.now();
    data[key] = profile;
    persist();
  }

  // P1-1：describe 升级为统计画像（句长分布/标点偏好/分条数/语气词频率），
  // 输出 ≤300 字结构化文案，不再贴对方原话（隐私更好）。
  // 签名与旧版一致；存储结构不变（samples 原样保留），旧数据无需迁移。
  function describe(key = '') {
    const profile = data[key];
    const samples = (profile?.samples || []).filter((s) => typeof s === 'string' && s.trim()).slice(-20);
    if (samples.length < 3) return '';
    const lengths = [];
    let totalChars = 0;
    let bubbles = 0;
    let periodSum = 0;
    let ellipsis = 0;
    let exclaim = 0;
    const toneCounts = new Map();
    for (const sample of samples) {
      const stats = analyze(sample);
      lengths.push(...stats.sentenceLengths);
      totalChars += stats.chars;
      bubbles += Math.max(1, stats.sentences); // 分条按句切分估计，无标点整句也按 1 条
      periodSum += stats.periodEndingRatio;
      ellipsis += stats.punct.ellipsis;
      exclaim += stats.punct.exclaim;
      for (const [word, n] of countToneWords(sample)) toneCounts.set(word, (toneCounts.get(word) || 0) + n);
    }
    const sorted = [...lengths].sort((a, b) => a - b);
    const round = (n, digits = 0) => Math.round(n * 10 ** digits) / 10 ** digits;
    const per100 = (count) => round((count / Math.max(1, totalChars)) * 100, 1);
    const fields = [
      `句长中位 ${percentile(sorted, 0.5)} 字`,
      `P25/P75 ${percentile(sorted, 0.25)}/${percentile(sorted, 0.75)}`,
      `最长 ${sorted.length ? sorted[sorted.length - 1] : 0}`,
      `句号收尾率 ${Math.round((periodSum / samples.length) * 100)}%`,
      `常分 ${round(bubbles / samples.length, 1)} 条`,
      `省略号 ${per100(ellipsis)} 次/百字`,
      `感叹号 ${per100(exclaim)} 次/百字`
    ];
    const top5 = [...toneCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([word, n]) => (n > 1 ? `${word}×${n}` : word));
    const toneText = top5.length ? `、常用语气词 ${top5.join('、')}` : '';
    return `对方节奏：${fields.join('、')}${toneText}`.slice(0, 300);
  }

  return { observe, describe };
}
