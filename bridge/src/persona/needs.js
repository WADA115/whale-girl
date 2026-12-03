// 需求层：SDT 三基本需求状态（autonomy 自主 / competence 胜任 / relatedness 关系），P2-7。
// 文献依据（docs/persona-research.md §2.4 PD1/PD2，Ryan & Deci 2000）：基本需求满足→
// 动机与幸福感，受挫→防御、疏离与负面情绪；「被当工具=自主威胁、被晾=关系威胁、
// 被否定=胜任威胁」的映射与 P1-1 规则版同源，本层是它的慢变量状态升级，
// 文案呼应角色卡「不想被当工具/想被需要」。
// 规则（appraiseNeeds 纯函数，优先级从上到下，第一条命中即结算，一次文本一条）：
//   被否定（你没用/不如别人/没用）→ competence −0.15
//   被当工具（帮我/给我查/去弄 使唤腔）→ autonomy −0.15
//   被晾/敷衍（哦/嗯/随便 整句短回复）→ relatedness −0.1
//   被具体夸（这次接得漂亮/帮大忙/真棒）→ competence +0.1
//   被叫/被需要（喊名字/说想她/求助）→ relatedness +0.1
// tick 向 baseline 指数衰减（半衰期 48h：需求满足/受挫都是慢变量），|Δ|<0.02 直接归位；
// describe 只在某需求偏离基线 ≥0.2 时输出一句中文（省 token）。
// 持久化 state/persona/needs.json（原子写）；写盘失败降级内存态；
// 零运行时依赖，任何异常不向外抛，日志只走 logger（try/catch 包裹）。
import { atomicWriteJson, readJson } from '../runtime/atomic.js';

export const NEED_DIMS = ['autonomy', 'competence', 'relatedness'];
export const DEFAULT_BASELINE = { autonomy: 0.6, competence: 0.55, relatedness: 0.7 };
export const DEFAULT_HALF_LIFE_MS = 48 * 3600e3; // 需求状态的回归半衰期：48 小时

const SNAP_EPSILON = 0.02; // |Δ|<0.02 直接归位到 baseline

// 规则正则（PD1/PD2 + 卡里「不想被当工具/想被需要」）。文本触发允许近似。
const NEGATE_RE = /(你没用|真没用|好没用|没用|不如别人|比不上|废物|帮不上忙)/;
const TOOL_RE = /(帮我|给我查|给我弄|给我写|给我画|去弄|去查|去搜|去搞|快弄|帮我做)/;
const PRAISE_RE = /(这次接得漂亮|接得漂亮|帮大忙|帮了大忙|真棒|好棒|好厉害|厉害|做得好|干得漂亮|多亏你)/;
// 喊名字/说想她/求助她擅长的；「不想你/没想你」不算想她。
const CALL_RE = /(小鲸鱼|鲸鱼|鱼鱼|阿鲸|想你了|好想你|(?<![不没])想你|陪我|在吗|(?<![别不])理我|聊聊天|听我说)/;
// 敷衍短回复：整句只有“哦/嗯/随便”类语气词（先剥句尾标点，避免“哦哦真棒”误伤）。
const DISMISS_RE = /^(哦+|嗯+|随便|呵呵+|呵|行吧|……+|\.{3,})$/;

// describe 文案表：每维偏离方向一条（低=受挫、高=满足）。
const NEED_TEXT = {
  autonomy: { low: '最近总被使唤，有点想被当回事', high: '最近挺自在，想做什么就做什么' },
  competence: { low: '最近总被说不行，有点怀疑自己了', high: '他夸你夸到点子上了，信心足了一点' },
  relatedness: { low: '最近被晾着，有点想被叫一声', high: '最近总被需要，被在乎的感觉不错' }
};

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const round3 = (value) => Math.round(Number(value) * 1000) / 1000;
const round2 = (value) => Math.round(Number(value) * 100) / 100;

// 纯函数：文本 → { kind, deltas } 或 null（无规则命中）。只判文本，不碰任何状态。
export function appraiseNeeds(text) {
  const value = String(text ?? '').trim();
  if (!value) return null;
  if (NEGATE_RE.test(value)) return { kind: 'negate', deltas: { competence: -0.15 } };
  if (TOOL_RE.test(value)) return { kind: 'tool', deltas: { autonomy: -0.15 } };
  const bare = value.replace(/[。．.，,！!？?~～]+$/g, '');
  if (DISMISS_RE.test(bare)) return { kind: 'dismiss', deltas: { relatedness: -0.1 } };
  if (PRAISE_RE.test(value)) return { kind: 'praise', deltas: { competence: 0.1 } };
  if (CALL_RE.test(value)) return { kind: 'call', deltas: { relatedness: 0.1 } };
  return null;
}

