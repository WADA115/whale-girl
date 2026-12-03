import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// 记录"查了但没查到"的查询（knowledge + memewiki 都未命中），
// 用于按真实需求定向补库，而不是盲目堆数据。
export function createMissLog({ file = '', logger = null } = {}) {
  if (!file) return { record() {}, stats: () => [] };
  let db = null;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    db = new DatabaseSync(file);
    db.exec(`CREATE TABLE IF NOT EXISTS misses (
      query TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 1,
      last_at INTEGER NOT NULL
    )`);
  } catch (error) {
    logger?.warn('misslog.open_failed', { error: String(error?.message ?? error) });
    db = null;
  }

  function record(query) {
    const value = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!value || !db) return;
    try {
      db.prepare(`INSERT INTO misses (query, count, last_at) VALUES (?, 1, ?)
        ON CONFLICT(query) DO UPDATE SET count = count + 1, last_at = excluded.last_at`)
        .run(value, Date.now());
    } catch { /* best-effort */ }
  }

  function stats({ limit = 50 } = {}) {
    if (!db) return [];
    try {
      return db.prepare('SELECT query, count, last_at FROM misses ORDER BY count DESC, last_at DESC LIMIT ?')
        .all(Math.max(1, Number(limit) || 50));
    } catch {
      return [];
    }
  }

  return { record, stats };
}
