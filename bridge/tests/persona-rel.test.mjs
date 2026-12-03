// 关系层（P1-3）+ SDT 需求层（P2-7）测试。
// 覆盖：Gottman 正负比、bid/repair/capitalization/reunion/cold 事件、tick 衰减与地板、
// stage 推导与 owner 例外、describe 文案、needs 规则增量、48h 半衰期、±0.2 阈值、
// 持久化读回、非法输入容错。全部用临时目录，不碰真实 state/。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createRelationshipStore, gottmanRatio, STAGES, DEFAULT_HALF_LIFE_MS, REUNION_MIN_GAP_MS
} from '../src/persona/relationship.js';
import {
  createNeedsEngine, appraiseNeeds, NEED_DIMS, DEFAULT_BASELINE,
  DEFAULT_HALF_LIFE_MS as NEEDS_HALF_LIFE_MS
} from '../src/persona/needs.js';

const DAY = 86400e3;
const HOUR = 3600e3;
const T0 = 1_700_000_000_000;

function makeRel() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'persona-rel-'));
  const file = path.join(dir, 'relationship.json');
  const warns = [];
  const logger = { warn: (event, fields) => warns.push({ event, fields }) };
  const store = createRelationshipStore({ file, logger });
  return { store, file, dir, warns, logger };
}

function withRel(fn) {
  const ctx = makeRel();
  try {
    return fn(ctx);
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
}

function makeNeeds() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'persona-needs-'));
  const file = path.join(dir, 'needs.json');
  const warns = [];
  const logger = { warn: (event, fields) => warns.push({ event, fields }) };
  const engine = createNeedsEngine({ file, logger });
  return { engine, file, dir, warns, logger };
}

