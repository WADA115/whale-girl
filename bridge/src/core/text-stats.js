// 文本统计器（P0-1）：analyze 纯函数 + createTextMetrics 滚动聚合存储（仿 style-store.js，零运行时依赖）。
// 统计失败一律静默降级内存态，绝不影响发送链路（与 self-review 的失败处理同风格）。
import fs from 'node:fs';
import path from 'node:path';
import { AI_LEAD, AI_META, WRITTEN_WORDS } from './reply.js';

// 停用词：repeatWords 只保留“内容词”，代词/连词/语气词不进列表
const STOP_WORDS = new Set([
  '这个', '那个', '什么', '怎么', '为什么', '因为', '所以', '但是', '可是', '就是',
  '还是', '可以', '没有', '不是', '已经', '现在', '真的', '觉得', '知道', '然后',
  '这样', '那样', '自己', '一起', '时候', '东西', '有点', '一点', '一下', '应该',
  '可能', '如果', '虽然', '不过', '大家', '今天', '明天', '昨天', '你们', '我们',
  '他们', '她们', '它们', '哈哈', '嘿嘿', '呵呵', '嗯嗯', '啊啊', '是的', '好的',
  '没事', '随便', '我觉得'
]);

// 中文连续段（无分词器的近似“词”，repeatWords 用）
const CJK_RUN = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]{2,}/g;

// P1-词汇顺应：对方语气词/高频口语短词候选表（约 20+ 个）。
// collectToneWords 按 key 累积计数存内存 Map（不落盘，重启清零可接受）；
// 统计失败一律静默降级，绝不影响发送链路（与 analyze 的容错风格一致）。
const TONE_WORD_LIST = [
  '真的假的', '不是吧', '不会吧', '好家伙', '卧槽', '笑死', '服了', '离谱',
  '确实', '绝了', '麻了', '还行', '哈哈', 'hhh', '……', '对吧', '是吧',
  '诶', '嗯', '嘛', '呗', '啦', '哈', '得', '行', '？'
];
const ESCAPE_REGEX = /[.*+?^${}()|[\]\\]/g;
// 多字词在前，避免"哈"先吞掉"哈哈"的前半
const TONE_WORD_PATTERN = new RegExp(
  [...TONE_WORD_LIST]
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(ESCAPE_REGEX, '\\$&'))
    .join('|'),
  'gi'
);

// key → Map(词 → 累计次数)
const toneWordCounts = new Map();

/**
 * 从 text 提取语气词/口语短词（候选表 TONE_WORD_LIST），按 key 累积计数（内存态）。
 * 返回本轮命中的词数组（按出现顺序，含重复命中）；空文本返回 []。
 * @returns {string[]}
 */
export function collectToneWords(key, text) {
  const value = String(text ?? '');
  if (!value) return [];
  const hits = [];
  for (const match of value.matchAll(TONE_WORD_PATTERN)) hits.push(match[0]);
  if (!hits.length) return hits;
  const k = String(key ?? '');
  if (!toneWordCounts.has(k)) toneWordCounts.set(k, new Map());
  const counts = toneWordCounts.get(k);
  for (const word of hits) counts.set(word, (counts.get(word) || 0) + 1);
  return hits;
}

/**
 * 返回该 key 当前 top-N 词（按计数降序；计数相同时保持先收集的顺序）。
 * key 无记录或空 Map 时返回 []。
 * @returns {string[]}
 */
export function toneWordsOf(key, limit = 4) {
  const counts = toneWordCounts.get(String(key ?? ''));
  if (!counts || !counts.size) return [];
  const n = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 4;
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([word]) => word);
}

