import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig, ROOT } from '../src/config.js';
import { createMemoryStore } from '../src/memory/store.js';
import {
  createTraitEngine,
  TRAIT_DIMS,
  MAX_DRIFT,
  YEAR_CAP,
  ANCHORS,
  yearDriftUsed,
  normalizeEvidenceList
} from '../src/persona/traits.js';

// 月度性格演化：每月跑一次，让鱼鱼以自己视角回顾近 30 天（importance≥5 的
// fact/event），微调六维基线（单次漂移 ±0.04、年度累计封顶 0.15、漂移必须配
// 可验证的 evidence 证据链）与自我认识/说话习惯。没有足够证据就输出空 traits {}，
// 空是正常的，不是失败（P0-4：成年期人格以年为单位变化）。
// 月度接入由 lead 在 scripts/weekly-archive.mjs 里做，也可手动跑：
//   node scripts/persona-evolve.mjs [--dry] [--force]
//   --dry：只打印计划（输入统计 + 提示词预览 + 输出模板 + evidence 校验预览）；不写任何文件、不调用模型。
//   --force：忽略「本月已跑过」标记（meta.personaEvolveLastRunAt，memory.db 的 meta 表）。
// 行为约定：
//   - 无 key/无模型、模型调用失败、输出非法 → warn 并退出码 0（不阻塞）。
//   - 标记只在本月演化真正落盘后写入；同月已跑过且无 --force → 退出 0 跳过。
//   - traits.json 由 createTraitEngine.applyEvolution 原子写（截断/年度封顶/锚点/clamp 都在引擎里）。
//   - 模型输出解析后用 validateEvidence 校验：每个漂移维度的 evidence 必须引用输入里
//     真实存在的日期、≥3 条、跨 ≥2 天，否则丢弃该维度漂移并 warn（防幻觉证据，C6）。
//   - 模型访问照抄 scripts/consolidate-nightly.mjs：loadConfig 合并 secrets、
//     models.active 排最前、OpenAI 风格 POST + Bearer + AbortSignal.timeout、剥 <think>。

const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const dry = args.has('--dry');

const memoryDbFile = path.join(ROOT, 'state', 'memory', 'memory.db');
const traitsFile = path.join(ROOT, 'state', 'persona', 'traits.json');
const profileFile = path.join(ROOT, 'state', 'memory', 'profile.json');
const logFile = path.join(ROOT, 'state', 'logs', 'persona-evolve.log');
const LAST_RUN_KEY = 'personaEvolveLastRunAt';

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

// ---------- 纯函数（供测试；脚本直接跑不受影响） ----------

// 模型以鱼鱼自己的视角写「这个月我变了吗」，只输出严格 JSON。
export const EVOLVE_SYSTEM = `你是鱼鱼，住在 QQ 里的蓝色小鲸鱼。现在是月底，你在安静地回顾这一个月：我变了吗？哪一点想稍微调整一下？写一段「这个月我变了吗」的自我认识。你的性格已经成年：成年期人格以年为单位变化，一个月只该有微小变化（单维度漂移 -${MAX_DRIFT}~${MAX_DRIFT}，正=变多，负=变少），全年累计不超过 ${YEAR_CAP}；没有足够证据就输出空 traits {}，空是正常的，不是失败。要求：只输出一个 JSON 对象，不要任何解释、代码围栏或多余文字；结构为 {"traits":{"傲娇":0.04},"selfImageNote":"…","voiceNotes":["…"],"evidence":{"傲娇":["(2026-11-03) 摘要","(2026-11-07) 摘要","(2026-11-20) 摘要"]}}；traits 只允许六个键：傲娇/耐心/温柔/活泼/戒备/依恋，值必须是 -${MAX_DRIFT}~${MAX_DRIFT} 的漂移量，没变的维度不写；每个写进 traits 的维度必须在 evidence 里给出 ≥3 条证据，每条以 (yyyy-mm-dd) 开头，引用输入记忆里真实存在的那一天（日期要一模一样）+ 一句话摘要，证据必须是 importance≥7 的条目、至少跨 2 个不同的日子；证据不足的维度不要写漂移；selfImageNote 不超过 80 字，是写给自己看的自我认识微调；voiceNotes 最多 3 条，每条一句话，是新增的说话习惯；只做微调，不改变你的 core/shell 底层，嘴硬傲娇的底子不变；数值锚：傲娇不低于 ${ANCHORS['傲娇']}、依恋不低于 ${ANCHORS['依恋']}，不要提议把它们降到锚点以下。`;

