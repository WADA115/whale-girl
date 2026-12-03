// MemoryCore 遗忘衰减（decay）：对 active 条目按艾宾浩斯式指数衰减强度。
//   Δt = now - (lastRecalledAt > 0 ? lastRecalledAt : at)
//   τ  = tauBaseMs × max(0.5, importance / 5)   // 越重要忘得越慢
//   strength_new = strength × exp(-Δt / τ)
// 强度低于 floor 的条目软遗忘（archive，可恢复）。
// 核心层（stage 非空）免疫，不衰减。纯本地计算，不调模型。
// Node ESM / 零依赖；本模块对外绝不抛出异常。

const DEFAULT_TAU_BASE_MS = 30 * 86400e3; // 基线 τ：30 天
const DEFAULT_FLOOR = 0.1;

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

export function createMemoryDecay({ store, logger = null } = {}) {
  const warn = (event, error) => {
    try { logger?.warn?.(event, { error: String(error?.message ?? error) }); } catch { /* 日志失败不影响衰减 */ }
  };
  const info = (event, fields) => {
    try { logger?.info?.(event, fields); } catch { /* 日志失败不影响衰减 */ }
  };

  function run({ now = Date.now(), tauBaseMs = DEFAULT_TAU_BASE_MS, floor = DEFAULT_FLOOR } = {}) {
    let decayed = 0;
    let archived = 0;
    let processed = 0;
    try {
      if (!store || typeof store.all !== 'function' || typeof store.update !== 'function') {
        return { decayed: 0, archived: 0 };
      }
      const at = Number.isFinite(Number(now)) ? Number(now) : Date.now();
      const tauBase = Number(tauBaseMs) > 0 ? Number(tauBaseMs) : DEFAULT_TAU_BASE_MS;
      const floorValue = Number.isFinite(Number(floor)) ? Number(floor) : DEFAULT_FLOOR;

      const rows = store.all({ state: 'active', limit: 1000 });
      const entries = Array.isArray(rows) ? rows : [];

      for (const entry of entries) {
        try {
          if (!entry || !entry.id) continue;
          if (String(entry.stage ?? '').trim()) continue; // 阶段免疫：核心层不衰减

          const recalled = Number(entry.lastRecalledAt);
          const anchor = recalled > 0 ? recalled : Number(entry.at);
          const dt = at - anchor;
          if (!Number.isFinite(dt) || dt <= 0) continue; // 未来时间戳/零间隔跳过

          const importance = Number.isFinite(Number(entry.importance)) ? Number(entry.importance) : 1;
          const strength = Number.isFinite(Number(entry.strength)) ? Number(entry.strength) : 1;
          const tau = tauBase * Math.max(0.5, (importance || 1) / 5);
          const next = strength * Math.exp(-dt / tau);
          if (!Number.isFinite(next)) continue;

          store.update(entry.id, { strength: round2(next) });
          decayed += 1;
          processed += 1;

          if (next < floorValue) {
            try {
              if (typeof store.archive === 'function') store.archive(entry.id);
              archived += 1;
            } catch (error) {
              warn('memory.decay.archive_failed', error);
            }
          }

          if (processed % 50 === 0) {
            info('memory.decay.progress', { processed, decayed, archived });
          }
        } catch (error) {
          warn('memory.decay.entry_failed', error); // 单条失败不中断整轮
        }
      }
      return { decayed, archived };
    } catch (error) {
      warn('memory.decay.failed', error);
      return { decayed: 0, archived: 0 };
    }
  }

  return { run };
}