function median(list) {
  if (!list.length) return 0;
  const sorted = [...list].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function isDeepNight(hour) {
  return Number.isFinite(hour) && (hour >= 23 || hour <= 6);
}

/**
 * 文本特征分析（纯函数，不抛异常）。
 * @returns {{
 *   chars: number,            // 字符数（trim 后）
 *   sentences: number,        // 句数（按 。！？!?… 切分）
 *   sentenceLengths: number[],// 每句长度
 *   maxSentence: number,      // 最长句
 *   punct: object,            // 标点计数 { period, question, exclaim, ellipsis, comma }
 *   periodEndingRatio: number,// 句号收尾句数 / 句数
 *   repeatWords: string[],    // 同一回复内重复 ≥2 次、长度 ≥2 的内容词（去停用词）
 *   aiLeadHits: number,       // AI_LEAD/AI_META 命中次数（与 reply.js 共用正则）
 *   writtenWordHits: number   // WRITTEN_WORDS 键命中次数（与 reply.js 共用词表）
 * }}
 */
export function analyze(text) {
  const value = String(text ?? '').trim();
  const chars = value.length;
  // 连续省略号先归一成单个，避免“………”被切成多个空句
  const normalized = value.replace(/…{2,}/g, '…');
  const parts = normalized
    .split(/(?<=[。！？!?…])/)
    .map((s) => s.trim())
    .filter((s) => s && /[^\s。！？!?…]/.test(s));
  const sentenceLengths = parts.map((s) => s.length);
  const sentences = parts.length;
  const maxSentence = sentenceLengths.length ? Math.max(...sentenceLengths) : 0;
  const periodEnding = parts.filter((s) => /。$/.test(s)).length;
  const periodEndingRatio = sentences ? periodEnding / sentences : 0;
  const punct = {
    period: (value.match(/。/g) || []).length,
    question: (value.match(/[？?]/g) || []).length,
    exclaim: (value.match(/[！!]/g) || []).length,
    ellipsis: (value.match(/…/g) || []).length,
    comma: (value.match(/[，,]/g) || []).length
  };
  // repeatWords：中文连续段近似分词，出现 ≥2 次且非停用词
  const counts = new Map();
  for (const word of value.match(CJK_RUN) || []) {
    if (STOP_WORDS.has(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  const repeatWords = [...counts.entries()].filter(([, n]) => n >= 2).map(([w]) => w);
  // aiLeadHits：逐句测 AI_LEAD / AI_META（句首已 trim）
  let aiLeadHits = 0;
  for (const part of parts) {
    if (AI_LEAD.test(part)) aiLeadHits += 1;
    if (AI_META.test(part)) aiLeadHits += 1;
  }
  // writtenWordHits：与 P0-3 替换共用同一份 WRITTEN_WORDS 词表
  let writtenWordHits = 0;
  for (const key of Object.keys(WRITTEN_WORDS)) writtenWordHits += value.split(key).length - 1;
  return { chars, sentences, sentenceLengths, maxSentence, punct, periodEndingRatio, repeatWords, aiLeadHits, writtenWordHits };
}

const EMPTY_BUCKET = () => ({
  count: 0,
  sentenceLengths: [],
  sentenceMedian: 0,
  bubbleTotal: 0,
  bubbleN: 0,
  bubbleAvg: 0,
  periodTotal: 0,
  periodN: 0,
  periodRatio: 0,
  aiLeadHits: 0,
  aiLeadNotes: 0,
  aiLeadRate: 0,
  writtenHits: 0,
  writtenNotes: 0,
  writtenRate: 0,
  deepLong: 0
});

/**
 * 文本指标滚动聚合（仿 style-store.js 的存储结构）。
 * note() 记录最近 1000 条、按 kind（group/private）分桶聚合；
 * 落盘失败静默降级内存态，describe() 输出可读报告，snapshot() 供面板/测试。
 */
export function createTextMetrics({ file = 'state/text-metrics.json', logger = null } = {}) {
  let data = { rolls: [], buckets: { group: EMPTY_BUCKET(), private: EMPTY_BUCKET() } };
  try {
    if (file && fs.existsSync(file)) {
      const loaded = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (loaded && Array.isArray(loaded.rolls)) data = { rolls: loaded.rolls, buckets: loaded.buckets || {} };
    }
  } catch {
    data = { rolls: [], buckets: { group: EMPTY_BUCKET(), private: EMPTY_BUCKET() } };
  }

  function log(event, detail) {
    try { logger?.warn(event, detail); } catch { /* logger 自身异常也吞掉 */ }
  }

  function persist() {
    if (!file) return;
    const tmp = `${file}.tmp`;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
      fs.renameSync(tmp, file); // 原子替换，避免写一半损坏
    } catch (error) {
      log('text_metrics.write_failed', { error: String(error?.message ?? error) });
    }
  }

  function recompute() {
    const buckets = { group: EMPTY_BUCKET(), private: EMPTY_BUCKET() };
    for (const record of data.rolls) {
      const bucket = buckets[record.kind] || buckets.group;
      const stats = record.stats && typeof record.stats === 'object' ? record.stats : {};
      bucket.count += 1;
      if (Array.isArray(stats.sentenceLengths)) bucket.sentenceLengths.push(...stats.sentenceLengths);
      if (typeof stats.bubbles === 'number' && stats.bubbles > 0) {
        bucket.bubbleTotal += stats.bubbles;
        bucket.bubbleN += 1;
      }
      if (typeof stats.periodEndingRatio === 'number') {
        bucket.periodTotal += stats.periodEndingRatio;
        bucket.periodN += 1;
      }
      const lead = Number(stats.aiLeadHits) || 0;
      const written = Number(stats.writtenWordHits) || 0;
      bucket.aiLeadHits += lead;
      bucket.writtenHits += written;
      if (lead > 0) bucket.aiLeadNotes += 1;
      if (written > 0) bucket.writtenNotes += 1;
      if (isDeepNight(record.hour) && (Number(stats.chars) || 0) > 40) bucket.deepLong += 1;
    }
    for (const bucket of Object.values(buckets)) {
      bucket.sentenceMedian = median(bucket.sentenceLengths);
      bucket.bubbleAvg = bucket.bubbleN ? Math.round((bucket.bubbleTotal / bucket.bubbleN) * 100) / 100 : 0;
      bucket.periodRatio = bucket.periodN ? bucket.periodTotal / bucket.periodN : 0;
      bucket.aiLeadRate = bucket.count ? bucket.aiLeadNotes / bucket.count : 0;
      bucket.writtenRate = bucket.count ? bucket.writtenNotes / bucket.count : 0;
    }
    data.buckets = buckets;
  }

  function note({ key = '', kind = 'group', hour = null, mood = null, stats = null } = {}) {
    const record = {
      key: String(key ?? '').slice(0, 64),
      kind: kind === 'private' ? 'private' : 'group',
      hour: Number.isFinite(hour) ? hour : new Date().getHours(),
      mood: mood ? String(mood).slice(0, 32) : null,
      stats: stats && typeof stats === 'object' ? stats : {},
      at: Date.now()
    };
    data.rolls.push(record);
    data.rolls = data.rolls.slice(-1000); // 滚动聚合：只留最近 1000 条
    recompute();
    persist();
  }

  function snapshot() {
    return JSON.parse(JSON.stringify(data));
  }

  function describe() {
    const labels = { group: '群聊', private: '私聊' };
    const percent = (ratio) => `${Math.round(ratio * 100)}%`;
    const lines = ['文本指标（最近 1000 条滚动聚合）'];
    for (const kind of ['group', 'private']) {
      const bucket = data.buckets?.[kind];
      if (!bucket || !bucket.count) {
        lines.push(`${labels[kind]}：暂无数据`);
        continue;
      }
      lines.push(
        `${labels[kind]}：${bucket.count} 条｜句长中位数 ${bucket.sentenceMedian} 字｜平均气泡 ${bucket.bubbleAvg}｜` +
        `句号收尾率 ${percent(bucket.periodRatio)}｜AI 味词命中率 ${percent(bucket.writtenRate)}（${bucket.writtenHits} 次）｜` +
        `AI 开头命中率 ${percent(bucket.aiLeadRate)}（${bucket.aiLeadHits} 次）｜深夜长文 ${bucket.deepLong} 次`
      );
    }
    return lines.join('\n');
  }

  recompute();
  return { note, describe, snapshot };
}
