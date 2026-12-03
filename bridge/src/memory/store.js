import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

// 记忆中枢 MemoryCore 的 SQLite 存储层。
// 同步 API 为主，唯一异步点是 migrateLegacy（需要批量调用 embedFn）。
// 全部读写都 try/catch，失败时 logger.warn，绝不把主链路带崩。

const SCHEMA = `
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  source TEXT DEFAULT '',
  at INTEGER NOT NULL,
  importance REAL DEFAULT 1,
  strength REAL DEFAULT 1,
  lastRecalledAt INTEGER DEFAULT 0,
  stage TEXT DEFAULT '',
  tags TEXT DEFAULT '[]',
  embedding BLOB,
  supersedes TEXT DEFAULT '',
  supersededBy TEXT DEFAULT '',
  state TEXT DEFAULT 'active'
);
CREATE INDEX IF NOT EXISTS idx_memory_entries_state_at ON entries (state, at);
CREATE INDEX IF NOT EXISTS idx_memory_entries_kind ON entries (kind);
CREATE TABLE IF NOT EXISTS stages (
  id TEXT PRIMARY KEY,
  name TEXT,
  span TEXT,
  summary TEXT,
  at INTEGER
);
CREATE TABLE IF NOT EXISTS loops (
  id TEXT PRIMARY KEY,
  text TEXT,
  at INTEGER,
  status TEXT DEFAULT 'open',
  closedAt INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS rehearsals (
  id TEXT PRIMARY KEY,
  entryId TEXT,
  dueAt INTEGER,
  intervalDays INTEGER DEFAULT 1,
  lastAt INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_memory_rehearsals_due ON rehearsals (dueAt);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

function hashOf(...parts) {
  return createHash('sha256').update(parts.map((part) => String(part ?? '')).join('\x00')).digest('hex').slice(0, 24);
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Float32Array（或普通数组）→ BLOB 用的 Uint8Array；NULL 保持 NULL。
function toBlob(embedding) {
  if (embedding == null) return null;
  try {
    const f32 = embedding instanceof Float32Array ? embedding : Float32Array.from(embedding);
    if (!f32.length) return null;
    return new Uint8Array(f32.buffer.slice(f32.byteOffset, f32.byteOffset + f32.byteLength));
  } catch {
    return null;
  }
}

// BLOB（node:sqlite 读回为 Uint8Array）→ Float32Array。
function fromBlob(blob) {
  if (!blob || blob.byteLength < 4 || blob.byteLength % 4 !== 0) return null;
  try {
    const buffer = blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength);
    return new Float32Array(buffer);
  } catch {
    return null;
  }
}

export function createMemoryStore({ file = '', logger = null, embedFn = null } = {}) {
  let db = null;
  try {
    if (file && file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    // timeout: 双进程场景（核心常驻 + 夜间巩固 job）并发写时的 SQLITE_BUSY 等待毫秒数
    db = new DatabaseSync(file, { timeout: 5000 });
    db.exec('PRAGMA busy_timeout = 2000');
    db.exec(SCHEMA);
  } catch (error) {
    logger?.warn('memory.open_failed', { error: String(error?.message ?? error) });
    db = null;
  }

  function warn(name, error) {
    logger?.warn(`memory.${name}`, { error: String(error?.message ?? error) });
  }

  function rowToEntry(row) {
    if (!row) return null;
    let tags = [];
    try { tags = JSON.parse(row.tags || '[]'); } catch { tags = []; }
    if (!Array.isArray(tags)) tags = [];
    return { ...row, tags, embedding: fromBlob(row.embedding) };
  }

  function metaGet(key) {
    if (!db) return null;
    try { return db.prepare('SELECT value FROM meta WHERE key = ?').get(String(key))?.value ?? null; }
    catch (error) { warn('meta_get.failed', error); return null; }
  }

  function metaSet(key, value) {
    if (!db) return false;
    try {
      db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run(String(key), String(value ?? ''));
      return true;
    } catch (error) { warn('meta_set.failed', error); return false; }
  }

  function add({ kind = '', text = '', source = '', at = Date.now(), importance = 1, strength = 1, stage = '', tags = [], embedding = null } = {}) {
    if (!db) return null;
    try {
      const value = String(text ?? '').trim();
      if (!value) return null;
      const k = String(kind ?? '').trim();
      const s = String(source ?? '');
      const id = hashOf(k, value, s);
      db.prepare(`INSERT INTO entries (id, kind, text, source, at, importance, strength, stage, tags, embedding)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            at = excluded.at,
            importance = excluded.importance,
            strength = excluded.strength,
            stage = excluded.stage,
            tags = excluded.tags,
            embedding = COALESCE(excluded.embedding, entries.embedding)`)
        .run(id, k, value, s, num(at, Date.now()), num(importance, 1), num(strength, 1), String(stage ?? ''), JSON.stringify(Array.isArray(tags) ? tags.map(String) : []), toBlob(embedding));
      return get(id);
    } catch (error) {
      warn('add.failed', error);
      return null;
    }
  }

  const UPDATE_KEYS = new Set(['text', 'importance', 'strength', 'lastRecalledAt', 'stage', 'tags', 'supersedes', 'supersededBy', 'state', 'embedding']);

  function update(id, patch = {}) {
    if (!db || !id || !patch || typeof patch !== 'object') return null;
    try {
      const sets = [];
      const args = [];
      for (const [key, raw] of Object.entries(patch)) {
        if (!UPDATE_KEYS.has(key) || raw === undefined) continue;
        if (key === 'tags') {
          sets.push('tags = ?');
          args.push(JSON.stringify(Array.isArray(raw) ? raw.map(String) : []));
        } else if (key === 'embedding') {
          sets.push('embedding = ?');
          args.push(toBlob(raw));
        } else if (key === 'text') {
          sets.push('text = ?');
          args.push(String(raw));
        } else {
          sets.push(`${key} = ?`);
          args.push(raw);
        }
      }
      if (!sets.length) return get(id);
      args.push(String(id));
      db.prepare(`UPDATE entries SET ${sets.join(', ')} WHERE id = ?`).run(...args);
      return get(id);
    } catch (error) {
      warn('update.failed', error);
      return null;
    }
  }

  function get(id) {
    if (!db || !id) return null;
    try { return rowToEntry(db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id))); }
    catch (error) { warn('get.failed', error); return null; }
  }

  function list({ kind = '', stage = '', state = 'active', tags = [], limit = 100, beforeAt = 0 } = {}) {
    if (!db) return [];
    try {
      const where = [];
      const args = [];
      if (kind) { where.push('kind = ?'); args.push(String(kind)); }
      if (stage) { where.push('stage = ?'); args.push(String(stage)); }
      if (state) { where.push('state = ?'); args.push(String(state)); }
      const cutoff = num(beforeAt, 0);
      if (cutoff > 0) { where.push('at < ?'); args.push(cutoff); }
      args.push(Math.max(1, Math.min(1000, Math.floor(num(limit, 100)))));
      const rows = db.prepare(`SELECT * FROM entries ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY at DESC LIMIT ?`).all(...args);
      const entries = rows.map(rowToEntry);
      const wanted = (Array.isArray(tags) ? tags : []).map(String).filter(Boolean);
      return wanted.length ? entries.filter((entry) => wanted.some((tag) => entry.tags.includes(tag))) : entries;
    } catch (error) {
      warn('list.failed', error);
      return [];
    }
  }

  function all({ state = 'active', limit = 0 } = {}) {
    if (!db) return [];
    try {
      let sql = 'SELECT * FROM entries';
      const args = [];
      if (state) { sql += ' WHERE state = ?'; args.push(String(state)); }
      sql += ' ORDER BY at DESC';
      const lim = Math.max(0, Math.floor(num(limit, 0)));
      if (lim > 0) { sql += ' LIMIT ?'; args.push(lim); }
      return db.prepare(sql).all(...args).map(rowToEntry);
    } catch (error) {
      warn('all.failed', error);
      return [];
    }
  }

  function setState(id, state) {
    if (!db || !id) return null;
    try {
      db.prepare('UPDATE entries SET state = ? WHERE id = ?').run(String(state), String(id));
      return get(id);
    } catch (error) {
      warn('set_state.failed', error);
      return null;
    }
  }

  function archive(id) { return setState(id, 'archived'); }
  function restore(id) { return setState(id, 'active'); }

  function upsertStage({ id = '', name = '', span = '', summary = '', at = Date.now() } = {}) {
    if (!db) return null;
    try {
      const value = String(id ?? '').trim();
      if (!value) return null;
      db.prepare(`INSERT INTO stages (id, name, span, summary, at) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET name = excluded.name, span = excluded.span, summary = excluded.summary, at = excluded.at`)
        .run(value, String(name ?? ''), String(span ?? ''), String(summary ?? ''), num(at, Date.now()));
      return getStage(value);
    } catch (error) {
      warn('upsert_stage.failed', error);
      return null;
    }
  }

  function getStage(id) {
    if (!db || !id) return null;
    try { return db.prepare('SELECT * FROM stages WHERE id = ?').get(String(id)) || null; }
    catch (error) { warn('get_stage.failed', error); return null; }
  }

  function listStages() {
    if (!db) return [];
    try { return db.prepare('SELECT * FROM stages ORDER BY at DESC').all(); }
    catch (error) { warn('list_stages.failed', error); return []; }
  }

  function addLoop({ text = '', at = Date.now() } = {}) {
    if (!db) return null;
    try {
      const value = String(text ?? '').trim();
      if (!value) return null;
      const id = hashOf(value);
      db.prepare(`INSERT INTO loops (id, text, at) VALUES (?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET text = excluded.text, at = excluded.at`)
        .run(id, value, num(at, Date.now()));
      return id;
    } catch (error) {
      warn('add_loop.failed', error);
      return null;
    }
  }

  function closeLoop(id, closedAt = Date.now()) {
    if (!db || !id) return null;
    try {
      db.prepare(`UPDATE loops SET status = 'closed', closedAt = ? WHERE id = ?`).run(num(closedAt, Date.now()), String(id));
      return db.prepare('SELECT * FROM loops WHERE id = ?').get(String(id)) || null;
    } catch (error) {
      warn('close_loop.failed', error);
      return null;
    }
  }

  function listLoops(status = 'open', limit = 100) {
    if (!db) return [];
    try {
      return db.prepare('SELECT * FROM loops WHERE status = ? ORDER BY at DESC LIMIT ?')
        .all(String(status), Math.max(1, Math.min(1000, Math.floor(num(limit, 100)))));
    } catch (error) {
      warn('list_loops.failed', error);
      return [];
    }
  }

  function scheduleRehearsal({ entryId = '', dueAt = Date.now(), intervalDays = 1 } = {}) {
    if (!db) return null;
    try {
      const entry = String(entryId ?? '').trim();
      if (!entry) return null;
      const due = num(dueAt, Date.now());
      const id = hashOf(entry, String(due));
      db.prepare(`INSERT INTO rehearsals (id, entryId, dueAt, intervalDays) VALUES (?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET dueAt = excluded.dueAt, intervalDays = excluded.intervalDays`)
        .run(id, entry, due, Math.max(1, Math.floor(num(intervalDays, 1))));
      return db.prepare('SELECT * FROM rehearsals WHERE id = ?').get(id) || null;
    } catch (error) {
      warn('schedule_rehearsal.failed', error);
      return null;
    }
  }

  function dueRehearsals(at = Date.now(), limit = 100) {
    if (!db) return [];
    try {
      return db.prepare('SELECT * FROM rehearsals WHERE dueAt <= ? ORDER BY dueAt ASC LIMIT ?')
        .all(num(at, Date.now()), Math.max(1, Math.min(1000, Math.floor(num(limit, 100)))));
    } catch (error) {
      warn('due_rehearsals.failed', error);
      return [];
    }
  }

  function removeRehearsal(id) {
    if (!db || !id) return false;
    try { return db.prepare('DELETE FROM rehearsals WHERE id = ?').run(String(id)).changes > 0; }
    catch (error) { warn('remove_rehearsal.failed', error); return false; }
  }

  function markRecalled(id, at = Date.now()) {
    if (!db || !id) return null;
    try {
      db.prepare('UPDATE entries SET strength = MIN(1, strength + 0.15), lastRecalledAt = ? WHERE id = ?')
        .run(num(at, Date.now()), String(id));
      return get(id);
    } catch (error) {
      warn('mark_recalled.failed', error);
      return null;
    }
  }

  // —— 旧 JSON 记忆迁移（facts/diary/moments/milestones）——

  function readLegacyItems(file) {
    try {
      if (!file || !fs.existsSync(file)) return [];
      const raw = fs.readFileSync(file, 'utf8').trim();
      if (!raw) return [];
      const doc = JSON.parse(raw);
      const list = Array.isArray(doc) ? doc : (Array.isArray(doc?.items) ? doc.items : []);
      return list
        .map((item) => ({ text: String(item?.text ?? item?.what ?? '').trim(), at: num(item?.at, 0) }))
        .filter((item) => item.text);
    } catch (error) {
      warn('migrate.read_failed', error);
      return [];
    }
  }

  function backupFile(file) {
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const target = `${file}.bak-${stamp}`;
      fs.renameSync(file, target);
      return target;
    } catch (error) {
      warn('migrate.backup_failed', error);
      return '';
    }
  }

  const LEGACY_PLANS = [
    { key: 'factsFile', kind: 'fact', importance: 3, source: 'owner' },
    { key: 'diaryFile', kind: 'event', importance: 2, source: 'diary' },
    { key: 'momentsFile', kind: 'moment', importance: 3, source: '' },
    { key: 'milestonesFile', kind: 'milestone', importance: 4, source: '' }
  ];

  async function migrateLegacy({ factsFile = '', diaryFile = '', momentsFile = '', milestonesFile = '' } = {}) {
    if (!db) return { imported: 0, migrated: false };
    try {
      if (metaGet('migratedAt')) return { imported: 0, migrated: false };

      const pending = [];
      for (const plan of LEGACY_PLANS) {
        const file = { factsFile, diaryFile, momentsFile, milestonesFile }[plan.key] || '';
        if (!file) continue;
        const items = readLegacyItems(file);
        if (!items.length) continue;
        for (const item of items) pending.push({ ...plan, text: item.text, at: item.at || Date.now() });
      }

      if (!pending.length) {
        metaSet('migratedAt', String(Date.now()));
        return { imported: 0, migrated: true };
      }

      // 仅备份有内容的源文件（rename，不复制，避免真实 state 目录膨胀）。
      for (const plan of LEGACY_PLANS) {
        const file = { factsFile, diaryFile, momentsFile, milestonesFile }[plan.key] || '';
        if (!file || !fs.existsSync(file)) continue;
        if (pending.some((item) => item.key === plan.key)) backupFile(file);
      }

      const imported = [];
      for (const item of pending) {
        const entry = add({ kind: item.kind, text: item.text, source: item.source, at: item.at, importance: item.importance });
        if (entry) imported.push(entry);
      }

      if (typeof embedFn === 'function') {
        for (let i = 0; i < imported.length; i += 32) {
          const batch = imported.slice(i, i + 32);
          try {
            const vectors = await embedFn(batch.map((entry) => entry.text));
            if (Array.isArray(vectors)) {
              for (let j = 0; j < batch.length && j < vectors.length; j += 1) {
                if (vectors[j] != null) update(batch[j].id, { embedding: vectors[j] });
              }
            }
          } catch (error) {
            // 嵌入失败容忍：这批 embedding 留 NULL，不阻断迁移。
            warn('migrate.embed_failed', error);
          }
        }
      }

      metaSet('migratedAt', String(Date.now()));
      return { imported: imported.length, migrated: true };
    } catch (error) {
      warn('migrate.failed', error);
      return { imported: 0, migrated: false };
    }
  }

  function close() {
    if (!db) return;
    try { db.close(); } catch { /* 已经关了 */ }
    db = null;
  }

  return {
    add, update, get, list, all, archive, restore,
    upsertStage, getStage, listStages,
    addLoop, closeLoop, listLoops,
    scheduleRehearsal, dueRehearsals, removeRehearsal,
    markRecalled, migrateLegacy, close
  };
}
