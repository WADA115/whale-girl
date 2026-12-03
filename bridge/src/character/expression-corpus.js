import fs from 'node:fs';
import path from 'node:path';

/**
 * Cross-platform expression corpus.
 * Stores short original lines from QQ, Bilibili comments, subtitles etc.
 * The actor may copy, adapt or ignore them; this is not a style rulebook.
 */
export function createExpressionCorpus({ file = '', limit = 800, logger = null, lookup = null } = {}) {
  let entries = [];
  try {
    if (file && fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(parsed)) entries = parsed;
    }
  } catch {
    entries = [];
  }
  if (!Array.isArray(entries)) entries = [];
  const lookupQueue = [];
  let lookupBusy = false;
  let lookupTimer = null;

  function needsLookup(text) {
    const value = String(text ?? '');
    // Only look up things that look like jargon/acronyms, not every sentence.
    return /[A-Za-z][A-Za-z0-9_+.-]{1,}/.test(value);
  }

  function scheduleLookup() {
    if (lookupTimer || !lookup || typeof lookup !== 'function' || !lookupQueue.length) return;
    lookupTimer = setTimeout(async () => {
      lookupTimer = null;
      if (lookupBusy) return;
      lookupBusy = true;
      try {
        while (lookupQueue.length) {
          const entry = lookupQueue.shift();
          if (!entry || entry.status !== 'pending') continue;
          try {
            const found = await lookup(entry.text);
            if (found?.source) {
              entry.status = 'verified';
              entry.meaning = String(found.meaning || found.term || '').slice(0, 160);
              entry.lookupSource = String(found.source || '').slice(0, 300);
              logger?.info('expressions.researched', { chars: entry.text.length, source: Boolean(found.source) });
            } else {
              entry.status = 'provisional';
            }
          } catch (error) {
            entry.status = 'provisional';
            logger?.warn('expressions.lookup_failed', { error: String(error?.message ?? error) });
          }
        }
        persist();
      } finally {
        lookupBusy = false;
        if (lookupQueue.length) scheduleLookup();
      }
    }, 2500);
    lookupTimer.unref?.();
  }

  function persist() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(entries.slice(-limit), null, 2) + '\n', 'utf8');
    } catch (error) {
      logger?.warn('expressions.write_failed', { error: String(error?.message ?? error) });
    }
  }

  const JUNK = /^(所以|然后|接着|这个|那个|就是|还行|没事|好的|好|对|是的|嗯|啊|哦|？+|\?+|\uff1f+)$/;

  function clean(text) {
    return String(text ?? '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/@\S+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  }

  function topicOf(text) {
    const value = String(text ?? '');
    if (/(民工|军工|国策|基建|工厂|钢铁雄心|HOI4|P社|mod|buff|开局|政治点数|部队|师团)/i.test(value)) return 'game';
    if (/(AI|大模型|模型|代码|编程|电脑|显卡|CPU|算法|提示词)/i.test(value)) return 'tech';
    if (/(工资|上班|下班|累|睡|吃|天气|周末|加班|考试|老板|同事)/.test(value)) return 'daily';
    return '';
  }

  function worth(text) {
    const value = clean(text);
    if (value.length < 3 || value.length > 80) return '';
    if (!/[\u4e00-\u9fff]/.test(value)) return '';
    if (/^[0-9\s:：\-.]+$/.test(value)) return '';
    if (JUNK.test(value)) return '';
    // Pure instructions are facts about the game, not her way of speaking.
    if (/^(先|然后|接着|再|点击|点|选|建造|造|建议|应该|可以|不要|别\s)/.test(value) && value.length > 10) return '';
    return value;
  }

  function observe({ text = '', source = '', platform = '', tags = [] } = {}) {
    const lines = String(text ?? '').split(/[\n\r。！？!?]+/);
    let added = 0;
    const now = Date.now();
    for (const line of lines) {
      const value = worth(line);
      if (!value) continue;
      if (entries.some((item) => item.text === value)) continue;
      const entry = {
        text: value,
        source: String(source || platform || 'other').slice(0, 40),
        platform: String(platform || '').slice(0, 20),
        topic: topicOf(value),
        status: needsLookup(value) && lookup ? 'pending' : 'ok',
        tags: Array.isArray(tags) ? tags.slice(0, 6) : [],
        at: now
      };
      entries.push(entry);
      if (entry.status === 'pending' && lookup) {
        lookupQueue.push(entry);
        scheduleLookup();
      }
      added += 1;
      if (entries.length > limit) entries.splice(0, entries.length - limit);
    }
    if (added) persist();
    return added;
  }

  function observeMany(items = []) {
    let added = 0;
    for (const item of items) {
      if (typeof item === 'string') added += observe({ text: item });
      else if (item) added += observe(item);
    }
    return added;
  }

  function tokens(text) {
    const value = String(text ?? '');
    const out = new Set();
    for (const word of value.toLowerCase().match(/[a-z0-9]{2,}|[\u4e00-\u9fff]{2}/g) || []) out.add(word);
    for (let i = 0; i < value.length - 1; i += 1) {
      const pair = value.slice(i, i + 2);
      if (/[\u4e00-\u9fff]{2}/.test(pair)) out.add(pair);
    }
    return out;
  }

  function describe(query = '', count = 5) {
    if (!entries.length) return '';
    const wanted = tokens(query);
    const queryTopic = topicOf(query);
    const scored = entries.map((item) => {
      const have = tokens(item.text);
      const itemTopic = item.topic || topicOf(item.text);
      // Wait for a pending lookup; if it failed, keep it as a low-priority
      // provisional line instead of blocking learning forever.
      if (item.status === 'pending') return { item, score: -1 };
      // Don't pull game jargon into a tired/daily conversation, and don't
      // inject unrelated topic lines into a specific topic either.
      if (itemTopic && itemTopic !== queryTopic) return { item, score: -1 };
      let score = 0;
      for (const token of wanted) if (have.has(token)) score += 3;
      if (itemTopic && itemTopic === queryTopic) score += 2;
      if (item.status === 'provisional') score -= 1;
      score += Math.max(0, 1 - Math.floor((Date.now() - Number(item.at || 0)) / 86400000));
      return { item, score };
    });
    scored.sort((a, b) => b.score - a.score || Number(b.item.at || 0) - Number(a.item.at || 0));
    const picked = [];
    const seenSources = {};
    for (const { item, score } of scored) {
      if (picked.length >= count) break;
      if (score < 0) continue;
      if (score === 0 && picked.length >= Math.min(3, count)) continue;
      const source = item.source || 'other';
      if ((seenSources[source] || 0) >= 2) continue;
      seenSources[source] = (seenSources[source] || 0) + 1;
      picked.push(item);
    }
    if (!picked.length) return '';
    return [
      '脑子里有时会闪过这些别人说过的句子。合场就顺口用，不顺手就丢，不必每条都用：',
      ...picked.map((item) => `- （${item.source}）${item.text}`)
    ].join('\n');
  }

  return { observe, observeMany, describe, all: () => entries.slice() };
}
