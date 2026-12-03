import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig, ROOT } from '../src/config.js';
import { createMemoryStore } from '../src/memory/store.js';
import { createMindStore } from '../src/mind/store.js';

// 夜间巩固：记忆衰减 + 从日记增量抽取长期事实入库。
// 由 watchdog 在每天 01:30 后第一次开机补跑（watchdog 的当日标记在 state/daily-jobs.json，
// 本脚本自己的当日标记写在 state/memory/memory.db 的 meta 表，二者互不依赖）。
// 也可手动跑：node scripts/consolidate-nightly.mjs [--force] [--dry]
//   --force：忽略今天已跑过的标记（meta.lastConsolidatedAt），重跑一次。
//   --dry：只打印计划；不写任何文件（含日志）、不调用模型、不打开可写连接。
// 行为约定：
//   - 标记：meta.lastConsolidatedAt = 今天（yyyy-mm-dd，本地时区）；已跑且无 --force → 退出 0 跳过。
//   - 衰减：动态 import src/memory/decay.js，createMemoryDecay({store,logger}).run({now})；
//     模块不存在/失败 → 跳过衰减继续跑（打印注明）。
//   - 抽取：diary.json 里 at > meta.consolidatedDiaryUpToAt（首次 0）的条目，最多最近 20 条；
//     按行解析为事实（最多 5 条）。模型不可用/超时 → 跳过抽取，退出码 0 并注明 degraded。
//   - 入库：动态 import src/memory/writer.js，createMemoryWriter({store,logger}).addExtractedFacts(facts)；
//     返回的 conflicts 追加写 state/memory/conflicts.json（原子写）。
//   - consolidatedDiaryUpToAt 只在「抽取成功且 writer 入库成功」时推进到最大日记 at；
//     任一步降级都下次重试同一批，不丢日记。
//   - 写文件一律原子写（先 .tmp 再 rename）；日志 console + state/logs/consolidate-nightly.log。
//   - 怀旧重放（P1-2 后半，H17）：mood 负面（sad/anxious/angry）→ 挑 1-2 条 importance≥6 的
//     正向旧事（tags 含 affection 或 text 正向）→ 零调用拼 nostalgia 种子「想起那次…」→ addSeeds；
//     检索失败/无候选 → 跳过继续（模型润色路径按成本约束不启用）。
//   - 反事实想象（P2-3，H16+E14）：cause-effect.json 最近 1 条 negative/ignored 三元组 → 一次小调用
//     （maxTokens≤200、temperature 0.7）生成 1 条 → counterfactuals.json（滚动保留 10 条）；
//     无数据/模型失败 → 跳过不阻塞 meta 推进。
//   - 模型访问照抄 scripts/weekly-archive.mjs：loadConfig 合并 secrets、models.active 排序、
//     OpenAI 风格 POST /chat/completions + Bearer + AbortSignal.timeout、剥离 <think>。

const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const dry = args.has('--dry');

const memoryDbFile = path.join(ROOT, 'state', 'memory', 'memory.db');
const diaryFile = path.join(ROOT, 'state', 'diary.json');
const conflictsFile = path.join(ROOT, 'state', 'memory', 'conflicts.json');
const rehearsalLinesFile = path.join(ROOT, 'state', 'memory', 'rehearsal-lines.json');
const logFile = path.join(ROOT, 'state', 'logs', 'consolidate-nightly.log');

function log(message) {
  const line = `${new Date().toISOString()} ${message}`;
  console.log(line);
  if (!dry) {
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.appendFileSync(logFile, line + '\n', 'utf8');
    } catch { }
  }
}

// 原子写：先写 .tmp 再 rename（参考 src/runtime/atomic.js 与 weekly-archive.mjs）。
function atomicWriteFile(file, data) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.writeFileSync(tmp, data, 'utf8');
    fs.renameSync(tmp, file);
  } catch (error) {
    try { fs.rmSync(tmp, { force: true }); } catch { }
    throw error;
  }
}

// ---------- 纯函数（供测试；脚本直接跑不受影响） ----------

export const EXTRACT_SYSTEM = '你是替鱼鱼整理旧记忆的人。从她的日记里挑出值得她长期记住的事实（关于主人的偏好/约定/发生过的重要事），每条一行，最多 5 条；不要编日记里没有的；没有就输出『无』。';

