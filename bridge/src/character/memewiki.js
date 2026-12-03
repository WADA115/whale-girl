import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

function clean(value, limit = 420) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

const RECENT_MS = 30 * 24 * 3600 * 1000;

function recentNote(firstSeen) {
  if (!firstSeen) return '';
  const at = Date.parse(String(firstSeen));
  if (!Number.isFinite(at)) return '';
  return Date.now() - at <= RECENT_MS ? '（这条我最近才学会）' : '';
}

export function createMemeWiki({ file, logger = null } = {}) {
  let db = null;
  try {
    if (file && fs.existsSync(file)) db = new DatabaseSync(file, { readOnly: true });
  } catch (error) {
    logger?.warn('memewiki.open_failed', { error: String(error?.message ?? error) });
  }

  function text(row) {
    if (!row) return '';
    const summary = clean(row.summary || row.origin, 160);
    const usage = clean(row.usage, 120);
    const parts = [summary ? `释义：${summary}` : '', usage ? `用法：${usage}` : '', recentNote(row.first_seen)].filter(Boolean);
    return parts.length ? `【梗：${row.title}】${parts.join('；')}` : `【梗：${row.title}】`;
  }

  function search(query, { limit = 1 } = {}) {
    if (!db) return '';
    const value = String(query || '').trim();
    if (!value) return '';
    try {
      const rows = db.prepare(`
        SELECT title, aliases, summary, usage, first_seen
        FROM memes
        WHERE title = ? OR aliases LIKE ? OR title LIKE ?
        ORDER BY CASE WHEN title = ? THEN 0 ELSE 1 END, rank
        LIMIT ?
      `).all(value, `%${value}%`, `%${value}%`, value, Math.max(1, Number(limit) || 1));
      return rows.map(text).filter(Boolean).join('\n');
    } catch (error) {
      logger?.warn('memewiki.search_failed', { error: String(error?.message ?? error) });
      return '';
    }
  }

  function describe(message) {
    if (!db) return '';
    const value = String(message || '').trim();
    if (!value) return '';
    // Exact/alias matches only. This avoids hijacking ordinary words that
    // happen to be a substring of a long meme title.
    // Longest titles first: with a big library, short titles like 2-char memes
    // must not win over the longer, more specific match the user meant.
    try {
      const rows = db.prepare('SELECT title, aliases, summary, usage, origin, first_seen FROM memes ORDER BY LENGTH(title) DESC, rank').all();
      for (const row of rows) {
        const title = String(row.title || '').trim();
        if (title.length < 2) continue;
        if (value.includes(title)) return text(row);
        const aliases = String(row.aliases || '').split(/[,，、\s]+/).map((x) => x.trim()).filter((x) => x.length >= 2);
        if (aliases.some((alias) => value.includes(alias))) return text(row);
      }
    } catch (error) {
      logger?.warn('memewiki.describe_failed', { error: String(error?.message ?? error) });
    }
    return '';
  }

  function close() {
    try { db?.close(); } catch { }
    db = null;
  }

  return { search, describe, close, enabled: Boolean(db) };
}
