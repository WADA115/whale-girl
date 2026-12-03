import fs from 'node:fs';
import { atomicWriteJson } from '../runtime/atomic.js';

// 性格层：六维特质引擎（天级速度）。
// 事件用 push 推动 current 短暂偏离 baseline（clamp 0..1），tick 按半衰期
// 指数衰减回 baseline；月度演化用 applyEvolution 只改 baseline（clamp 0.1..0.9、
// 单次漂移截断 ±MAX_DRIFT=0.04、同维度近 365 天历史累计封顶 YEAR_CAP=0.15、
// 傲娇/依恋跌破 ANCHORS 锚点回弹），current 不随 baseline 跳变，靠后续 tick 自然靠拢。
// 状态文件 state/persona/traits.json，原子写；所有失败只 warn 不抛。

export const TRAIT_DIMS = ['傲娇', '耐心', '温柔', '活泼', '戒备', '依恋'];

export const DEFAULT_BASELINES = {
  '傲娇': 0.75,
  '耐心': 0.45,
  '温柔': 0.5,
  '活泼': 0.6,
  '戒备': 0.55,
  '依恋': 0.65
};

// buildTraitText 的文案表：每个维度正/负两个方向各一条。
const TRAIT_TEXT = {
  '傲娇': { up: '比平时更嘴硬，更想被哄', down: '今天没那么端着了，软一点' },
  '耐心': { up: '今天脾气不错，能多听两句', down: '今天没什么耐心，容易烦' },
  '温柔': { up: '今天比平时温柔，话会软一点', down: '今天没那么温柔，说话会冲一点' },
  '活泼': { up: '今天话多，想闹', down: '今天话少，懒懒的不想动' },
  '戒备': { up: '今天对别人有点冷，别来套近乎', down: '今天放下点戒心，没那么防着' },
  '依恋': { up: '今天有点黏人，想被叫一声', down: '今天有点想自己待着' }
};

// 月度漂移上限（applyEvolution 单次截断到 ±0.04；P0-4：成年期人格以年为单位变化，
// 一个月只该有微小变化）。
export const MAX_DRIFT = 0.04;

// 年度封顶：同维度近 365 天 history 漂移绝对值累计不得超过 0.15（Roberts D1/D4）。
export const YEAR_CAP = 0.15;

// 数值锚：傲娇/依恋的 baseline 跌破锚点即回弹（core「嘴硬是底子/怕被丢下」）。
export const ANCHORS = { '傲娇': 0.55, '依恋': 0.45 };

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const clampBase = (value) => Math.min(0.9, Math.max(0.1, value));
const round3 = (value) => Math.round(value * 1000) / 1000;
const round2 = (value) => Math.round(value * 100) / 100;

// 纯函数：某维度近 365 天 history 漂移绝对值累计（年度封顶的已用额度）。
// history 条目形如 { at, version, traits: {维度: delta}, ... }；更早/残缺条目不计入。
export function yearDriftUsed(history, name, now = Date.now()) {
  const t = Number(now);
  const cutoff = (Number.isFinite(t) && t > 0 ? t : Date.now()) - 365 * 86400e3;
  let sum = 0;
  for (const item of Array.isArray(history) ? history : []) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const at = Number(item.at) || 0;
    if (at < cutoff) continue;
    const traits = item.traits && typeof item.traits === 'object' && !Array.isArray(item.traits)
      ? item.traits
      : {};
    const n = Number(traits[String(name)]);
    if (Number.isFinite(n)) sum += Math.abs(n);
  }
  return round3(sum);
}

// evidence 归一：{维度: [字符串]}，只留非空字符串（applyEvolution 透传记录用）。
export function normalizeEvidenceList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item) => typeof item === 'string').map((item) => item.trim()).filter(Boolean);
}

function defaultState() {
  const dims = {};
  for (const name of TRAIT_DIMS) {
    const base = DEFAULT_BASELINES[name];
    dims[name] = { baseline: base, current: base, updatedAt: 0 };
  }
  return { version: 1, dims, selfImageNote: '', voiceNotes: [], history: [] };
}

