// voice-style 批次测试：附 A 五情绪映射表 + 线性插值 + arousal 语速微调（P0-1）
// + 场景偏移叠加与 clamp（P1-1）。
// 只依赖 node:test/node:assert，零外部依赖、不碰网络。运行: node tests/voice-style.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceStyle, VOICE_PRESETS, sceneOffsets } from '../src/runtime/voice-style.js';

const CALM = { temperature: 0.30, top_P: 0.70, top_K: 20, speed: 1.00, oral: 2, laugh: 0, break: 3, rmsDb: -20 };

test('非法输入 / 未知 label / intensity<0.3 一律回退 calm 预设，且不抛异常', () => {
  assert.deepEqual(voiceStyle(null), CALM);
  assert.deepEqual(voiceStyle(undefined), CALM);
  assert.deepEqual(voiceStyle('angry'), CALM); // 字符串不是 mood 对象
  assert.deepEqual(voiceStyle(42), CALM);
  assert.deepEqual(voiceStyle({}), CALM);
  assert.deepEqual(voiceStyle({ label: 'calm', valence: 0, arousal: 0.25, intensity: 1 }), CALM);
  assert.deepEqual(voiceStyle({ label: 'happy', intensity: 1 }), CALM);
  assert.deepEqual(voiceStyle({ label: 'angry', intensity: 0.29 }), CALM); // i<0.3 回退
  assert.deepEqual(voiceStyle({ label: 'angry', intensity: NaN }), CALM);
  assert.deepEqual(voiceStyle({ label: 'angry', intensity: -1 }), CALM); // clamp 0 → <0.3
  assert.deepEqual(voiceStyle({ label: 'angry', intensity: {} }), CALM); // 不可数 → 0
});

test('四情绪预设值精确等于附 A 表（intensity=1、arousal=0.25 零微调；越界 intensity 被 clamp）', () => {
  const cases = [
    ['affection', { temperature: 0.38, top_P: 0.70, top_K: 20, speed: 0.95, oral: 3, laugh: 1, break: 4, rmsDb: -21 }],
    ['angry', { temperature: 0.55, top_P: 0.75, top_K: 25, speed: 1.25, oral: 1, laugh: 0, break: 1, rmsDb: -18 }],
    ['sad', { temperature: 0.22, top_P: 0.60, top_K: 15, speed: 0.85, oral: 0, laugh: 0, break: 6, rmsDb: -23 }],
    ['anxious', { temperature: 0.45, top_P: 0.75, top_K: 30, speed: 1.15, oral: 0, laugh: 0, break: 2, rmsDb: -20 }]
  ];
  for (const [label, expected] of cases) {
    assert.deepEqual(voiceStyle({ label, intensity: 1, arousal: 0.25 }), expected, `${label} i=1 应为预设`);
    assert.deepEqual(voiceStyle({ label, intensity: 2, arousal: 0.25 }), expected, `${label} intensity 越界 clamp 1`);
  }
});

test('intensity 线性插值（angry i=0.5，arousal=0.25）与数值舍入', () => {
  const got = voiceStyle({ label: 'angry', intensity: 0.5, arousal: 0.25 });
  assert.ok(Math.abs(got.temperature - 0.425) < 0.006, `temperature=${got.temperature} 应≈0.425`);
  assert.ok(Math.abs(got.top_P - 0.725) < 0.006, `top_P=${got.top_P} 应≈0.725`);
  assert.equal(got.top_K, 23); // 20 + 0.5×5 = 22.5 → 四舍五入 23
  assert.ok(Math.abs(got.speed - 1.125) < 0.006, `speed=${got.speed} 应≈1.125`);
  assert.equal(got.oral, 2); // 2 + 0.5×(1−2) = 1.5 → 2
  assert.equal(got.laugh, 0);
  assert.equal(got.break, 2); // 3 + 0.5×(1−3) = 2
  assert.equal(got.rmsDb, -19); // −20 + 0.5×2 = −19
});

