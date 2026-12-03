import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from '../runtime/atomic.js';

function blank() {
  return { summary: '', lastAt: 0, updatedAt: 0 };
}

export function createConversationSummaries({
  file = '',
  logger = null,
  minTurns = 12,
  maxNewTurns = 40,
  maxChars = 240
} = {}) {
  let data = {};
  try {
    if (file && fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed?.chats && typeof parsed.chats === 'object') data = parsed;
    }
  } catch (error) {
    logger?.warn('conversation_summary.load_failed', { error: String(error?.message ?? error) });
  }
  if (!data.chats) data.chats = {};
  const busy = new Set();

  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      atomicWriteJson(file, data);
    } catch (error) {
      logger?.warn('conversation_summary.save_failed', { error: String(error?.message ?? error) });
    }
  }

  function get(key) {
    const name = String(key || 'unknown');
    if (!data.chats[name]) data.chats[name] = blank();
    return data.chats[name];
  }

  function describe(key) {
    const state = get(key);
    if (!state.summary) return '';
    return `更早的对话摘要：${String(state.summary).slice(0, maxChars)}`;
  }

  function unsummarized(turns = []) {
    const list = Array.isArray(turns) ? turns : [];
    return list.filter((turn) => Number(turn?.at || 0) > 0 && String(turn?.text || '').trim());
  }

  async function maybeSummarize({ key = '', turns = [], router = null, facts = '' } = {}) {
    if (!router?.generate || busy.has(key)) return null;
    const state = get(key);
    const pending = unsummarized(turns).filter((turn) => Number(turn.at) > Number(state.lastAt || 0));
    if (pending.length < Math.max(4, Number(minTurns) || 12)) return null;
    const batch = pending.slice(-Math.max(4, Number(maxNewTurns) || 40));
    busy.add(key);
    try {
      const conversation = batch.map((turn) => `${turn.role === 'assistant' ? '我' : '他'}：${String(turn.text).slice(0, 300)}`).join('\n');
      const system = [
        '你是鱼鱼的记忆整理器，不是聊天对象。',
        '把旧对话压缩成一段可供以后回忆的摘要，只保留：聊了什么、确认的事实、已经决定的事、还没解决的事。',
        '不要评价，不要写建议，不要写“用户/助手”，不要 Markdown。',
        '已确认事实优先于旧摘要；事实里有的参数不能写成“还没定”。',
        '控制在 80～160 个汉字。宁可少写，也不要编造。'
      ].join('\n');
      const user = [
        facts ? `已确认事实（以这些为准）：\n${facts}` : '',
        state.summary ? `旧摘要：\n${state.summary}` : '',
        `新增对话：\n${conversation}`
      ].filter(Boolean).join('\n\n');
      const result = await router.generate({ system, user, maxTokens: 320, temperature: 0.3 });
      const text = String(result?.text || '').replace(/\s+/g, ' ').trim().slice(0, maxChars);
      if (!text) return null;
      state.summary = text;
      state.lastAt = Number(batch[batch.length - 1].at) || state.lastAt;
      state.updatedAt = Date.now();
      save();
      logger?.info('conversation_summary.updated', { key, turns: batch.length, chars: text.length });
      return text;
    } catch (error) {
      logger?.warn('conversation_summary.failed', { key, error: String(error?.message ?? error) });
      return null;
    } finally {
      busy.delete(key);
    }
  }

  function snapshot() {
    return JSON.parse(JSON.stringify(data));
  }

  return { maybeSummarize, describe, snapshot };
}
