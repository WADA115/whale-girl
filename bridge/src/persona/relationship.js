// 关系层：每联系人的月尺度关系账本（P1-3 重写版）。
// 文献依据（docs/persona-research.md §2.3 PC1–PC7 / §2.4 PD3、PD5）：
// 亲密是「自我表露 + 响应」的循环（PC1）；稳定关系靠约 5:1 正负交互比与修复尝试（PC2）；
// 冷战式退出尤其伤关系（PC3）；主动-建构回应让「报喜」变成关系资产（PC4/PC5）；
// 久别重聚的回弹承载归属剥夺后重建联结的驱动力（PD3）。
// 与 mood/attitude 分工：它们管几分钟～几小时尺度的瞬时情绪，本层管「这一个人」的慢状态；
// traits 是「她这个人」的性格参数，本层不读写它。事件由 actor-turn 侧喂入（lead 接线）。
// 事件（observe）：bid 按 Gottman 记正负样本（保留最近 10 条算 5:1 比值，负 bid=冲突
//   trust −0.05）；repair 修复尝试计数 + 信任回补（台阶被接住 → 恢复加速）；
//   capitalization 报喜的主动-建构回应 → intimacy 微升；reunion gap>1h 重聚回弹并记 gap；
//   cold 被晾 → trust 缓降。单事件每维 |Δ| ≤ 0.05。
// tick 向基线指数衰减（半衰期约 30 天），且不低于当前 stage 地板：关系不会因时间清零，
// 阶段不会仅因时间回退（PC6：记不住是最大破坏因素，账本本身不能自己失忆）。
// stage 由 intimacy/trust 双阈值推导（stranger/acquaintance/friend/close），owner 例外：
// key 含 'owner'（不区分大小写）或 observe 传 owner: true 标记。
// 持久化 state/persona/relationship.json（原子写）；写盘失败降级内存态；
// 零运行时依赖，任何异常不向外抛，日志只走 logger（try/catch 包裹）。
import { atomicWriteJson, readJson } from '../runtime/atomic.js';

export const STAGES = ['stranger', 'acquaintance', 'friend', 'close', 'owner'];
export const DEFAULT_HALF_LIFE_MS = 30 * 86400e3; // 月尺度：约 30 天半衰期
export const REUNION_MIN_GAP_MS = 3600e3;         // 重聚判定：gap > 1 小时才算久别
export const BID_MAX_KEEP = 10;                   // Gottman 账本只保留最近 10 条 bid

const EVENT_KINDS = new Set(['bid', 'repair', 'capitalization', 'reunion', 'cold']);

// 衰减绝对基线（等于 stranger 地板）：任何关系都衰减不到零。
const BASELINE = { intimacy: 0.05, trust: 0.1 };

// 各阶段地板：tick 衰减不越过地板；阈值与地板对齐（纯时间流逝阶段不回退）。
const STAGE_FLOORS = {
  stranger: { intimacy: 0.05, trust: 0.1 },
  acquaintance: { intimacy: 0.2, trust: 0.3 },
  friend: { intimacy: 0.45, trust: 0.5 },
  close: { intimacy: 0.75, trust: 0.7 },
  owner: { intimacy: 0.85, trust: 0.9 }
};

// 事件增量表：单次每维 |Δ| ≤ 0.05（任务规格上限）。
const DELTAS = {
  bidPos: { intimacy: 0.02, trust: 0 },        // 正交互：亲密微升
  bidNeg: { intimacy: 0, trust: -0.05 },       // 冲突：trust −0.05（P1-3 设计要点）
  repair: { intimacy: 0.01, trust: 0.05 },     // 台阶被接住：信任回补
  capitalization: { intimacy: 0.04, trust: 0.01 }, // 报喜的主动-建构回应（PC4/PC5）
  reunion: { intimacy: 0.05, trust: 0.04 },    // 久别重聚回弹（PD3）
  cold: { intimacy: -0.02, trust: -0.04 }      // 被晾：信任缓降（PC3 四骑士之冷战）
};

const STAGE_TEXT = {
  stranger: '还是陌生人',
  acquaintance: '认识，但还不算熟',
  friend: '算朋友了，会损你也护你',
  close: '很亲近，不设防',
  owner: '是你的人，最护你也最损你'
};

// describe 的最近事件文案：只提 7 天内的事件（旧事不提，省 token）。
const EVENT_TEXT = {
  bid: '最近刚说过话',
  repair: '最近和好过一次',
  capitalization: '最近分享过好事',
  reunion: '刚久别重逢',
  cold: '最近被晾过，有点凉'
};
const EVENT_RECENT_MS = 7 * 86400e3;

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const round3 = (value) => Math.round(Number(value) * 1000) / 1000;

// 纯函数：Gottman 正负比（PC2 的 5:1 健康线）。只取最近 10 条 bid，
// 正计数/负计数；空数组或没有负样本时比值无定义，返回 null。非数值条目忽略。
export function gottmanRatio(bids) {
  const list = Array.isArray(bids) ? bids : [];
  let pos = 0;
  let neg = 0;
  for (const raw of list.slice(-BID_MAX_KEEP)) {
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    if (n > 0) pos += 1;
    else if (n < 0) neg += 1;
  }
  if (pos + neg === 0 || neg === 0) return null;
  return round3(pos / neg);
}

