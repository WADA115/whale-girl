// MemoryCore 未竟话题（open loops）：
// 从主人的话里规则捕获「没说完的话」（先不说/回头聊/这个先记…），
// 开场时温和地「记挂着」提起（buildOpeningText，lead 注入 actor-turn 开场）；
// 主人明确收尾（好了/搞定/别提了/翻篇…）时了结最近一条。
// Node ESM / 零依赖；store、logger 外部注入；本模块对外绝不抛出异常。

// 捕获规则：命中即视为「没说完的话」。
const CAPTURE_RE = /(?:先不|回头|下次|改天|以后|有空再)(?:说|聊|讲)|这个先(?:放|记)|晚点再说|之后再说/;

// 了结规则：命中即关闭最新一条 open loop。
const SETTLE_RE = /(?:好了|行了|搞定|解决了|办好了|弄好了|不聊这个|别提了|那事过去了|翻篇)/;

const TOPIC_MAX = 60; // 主题最多保留字数（store 的 addLoop 按文本哈希幂等）

// 纯函数：open loops 列表 → 开场白文本；无 loop 返回 ''。
// 直接导出供测试与 lead 复用（不依赖 store）。
export function buildOpeningText({ loops = [], limit = 2, now } = {}) {
  void now; // 预留时间参数（当前实现不看时间）
  const items = (Array.isArray(loops) ? loops : [])
    .map((loop) => String(loop?.text ?? '').trim())
    .filter(Boolean);
  if (!items.length) return '';
  const cap = Math.max(1, Math.min(10, Math.floor(Number(limit) || 2)));
  const lines = items.slice(0, cap).map((text) => `- ${text}`);
  return `上次还没说完的：\n${lines.join('\n')}\n（只是记挂着，别硬问；他提起再说。）`;
}

export function createOpenLoops({ store, logger = null } = {}) {
  const warn = (event, error) => {
    try { logger?.warn?.(event, { error: String(error?.message ?? error) }); } catch { /* 日志失败不影响主链路 */ }
  };

  // 捕获：命中捕获规则 → 主题 = 文本 trim 截 60 字 → 幂等入 loops 表。
  function capture({ text, now = Date.now() } = {}) {
    try {
      const value = String(text ?? '');
      if (!CAPTURE_RE.test(value)) return { captured: false, id: null };
      if (typeof store?.addLoop !== 'function') return { captured: false, id: null };
      const topic = value.trim().slice(0, TOPIC_MAX);
      if (!topic) return { captured: false, id: null };
      const at = Number.isFinite(Number(now)) ? Number(now) : Date.now();
      const id = store.addLoop({ text: topic, at });
      return id ? { captured: true, id } : { captured: false, id: null };
    } catch (error) {
      warn('memory.loops.capture_failed', error);
      return { captured: false, id: null };
    }
  }

  // 了结：命中了结规则 → 关闭最新一条 open loop。
  function settle({ text, now = Date.now() } = {}) {
    try {
      const value = String(text ?? '');
      if (!SETTLE_RE.test(value)) return { settled: false, id: null };
      if (typeof store?.listLoops !== 'function' || typeof store?.closeLoop !== 'function') {
        return { settled: false, id: null };
      }
      const open = Array.isArray(store.listLoops('open', 1)) ? store.listLoops('open', 1) : [];
      const latest = open[0];
      if (!latest || !latest.id) return { settled: false, id: null };
      const at = Number.isFinite(Number(now)) ? Number(now) : Date.now();
      const row = store.closeLoop(latest.id, at);
      return { settled: Boolean(row), id: String(latest.id) };
    } catch (error) {
      warn('memory.loops.settle_failed', error);
      return { settled: false, id: null };
    }
  }

  function listOpen(limit = 3) {
    try {
      if (typeof store?.listLoops !== 'function') return [];
      const rows = store.listLoops('open', limit);
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      warn('memory.loops.list_open_failed', error);
      return [];
    }
  }

  // 工厂方法版：从 store 读 open loops 后交给纯函数 buildOpeningText。
  function openingText({ limit = 2, now = Date.now() } = {}) {
    try {
      return buildOpeningText({ loops: listOpen(limit), limit, now });
    } catch (error) {
      warn('memory.loops.build_opening_failed', error);
      return '';
    }
  }

  return { capture, settle, listOpen, buildOpeningText: openingText };
}
