import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const STOP = new Set(['的', '了', '是', '在', '有', '和', '就', '都', '也', '还', '我', '你', '他', '她', '这', '那', '什么', '怎么', '为什么', '一下', '刚才', '然后', '但是', '因为', '所以', '不是']);

function tokensOf(text) {
  const value = String(text ?? '').toLowerCase();
  const out = new Set();
  for (const word of value.match(/[a-z0-9_.:/-]{2,}/g) || []) out.add(word);
  for (const run of value.match(/[\u3400-\u9fff]+/g) || []) {
    if (run.length <= 2) { if (!STOP.has(run)) out.add(run); continue; }
    for (let i = 0; i < run.length - 1; i += 1) {
      const gram = run.slice(i, i + 2);
      if (!STOP.has(gram)) out.add(gram);
    }
  }
  return [...out].slice(0, 80);
}

function fileNameOf(key) {
  return `${String(key || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100)}.jsonl`;
}

function hashOf(text) {
  return createHash('sha256').update(String(text ?? '')).digest('hex').slice(0, 24);
}

function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function createTranscriptRetriever({
  dir = '',
  logger = null,
  embedding = true,
  embedUrl = 'http://127.0.0.1:11434',
  embedModel = 'bge-m3',
  timeoutMs = 6000,
  maxEmbedEntries = 240,
  vectorDir = ''
} = {}) {
  const cache = new Map();
  const vectorCache = new Map();

  function load(key) {
    if (!dir) return [];
    const file = path.join(dir, fileNameOf(key));
    try {
      const stat = fs.statSync(file);
      const hit = cache.get(file);
      if (hit && hit.mtime === stat.mtimeMs && hit.size === stat.size) return hit.entries;
      const entries = [];
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          const item = JSON.parse(line);
          if (item?.text) entries.push({ role: item.role, text: String(item.text), at: Number(item.at) || 0 });
        } catch { /* skip one broken line */ }
      }
      cache.set(file, { mtime: stat.mtimeMs, size: stat.size, entries });
      return entries;
    } catch (error) {
      if (error?.code !== 'ENOENT') logger?.warn('transcript_retrieval.read_failed', { key, error: String(error?.message ?? error) });
      return [];
    }
  }

  function vectorFileOf(key) {
    const base = vectorDir || dir;
    if (!base) return '';
    return path.join(base, `${fileNameOf(key).replace(/\.jsonl$/, '')}.vectors.json`);
  }

  function loadVectors(key) {
    if (vectorCache.has(key)) return vectorCache.get(key);
    let data = {};
    const file = vectorFileOf(key);
    try { if (file && fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { data = {}; }
    vectorCache.set(key, data);
    return data;
  }

  function saveVectors(key, data) {
    const file = vectorFileOf(key);
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data), 'utf8');
    } catch (error) {
      logger?.warn('transcript_retrieval.vector_save_failed', { key, error: String(error?.message ?? error) });
    }
  }

  async function embed(texts) {
    const input = (Array.isArray(texts) ? texts : []).map((text) => String(text ?? '').slice(0, 1200));
    if (!input.length) return [];
    const response = await fetch(`${String(embedUrl).replace(/\/+$/, '')}/api/embed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: embedModel, input, keep_alive: '30m' }),
      signal: AbortSignal.timeout(Number(timeoutMs) || 6000)
    });
    if (!response.ok) throw new Error(`embed http ${response.status}`);
    const data = await response.json();
    return Array.isArray(data?.embeddings) ? data.embeddings : [];
  }

  async function ensureVectors(key, entries) {
    const data = loadVectors(key);
    const missing = [];
    for (const entry of entries) {
      const hash = hashOf(entry.text);
      if (!Array.isArray(data[hash])) missing.push({ hash, text: entry.text });
    }
    if (!missing.length) return data;
    for (let i = 0; i < missing.length; i += 32) {
      const batch = missing.slice(i, i + 32);
      try {
        const vectors = await embed(batch.map((item) => item.text));
        if (vectors.length !== batch.length) break;
        for (let j = 0; j < batch.length; j += 1) data[batch[j].hash] = vectors[j];
      } catch (error) {
        logger?.warn('transcript_retrieval.embed_failed', { key, error: String(error?.message ?? error) });
        break;
      }
    }
    saveVectors(key, data);
    return data;
  }

  /**
   * Lexical search is always available. When the local embedding model is
   * reachable, old entries are also ranked by cosine similarity; embeddings are
   * cached by text hash and never sent to a remote service.
   */
  async function search({ key = '', query = '', beforeAt = 0, limit = 3, maxChars = 500 } = {}) {
    const q = String(query ?? '').trim();
    if (!q) return '';
    const tokens = tokensOf(q);
    if (!tokens.length) return '';
    const cutoff = Number(beforeAt) || 0;
    const entries = load(key);
    if (!entries.length) return '';
    const candidates = [];
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (cutoff && entry.at >= cutoff) continue;
      const text = entry.text.replace(/\s+/g, ' ').trim();
      if (text.length < 4) continue;
      let lexical = 0;
      for (const token of tokens) if (text.includes(token)) lexical += token.length >= 3 ? 2 : 1;
      candidates.push({ lexical, at: entry.at, role: entry.role, text });
    }
    if (!candidates.length) return '';

    let semantic = null;
    if (embedding) {
      try {
        const scope = candidates.slice(-Math.max(8, Number(maxEmbedEntries) || 240));
        const [queryVector] = await embed([q]);
        if (Array.isArray(queryVector)) {
          const vectors = await ensureVectors(key, scope);
          semantic = new Map();
          for (const item of scope) {
            const vector = vectors[hashOf(item.text)];
            if (Array.isArray(vector)) semantic.set(hashOf(item.text), cosine(queryVector, vector));
          }
        }
      } catch (error) {
        logger?.warn('transcript_retrieval.semantic_failed', { key, error: String(error?.message ?? error) });
      }
    }

    const nowMs = Date.now();
    for (const item of candidates) {
      const sem = semantic?.get(hashOf(item.text)) || 0;
      // 记忆检索三因子之「recency」：0.995^小时 指数衰减（Generative Agents 同款），
      // 只做温和调制（地板 0.4），不把久远但强相关的旧记忆清零。
      const hoursOld = item.at > 0 ? Math.max(0, (nowMs - item.at) / 3600e3) : 720;
      const recency = Math.pow(0.995, hoursOld);
      item.score = (item.lexical * 2 + sem * 8) * (0.4 + 0.6 * recency);
    }
    const scored = candidates.filter((item) => item.score > 0.4);
    if (!scored.length) return '';
    scored.sort((a, b) => (b.score - a.score) || (b.at - a.at));
    const picked = [];
    const seen = new Set();
    for (const item of scored) {
      const text = item.text.slice(0, 240);
      if (seen.has(text)) continue;
      seen.add(text);
      picked.push(`${item.role === 'assistant' ? '我' : '他'}（更早）：${text}`);
      if (picked.length >= Math.max(1, Number(limit) || 3)) break;
    }
    const out = picked.join('\n');
    return out.length > maxChars ? `${out.slice(0, maxChars - 1)}…` : out;
  }

  return { search };
}
