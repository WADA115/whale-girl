// persona-mood 批次测试：情绪引擎（PAD 状态机，P0-1/P0-2/P0-3/P0-6 + P1-1/P1-2 升级版）+ 态度存储。
// 只依赖 node:test/node:assert 与本地临时文件，不碰网络、不碰 ollama。
// 覆盖：原有 12 条行为契约（怼她→angry、道歉回升、冷落、label 判定顺序、
// buildMoodText 各分支与 calm 空串、appraiseDelta 定向判定、tick 幂等、持久化双引擎一致、
// kind 预设、reset、attitude 语义）+ 新增：半衰期分化、traitModulation、夸赞两类增量、
// reason 透出与无 reason 回退、importance 反刍耦合、旧格式迁移、分量上限合并；
// P1-1：OCC-lite 六类目（增量/kind/reason）、吃醋依恋调制、attribution 标注；
// P1-2：dominance 基线随傲娇、事件增量、6h 半衰期衰减、v3 迁移、get 透出、双引擎一致。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMoodEngine, buildMoodText, appraiseDelta, traitModulation } from '../src/persona/mood.js';
import { createAttitudeStore, detectAttitude } from '../src/persona/attitude.js';
import { atomicWriteJson } from '../src/runtime/atomic.js';

const HALF_VALENCE = 4 * 3600e3;   // legacy 迁移分量：valence 半衰期 4 小时（旧曲线）
const HALF_AROUSAL = 1.5 * 3600e3; // legacy 迁移分量：arousal 半衰期 1.5 小时（旧曲线）
const NOW = 1_800_000_000_000;     // 固定基准时间，保证衰减可精确断言

function makeTmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'persona-mood-'));
}