// stage 推导：owner 例外（key 含 'owner' 或条目被标记），其余按双阈值推导。
function stageOf(key, entry) {
  if (entry.owner || String(key).toLowerCase().includes('owner')) return 'owner';
  if (entry.intimacy >= 0.65 && entry.trust >= 0.6) return 'close';
  if (entry.intimacy >= 0.35 && entry.trust >= 0.35) return 'friend';
  if (entry.intimacy >= 0.12 || entry.trust >= 0.2) return 'acquaintance';
  return 'stranger';
}

function defaultEntry() {
  return {
    intimacy: 0.05,
    trust: 0.1,
    stage: 'stranger',
    bids: [],
    lastBidAt: 0,
    repairCount: 0,
    lastSeenAt: 0,
    lastReunionGapMs: 0,
    lastEvent: null,
    owner: false,
    updatedAt: 0
  };
}

// 旧文件/残缺字段惰性补齐：数值 clamp、bids 只留 ±1 且最多 10 条、坏字段回落默认。
function normalizeEntry(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
  const entry = defaultEntry();
  entry.intimacy = round3(clamp01(num(src.intimacy, entry.intimacy)));
  entry.trust = round3(clamp01(num(src.trust, entry.trust)));
  entry.bids = [];
  for (const rawBid of Array.isArray(src.bids) ? src.bids : []) {
    const n = Number(rawBid);
    if (Number.isFinite(n) && n !== 0) entry.bids.push(n > 0 ? 1 : -1);
  }
  entry.bids = entry.bids.slice(-BID_MAX_KEEP);
  entry.lastBidAt = Math.max(0, num(src.lastBidAt, 0));
  const repairs = num(src.repairCount, 0);
  entry.repairCount = Number.isInteger(repairs) && repairs >= 0 ? repairs : 0;
  entry.lastSeenAt = Math.max(0, num(src.lastSeenAt, 0));
  entry.lastReunionGapMs = Math.max(0, num(src.lastReunionGapMs, 0));
  entry.owner = Boolean(src.owner);
  const ev = src.lastEvent && typeof src.lastEvent === 'object' && !Array.isArray(src.lastEvent)
    ? src.lastEvent
    : null;
  const evAt = ev ? num(ev.at, 0) : 0;
  if (ev && EVENT_KINDS.has(String(ev.kind)) && evAt > 0) {
    entry.lastEvent = { kind: String(ev.kind), at: evAt };
  }
  const updated = num(src.updatedAt, 0);
  entry.updatedAt = updated > 0 ? updated : (entry.lastSeenAt || Date.now());
  return entry;
}