// 本地时区 yyyy-mm（与 lastRunAt 的毫秒时间戳口径对应）。
export function monthKey(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// 本月已跑过（且未 --force）才跳过；时间戳非法按「没跑过」处理。
export function shouldEvolve({ lastRunAt, now = new Date(), force = false } = {}) {
  if (force) return true;
  const at = Number(lastRunAt);
  if (!Number.isFinite(at) || at <= 0) return true;
  return monthKey(at) !== monthKey(now);
}

// 近 30 天 importance≥5 的 fact/event：过滤 + at 降序 + 封顶 max 条。
export function selectRecentEntries(entries = [], {
  now = Date.now(),
  days = 30,
  minImportance = 5,
  max = 100
} = {}) {
  const cutoff = Number(now) - Math.max(1, Number(days) || 30) * 86400e3;
  const limit = Math.max(1, Math.floor(Number(max) || 100));
  return (Array.isArray(entries) ? entries : [])
    .map((entry) => ({
      kind: String(entry?.kind ?? ''),
      text: String(entry?.text ?? '').trim(),
      at: Number(entry?.at) || 0,
      importance: Number(entry?.importance) || 0
    }))
    .filter((entry) => ['fact', 'event'].includes(entry.kind))
    .filter((entry) => entry.text && entry.at >= cutoff && entry.importance >= minImportance)
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);
}

