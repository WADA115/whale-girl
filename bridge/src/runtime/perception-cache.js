import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { atomicWriteJson } from './atomic.js';

const DEFAULTS = {
  ttlMs: 30 * 60 * 1000,
  maxEntries: 30,
  maxSummaryChars: 1200,
  maxFullChars: 12000
};

function tokens(text) {
  return String(text ?? '')
    .toLowerCase()
    .match(/[\u3400-\u9fff]{2,}|[a-z0-9_.:/-]{2,}/g) || [];
}

function score(item, queryTokens) {
  if (!queryTokens.length) return 0;
  const haystack = `${item.summary}\n${item.full}`.toLowerCase();
  let n = 0;
  for (const token of queryTokens) if (haystack.includes(token)) n += 1;
  return n;
}

function relevantLines(full, queryTokens, limit = 6) {
  if (!queryTokens.length) return '';
  const lines = String(full ?? '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 4);
  const picked = [];
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (queryTokens.some((token) => lower.includes(token))) picked.push(line);
    if (picked.length >= limit) break;
  }
  return picked.join('\n');
}

export function createPerceptionCache({ file = '', logger = null, ttlMs, maxEntries, maxSummaryChars, maxFullChars } = {}) {
  const config = {
    ...DEFAULTS,
    ...(Number(ttlMs) > 0 ? { ttlMs: Number(ttlMs) } : {}),
    ...(Number(maxEntries) > 0 ? { maxEntries: Number(maxEntries) } : {}),
    ...(Number(maxSummaryChars) > 0 ? { maxSummaryChars: Number(maxSummaryChars) } : {}),
    ...(Number(maxFullChars) > 0 ? { maxFullChars: Number(maxFullChars) } : {})
  };
  let items = [];
  try {
    if (file && fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(parsed?.items)) items = parsed.items;
    }
  } catch (error) {
    logger?.warn('perception.load_failed', { error: String(error?.message ?? error) });
  }

  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      atomicWriteJson(file, { items });
    } catch (error) {
      logger?.warn('perception.save_failed', { error: String(error?.message ?? error) });
    }
  }

  function prune() {
    const cutoff = Date.now() - config.ttlMs;
    items = items.filter((item) => Number(item.at) >= cutoff);
    if (items.length > config.maxEntries) items = items.slice(-config.maxEntries);
  }

  function add({ kind = 'observation', summary = '', full = '', keywords = [], key = '' } = {}) {
    const textSummary = String(summary ?? '').trim().slice(0, config.maxSummaryChars);
    const textFull = String(full || textSummary).trim().slice(0, config.maxFullChars);
    if (!textSummary && !textFull) return null;
    const item = {
      id: randomUUID(),
      kind: String(kind || 'observation').slice(0, 30),
      key: String(key || ''),
      at: Date.now(),
      summary: textSummary || textFull.slice(0, config.maxSummaryChars),
      full: textFull,
      keywords: Array.isArray(keywords) ? keywords.slice(0, 20).map((x) => String(x).slice(0, 40)) : []
    };
    items.push(item);
    prune();
    save();
    return item;
  }

  function get(id) {
    prune();
    return items.find((item) => item.id === String(id)) || null;
  }

  /**
   * Compact, query-aware view. Full observations stay on disk; the prompt only
   * gets the summary plus a few matching lines.
   */
  function describe({ query = '', maxChars = 700, key = '' } = {}) {
    prune();
    if (!items.length) return '';
    const scoped = String(key || '') ? items.filter((item) => !item.key || item.key === String(key)) : items;
    if (!scoped.length) return '';
    const qTokens = tokens(query).slice(0, 24);
    const recent = scoped.slice(-10);
    const ranked = recent
      .map((item, index) => ({ item, score: score(item, qTokens), index }))
      .sort((a, b) => (b.score - a.score) || (b.index - a.index));
    const chosen = ranked.filter((entry) => entry.score > 0).slice(0, 3);
    const pool = chosen.length ? chosen : ranked.slice(0, 2);
    const lines = [];
    for (const { item } of pool) {
      const matched = relevantLines(item.full, qTokens, 4);
      lines.push([
        `[${item.kind}] ${item.summary.slice(0, 500)}`,
        matched && matched !== item.summary ? `相关原文：${matched}` : ''
      ].filter(Boolean).join('\n'));
      if (lines.join('\n\n').length >= maxChars) break;
    }
    const text = lines.join('\n\n');
    return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
  }

  function snapshot() {
    prune();
    return items.map((item) => ({ ...item }));
  }

  return { add, get, describe, snapshot };
}