export function createRelationshipStore({
  file = 'state/persona/relationship.json',
  logger = null,
  halfLifeMs = DEFAULT_HALF_LIFE_MS
} = {}) {
  const halfLife = Number(halfLifeMs) > 0 ? Number(halfLifeMs) : DEFAULT_HALF_LIFE_MS;
  const contacts = {};
  const loaded = readJson(file, null);
  if (loaded && typeof loaded === 'object' && !Array.isArray(loaded)) {
    // 兼容直接平铺 {key: entry} 的旧格式：有 contacts 用 contacts，否则整个当 contacts。
    const src = loaded.contacts && typeof loaded.contacts === 'object' && !Array.isArray(loaded.contacts)
      ? loaded.contacts
      : loaded;
    for (const [key, raw] of Object.entries(src)) {
      const entry = normalizeEntry(raw);
      entry.stage = stageOf(String(key), entry);
      contacts[String(key)] = entry;
    }
  }

  const warn = (event, fields) => {
    try {
      logger?.warn?.(`persona_relationship.${event}`, fields);
    } catch { /* 日志失败不影响工作 */ }
  };

  const save = () => {
    try {
      // atomicWriteJson 内部会 mkdirSync({ recursive: true })
      atomicWriteJson(file, { version: 1, contacts }, { space: 2 });
    } catch (error) {
      // 写盘失败降级为内存态继续工作，绝不外抛
      warn('save_failed', { error: String(error?.message ?? error) });
    }
  };

  const getOrCreate = (key) => {
    const k = String(key);
    if (!Object.prototype.hasOwnProperty.call(contacts, k)) {
      const entry = defaultEntry();
      entry.stage = stageOf(k, entry);
      contacts[k] = entry;
    }
    return contacts[k];
  };

  const engine = {
    // 事件喂入（actor-turn 接线调用）：先 tick 结算到 at，再叠事件增量。
    // kind：bid/repair/capitalization/reunion/cold；valence 只对 bid 有意义
    // （>0 正交互、<0 冲突、=0 中性只记见面）；owner: true 把该 key 标记为主人。
    observe(key, opts = {}) {
      const input = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : {};
      const kindName = String(input.kind ?? '');
      if (!EVENT_KINDS.has(kindName)) {
        warn('observe_unknown_kind', { key: String(key), kind: kindName });
        return engine;
      }
      const k = String(key);
      const t = Number.isFinite(Number(input.at)) && Number(input.at) > 0
        ? Number(input.at)
        : Date.now();
      engine.tick(t);
      const entry = getOrCreate(k);
      if (input.owner === true) entry.owner = true;
      const value = Number(input.valence);
      const applyDelta = (name) => {
        const d = DELTAS[name];
        entry.intimacy = round3(clamp01(entry.intimacy + d.intimacy));
        entry.trust = round3(clamp01(entry.trust + d.trust));
        entry.lastEvent = { kind: kindName, at: t };
      };
      if (kindName === 'bid') {
        if (Number.isFinite(value) && value > 0) {
          entry.bids.push(1);
          entry.bids = entry.bids.slice(-BID_MAX_KEEP);
          entry.lastBidAt = t;
          applyDelta('bidPos');
        } else if (Number.isFinite(value) && value < 0) {
          entry.bids.push(-1);
          entry.bids = entry.bids.slice(-BID_MAX_KEEP);
          entry.lastBidAt = t;
          applyDelta('bidNeg');
        } else {
          warn('bid_neutral', { key: k });
        }
        entry.lastSeenAt = t;
      } else if (kindName === 'repair') {
        entry.repairCount += 1;
        applyDelta('repair');
        entry.lastSeenAt = t;
      } else if (kindName === 'capitalization') {
        applyDelta('capitalization');
        entry.lastSeenAt = t;
      } else if (kindName === 'reunion') {
        const gap = entry.lastSeenAt > 0 ? t - entry.lastSeenAt : 0;
        if (gap > REUNION_MIN_GAP_MS) {
          applyDelta('reunion');
          entry.lastReunionGapMs = Math.round(Math.max(0, gap));
        } else {
          warn('reunion_gap_too_small', { key: k, gapMs: Math.max(0, gap) });
        }
        entry.lastSeenAt = t;
      } else if (kindName === 'cold') {
        applyDelta('cold');
        // 被晾不算见面：lastSeenAt 不动，供 reunion 计算真实 gap
      }
      entry.stage = stageOf(k, entry);
      entry.updatedAt = t;
      save();
      return engine;
    },

    // 衰减：trust/intimacy 向 BASELINE 指数衰减（半衰期约 30 天），
    // 但以当前 stage 地板为下限（关系不清零、阶段不因时间回退）；
    // 已被事件打到地板以下的值不再被 tick 抬升，只等事件回补。幂等：按条目 updatedAt 计算。
    tick(now = Date.now()) {
      const t = Number(now);
      const at = Number.isFinite(t) && t > 0 ? t : Date.now();
      let dirty = false;
      for (const entry of Object.values(contacts)) {
        if (!entry.updatedAt) {
          entry.updatedAt = at;
          dirty = true;
          continue;
        }
        const dt = at - entry.updatedAt;
        if (dt <= 0) continue;
        const factor = Math.pow(0.5, dt / halfLife);
        const floor = STAGE_FLOORS[entry.stage] ?? STAGE_FLOORS.stranger;
        for (const dim of ['intimacy', 'trust']) {
          const value = entry[dim];
          if (value <= floor[dim]) continue;
          const next = Math.max(floor[dim], BASELINE[dim] + (value - BASELINE[dim]) * factor);
          entry[dim] = round3(clamp01(next));
        }
        entry.updatedAt = at;
        dirty = true;
      }
      if (dirty) save();
      return engine;
    },

    // 深拷贝单条；未知 key 返回 null（只读，不建条目）。
    get(key) {
      const entry = contacts[String(key)];
      return entry ? structuredClone(entry) : null;
    },

    // 深拷贝全量快照（供面板/测试）。
    snapshot() {
      return structuredClone(contacts);
    },

    // ≤80 字中文状态文案：阶段 + 显著信任/亲密修饰 + 7 天内的关系事件。
    // 全新陌生人且无任何事件 → 空串（没有显著信息不输出）。
    describe(key, now = Date.now()) {
      const entry = contacts[String(key)];
      if (!entry) return '';
      const t = Number(now);
      const at = Number.isFinite(t) && t > 0 ? t : Date.now();
      if (!entry.lastEvent && entry.stage === 'stranger'
        && entry.intimacy <= 0.15 && entry.trust <= 0.2) {
        return '';
      }
      const parts = [STAGE_TEXT[entry.stage] ?? '有联系'];
      if (entry.stage !== 'owner') {
        if (entry.trust <= 0.15) parts.push('，信任还欠着');
        else if (entry.trust >= 0.85) parts.push('，对你很放心');
        if (entry.intimacy >= 0.7 && entry.stage !== 'close') parts.push('，越来越亲近');
      }
      const ev = entry.lastEvent;
      if (ev && at - ev.at <= EVENT_RECENT_MS) {
        const text = EVENT_TEXT[ev.kind];
        if (text) parts.push(`，${text}`);
      }
      const out = parts.join('');
      return out.length <= 80 ? out : out.slice(0, 80);
    }
  };
  return engine;
}