test('speed 叠加 arousal 连续微调并 clamp 0.8–1.5；arousal 缺失按 0.25 处理', () => {
  const high = voiceStyle({ label: 'angry', intensity: 1, arousal: 1 });
  assert.ok(Math.abs(high.speed - 1.3625) < 0.006, `speed=${high.speed} 应≈1.3625`); // 1.25 + 0.15×0.75
  const low = voiceStyle({ label: 'sad', intensity: 1, arousal: 0 });
  assert.ok(Math.abs(low.speed - 0.8125) < 0.006, `speed=${low.speed} 应≈0.8125`); // 0.85 + 0.15×(−0.25)
  // clamp 防呆：全部情绪 × arousal 极值都落在 0.8–1.5（现有预设本来就压不穿，防表被改）
  for (const label of ['affection', 'angry', 'sad', 'anxious']) {
    for (const arousal of [0, 1]) {
      const params = voiceStyle({ label, intensity: 1, arousal });
      assert.ok(params.speed >= 0.8 && params.speed <= 1.5, `${label} arousal=${arousal} speed=${params.speed}`);
    }
  }
  // arousal 缺失/非法 → 按基线 0.25 处理（微调为 0，等于预设 speed）
  assert.equal(voiceStyle({ label: 'angry', intensity: 1 }).speed, 1.25);
  assert.equal(voiceStyle({ label: 'angry', intensity: 1, arousal: NaN }).speed, 1.25);
  assert.equal(voiceStyle({ label: 'angry', intensity: 1, arousal: 7 }).speed, 1.36); // arousal 越界 clamp 1
});

test('VOICE_PRESETS 导出完整（calm + 四情绪），数值与附 A 逐字一致', () => {
  assert.deepEqual(Object.keys(VOICE_PRESETS).sort(), ['affection', 'angry', 'anxious', 'calm', 'sad']);
  assert.deepEqual(VOICE_PRESETS.calm, CALM);
  assert.deepEqual(VOICE_PRESETS.affection, { temperature: 0.38, top_P: 0.70, top_K: 20, speed: 0.95, oral: 3, laugh: 1, break: 4, rmsDb: -21 });
  assert.deepEqual(VOICE_PRESETS.angry, { temperature: 0.55, top_P: 0.75, top_K: 25, speed: 1.25, oral: 1, laugh: 0, break: 1, rmsDb: -18 });
  assert.deepEqual(VOICE_PRESETS.sad, { temperature: 0.22, top_P: 0.60, top_K: 15, speed: 0.85, oral: 0, laugh: 0, break: 6, rmsDb: -23 });
  assert.deepEqual(VOICE_PRESETS.anxious, { temperature: 0.45, top_P: 0.75, top_K: 30, speed: 1.15, oral: 0, laugh: 0, break: 2, rmsDb: -20 });
});

test('返回形状稳定：八个键齐全且数值类型正确（含 rmsDb 一位小数）', () => {
  const got = voiceStyle({ label: 'affection', intensity: 0.7, arousal: 0.3 });
  assert.deepEqual(Object.keys(got).sort(),
    ['break', 'laugh', 'oral', 'rmsDb', 'speed', 'temperature', 'top_K', 'top_P']);
  for (const key of Object.keys(got)) assert.equal(typeof got[key], 'number');
  assert.equal(got.rmsDb, -20.7); // 一位小数（−20 + 0.7×(−1) = −20.7）
});

// ── P1-1 语境参数集 ──────────────────────────────────────────────

test('sceneOffsets：群/深夜/对象各场景偏移与组合叠加（P1-1）', () => {
  assert.deepEqual(sceneOffsets(), { speed: 0, break: 0, rmsDb: 0 });
  assert.deepEqual(sceneOffsets(null), { speed: 0, break: 0, rmsDb: 0 });
  assert.deepEqual(sceneOffsets({}), { speed: 0, break: 0, rmsDb: 0 });
  // 群聊短快：speed+0.05、break−1；私聊不加偏移
  assert.deepEqual(sceneOffsets({ kind: 'group' }), { speed: 0.05, break: -1, rmsDb: 0 });
  assert.deepEqual(sceneOffsets({ kind: 'private' }), { speed: 0, break: 0, rmsDb: 0 });
  // 深夜 hour∈23..6 慢轻：speed−0.1、break+1、rmsDb−1；22/7 点与非法 hour 为日间
  const night = { speed: -0.1, break: 1, rmsDb: -1 };
  assert.deepEqual(sceneOffsets({ hour: 23 }), night);
  assert.deepEqual(sceneOffsets({ hour: 0 }), night);
  assert.deepEqual(sceneOffsets({ hour: 6 }), night);
  assert.deepEqual(sceneOffsets({ hour: 22 }), { speed: 0, break: 0, rmsDb: 0 });
  assert.deepEqual(sceneOffsets({ hour: 7 }), { speed: 0, break: 0, rmsDb: 0 });
  assert.deepEqual(sceneOffsets({ hour: null }), { speed: 0, break: 0, rmsDb: 0 });
  assert.deepEqual(sceneOffsets({ hour: '深夜' }), { speed: 0, break: 0, rmsDb: 0 });
  // 对象：陌生人客气慢（break+1）、主人熟快（speed+0.05）、其他不加
  assert.deepEqual(sceneOffsets({ target: 'stranger' }), { speed: 0, break: 1, rmsDb: 0 });
  assert.deepEqual(sceneOffsets({ target: 'owner' }), { speed: 0.05, break: 0, rmsDb: 0 });
  assert.deepEqual(sceneOffsets({ target: 'friend' }), { speed: 0, break: 0, rmsDb: 0 });
  // 组合：多命中逐维相加
  assert.deepEqual(sceneOffsets({ kind: 'group', hour: 23, target: 'stranger' }), { speed: -0.05, break: 1, rmsDb: -1 });
  assert.deepEqual(sceneOffsets({ kind: 'group', hour: 14, target: 'owner' }), { speed: 0.1, break: -1, rmsDb: 0 });
});

