// 情绪 → ChatTTS 参数接线（P0-1）：附 A 映射表 + 线性插值的纯函数实现。
// 输入：mood.get() 的 {label, valence, arousal, intensity, lastReason}；只用 label/intensity/arousal。
// 输出：{temperature, top_P, top_K, speed, oral, laugh, break, rmsDb}——无 textHints：
// 附 A 表"文本层"列由 P0-3 的 spoken-text.js 承担，本模块只做数值参数。
// 连续调制：param = calm + intensity × (preset − calm)；speed 再 += 0.15 × (arousal − 0.25)，
// 并 clamp 0.8–1.5；intensity < 0.3 或 label 不在四情绪里 → 全 calm（失败降级，语音照常发）。
// 零依赖、纯函数、不抛异常。舍入：temperature/top_P/speed 两位、整数参数取整、rmsDb 一位。
// P1-1 语境参数集：voiceStyle(mood, scene) 在 P0-1 映射后叠加 sceneOffsets 场景偏移
// （群聊短快、深夜慢轻、陌生人客气慢、主人熟快），只调 speed/break/rmsDb 并 clamp 现有范围。

const CALM_ROW = { temperature: 0.30, top_P: 0.70, top_K: 20, speed: 1.00, oral: 2, laugh: 0, break: 3, rmsDb: -20 };

// 附 A 五类映射表（calm 行 = server.py 现值；四情绪行为 P0-4 盲听前的工程草案，
// 跑完 15 条样本后按附 C 校准）。导出供测试与面板对照。
export const VOICE_PRESETS = {
  calm: { ...CALM_ROW },
  affection: { temperature: 0.38, top_P: 0.70, top_K: 20, speed: 0.95, oral: 3, laugh: 1, break: 4, rmsDb: -21 },
  angry: { temperature: 0.55, top_P: 0.75, top_K: 25, speed: 1.25, oral: 1, laugh: 0, break: 1, rmsDb: -18 },
  sad: { temperature: 0.22, top_P: 0.60, top_K: 15, speed: 0.85, oral: 0, laugh: 0, break: 6, rmsDb: -23 },
  anxious: { temperature: 0.45, top_P: 0.75, top_K: 30, speed: 1.15, oral: 0, laugh: 0, break: 2, rmsDb: -20 }
};

const EMOTION_LABELS = new Set(['affection', 'angry', 'sad', 'anxious']);
const PARAM_KEYS = ['temperature', 'top_P', 'top_K', 'speed', 'oral', 'laugh', 'break', 'rmsDb'];
const FALLBACK_INTENSITY = 0.3;   // i < 0.3 回退 calm（附 A 连续调制公式）
const SPEED_AROUSAL_GAIN = 0.15;  // speed 的 arousal 连续微调系数
const SPEED_MIN = 0.8;
const SPEED_MAX = 1.5;
// P1-1：场景偏移只作用于 speed/break/rmsDb 三维，clamp 范围 = 现有参数合法域
const BREAK_MIN = 0;
const BREAK_MAX = 7;
const RMS_MIN = -26;
const RMS_MAX = -14;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
}

// P1-1 场景偏移表（纯函数）：kind（群/私聊）× 时段（深夜/白天）× 对象（主人/陌生人）。
// 群聊 {speed:+0.05, break:−1}（短快）、深夜 hour∈23..6 {speed:−0.1, break:+1, rmsDb:−1}（慢轻）、
// 陌生人 {break:+1}（客气慢）、主人 {speed:+0.05}（熟快）；多命中逐维相加。
// hour 非法/缺省视为白天；target 非 owner/stranger 不加偏移。返回 {speed, break, rmsDb}。
export function sceneOffsets(scene = null) {
  // 防御：null/非对象 → 全零偏移（纯函数不抛异常）
  const { kind = null, hour = null, target = null } = scene && typeof scene === 'object' ? scene : {};
  const offsets = { speed: 0, break: 0, rmsDb: 0 };
  if (kind === 'group') {
    offsets.speed += 0.05;
    offsets.break -= 1;
  }
  // hour 缺省/非法视为白天（注意 Number(null)===0 会被误判为深夜，先挡掉）
  const h = hour == null || hour === '' ? NaN : Number(hour);
  if (Number.isFinite(h) && (h >= 23 || h <= 6)) {
    offsets.speed -= 0.1;
    offsets.break += 1;
    offsets.rmsDb -= 1;
  }
  if (target === 'stranger') offsets.break += 1;
  if (target === 'owner') offsets.speed += 0.05;
  return offsets;
}

export function voiceStyle(mood, scene = null) {
  // 防御：输入非法（null/非对象/缺 label）一律回落 calm 预设，绝不抛异常
  const label = String(mood?.label ?? '').toLowerCase();
  let out;
  if (!EMOTION_LABELS.has(label)) {
    out = { ...VOICE_PRESETS.calm };
  } else {
    const rawIntensity = Number(mood?.intensity);
    const intensity = Number.isFinite(rawIntensity) ? clamp(rawIntensity, 0, 1) : 0; // 越界 clamp 0..1
    if (intensity < FALLBACK_INTENSITY) {
      out = { ...VOICE_PRESETS.calm };
    } else {
      const rawArousal = Number(mood?.arousal);
      const arousal = Number.isFinite(rawArousal) ? clamp(rawArousal, 0, 1) : 0.25; // 缺失按基线，微调为 0
      const preset = VOICE_PRESETS[label];
      const calm = VOICE_PRESETS.calm;
      out = {};
      for (const key of PARAM_KEYS) {
        out[key] = calm[key] + intensity * (preset[key] - calm[key]);
      }
      out.speed += SPEED_AROUSAL_GAIN * (arousal - 0.25);
    }
  }
  // P1-1：scene 偏移叠加在 P0-1 映射之后（情绪无效也叠加：深夜就是深夜，与情绪正交）；
  // scene 缺省/非法时行为与旧版完全一致
  if (scene && typeof scene === 'object') {
    const offset = sceneOffsets(scene);
    out.speed += offset.speed;
    out.break += offset.break;
    out.rmsDb += offset.rmsDb;
  }
  out.speed = clamp(out.speed, SPEED_MIN, SPEED_MAX);
  out.break = clamp(out.break, BREAK_MIN, BREAK_MAX);
  out.rmsDb = clamp(out.rmsDb, RMS_MIN, RMS_MAX);
  return {
    temperature: round(out.temperature, 2),
    top_P: round(out.top_P, 2),
    top_K: Math.round(out.top_K),
    speed: round(out.speed, 2),
    oral: Math.round(out.oral),
    laugh: Math.round(out.laugh),
    break: Math.round(out.break),
    rmsDb: round(out.rmsDb, 1)
  };
}