// 旧文件/残缺字段惰性补齐：只认六维合法维度，数值 clamp 到 0..1。
function normalizeState(parsed) {
  const state = defaultState();
  const src = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  const version = Number(src.version);
  state.version = Number.isInteger(version) && version >= 1 ? version : 1;
  const dims = src.dims && typeof src.dims === 'object' && !Array.isArray(src.dims) ? src.dims : {};
  for (const name of TRAIT_DIMS) {
    const raw = dims[name] && typeof dims[name] === 'object' ? dims[name] : {};
    const baseline = Number.isFinite(Number(raw.baseline))
      ? clamp01(Number(raw.baseline))
      : DEFAULT_BASELINES[name];
    const current = Number.isFinite(Number(raw.current)) ? clamp01(Number(raw.current)) : baseline;
    const updatedAt = Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0
      ? Number(raw.updatedAt)
      : 0;
    const dim = { baseline: round3(baseline), current: round3(current), updatedAt };
    if (raw.lastEvent && typeof raw.lastEvent === 'object') {
      dim.lastEvent = {
        at: Number(raw.lastEvent.at) || 0,
        delta: round3(Number(raw.lastEvent.delta) || 0),
        reason: String(raw.lastEvent.reason ?? '')
      };
    }
    state.dims[name] = dim;
  }
  state.selfImageNote = typeof src.selfImageNote === 'string' ? src.selfImageNote : '';
  state.voiceNotes = Array.isArray(src.voiceNotes)
    ? src.voiceNotes.map((item) => String(item ?? '').trim()).filter(Boolean)
    : [];
  state.history = Array.isArray(src.history) ? src.history : [];
  return state;
}

