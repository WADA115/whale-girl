import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from '../runtime/atomic.js';

const FACT_LABEL = /(?:项目代号|代号|模型|阈值|端口|参数|版本|地址|接口|路径|上限|下限|上下文|温度|延迟|配置|设置|并发|超时|数据库|缓存|部署|区域|开关|视觉|key|token|url|api)/i;
const SUBJECTS = ['项目代号', '视觉模型', '部署区域', '最大并发', '搜索开关', '接口路径', '请求超时', '数据库', '缓存', '模型', '阈值', '端口', '版本', '地址', '接口', '路径', '并发', '超时', '区域', '开关', '参数', '配置', '设置'];
const DECISION = /(?:就用|决定|定成|改成|采用|走|选|先按|按)([^。！？!?\n]{2,60})/g;
const OPEN_LOOP = /(?:还没|没定|待会|回头|下次|以后|暂时不|先不|之后再)([^。！？!?\n]{2,60})/g;

function blank() {
  return { turns: 0, topic: '', facts: [], decisions: [], openLoops: [], updatedAt: 0 };
}

function cleanFact(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^[，,、；;：:\s]+|[，,、；;：:\s]+$/g, '')
    .slice(0, 120)
    .trim();
}

function isQuestionOrOpenLoop(clause) {
  return /[?？]|还没|没定|不确定|不知道|分别|什么|怎么|为什么|哪|吗|是否/.test(clause);
}

function isFiller(clause) {
  return /再补一点|继续|往下走|展开|先这样|记着|哪个细节|补哪|丢不了|都在/.test(clause);
}

function extractFacts(text) {
  const value = String(text ?? '');
  const found = [];
  for (const match of value.matchAll(/[^，。！？!?；;\n]{2,90}/g)) {
    const clause = match[0].trim();
    if (!FACT_LABEL.test(clause)) continue;
    if (isQuestionOrOpenLoop(clause)) continue;
    found.push(clause);
  }
  for (const match of value.matchAll(/\b(?:\d+(?:\.\d+)?\s*(?:k|w|%|ms|s|token|GB|MB|端口|度)|[A-Za-z][A-Za-z0-9_.:/-]{2,})\b/g)) {
    const number = match[0].trim();
    if (number.length < 2) continue;
    if (found.some((fact) => fact.includes(number))) continue;
    found.push(number);
  }
  return found;
}

function subjectOf(text) {
  const value = String(text ?? '');
  for (const subject of SUBJECTS) {
    if (value.includes(subject)) return subject;
  }
  return '';
}

function hydrateFacts(list = []) {
  for (const fact of list) {
    if (!fact.subject) fact.subject = subjectOf(fact.text);
    if (!fact.status) fact.status = 'current';
  }
  return list;
}

function pushFact(list, text, turn, limit = 80) {
  const value = cleanFact(text);
  if (!value || value.length < 3) return null;
  const at = Date.now();
  const existing = list.find((item) => item.text === value);
  if (existing) {
    existing.at = at;
    existing.turn = turn;
    existing.status = 'current';
    return existing;
  }
  const subject = subjectOf(value);
  if (subject) {
    for (const old of list) {
      if (old.status === 'superseded' || old.subject !== subject) continue;
      if (old.text === value) continue;
      old.status = 'superseded';
      old.supersededBy = value;
      old.supersededAt = at;
    }
  }
  const item = { text: value, subject, status: 'current', turn, at };
  list.push(item);
  if (list.length > limit) list.splice(0, list.length - limit);
  return item;
}

function pushUnique(list, text, turn, limit = 30) {
  const value = cleanFact(text);
  if (!value || value.length < 3) return;
  const existing = list.find((item) => item.text === value);
  if (existing) {
    existing.at = Date.now();
    existing.turn = turn;
    return;
  }
  list.push({ text: value, turn, at: Date.now() });
  if (list.length > limit) list.splice(0, list.length - limit);
}

export function createConversationState({ file = '', logger = null } = {}) {
  let data = {};
  try {
    if (file && fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object') data = parsed.chats && typeof parsed.chats === 'object' ? parsed : { chats: {} };
    }
  } catch (error) {
    logger?.warn('conversation_state.load_failed', { error: String(error?.message ?? error) });
  }
  if (!data.chats) data.chats = {};

  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      atomicWriteJson(file, data);
    } catch (error) {
      logger?.warn('conversation_state.save_failed', { error: String(error?.message ?? error) });
    }
  }

  function get(key) {
    const name = String(key || 'unknown');
    if (!data.chats[name]) data.chats[name] = blank();
    hydrateFacts(data.chats[name].facts || []);
    return data.chats[name];
  }

  /**
   * Deterministic state extraction. This is intentionally conservative: if the
   * user did not phrase it as a fact/decision/open loop, it is not promoted.
   * The raw transcript remains the source of truth.
   */
  function observe(key, { userText = '', assistantText = '' } = {}) {
    const text = String(userText ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return get(key);
    const state = get(key);
    state.turns += 1;
    state.updatedAt = Date.now();
    if (text.length >= 3 && !isQuestionOrOpenLoop(text) && !/^(?:嗯|哦|好|在吗|你好|晚安|早安)[。！？!?]?$/.test(text)) {
      state.topic = text.slice(0, 80);
    }
    const turn = state.turns;
    const wholeQuestion = /[?？]\s*$/.test(text);
    if (!wholeQuestion) {
      for (const fact of extractFacts(text)) {
        if (isFiller(fact)) continue;
        pushFact(state.facts, fact, turn);
      }
    }
    for (const match of text.matchAll(DECISION)) pushUnique(state.decisions, match[0], turn, 12);
    for (const match of text.matchAll(OPEN_LOOP)) pushUnique(state.openLoops, match[0], turn, 12);
    if (assistantText) {
      // No fact extraction from her own wording: the assistant can be wrong.
      state.topic = state.topic || text.slice(0, 80);
    }
    save();
    return state;
  }

  function describe(key, { maxChars = 900 } = {}) {
    const state = get(key);
    const currentFacts = state.facts.filter((item) => item.status !== 'superseded');
    const lines = [
      state.topic ? `当前话题：${state.topic}` : '',
      currentFacts.length ? `已确认（以这些为准）：\n${currentFacts.slice(-24).map((item) => `- ${item.text}`).join('\n')}` : '',
      state.decisions.length ? `已决定：\n${state.decisions.slice(-4).map((item) => `- ${item.text}`).join('\n')}` : '',
      state.openLoops.length ? `还没定：\n${state.openLoops.slice(-4).map((item) => `- ${item.text}`).join('\n')}` : ''
    ].filter(Boolean).join('\n');
    return lines.length > maxChars ? `${lines.slice(0, maxChars - 1)}…` : lines;
  }

  function snapshot() {
    return JSON.parse(JSON.stringify(data));
  }

  return { observe, describe, snapshot };
}
