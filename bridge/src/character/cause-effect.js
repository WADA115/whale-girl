import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from '../runtime/atomic.js';

// P1-4（AE-2）：输出-输入因果模型 —— 她发起→对方反应→她情绪变化 的三元组统计。
// 纯本地统计、零运行时依赖：record 记三元组（滚动上限 500），stats 按 kind 分组
// 给出各 reaction 占比与情绪变化均值，advice 给出“说什么样的话更可能有什么反应”
// 的发起句式提示（供 daydream / 主动决策参考）。任何失败都降级内存态，不抛异常。

// kind：initiated=她主动发起，reply=她回应之后；reaction 由 lead 从对方下一条消息判定。
const KINDS = new Set(['initiated', 'reply']);
const REACTIONS = new Set(['positive', 'negative', 'neutral', 'ignored']);
// mood.label → 序数（按情绪从负到正排列），用于 moodAfter−moodBefore 的 label 序数差。
const MOOD_ORDER = { angry: 0, sad: 1, anxious: 2, calm: 3, affection: 4 };
const MAX_ENTRIES = 500;
const TEXT_LIMIT = 240;
// advice 的最小样本量：同一句式至少出现 2 次才进入建议，避免单次偶然当规律。
const ADVICE_MIN_SAMPLES = 2;

function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, TEXT_LIMIT);
}

function cleanLabel(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function round(value, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function signed(value) {
  return value > 0 ? `+${value}` : String(value);
}

function blank() {
  return { entries: [], updatedAt: 0 };
}

export function createCauseEffect({ file = 'state/metacognition/cause-effect.json', logger = null } = {}) {
  let data = blank();
  try {
    if (file && fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = { ...blank(), ...parsed };
    }
  } catch (error) {
    logger?.warn('cause_effect.load_failed', { error: String(error?.message ?? error) });
  }
  // 载入容错：只保留对象形态的三元组，超限按滚动上限裁到最新 500 条。
  data.entries = Array.isArray(data.entries)
    ? data.entries.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).slice(-MAX_ENTRIES)
    : [];

  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      data.updatedAt = Date.now();
      atomicWriteJson(file, data);
    } catch (error) {
      // 持久化失败降级：继续用内存态，下次 record 再重试写盘。
      logger?.warn('cause_effect.save_failed', { error: String(error?.message ?? error) });
    }
  }

  function moodDeltaOf(item) {
    const before = MOOD_ORDER[item?.moodBefore];
    const after = MOOD_ORDER[item?.moodAfter];
    if (before === undefined || after === undefined) return null;
    return after - before;
  }

  // 记录一条三元组 { initiatedText, kind, reaction, moodBefore, moodAfter, at }。
  // 非法输入（缺文本/kind 或 reaction 不在枚举内）整条丢弃并返回 null，不抛异常。
  function record(entry = {}) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const text = cleanText(entry.initiatedText);
    const kind = String(entry.kind ?? '');
    const reaction = String(entry.reaction ?? '');
    if (!text || !KINDS.has(kind) || !REACTIONS.has(reaction)) return null;
    const item = {
      initiatedText: text,
      kind,
      reaction,
      moodBefore: cleanLabel(entry.moodBefore),
      moodAfter: cleanLabel(entry.moodAfter),
      at: Number.isFinite(Number(entry.at)) && Number(entry.at) > 0 ? Number(entry.at) : Date.now()
    };
    data.entries = [...data.entries, item].slice(-MAX_ENTRIES);
    save();
    logger?.info('cause_effect.recorded', { kind, reaction, chars: text.length });
    return item;
  }

  // 按 kind 分组：各 reaction 占比（0–1，3 位小数）+ 情绪变化均值。
  // moodDelta 只统计 moodBefore/moodAfter 都是已知 label 的三元组，其余不污染均值；
  // 一个可用的都没有时为 null。
  function stats() {
    const group = (kind) => {
      const rows = data.entries.filter((x) => x && x.kind === kind);
      const counts = { positive: 0, negative: 0, neutral: 0, ignored: 0 };
      const deltas = [];
      for (const item of rows) {
        if (REACTIONS.has(item.reaction)) counts[item.reaction] += 1;
        const delta = moodDeltaOf(item);
        if (delta !== null) deltas.push(delta);
      }
      const total = rows.length;
      const reactions = {};
      for (const reaction of REACTIONS) reactions[reaction] = total ? round(counts[reaction] / total) : 0;
      const moodDelta = deltas.length ? round(deltas.reduce((sum, x) => sum + x, 0) / deltas.length, 2) : null;
      return { total, reactions, moodDelta };
    };
    return { initiated: group('initiated'), reply: group('reply'), total: data.entries.length };
  }

  // 最高胜率的发起句式提示：同句式（kind+文本）聚合，positive 占比即胜率。
  // 排序：胜率降序 → 样本量降序 → 负面占比升序 → 文本升序，结果稳定可测；
  // 样本不足（<2 条）的句式不进建议。返回 { text, kind, total, positiveRate,
  // negativeRate, reactions, moodDelta, hint }，hint 是可直接给提示词的中文一句。
  function advice(limit = 3) {
    const n = Number(limit);
    if (!Number.isFinite(n)) return [];
    const cap = Math.max(0, Math.floor(n));
    if (!cap) return [];
    const groups = new Map();
    for (const item of data.entries) {
      if (!item || !KINDS.has(item.kind) || !REACTIONS.has(item.reaction)) continue;
      const key = `${item.kind}\u0000${item.initiatedText}`;
      if (!groups.has(key)) {
        groups.set(key, { kind: item.kind, text: item.initiatedText, positive: 0, negative: 0, neutral: 0, ignored: 0, deltas: [] });
      }
      const group = groups.get(key);
      group[item.reaction] += 1;
      const delta = moodDeltaOf(item);
      if (delta !== null) group.deltas.push(delta);
    }
    return [...groups.values()]
      .map((group) => {
        const total = group.positive + group.negative + group.neutral + group.ignored;
        const reactions = {};
        for (const reaction of REACTIONS) reactions[reaction] = total ? round(group[reaction] / total) : 0;
        const moodDelta = group.deltas.length ? round(group.deltas.reduce((sum, x) => sum + x, 0) / group.deltas.length, 2) : null;
        const percent = total ? Math.round((group.positive / total) * 100) : 0;
        const moodText = moodDelta === null ? '无数据' : signed(moodDelta);
        return {
          text: group.text,
          kind: group.kind,
          total,
          positiveRate: reactions.positive,
          negativeRate: reactions.negative,
          reactions,
          moodDelta,
          hint: `「${group.text}」→ 对方正面反应 ${group.positive}/${total}（${percent}%），情绪变化 ${moodText}`
        };
      })
      .filter((group) => group.total >= ADVICE_MIN_SAMPLES)
      .sort((a, b) => (b.positiveRate - a.positiveRate) || (b.total - a.total) || (a.negativeRate - b.negativeRate) || a.text.localeCompare(b.text))
      .slice(0, cap);
  }

  return { record, stats, advice };
}
