/**
 * 群聊防刷：滑动窗口回复预算 + 突发静默。
 *
 * 与 character.groupCooldownMs 的短冷却叠加：
 * - 短冷却挡住“刚回过一次”的连续触发；
 * - 这里挡住“窗口内回太多次”（budget）和“消息轰炸后继续陪聊”（burst 静默）。
 *
 * 所有时间通过注入的 now() 获取，方便用假时钟做确定性测试。
 */

const MAX_KEYS = 300;

export function createGroupFloodGuard({
  windowMs = 60000,
  maxReplies = 3,
  burstCount = 8,
  burstWindowMs = 10000,
  quietMs = 60000,
  now = () => Date.now(),
  logger = null
} = {}) {
  // key -> { replies: number[]（windowMs 内的回复时间戳）, lastAt, quietUntil }
  const states = new Map();
  // 状态回收的兜底时间窗：取三个窗口的最大值，保证任一窗口内的状态
  // 都不会被提前删掉（burstWindowMs 参与这个判定）。
  const horizonMs = Math.max(1, Number(windowMs) || 1, Number(quietMs) || 1, Number(burstWindowMs) || 1);

  function trim(t) {
    for (const [key, state] of states) {
      if (state.quietUntil > t) continue;
      const latest = state.replies[state.replies.length - 1] || 0;
      if (t - state.lastAt >= horizonMs && t - latest >= horizonMs) states.delete(key);
    }
    if (states.size <= MAX_KEYS) return;
    const idle = [...states.entries()].sort((a, b) => a[1].lastAt - b[1].lastAt);
    for (const [key] of idle.slice(0, states.size - MAX_KEYS)) {
      states.delete(key);
      logger?.info?.('floodguard.key_evicted', { key });
    }
  }

  function stateOf(key, t) {
    let state = states.get(key);
    if (state) return state;
    state = { replies: [], lastAt: t, quietUntil: 0 };
    states.set(key, state);
    trim(t);
    return state;
  }

  function admit(key, batchSize) {
    const t = now();
    const size = Math.max(0, Number(batchSize) || 0);
    const state = stateOf(key, t);
    // quiet 期内一律闭嘴，连新来的轰炸波也不放行，
    // 否则轰炸者每攒够一波都能骗到一条回复。
    if (state.quietUntil > t) {
      state.lastAt = t;
      return { admit: false, reason: 'quiet' };
    }
    // 突发：洪水来了允许回一次，然后进入静默。
    if (size >= burstCount) {
      state.quietUntil = t + quietMs;
      state.lastAt = t;
      return { admit: true, reason: 'burst' };
    }
    state.replies = state.replies.filter((at) => t - at < windowMs);
    if (state.replies.length >= maxReplies) {
      state.lastAt = t;
      return { admit: false, reason: 'budget' };
    }
    state.lastAt = t;
    return { admit: true, reason: 'ok' };
  }

  function noteReply(key) {
    const t = now();
    const state = stateOf(key, t);
    state.replies.push(t);
    state.replies = state.replies.filter((at) => t - at < windowMs);
    state.lastAt = t;
  }

  function state(key) {
    const t = now();
    const entry = states.get(key);
    if (!entry) return null;
    return {
      replies: entry.replies.filter((at) => t - at < windowMs).length,
      quietUntil: entry.quietUntil,
      remainingMs: Math.max(0, entry.quietUntil - t),
      lastAt: entry.lastAt
    };
  }

  return { admit, noteReply, state };
}
