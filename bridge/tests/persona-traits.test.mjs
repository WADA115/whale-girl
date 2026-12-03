import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { TRAIT_DIMS, DEFAULT_BASELINES, MAX_DRIFT, YEAR_CAP, ANCHORS, createTraitEngine, buildTraitText, traitToBigFive } from '../src/persona/traits.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const scriptUrl = pathToFileURL(path.join(ROOT, 'scripts', 'persona-evolve.mjs')).href;

// 导入脚本本身：必须不触发主流程（守卫生效），只拿到纯函数导出。
const {
  EVOLVE_SYSTEM,
  monthKey,
  shouldEvolve,
  selectRecentEntries,
  buildEvolveUserPrompt,
  parseEvolveJson,
  validateEvidence
} = await import(scriptUrl);

const HALF_LIFE = 72 * 3600e3;

// 临时目录 + 引擎 + 可断言的 logger；用完统一清理。
function makeEngine() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'persona-traits-'));
  const file = path.join(dir, 'traits.json');
  const warns = [];
  const logger = {
    warn: (event, fields) => {
      warns.push({ event, fields });
    }
  };
  const engine = createTraitEngine({ file, logger, halfLifeMs: HALF_LIFE });
  return { engine, file, dir, warns, logger };
}

function withEngine(fn) {
  const ctx = makeEngine();
  try {
    return fn(ctx);
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
}

// ---------- traits.js ----------

test('TRAIT_DIMS 与 DEFAULT_BASELINES 按规格原样导出（六维中文）', () => {
  assert.deepEqual(TRAIT_DIMS, ['傲娇', '耐心', '温柔', '活泼', '戒备', '依恋']);
  assert.deepEqual(DEFAULT_BASELINES, {
    '傲娇': 0.75, '耐心': 0.45, '温柔': 0.5, '活泼': 0.6, '戒备': 0.55, '依恋': 0.65
  });
});

test('P0-4 新常量：MAX_DRIFT=0.04、YEAR_CAP=0.15、ANCHORS 数值锚', () => {
  assert.equal(MAX_DRIFT, 0.04);
  assert.equal(YEAR_CAP, 0.15);
  assert.deepEqual(ANCHORS, { '傲娇': 0.55, '依恋': 0.45 });
});

test('新引擎默认状态：六维 baseline==current、version 1、history 空、文件未创建', () => {
  withEngine(({ engine, file }) => {
    const state = engine.get();
    assert.equal(state.version, 1);
    assert.deepEqual(state.history, []);
    assert.equal(state.selfImageNote, '');
    assert.deepEqual(state.voiceNotes, []);
    for (const name of TRAIT_DIMS) {
      const dim = state.dims[name];
      assert.equal(dim.baseline, DEFAULT_BASELINES[name]);
      assert.equal(dim.current, DEFAULT_BASELINES[name]);
      assert.equal(dim.updatedAt, 0);
    }
    assert.equal(fs.existsSync(file), false); // 构造只读，不提前建文件
  });
});

test('push：current 偏移并 clamp 0..1、记录 lastEvent、active 命中且 delta 正确', () => {
  withEngine(({ engine, dir, warns }) => {
    engine.push('耐心', -0.3, '主人怼她');
    const state = engine.get();
    assert.equal(state.dims['耐心'].current, 0.15);
    assert.equal(state.dims['耐心'].baseline, 0.45);
    assert.equal(typeof state.dims['耐心'].lastEvent.at, 'number');
    assert.equal(state.dims['耐心'].lastEvent.delta, -0.3);
    assert.equal(state.dims['耐心'].lastEvent.reason, '主人怼她');
    assert.deepEqual(engine.active(), [{ name: '耐心', baseline: 0.45, current: 0.15, delta: -0.3 }]);
    // clamp 0
    engine.push('耐心', -10, '过量');
    assert.equal(engine.get().dims['耐心'].current, 0);
    // 未知维度：忽略并 warn，不崩
    engine.push('不存在', 0.1, '');
    assert.equal(engine.get().dims['傲娇'].current, DEFAULT_BASELINES['傲娇']);
    assert.ok(warns.some((w) => w.event.includes('push_unknown_dim')));
    // 原子写：无临时文件残留
    assert.deepEqual(fs.readdirSync(dir).filter((x) => x.includes('.tmp-')), []);
  });
});

test('tick：半衰期后 delta 减半；|Δ|<0.02 拉回基线；首次 tick 不衰减', () => {
  withEngine(({ engine }) => {
    engine.push('耐心', -0.3, '测试');
    const t1 = Date.now();
    engine.tick(t1 + HALF_LIFE);
    const act = engine.active();
    assert.equal(act.length, 1);
    assert.equal(act[0].name, '耐心');
    assert.equal(act[0].delta, -0.15);
    assert.equal(act[0].current, 0.3);
  });
  withEngine(({ engine }) => {
    engine.push('温柔', -0.01, '小情绪');
    engine.tick(Date.now() + 1000);
    assert.equal(engine.get().dims['温柔'].current, 0.5); // 直接拉回 baseline
  });
  withEngine(({ engine }) => {
    const t0 = 1_700_000_000_000;
    engine.tick(t0);
    const state = engine.get();
    for (const name of TRAIT_DIMS) {
      assert.equal(state.dims[name].updatedAt, t0);
      assert.equal(state.dims[name].current, DEFAULT_BASELINES[name]);
    }
  });
});

test('active：最多 3 个、按 |Δ| 降序、|Δ|<0.15 不进名单', () => {
  withEngine(({ engine }) => {
    engine.push('傲娇', 0.2, '');
    engine.push('依恋', 0.15, '');
    engine.push('戒备', 0.3, '');
    engine.push('活泼', -0.15, '');
    engine.push('耐心', -0.25, '');
    engine.push('温柔', 0.01, '');
    const act = engine.active();
    assert.equal(act.length, 3);
    assert.deepEqual(act.map((x) => x.name), ['戒备', '耐心', '傲娇']);
    assert.deepEqual(act.map((x) => x.delta), [0.3, -0.25, 0.2]);
  });
});

test('applyEvolution：合法 delta 生效、version+1、history 追加、current 不跳变', () => {
  withEngine(({ engine, warns }) => {
    engine.applyEvolution({
      traits: { '耐心': 0.04, '傲娇': -0.04 },
      selfImageNote: '这个月更愿意等了',
      voiceNotes: ['哼。']
    });
    const state = engine.get();
    assert.equal(state.version, 2);
    assert.equal(state.dims['耐心'].baseline, 0.49);
    assert.equal(state.dims['耐心'].current, 0.45); // current 不随 baseline 跳变
    assert.equal(state.dims['傲娇'].baseline, 0.71);
    assert.equal(state.dims['傲娇'].current, 0.75);
    assert.equal(state.selfImageNote, '这个月更愿意等了');
    assert.deepEqual(state.voiceNotes, ['哼。']);
    assert.equal(state.history.length, 1);
    const entry = state.history[0];
    assert.equal(entry.version, 2);
    assert.equal(typeof entry.at, 'number');
    assert.deepEqual(entry.traits, { '耐心': 0.04, '傲娇': -0.04 });
    assert.equal(entry.selfImageNote, '这个月更愿意等了');
    assert.deepEqual(entry.voiceNotes, ['哼。']);
    assert.deepEqual(warns, []);
  });
});

test('applyEvolution：单次 |delta|>0.04 截断到 ±0.04 并 warn（0.3 → 0.04）', () => {
  withEngine(({ engine, warns }) => {
    engine.applyEvolution({ traits: { '活泼': 0.3, '温柔': -0.3 } });
    const state = engine.get();
    assert.equal(state.dims['活泼'].baseline, 0.64); // 0.6+0.04
    assert.equal(state.dims['温柔'].baseline, 0.46); // 0.5-0.04
    assert.deepEqual(state.history[0].traits, { '活泼': 0.04, '温柔': -0.04 });
    const capped = warns.filter((w) => w.event.includes('evolution_drift_capped'));
    assert.equal(capped.length, 2);
    assert.equal(capped[0].fields.name, '活泼');
    assert.equal(capped[0].fields.original, 0.3);
    assert.equal(capped[0].fields.capped, 0.04);
  });
});

test('applyEvolution：YEAR_CAP 近 365 天累计封顶 0.15，超限截断、额度用尽后阻断', () => {
  withEngine(({ engine, warns }) => {
    // 连续四个月 +0.04：前三笔放行（累计 0.12），第四笔只放行 0.03（0.15-0.12）
    engine.applyEvolution({ traits: { '傲娇': 0.04 } });
    engine.applyEvolution({ traits: { '傲娇': 0.04 } });
    engine.applyEvolution({ traits: { '傲娇': 0.04 } });
    engine.applyEvolution({ traits: { '傲娇': 0.04 } });
    const state = engine.get();
    assert.equal(state.dims['傲娇'].baseline, 0.9); // 0.75+0.04*3+0.03
    assert.deepEqual(state.history.map((h) => h.traits['傲娇']), [0.04, 0.04, 0.04, 0.03]);
    const capped = warns.filter((w) => w.event.includes('evolution_year_capped'));
    assert.equal(capped.length, 1);
    assert.equal(capped[0].fields.name, '傲娇');
    assert.equal(capped[0].fields.original, 0.04);
    assert.equal(capped[0].fields.capped, 0.03);
    assert.equal(capped[0].fields.yearSum, 0.12);
    // 年度额度用尽：第五次整体阻断（不应用、不记 history、不升版本）
    engine.applyEvolution({ traits: { '傲娇': 0.04 } });
    const state2 = engine.get();
    assert.equal(state2.dims['傲娇'].baseline, 0.9);
    assert.equal(state2.version, state.version);
    assert.equal(state2.history.length, 4);
    assert.ok(warns.some((w) => w.event.includes('evolution_year_blocked') && w.fields.name === '傲娇'));
  });
});

test('applyEvolution：YEAR_CAP 只累计近 365 天的 history，更早漂移不计入', () => {
  const ctx = makeEngine();
  try {
    // 预写 1970 年的历史漂移（0.15）——已超出 365 天窗口，不应占用年度额度
    fs.writeFileSync(ctx.file, JSON.stringify({
      version: 2,
      dims: { '傲娇': { baseline: 0.75, current: 0.75, updatedAt: 0 } },
      history: [{ at: 1, version: 1, traits: { '耐心': 0.15 }, selfImageNote: '', voiceNotes: [] }]
    }));
    const engine = createTraitEngine({ file: ctx.file, logger: ctx.logger });
    engine.applyEvolution({ traits: { '耐心': 0.04 } });
    const state = engine.get();
    assert.equal(state.dims['耐心'].baseline, 0.49); // 0.45+0.04，未被旧记录占用额度
    assert.equal(state.history.length, 2);
    assert.ok(!ctx.warns.some((w) => w.event.includes('evolution_year_capped') || w.event.includes('evolution_year_blocked')));
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('applyEvolution：ANCHORS 数值锚——跌破锚点回弹并 warn', () => {
  const ctx = makeEngine();
  try {
    // 预置贴近锚点的基线：傲娇 0.56、依恋 0.47
    fs.writeFileSync(ctx.file, JSON.stringify({
      version: 1,
      dims: {
        '傲娇': { baseline: 0.56, current: 0.56, updatedAt: 0 },
        '依恋': { baseline: 0.47, current: 0.47, updatedAt: 0 }
      }
    }));
    const engine = createTraitEngine({ file: ctx.file, logger: ctx.logger });
    engine.applyEvolution({ traits: { '傲娇': -0.04, '依恋': -0.04 } });
    const state = engine.get();
    assert.equal(state.dims['傲娇'].baseline, 0.55); // 0.52 → 回弹 0.55
    assert.equal(state.dims['依恋'].baseline, 0.45); // 0.43 → 回弹 0.45
    const bounced = ctx.warns.filter((w) => w.event.includes('evolution_anchor_bounce'));
    assert.equal(bounced.length, 2);
    const aoJiao = bounced.find((w) => w.fields.name === '傲娇');
    const yiLian = bounced.find((w) => w.fields.name === '依恋');
    assert.equal(aoJiao.fields.before, 0.52);
    assert.equal(aoJiao.fields.anchor, 0.55);
    assert.equal(yiLian.fields.before, 0.43);
    assert.equal(yiLian.fields.anchor, 0.45);
    // history 记录实际应用的 delta（锚点回弹是应用后的兜底，不计入漂移账本）
    assert.deepEqual(state.history[0].traits, { '傲娇': -0.04, '依恋': -0.04 });
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('applyEvolution：evidence 可选透传——只记录实际应用维度的证据摘要并归一', () => {
  withEngine(({ engine }) => {
    engine.applyEvolution({
      traits: { '傲娇': 0.04, '耐心': 0.04 },
      evidence: {
        '傲娇': ['(2026-11-03) 他说我嘴硬', ' (2026-11-07) 夸我可爱 ', 42, ''],
        '耐心': '不是数组', // 非数组忽略
        '不存在': ['(2026-11-03) x'] // 未应用的维度不记录
      }
    });
    const entry = engine.get().history[0];
    assert.deepEqual(entry.traits, { '傲娇': 0.04, '耐心': 0.04 });
    assert.deepEqual(entry.evidence, {
      '傲娇': ['(2026-11-03) 他说我嘴硬', '(2026-11-07) 夸我可爱']
    });
  });
  withEngine(({ engine }) => {
    // 不带 evidence：history 条目不新增 evidence 字段
    engine.applyEvolution({ traits: { '温柔': 0.04 } });
    const entry = engine.get().history[0];
    assert.equal('evidence' in entry, false);
  });
});

test('applyEvolution：非法维度忽略并 warn；空 note/voice 不覆盖旧值', () => {
  withEngine(({ engine, warns }) => {
    engine.applyEvolution({ traits: { '温柔': 0.1 }, selfImageNote: '原note', voiceNotes: ['原voice'] });
    engine.applyEvolution({ traits: { '不存在': 0.5, '耐心': 0.05 }, selfImageNote: '', voiceNotes: [] });
    const state = engine.get();
    assert.equal(state.dims['温柔'].baseline, 0.54); // 0.1 → 截断 0.04
    assert.equal(state.dims['耐心'].baseline, 0.49); // 0.05 → 截断 0.04
    assert.equal(state.selfImageNote, '原note'); // 空 note 不覆盖
    assert.deepEqual(state.voiceNotes, ['原voice']); // 空 voiceNotes 不覆盖
    assert.equal(state.version, 3);
    assert.equal(state.history.length, 2);
    assert.deepEqual(state.history[1].traits, { '耐心': 0.04 });
    assert.ok(warns.some((w) => w.event.includes('evolution_unknown_dim') && w.fields.name === '不存在'));
  });
});

test('applyEvolution：baseline clamp 0.1..0.9；全非法演化不升版本不记 history', () => {
  // 预置贴近边界的基线（年度封顶 0.15 不影响本断言）
  const ctx = makeEngine();
  try {
    fs.writeFileSync(ctx.file, JSON.stringify({
      version: 5,
      dims: Object.fromEntries(TRAIT_DIMS.map((n) => {
        const base = n === '温柔' ? 0.16 : n === '傲娇' ? 0.86 : DEFAULT_BASELINES[n];
        return [n, { baseline: base, current: base, updatedAt: 0 }];
      }))
    }));
    const engine = createTraitEngine({ file: ctx.file, logger: ctx.logger });
    engine.applyEvolution({ traits: { '温柔': -0.04 } });
    engine.applyEvolution({ traits: { '温柔': -0.04 } });
    assert.equal(engine.get().dims['温柔'].baseline, 0.1); // 0.16-0.08=0.08 → clamp 0.1
    engine.applyEvolution({ traits: { '傲娇': 0.04 } });
    engine.applyEvolution({ traits: { '傲娇': 0.04 } });
    assert.equal(engine.get().dims['傲娇'].baseline, 0.9); // 0.86+0.08=0.94 → clamp 0.9
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
  withEngine(({ engine, warns }) => {
    engine.applyEvolution({ traits: { '不存在': 0.5 } });
    const state = engine.get();
    assert.equal(state.version, 1);
    assert.deepEqual(state.history, []);
    assert.ok(warns.length >= 1);
  });
});

test('buildTraitText：六维×正负两方向全有文案、空 active 返回空串、最多 2 行', () => {
  for (const name of TRAIT_DIMS) {
    for (const delta of [0.2, -0.2]) {
      const text = buildTraitText([{ name, baseline: 0.5, current: 0.5 + delta, delta }]);
      assert.equal(typeof text, 'string');
      assert.ok(text.length > 0, `${name} Δ=${delta} 应有文案`);
    }
  }
  assert.equal(buildTraitText([]), '');
  assert.equal(buildTraitText(null), '');
  assert.equal(buildTraitText([{ name: '傲娇', delta: 0.2 }]), '比平时更嘴硬，更想被哄');
  assert.equal(buildTraitText([{ name: '依恋', delta: -0.2 }]), '今天有点想自己待着');
  assert.equal(buildTraitText([{ name: '耐心', delta: -0.2 }]), '今天没什么耐心，容易烦');
  const three = buildTraitText([
    { name: '傲娇', delta: 0.3 },
    { name: '耐心', delta: -0.25 },
    { name: '戒备', delta: 0.2 }
  ]);
  assert.equal(three.split('\n').length, 2);
});

test('持久化：push/tick/applyEvolution 后新实例读同一文件状态一致', () => {
  const ctx = makeEngine();
  try {
    ctx.engine.push('耐心', -0.3, '测试');
    ctx.engine.applyEvolution({ traits: { '温柔': 0.1 }, selfImageNote: '变软了一点' });
    ctx.engine.tick(Date.now() + 3600e3);
    assert.equal(fs.existsSync(ctx.file), true);
    const second = createTraitEngine({ file: ctx.file });
    assert.deepEqual(second.get(), ctx.engine.get());
    assert.deepEqual(fs.readdirSync(ctx.dir).filter((x) => x.includes('.tmp-')), []);
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('加载旧/残缺文件：缺失维度与字段惰性补齐', () => {
  const ctx = makeEngine();
  try {
    fs.writeFileSync(ctx.file, JSON.stringify({
      version: 3,
      dims: { '傲娇': { baseline: 0.8, current: 0.9, updatedAt: 123 } },
      history: [{ at: 1, version: 3, traits: {}, selfImageNote: '', voiceNotes: [] }]
    }));
    const engine = createTraitEngine({ file: ctx.file });
    const state = engine.get();
    assert.equal(state.version, 3);
    assert.equal(state.dims['傲娇'].baseline, 0.8);
    assert.equal(state.dims['傲娇'].current, 0.9);
    assert.equal(state.dims['傲娇'].updatedAt, 123);
    assert.equal(state.dims['耐心'].baseline, DEFAULT_BASELINES['耐心']); // 缺维度补默认
    assert.equal(state.dims['耐心'].current, DEFAULT_BASELINES['耐心']);
    assert.equal(state.selfImageNote, '');
    assert.deepEqual(state.voiceNotes, []);
    assert.equal(state.history.length, 1);
  } finally {
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
});

// ---------- persona-evolve.mjs 纯函数 ----------

test('导入 persona-evolve.mjs 不触发主流程，纯函数可导出', () => {
  assert.equal(typeof EVOLVE_SYSTEM, 'string');
  assert.equal(typeof monthKey, 'function');
  assert.equal(typeof shouldEvolve, 'function');
  assert.equal(typeof selectRecentEntries, 'function');
  assert.equal(typeof buildEvolveUserPrompt, 'function');
  assert.equal(typeof parseEvolveJson, 'function');
  assert.equal(typeof validateEvidence, 'function');
});

test('monthKey/shouldEvolve：同月已跑过跳过，--force 或跨月执行', () => {
  assert.equal(monthKey(new Date(2026, 10, 28)), '2026-11');
  const now = new Date(2026, 10, 28, 10, 0);
  const sameMonth = new Date(2026, 10, 3, 0, 0).getTime();
  const lastMonth = new Date(2026, 9, 30, 0, 0).getTime();
  assert.equal(shouldEvolve({ lastRunAt: sameMonth, now }), false);
  assert.equal(shouldEvolve({ lastRunAt: sameMonth, now, force: true }), true);
  assert.equal(shouldEvolve({ lastRunAt: lastMonth, now }), true);
  assert.equal(shouldEvolve({ lastRunAt: null, now }), true);
  assert.equal(shouldEvolve({ lastRunAt: 'not-a-time', now }), true);
});

test('selectRecentEntries：30 天窗口 + importance≥5 + 只认 fact/event + at 降序 + 封顶', () => {
  const now = new Date(2026, 10, 28, 12, 0).getTime();
  const day = 86400e3;
  const entries = [
    { kind: 'fact', text: '太旧', at: now - 31 * day, importance: 9 },
    { kind: 'fact', text: '重要度不够', at: now - 5 * day, importance: 4 },
    { kind: 'event', text: '新事件', at: now - 1 * day, importance: 5 },
    { kind: 'fact', text: '稍早', at: now - 10 * day, importance: 7 },
    { kind: 'moment', text: '无关kind', at: now - 2 * day, importance: 8 }
  ];
  const selected = selectRecentEntries(entries, { now });
  assert.deepEqual(selected.map((e) => e.text), ['新事件', '稍早']);
  assert.deepEqual(selected.map((e) => e.at), [now - 1 * day, now - 10 * day]);
  const many = Array.from({ length: 50 }, (_, i) => ({
    kind: 'event', text: `e${i}`, at: now - i * 1000, importance: 5
  }));
  assert.equal(selectRecentEntries(many, { now, max: 10 }).length, 10);
  assert.equal(selectRecentEntries([], { now }).length, 0);
});

test('parseEvolveJson：剥围栏、截首尾大括号、类型归一、非法返回 null', () => {
  const fenced = '```json\n{"traits":{"傲娇":0.05},"selfImageNote":"更黏人了"}\n```';
  assert.deepEqual(parseEvolveJson(fenced), {
    traits: { '傲娇': 0.05 }, selfImageNote: '更黏人了', voiceNotes: [], evidence: {}
  });
  const prose = '好的，这是结果：{"traits":{"耐心":-0.1},"voiceNotes":["啧。","哼"]} 以上。';
  assert.deepEqual(parseEvolveJson(prose), {
    traits: { '耐心': -0.1 }, selfImageNote: '', voiceNotes: ['啧。', '哼'], evidence: {}
  });
  // 非数值 delta 丢弃、voiceNotes 超 3 条截断、非字符串 note 归空
  const messy = '{"traits":{"温柔":"0.1","活泼":"高","戒备":0.2},"voiceNotes":["a","b","c","d",42],"selfImageNote":123}';
  assert.deepEqual(parseEvolveJson(messy), {
    traits: { '温柔': 0.1, '戒备': 0.2 }, selfImageNote: '', voiceNotes: ['a', 'b', 'c'], evidence: {}
  });
  assert.equal(parseEvolveJson('不是 JSON'), null);
  assert.equal(parseEvolveJson('{"traits": {"傲娇": 0.05}'), null); // 缺右括号
  assert.equal(parseEvolveJson('[]'), null);
  assert.equal(parseEvolveJson(null), null);
  assert.equal(parseEvolveJson(''), null);
});

test('parseEvolveJson：evidence 归一为 {维度:[字符串]}，非数组/非法条目丢弃', () => {
  const raw = '{"traits":{"傲娇":0.04},"evidence":{"傲娇":["(2026-11-03) a"," (2026-11-07) b ",42,""],"耐心":"不是数组","活泼":[]}}';
  const parsed = parseEvolveJson(raw);
  assert.deepEqual(parsed.traits, { '傲娇': 0.04 });
  assert.deepEqual(parsed.evidence, {
    '傲娇': ['(2026-11-03) a', '(2026-11-07) b']
  });
  assert.deepEqual(parseEvolveJson('{"traits":{}}').evidence, {});
  assert.deepEqual(parseEvolveJson('{"evidence":null,"traits":{}}').evidence, {});
});

test('validateEvidence：日期真实存在+≥3 条+跨 ≥2 天 → applied；否则 dropped', () => {
  const day = 86400e3;
  const base = new Date(2026, 10, 3, 12, 0).getTime(); // 本地中午，toISOString 同日
  const entries = [
    { kind: 'fact', text: 'a', at: base, importance: 8 },
    { kind: 'fact', text: 'b', at: base + day, importance: 8 },
    { kind: 'event', text: 'c', at: base + 2 * day, importance: 7 }
  ];
  const d = (n) => new Date(base + n * day).toISOString().slice(0, 10);
  // 傲娇：3 条、跨 3 天，全部真实 → applied；耐心：只有 2 条 → dropped
  const ok = validateEvidence({
    evolution: {
      traits: { '傲娇': 0.04, '耐心': -0.04 },
      evidence: {
        '傲娇': [`(${d(0)}) 摘要a`, `(${d(1)}) 摘要b`, `(${d(2)}) 摘要c`],
        '耐心': [`(${d(0)}) x`, `(${d(1)}) y`]
      }
    },
    entries
  });
  assert.deepEqual(ok.applied, { '傲娇': 0.04 });
  assert.deepEqual(Object.keys(ok.dropped), ['耐心']);
  assert.equal(ok.dropped['耐心'].evidenceCount, 2);
  assert.equal(ok.dropped['耐心'].distinctDays, 2);
  assert.equal(ok.dropped['耐心'].reason, 'evidence_too_few');
  // 日期不存在于输入（幻觉证据）→ dropped
  const fake = validateEvidence({
    evolution: {
      traits: { '傲娇': 0.04 },
      evidence: { '傲娇': ['(1999-01-01) a', '(1999-01-02) b', '(1999-01-03) c'] }
    },
    entries
  });
  assert.deepEqual(fake.applied, {});
  assert.equal(fake.dropped['傲娇'].evidenceCount, 0);
  assert.equal(fake.dropped['傲娇'].reason, 'evidence_too_few');
  // 3 条但同一天 → 跨天不足 → dropped
  const sameDay = validateEvidence({
    evolution: {
      traits: { '傲娇': 0.04 },
      evidence: { '傲娇': [`(${d(0)}) a`, `(${d(0)}) b`, `(${d(0)}) c`] }
    },
    entries
  });
  assert.equal(sameDay.dropped['傲娇'].distinctDays, 1);
  assert.equal(sameDay.dropped['傲娇'].reason, 'days_too_few');
  // 无 evidence 的维度 → dropped；非数值 delta → bad_delta
  const none = validateEvidence({
    evolution: { traits: { '依恋': 0.04, '戒备': '高' }, evidence: {} },
    entries
  });
  assert.deepEqual(none.applied, {});
  assert.equal(none.dropped['依恋'].reason, 'evidence_too_few');
  assert.equal(none.dropped['戒备'].reason, 'bad_delta');
  // 空漂移：两边都空；证据前缀宽松匹配（日期写在句子中段也能命中）
  assert.deepEqual(validateEvidence({ evolution: { traits: {}, evidence: {} }, entries }), { applied: {}, dropped: {} });
  const loose = validateEvidence({
    evolution: {
      traits: { '活泼': 0.04 },
      evidence: { '活泼': [`记得${d(0)}那天的事`, `(${d(1)}) b`, `c，${d(2)}`] }
    },
    entries
  });
  assert.deepEqual(loose.applied, { '活泼': 0.04 });
});

test('buildEvolveUserPrompt：含六维基线、记忆（含 importance）、12 个月漂移累计、锚点、档案（截 800 字）、上版自省与 JSON 要求', () => {
  const traits = {
    version: 2,
    dims: Object.fromEntries(TRAIT_DIMS.map((n) => [
      n, { baseline: DEFAULT_BASELINES[n], current: DEFAULT_BASELINES[n] }
    ])),
    selfImageNote: '嘴硬但怕被丢下',
    voiceNotes: ['哼。'],
    history: [
      { at: Date.now() - 10 * 86400e3, version: 1, traits: { '傲娇': 0.04 }, selfImageNote: '', voiceNotes: [] }
    ]
  };
  const prompt = buildEvolveUserPrompt({
    entries: [
      { kind: 'fact', text: '主人喜欢猫', at: new Date(2026, 10, 20).getTime(), importance: 6 },
      { kind: 'event', text: '周五一起打了游戏', at: new Date(2026, 10, 25).getTime(), importance: 5 }
    ],
    traits,
    profile: 'P'.repeat(900),
    lastHistory: { at: 1, version: 1, traits: { '傲娇': 0.02 }, selfImageNote: '上个月', voiceNotes: [] }
  });
  assert.ok(prompt.includes('主人喜欢猫'));
  assert.ok(prompt.includes('周五一起打了游戏'));
  assert.ok(prompt.includes('傲娇:0.75'));
  assert.ok(prompt.includes('耐心:0.45'));
  assert.ok(prompt.includes('嘴硬但怕被丢下'));
  assert.ok(prompt.includes('P'.repeat(800)));
  assert.ok(!prompt.includes('P'.repeat(801)));
  assert.ok(prompt.includes('上个月'));
  assert.ok(prompt.includes('JSON'));
  assert.ok(prompt.includes('-0.04'));
  assert.ok(prompt.includes('80'));
  assert.ok(prompt.includes('i6')); // 记忆条目带 importance，供 evidence 挑选 ≥7
  assert.ok(prompt.includes('importance≥7'));
  assert.ok(prompt.includes('evidence'));
  assert.ok(prompt.includes('已用0.04/0.15（余0.11）')); // 近 12 个月漂移累计 + 年度余量
  assert.ok(prompt.includes('数值锚'));
  assert.ok(prompt.includes('空 traits {}'));
  // 空输入也能拼出提示词
  const empty = buildEvolveUserPrompt({});
  assert.ok(empty.includes('共 0 条'));
  assert.ok(empty.includes('JSON'));
  assert.ok(empty.includes('已用0/0.15（余0.15）'));
});

test('EVOLVE_SYSTEM 含核心约束（严格 JSON、六维、±0.04、年度 0.15、evidence、空 traits 正常、80 字、3 条）', () => {
  assert.ok(EVOLVE_SYSTEM.includes('JSON'));
  assert.ok(EVOLVE_SYSTEM.includes('傲娇'));
  assert.ok(EVOLVE_SYSTEM.includes('依恋'));
  assert.ok(EVOLVE_SYSTEM.includes('0.04'));
  assert.ok(EVOLVE_SYSTEM.includes('0.15'));
  assert.ok(EVOLVE_SYSTEM.includes('evidence'));
  assert.ok(EVOLVE_SYSTEM.includes('空 traits'));
  assert.ok(EVOLVE_SYSTEM.includes('80'));
  assert.ok(EVOLVE_SYSTEM.includes('3 条'));
  assert.ok(EVOLVE_SYSTEM.includes('鱼鱼'));
});

test('脚本 --dry 独立运行：退出码 0 且打印计划（零写入、不调模型）', async () => {
  const script = path.join(ROOT, 'scripts', 'persona-evolve.mjs');
  const child = spawn(process.execPath, [script, '--dry'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stderr.on('data', (chunk) => { err += chunk; });
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('--dry spawn 超时'));
    }, 30000);
    child.on('exit', (c) => { clearTimeout(timer); resolve(c); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
  assert.equal(code, 0, `exit=${code} stderr=${err.slice(0, 400)}`);
  assert.match(out, /dry run/);
  assert.match(out, /计划：/);
  assert.match(out, /evidence 校验预览/);
  assert.match(out, /锚点/);
});

// ---------- P2-2：traitToBigFive 六维→OCEAN 近似映射 ----------

test('traitToBigFive：默认基线 → OCEAN 数值与 confidence 固定 0.6（工程近似）', () => {
  const bf = traitToBigFive({});
  assert.deepEqual(bf, { O: 0.6, C: 0.48, E: 0.65, A: 0.25, N: 0.48, confidence: 0.6 });
  assert.deepEqual(traitToBigFive(DEFAULT_BASELINES), bf);
});

test('traitToBigFive：公式手工样例（E=活泼×0.7+傲娇×0.3、A 含傲娇减项、O/C 带常数项）', () => {
  // 只给活泼=1，其余回落默认基线：E=0.7+0.225→0.93、O=0.5+0.3→0.8
  const part = traitToBigFive({ '活泼': 1 });
  assert.equal(part.E, 0.93);
  assert.equal(part.O, 0.8);
  assert.equal(part.A, 0.25);
  assert.equal(part.N, 0.48);
  assert.equal(part.C, 0.48);
  // 全 0：O/C 仍有常数项 0.3/0.25，其余为 0
  const zero = traitToBigFive({ '傲娇': 0, '耐心': 0, '温柔': 0, '活泼': 0, '戒备': 0, '依恋': 0 });
  assert.deepEqual(zero, { O: 0.3, C: 0.25, E: 0, A: 0, N: 0, confidence: 0.6 });
});

test('traitToBigFive：输出全部 round2 且 clamp 0..1（含 A 减项跌破 0、E/O 溢出 1）', () => {
  const extreme = traitToBigFive({ '傲娇': 1, '耐心': 0, '温柔': 0, '活泼': 1.5, '戒备': 1 });
  assert.deepEqual(extreme, { O: 1, C: 0.25, E: 1, A: 0, N: 0.8, confidence: 0.6 });
  for (const key of ['O', 'C', 'E', 'A', 'N', 'confidence']) {
    const value = extreme[key];
    assert.ok(value >= 0 && value <= 1, `${key}=${value} 越界`);
    assert.ok(Math.abs(value * 100 - Math.round(value * 100)) < 1e-9, `${key}=${value} 未 round2`);
  }
});

test('traitToBigFive：未知维度忽略、非法输入整体回落默认基线不抛错', () => {
  // 未知维度不参与任何映射：给「不存在」=1 输出与默认基线完全一致
  assert.deepEqual(traitToBigFive({ '不存在': 1 }), traitToBigFive({}));
  // 非数值维度值回落该维默认基线
  assert.deepEqual(traitToBigFive({ '活泼': '高' }), traitToBigFive({}));
  // 非对象输入（null/字符串/数组）容错为默认基线
  for (const bad of [null, 'x', 42, [0.1, 0.2]]) {
    assert.deepEqual(traitToBigFive(bad), traitToBigFive({}));
  }
});