// 本地时区 yyyy-mm-dd（与 watchdog/daily-jobs.json 的日期口径一致）。
export function localDateKey(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 标记逻辑：今天没跑过（或 --force）才需要跑。
export function shouldConsolidate({ lastConsolidatedAt, now = new Date(), force = false } = {}) {
  if (force) return true;
  return String(lastConsolidatedAt ?? '') !== localDateKey(now);
}

// 日记增量：at > upToAt 的条目，按 at 升序，最多最近 max 条。
export function selectDiaryEntries(items = [], upToAt = 0, max = 20) {
  const upTo = Number(upToAt) || 0;
  const limit = Math.max(1, Math.floor(Number(max) || 20));
  return (Array.isArray(items) ? items : [])
    .map((item) => ({ ...item, at: Number(item?.at) || 0 }))
    .filter((item) => item.at > upTo)
    .sort((a, b) => a.at - b.at)
    .slice(-limit);
}

// 本次处理后 consolidatedDiaryUpToAt 的新值 = 新条目最大 at（没有新条目则保持原值）。
export function nextDiaryUpToAt(selected = [], previous = 0) {
  const prev = Number(previous) || 0;
  return (Array.isArray(selected) ? selected : []).reduce(
    (m, item) => Math.max(m, Number(item?.at) || 0),
    prev
  );
}

// 抽取用的 user prompt：日记原文（每条截 300 字）+ 输出要求（含上限 5 条）。
export function buildExtractPrompt(diaryEntries) {
  const list = Array.isArray(diaryEntries) ? diaryEntries : [];
  const lines = list.map((entry, index) => {
    const text = String(entry?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const date = String(entry?.date ?? '');
    return `${index + 1}. ${date ? `(${date}) ` : ''}${text}`;
  });
  return [
    `【日记】（共 ${lines.length} 条，按时间顺序）`,
    ...lines,
    '',
    '【要求】只挑值得长期记住的事实，每行一条，最多 5 条；没有就输出「无」。'
  ].join('\n');
}

// 模型输出按行解析：去空行、去「无」、去序号/列表前缀 → 事实数组。
export function parseExtractedFacts(rawText) {
  if (rawText == null) return [];
  const out = [];
  for (const raw of String(rawText).split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    line = line.replace(/^\s*(?:\d{1,3}[.、．)）]\s*|[-*•·]\s*)/, '').trim();
    if (!line) continue;
    if (/^无[。．.!！\s]*$/.test(line)) continue;
    out.push(line);
  }
  return out;
}

// ---------- 思绪漫游（P0-3：夜间一次小调用，睡前发呆产出 1-3 条种子） ----------

// 系统提示按 §5.2 原文精神：睡前发呆，不解决问题、不下结论，自由联想。
export const WANDER_SYSTEM = '这是睡前发呆，不是工作报告。不需要解决任何问题、不需要下结论。从上面的材料里任选一两件起头，自由联想：它让你想到什么、心情会往哪飘、想跟他说什么又没说、明天可能会想聊什么。输出 1-3 条，每条一行，格式 [念头]/[心情]/[话题]。';

// 漫游 user prompt：各输入段 + 睡前发呆精神 + 输出格式要求。
export function buildWanderPrompt({ summaryText = '', moodText = '', concernsText = '', memoryText = '', undercurrentText = '' } = {}) {
  const cap = (value, max = 1200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const sections = [];
  const push = (title, value) => {
    const text = cap(value);
    if (text) sections.push(title, text);
  };
  push('【昨天】', summaryText);
  push('【现在的心情】', moodText);
  push('【放不下的】', concernsText);
  push('【旧事】', memoryText);
  push('【没说完的暗流】', undercurrentText);
  sections.push('', '【要求】这是睡前发呆，不是工作报告：不需要解决任何问题、不需要下结论。从上面的材料里任选一两件起头，自由联想。输出 1-3 条，每条一行，格式 [念头]/[心情]/[话题]。');
  return sections.join('\n');
}

// 解析模型输出 → 种子数组（最多 3 条）：行首 [念头]/[心情]/[话题]（也认【】），
// 非法行丢弃；先剥 <think> 与代码围栏。
export function parseWanderSeeds(rawText) {
  if (rawText == null) return [];
  const TYPE_MAP = { 念头: 'thought', 心情: 'moodShift', 话题: 'topicSeed' };
  const text = stripThink(rawText);
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^```/.test(line)) continue;
    const match = line.match(/^[\[【]\s*(念头|心情|话题)\s*[\]】]\s*[:：\-—]?\s*(.+)$/);
    if (!match) continue;
    const body = String(match[2]).trim().replace(/^[:：\-—]\s*/, '').trim();
    if (!body) continue;
    out.push({ type: TYPE_MAP[match[1]], text: body });
    if (out.length >= 3) break;
  }
  return out;
}

// ---------- 怀旧重放 + 反事实想象（P1-2 后半 / P2-3 纯函数） ----------

// 负面 mood 判定（P1-2 后半触发条件）：mood.json 可能带显式 label；旧格式只有
// valence/arousal，按 src/persona/mood.js 的 labelOf 判定顺序推导；缺失/非法 → calm。
export function moodLabelOf(state) {
  if (!state || typeof state !== 'object') return 'calm';
  const explicit = String(state.label ?? '').toLowerCase();
  if (['sad', 'anxious', 'angry', 'affection', 'calm'].includes(explicit)) return explicit;
  const valence = Number(state.valence);
  const arousal = Number(state.arousal);
  if (!Number.isFinite(valence) || !Number.isFinite(arousal)) return 'calm';
  if (valence <= -0.3 && arousal >= 0.55) return 'angry';
  if (valence <= -0.3) return 'sad';
  if (valence >= 0.3 && arousal >= 0.55) return 'affection';
  if (valence >= 0.3) return 'calm';
  if (arousal >= 0.7) return 'anxious';
  return 'calm';
}

const NEGATIVE_MOOD_LABELS = new Set(['sad', 'anxious', 'angry']);

// 正向旧事线索：tags 含 affection 或文本命中正向词（H17 翻好旧账的筛选口径）。
const POSITIVE_TEXT_RE = /开心|高兴|喜欢|笑|暖|甜|夸|贴贴|抱|温柔|可爱|棒|宠|安心|一起/;

// 候选旧事：importance≥6、正向（tags 含 affection 或 text 命中正向词），按 importance 取前 2 条。
export function selectNostalgiaRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => {
      if (!row || typeof row !== 'object') return false;
      const text = String(row.text ?? '').replace(/\s+/g, ' ').trim();
      if (!text) return false;
      if ((Number(row.importance) || 0) < 6) return false;
      const tags = Array.isArray(row.tags) ? row.tags.map(String) : [];
      if (tags.includes('affection')) return true;
      return POSITIVE_TEXT_RE.test(text);
    })
    .sort((a, b) => (Number(b.importance) || 0) - (Number(a.importance) || 0))
    .slice(0, 2);
}

// 旧事条目 → nostalgia 种子文案：零调用拼「想起那次…」，超 240 字截断加省略号；
// 非法条目（非对象/空文本）→ null。模型润色路径按成本约束不启用。
export function buildNostalgiaSeed(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const text = String(entry.text ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const body = text.length > 240 ? `${text.slice(0, 240)}…` : text;
  return `想起那次${body}`;
}

// 反事实想象系统提示（P2-3）：复盘不是自责，练习更会说话；一次只产出一条。
export const COUNTERFACTUAL_SYSTEM = '你是鱼鱼，睡前做一次反事实想象：复盘上次说过的话，想象换一种说法会怎样。这不是自责，是练习更会说话。只输出一条，格式「如果我上次那样说，他大概会…」，不要解释。';

// 三元组（她发起→对方反应→她情绪变化）→ 反事实 prompt：兼容常见字段名
// （said/initiated/initiatedText/text、reaction/response/result、mood/emotion/effect/
// moodAfter/moodBefore，与 src/character/cause-effect.js 的三元组字段对齐）；
// 发起与反应都空 → null。
export function buildCounterfactualPrompt(record) {
  if (!record || typeof record !== 'object') return null;
  const said = String(record.said ?? record.initiated ?? record.initiatedText ?? record.text ?? '').replace(/\s+/g, ' ').trim();
  const reaction = String(record.reaction ?? record.response ?? record.result ?? '').replace(/\s+/g, ' ').trim();
  const mood = String(record.mood ?? record.emotion ?? record.effect ?? record.moodAfter ?? record.moodBefore ?? '').replace(/\s+/g, ' ').trim();
  if (!said && !reaction) return null;
  const lines = [];
  if (said) lines.push(`上次我说了：${said}`);
  if (reaction) lines.push(`他的反应：${reaction}`);
  if (mood) lines.push(`我后来的心情：${mood}`);
  lines.push('', '要求：只输出一条反事实想象，格式「如果我上次那样说，他大概会…」；只输出这一句，不要解释。');
  return lines.join('\n');
}

// 模型输出 → 1 条反事实：剥 think/围栏，取第一条有效行（去掉序号/列表前缀），
// 截 300 字；没有有效行 → null。
export function parseCounterfactual(rawText) {
  if (rawText == null) return null;
  const text = stripThink(rawText);
  for (const raw of String(text).split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || /^```/.test(line)) continue;
    line = line.replace(/^\s*(?:\d{1,3}[.、．)）]\s*|[-*•·]\s*)/, '').trim();
    if (!line) continue;
    return line.slice(0, 300);
  }
  return null;
}