function withNeeds(fn) {
  const ctx = makeNeeds();
  try {
    return fn(ctx);
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
}

// ---------- relationship.js ----------

test('常量原样导出：STAGES / 30 天半衰期 / 重聚阈值 1h', () => {
  assert.deepEqual(STAGES, ['stranger', 'acquaintance', 'friend', 'close', 'owner']);
  assert.equal(DEFAULT_HALF_LIFE_MS, 30 * DAY);
  assert.equal(REUNION_MIN_GAP_MS, HOUR);
});

test('gottmanRatio：5:1 计算、空/无负样本 null、只取最近 10 条、非法条目忽略', () => {
  assert.equal(gottmanRatio([1, 1, 1, 1, 1, -1]), 5);
  assert.equal(gottmanRatio([-1, -1, 1, 1, 1, 1, 1, 1]), 3); // 2 负 6 正 → 3
  assert.equal(gottmanRatio([]), null);
  assert.equal(gottmanRatio(null), null);
  assert.equal(gottmanRatio([1, 1, 1]), null); // 只有正面：比值无定义
  assert.equal(gottmanRatio([1, 'x', -1, 1]), 2); // 非数值忽略
  // 超过 10 条只算最近 10 条：前 2 条被挤出
  const many = [1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1];
  assert.equal(gottmanRatio(many), 1); // 最近 10 条 5 正 5 负
});

test('observe bid：正负样本记录、最近 10 条、lastBidAt、正负增量、stage 推导', () => {
  withRel(({ store }) => {
    for (let i = 0; i < 5; i++) {
      store.observe('u1', { kind: 'bid', valence: 1, at: T0 + i * 1000 });
    }
    store.observe('u1', { kind: 'bid', valence: -1, at: T0 + 5000 });
    const e = store.get('u1');
    assert.deepEqual(e.bids, [1, 1, 1, 1, 1, -1]);
    assert.equal(gottmanRatio(e.bids), 5);
    assert.equal(e.intimacy, 0.15); // 0.05 + 0.02*5
    assert.equal(e.trust, 0.05);    // 0.1 − 0.05
    assert.equal(e.lastBidAt, T0 + 5000);
    assert.equal(e.lastSeenAt, T0 + 5000);
    assert.deepEqual(e.lastEvent, { kind: 'bid', at: T0 + 5000 });
    assert.equal(e.stage, 'acquaintance'); // intimacy 0.15 ≥ 0.12
  });
  // 12 条 bid：只保留最近 10 条
  withRel(({ store }) => {
    for (let i = 0; i < 12; i++) {
      store.observe('u1', { kind: 'bid', valence: i % 2 ? 1 : -1, at: T0 + i * 1000 });
    }
    const e = store.get('u1');
    assert.equal(e.bids.length, 10);
    assert.equal(gottmanRatio(e.bids), 1); // 5 正 5 负
  });
});

test('observe repair：计数 + 信任回补（单次 ≤0.05）', () => {
  withRel(({ store }) => {
    store.observe('u1', { kind: 'repair', at: T0 });
    store.observe('u1', { kind: 'repair', at: T0 + 1000 });
    const e = store.get('u1');
    assert.equal(e.repairCount, 2);
    assert.equal(e.trust, 0.2);   // 0.1 + 0.05*2
    assert.equal(e.intimacy, 0.07); // 0.05 + 0.01*2
    assert.equal(e.lastEvent.kind, 'repair');
  });
});

test('observe capitalization：intimacy 微升（报喜的主动-建构回应）', () => {
  withRel(({ store }) => {
    store.observe('u1', { kind: 'capitalization', at: T0 });
    const e = store.get('u1');
    assert.equal(e.intimacy, 0.09); // 0.05 + 0.04
    assert.equal(e.trust, 0.11);
    assert.equal(e.lastEvent.kind, 'capitalization');
  });
});

test('observe reunion：gap>1h 回弹并记 gap；gap 不足只 warn 不回弹', () => {
  withRel(({ store, warns }) => {
    store.observe('u1', { kind: 'bid', valence: 1, at: T0 - 2 * HOUR });
    store.observe('u1', { kind: 'reunion', at: T0 });
    const e = store.get('u1');
    assert.equal(e.lastReunionGapMs, 2 * HOUR);
    assert.equal(e.intimacy, 0.12); // 0.07 + 0.05（2h 衰减可忽略）
    assert.equal(e.trust, 0.14);    // 0.1 + 0.04
    assert.equal(e.lastEvent.kind, 'reunion');
    assert.equal(e.lastSeenAt, T0);
    // gap 只有 30 分钟：不回弹、不覆盖 gap，只 warn
    store.observe('u1', { kind: 'reunion', at: T0 + 30 * 60e3 });
    const after = store.get('u1');
    assert.equal(after.lastReunionGapMs, 2 * HOUR);
    assert.equal(after.intimacy, 0.12);
    assert.equal(after.lastEvent.kind, 'reunion'); // lastEvent 保留上次重聚
    assert.ok(warns.some((w) => w.event.includes('reunion_gap_too_small')));
  });
});

test('observe cold：trust 缓降、intimacy 微降、lastSeenAt 不动（被晾不算见面）', () => {
  withRel(({ store }) => {
    store.observe('u1', { kind: 'bid', valence: 1, at: T0 });
    const seen = store.get('u1').lastSeenAt;
    store.observe('u1', { kind: 'cold', at: T0 + HOUR });
    const e = store.get('u1');
    assert.equal(e.trust, 0.06);    // 0.1 − 0.04
    assert.equal(e.intimacy, 0.05); // 0.07 − 0.02
    assert.equal(e.lastSeenAt, seen);
    assert.equal(e.lastEvent.kind, 'cold');
  });
});

test('tick：30 天半衰期真衰减（stranger 向基线）、地板不越过、低于地板不抬升、幂等', () => {
  // 半衰期可见段：stranger 低值恰好在地板之上，30 天后偏离量精确减半
  const ctx = makeRel();
  try {
    fs.writeFileSync(ctx.file, JSON.stringify({
      version: 1,
      contacts: { u1: { intimacy: 0.1, trust: 0.15, updatedAt: T0, lastSeenAt: T0 } }
    }));
    const store = createRelationshipStore({ file: ctx.file });
    store.tick(T0 + 30 * DAY);
    const e = store.get('u1');
    assert.equal(e.intimacy, 0.075); // 0.05 + 0.05*0.5
    assert.equal(e.trust, 0.125);    // 0.1 + 0.05*0.5
    assert.equal(e.stage, 'stranger');
    // 幂等：同一时点再 tick 不变
    store.tick(T0 + 30 * DAY);
    assert.deepEqual(store.get('u1'), e);
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
  // 地板：close 衰减 30 天/60 天都停在 close 地板（0.75/0.7），阶段不回退
  const ctx2 = makeRel();
  try {
    fs.writeFileSync(ctx2.file, JSON.stringify({
      version: 1,
      contacts: { u1: { intimacy: 0.8, trust: 0.75, updatedAt: T0, lastSeenAt: T0 } }
    }));
    const store = createRelationshipStore({ file: ctx2.file });
    store.tick(T0 + 30 * DAY);
    assert.equal(store.get('u1').intimacy, 0.75);
    assert.equal(store.get('u1').trust, 0.7);
    assert.equal(store.get('u1').stage, 'close');
    store.tick(T0 + 60 * DAY);
    assert.equal(store.get('u1').intimacy, 0.75);
    assert.equal(store.get('u1').trust, 0.7);
  } finally {
    fs.rmSync(ctx2.dir, { recursive: true, force: true });
  }
  // 已被 cold 打到地板以下：tick 不抬升（trust 0.4 < friend 地板 0.5 保持不动）
  const ctx3 = makeRel();
  try {
    fs.writeFileSync(ctx3.file, JSON.stringify({
      version: 1,
      contacts: { u1: { intimacy: 0.5, trust: 0.4, updatedAt: T0, lastSeenAt: T0 } }
    }));
    const store = createRelationshipStore({ file: ctx3.file });
    store.tick(T0 + 30 * DAY);
    const e = store.get('u1');
    assert.equal(e.intimacy, 0.45); // 衰减到 friend 地板
    assert.equal(e.trust, 0.4);     // 低于地板：不动
    assert.equal(e.stage, 'friend');
  } finally {
    fs.rmSync(ctx3.dir, { recursive: true, force: true });
  }
  // halfLifeMs 可注入：1 天半衰期
  const ctx4 = makeRel();
  try {
    fs.writeFileSync(ctx4.file, JSON.stringify({
      version: 1,
      contacts: { u1: { intimacy: 0.1, trust: 0.15, updatedAt: T0, lastSeenAt: T0 } }
    }));
    const store = createRelationshipStore({ file: ctx4.file, halfLifeMs: DAY });
    store.tick(T0 + DAY);
    assert.equal(store.get('u1').intimacy, 0.075);
    assert.equal(store.get('u1').trust, 0.125);
  } finally {
    fs.rmSync(ctx4.dir, { recursive: true, force: true });
  }
});

test('stage 推导：双阈值四档 + owner 例外（key 含 owner / 调用方标记）', () => {
  const preset = (entry) => {
    const ctx = makeRel();
    fs.writeFileSync(ctx.file, JSON.stringify({ version: 1, contacts: { u1: entry } }));
    const store = createRelationshipStore({ file: ctx.file });
    const stage = store.get('u1').stage;
    fs.rmSync(ctx.dir, { recursive: true, force: true });
    return stage;
  };
  assert.equal(preset({ intimacy: 0.1, trust: 0.15 }), 'stranger');
  assert.equal(preset({ intimacy: 0.13, trust: 0.1 }), 'acquaintance');
  assert.equal(preset({ intimacy: 0.1, trust: 0.25 }), 'acquaintance');
  assert.equal(preset({ intimacy: 0.4, trust: 0.4 }), 'friend');
  assert.equal(preset({ intimacy: 0.7, trust: 0.65 }), 'close');
  withRel(({ store }) => {
    store.observe('owner-123', { kind: 'bid', valence: 1, at: T0 });
    assert.equal(store.get('owner-123').stage, 'owner'); // key 含 owner
    store.observe('u1', { kind: 'bid', valence: 1, at: T0, owner: true });
    assert.equal(store.get('u1').stage, 'owner'); // 调用方标记
    assert.equal(store.get('u1').owner, true);
  });
});

test('describe：显著信息才输出、阶段/信任/事件文案、≤80 字、7 天外事件不提', () => {
  withRel(({ store }) => {
    assert.equal(store.describe('不存在'), '');
    // 全新陌生人：无显著信息 → 空串
    store.observe('u0', { kind: 'bid', valence: 0, at: T0 });
    // 有事件：陌生人生效文案（含信任修饰）
    store.observe('u1', { kind: 'bid', valence: 1, at: T0 });
    assert.equal(store.describe('u1', T0 + 1000), '还是陌生人，信任还欠着，最近刚说过话');
    // owner：人设文案 + 事件，不带信任修饰
    store.observe('owner-1', { kind: 'bid', valence: 1, at: T0 });
    assert.equal(store.describe('owner-1', T0 + 1000), '是你的人，最护你也最损你，最近刚说过话');
  });
  const ctx = makeRel();
  try {
    fs.writeFileSync(ctx.file, JSON.stringify({
      version: 1,
      contacts: {
        f1: { intimacy: 0.5, trust: 0.6, updatedAt: T0, lastSeenAt: T0, lastEvent: { kind: 'bid', at: T0 - 1000 } },
        f2: { intimacy: 0.5, trust: 0.6, updatedAt: T0, lastSeenAt: T0, lastEvent: { kind: 'bid', at: T0 - 8 * DAY } },
        c1: { intimacy: 0.8, trust: 0.75, updatedAt: T0, lastSeenAt: T0, lastEvent: { kind: 'reunion', at: T0 - 1000 } }
      }
    }));
    const store = createRelationshipStore({ file: ctx.file });
    assert.equal(store.describe('f1', T0), '算朋友了，会损你也护你，最近刚说过话');
    assert.equal(store.describe('f2', T0), '算朋友了，会损你也护你'); // 8 天前事件不提
    assert.equal(store.describe('c1', T0), '很亲近，不设防，刚久别重逢');
    assert.ok(store.describe('c1', T0).length <= 80);
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('持久化：事件与 tick 落盘，新实例读回一致，无临时文件残留', () => {
  const ctx = makeRel();
  try {
    ctx.store.observe('u1', { kind: 'bid', valence: 1, at: T0 });
    ctx.store.observe('u1', { kind: 'repair', at: T0 + 1000 });
    ctx.store.observe('u1', { kind: 'cold', at: T0 + 2000 });
    assert.equal(fs.existsSync(ctx.file), true);
    const second = createRelationshipStore({ file: ctx.file });
    assert.deepEqual(second.snapshot(), ctx.store.snapshot());
    assert.deepEqual(second.get('u1'), ctx.store.get('u1'));
    assert.deepEqual(fs.readdirSync(ctx.dir).filter((x) => x.includes('.tmp-')), []);
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('非法输入容错：未知 kind、中性 bid、非数值 at、坏文件、坏字段，均不抛异常', () => {
  withRel(({ store, warns }) => {
    store.observe('u1', { kind: 'hug', at: T0 });
    assert.ok(warns.some((w) => w.event.includes('observe_unknown_kind')));
    assert.equal(store.get('u1'), null); // 未知事件不建条目
    store.observe('u1', { kind: 'bid', at: T0 }); // 中性 bid：warn，但记见面
    assert.ok(warns.some((w) => w.event.includes('bid_neutral')));
    assert.equal(store.get('u1').intimacy, 0.05);
    assert.equal(store.get('u1').lastSeenAt, T0);
    store.observe('u2', { kind: 'reunion', at: T0 }); // 首次见面没有 gap：warn
    assert.ok(warns.some((w) => w.event.includes('reunion_gap_too_small')));
    store.observe('u3', { kind: 'bid', valence: 1, at: 'soon' }); // 非数值 at → 回退 now
    assert.equal(typeof store.get('u3').lastBidAt, 'number');
    store.tick('bad');
    store.tick(-5);
    store.observe('u4', null);
    store.describe(null);
    assert.equal(store.get('不存在'), null);
  });
  const ctx = makeRel();
  try {
    fs.writeFileSync(ctx.file, '{{{bad json');
    const store = createRelationshipStore({ file: ctx.file });
    assert.deepEqual(store.snapshot(), {});
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
  const ctx2 = makeRel();
  try {
    fs.writeFileSync(ctx2.file, JSON.stringify({
      version: 1,
      contacts: {
        u1: { intimacy: 'x', trust: 2, bids: [1, 'a', -1, 0, 1, 1, 1, 1, 1, 1, 1, 1], repairCount: -3, lastEvent: { kind: 'weird', at: 5 } }
      }
    }));
    const store = createRelationshipStore({ file: ctx2.file });
    const e = store.get('u1');
    assert.equal(e.intimacy, 0.05); // 非法 → 默认
    assert.equal(e.trust, 1);       // 越界 → clamp
    assert.deepEqual(e.bids, [1, -1, 1, 1, 1, 1, 1, 1, 1, 1]); // 非数值/0 剔除、留最近 10 条
    assert.equal(gottmanRatio(e.bids), 9);
    assert.equal(e.repairCount, 0);
    assert.equal(e.lastEvent, null);
    assert.equal(e.stage, 'acquaintance');
  } finally {
    fs.rmSync(ctx2.dir, { recursive: true, force: true });
  }
});

// ---------- needs.js ----------

test('常量原样导出：NEED_DIMS / 默认基线 / 48h 半衰期', () => {
  assert.deepEqual(NEED_DIMS, ['autonomy', 'competence', 'relatedness']);
  assert.deepEqual(DEFAULT_BASELINE, { autonomy: 0.6, competence: 0.55, relatedness: 0.7 });
  assert.equal(NEEDS_HALF_LIFE_MS, 48 * HOUR);
});

test('appraiseNeeds 纯函数：五条规则命中与增量、优先级、未命中 null、非字符串容错', () => {
  // 被当工具 → autonomy −0.15
  assert.deepEqual(appraiseNeeds('帮我查一下天气'), { kind: 'tool', deltas: { autonomy: -0.15 } });
  assert.deepEqual(appraiseNeeds('给我查个东西'), { kind: 'tool', deltas: { autonomy: -0.15 } });
  // 被具体夸 → competence +0.1
  assert.deepEqual(appraiseNeeds('这次接得漂亮'), { kind: 'praise', deltas: { competence: 0.1 } });
  assert.deepEqual(appraiseNeeds('帮大忙了'), { kind: 'praise', deltas: { competence: 0.1 } });
  assert.deepEqual(appraiseNeeds('真棒'), { kind: 'praise', deltas: { competence: 0.1 } });
  // 被叫/被需要 → relatedness +0.1
  assert.deepEqual(appraiseNeeds('鱼鱼，想你了'), { kind: 'call', deltas: { relatedness: 0.1 } });
  assert.deepEqual(appraiseNeeds('小鲸鱼在吗'), { kind: 'call', deltas: { relatedness: 0.1 } });
  // 被晾/敷衍 → relatedness −0.1
  assert.deepEqual(appraiseNeeds('哦'), { kind: 'dismiss', deltas: { relatedness: -0.1 } });
  assert.deepEqual(appraiseNeeds('嗯'), { kind: 'dismiss', deltas: { relatedness: -0.1 } });
  assert.deepEqual(appraiseNeeds('随便'), { kind: 'dismiss', deltas: { relatedness: -0.1 } });
  assert.deepEqual(appraiseNeeds('哦。'), { kind: 'dismiss', deltas: { relatedness: -0.1 } });
  // 被否定 → competence −0.15
  assert.deepEqual(appraiseNeeds('你真没用'), { kind: 'negate', deltas: { competence: -0.15 } });
  assert.deepEqual(appraiseNeeds('不如别人'), { kind: 'negate', deltas: { competence: -0.15 } });
  // 优先级：第一条命中即结算
  assert.equal(appraiseNeeds('你真没用，帮我查一下').kind, 'negate');
  assert.equal(appraiseNeeds('帮我查一下，你真棒').kind, 'tool');
  assert.equal(appraiseNeeds('哦哦真棒').kind, 'praise'); // 带夸不按敷衍算
  // 未命中：null
  assert.equal(appraiseNeeds(''), null);
  assert.equal(appraiseNeeds(null), null);
  assert.equal(appraiseNeeds('今天天气不错'), null);
  assert.equal(appraiseNeeds(12345), null);
  assert.equal(appraiseNeeds('不想你'), null); // 否定前缀不算想她
  assert.equal(appraiseNeeds('别理我'), null);
});

test('appraise：增量生效并 clamp、不命中不变、每次恰好结算一次 tick', () => {
  withNeeds(({ engine }) => {
    engine.appraise('帮我查一下');
    assert.deepEqual(engine.get(), { autonomy: 0.45, competence: 0.55, relatedness: 0.7 });
    engine.appraise('这次接得漂亮');
    assert.equal(engine.get().competence, 0.65);
    engine.appraise('哦');
    assert.equal(engine.get().relatedness, 0.6);
    assert.ok(engine.snapshot().updatedAt > 0); // appraise 内部 tick 过一次
    // 不命中：三需求保持不动
    engine.appraise('今天天气不错');
    assert.deepEqual(engine.get(), { autonomy: 0.45, competence: 0.65, relatedness: 0.6 });
  });
  withNeeds(({ engine }) => {
    engine.appraise('没用');
    assert.equal(engine.get().competence, 0.4);
    // 连续否定：clamp 到 0 不越界
    for (let i = 0; i < 5; i++) engine.appraise('你没用');
    assert.equal(engine.get().competence, 0);
  });
});

test('tick：48h 半衰期、向基线双向回归、|Δ|<0.02 归位、幂等、halfLifeMs 可注入', () => {
  const ctx = makeNeeds();
  try {
    fs.writeFileSync(ctx.file, JSON.stringify({
      version: 1, autonomy: 0.6, competence: 0.55, relatedness: 0.5, updatedAt: T0
    }));
    const engine = createNeedsEngine({ file: ctx.file });
    engine.tick(T0 + 48 * HOUR);
    assert.equal(engine.get().relatedness, 0.6); // −0.2 偏离量减半
    assert.equal(engine.get().autonomy, 0.6);
    assert.equal(engine.get().competence, 0.55);
    engine.tick(T0 + 48 * HOUR); // 幂等
    assert.equal(engine.get().relatedness, 0.6);
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
  // 高于基线也向基线回归
  const ctx2 = makeNeeds();
  try {
    fs.writeFileSync(ctx2.file, JSON.stringify({
      version: 1, autonomy: 0.6, competence: 0.55, relatedness: 0.9, updatedAt: T0
    }));
    const engine = createNeedsEngine({ file: ctx2.file });
    engine.tick(T0 + 48 * HOUR);
    assert.equal(engine.get().relatedness, 0.8); // 0.7 + 0.2*0.5
  } finally {
    fs.rmSync(ctx2.dir, { recursive: true, force: true });
  }
  // |Δ|<0.02 直接归位 baseline
  const ctx3 = makeNeeds();
  try {
    fs.writeFileSync(ctx3.file, JSON.stringify({
      version: 1, autonomy: 0.6, competence: 0.55, relatedness: 0.69, updatedAt: T0
    }));
    const engine = createNeedsEngine({ file: ctx3.file });
    engine.tick(T0 + HOUR);
    assert.equal(engine.get().relatedness, 0.7);
  } finally {
    fs.rmSync(ctx3.dir, { recursive: true, force: true });
  }
  // halfLifeMs 可注入：24h 半衰期
  const ctx4 = makeNeeds();
  try {
    fs.writeFileSync(ctx4.file, JSON.stringify({
      version: 1, autonomy: 0.6, competence: 0.55, relatedness: 0.5, updatedAt: T0
    }));
    const engine = createNeedsEngine({ file: ctx4.file, halfLifeMs: 24 * HOUR });
    engine.tick(T0 + 24 * HOUR);
    assert.equal(engine.get().relatedness, 0.6);
  } finally {
    fs.rmSync(ctx4.dir, { recursive: true, force: true });
  }
});

test('describe：±0.2 阈值（受挫/满足各一句）、多需求连排、阈值内空串', () => {
  withNeeds(({ engine }) => {
    assert.equal(engine.describe(), '');
    engine.appraise('哦');
    engine.appraise('哦'); // relatedness 0.5，Δ=−0.2
    assert.equal(engine.describe(), '最近被晾着，有点想被叫一声');
  });
  withNeeds(({ engine }) => {
    engine.appraise('帮我查一下');
    engine.appraise('帮我查一下'); // autonomy 0.3，Δ=−0.3
    assert.equal(engine.describe(), '最近总被使唤，有点想被当回事');
  });
  withNeeds(({ engine }) => {
    engine.appraise('真棒');
    engine.appraise('真棒'); // competence 0.75，Δ=+0.2
    assert.equal(engine.describe(), '他夸你夸到点子上了，信心足了一点');
  });
  withNeeds(({ engine }) => {
    engine.appraise('没用');
    engine.appraise('没用'); // competence 0.25，Δ=−0.3
    assert.equal(engine.describe(), '最近总被说不行，有点怀疑自己了');
  });
  withNeeds(({ engine }) => {
    engine.appraise('想你了');
    engine.appraise('想你了'); // relatedness 0.9，Δ=+0.2
    assert.equal(engine.describe(), '最近总被需要，被在乎的感觉不错');
  });
  withNeeds(({ engine }) => {
    engine.appraise('帮我查一下');
    engine.appraise('帮我查一下');
    engine.appraise('真棒');
    engine.appraise('真棒');
    const text = engine.describe();
    assert.ok(text.includes('最近总被使唤，有点想被当回事'));
    assert.ok(text.includes('他夸你夸到点子上了，信心足了一点'));
    assert.ok(text.includes('，'));
  });
  // 阈值内（|Δ|<0.2）不出声
  const ctx = makeNeeds();
  try {
    fs.writeFileSync(ctx.file, JSON.stringify({
      version: 1, autonomy: 0.6, competence: 0.55, relatedness: 0.51, updatedAt: T0
    }));
    const engine = createNeedsEngine({ file: ctx.file });
    assert.equal(engine.describe(), '');
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('reset：三需求回到基线并落盘', () => {
  withNeeds(({ engine }) => {
    engine.appraise('帮我查一下');
    assert.equal(engine.get().autonomy, 0.45);
    engine.reset();
    assert.deepEqual(engine.get(), { autonomy: 0.6, competence: 0.55, relatedness: 0.7 });
    assert.equal(engine.describe(), '');
  });
});

test('持久化：appraise 后新实例读回一致，无临时文件残留', () => {
  const ctx = makeNeeds();
  try {
    ctx.engine.appraise('哦');
    ctx.engine.appraise('帮我查一下');
    assert.equal(fs.existsSync(ctx.file), true);
    const second = createNeedsEngine({ file: ctx.file });
    assert.deepEqual(second.get(), { autonomy: 0.45, competence: 0.55, relatedness: 0.6 });
    assert.deepEqual(fs.readdirSync(ctx.dir).filter((x) => x.includes('.tmp-')), []);
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('非法输入容错：null/非字符串、坏 tick 参数、坏文件、坏字段、自定义 baseline', () => {
  withNeeds(({ engine }) => {
    engine.appraise(null);
    engine.appraise(42);
    engine.tick('bad');
    engine.tick(-5);
    assert.deepEqual(engine.get(), { autonomy: 0.6, competence: 0.55, relatedness: 0.7 });
    engine.appraise('帮我查一下');
    engine.appraise('今天天气不错');
    assert.equal(engine.get().autonomy, 0.45); // 不命中不改变已有偏移
  });
  const ctx = makeNeeds();
  try {
    fs.writeFileSync(ctx.file, '{{{bad json');
    const engine = createNeedsEngine({ file: ctx.file });
    assert.deepEqual(engine.get(), { autonomy: 0.6, competence: 0.55, relatedness: 0.7 });
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
  const ctx2 = makeNeeds();
  try {
    fs.writeFileSync(ctx2.file, JSON.stringify({
      version: 1, autonomy: 'x', competence: 2, relatedness: -1, updatedAt: 'y'
    }));
    const engine = createNeedsEngine({ file: ctx2.file });
    assert.deepEqual(engine.get(), { autonomy: 0.6, competence: 1, relatedness: 0 }); // 缺失回基线、越界 clamp
  } finally {
    fs.rmSync(ctx2.dir, { recursive: true, force: true });
  }
  // 自定义 baseline：引擎与 describe 阈值都以它为准
  const ctx3 = makeNeeds();
  try {
    const engine = createNeedsEngine({
      file: ctx3.file,
      baseline: { autonomy: 0.5, competence: 0.4, relatedness: 0.6 }
    });
    assert.deepEqual(engine.get(), { autonomy: 0.5, competence: 0.4, relatedness: 0.6 });
    engine.appraise('没用');
    engine.appraise('没用');
    assert.equal(engine.get().competence, 0.1); // 0.4 − 0.3
    assert.equal(engine.describe(), '最近总被说不行，有点怀疑自己了');
  } finally {
    fs.rmSync(ctx3.dir, { recursive: true, force: true });
  }
});
