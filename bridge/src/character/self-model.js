import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { atomicWriteJson } from '../runtime/atomic.js';

function blank() {
  return {
    beliefs: [],
    values: [],
    narrative: [],
    concerns: [],
    tensions: [],
    history: [],
    updatedAt: 0
  };
}

function clean(text, limit = 260) {
  return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function tokens(text) {
  const value = String(text ?? '').toLowerCase();
  const out = [];
  for (const word of value.match(/[a-z0-9_.:/-]{2,}/g) || []) out.push(word);
  for (const run of value.match(/[\u3400-\u9fff]+/g) || []) {
    if (run.length <= 2) { out.push(run); continue; }
    for (let i = 0; i < run.length - 1; i += 1) out.push(run.slice(i, i + 2));
  }
  return out;
}

function overlap(a, b) {
  const q = new Set(tokens(a));
  let score = 0;
  for (const token of tokens(b)) if (q.has(token)) score += token.length >= 3 ? 2 : 1;
  return score;
}

export function createSelfModel({ file = '', logger = null } = {}) {
  let data = blank();
  try {
    if (file && fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object') data = { ...blank(), ...parsed };
    }
  } catch (error) {
    logger?.warn('self_model.load_failed', { error: String(error?.message ?? error) });
  }
  data.history = Array.isArray(data.history) ? data.history : [];

  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      data.updatedAt = Date.now();
      atomicWriteJson(file, data);
    } catch (error) {
      logger?.warn('self_model.save_failed', { error: String(error?.message ?? error) });
    }
  }

  function pushUnique(list, text, extra = {}, limit = 80) {
    const value = clean(text);
    if (!value || value.length < 3) return null;
    const existing = list.find((item) => item.text === value);
    if (existing) {
      existing.at = Date.now();
      existing.confidence = Math.max(Number(existing.confidence) || 0, Number(extra.confidence) || 0);
      return existing;
    }
    const item = { id: randomUUID(), text: value, at: Date.now(), confidence: Number(extra.confidence) || 0.6, source: extra.source || 'reflection', ...extra };
    list.push(item);
    if (list.length > limit) list.splice(0, list.length - limit);
    return item;
  }

  function negated(text) {
    return /不|没|别|不要|拒绝|不能|不会|不想/.test(String(text ?? ''));
  }

  function detectBeliefTension(item, before = []) {
    const fresh = String(item?.text || '');
    if (!fresh || item.source === 'tension') return null;
    for (const old of before) {
      const prior = String(old?.text || '');
      if (!prior || prior === fresh) continue;
      if (overlap(fresh, prior) < 3) continue;
      if (negated(fresh) === negated(prior)) continue;
      return recordTension(`旧看法：“${prior.slice(0, 90)}”\n新看法：“${fresh.slice(0, 90)}”`, {
        key: item.key || '',
        source: 'conflict'
      });
    }
    return null;
  }

  function recordBelief(text, extra = {}) {
    const before = [...data.beliefs];
    const count = before.length;
    const item = pushUnique(data.beliefs, text, extra, 80);
    if (item && data.beliefs.length > count) detectBeliefTension(item, before);
    if (item) save();
    return item;
  }

  function recordValue(text, extra = {}) {
    const item = pushUnique(data.values, text, { confidence: 0.7, ...extra }, 40);
    if (item) save();
    return item;
  }

  function recordNarrative(text, extra = {}) {
    const item = pushUnique(data.narrative, text, { confidence: 0.65, ...extra }, 30);
    if (item) save();
    return item;
  }

  function recordConcern(text, extra = {}) {
    const item = pushUnique(data.concerns, text, { confidence: 0.6, ...extra }, 40);
    if (item) {
      item.heat = Math.min(1, (Number(item.heat) || 0.3) + 0.15);
      item.lastTouchedAt = Date.now();
      item.mentions = Number(item.mentions || 0) + 1;
      save();
    }
    return item;
  }

  function effectiveHeat(item, now = Date.now()) {
    const touched = Number(item.lastTouchedAt || item.at) || now;
    const ageDays = Math.max(0, (now - touched) / (24 * 60 * 60 * 1000));
    const heat = Math.max(0, Math.min(1, Number(item.heat) || 0.35));
    return Math.max(0, Math.min(1, heat * Math.pow(0.5, ageDays / 3)));
  }

  function hotConcerns({ key = '', limit = 3, minHeat = 0.24 } = {}) {
    return data.concerns
      .filter((item) => visible(item, key) && item.status !== 'resolved')
      .map((item) => ({ ...item, effectiveHeat: effectiveHeat(item) }))
      .filter((item) => item.effectiveHeat >= minHeat)
      .sort((a, b) => b.effectiveHeat - a.effectiveHeat)
      .slice(0, Math.max(1, Number(limit) || 3));
  }

  function markConcernRaised(idOrText = '') {
    const target = String(idOrText || '');
    const item = data.concerns.find((x) => x.id === target || x.text === target);
    if (!item) return false;
    item.heat = Math.max(0.05, (Number(item.heat) || 0.35) * 0.65);
    item.lastRaisedAt = Date.now();
    item.lastTouchedAt = Date.now();
    save();
    return true;
  }

  function noteConcernAddressed({ query = '', key = '' } = {}) {
    const q = String(query ?? '').trim();
    if (!q) return 0;
    let changed = 0;
    for (const item of data.concerns) {
      if (!visible(item, key) || item.status === 'resolved') continue;
      if (overlap(q, item.text) < 2) continue;
      item.heat = Math.max(0.02, (Number(item.heat) || 0.35) * 0.35);
      item.lastAddressedAt = Date.now();
      item.lastTouchedAt = Date.now();
      if (item.heat < 0.08) item.status = 'cooling';
      changed += 1;
    }
    if (changed) save();
    return changed;
  }

  function resolveConcern(idOrText = '') {
    const target = String(idOrText || '');
    const item = data.concerns.find((x) => x.id === target || x.text === target);
    if (!item) return false;
    item.status = 'resolved';
    item.heat = 0;
    item.lastTouchedAt = Date.now();
    save();
    return true;
  }

  function recordTension(text, extra = {}) {
    const item = pushUnique(data.tensions, text, { confidence: 0.5, ...extra }, 30);
    if (item) save();
    return item;
  }

  function currentSnapshot() {
    const { history, ...rest } = data;
    return JSON.parse(JSON.stringify(rest));
  }

  function pushVersion(label = 'change') {
    data.history = [
      ...(data.history || []),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now(), label, state: currentSnapshot() }
    ].slice(-20);
  }

  /**
   * Nightly digestion writes judgments, values, narrative and concerns back
   * into the self-model. It never writes volatile project facts — those stay
   * in conversation-state and transcripts.
   */
  function ingestReflection(lines = [], key = '') {
    const list = Array.isArray(lines) ? lines : String(lines ?? '').split(/\n+/);
    if (list.some((line) => /^\[(信|值|叙事|牵挂|冲突)\]/.test(String(line ?? '').trim()))) {
      pushVersion('复盘内化');
    }
    let changed = 0;
    for (const raw of list) {
      const line = String(raw ?? '').trim();
      if (!line) continue;
      if (/^\[信\]/.test(line)) { if (recordBelief(line.replace(/^\[信\]/, '').trim(), { key })) changed += 1; }
      else if (/^\[值\]/.test(line)) { if (recordValue(line.replace(/^\[值\]/, '').trim(), { key })) changed += 1; }
      else if (/^\[叙事\]/.test(line)) { if (recordNarrative(line.replace(/^\[叙事\]/, '').trim(), { key })) changed += 1; }
      else if (/^\[牵挂\]/.test(line)) { if (recordConcern(line.replace(/^\[牵挂\]/, '').trim(), { key })) changed += 1; }
      else if (/^\[冲突\]/.test(line)) { if (recordTension(line.replace(/^\[冲突\]/, '').trim(), { key })) changed += 1; }
    }
    if (changed) logger?.info('self_model.ingested', { key, changed });
    return changed;
  }

  function active(list, query, limit, maxAgeDays = 180) {
    const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
    return list
      .filter((item) => Number(item.at) >= cutoff)
      .map((item) => ({
        item,
        score: overlap(query, item.text) + (Number(item.confidence) || 0) * 2 + Math.max(0, 1 - (Date.now() - Number(item.at)) / (30 * 24 * 60 * 60 * 1000))
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((entry) => entry.item);
  }

  function visible(item, key) {
    if (!item.key || !key) return true;
    // Selfhood is shared between the owner's private surfaces (QQ / desktop),
    // while group self-model entries must not leak into private chat.
    if (String(key).startsWith('group:')) return String(item.key) === String(key);
    if (String(key).startsWith('private:')) return String(item.key).startsWith('private:');
    return true;
  }

  function relevant({ query = '', key = '' } = {}) {
    const q = String(query ?? '');
    if (!q) return [];
    return [...data.values, ...data.tensions]
      .filter((item) => visible(item, key))
      .filter((item) => overlap(q, item.text) > 0)
      .sort((a, b) => (Number(b.confidence) || 0) - (Number(a.confidence) || 0))
      .slice(0, 4);
  }

  function describe({ query = '', key = '', maxChars = 800 } = {}) {
    const beliefs = active(data.beliefs.filter((x) => visible(x, key)), query, 4);
    const values = active(data.values.filter((x) => visible(x, key)), query, 3);
    // 叙事（某段经历意味着什么）与冲突（当下矛盾）都是事件性的：
    // 2 天内的当"当前心境"照常注入；更早的只在话题命中（与 query 词面重叠）时浮现，
    // 避免拿旧账冒充现在的心情。
    const recentCutoff = Date.now() - 2 * 24 * 60 * 60 * 1000;
    const isRecentOrRelevant = (item) => Number(item.at) >= recentCutoff || overlap(query, item.text) > 0;
    const narrative = active(data.narrative.filter((x) => visible(x, key)), query, 2, 7)
      .filter(isRecentOrRelevant);
    const concerns = hotConcerns({ key, limit: 3, minHeat: 0.12 });
    const tensions = active(data.tensions.filter((x) => visible(x, key)), query, 2, 14)
      .filter(isRecentOrRelevant);
    const text = [
      beliefs.length ? `你最近形成的看法：\n${beliefs.map((x) => `- ${x.text}`).join('\n')}` : '',
      values.length ? `你更确定的事：\n${values.map((x) => `- ${x.text}`).join('\n')}` : '',
      narrative.length ? `你怎么看这一段：\n${narrative.map((x) => `- ${x.text}`).join('\n')}` : '',
      concerns.length ? `你还放不下：\n${concerns.map((x) => `- ${x.text}`).join('\n')}` : '',
      tensions.length ? `你心里还有点冲突：\n${tensions.map((x) => `- ${x.text}`).join('\n')}` : ''
    ].filter(Boolean).join('\n\n');
    return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
  }

  function chapters() {
    const byDate = new Map();
    for (const item of data.narrative) {
      const date = new Date(Number(item.at) || Date.now()).toLocaleDateString('sv-SE');
      if (!byDate.has(date)) byDate.set(date, []);
      byDate.get(date).push(item);
    }
    return [...byDate.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, items]) => ({
        date,
        lines: items.map((item) => ({ id: item.id, text: item.text, at: item.at, confidence: item.confidence }))
      }));
  }

  function versions() {
    return (data.history || []).map((item) => ({ id: item.id, at: item.at, label: item.label }));
  }

  function revert(id) {
    const version = (data.history || []).find((item) => item.id === String(id));
    if (!version) return false;
    pushVersion('回滚前');
    data = { ...data, ...JSON.parse(JSON.stringify(version.state)), history: data.history };
    save();
    return true;
  }

  function snapshot() {
    return JSON.parse(JSON.stringify(data));
  }

  return {
    ingestReflection, recordBelief, recordValue, recordNarrative, recordConcern, recordTension,
    relevant, hotConcerns, markConcernRaised, noteConcernAddressed, resolveConcern,
    describe, snapshot, chapters, versions, revert
  };
}