export function createTraitEngine({
  file = 'state/persona/traits.json',
  logger = null,
  halfLifeMs = 72 * 3600e3
} = {}) {
  const halfLife = Math.max(1, Number(halfLifeMs) || 72 * 3600e3);

  let state = defaultState();
  try {
    if (file && fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        state = normalizeState(parsed);
      }
    }
  } catch (error) {
    try {
      logger?.warn?.('traits.load_failed', { error: String(error?.message ?? error) });
    } catch { }
  }

  function warn(event, fields) {
    try {
      logger?.warn?.(`traits.${event}`, fields);
    } catch { }
  }

  // 原子写 state/persona/traits.json；失败只 warn，绝不把主链路带崩。
  function save() {
    try {
      atomicWriteJson(file, state);
    } catch (error) {
      warn('save_failed', { error: String(error?.message ?? error) });
    }
  }

  function dimOf(name) {
    const key = String(name);
    return Object.prototype.hasOwnProperty.call(state.dims, key) ? state.dims[key] : null;
  }

  function get() {
    return structuredClone(state);
  }

  // 事件推动：current += delta（clamp 0..1），记录最近一次 lastEvent。
  // 未知维度忽略并 warn。
  function push(name, delta, reason) {
    const dim = dimOf(name);
    if (!dim) {
      warn('push_unknown_dim', { name: String(name) });
      return this;
    }
    const n = Number(delta);
    if (!Number.isFinite(n)) return this;
    const now = Date.now();
    dim.current = round3(clamp01(dim.current + n));
    dim.updatedAt = now;
    dim.lastEvent = { at: now, delta: round3(n), reason: String(reason ?? '') };
    save();
    return this;
  }

  // current 向 baseline 指数衰减（真半衰期：dt == halfLifeMs 时偏离量减半），
  // |current−baseline|<0.02 时直接拉回 baseline。幂等：按 updatedAt 计算。
  function tick(now = Date.now()) {
    const t = Number(now);
    if (!Number.isFinite(t) || t <= 0) return this;
    for (const dim of Object.values(state.dims)) {
      if (!dim.updatedAt) {
        dim.updatedAt = t;
        continue;
      }
      const dt = t - dim.updatedAt;
      if (dt <= 0) continue;
      const factor = Math.pow(0.5, dt / halfLife);
      let next = dim.baseline + (dim.current - dim.baseline) * factor;
      if (Math.abs(next - dim.baseline) < 0.02) next = dim.baseline;
      dim.current = round3(clamp01(next));
      dim.updatedAt = t;
    }
    save();
    return this;
  }

  // 明显偏离基线的维度：|current − baseline| ≥ 0.15，按 |Δ| 降序，最多 3 个。
  function active() {
    const list = [];
    for (const name of TRAIT_DIMS) {
      const dim = state.dims[name];
      const delta = dim.current - dim.baseline;
      if (Math.abs(delta) >= 0.15) {
        list.push({
          name,
          baseline: round2(dim.baseline),
          current: round2(dim.current),
          delta: round2(delta)
        });
      }
    }
    list.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    return list.slice(0, 3);
  }

  // 月度演化：baseline += delta（单次 |delta|>MAX_DRIFT 截断 ±0.04 并 warn；
  // 同维度近 365 天历史累计 + 本次不得超过 YEAR_CAP，超限截断到恰好封顶、额度用尽则
  // 阻断该维度；baseline clamp 0.1..0.9；傲娇/依恋跌破 ANCHORS 回弹并 warn）；
  // current 不跳变；selfImageNote/voiceNotes 非空才覆盖；
  // history 追加（含实际应用的 delta 与通过校验维度的 evidence 摘要）且 version 递增；
  // traits 只含合法维度（其余忽略并 warn）。
  function applyEvolution({ traits = {}, selfImageNote = '', voiceNotes = [], evidence = {} } = {}) {
    const input = traits && typeof traits === 'object' && !Array.isArray(traits) ? traits : {};
    const evInput = evidence && typeof evidence === 'object' && !Array.isArray(evidence) ? evidence : {};
    const now = Date.now();
    const applied = {};
    const evidenceSummary = {};
    for (const [name, raw] of Object.entries(input)) {
      if (!dimOf(name)) {
        warn('evolution_unknown_dim', { name: String(name) });
        continue;
      }
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        warn('evolution_bad_delta', { name: String(name), delta: String(raw) });
        continue;
      }
      let delta = n;
      if (Math.abs(delta) > MAX_DRIFT) {
        delta = delta > 0 ? MAX_DRIFT : -MAX_DRIFT;
        warn('evolution_drift_capped', { name: String(name), original: round3(n), capped: delta });
      }
      // 年度封顶：已用 = 近 365 天 history 同维度 |漂移| 累计；剩余额度不足则截断，
      // 额度用尽则整体阻断（任何方向都不再放行，防止年内累计超 0.15）。
      const yearSum = yearDriftUsed(state.history, String(name), now);
      const allowance = Math.max(0, YEAR_CAP - yearSum);
      if (Math.abs(delta) > allowance) {
        if (allowance <= 0) {
          warn('evolution_year_blocked', { name: String(name), original: round3(delta), yearSum });
          continue;
        }
        const capped = delta > 0 ? allowance : -allowance;
        warn('evolution_year_capped', { name: String(name), original: round3(delta), capped, yearSum });
        delta = capped;
      }
      applied[String(name)] = round3(delta);
      const evs = normalizeEvidenceList(evInput[String(name)]);
      if (evs.length) evidenceSummary[String(name)] = evs;
    }
    const note = String(selfImageNote ?? '').trim().slice(0, 80);
    const voices = (Array.isArray(voiceNotes) ? voiceNotes : [])
      .map((item) => String(item ?? '').trim())
      .filter(Boolean)
      .slice(0, 3);

    // 没有任何实际变化（全非法维度 + 空 note/voice）：不记 history、不升版本。
    if (!Object.keys(applied).length && !note && !voices.length) {
      warn('evolution_noop', {});
      return this;
    }

    for (const [name, delta] of Object.entries(applied)) {
      const dim = state.dims[name];
      // 只动 baseline；current 保持原值，靠后续 tick 自然靠拢。
      dim.baseline = round3(clampBase(dim.baseline + delta));
      // 数值锚：低于锚点回弹（嘴硬傲娇的底子、怕被丢下的依恋不能漂没）。
      const anchor = ANCHORS[name];
      if (anchor !== undefined && dim.baseline < anchor) {
        const before = dim.baseline;
        dim.baseline = anchor;
        warn('evolution_anchor_bounce', { name: String(name), before, anchor });
      }
    }
    if (note) state.selfImageNote = note;
    if (voices.length) state.voiceNotes = voices;

    const version = (Number.isInteger(Number(state.version)) && Number(state.version) >= 1
      ? Number(state.version)
      : 0) + 1;
    state.version = version;
    state.history.push({
      at: Date.now(),
      version,
      traits: applied,
      selfImageNote: note,
      voiceNotes: voices,
      ...(Object.keys(evidenceSummary).length ? { evidence: evidenceSummary } : {})
    });
    save();
    return this;
  }

  return { get, push, tick, active, applyEvolution };
}

