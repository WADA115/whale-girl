// MemoryCore 间隔复述（rehearsal）：
// 重要备忘（importance >= 5）按「1 天起步、每次 ×1.5 向上取整、上限 90 天」的
// 间隔排复述日程；夜间 job 到点时生成「自然想起」台词（见 consolidate-nightly.mjs），
// 主人接口消费台词后调用 consume 推进下一次日程。
// Node ESM / 零依赖；store、logger 外部注入；本模块对外绝不抛出异常。

const DAY_MS = 86400e3;
const MIN_INTERVAL_DAYS = 1;
const MAX_INTERVAL_DAYS = 90;

// 纯函数：备忘条目 [{id, text}] → { system, user } 两段 prompt。
// system：鱼鱼的口吻要求；user：条目列表 + 输出要求（一行一句、按顺序、不编号）。
export function buildLinesPrompt(entries) {
  const items = (Array.isArray(entries) ? entries : [])
    .map((entry) => ({ id: String(entry?.id ?? ''), text: String(entry?.text ?? '').trim() }))
    .filter((entry) => entry.text);
  const system = '你是替鱼鱼写"自然想起"台词的人。把每条备忘写成她会在闲聊里自然带出的一句关心/确认，用她的口吻、口语、像随手打的；';
  const user = [
    '【备忘条目】',
    ...items.map((entry) => entry.text),
    '',
    '【要求】按条目顺序，每条备忘写一行台词；一行一句，不要编号、不要引号、不要前缀；写不出来的条目就留空行。'
  ].join('\n');
  return { system, user };
}

// 纯函数：模型输出按行解析，行序对应 entries 顺序 → [{entryId, text}]。
// 空行跳过但不占位移（保持行序对应）；行数不足/多余时截断（以 entries 数为上限）。
export function parseLines(rawText, entries) {
  const items = Array.isArray(entries) ? entries : [];
  const lines = String(rawText ?? '').split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length && i < items.length; i += 1) {
    const text = lines[i].trim();
    if (!text) continue; // 空行跳过，但占用本条目的位置，后续行仍对应自己的条目
    out.push({ entryId: String(items[i]?.id ?? ''), text });
  }
  return out;
}

export function createRehearsal({ store, logger = null } = {}) {
  const warn = (event, error) => {
    try { logger?.warn?.(event, { error: String(error?.message ?? error) }); } catch { /* 日志失败不影响主链路 */ }
  };

  // 重要备忘排复述日程：importance >= 5 时 1 天后第一次「自然想起」。
  function scheduleForEntry({ entryId, importance, at = Date.now() } = {}) {
    try {
      const id = String(entryId ?? '').trim();
      const imp = Number(importance);
      if (!id) return null;
      if (!Number.isFinite(imp) || imp < 5) return null;
      if (typeof store?.scheduleRehearsal !== 'function') return null;
      const when = Number.isFinite(Number(at)) ? Number(at) : Date.now();
      return store.scheduleRehearsal({ entryId: id, dueAt: when + 1 * DAY_MS, intervalDays: 1 });
    } catch (error) {
      warn('memory.rehearsal.schedule_failed', error);
      return null;
    }
  }

  // 消费一条已生成的台词：移除该 entry 的 due 日程，按「旧间隔 ×1.5 向上取整（上限 90）」重排下一次。
  function consume({ entryId, lineText, now = Date.now() } = {}) {
    try {
      void lineText; // 台词文本已由调用方（lead）注入对话，这里只需要推进日程
      const id = String(entryId ?? '').trim();
      if (!id) return { consumed: false };
      if (typeof store?.dueRehearsals !== 'function'
        || typeof store?.removeRehearsal !== 'function'
        || typeof store?.scheduleRehearsal !== 'function') {
        return { consumed: false };
      }
      const at = Number.isFinite(Number(now)) ? Number(now) : Date.now();
      const due = Array.isArray(store.dueRehearsals(at, 500)) ? store.dueRehearsals(at, 500) : [];
      const row = due.find((item) => String(item?.entryId) === id);
      if (!row) return { consumed: false };

      const old = Number.isFinite(Number(row.intervalDays)) ? Number(row.intervalDays) : MIN_INTERVAL_DAYS;
      const next = Math.min(MAX_INTERVAL_DAYS, Math.max(MIN_INTERVAL_DAYS, Math.ceil(old * 1.5)));

      store.removeRehearsal(row.id);
      const scheduled = store.scheduleRehearsal({
        entryId: id,
        dueAt: at + next * DAY_MS,
        intervalDays: next
      });
      return {
        consumed: true,
        id: String(row.id),
        intervalDays: next,
        nextDueAt: at + next * DAY_MS,
        scheduled: Boolean(scheduled)
      };
    } catch (error) {
      warn('memory.rehearsal.consume_failed', error);
      return { consumed: false };
    }
  }

  return { scheduleForEntry, consume };
}