// 演化 user prompt：记忆（含日期+importance）+ 当前基线 + 近 12 个月漂移累计（年度余量）
// + 数值锚 + 主人档案（截 800 字）+ 上一版自省 + 输出要求（含 evidence）。
export function buildEvolveUserPrompt({ entries = [], traits = null, profile = '', lastHistory = null } = {}) {
  const lines = [];
  const list = Array.isArray(entries) ? entries : [];
  lines.push(`【本月记忆（近 30 天 importance≥5 的 fact/event，共 ${list.length} 条；evidence 只能引用其中 importance≥7 的条目）】`);
  if (!list.length) {
    lines.push('（无）');
  } else {
    for (const entry of list.slice(0, 100)) {
      const at = Number(entry?.at) || 0;
      const date = at ? new Date(at).toISOString().slice(0, 10) : '未知时间';
      const importance = Number(entry?.importance) || 0;
      const text = String(entry?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
      if (!text) continue;
      lines.push(`- [${String(entry?.kind ?? 'fact')}](${date}|i${importance}) ${text}`);
    }
  }
  const state = traits && typeof traits === 'object' ? traits : {};
  const dims = state.dims && typeof state.dims === 'object' ? state.dims : {};
  lines.push('');
  lines.push('【当前性格基线（六维，0~1；current 是当下浮动值）】');
  lines.push(TRAIT_DIMS.map((name) => {
    const dim = dims[name] ?? {};
    return `${name}:${dim.baseline ?? '?'}（current ${dim.current ?? '?'}）`;
  }).join('，'));
  lines.push(`自我认识：${String(state.selfImageNote ?? '').slice(0, 120) || '（无）'}`);
  lines.push('');
  lines.push(`【近 12 个月漂移累计（年度封顶 ${YEAR_CAP}，剩余额度越少越要克制）】`);
  lines.push(TRAIT_DIMS.map((name) => {
    const used = yearDriftUsed(state.history, name, Date.now());
    const left = Math.max(0, Math.round((YEAR_CAP - used) * 100) / 100);
    return `${name}:已用${used}/${YEAR_CAP}（余${left}）`;
  }).join('，'));
  lines.push(`数值锚（不要提议降到锚点以下）：傲娇 ${ANCHORS['傲娇']}、依恋 ${ANCHORS['依恋']}`);
  lines.push('');
  if (profile) {
    lines.push('【主人档案】');
    lines.push(String(profile).replace(/\s+/g, ' ').trim().slice(0, 800));
    lines.push('');
  }
  if (lastHistory && typeof lastHistory === 'object') {
    lines.push('【上个月的自省（上一次演化的 history）】');
    lines.push(JSON.stringify(lastHistory).slice(0, 600));
    lines.push('');
  }
  lines.push('【任务】以鱼鱼自己的视角写一段「这个月我变了吗」。只输出一个 JSON 对象（不要围栏、不要解释）：');
  lines.push('{"traits":{"傲娇":0.04},"selfImageNote":"…","voiceNotes":["…"],"evidence":{"傲娇":["(2026-11-03) 摘要","(2026-11-07) 摘要","(2026-11-20) 摘要"]}}');
  lines.push(`traits 的键只能是 傲娇/耐心/温柔/活泼/戒备/依恋；值是 -${MAX_DRIFT}~${MAX_DRIFT} 的漂移量（正=变多，负=变少）；没变的维度不写；每个写进 traits 的维度必须在 evidence 里配 ≥3 条证据，每条以 (yyyy-mm-dd) 开头、引用上面记忆里真实存在的日期 + 一句话摘要，要求 importance≥7、至少跨 2 天；证据不足的维度不要写漂移；没有变化就输出空 traits {}，这是正常的，不是失败；selfImageNote 不超过 80 字；voiceNotes 最多 3 条；只微调基线，不改变 core/shell 底层。`);
  return lines.join('\n');
}

// 模型输出容错解析：剥 ```json 围栏、截首尾大括号、JSON.parse、类型归一。
// 维度名是否合法留给 applyEvolution 校验（解析不越权）；evidence 归一为 {维度:[字符串]}。
export function parseEvolveJson(raw) {
  if (raw == null) return null;
  const text = String(raw).replace(/```/g, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let doc;
  try {
    doc = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  const traits = {};
  if (doc.traits && typeof doc.traits === 'object' && !Array.isArray(doc.traits)) {
    for (const [key, value] of Object.entries(doc.traits)) {
      if (Number.isFinite(Number(value))) traits[String(key)] = Number(value);
    }
  }
  const selfImageNote = typeof doc.selfImageNote === 'string' ? doc.selfImageNote : '';
  const voiceNotes = Array.isArray(doc.voiceNotes)
    ? doc.voiceNotes.map((item) => String(item ?? '').trim()).filter(Boolean).slice(0, 3)
    : [];
  const evidence = {};
  if (doc.evidence && typeof doc.evidence === 'object' && !Array.isArray(doc.evidence)) {
    for (const [key, value] of Object.entries(doc.evidence)) {
      const list = normalizeEvidenceList(value);
      if (list.length) evidence[String(key)] = list;
    }
  }
  return { traits, selfImageNote, voiceNotes, evidence };
}

// ---------- evidence 校验（防幻觉证据，Character-LLM C6） ----------

// 输入条目的日期集合（与 prompt 里展示的日期同口径：toISOString 前 10 位）。
export function entryDates(entries = []) {
  const dates = new Set();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const at = Number(entry?.at) || 0;
    if (!at) continue;
    dates.add(new Date(at).toISOString().slice(0, 10));
  }
  return dates;
}

const DATE_PATTERN = /(\d{4}-\d{2}-\d{2})/;

// 纯函数：逐维度校验 evidence 是否真实。宽松匹配：每条证据里出现的第一个
// yyyy-mm-dd 必须存在于输入条目的日期集合中；且通过校验的条数 ≥3、至少跨 2 个
// 不同日期，才算有真实证据支撑，否则该维度漂移被丢弃。
// 返回 { applied: {维度: delta}, dropped: {维度: {delta, evidenceCount, distinctDays, reason}} }。
export function validateEvidence({ evolution = {}, entries = [] } = {}) {
  const traits = evolution.traits && typeof evolution.traits === 'object' && !Array.isArray(evolution.traits)
    ? evolution.traits
    : {};
  const ev = evolution.evidence && typeof evolution.evidence === 'object' && !Array.isArray(evolution.evidence)
    ? evolution.evidence
    : {};
  const dates = entryDates(entries);
  const applied = {};
  const dropped = {};
  for (const [name, rawDelta] of Object.entries(traits)) {
    const delta = Number(rawDelta);
    if (!Number.isFinite(delta)) {
      dropped[String(name)] = { delta: rawDelta, evidenceCount: 0, distinctDays: 0, reason: 'bad_delta' };
      continue;
    }
    const matched = [];
    const distinct = new Set();
    for (const item of normalizeEvidenceList(ev[name])) {
      const m = String(item).match(DATE_PATTERN);
      if (!m || !dates.has(m[1])) continue;
      matched.push(item);
      distinct.add(m[1]);
    }
    if (matched.length >= 3 && distinct.size >= 2) {
      applied[String(name)] = delta;
    } else {
      dropped[String(name)] = {
        delta,
        evidenceCount: matched.length,
        distinctDays: distinct.size,
        reason: matched.length < 3 ? 'evidence_too_few' : 'days_too_few'
      };
    }
  }
  return { applied, dropped };
}

// ---------- 模型调用（照抄 consolidate-nightly.mjs） ----------

const stripThink = (text) => String(text ?? '')
  .replace(/<think>[\s\S]*?<\/think>/gi, '')
  .replace(/<think>[\s\S]*/gi, '')
  .replace(/<\/?think>/gi, '')
  .trim();

// loadConfig 合并 config.json 与 secrets.json：apiKey 取 provider.apiKey
// 或 process.env[apiKeyEnv]（watchdog 启动时已把用户级 DEEPSEEK_API_KEY 放进 env）
// 或 secrets.deepseekApiKey。active 模型排最前；effort 取 config.models.effort（max）。
function buildProviders() {
  try {
    const { config } = loadConfig();
    const activeId = String(config.models?.active || '');
    const providers = [...(config.models?.text || [])]
      .map((provider) => ({ ...provider, reasoningEffort: config.models?.effort || '' }))
      .sort((a, b) => (a.id === activeId ? -1 : b.id === activeId ? 1 : 0));
    return providers;
  } catch (error) {
    log(`loadConfig 失败：${String(error?.message ?? error).slice(0, 160)}（演化将降级跳过）`);
    return [];
  }
}

async function generateText({ system, user, maxTokens = 800, temperature = 0.5 }) {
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

// ---------- meta（memory.db 的 meta 表；与 consolidate-nightly.mjs 同口径） ----------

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
  try {
    return db.prepare('SELECT value FROM meta WHERE key = ?').get(String(key))?.value ?? null;
  } catch {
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

// 主人档案：state/memory/profile.json（若有），转成单行文本截 800 字。
function readProfile() {
  try {
    if (!fs.existsSync(profileFile)) return '';
    const doc = JSON.parse(fs.readFileSync(profileFile, 'utf8'));
    const text = typeof doc === 'string' ? doc : JSON.stringify(doc ?? '');
    return String(text).replace(/\s+/g, ' ').trim().slice(0, 800);
  } catch (error) {
    log(`profile.json 读取失败（忽略）：${String(error?.message ?? error).slice(0, 160)}`);
    return '';
  }
}

// dry 用：只读连接直接查近 30 天的条目（readOnly 不落盘、不建库）。
function queryRecentEntries(db, nowMs) {
  if (!db) return [];
  try {
    const cutoff = nowMs - 30 * 86400e3;
    const rows = db.prepare(
      `SELECT kind, text, at, importance FROM entries WHERE state = 'active' AND kind IN ('fact', 'event') AND at >= ? ORDER BY at DESC LIMIT 1000`
    ).all(cutoff);
    return selectRecentEntries(rows, { now: nowMs });
  } catch {
    return [];
  }
}

// 正式跑用：走 store 查询接口取 fact/event（与记忆库其他调用一致）。
function collectEntries(store, nowMs) {
  try {
    const facts = store.list({ kind: 'fact', state: 'active', limit: 1000 });
    const events = store.list({ kind: 'event', state: 'active', limit: 1000 });
    return selectRecentEntries([...facts, ...events], { now: nowMs });
  } catch (error) {
    log(`记忆查询失败：${String(error?.message ?? error).slice(0, 160)}`);
    return [];
  }
}

const logger = {
  warn: (name, info) => log(`[warn] ${name}${info ? ' ' + String(JSON.stringify(info) ?? '').slice(0, 200) : ''}`)
};

function lastHistoryOf(traits) {
  return Array.isArray(traits?.history) && traits.history.length
    ? traits.history[traits.history.length - 1]
    : null;
}

// ---------- 主流程 ----------

// --dry：只打印计划（零写入、零模型调用、只读连接）。
async function dryPlan() {
  log('dry：只打印计划（零写入、零模型调用）');
  const providers = buildProviders();
  const metaDb = openMetaDb(true);
  const lastRunAt = metaDb ? metaGet(metaDb, LAST_RUN_KEY) : null;
  const runnable = shouldEvolve({ lastRunAt, force });
  const nowMs = Date.now();
  const engine = createTraitEngine({ file: traitsFile, logger });
  const traits = engine.get();
  const lastHistory = lastHistoryOf(traits);
  const profile = readProfile();
  const entries = queryRecentEntries(metaDb, nowMs);

  console.log(`模型：${providers.length ? providers.map((p) => p.id).join('、') : '无（loadConfig 失败，实际运行将降级跳过）'}`);
  console.log(`有 key：${providers.filter((p) => p.apiKey).map((p) => p.id).join('、') || '无'}（无 key 时实际运行 warn 后退出 0）`);
  console.log(`meta.${LAST_RUN_KEY}=${lastRunAt ?? '（无）'}，本月=${monthKey(new Date(nowMs))}${force ? '（--force）' : ''}`);
  if (!runnable) {
    console.log('计划：跳过（本月已跑过且未 --force）');
    closeMetaDb(metaDb);
    process.exit(0);
  }
  console.log('计划：执行');
  console.log(`  1) 记忆输入：近 30 天 importance≥5 的 fact/event 共 ${entries.length} 条（最多 100 条）`);
  for (const entry of entries.slice(0, 10)) {
    console.log(`     - [${entry.kind}] ${entry.text.slice(0, 50)}`);
  }
  console.log(`  2) 当前基线：${TRAIT_DIMS.map((n) => `${n}:${traits.dims?.[n]?.baseline ?? '?'}`).join('，')}（version ${traits.version}）`);
  console.log(`  3) profile.json：${profile ? `${profile.length} 字（截断 800）` : '不存在，跳过'}`);
  console.log('  4) 模型以鱼鱼视角写「这个月我变了吗」，只输出严格 JSON（dry 不调用模型）。');
  console.log(`--- system ---\n${EVOLVE_SYSTEM}`);
  console.log(`--- user ---\n${buildEvolveUserPrompt({ entries, traits, profile, lastHistory })}`);
  console.log('--- 输出模板 ---');
  console.log(JSON.stringify({
    traits: { '傲娇': 0.04 },
    selfImageNote: '这个月……',
    voiceNotes: ['……'],
    evidence: { '傲娇': ['(2026-11-03) 摘要', '(2026-11-07) 摘要', '(2026-11-20) 摘要'] }
  }, null, 2));
  console.log('  4b) evidence 校验预览（正式跑时逐维度执行：每条证据必须引用输入里真实存在的 yyyy-mm-dd、');
  console.log('      条数 ≥3、至少跨 2 天；不满足的维度丢弃该漂移并 warn）：');
  const demoDates = [...entryDates(entries)];
  const demo = validateEvidence({
    evolution: {
      traits: { '傲娇': 0.04 },
      evidence: { '傲娇': demoDates.slice(0, 3).map((d) => `(${d}) 示例摘要`) }
    },
    entries
  });
  for (const [name, info] of Object.entries(demo.applied)) {
    console.log(`     - applied：${name}（${info}），evidence 取输入前 3 个不同日期做示例`);
  }
  for (const [name, info] of Object.entries(demo.dropped)) {
    console.log(`     - dropped：${name} ${JSON.stringify(info)}（示例：输入不足 3 条或不足 2 个日期）`);
  }
  console.log(`  5) 应用：applyEvolution（单次漂移截断 ±${MAX_DRIFT}、近 365 天年度累计封顶 ${YEAR_CAP}、`);
  console.log(`     锚点回弹 傲娇≥${ANCHORS['傲娇']}/依恋≥${ANCHORS['依恋']}、baseline clamp 0.1..0.9、version+1、history 追加含 evidence）→ 原子写 traits.json`);
  console.log(`  6) 标记：meta.${LAST_RUN_KEY}=${nowMs}（dry 不写）`);
  closeMetaDb(metaDb);
  process.exit(0);
}

async function main() {
  const now = new Date();
  log(`[persona-evolve] ${dry ? 'dry run' : 'run'} 开始（本月=${monthKey(now)}${force ? '，--force' : ''}）`);
  if (dry) return dryPlan();

  // 1. 本月标记检查（memory.db 不存在时此连接会建库并补 meta 表）
  const metaDb = openMetaDb(false);
  const lastRunAt = metaDb ? metaGet(metaDb, LAST_RUN_KEY) : null;
  if (!shouldEvolve({ lastRunAt, now, force })) {
    log(`本月已跑过（meta.${LAST_RUN_KEY}=${lastRunAt}）且未 --force，跳过`);
    closeMetaDb(metaDb);
    process.exit(0);
  }

  // 1.5 一致性安全闸（persona P1-6）：周度自检三轴均分 <4 时跳过演化，
  //     避免在人格/记忆/情绪都跑偏的月份再叠加漂移；--force 例外。
  try {
    const consistencyFile = path.join(ROOT, 'state', 'metacognition', 'consistency.json');
    if (fs.existsSync(consistencyFile)) {
      const doc = JSON.parse(fs.readFileSync(consistencyFile, 'utf8'));
      const axes = ['consistency', 'memoryTruth', 'emotionContinuity']
        .map((k) => Number(doc?.[k]))
        .filter((n) => Number.isFinite(n));
      const avg = axes.length ? axes.reduce((a, b) => a + b, 0) / axes.length : 0;
      if (avg > 0 && avg < 4 && !force) {
        log(`[warn] 一致性自检三轴均分 ${avg.toFixed(1)} < 4，跳过本月演化（--force 可覆盖）`);
        closeMetaDb(metaDb);
        process.exit(0);
      }
    }
  } catch (error) {
    log(`一致性自检读取失败（忽略）：${String(error?.message ?? error).slice(0, 120)}`);
  }

  // 2. key/模型检查：无可用 key 时 warn 退出 0，不阻塞
  const providers = buildProviders();
  if (!providers.some((p) => p.apiKey)) {
    log('[warn] 没有可用 API key/模型（config 与 secrets 均未配置），跳过本月演化');
    closeMetaDb(metaDb);
    process.exit(0);
  }

  // 3. 输入：近 30 天 importance≥5 的 fact/event + 当前 traits + profile + 上一版自省
  const store = createMemoryStore({ file: memoryDbFile, logger });
  const entries = collectEntries(store, Date.now());
  const engine = createTraitEngine({ file: traitsFile, logger });
  const traits = engine.get();
  const lastHistory = lastHistoryOf(traits);
  const profile = readProfile();
  log(`输入：记忆 ${entries.length} 条、traits version ${traits.version}、profile ${profile.length} 字`);

  // 4. 模型：以鱼鱼视角写「这个月我变了吗」→ 严格 JSON → 解析 + evidence 校验
  let evolution = null;
  let validation = { applied: {}, dropped: {} };
  try {
    const result = await generateText({
      system: EVOLVE_SYSTEM,
      user: buildEvolveUserPrompt({ entries, traits, profile, lastHistory }),
      maxTokens: 800,
      temperature: 0.5
    });
    evolution = parseEvolveJson(result.text);
    if (!evolution) throw new Error('模型输出不是合法 JSON 对象');
    log(`模型输出解析成功（${result.provider}）：漂移 ${Object.keys(evolution.traits).join('、') || '无'}、evidence 维度 ${Object.keys(evolution.evidence).join('、') || '无'}`);
  } catch (error) {
    log(`模型调用/解析失败，跳过本月演化（degraded）：${String(error?.message ?? error).slice(0, 200)}`);
    try { store?.close?.(); } catch { }
    closeMetaDb(metaDb);
    process.exit(0);
  }

  // 4b. evidence 校验：每个漂移维度的证据必须引用输入里真实存在的日期、≥3 条、跨 ≥2 天；
  //     不满足的维度丢弃漂移并 warn（防幻觉证据）；在校验之后才交给 applyEvolution。
  validation = validateEvidence({ evolution, entries });
  for (const [name, info] of Object.entries(validation.dropped)) {
    log(`[warn] evidence 校验失败，丢弃维度「${name}」漂移（${JSON.stringify(info)}）`);
  }
  const appliedEvolution = { ...evolution, traits: validation.applied };
  log(`evidence 校验：applied=${Object.keys(validation.applied).join('、') || '无'}，dropped=${Object.keys(validation.dropped).join('、') || '无'}`);

  // 5. 应用：applyEvolution 内部做维度校验/单月截断/年度封顶/锚点/clamp 并原子写 traits.json
  engine.applyEvolution(appliedEvolution);
  log(`演化完成：${JSON.stringify(appliedEvolution)}`);

  // 6. 标记：本月已跑过（只在本月演化真正落盘后写）
  const marked = metaSet(metaDb, LAST_RUN_KEY, String(Date.now()));
  log(`meta：${LAST_RUN_KEY}=${Date.now()}（${marked ? 'ok' : '写失败'}）`);

  try { store?.close?.(); } catch { }
  closeMetaDb(metaDb);
}

// import 本文件（如测试）不执行主流程；只有直接运行才执行。
const isMain = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  try { return import.meta.url === pathToFileURL(path.resolve(entry)).href; } catch { return false; }
})();
if (isMain) await main();
