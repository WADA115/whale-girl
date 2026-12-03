import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from '../runtime/atomic.js';

/**
 * Small, intentionally loose meta-cognition store.
 *
 * This is not a report generator. It keeps a few things she is currently
 * working out: owner corrections, things she is unsure about, and her own
 * free-form notes. The actor prompt reads it; normal chat cannot write it.
 */
// P0-2 措辞分级（HOT-2 的最小形态）：把置信度数字翻译成她口头上的确定程度。
// ≥0.7「我挺确定」；0.5–0.7「我有点信但不保真」；<0.5 与非法输入「我不太确定」。
export function confidenceWording(confidence) {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return '我不太确定';
  if (confidence >= 0.7) return '我挺确定';
  if (confidence >= 0.5) return '我有点信但不保真';
  return '我不太确定';
}

// 复盘内容（自我看法/对他的判断/不确定）只在复盘后 3 天内随回合注入；
// 更早的就当成"已经过去的心境"，不再当作"现在对自己的看法"塞进提示词。
// 单条纠正/琢磨按条目 at 过滤，7 天前的旧条目自动沉底。
const REFLECT_STALE_MS = 3 * 24 * 60 * 60 * 1000;
const ITEM_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function createMetacognition({ file = '', logger = null } = {}) {
  let state = { corrections: [], notes: [], reflections: [], selfView: '', aboutOwner: '', uncertainties: [], focus: { topic: '', at: 0, prevTopic: '' }, history: [], updatedAt: 0 };
  const api = { onCorrection: null, onActivity: null };
  try {
    if (file && fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object') state = { ...state, ...parsed };
    }
  } catch (error) {
    logger?.warn('metacognition.load_failed', { error: String(error?.message ?? error) });
  }
  if (!Array.isArray(state.corrections)) state.corrections = [];
  if (!Array.isArray(state.notes)) state.notes = [];
  if (!Array.isArray(state.reflections)) state.reflections = [];
  if (!Array.isArray(state.uncertainties)) state.uncertainties = [];
  if (!Array.isArray(state.history)) state.history = [];

  // P1-5（AST-1）结构化注意：focus 惰性补齐为 { topic, at, prevTopic }。
  // 旧存档没有 focus、或类型非法/字段残缺时，一律回默认值；
  // topic 折叠空白并限长，保证 describe 追加行永远是单行。
  function normalizeFocus(value) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return {
      topic: String(source.topic ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
      at: Number(source.at) || 0,
      prevTopic: String(source.prevTopic ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
    };
  }
  state.focus = normalizeFocus(state.focus);

  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      state.updatedAt = Date.now();
      atomicWriteJson(file, state);
    } catch (error) {
      logger?.warn('metacognition.save_failed', { error: String(error?.message ?? error) });
    }
  }

  function observeUser(text, key = '') {
    const value = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (value.length < 3 || value.length > 300) return false;
    const correction = /(不对|不是这样|你错|你又|理解错|说错|记错|别装|我说的是|不是这个意思|别这样说|不要这样|你明明|骗我|没听懂|没记性|不是让你)/.test(value);
    if (!correction) return false;
    const item = { text: value, key, at: Date.now() };
    state.corrections = [...state.corrections.filter((x) => x.text !== value), item].slice(-12);
    save();
    logger?.info('metacognition.correction', { key, chars: value.length });
    try { api.onCorrection?.(value, key); } catch { /* best-effort */ }
    return true;
  }

  function remember(note, tag = 'note') {
    const value = String(note ?? '').trim();
    if (!value) return;
    state.notes = [...state.notes, { text: value.slice(0, 400), tag, at: Date.now() }].slice(-20);
    save();
  }

  // P1-5（AST-1）结构化注意：记录她此刻的注意力焦点。
  // 与当前 topic 不同才算切换：prevTopic 记旧焦点、topic 换新、at 记 now，返回 true；
  // 相同只刷新 at（返回 false）；空话题忽略（返回 false，不落盘）。
  function noteFocus(topic) {
    const value = String(topic ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!value) return false;
    const current = normalizeFocus(state.focus);
    if (value === current.topic) {
      state.focus = { ...current, at: Date.now() };
      save();
      return false;
    }
    state.focus = { topic: value, at: Date.now(), prevTopic: current.topic };
    save();
    return true;
  }

  function touchActivity() {
    try { api.onActivity?.(); } catch { /* best-effort */ }
  }

  function currentSnapshot() {
    const { history, ...rest } = state;
    return JSON.parse(JSON.stringify(rest));
  }

  function pushVersion(label = 'change') {
    state.history = [
      ...state.history,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        at: Date.now(),
        label,
        state: currentSnapshot()
      }
    ].slice(-20);
  }

  function applyReflection(text) {
    const lines = String(text ?? '').split(/\n+/).map((x) => x.trim()).filter(Boolean).slice(0, 10);
    if (!lines.length) return null;
    pushVersion('自主复盘');
    const freshUncertainties = [];
    for (const line of lines) {
      if (/^\[我\]/.test(line)) state.selfView = line.replace(/^\[我\]/, '').trim().slice(0, 240);
      else if (/^\[他\]/.test(line)) state.aboutOwner = line.replace(/^\[他\]/, '').trim().slice(0, 240);
      else if (/^\[不确定\]/.test(line)) freshUncertainties.push(line.replace(/^\[不确定\]/, '').trim().slice(0, 200));
      else state.notes = [...state.notes, { text: line.replace(/^\[[^\]]+\]/, '').trim().slice(0, 300), tag: 'reflection', at: Date.now() }].slice(-20);
    }
    // 「不确定」是每次复盘当下的完整快照：有产出就整组替换，
    // 不然几轮前的旧不确定会一直赖在列表里冒充"现在还不确定的事"。
    if (freshUncertainties.length) state.uncertainties = freshUncertainties.slice(-10);
    state.reflections = [...state.reflections, { text: lines.join('\n'), at: Date.now() }].slice(-12);
    state.reflectedAt = Date.now();
    save();
    return lines;
  }

  async function reflect({ textRouter, turns = [], card = null, logger } = {}) {
    if (!textRouter?.generate || !Array.isArray(turns) || turns.length < 2) return null;
    const recent = turns.slice(-8).map((t) => `${t.role === 'assistant' ? '我' : '他'}：${String(t.text || '').slice(0, 240)}`).join('\n');
    const system = [
      '你是鱼鱼，在私下想事情，不是写报告。',
      String(card?.identity || '').slice(0, 500),
      '看刚才的对话、主人纠正你的地方、你最近在注意的事。',
      '想清楚：你对自己怎么看、对他怎么看、哪里还不确定、下次准备怎么改。',
      '每行开头用 [我] / [他] / [不确定] / [下次] 其中一个，先写这些。',
      '如果有新的看法，可以另起几行：[信] 想法 / [值] 原则 / [牵挂] 放不下的事 / [冲突] 心里矛盾的地方。',
      '必须写一条 [叙事]，用一句话说明这一段对你意味着什么，不是复述发生了什么。',
      '总共最多 9 行。不要编造没发生的事，不要写“优点缺点改进措施”，不要客服腔。',
      '想不出来就少写。',
      state.selfView ? `你现在的自我看法：${state.selfView}` : '',
      state.aboutOwner ? `你现在对他的判断：${state.aboutOwner}` : ''
    ].filter(Boolean).join('\n');
    const user = [
      `最近对话：\n${recent}`,
      state.corrections.length ? `他纠正过你：\n${state.corrections.slice(-4).map((x) => `- ${x.text}`).join('\n')}` : '',
      '现在自己想一想。'
    ].filter(Boolean).join('\n\n');
    try {
      const generated = await textRouter.generate({ system, user, maxTokens: 600, temperature: 0.65 });
      const text = String(generated?.text || '').trim();
      if (!text) return null;
      const lines = applyReflection(text);
      logger?.info('metacognition.reflected', { lines: lines?.length || 0 });
      return lines;
    } catch (error) {
      logger?.warn('metacognition.reflect_failed', { error: String(error?.message ?? error) });
      return null;
    }
  }

  function describe(key = '') {
    // 每轮只带“够用”的自我修正信息：最多一条纠正、两条琢磨、两条不确定。
    // 复盘页仍可通过 snapshot/versions 看全量，不把整份复盘塞进聊天上下文。
    // 复盘块按 reflectedAt 保鲜（3 天），单条目按 at 保鲜（7 天），过期不注入。
    const now = Date.now();
    const reflectiveFresh = Number(state.reflectedAt) > now - REFLECT_STALE_MS;
    const corrections = state.corrections
      .filter((x) => (!key || !x.key || x.key === key) && Number(x.at || 0) > now - ITEM_TTL_MS)
      .slice(-1)
      .map((x) => `- ${String(x.text).slice(0, 180)}`);
    const notes = state.notes
      .filter((x) => Number(x.at || 0) > now - ITEM_TTL_MS)
      .slice(-2)
      .map((x) => `- ${String(x.text).slice(0, 160)}`);
    const unsure = reflectiveFresh
      ? state.uncertainties.slice(-2).map((x) => `- ${String(x).slice(0, 160)}`)
      : [];
    const focusTopic = normalizeFocus(state.focus).topic;
    return [
      corrections.length ? `他最近纠正过你：\n${corrections.join('\n')}` : '',
      reflectiveFresh && state.selfView ? `你现在对自己的看法：${String(state.selfView).slice(0, 180)}` : '',
      reflectiveFresh && state.aboutOwner ? `你现在对他的判断：${String(state.aboutOwner).slice(0, 180)}` : '',
      notes.length ? `你最近在琢磨：\n${notes.join('\n')}` : '',
      unsure.length ? `你还不确定：\n${unsure.join('\n')}` : '',
      // P0-2：只在末尾追加「你不确定的事」段（uncertainties 尾部 2 条，每条 ≤160 字）。
      // corrections 已有自己的段落（保留不动），不再重复追加；
      // 没有 uncertainties 时不追加，旧输出前缀完全不变。
      unsure.length ? `你不确定的事：\n${unsure.join('\n')}` : '',
      // P1-5：仅 focus.topic 非空时，末尾追加一行「你正在注意：<topic>」
      // （topic 已折叠空白，≤1 行）；无焦点时旧输出逐字不变。
      focusTopic ? `你正在注意：${focusTopic}` : ''
    ].filter(Boolean).join('\n\n');
  }

  function versions() {
    return state.history.map((v) => ({ id: v.id, at: v.at, label: v.label, selfView: v.state?.selfView || '', aboutOwner: v.state?.aboutOwner || '' }));
  }

  function revert(id) {
    const version = state.history.find((v) => v.id === String(id));
    if (!version) return false;
    pushVersion('回滚前');
    state = { ...state, ...JSON.parse(JSON.stringify(version.state)), history: state.history };
    state.focus = normalizeFocus(state.focus);
    save();
    logger?.info('metacognition.reverted', { id: String(id) });
    return true;
  }

  function snapshot() {
    return JSON.parse(JSON.stringify(state));
  }

  return { observeUser, touchActivity, remember, noteFocus, reflect, describe, snapshot, versions, revert };
}