// ---------- 模型调用（照抄 weekly-archive.mjs） ----------

const stripThink = (text) => String(text ?? '')
  .replace(/<think>[\s\S]*?<\/think>/gi, '')
  .replace(/<think>[\s\S]*/gi, '')
  .replace(/<\/?think>/gi, '')
  .trim();

// loadConfig 合并 config.json 与 secrets.json：apiKey 取 provider.apiKey
// 或 process.env[apiKeyEnv]（watchdog 启动时已把用户级 DEEPSEEK_API_KEY 放进 env）
// 或 secrets.deepseekApiKey。active 模型排最前（与 app.js 的 textRouter 一致）。
function buildProviders() {
  try {
    const { config } = loadConfig();
    const activeId = String(config.models?.active || '');
    const providers = [...(config.models?.text || [])]
      .map((provider) => ({ ...provider, reasoningEffort: config.models?.effort || '' }))
      .sort((a, b) => (a.id === activeId ? -1 : b.id === activeId ? 1 : 0));
    return providers;
  } catch (error) {
    log(`loadConfig 失败：${String(error?.message ?? error).slice(0, 160)}（模型抽取将降级跳过）`);
    return [];
  }
}

async function generateText({ system, user, maxTokens = 1600, temperature = 0.4 }) {
  const providers = buildProviders();
  const errors = [];
  for (const provider of providers) {
    if (!provider.apiKey) { errors.push(`${provider.id}: missing api key`); continue; }
    try {
      const headers = { 'content-type': 'application/json', authorization: `Bearer ${provider.apiKey}` };
      if (provider.reasoningEffort) headers['x-reasoning-effort'] = String(provider.reasoningEffort);
      const response = await fetch(`${String(provider.baseURL).replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: provider.model,
          messages: [
            ...(system ? [{ role: 'system', content: system }] : []),
            { role: 'user', content: user }
          ],
          max_tokens: maxTokens,
          temperature
        }),
        signal: AbortSignal.timeout(Number(provider.timeoutMs) || 15000)
      });
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`http ${response.status}${body ? ': ' + body.slice(0, 200) : ''}`);
      }
      const data = await response.json();
      const text = stripThink(data?.choices?.[0]?.message?.content);
      if (!text) throw new Error('empty response');
      return { text, provider: provider.id };
    } catch (error) {
      errors.push(`${provider.id}: ${String(error?.message ?? error).slice(0, 160)}`);
    }
  }
  throw new Error(`所有模型都失败：${errors.join(' | ') || '无可用模型'}`);
}

// ---------- meta（createMemoryStore 未暴露 meta，直接开同一库读写，表结构与 store.js 一致） ----------

function openMetaDb(readOnly = false) {
  try {
    const db = new DatabaseSync(memoryDbFile, readOnly ? { readOnly: true } : {});
    try {
      db.exec('PRAGMA busy_timeout = 2000');
      if (!readOnly) db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
      return db;
    } catch (error) {
      try { db.close(); } catch { }
      throw error;
    }
  } catch (error) {
    log(`memory.db ${readOnly ? '只读' : ''}打开失败（${readOnly ? '按未跑过处理' : 'meta 标记将失效'}）：${String(error?.message ?? error).slice(0, 160)}`);
    return null;
  }
}

function metaGet(db, key) {
  if (!db) return null;
  try { return db.prepare('SELECT value FROM meta WHERE key = ?').get(String(key))?.value ?? null; }
  catch (error) {
    log(`meta 读取 ${key} 失败：${String(error?.message ?? error).slice(0, 160)}`);
    return null;
  }
}

function metaSet(db, key, value) {
  if (!db) return false;
  try {
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(String(key), String(value ?? ''));
    return true;
  } catch (error) {
    log(`meta 写入 ${key} 失败：${String(error?.message ?? error).slice(0, 160)}`);
    return false;
  }
}

function closeMetaDb(db) {
  try { db?.close(); } catch { }
}

// ---------- 输入 ----------

function readDiary() {
  try {
    const doc = JSON.parse(fs.readFileSync(diaryFile, 'utf8'));
    if (Array.isArray(doc)) return doc;
    return Array.isArray(doc?.items) ? doc.items : [];
  } catch {
    return [];
  }
}

// ---------- 衰减 / 入库（并行开发中的模块，动态 import，缺失时降级继续） ----------

const logger = {
  warn: (name, info) => log(`[warn] ${name}${info ? ' ' + String(JSON.stringify(info) ?? '').slice(0, 200) : ''}`)
};

async function runDecay(store, nowMs) {
  const file = path.join(ROOT, 'src', 'memory', 'decay.js');
  if (!fs.existsSync(file)) {
    log('decay 模块尚不存在（并行开发中），跳过衰减（继续跑）');
    return;
  }
  try {
    const mod = await import(pathToFileURL(file).href);
    if (typeof mod.createMemoryDecay !== 'function') throw new Error('没有 createMemoryDecay 导出');
    const decay = mod.createMemoryDecay({ store, logger });
    const result = await decay.run({ now: nowMs });
    log(`衰减完成：decayed=${result?.decayed ?? '?'} archived=${result?.archived ?? '?'}`);
  } catch (error) {
    log(`衰减跳过（模块不可用）：${String(error?.message ?? error).slice(0, 200)}`);
  }
}

// 返回 { ok, conflicts }：ok=false 表示 writer 缺失/失败（下次重试同批日记）。
async function importFacts(store, facts, embedFn) {
  const file = path.join(ROOT, 'src', 'memory', 'writer.js');
  if (!fs.existsSync(file)) {
    log('writer 模块尚不存在（并行开发中），跳过事实入库（degraded，日记下次重试）');
    return { ok: false, conflicts: [] };
  }
  try {
    const mod = await import(pathToFileURL(file).href);
    if (typeof mod.createMemoryWriter !== 'function') throw new Error('没有 createMemoryWriter 导出');
    // 嵌入函数优先外部传入，否则自建 Ollama 嵌入器（仲裁需要向量）
    let embed = embedFn || null;
    if (!embed) {
      try {
        const embedMod = await import(pathToFileURL(path.join(ROOT, 'src', 'memory', 'embed.js')).href);
        const { config } = loadConfig();
        embed = embedMod.createOllamaEmbedder({
          url: config.retrieval?.embedUrl || 'http://127.0.0.1:11434',
          model: config.retrieval?.embedModel || 'bge-m3',
          timeoutMs: 45000,
          logger
        }).embed;
      } catch (error) {
        log(`嵌入器不可用，仲裁降级为直接写入：${String(error?.message ?? error).slice(0, 120)}`);
      }
    }
    const writer = mod.createMemoryWriter({ store, embedFn: embed, logger });
    const result = await writer.addExtractedFacts(facts);
    const conflicts = Array.isArray(result?.conflicts) ? result.conflicts : [];
    log(`writer 入库完成：${JSON.stringify({ added: result?.added ?? '?', conflicts: conflicts.length }).slice(0, 200)}`);
    return { ok: true, conflicts };
  } catch (error) {
    log(`writer 入库失败（degraded，日记下次重试）：${String(error?.message ?? error).slice(0, 200)}`);
    return { ok: false, conflicts: [] };
  }
}

function appendConflicts(items) {
  if (!Array.isArray(items) || !items.length) return;
  let doc = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(conflictsFile, 'utf8'));
    if (Array.isArray(parsed)) doc = parsed;
  } catch { }
  const at = Date.now();
  for (const item of items) {
    doc.push({
      text: String(item?.text ?? '').slice(0, 500),
      similar: item?.similar ?? null,
      at: Number(item?.at) || at
    });
  }
  atomicWriteFile(conflictsFile, JSON.stringify(doc, null, 2) + '\n');
}

// 复述台词生成：due 的复述条目 → 模型写「自然想起」台词 → state/memory/rehearsal-lines.json。
// 模型不可用/模块缺失 → 跳过并 log（degraded 不阻断 meta 推进；复述明晚再生成）。
async function runRehearsalLines(store) {
  let due = [];
  try {
    due = Array.isArray(store?.dueRehearsals) ? store.dueRehearsals(Date.now(), 8) : [];
  } catch (error) {
    log(`dueRehearsals 读取失败，跳过复述台词：${String(error?.message ?? error).slice(0, 160)}`);
    return;
  }
  if (!due.length) {
    log('没有到期的复述条目，跳过复述台词生成');
    return;
  }
  const file = path.join(ROOT, 'src', 'memory', 'rehearsal.js');
  if (!fs.existsSync(file)) {
    log('rehearsal 模块尚不存在（并行开发中），跳过复述台词生成');
    return;
  }
  try {
    const entries = [];
    for (const row of due) {
      const id = String(row?.entryId ?? '').trim();
      if (!id) continue;
      const entry = typeof store?.get === 'function' ? store.get(id) : null;
      if (entry && String(entry.text ?? '').trim()) entries.push({ id, text: String(entry.text).trim() });
    }
    if (!entries.length) {
      log('到期复述条目没有可用的记忆文本，跳过复述台词生成');
      return;
    }
    const mod = await import(pathToFileURL(file).href);
    if (typeof mod.buildLinesPrompt !== 'function' || typeof mod.parseLines !== 'function') {
      throw new Error('rehearsal 模块缺少 buildLinesPrompt/parseLines 导出');
    }
    const prompt = mod.buildLinesPrompt(entries);
    const result = await generateText({ system: prompt.system, user: prompt.user, maxTokens: 400, temperature: 0.7 });
    const lines = mod.parseLines(result.text, entries)
      .map((line) => ({ entryId: String(line?.entryId ?? ''), text: String(line?.text ?? '').trim() }))
      .filter((line) => line.entryId && line.text); // 只保留非空行
    atomicWriteFile(rehearsalLinesFile, JSON.stringify({ at: Date.now(), lines }, null, 2) + '\n');
    if (lines.length) {
      log(`复述台词生成完成（${result.provider}）：${lines.length}/${entries.length} 条 → ${path.relative(ROOT, rehearsalLinesFile)}`);
    } else {
      log(`复述台词生成完成（${result.provider}）：本次 0 条，已写空列表 → ${path.relative(ROOT, rehearsalLinesFile)}`);
    }
  } catch (error) {
    log(`复述台词生成跳过（degraded，明晚再生成）：${String(error?.message ?? error).slice(0, 200)}`);
  }
}

// ---------- 思绪漫游输入（P0-3） ----------

const mindBase = path.join(ROOT, 'state', 'mind');
const moodFile = path.join(ROOT, 'state', 'persona', 'mood.json');
const attitudeFile = path.join(ROOT, 'state', 'persona', 'attitude.json');
const selfModelFile = path.join(ROOT, 'state', 'self-model.json');
const undercurrentFile = path.join(mindBase, 'undercurrent.md');
const seedsFile = path.join(mindBase, 'seeds.json');

function readTextFile(file) {
  try { return fs.readFileSync(file, 'utf8').trim(); } catch { return ''; }
}

// 昨日对话摘要：diary 里 date = 昨天的条目；没有则回退最近 3 条。
function wanderSummary() {
  const diary = readDiary();
  const ymd = localDateKey(new Date(Date.now() - 86400e3));
  const yesterday = diary.filter((item) => String(item?.date ?? '') === ymd);
  const pool = yesterday.length ? yesterday : diary.slice(-3);
  return pool.map((item) => String(item?.text ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

// 当前 mood/attitude：state/persona/mood.json + attitude.json（缺失/损坏 → 空）。
function wanderMood() {
  const parts = [];
  try {
    const mood = JSON.parse(fs.readFileSync(moodFile, 'utf8'));
    if (mood && typeof mood === 'object') {
      const valence = Number(mood.valence);
      const arousal = Number(mood.arousal);
      if (Number.isFinite(valence) || Number.isFinite(arousal)) {
        parts.push(`valence=${Number.isFinite(valence) ? valence : '?'}，arousal=${Number.isFinite(arousal) ? arousal : '?'}`);
      }
      if (String(mood.rumination ?? '').trim()) parts.push(`惦记：${String(mood.rumination).trim()}`);
      if (String(mood.lastReason ?? '').trim()) parts.push(`最近一次心情变化：${String(mood.lastReason).trim()}`);
    }
  } catch { }
  try {
    const attitude = JSON.parse(fs.readFileSync(attitudeFile, 'utf8'));
    if (attitude && typeof attitude === 'object' && !Array.isArray(attitude) && Object.keys(attitude).length) {
      parts.push(`态度：${JSON.stringify(attitude).slice(0, 400)}`);
    }
  } catch { }
  return parts.join('；');
}

// hotConcerns：state/self-model.json 的 concerns（最多 5 条）。
function wanderConcerns() {
  try {
    const doc = JSON.parse(fs.readFileSync(selfModelFile, 'utf8'));
    const concerns = Array.isArray(doc?.concerns) ? doc.concerns : [];
    return concerns.map((item) => String(item?.text ?? '').trim()).filter(Boolean).slice(0, 5).join('\n');
  } catch {
    return '';
  }
}

// 记忆检索的 top 旧事：按 importance 取前 5 条（store 缺失/失败 → 空）。
function wanderMemory(store) {
  try {
    const rows = (typeof store?.all === 'function' ? store.all({ state: 'active', limit: 300 }) : []) || [];
    return rows
      .filter((row) => String(row?.text ?? '').trim())
      .sort((a, b) => (Number(b?.importance) || 0) - (Number(a?.importance) || 0))
      .slice(0, 5)
      .map((row) => String(row.text).replace(/\s+/g, ' ').trim().slice(0, 200))
      .join('\n');
  } catch {
    return '';
  }
}

// undercurrent.md 尾部（最多 600 字）。
function wanderUndercurrent() {
  const text = readTextFile(undercurrentFile);
  return text.length > 600 ? text.slice(text.length - 600) : text;
}

// 思绪漫游：模型写 1-3 条种子 → state/mind/seeds.json（addSeeds 合并去重裁剪）。
// 模型不可用/无 key/输出无合法行 → log 后继续，不阻塞 nightly 其他步骤。
async function runWander(memoryStore) {
  const nowMs = Date.now();
  let mindStore = null;
  try {
    mindStore = createMindStore({ root: mindBase, logger });
  } catch (error) {
    log(`思绪漫游跳过（mind store 不可用）：${String(error?.message ?? error).slice(0, 160)}`);
    return;
  }
  const prompt = buildWanderPrompt({
    summaryText: wanderSummary(),
    moodText: wanderMood(),
    concernsText: wanderConcerns(),
    memoryText: wanderMemory(memoryStore),
    undercurrentText: wanderUndercurrent()
  });
  try {
    const result = await generateText({ system: WANDER_SYSTEM, user: prompt, maxTokens: 400, temperature: 0.8 });
    const seeds = parseWanderSeeds(result.text)
      .map((seed) => ({ ...seed, source: 'wander', createdAt: nowMs, ttl: 48 * 60 * 60 * 1000 }));
    if (!seeds.length) {
      log(`思绪漫游完成（${result.provider}）：输出没有合法的 [念头]/[心情]/[话题] 行，未写入种子`);
      return;
    }
    const saved = mindStore.addSeeds(seeds, nowMs);
    log(`思绪漫游完成（${result.provider}）：${seeds.length} 条种子已写入，库内共 ${saved.length} 条 → ${path.relative(ROOT, seedsFile)}`);
  } catch (error) {
    log(`模型不可用/超时，跳过思绪漫游（degraded，不影响其他步骤）：${String(error?.message ?? error).slice(0, 200)}`);
  }
}

// ---------- 怀旧重放（P1-2 后半，H17：负面情绪时翻好旧账调节情绪） ----------

const counterfactualsFile = path.join(mindBase, 'counterfactuals.json');
const causeEffectFile = path.join(ROOT, 'state', 'metacognition', 'cause-effect.json');

function currentMoodState() {
  try { return JSON.parse(fs.readFileSync(moodFile, 'utf8')); } catch { return null; }
}

// dry 预览专用：只读连接取 active 旧事候选（dry 契约不允许打开可写连接）。
function readNostalgiaCandidates() {
  let db = null;
  try {
    db = new DatabaseSync(memoryDbFile, { readOnly: true });
    return db.prepare("SELECT text, importance, tags FROM entries WHERE state = 'active' ORDER BY at DESC LIMIT 300")
      .all()
      .map((row) => {
        let tags = [];
        try { tags = JSON.parse(row.tags || '[]'); } catch { tags = []; }
        if (!Array.isArray(tags)) tags = [];
        return { text: String(row.text ?? ''), importance: Number(row.importance) || 0, tags };
      });
  } catch {
    return [];
  } finally {
    try { db?.close(); } catch { }
  }
}

// 怀旧重放：mood 负面（sad/anxious/angry）→ 挑 1-2 条 importance≥6 的正向旧事 →
// 零调用拼 nostalgia 种子 → addSeeds 写 seeds.json（模型润色路径按成本约束不启用）。
// 非负面情绪/检索失败/无候选 → 跳过；不阻塞 meta 推进。
async function runNostalgia(memoryStore) {
  const label = moodLabelOf(currentMoodState());
  if (!NEGATIVE_MOOD_LABELS.has(label)) {
    log(`怀旧重放跳过（当前 mood=${label}，非负面）`);
    return;
  }
  let rows = [];
  try {
    const all = (typeof memoryStore?.all === 'function' ? memoryStore.all({ state: 'active', limit: 300 }) : []) || [];
    rows = selectNostalgiaRows(all);
  } catch (error) {
    log(`怀旧重放跳过（记忆检索失败）：${String(error?.message ?? error).slice(0, 160)}`);
    return;
  }
  if (!rows.length) {
    log('怀旧重放跳过（没有 importance≥6 的正向旧事）');
    return;
  }
  const nowMs = Date.now();
  const seeds = rows
    .map((row) => buildNostalgiaSeed(row))
    .filter(Boolean)
    .map((text) => ({ type: 'nostalgia', text, source: 'nostalgia', createdAt: nowMs, ttl: 48 * 60 * 60 * 1000 }));
  let mindStore = null;
  try {
    mindStore = createMindStore({ root: mindBase, logger });
  } catch (error) {
    log(`怀旧重放跳过（mind store 不可用）：${String(error?.message ?? error).slice(0, 160)}`);
    return;
  }
  try {
    const saved = mindStore.addSeeds(seeds, nowMs);
    const kept = saved.filter((seed) => seeds.some((item) => item.text === seed.text)).length;
    if (!kept) {
      log(`怀旧重放：${seeds.length} 条 nostalgia 种子已生成但未被 seeds.json 接受（mind store 的 SEED_TYPES 尚无 nostalgia，需补类型支持），本次不落盘`);
    } else {
      log(`怀旧重放完成：${kept}/${seeds.length} 条 nostalgia 种子已写入 → ${path.relative(ROOT, seedsFile)}`);
    }
  } catch (error) {
    log(`怀旧重放种子写入失败（不阻塞）：${String(error?.message ?? error).slice(0, 160)}`);
  }
}

// ---------- 反事实想象（P2-3，H16+E14：产出喂 P1-4 因果模型） ----------

function readCounterfactuals() {
  try {
    const doc = JSON.parse(fs.readFileSync(counterfactualsFile, 'utf8').replace(/^\uFEFF/, ''));
    if (!Array.isArray(doc)) return [];
    return doc.filter((item) => item && typeof item === 'object' && String(item.text ?? '').trim());
  } catch {
    return [];
  }
}

// 追加 1 条并滚动保留最近 10 条：{text, at, source}。
function appendCounterfactual(text, at = Date.now()) {
  const items = readCounterfactuals();
  items.push({ text: String(text ?? '').trim().slice(0, 300), at: Number(at) || Date.now(), source: 'counterfactual' });
  const kept = items.slice(-10);
  atomicWriteFile(counterfactualsFile, JSON.stringify(kept, null, 2) + '\n');
  return kept;
}

// cause-effect.json 里最近 1 条 negative/ignored 反应的三元组；文件缺失/损坏 → null。
// 剥 BOM：容忍 Windows 记事本等工具写出的 UTF-8 BOM。
function latestNegativeRecord() {
  let doc = null;
  try {
    doc = JSON.parse(fs.readFileSync(causeEffectFile, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  const list = Array.isArray(doc) ? doc
    : Array.isArray(doc?.entries) ? doc.entries // src/character/cause-effect.js 的 {entries, updatedAt} 形态
      : Array.isArray(doc?.items) ? doc.items
        : Array.isArray(doc?.records) ? doc.records : [];
  const hit = list
    .filter((item) => {
      if (!item || typeof item !== 'object') return false;
      const reaction = String(item.reaction ?? item.response ?? item.result ?? '').toLowerCase();
      return /negative|ignored|无回应|没回|已读不回|冷场/.test(reaction);
    })
    .sort((a, b) => (Number(b?.at) || 0) - (Number(a?.at) || 0));
  return hit[0] || null;
}

// 反事实想象：最近 1 条 negative/ignored 三元组 → 一次小调用生成 1 条
// 「如果我上次那样说，他大概会…」→ counterfactuals.json（滚动保留 10 条）。
// 无数据/无 key/模型失败 → 跳过，不阻塞 meta 推进。
async function runCounterfactual() {
  const record = latestNegativeRecord();
  if (!record) {
    log('反事实想象跳过（state/metacognition/cause-effect.json 缺失或无 negative/ignored 三元组）');
    return;
  }
  const prompt = buildCounterfactualPrompt(record);
  if (!prompt) {
    log('反事实想象跳过（三元组内容为空）');
    return;
  }
  try {
    const result = await generateText({ system: COUNTERFACTUAL_SYSTEM, user: prompt, maxTokens: 200, temperature: 0.7 });
    const text = parseCounterfactual(result.text);
    if (!text) {
      log(`反事实想象完成（${result.provider}）：输出没有有效内容，未写入`);
      return;
    }
    const kept = appendCounterfactual(text, Date.now());
    log(`反事实想象完成（${result.provider}）：1 条已写入，库内共 ${kept.length} 条 → ${path.relative(ROOT, counterfactualsFile)}`);
  } catch (error) {
    log(`模型不可用/超时，跳过反事实想象（degraded，不阻塞）：${String(error?.message ?? error).slice(0, 200)}`);
  }
}

// ---------- 主流程 ----------

// --dry：只打印计划；不写任何文件、不调用模型、不打开可写连接。
async function dryPlan() {
  log('dry：只打印计划（零写入、零模型调用）');
  const providers = buildProviders();
  const metaDb = openMetaDb(true);
  const lastConsolidatedAt = metaDb ? metaGet(metaDb, 'lastConsolidatedAt') : null;
  const diaryUpToAt = Number(metaDb ? metaGet(metaDb, 'consolidatedDiaryUpToAt') : 0) || 0;
  const today = localDateKey(new Date());
  const runnable = shouldConsolidate({ lastConsolidatedAt, force });

  console.log(`模型：${providers.length ? providers.map((p) => p.id).join('、') : '无（loadConfig 失败，实际运行会降级跳过抽取）'}`);
  console.log(`meta.lastConsolidatedAt=${lastConsolidatedAt ?? '（无）'}，今天=${today}${force ? '（--force）' : ''}`);
  if (!runnable) {
    console.log('计划：跳过（今天已跑过且未 --force）');
  } else {
    const diary = readDiary();
    const selected = selectDiaryEntries(diary, diaryUpToAt, 20);
    console.log('计划：执行');
    console.log('  1) 衰减：动态 import src/memory/decay.js → createMemoryDecay({store,logger}).run({now})（dry 不执行）');
    console.log(`  2) 抽取：diary.json 共 ${diary.length} 条，at > ${diaryUpToAt} 的新条目 ${selected.length} 条（最多 20 条）`);
    for (const entry of selected) {
      console.log(`     - ${String(entry.date ?? '').padEnd(10)} ${String(entry.text ?? '').replace(/\s+/g, ' ').slice(0, 60)}`);
    }
    if (!selected.length) {
      console.log('  3) 没有新条目 → 不调模型；只写 meta.lastConsolidatedAt（dry 不写）');
    } else {
      console.log('  3) 模型抽取（dry 不调用）。system 与 user prompt 预览：');
      console.log(`--- system ---\n${EXTRACT_SYSTEM}`);
      console.log(`--- user ---\n${buildExtractPrompt(selected)}`);
      console.log(`--- 结束预览 ---`);
      console.log('  4) 入库：writer.addExtractedFacts(facts)，冲突追加 state/memory/conflicts.json（dry 不写）');
    }
    console.log('  5) 复述台词：due 的复述条目 → 模型生成「自然想起」台词 → state/memory/rehearsal-lines.json（dry 不执行）');
    console.log('  5.5) 思绪漫游：模型写 1-3 条 [念头]/[心情]/[话题] → parseWanderSeeds 过滤 → addSeeds 写入 state/mind/seeds.json（dry 不执行，只预览 prompt）：');
    console.log(`--- system ---\n${WANDER_SYSTEM}`);
    console.log(`--- user ---\n${buildWanderPrompt({ summaryText: wanderSummary(), moodText: wanderMood(), concernsText: wanderConcerns(), memoryText: '', undercurrentText: wanderUndercurrent() })}`);
    console.log('--- 结束预览 ---');
    const moodLabel = moodLabelOf(currentMoodState());
    if (!NEGATIVE_MOOD_LABELS.has(moodLabel)) {
      console.log(`  5.7) 怀旧重放：当前 mood=${moodLabel}（非负面）→ 跳过`);
    } else {
      console.log(`  5.7) 怀旧重放：当前 mood=${moodLabel}（负面）→ importance≥6 的正向旧事 → 零调用拼 nostalgia 种子 → addSeeds（dry 不写）。将写入：`);
      const candidates = selectNostalgiaRows(readNostalgiaCandidates());
      if (!candidates.length) {
        console.log('       - 没有 importance≥6 的正向旧事 → 实际运行会跳过');
      } else {
        for (const row of candidates) {
          console.log(`       - [nostalgia] ${buildNostalgiaSeed(row)}`);
        }
      }
    }
    const cfRecord = latestNegativeRecord();
    if (!cfRecord) {
      console.log('  5.8) 反事实想象：state/metacognition/cause-effect.json 缺失或无 negative/ignored 三元组 → 跳过');
    } else {
      console.log('  5.8) 反事实想象：最近 1 条 negative/ignored 三元组 → 一次小调用（maxTokens=200、temperature=0.7）→ 1 条 → state/mind/counterfactuals.json 滚动保留 10 条（dry 不调用不写）。prompt 预览：');
      console.log(`--- system ---\n${COUNTERFACTUAL_SYSTEM}`);
      console.log(`--- user ---\n${buildCounterfactualPrompt(cfRecord)}`);
      console.log('--- 结束预览 ---');
    }
    console.log(`  6) meta：lastConsolidatedAt=${today}、consolidatedDiaryUpToAt=${nextDiaryUpToAt(selected, diaryUpToAt)}（dry 不写）`);
  }
  closeMetaDb(metaDb);
  process.exit(0);
}

async function main() {
  const now = new Date();
  const today = localDateKey(now);
  log(`[consolidate-nightly] ${dry ? 'dry run' : 'run'} 开始（今天=${today}${force ? '，--force' : ''}）`);
  if (dry) return dryPlan();

  // 1. 标记检查（meta 直接连库读；memory.db 不存在时此连接会建库并补 meta 表）
  const metaDb = openMetaDb(false);
  const lastConsolidatedAt = metaDb ? metaGet(metaDb, 'lastConsolidatedAt') : null;
  if (!shouldConsolidate({ lastConsolidatedAt, now, force })) {
    log(`今天已跑过（meta.lastConsolidatedAt=${lastConsolidatedAt}）且未 --force，跳过`);
    closeMetaDb(metaDb);
    process.exit(0);
  }

  // 2. 打开 store（衰减/入库共用）
  const store = createMemoryStore({ file: memoryDbFile, logger });
  let degraded = false;

  // 3. 衰减（decay 模块不存在/失败都继续）
  await runDecay(store, Date.now());

  // 4. 抽取：at > consolidatedDiaryUpToAt 的日记条目，最多最近 20 条。
  // meta 读取失败（null）→ -1 哨兵：本次不抽取、不推进，明天再试，
  // 避免静默回退 0 后把同一批日记重复抽取入库。
  const rawUpToAt = metaDb ? metaGet(metaDb, 'consolidatedDiaryUpToAt') : 0;
  const diaryUpToAt = rawUpToAt == null ? -1 : (Number(rawUpToAt) || 0);
  const diary = readDiary();
  const selected = diaryUpToAt < 0 ? [] : selectDiaryEntries(diary, diaryUpToAt, 20);
  let facts = [];
  let extractionOk = false;
  if (diaryUpToAt < 0) {
    log('meta.consolidatedDiaryUpToAt 读取失败，本次跳过抽取（明天再试）');
  } else if (!selected.length) {
    log(`diary.json 没有 at > ${diaryUpToAt} 的新条目，跳过抽取`);
  } else {
    log(`新日记 ${selected.length} 条（at > ${diaryUpToAt}），调用模型抽取`);
    try {
      const result = await generateText({
        system: EXTRACT_SYSTEM,
        user: buildExtractPrompt(selected),
        maxTokens: 800,
        temperature: 0.3
      });
      facts = parseExtractedFacts(result.text).slice(0, 5);
      extractionOk = true;
      log(`抽取完成（${result.provider}）：${facts.length} 条事实${facts.length ? '' : '（模型输出「无」）'}`);
    } catch (error) {
      degraded = true;
      log(`模型不可用/超时，跳过抽取（degraded）：${String(error?.message ?? error).slice(0, 200)}`);
    }
  }

  // 5. 入库（writer 缺失/失败 → 不推进 upTo，下次重试同批日记）
  let writerOk = true;
  if (facts.length) {
    const result = await importFacts(store, facts);
    writerOk = result.ok;
    if (!writerOk) degraded = true;
    if (result.conflicts.length) {
      try {
        appendConflicts(result.conflicts);
        log(`冲突 ${result.conflicts.length} 条已追加 ${path.relative(ROOT, conflictsFile)}`);
      } catch (error) {
        log(`冲突写入失败：${String(error?.message ?? error).slice(0, 160)}`);
      }
    }
  }

  // 5.5 复述台词生成（在入库之后、meta 之前；失败/模型不可用不阻断 meta 推进）
  await runRehearsalLines(store);

  // 5.6 思绪漫游（P0-3）：睡前发呆产出种子 → state/mind/seeds.json；失败不阻断 meta 推进
  await runWander(store);

  // 5.7 怀旧重放（P1-2 后半，H17）：负面情绪时翻好旧账 → nostalgia 种子；失败不阻断 meta 推进
  await runNostalgia(store);

  // 5.8 反事实想象（P2-3）：negative/ignored 三元组 → 1 条反事实 → counterfactuals.json；失败不阻断
  await runCounterfactual();

  // 6. meta 标记：lastConsolidatedAt=今天；consolidatedDiaryUpToAt 只在抽取+入库都成功时推进
  const advance = extractionOk && writerOk && selected.length;
  const nextUpTo = advance ? nextDiaryUpToAt(selected, diaryUpToAt) : diaryUpToAt;
  const wroteToday = metaSet(metaDb, 'lastConsolidatedAt', today);
  const wroteUpTo = advance ? metaSet(metaDb, 'consolidatedDiaryUpToAt', String(nextUpTo)) : true;
  log(`meta：lastConsolidatedAt=${today}（${wroteToday ? 'ok' : '写失败'}）；consolidatedDiaryUpToAt=${nextUpTo}${advance ? `（${wroteUpTo ? 'ok' : '写失败'}）` : '（本次不推进）'}`);

  try { store?.close?.(); } catch { }
  closeMetaDb(metaDb);
  if (degraded) console.log('[consolidate-nightly] degraded（模型或入库降级，衰减与标记已尽力完成）');
}

// import 本文件（如测试）不执行主流程；只有直接运行才执行。
const isMain = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  try { return import.meta.url === pathToFileURL(path.resolve(entry)).href; } catch { return false; }
})();
if (isMain) await main();