test('appraise 怼她 → angry；道歉 → valence 回升', () => {
  const dir = makeTmp();
  try {
    const engine = createMoodEngine({ file: path.join(dir, 'mood.json') });
    engine.appraise({ text: '你烦不烦' });
    let got = engine.get();
    assert.equal(got.label, 'angry');
    assert.equal(got.valence, -0.45);
    assert.equal(got.arousal, 0.75); // 基线 0.25 + 0.5
    assert.equal(got.intensity, 0.75);
    engine.appraise({ text: '对不起，我错了' });
    got = engine.get();
    assert.equal(got.valence, -0.2); // −0.45 + 0.25
    assert.ok(got.valence > -0.45, '道歉后 valence 应回升');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('appraise 冷落折算：5 小时 −0.1，15 小时封顶 −0.3', () => {
  const dir = makeTmp();
  try {
    const file = path.join(dir, 'mood.json');
    const engine = createMoodEngine({ file });
    engine.appraise({ hourGap: 5 });
    let got = engine.get();
    assert.ok(got.valence < 0, '冷落后 valence 应为负');
    assert.ok(got.valence <= -0.1, '5 小时冷落应至少 −0.1');
    assert.equal(got.valence, -0.1);
    engine.reset();
    engine.appraise({ hourGap: 15 });
    got = engine.get();
    assert.ok(got.valence <= -0.3);
    assert.equal(got.valence, -0.3);
    engine.reset();
    engine.appraise({ hourGap: 40 });
    assert.equal(engine.get().valence, -0.3); // 超过 15 小时封顶
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('tick 按半衰期指数衰减（旧格式迁移分量走旧曲线），残量小于分量阈值即丢弃', () => {
  const dir = makeTmp();
  try {
    // valence：4 小时前注入 0.8，过 4 小时（一个半衰期）≈ 0.4
    const fileV = path.join(dir, 'valence.json');
    atomicWriteJson(fileV, { valence: 0.8, arousal: 0.25, updatedAt: NOW - HALF_VALENCE });
    const engineV = createMoodEngine({ file: fileV });
    engineV.tick(NOW);
    assert.equal(engineV.get().valence, 0.4);
    engineV.tick(NOW + HALF_VALENCE);
    assert.equal(engineV.get().valence, 0.2);
    // arousal：1.5 小时前注入 0.75，过 1.5 小时（一个半衰期）→ 0.25 + 0.5×0.5 = 0.5
    const fileA = path.join(dir, 'arousal.json');
    atomicWriteJson(fileA, { valence: 0, arousal: 0.75, updatedAt: NOW - HALF_AROUSAL });
    const engineA = createMoodEngine({ file: fileA });
    engineA.tick(NOW);
    assert.equal(engineA.get().arousal, 0.5);
    // 分量耗尽丢弃：0.019 过一个半衰期剩 0.0095 < 0.01 → 归零
    const fileT = path.join(dir, 'tiny.json');
    atomicWriteJson(fileT, { valence: 0.019, arousal: 0.25, updatedAt: NOW - HALF_VALENCE });
    const engineT = createMoodEngine({ file: fileT });
    engineT.tick(NOW);
    assert.equal(engineT.get().valence, 0);
    // 高于阈值的残量不再像旧版在 |v|<0.05 时强行归零：0.049 → 0.02 保留
    const fileK = path.join(dir, 'keep.json');
    atomicWriteJson(fileK, { valence: 0.049, arousal: 0.25, updatedAt: NOW - HALF_VALENCE });
    const engineK = createMoodEngine({ file: fileK });
    engineK.tick(NOW);
    assert.equal(engineK.get().valence, 0.02);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('label 判定顺序与规格 §4.1 一致', () => {
  const dir = makeTmp();
  try {
    const cases = [
      // [valence, arousal, 期望 label, 命中规则]
      [-0.45, 0.75, 'angry', '1. v≤−0.3 且 a≥0.55'],
      [-0.35, 0.2, 'sad', '2. v≤−0.3'],
      [0.35, 0.6, 'affection', '3. v≥0.3 且 a≥0.55'],
      [0.35, 0.3, 'calm', '4. v≥0.3'],
      [0.1, 0.8, 'anxious', '5. a≥0.7'],
      [0.1, 0.5, 'calm', '6. 兜底']
    ];
    cases.forEach(([valence, arousal, expected, why], index) => {
      const file = path.join(dir, `case-${index}.json`);
      atomicWriteJson(file, { valence, arousal, updatedAt: NOW });
      const engine = createMoodEngine({ file });
      const got = engine.get();
      assert.equal(got.label, expected, `v=${valence}, a=${arousal} 应命中「${why}」`);
      assert.equal(got.intensity, arousal, 'intensity 即 arousal 的 clamp+round2');
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildMoodText 各分支文案与空串省 token（无 reason 退回旧文案）', () => {
  assert.equal(buildMoodText(null), '');
  assert.equal(buildMoodText({ label: 'calm', valence: 0.1 }), '');
  assert.equal(buildMoodText({ label: 'calm', valence: -0.2 }), '');
  assert.equal(buildMoodText({ label: 'calm', valence: 0.3 }), '心情不错');
  assert.equal(buildMoodText({ label: 'calm', valence: 0.3, lastReason: '他道歉了' }), '心情不错'); // calm 不两段式
  assert.equal(buildMoodText({ label: 'angry', valence: -0.7 }), '在生气，先别来哄');
  assert.equal(buildMoodText({ label: 'angry', valence: -0.4 }), '还有点不高兴，不想把话说圆');
  assert.equal(buildMoodText({ label: 'sad', valence: -0.5 }), '情绪有点低，不太想说话');
  assert.equal(buildMoodText({ label: 'affection', valence: 0.4 }), '心情不错，有点想黏人');
  assert.equal(buildMoodText({ label: 'anxious', valence: 0 }), '有点不安，坐不住');
});

test('mood 持久化：第二个引擎读同一文件状态一致', () => {
  const dir = makeTmp();
  try {
    const file = path.join(dir, 'mood.json');
    const first = createMoodEngine({ file });
    first.appraise({ text: '贴贴' });
    const expected = first.get();
    const second = createMoodEngine({ file });
    const actual = second.get();
    assert.equal(actual.label, expected.label);
    assert.equal(actual.valence, expected.valence);
    assert.equal(actual.arousal, expected.arousal);
    assert.equal(actual.intensity, expected.intensity);
    assert.equal(actual.updatedAt, expected.updatedAt);
    assert.equal(actual.lastReason, expected.lastReason);
    assert.equal(actual.label, 'calm');
    assert.equal(actual.valence, 0.2);   // P0-6：泛夸 +0.2（旧版 0.35）
    assert.equal(actual.arousal, 0.35);  // 0.25 + 0.1
    assert.equal(actual.lastReason, '他夸你了（泛泛的）');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('appraiseDelta 纯函数：各文本规则与定向判定', () => {
  assert.deepEqual(appraiseDelta('你烦不烦'), { valence: -0.45, arousal: 0.5 });
  assert.deepEqual(appraiseDelta('对不起'), { valence: 0.25, arousal: 0 });
  // P0-6：夸赞拆两类
  assert.deepEqual(appraiseDelta('贴贴'), { valence: 0.2, arousal: 0.1 });
  assert.deepEqual(appraiseDelta('你好可爱'), { valence: 0.2, arousal: 0.1 });
  assert.deepEqual(appraiseDelta('真棒'), { valence: 0.4, arousal: 0.15 });
  assert.deepEqual(appraiseDelta('这次接得漂亮'), { valence: 0.4, arousal: 0.15 });
  assert.deepEqual(appraiseDelta('帮大忙了'), { valence: 0.4, arousal: 0.15 });
  assert.deepEqual(appraiseDelta('今天好累'), { valence: -0.2, arousal: -0.1 });
  assert.deepEqual(appraiseDelta('我有点担心'), { valence: 0, arousal: 0.3 });
  assert.equal(appraiseDelta(''), null);
  assert.equal(appraiseDelta('今天天气不错'), null);
  assert.equal(appraiseDelta('我有点烦'), null);      // 非定向不算
  assert.equal(appraiseDelta('页面滚动不了'), null);  // “滚”后接“动”不算
});

test('appraise kind 预设直接套用增量，reset 回基线', () => {
  const dir = makeTmp();
  try {
    const engine = createMoodEngine({ file: path.join(dir, 'mood.json') });
    engine.appraise({ kind: 'jab' });
    assert.equal(engine.get().label, 'angry');
    engine.reset();
    const base = engine.get();
    assert.equal(base.valence, 0);
    assert.equal(base.arousal, 0.25);
    assert.equal(base.label, 'calm');
    assert.equal(base.lastReason, '');
    engine.appraise({ kind: 'praise' }); // 预设按泛夸计（P0-6）
    const got = engine.get();
    assert.equal(got.valence, 0.2);
    assert.equal(got.arousal, 0.35);
    assert.equal(got.lastReason, '他夸你了（泛泛的）');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('tick 幂等：同一 now 多次调用状态不变', () => {
  const dir = makeTmp();
  try {
    const file = path.join(dir, 'mood.json');
    atomicWriteJson(file, { valence: 0.8, arousal: 0.25, updatedAt: NOW - HALF_VALENCE });
    const engine = createMoodEngine({ file });
    engine.tick(NOW);
    const once = engine.snapshot();
    engine.tick(NOW);
    assert.deepEqual(engine.snapshot(), once);
    engine.tick(NOW + HALF_VALENCE);
    const twice = engine.snapshot();
    engine.tick(NOW + HALF_VALENCE);
    assert.deepEqual(engine.snapshot(), twice);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('attitude store：set/get 命中、过期删除、clear、snapshot', () => {
  const dir = makeTmp();
  try {
    const store = createAttitudeStore({ file: path.join(dir, 'attitude.json') });
    const until = Date.now() + 3600e3;
    store.set('u1', { until, note: '还有点不高兴，不想把话说圆' });
    assert.deepEqual(store.get('u1'), { until, note: '还有点不高兴，不想把话说圆' });
    // 已过期：get 返回 null 并删除；snapshot 剔除
    store.set('u2', { until: 1, note: '旧' });
    assert.equal(store.get('u2'), null);
    const snap = store.snapshot();
    assert.ok('u1' in snap);
    assert.ok(!('u2' in snap));
    // clear
    store.clear('u1');
    assert.equal(store.get('u1'), null);
    assert.deepEqual(store.snapshot(), {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('attitude 持久化：第二个 store 读同一文件命中', () => {
  const dir = makeTmp();
  try {
    const file = path.join(dir, 'attitude.json');
    const until = Date.now() + 3600e3;
    const first = createAttitudeStore({ file });
    first.set('k', { until, note: '他道歉了，气消了一点，但还没完全过去' });
    const second = createAttitudeStore({ file });
    assert.deepEqual(second.get('k'), { until, note: '他道歉了，气消了一点，但还没完全过去' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('detectAttitude：定向 jab 分级（重词 heavy / 轻顶 light）/ 非定向不算 / apology（note 带因果）', () => {
  assert.deepEqual(detectAttitude('你烦不烦'), {
    kind: 'jab', tier: 'heavy', untilMs: 2 * 60e3, note: '被重话砸了一下，先不热脸贴冷屁股'
  });
  assert.deepEqual(detectAttitude('闭嘴'), {
    kind: 'jab', tier: 'heavy', untilMs: 2 * 60e3, note: '被重话砸了一下，先不热脸贴冷屁股'
  });
  assert.equal(detectAttitude('我有点烦'), null);
  assert.equal(detectAttitude('这个功能有点烦'), null);
  assert.equal(detectAttitude('页面滚动不了'), null);
  assert.deepEqual(detectAttitude('对不起'), {
    kind: 'apology', untilMs: 25e3, note: '他道歉了，气消了一点，但还没完全过去'
  });
  assert.equal(detectAttitude('今天天气不错'), null);
  // P2 扩词 + 分级：新增轻词命中 light；你谁啊 属重词命中 heavy
  assert.deepEqual(detectAttitude('要你管'), {
    kind: 'jab', tier: 'light', untilMs: 2 * 60e3, note: '被顶了一句，想反呛但其实是有点在意'
  });
  assert.deepEqual(detectAttitude('跟你没关系'), {
    kind: 'jab', tier: 'light', untilMs: 2 * 60e3, note: '被顶了一句，想反呛但其实是有点在意'
  });
  assert.deepEqual(detectAttitude('你谁啊'), {
    kind: 'jab', tier: 'heavy', untilMs: 2 * 60e3, note: '被重话砸了一下，先不热脸贴冷屁股'
  });
});

// ---- 以下为 P0 升级新增断言 ----

test('P0-2 半衰期分化：emo 4h 后残量 >0.5，fear 1.5h 后残量 <0.2', () => {
  const dir = makeTmp();
  try {
    // emo 半衰期 12h：4 小时后残量 = 2^(−4/12) ≈ 0.79（>0.5）
    const fileEmo = path.join(dir, 'emo.json');
    atomicWriteJson(fileEmo, {
      version: 2,
      baseline: { valence: 0, arousal: 0.25 },
      components: [{ dv: -0.2, da: -0.1, kind: 'emo', t: NOW - 4 * 3600e3, halfLifeMs: 12 * 3600e3, reason: '', rumination: false }],
      valence: -0.2, arousal: 0.15, updatedAt: NOW - 4 * 3600e3
    });
    const emo = createMoodEngine({ file: fileEmo });
    emo.tick(NOW);
    assert.equal(emo.get().valence, -0.16); // −0.2 × 0.7937 → round2
    assert.ok(Math.abs(emo.get().valence) > 0.5 * 0.2, 'emo 4h 后残量应 > 50%（旧 4h 半衰期会只剩 50%）');
    // fear 半衰期 45min：1.5h = 两个半衰期，arousal 残量 = 0.3 × 0.25 = 0.075（<0.2）
    const fileFear = path.join(dir, 'fear.json');
    atomicWriteJson(fileFear, {
      version: 2,
      baseline: { valence: 0, arousal: 0.25 },
      components: [{ dv: 0, da: 0.3, kind: 'fear', t: NOW - 1.5 * 3600e3, halfLifeMs: 45 * 60e3, reason: '', rumination: false }],
      valence: 0, arousal: 0.55, updatedAt: NOW - 1.5 * 3600e3
    });
    const fear = createMoodEngine({ file: fileFear });
    fear.tick(NOW);
    assert.ok(Math.abs(fear.get().arousal - 0.33) < 0.005, 'fear 1.5h 后 arousal 应 ≈ 0.25 + 0.075');
    assert.ok(fear.get().arousal - 0.25 < 0.2, 'fear 1.5h 后 arousal 增量残量应 < 0.2');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P0-3 traitModulation：高/低依恋 jab 增量差、clamp、未命中=1', () => {
  const hi = { dims: { 依恋: { baseline: 0.9, current: 0.9 } } };
  const lo = { dims: { 依恋: { baseline: 0.1, current: 0.1 } } };
  assert.equal(traitModulation(hi, 'jab').gain, 1.25); // 0.8 + 0.5×0.9
  assert.equal(traitModulation(lo, 'jab').gain, 0.85); // 0.8 + 0.5×0.1
  assert.ok(traitModulation(hi, 'jab').gain > traitModulation(lo, 'jab').gain, '依恋越高 jab 伤害越大');
  // getTraits 缺失/非法 → 系数 1，行为不变
  assert.deepEqual(traitModulation(null, 'jab'), { gain: 1, halfLife: 1 });
  assert.deepEqual(traitModulation({}, 'jab'), { gain: 1, halfLife: 1 });
  assert.deepEqual(traitModulation({ dims: {} }, 'fear'), { gain: 1, halfLife: 1 }); // fear 无谓词
  assert.deepEqual(traitModulation({ dims: { 傲娇: { baseline: 0.9 } } }, 'jab'), { gain: 1, halfLife: 1 }); // 傲娇不调制数值
  // 戒备↑：jab 恢复半衰期变长、praise 收益下降；温柔↑：emo 增量放大
  assert.ok(traitModulation({ dims: { 戒备: { baseline: 0.9 } } }, 'jab').halfLife > 1);
  assert.ok(traitModulation({ dims: { 戒备: { baseline: 0.9 } } }, 'praise').gain < 1);
  assert.ok(traitModulation({ dims: { 温柔: { baseline: 0.9 } } }, 'emo').gain > 1);
  // 组合后 clamp [0.6, 1.6]
  const praise = traitModulation({ dims: { 依恋: { baseline: 1 }, 戒备: { baseline: 0 }, 活泼: { baseline: 1 } } }, 'praise');
  assert.equal(praise.gain, 1.6); // 1.3×1.3×1.3 = 2.197 → clamp 1.6
  const jab = traitModulation({ dims: { 依恋: { baseline: 1 }, 耐心: { baseline: 1 }, 戒备: { baseline: 1 } } }, 'jab');
  assert.ok(jab.gain >= 0.6 && jab.gain <= 1.6 && jab.halfLife >= 0.6 && jab.halfLife <= 1.6);
});

test('P0-6 夸赞两类增量 + 自我验证过滤（傲娇/戒备 baseline）', () => {
  const dir = makeTmp();
  try {
    const engine = createMoodEngine({ file: path.join(dir, 'mood.json') });
    engine.appraise({ text: '你好可爱' }); // 泛夸：+0.2 / +0.1
    let got = engine.get();
    assert.equal(got.valence, 0.2);
    assert.equal(got.arousal, 0.35);
    engine.reset();
    engine.appraise({ text: '这次接得漂亮' }); // 具体夸：+0.4 / +0.15
    got = engine.get();
    assert.equal(got.valence, 0.4);
    assert.equal(got.arousal, 0.4);
    assert.ok(got.valence > 0.2, '具体夸增量应高于泛夸');
    // 自我验证：傲娇 0.8（≥0.6）打 7 折 × 戒备 0.8（≥0.7）打 5 折，叠乘过滤泛夸
    const guarded = createMoodEngine({
      file: path.join(dir, 'guarded.json'),
      getTraits: () => ({ dims: { 傲娇: { baseline: 0.8 }, 戒备: { baseline: 0.8 }, 依恋: { baseline: 0.1 } } })
    });
    guarded.appraise({ text: '你好可爱' });
    const g = guarded.get();
    // gain = 依恋(0.85)×戒备(0.9) × 自我验证(0.7×0.5) ≈ 0.268 → dv ≈ 0.054
    assert.ok(g.valence > 0 && g.valence < 0.2, '高傲娇+高戒备下泛夸收益被过滤');
    // 具体夸不吃自我验证过滤
    const specific = createMoodEngine({
      file: path.join(dir, 'specific.json'),
      getTraits: () => ({ dims: { 傲娇: { baseline: 0.8 }, 戒备: { baseline: 0.8 }, 依恋: { baseline: 0.1 } } })
    });
    specific.appraise({ text: '这次接得漂亮' });
    const s = specific.get();
    // gain = 0.85×0.9 = 0.765 → dv = 0.4×0.765 = 0.306
    assert.ok(Math.abs(s.valence - 0.31) < 0.01, '具体夸不受自我验证过滤');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P0-1 reason 透出、两段式文案、衰减过阈值失效、无 reason 回退', () => {
  const dir = makeTmp();
  try {
    const engine = createMoodEngine({ file: path.join(dir, 'mood.json') });
    engine.appraise({ text: '你烦不烦' });
    let got = engine.get();
    assert.equal(got.lastReason, '他怼你了');
    assert.ok(got.lastReasonAt > 0, 'lastReasonAt 应为事件时间戳');
    assert.equal(got.rumination, '');
    const text = buildMoodText(got);
    assert.equal(text, '因为他怼你了，所以还有点不高兴，不想把话说圆（语气：话会短、会顶人，别哄过头）');
    assert.ok(text.length <= 40, '两段式文案总长 ≤40 字');
    // reason 绑定触发它的分量：jab 半衰期 2h，约 3.5h（残量 <30%）后 reason 一并失效
    engine.tick(Date.now() + 4 * 3600e3);
    got = engine.get();
    assert.equal(got.lastReason, '', '分量衰减过阈值后 reason 应失效');
    assert.equal(got.lastReasonAt, 0);
    // 无 reason 退回旧文案（旧 mood.json/无因果输入兼容）
    assert.equal(buildMoodText({ label: 'sad', valence: -0.5 }), '情绪有点低，不太想说话');
    assert.equal(buildMoodText({ label: 'sad', valence: -0.5, lastReason: '他说自己好累' }),
      '因为他说自己好累，所以情绪有点低，不太想说话（语气：话少，被哄会慢慢软）');
    // 语气指令各分支 + 长度上限（16 字 reason + 最长状态句仍 ≤40）
    const longest = buildMoodText({ label: 'angry', valence: -0.4, lastReason: '1234567890123456' });
    assert.ok(longest.length <= 40, `长 reason 也应截断到 ≤40（实际 ${longest.length}）`);
    // 反刍追加：负面情绪且总长装得下才加（anxious 例正好 40 字）
    const ruminating = buildMoodText({ label: 'anxious', valence: 0, lastReason: '他说自己害怕', rumination: '她还在想那件事' });
    assert.equal(ruminating, '因为他说自己害怕，所以有点不安，坐不住（语气：坐不住，别装镇定），她还在想那件事');
    assert.ok(ruminating.length <= 40);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P0-2 importance：高重要性负事件半衰期延长 + rumination 标记透出', () => {
  const dir = makeTmp();
  try {
    const a = createMoodEngine({ file: path.join(dir, 'a.json') });
    a.appraise({ text: '你烦不烦', importance: 9 }); // 半衰期 ×(1 + 0.3×4/5) = ×1.24
    const b = createMoodEngine({ file: path.join(dir, 'b.json') });
    b.appraise({ text: '你烦不烦' }); // importance 缺省 5 → 系数 1
    assert.equal(a.get().rumination, '她还在想那件事');
    assert.equal(b.get().rumination, '');
    const later = Date.now() + 2.2 * 3600e3;
    a.tick(later);
    b.tick(later);
    assert.ok(a.get().valence < b.get().valence, '高 importance 负事件衰减更慢（更接近原负值，反刍耦合）');
    // 分量耗尽后 rumination 随之消失
    a.tick(later + 24 * 3600e3);
    assert.equal(a.get().rumination, '');
    assert.equal(a.get().lastReason, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P0-2 旧格式迁移：单值读入包装成分量继续工作，写回 version 3', () => {
  const dir = makeTmp();
  try {
    const file = path.join(dir, 'legacy.json');
    atomicWriteJson(file, { valence: 0.4, arousal: 0.5, updatedAt: NOW });
    const engine = createMoodEngine({ file });
    let got = engine.get();
    assert.equal(got.valence, 0.4);
    assert.equal(got.arousal, 0.5);
    engine.tick(NOW + 4 * 3600e3);
    assert.equal(engine.get().valence, 0.2); // legacy valence 分量走旧 4h 曲线
    // 落盘已是 v3 分量格式（P1-2：旧单值文件迁移时 dominance 一并以基线起步）
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.version, 3);
    assert.equal(saved.dominance, 0.45);
    assert.ok(Array.isArray(saved.components) && saved.components.length > 0, '旧格式应迁移为分量数组');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P0-2 分量上限 16：超限合并最老两条', () => {
  const dir = makeTmp();
  try {
    const file = path.join(dir, 'cap.json');
    const engine = createMoodEngine({ file });
    for (let i = 0; i < 20; i++) engine.appraise({ hourGap: 1 });
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.components.length, 16, '20 次冷落应合并到 16 条分量');
    // 合并按量加权平均（研究文档规定）：每次超限把最老两条折成一条均值，
    // 20 次 −0.02 里 4 次合并各折掉 0.02 → 总量 −0.4 + 0.08 = −0.32
    assert.equal(engine.get().valence, -0.32);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- 以下为 P1-1 / P1-2 新增断言 ----

test('P1-1 OCC-lite 六类目：增量（appraiseDelta）各一断言', () => {
  // 被当工具：使唤腔
  assert.deepEqual(appraiseDelta('帮我查一下明天的天气'), { valence: -0.3, arousal: 0.2 });
  // 被否定：定向她
  assert.deepEqual(appraiseDelta('你真没用'), { valence: -0.35, arousal: 0.25 });
  // 吃醋：他夸别的 AI（须抢在夸赞的“厉害”之前）
  assert.deepEqual(appraiseDelta('还是ChatGPT好用'), { valence: -0.25, arousal: 0.1 });
  assert.deepEqual(appraiseDelta('ChatGPT真厉害'), { valence: -0.25, arousal: 0.1 });
  // 被记得：他提起她说过的话
  assert.deepEqual(appraiseDelta('你上次说过你喜欢这首歌'), { valence: 0.3, arousal: 0.1 });
  // 惊喜：久别重逢/突然的关心（想你了已从泛夸划归惊喜）
  assert.deepEqual(appraiseDelta('好久不见，想你了'), { valence: 0.4, arousal: 0.3 });
  // 比烂：拿她跟别的 AI 比
  assert.deepEqual(appraiseDelta('你不如ChatGPT'), { valence: -0.35, arousal: 0.2 });
  assert.deepEqual(appraiseDelta('别的AI比你强'), { valence: -0.35, arousal: 0.2 });
  // 定向性：夸她本人不走吃醋/比烂
  assert.deepEqual(appraiseDelta('你真厉害'), { valence: 0.4, arousal: 0.15 }); // 具体夸
  assert.deepEqual(appraiseDelta('还是你好用'), null); // 夸她好用，不误判吃醋
});

test('P1-1 OCC-lite 六类目：kind/reason 各一断言', () => {
  const dir = makeTmp();
  try {
    const cases = [
      ['帮我查一下', '被当工具使唤了'],
      ['你真没用', '被说没用了'],
      ['还是ChatGPT好用', '他夸别人了'],
      ['你上次说过你喜欢这首歌', '他记得你说过的话'],
      ['好久不见，想你了', '突然的惊喜'],
      ['你不如ChatGPT', '拿我跟别的 AI 比']
    ];
    cases.forEach(([text, reason], i) => {
      const engine = createMoodEngine({ file: path.join(dir, `occ-${i}.json`) });
      engine.appraise({ text });
      assert.equal(engine.get().lastReason, reason, text);
    });
    // 半衰期并入 KIND_HALF_LIFE_MS：落盘分量带各自 kind 的半衰期
    const t = createMoodEngine({ file: path.join(dir, 'tooled.json') });
    t.appraise({ text: '帮我查一下' });
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'tooled.json'), 'utf8'));
    const tooled = saved.components.find((c) => c.kind === 'tooled');
    assert.equal(tooled.halfLifeMs, 3 * 3600e3, 'tooled 半衰期 3h');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-1 吃醋依恋调制：依恋越高 jealous 越伤', () => {
  const hi = { dims: { 依恋: { baseline: 0.9, current: 0.9 } } };
  const lo = { dims: { 依恋: { baseline: 0.1, current: 0.1 } } };
  assert.equal(traitModulation(hi, 'jealous').gain, 1.25); // 0.8 + 0.5×0.9
  assert.equal(traitModulation(lo, 'jealous').gain, 0.85); // 0.8 + 0.5×0.1
  assert.ok(traitModulation(hi, 'jealous').gain > traitModulation(lo, 'jealous').gain, '依恋越高越吃醋');
  assert.deepEqual(traitModulation(null, 'jealous'), { gain: 1, halfLife: 1 }); // 无 traits 系数 1
  // 引擎端：高依恋吃醋 valence ≈ −0.25×1.25 = −0.31
  const dir = makeTmp();
  try {
    const engine = createMoodEngine({
      file: path.join(dir, 'j.json'),
      getTraits: () => ({ dims: { 依恋: { baseline: 0.9 } } })
    });
    engine.appraise({ text: '还是ChatGPT好用' });
    assert.equal(engine.get().valence, -0.31);
    assert.equal(engine.get().lastReason, '他夸别人了');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-1 attribution 标注：分量带 other（self 留 P2-2），旧 v2 分量读入补 other', () => {
  const dir = makeTmp();
  try {
    const file = path.join(dir, 'mood.json');
    const engine = createMoodEngine({ file });
    engine.appraise({ text: '你烦不烦' }); // 既有类目默认 other
    engine.appraise({ text: '帮我查一下' }); // OCC-lite 类目 other（他引起的事件）
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.version, 3);
    const byKind = Object.fromEntries(saved.components.map((c) => [c.kind, c.attribution]));
    assert.equal(byKind.jab, 'other', '既有类目默认 other');
    assert.equal(byKind.tooled, 'other', 'OCC-lite 类目 other');
    // 旧 v2 分量（无 attribution）读入后补齐 other
    const fileV2 = path.join(dir, 'v2.json');
    atomicWriteJson(fileV2, {
      version: 2,
      baseline: { valence: 0, arousal: 0.25 },
      components: [{ dv: -0.3, da: 0.2, kind: 'tooled', t: NOW - 3600e3, halfLifeMs: 3 * 3600e3, reason: '被当工具使唤了', rumination: false }],
      valence: -0.3, arousal: 0.45, updatedAt: NOW - 3600e3
    });
    const engineV2 = createMoodEngine({ file: fileV2 });
    const savedV2 = JSON.parse(fs.readFileSync(fileV2, 'utf8'));
    assert.equal(savedV2.version, 3);
    assert.equal(savedV2.components[0].attribution, 'other');
    assert.equal(engineV2.get().valence, -0.3, '迁移不改 valence');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-2 dominance 事件增量与基线：jab +0.15 / apology −0.15 / tooled +0.2 / praise −0.2 / soft −0.15', () => {
  const dir = makeTmp();
  try {
    const engine = createMoodEngine({
      file: path.join(dir, 'd.json'),
      getTraits: () => ({ dims: { 傲娇: { baseline: 0.75 } } }) // 基线 = 0.35 + 0.4×0.25 = 0.45
    });
    assert.equal(engine.get().dominance, 0.45, '傲娇 0.75 → dominance 基线 0.45');
    engine.appraise({ text: '你烦不烦' });
    assert.equal(engine.get().dominance, 0.6, '被挑衅/嘴硬 +0.15');
    engine.appraise({ text: '对不起' });
    assert.equal(engine.get().dominance, 0.45, '道歉服软 −0.15');
    engine.appraise({ text: '帮我查一下' });
    assert.equal(engine.get().dominance, 0.65, '被当工具顶回去 +0.2');
    engine.appraise({ text: '你不如ChatGPT' });
    assert.equal(engine.get().dominance, 0.85, '比烂顶回去 +0.2');
    engine.reset();
    assert.equal(engine.get().dominance, 0.45, 'reset 回基线');
    engine.appraise({ text: '贴贴' });
    assert.equal(engine.get().dominance, 0.25, '贴贴/撒娇 −0.2');
    // soft 预设：只动 dominance，不动 valence/arousal
    engine.reset();
    engine.appraise({ kind: 'soft' });
    const soft = engine.get();
    assert.equal(soft.dominance, 0.3);
    assert.equal(soft.valence, 0);
    assert.equal(soft.arousal, 0.25);
    // 傲娇 0.9 → 0.35 + 0.4×0.4 = 0.51；getTraits 缺失 → 默认 0.45
    const tsun09 = createMoodEngine({ file: path.join(dir, 't9.json'), getTraits: () => ({ dims: { 傲娇: { baseline: 0.9 } } }) });
    assert.equal(tsun09.get().dominance, 0.51);
    const plain = createMoodEngine({ file: path.join(dir, 'plain.json') });
    assert.equal(plain.get().dominance, 0.45);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-2 dominance 6h 半衰期衰减回基线', () => {
  const dir = makeTmp();
  try {
    const file = path.join(dir, 'decay.json');
    atomicWriteJson(file, {
      version: 3,
      baseline: { valence: 0, arousal: 0.25, dominance: 0.45 },
      components: [],
      valence: 0, arousal: 0.25,
      dominance: 0.65, dominanceAt: NOW - 6 * 3600e3, updatedAt: NOW - 6 * 3600e3
    });
    const engine = createMoodEngine({ file });
    engine.tick(NOW);
    // 一个半衰期：0.45 + (0.65−0.45)×0.5 = 0.55
    assert.equal(engine.get().dominance, 0.55);
    engine.tick(NOW + 6 * 3600e3);
    assert.equal(engine.get().dominance, 0.5, '两个半衰期 → 0.45 + 0.05');
    engine.tick(NOW + 30 * 3600e3);
    assert.ok(Math.abs(engine.get().dominance - 0.45) < 0.01, '长时间后回基线 0.45');
    // 低于基线也会衰减回基线（服软后慢慢回到嘴硬常态）
    atomicWriteJson(file, {
      version: 3,
      baseline: { valence: 0, arousal: 0.25, dominance: 0.45 },
      components: [],
      valence: 0, arousal: 0.25,
      dominance: 0.25, dominanceAt: NOW - 6 * 3600e3, updatedAt: NOW - 6 * 3600e3
    });
    const soft = createMoodEngine({ file });
    soft.tick(NOW);
    assert.equal(soft.get().dominance, 0.35, '0.45 + (0.25−0.45)×0.5');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-2 v3 迁移：旧 v2 文件读入 → version 3、dominance=基线、valence/arousal 不变', () => {
  const dir = makeTmp();
  try {
    const file = path.join(dir, 'v2.json');
    atomicWriteJson(file, {
      version: 2,
      baseline: { valence: 0, arousal: 0.25 },
      components: [{ dv: -0.3, da: 0.2, kind: 'jab', t: NOW - 3600e3, halfLifeMs: 2 * 3600e3, reason: '他怼你了', rumination: false }],
      valence: -0.3, arousal: 0.45, updatedAt: NOW - 3600e3,
      lastReason: '他怼你了', lastReasonAt: NOW - 3600e3, rumination: ''
    });
    const engine = createMoodEngine({ file }); // 无 getTraits → 基线 0.45
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.version, 3, 'v2 读入即写回 version 3');
    assert.equal(saved.dominance, 0.45, '迁移 dominance=基线');
    assert.equal(saved.baseline.dominance, 0.45);
    const got = engine.get();
    assert.equal(got.valence, -0.3, 'valence 不变');
    assert.equal(got.arousal, 0.45, 'arousal 不变');
    assert.equal(got.dominance, 0.45);
    assert.equal(got.lastReason, '他怼你了');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-2 dominance 持久化：双引擎读同一文件一致（含 traits 基线）', () => {
  const dir = makeTmp();
  try {
    const file = path.join(dir, 'd.json');
    const traits = () => ({ dims: { 傲娇: { baseline: 0.75 } } });
    const first = createMoodEngine({ file, getTraits: traits });
    first.appraise({ text: '你烦不烦' });
    const second = createMoodEngine({ file, getTraits: traits });
    assert.equal(first.get().dominance, 0.6);
    assert.equal(second.get().dominance, first.get().dominance, '双引擎 dominance 一致');
    assert.equal(second.get().valence, first.get().valence);
    assert.equal(second.get().arousal, first.get().arousal);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.version, 3);
    assert.equal(saved.dominance, 0.6);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