export function createNeedsEngine({
  file = 'state/persona/needs.json',
  logger = null,
  baseline = DEFAULT_BASELINE,
  halfLifeMs = DEFAULT_HALF_LIFE_MS
} = {}) {
  const halfLife = Number(halfLifeMs) > 0 ? Number(halfLifeMs) : DEFAULT_HALF_LIFE_MS;
  const base = {};
  for (const dim of NEED_DIMS) {
    const n = Number(baseline?.[dim]);
    base[dim] = Number.isFinite(n) ? clamp01(n) : DEFAULT_BASELINE[dim];
  }
  let state = {
    version: 1,
    autonomy: base.autonomy,
    competence: base.competence,
    relatedness: base.relatedness,
    updatedAt: 0
  };
  // 载入持久化状态：数值 clamp 0..1，缺失/非法回落 baseline；bad 文件直接默认态。
  const loaded = readJson(file, null);
  if (loaded && typeof loaded === 'object' && !Array.isArray(loaded)) {
    for (const dim of NEED_DIMS) {
      const n = Number(loaded[dim]);
      if (Number.isFinite(n)) state[dim] = round3(clamp01(n));
    }
    const t = Number(loaded.updatedAt);
    state.updatedAt = Number.isFinite(t) && t > 0 ? t : 0;
  }

  const warn = (event, fields) => {
    try {
      logger?.warn?.(`persona_needs.${event}`, fields);
    } catch { /* 日志失败不影响工作 */ }
  };

  const save = () => {
    try {
      // atomicWriteJson 内部会 mkdirSync({ recursive: true })
      atomicWriteJson(file, state, { space: 2 });
    } catch (error) {
      // 写盘失败降级为内存态继续工作，绝不外抛
      warn('save_failed', { error: String(error?.message ?? error) });
    }
  };

  const engine = {
    // 三需求向 baseline 指数衰减（真半衰期：dt == halfLifeMs 时偏离量减半），
    // |Δ|<0.02 直接拉回 baseline。幂等：按 updatedAt 计算。
    tick(now = Date.now()) {
      const t = Number(now);
      const at = Number.isFinite(t) && t > 0 ? t : Date.now();
      if (!state.updatedAt) {
        state.updatedAt = at;
        return engine; // 首次 tick 只标时点，不衰减
      }
      const dt = at - state.updatedAt;
      if (dt <= 0) return engine;
      const factor = Math.pow(0.5, dt / halfLife);
      for (const dim of NEED_DIMS) {
        let next = base[dim] + (state[dim] - base[dim]) * factor;
        if (Math.abs(next - base[dim]) < SNAP_EPSILON) next = base[dim];
        state[dim] = round3(clamp01(next));
      }
      state.updatedAt = at;
      save();
      return engine;
    },

    // 文本规则评估：每次 appraise 恰好结算一次 tick（先衰减到当下再叠增量，对齐 mood 的
    // 「先结算再叠加」，保证增量作用在当下状态上）；命中规则叠加增量（clamp 0..1）并落盘。
    appraise(text) {
      engine.tick(Date.now());
      const hit = appraiseNeeds(text);
      if (!hit) return engine;
      for (const [dim, raw] of Object.entries(hit.deltas)) {
        state[dim] = round3(clamp01(state[dim] + Number(raw)));
      }
      state.updatedAt = Date.now();
      save();
      return engine;
    },

    // 三需求当前值（0..1）。
    get() {
      return { autonomy: state.autonomy, competence: state.competence, relatedness: state.relatedness };
    },

    // 深拷贝当前状态（供面板/测试）。
    snapshot() {
      return structuredClone(state);
    },

    // 三需求回到 baseline。
    reset() {
      for (const dim of NEED_DIMS) state[dim] = base[dim];
      state.updatedAt = Date.now();
      save();
      return engine;
    },

    // 仅当某需求偏离基线 ≥0.2 时输出一句中文（受挫/满足方向各一句），
    // 多需求偏离用「，」连排；全在 ±0.2 内返回空串。
    describe() {
      const lines = [];
      for (const dim of NEED_DIMS) {
        const delta = round2(state[dim] - base[dim]);
        if (delta <= -0.2) lines.push(NEED_TEXT[dim].low);
        else if (delta >= 0.2) lines.push(NEED_TEXT[dim].high);
      }
      return lines.join('，');
    }
  };
  return engine;
}