test('voiceStyle 叠加场景偏移：群快、深夜慢轻、对象调制，只动 speed/break/rmsDb（P1-1）', () => {
  const angry = { label: 'angry', intensity: 1, arousal: 0.25 }; // speed 1.25、break 1、rms −18
  const group = voiceStyle(angry, { kind: 'group' });
  assert.equal(group.speed, 1.3);   // 1.25 + 0.05
  assert.equal(group.break, 0);     // 1 − 1
  assert.equal(group.rmsDb, -18);
  assert.equal(group.temperature, 0.55); // 其余参数不受场景影响
  assert.equal(group.top_K, 25);
  const nightCalm = voiceStyle({ label: 'angry', intensity: 0.1 }, { hour: 23 }); // 情绪回退 calm，场景照常叠加
  assert.equal(nightCalm.speed, 0.9);   // 1.00 − 0.1
  assert.equal(nightCalm.break, 4);     // 3 + 1
  assert.equal(nightCalm.rmsDb, -21);   // −20 − 1
  const stranger = voiceStyle(angry, { target: 'stranger' });
  assert.equal(stranger.speed, 1.25);
  assert.equal(stranger.break, 2);      // 1 + 1
  const owner = voiceStyle(angry, { target: 'owner' });
  assert.equal(owner.speed, 1.3);       // 1.25 + 0.05
  assert.equal(owner.break, 1);
});

test('voiceStyle 场景叠加后 clamp：speed 0.8–1.5、break 0–7、rmsDb −26..−14（P1-1）', () => {
  // speed 下界：sad i=1 arousal=0 → 0.8125，深夜 −0.1 → 0.7125 → clamp 0.8
  const lowSpeed = voiceStyle({ label: 'sad', intensity: 1, arousal: 0 }, { hour: 23 });
  assert.equal(lowSpeed.speed, 0.8);
  // break 上界：sad break 6 + 深夜 1 + 陌生人 1 = 8 → clamp 7
  const highBreak = voiceStyle({ label: 'sad', intensity: 1, arousal: 0.25 }, { hour: 23, target: 'stranger' });
  assert.equal(highBreak.break, 7);
  // 全场景极端组合不越界（防表被改的保险断言）
  const scenes = [
    { kind: 'group' }, { hour: 23 }, { hour: 6 }, { target: 'stranger' }, { target: 'owner' },
    { kind: 'group', hour: 23 }, { kind: 'group', hour: 23, target: 'stranger' },
    { kind: 'group', hour: 6, target: 'owner' }
  ];
  for (const label of ['calm', 'affection', 'angry', 'sad', 'anxious']) {
    for (const arousal of [0, 1]) {
      for (const scene of scenes) {
        const params = voiceStyle({ label, intensity: 1, arousal }, scene);
        assert.ok(params.speed >= 0.8 && params.speed <= 1.5, `${label} ${JSON.stringify(scene)} speed=${params.speed}`);
        assert.ok(params.break >= 0 && params.break <= 7, `${label} ${JSON.stringify(scene)} break=${params.break}`);
        assert.ok(params.rmsDb >= -26 && params.rmsDb <= -14, `${label} ${JSON.stringify(scene)} rmsDb=${params.rmsDb}`);
      }
    }
  }
});

test('voiceStyle scene 缺省/空场景：与现状逐值一致（P1-1 向后兼容）', () => {
  const moods = [
    { label: 'angry', intensity: 1, arousal: 0.25 },
    { label: 'sad', intensity: 0.5, arousal: 1 },
    { label: 'affection', intensity: 0.9 },
    { label: 'anxious', intensity: 1, arousal: 0 },
    { label: 'angry', intensity: 0.2 } // 回退 calm
  ];
  for (const mood of moods) {
    assert.deepEqual(voiceStyle(mood), voiceStyle(mood, null), `${mood.label} scene=null 应与缺省一致`);
    assert.deepEqual(voiceStyle(mood), voiceStyle(mood, undefined), `${mood.label} scene=undefined 应与缺省一致`);
    assert.deepEqual(voiceStyle(mood), voiceStyle(mood, {}), `${mood.label} 空场景应与缺省一致`);
  }
});