// 纯函数：把 active() 的结果渲染成最多 2 行中文提示（注入系统提示用）。
// 每个维度正/负方向都有文案；active 为空返回空串。
export function buildTraitText(active) {
  const list = Array.isArray(active) ? active : [];
  if (!list.length) return '';
  const lines = [];
  for (const item of list.slice(0, 2)) {
    const copy = TRAIT_TEXT[item?.name];
    if (!copy) continue;
    const delta = Number(item?.delta) || 0;
    const text = delta > 0 ? copy.up : copy.down;
    if (text) lines.push(text);
  }
  return lines.join('\n');
}

// ---------- P2-2：六维 → Big Five（OCEAN）近似映射 ----------
// 工程近似，不是心理测量量表换算：把六维 baseline 线性拼成五大人格轮廓，
// 供人格摘要（P2-5）与问卷式校准（P2-2，InCharacter 思路）使用。系数按维度
// 含义拍定，见 docs/persona-research.md P2-2；confidence 固定 0.6，标注近似性质。
// 输入 dims：{维度: 数值}；未知维度忽略，缺维/非法值回落 DEFAULT_BASELINES。

const BIGFIVE_MAP = {
  O: { weights: { '活泼': 0.5 }, bias: 0.3 },                 // 开放 ≈ 活泼×0.5 + 0.3
  C: { weights: { '耐心': 0.5 }, bias: 0.25 },                // 尽责 ≈ 耐心×0.5 + 0.25
  E: { weights: { '活泼': 0.7, '傲娇': 0.3 }, bias: 0 },      // 外向 ≈ 活泼×0.7 + 傲娇×0.3
  A: { weights: { '温柔': 0.6, '耐心': 0.3, '傲娇': -0.25 }, bias: 0 }, // 宜人 ≈ 温柔×0.6+耐心×0.3−傲娇×0.25
  N: { weights: { '戒备': 0.6, '傲娇': 0.2 }, bias: 0 }       // 神经质 ≈ 戒备×0.6 + 傲娇×0.2
};

// 纯函数：六维数值 → { O, C, E, A, N, confidence }。每项 round2 且 clamp 0..1。
// dims 传基线（baseline）即可；非法输入整体回落到默认基线，未知维度自动忽略。
export function traitToBigFive(dims) {
  const src = dims && typeof dims === 'object' && !Array.isArray(dims) ? dims : {};
  const valueOf = (name) => {
    const n = Number(src[String(name)]);
    return Number.isFinite(n) ? n : (DEFAULT_BASELINES[String(name)] ?? 0);
  };
  const out = { confidence: 0.6 };
  for (const [factor, spec] of Object.entries(BIGFIVE_MAP)) {
    let value = spec.bias;
    for (const [name, weight] of Object.entries(spec.weights)) {
      value += valueOf(name) * weight;
    }
    out[factor] = round2(clamp01(value));
  }
  return out;
}
