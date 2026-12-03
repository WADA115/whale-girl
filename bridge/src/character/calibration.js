import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from '../runtime/atomic.js';

// 元认知校准账本（consciousness P1-3，HOT-2 + Fleming 校准，§5.3 第 3 点）：
// 记录她下过的判断（确定措辞，lead 从她的回复按正则抽取后调 record），
// 以及 72h 内的纠正事件（recordCorrection，corrections 已有口径）。
// 被纠正的样本判 wrong；stats 产出 confidence-accuracy 校准曲线（Fleming 式），
// downgradeHints 把被纠正文本交给 lead，降对应 memory/belief 置信度（HOT-3「信念随监测更新」）。
// 约定：零外部依赖；任何读写失败都降级内存态，所有方法不抛异常。
// 文件默认 state/metacognition/calibration.json（相对进程 cwd，运行时通常为项目根）。

const MAX_RECORDS = 500;                    // 账本滚动上限
const MATCH_WINDOW_MS = 72 * 60 * 60 * 1000; // 纠正匹配窗口（§5.3：72h 内是否被纠正）

function blank() {
  return { records: [], corrections: [], updatedAt: 0 };
}

function clean(text, limit = 400) {
  return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

// 关键词/2-gram 抽取：拉丁词整体算一个 token，中文按 2-gram 切（与 self-model 同口径）。
function tokens(text) {
  const value = String(text ?? '').toLowerCase();
  const out = new Set();
  for (const word of value.match(/[a-z0-9_.:/-]{2,}/g) || []) out.add(word);
  for (const run of value.match(/[\u3400-\u9fff]+/g) || []) {
    if (run.length === 2) out.add(run);
    else for (let i = 0; i < run.length - 1; i += 1) out.add(run.slice(i, i + 2));
  }
  return out;
}

// 文本匹配（§5.3 口径）：任一方向包含对方原文，或存在公共关键词/2-gram。
function textMatches(a, b) {
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const left = tokens(a);
  const right = tokens(b);
  if (!left.size || !right.size) return false;
  for (const token of left) if (right.has(token)) return true;
  return false;
}

function clampConfidence(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0.6;
  return Math.min(1, Math.max(0, n));
}

function normalizeKind(kind) {
  return kind === 'memory' ? 'memory' : 'belief';
}

export function createCalibration({ file = 'state/metacognition/calibration.json', logger = null } = {}) {
  let state = blank();
  try {
    if (file && fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) state = { ...blank(), ...parsed };
    }
  } catch (error) {
    logger?.warn?.('calibration.load_failed', { error: String(error?.message ?? error) });
  }
  if (!Array.isArray(state.records)) state.records = [];
  if (!Array.isArray(state.corrections)) state.corrections = [];

  function save() {
    if (!file) return false;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      state.updatedAt = Date.now();
      atomicWriteJson(file, state);
      return true;
    } catch (error) {
      // 持久化失败 → 保持内存态继续工作，不抛异常（降级内存态）。
      logger?.warn?.('calibration.save_failed', { error: String(error?.message ?? error) });
      return false;
    }
  }

  // 记录一条判断：text 是她确定措辞的内容，confidence/kind 供校准曲线分档。
  // 超上限滚动丢弃最旧；清洗后 <2 字的非法文本不入账（返回 null）。
  function record({ text, confidence = 0.6, kind = 'belief', at = Date.now() } = {}) {
    try {
      const value = clean(text);
      if (value.length < 2) return null;
      const item = {
        text: value,
        confidence: clampConfidence(confidence),
        kind: normalizeKind(kind),
        at: Number(at) || Date.now(),
        verdict: null // null=未裁决；'wrong'=72h 内被纠正
      };
      state.records = [...state.records, item].slice(-MAX_RECORDS);
      save();
      return item;
    } catch (error) {
      logger?.warn?.('calibration.record_failed', { error: String(error?.message ?? error) });
      return null;
    }
  }

  // 记录一次纠正：匹配 72h 内未裁决、且文本相关（包含关系或公共 2-gram）的记录，
  // 全部判 wrong；匹配不上的忽略。返回匹配条数。
  function recordCorrection({ text, at = Date.now() } = {}) {
    try {
      const value = clean(text);
      const now = Number(at) || Date.now();
      if (value.length < 2) return 0;
      state.corrections = [...state.corrections, { text: value, at: now }].slice(-100);
      let matched = 0;
      for (const item of state.records) {
        if (item.verdict !== null) continue;
        const age = now - Number(item.at);
        if (age < 0 || age > MATCH_WINDOW_MS) continue; // 只看纠正前 72h 内、已裁决的跳过
        if (!textMatches(value, item.text)) continue;
        item.verdict = 'wrong';
        item.correctedAt = now;
        item.correctedBy = value;
        matched += 1;
      }
      save();
      logger?.info?.('calibration.corrected', { matched, chars: value.length });
      return matched;
    } catch (error) {
      logger?.warn?.('calibration.correction_failed', { error: String(error?.message ?? error) });
      return 0;
    }
  }

  // 样本裁决：'wrong'=被纠正；'right'=过了 72h 纠正窗口未被纠正（存活，按对计）；
  // 'pending'=窗口内未裁决。
  function verdictOf(item, now) {
    if (item.verdict === 'wrong') return 'wrong';
    if (now - Number(item.at) > MATCH_WINDOW_MS) return 'right';
    return 'pending';
  }

  function groupStats(list, now) {
    const resolved = list.filter((item) => verdictOf(item, now) !== 'pending');
    const wrong = resolved.filter((item) => verdictOf(item, now) === 'wrong').length;
    // accuracy 只按已裁决样本算（Fleming 式，pending 不虚增正确率）；
    // n 为组内样本总数（含未裁决），wrong 为被判错数。
    const accuracy = resolved.length
      ? Math.round(((resolved.length - wrong) / resolved.length) * 1000) / 1000
      : 0;
    return { n: list.length, wrong, accuracy };
  }

  function tierOf(confidence) {
    if (confidence >= 0.7) return 'high';
    if (confidence >= 0.5) return 'mid';
    return 'low';
  }

  // 校准曲线数据：总体 + 按置信档（≥0.7 high / 0.5–0.7 mid / <0.5 low）+ 按 kind（belief/memory）。
  function stats(now = Date.now()) {
    try {
      const time = Number(now) || Date.now();
      const tiers = { high: [], mid: [], low: [] };
      const kinds = { belief: [], memory: [] };
      for (const item of state.records) {
        tiers[tierOf(Number(item.confidence))].push(item);
        kinds[normalizeKind(item.kind)].push(item);
      }
      const total = groupStats(state.records, time);
      return {
        n: total.n,
        wrong: total.wrong,
        accuracy: total.accuracy,
        byConfidence: ['high', 'mid', 'low'].map((tier) => ({ tier, ...groupStats(tiers[tier], time) })),
        byKind: ['belief', 'memory'].map((kind) => ({ kind, ...groupStats(kinds[kind], time) }))
      };
    } catch (error) {
      logger?.warn?.('calibration.stats_failed', { error: String(error?.message ?? error) });
      return {
        n: 0,
        wrong: 0,
        accuracy: 0,
        byConfidence: ['high', 'mid', 'low'].map((tier) => ({ tier, n: 0, wrong: 0, accuracy: 0 })),
        byKind: ['belief', 'memory'].map((kind) => ({ kind, n: 0, wrong: 0, accuracy: 0 }))
      };
    }
  }

  // 窗口内仍可能被纠正的未裁决样本数。
  function pendingCount(now = Date.now()) {
    try {
      const time = Number(now) || Date.now();
      return state.records.filter((item) => verdictOf(item, time) === 'pending').length;
    } catch {
      return 0;
    }
  }

  // 被纠正样本的文本列表（去重、新的在前），lead 用它降对应记忆/自我模型置信度。
  function downgradeHints() {
    try {
      const seen = new Set();
      const out = [];
      for (const item of [...state.records].reverse()) {
        if (item.verdict !== 'wrong' || seen.has(item.text)) continue;
        seen.add(item.text);
        out.push(item.text);
      }
      return out;
    } catch {
      return [];
    }
  }

  function snapshot() {
    return JSON.parse(JSON.stringify(state));
  }

  return { record, recordCorrection, stats, pendingCount, downgradeHints, snapshot };
}
