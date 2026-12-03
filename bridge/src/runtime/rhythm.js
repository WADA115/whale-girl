// 延迟镜像（P1-2，chronemic mimicry）：记录对方回复延迟，学 per-key 中位数，
// 作为文本 pause/typing 与语音停顿的基线调节项（B4/B7：节奏是关系信号，B6：真人延迟是分布）。
// createRhythmStore：observe(key, delayMs) 记录（剔除 0 与 >10min 离群）、
// medianDelay(key) 取最近 20 次中位数（无数据 null）、滚动持久化到 file；
// delayProfile(median) 把中位数映射为建议 pause 基线（clamp 0.8s–8s；null → 不调整）。
// 零运行时依赖、不抛异常：落盘失败静默降级内存态，绝不影响发送链路（仿 text-metrics）。

import fs from 'node:fs';
import path from 'node:path';

const MAX_SAMPLES = 20;            // 中位数只看最近 20 次（滚动窗口）
const OUTLIER_MS = 10 * 60 * 1000; // 离群上界：>10min 不记录
const MIN_BASELINE_MS = 800;       // delayProfile 建议基线下限 0.8s
const MAX_BASELINE_MS = 8000;      // 上限 8s（对方再慢也不跟着无限拖）

function median(list) {
  const sorted = [...list].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function createRhythmStore({ file = 'state/persona/rhythm.json', logger = null } = {}) {
  let data = {};
  try {
    if (file && fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
  } catch {
    data = {}; // 读失败（损坏/无权限）→ 空内存态，不抛
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};

  function log(event, detail) {
    try { logger?.warn(event, detail); } catch { /* logger 自身异常也吞掉 */ }
  }

  function persist() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
    } catch (error) {
      log('rhythm.write_failed', { error: String(error?.message ?? error) });
    }
  }

  function samplesOf(key) {
    const id = String(key ?? '');
    if (!id) return [];
    const samples = data[id]?.samples;
    if (!Array.isArray(samples)) return [];
    // 读侧同样剔除离群（旧数据/手工改文件兜底）
    return samples.filter((s) => Number.isFinite(s) && s > 0 && s <= OUTLIER_MS).slice(-MAX_SAMPLES);
  }

  function observe(key, delayMs) {
    const id = String(key ?? '');
    const value = Number(delayMs);
    if (!id) return;
    if (!Number.isFinite(value) || value <= 0 || value > OUTLIER_MS) return; // 离群剔除：0 与 >10min
    const profile = data[id] && typeof data[id] === 'object' ? data[id] : {};
    const samples = Array.isArray(profile.samples) ? profile.samples : [];
    samples.push(value);
    profile.samples = samples.slice(-MAX_SAMPLES); // 滚动：只留最近 20 次
    profile.at = Date.now();
    data[id] = profile;
    persist();
  }

  function medianDelay(key) {
    const samples = samplesOf(key);
    if (!samples.length) return null; // 无数据 → null（调用方不调整基线）
    return median(samples);
  }

  function snapshot() {
    return JSON.parse(JSON.stringify(data)); // 面板/测试用
  }

  return { observe, medianDelay, snapshot };
}

// P1-2 纯函数：对方延迟中位数 → 建议 pause 基线（ms）。
// 映射到现有 pause 量级：clamp 0.8s–8s；无数据/非法（null、0、NaN）→ null = 不调整。
export function delayProfile(medianDelayMs) {
  const value = Number(medianDelayMs);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.min(MAX_BASELINE_MS, Math.max(MIN_BASELINE_MS, Math.round(value)));
}
