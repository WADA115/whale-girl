import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { loadConfig, ROOT } from '../src/config.js';

// 长期记忆归档：周报 + 月报。
// 由 watchdog 在每周一 09:05 后补跑一次（同一天只跑一次，标记写在 state/daily-jobs.json）。
// 也可手动跑：node scripts/weekly-archive.mjs [--force] [--dry]
//   --force：目标周报已存在也重新生成（覆盖）。
//   --dry：只把将生成的内容打印到 stdout；不写任何文件、不调用模型。
// 行为约定：
//   - 默认目标周 = 上周（上周一 ~ 上周日，本地时区），输出 state/archive/weekly-<周一日期>.md。
//   - 同名文件已存在且无 --force → 跳过（幂等），退出码 0。
//   - 模型不可用/超时 → 降级用模板拼接纯文本，仍写文件，退出码 0，stdout 注明 degraded。
//   - 写文件一律原子写（先 .tmp 再 rename）。
//   - 周报写完后检查"上月"：archive 里 weekly-<上月 yyyy-mm>-*.md >= 3 且
//     monthly-<上月 yyyy-mm>.md 不存在 → 生成月报（同样模型辅助、可降级）。
//   - 脚本自己写的日志也放在 state/archive/archive.log（不污染别处）。

const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const dry = args.has('--dry');

const archiveDir = path.join(ROOT, 'state', 'archive');
const logFile = path.join(archiveDir, 'archive.log');

function log(message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  console.log(message);
  if (!dry) {
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.appendFileSync(logFile, line, 'utf8');
    } catch { }
  }
}

// 原子写：先写 .tmp 再 rename（参考 src/runtime/atomic.js）。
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

const pad2 = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// 本地时区的"上周一"：本周一往前 7 天。
function lastWeekMonday(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = (d.getDay() + 6) % 7; // 周一=0 … 周日=6
  d.setDate(d.getDate() - dow - 7);
  return d;
}

function addDays(d, n) {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() + n);
  return out;
}

// 上月键：<yyyy-mm>，相对当前月份。
function lastMonthKey(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

// ---------- 输入 ----------

function readMemorySummary() {
  let text = '';
  let meta = {};
  try { text = fs.readFileSync(path.join(ROOT, 'state', 'memory-summary.md'), 'utf8').trim(); } catch { }
  try { meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'state', 'memory-summary.meta.json'), 'utf8')); } catch { }
  return { text, at: Number(meta?.at) || 0 };
}

function readFacts() {
  try {
    const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'state', 'facts.json'), 'utf8'));
    return Array.isArray(doc?.items) ? doc.items : [];
  } catch {
    return [];
  }
}

function factsMaterial(facts, weekStart, weekEnd) {
  const start = weekStart.getTime();
  const end = weekEnd.getTime();
  const inWeek = facts.filter((i) => Number(i?.at) >= start && Number(i?.at) < end);
  const latest = facts.slice(-8);
  const lines = [];
  if (inWeek.length) {
    lines.push(`这周新记的（${inWeek.length} 条）：`);
    for (const item of inWeek) lines.push(`- ${String(item?.text ?? '').trim()}`);
  }
  if (latest.length) {
    lines.push(`最新备忘（最多 8 条）：`);
    for (const item of latest) lines.push(`- ${String(item?.text ?? '').trim()}`);
  }
  return { text: lines.join('\n') || '（没有备忘）', newCount: inWeek.length, total: facts.length };
}

// ---------- 模型调用（照抄 src/core/router.js + src/config.js 的取 key 方式） ----------

const stripThink = (text) => String(text ?? '')
  .replace(/<think>[\s\S]*?<\/think>/gi, '')
  .replace(/<think>[\s\S]*/gi, '')
  .replace(/<\/?think>/gi, '')
  .trim();

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const round2 = (value) => Math.round(value * 100) / 100;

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
    log(`loadConfig 失败：${String(error?.message ?? error).slice(0, 160)}（将降级为模板）`);
    return [];
  }
}

const providers = buildProviders();

async function generateText({ system, user, maxTokens = 1600, temperature = 0.4 }) {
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

// ---------- 周报 ----------

const WEEKLY_SYSTEM = [
  '你是鱼鱼（小鲸鱼），在给自己写上周的周报，不是替别人写报告。',
  '语气跟她平时写"记忆沉淀"一样：第一人称自述、口语、平实、有点倔，不写报告腔，不写分数、概率、固定台词。',
  '只依据给的材料，不编没发生的事；材料里没有的就留白。',
  '只输出 Markdown，结构固定如下，不要其它标题、不要多余说明：',
  '# 本周沉淀',
  '（总体感受，两三句）',
  '',
  '## 心情与成长',
  '（这段）',
  '',
  '## 值得记住的事',
  '（把真正重要的列出来，合并重复，2~5 条）',
  '',
  '## 下周注意',
  '（1~3 条，简短）'
].join('\n');

function weeklyUser({ weekLabel, memory, factsText, updated }) {
  return [
    `范围：${weekLabel}（周一到周日，本地时间）`,
    `【记忆沉淀】（她一直记得的旧事，${updated}）：\n${memory.text || '（无）'}`,
    `【主人让记住的事】：\n${factsText}`
  ].join('\n\n');
}

function weeklyTemplate({ weekLabel, memory, factsText, updated }) {
  const summary = memory.text || '（memory-summary.md 还没有内容）';
  return [
    '# 本周沉淀',
    `（模板降级稿：模型不可用，先用素材拼的。范围 ${weekLabel}）`,
    '',
    '## 心情与成长',
    `最近的记忆沉淀（${updated}）：`,
    '',
    summary,
    '',
    '## 值得记住的事',
    factsText,
    '',
    '## 下周注意',
    '（模型不可用，未生成。下次运行周报时再补。）'
  ].join('\n') + '\n';
}

// ---------- 月报 ----------

// 玫瑰色叙事权重：把主人的月份写温暖一点，但红线（主人明确要记住的负面）绝不美化。
export const MONTHLY_FAB = '叙事权重：正面、温暖的事多写（篇幅不少于两倍）；负面的事只保留「已经解决/从中学会了什么」的视角，一笔带过；主人明确说过要记住的重要负面（如约定、教训）不美化、不删除，如实保留。不编造没发生的。';

const MONTHLY_SYSTEM = [
  '你是鱼鱼（小鲸鱼），在给自己写上月总结，不是替别人写报告。',
  '语气跟她平时写"记忆沉淀"一样：第一人称自述、口语、平实，不写报告腔，不写分数、概率、固定台词。',
  '只依据给的材料（当月各周的周报 + 记忆沉淀），不编没发生的事。',
  MONTHLY_FAB,
  '只输出 Markdown，结构固定如下，不要其它标题、不要多余说明：',
  '# <yyyy-mm> 月沉淀',
  '（这个月的自己，一小段）',
  '',
  '## 值得记住的事',
  '（合并当月各周真正重要的，2~6 条）',
  '',
  '## 下月注意',
  '（1~3 条，简短）'
].join('\n');

function monthlyUser(monthKey, parts, memory, updated) {
  const weeks = parts.map((p) => `### ${p.file}\n${p.text.slice(0, 1200)}`).join('\n\n');
  return [
    `月份：${monthKey}（本地时间）`,
    `【当月周报】：\n${weeks || '（无）'}`,
    `【记忆沉淀】（${updated}）：\n${memory.text || '（无）'}`
  ].join('\n\n');
}

function monthlyTemplate(monthKey, parts) {
  const heads = parts.map((p) => `- ${p.file}：${p.text.replace(/\s+/g, ' ').trim().slice(0, 160)}`).join('\n');
  return [
    `# ${monthKey} 月沉淀`,
    '（模板降级稿：模型不可用，先列当月各周周报摘要）',
    '',
    '## 值得记住的事',
    heads || '（无）',
    '',
    '## 下月注意',
    '（模型不可用，未生成。请打开当月周报逐篇看。）'
  ].join('\n') + '\n';
}

// ---------- 月度心理侧写 ----------

export const PROFILE_SYSTEM = [
  '你是替鱼鱼观察主人的观察者。',
  '基于她这个月的对话与日记，写一份简短心理侧写：情绪表达方式、沟通模式、兴趣与价值观、敏感话题（哪些要温柔/回避）、他最近在意什么。',
  '只写有依据的，不编造；不确定留白。300 字内。',
  '最后另起一行输出「人格摘要：」加一句不超过 120 字的用户人格摘要（大五风格口语标签，例：「偏内敛但认真、对亲近的人很软、压力下容易焦虑」），行尾附 confidence（0-1，一位小数，表示你的把握）。没把握就写低点，别硬编。'
].join('\n');

// 纯函数：拼侧写的 user prompt。月报内容必带；当月素材（各周周报摘要）可选。
export function buildProfilePrompt(monthlyText, materialText = '') {
  const lines = [
    '以下是鱼鱼观察到的、关于主人的素材。请写一份简短心理侧写：只写有依据的，不编造；不确定留白；300 字内；文末另起一行输出「人格摘要：」不超过 120 字的大五风格口语标签，行尾附 confidence 0-1。',
    String(monthlyText ?? '').trim() ? `【月报】\n${String(monthlyText).trim()}` : '',
    String(materialText ?? '').trim() ? `【当月素材】\n${String(materialText).trim()}` : ''
  ].filter(Boolean);
  return lines.join('\n\n');
}

// 纯函数：模型输出 → 干净侧写（去 <think>、去空白、折叠空行、截断）。
export function parseProfile(raw, maxLen = 400) {
  let text = String(raw ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*/gi, '')
    .replace(/<\/?think>/gi, '')
    .replace(/\r\n?/g, '\n');
  text = text.split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n');
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  const limit = Math.max(0, Math.floor(Number(maxLen) || 0)) || 400;
  if (text.length > limit) text = text.slice(0, limit).trim();
  return text;
}

// 纯函数（P2-5）：把模型原始输出拆成「侧写正文 + 用户人格摘要」。
// 约定摘要放在文末、以「人格摘要」四字开头（可带【】或冒号）；没有该标记时
// 整段输出都算正文，摘要回落为 ''、confidence 0——模型没输出摘要不影响侧写。
// confidence 取「confidence 0.6」/「置信度 0.6」这类标注（0-1，clamp 并 round2），
// 摘要剥 <think>、折叠空白、截断到 maxLen（默认 120）字。
export function parsePersonaSummary(raw, maxLen = 120) {
  const src = String(raw ?? '');
  const idx = src.search(/人格摘要/);
  if (idx < 0) return { body: src, text: '', confidence: 0 };
  // 紧贴标记前的「【」也切到摘要侧，避免正文尾部残留半个括号。
  const cut = idx > 0 && src[idx - 1] === '【' ? idx - 1 : idx;
  let body = src.slice(0, cut);
  let rest = src.slice(cut);
  // 兜底剥 <think>（与 parseProfile 同规则）。
  rest = rest
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*/gi, '')
    .replace(/<\/?think>/gi, '');
  // confidence 标注：中英文均可；剥掉标注本身与残留的空括号。
  let confidence = 0;
  const match = rest.match(/(?:confidence|置信度)\s*[:：=]?\s*([01](?:\.\d+)?)/i);
  if (match) {
    const n = Number(match[1]);
    if (Number.isFinite(n)) confidence = round2(clamp01(n));
    rest = rest.slice(0, match.index) + rest.slice(match.index + match[0].length);
    rest = rest.replace(/[（(]\s*[)）]/g, '');
  }
  let text = rest
    .replace(/^[\s【】]*人格摘要[\s【】:：()（）\-—]*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const limit = Math.max(0, Math.floor(Number(maxLen) || 0)) || 120;
  if (text.length > limit) text = text.slice(0, limit).trim();
  return { body, text, confidence };
}

// 纯函数：读 state/memory/profile.json；不存在/损坏返回 null。
export function loadProfile(file) {
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!doc || typeof doc !== 'object') return null;
    const out = { month: String(doc.month ?? ''), at: Number(doc.at) || 0, profile: String(doc.profile ?? '') };
    // P2-5 新字段：personaSummary { text, confidence }。旧文件没有就不带该键，
    // 保持旧格式三字段输出（老调用方/老测试兼容）。
    const ps = doc.personaSummary;
    if (ps && typeof ps === 'object' && !Array.isArray(ps)) {
      const conf = Number(ps.confidence);
      out.personaSummary = {
        text: String(ps.text ?? '').trim(),
        confidence: Number.isFinite(conf) ? round2(clamp01(conf)) : 0
      };
    }
    return out;
  } catch {
    return null;
  }
}

function saveProfile(file, { month, at, profile, personaSummary }) {
  const doc = { month, at, profile };
  // 摘要为空不写 personaSummary：老格式 profile.json 原样生成（降级容忍）。
  if (personaSummary && typeof personaSummary === 'object' && personaSummary.text) {
    doc.personaSummary = { text: personaSummary.text, confidence: round2(clamp01(Number(personaSummary.confidence) || 0)) };
  }
  atomicWriteFile(file, JSON.stringify(doc) + '\n');
}

// 月度心理侧写：该月侧写缺失时用模型生成一次（按 month 幂等）。
// 模型不可用/结果为空 → 跳过不报错、不退出非零。
async function maybeProfile({ monthKey }) {
  const profileFile = path.join(ROOT, 'state', 'memory', 'profile.json');
  const existing = loadProfile(profileFile);
  if (existing && existing.month === monthKey) {
    log(`心理侧写：${monthKey} 已存在，跳过`);
    return;
  }
  let monthlyText = '';
  try { monthlyText = fs.readFileSync(path.join(archiveDir, `monthly-${monthKey}.md`), 'utf8'); } catch { }
  let materialText = '';
  try {
    const files = fs.readdirSync(archiveDir)
      .filter((f) => f.startsWith(`weekly-${monthKey}-`) && f.endsWith('.md'))
      .sort();
    materialText = files.map((f) => {
      let t = '';
      try { t = fs.readFileSync(path.join(archiveDir, f), 'utf8'); } catch { }
      return `### ${f}\n${t.replace(/\s+/g, ' ').trim().slice(0, 400)}`;
    }).join('\n\n');
  } catch { }
  if (!monthlyText.trim() && !materialText.trim()) {
    log(`心理侧写：${monthKey} 没有素材（月报/周报都缺），跳过`);
    return;
  }
  if (dry) {
    console.log(`[profile dry] 将生成 ${monthKey} 心理侧写（现有：${existing?.month || '无'}）→ state/memory/profile.json`);
    return;
  }
  try {
    const result = await generateText({
      system: PROFILE_SYSTEM,
      user: buildProfilePrompt(monthlyText, materialText),
      maxTokens: 900,
      temperature: 0.5
    });
    // 先拆摘要（若有）再清洗正文：正文不含摘要段，摘要缺失不影响侧写生成。
    const { body, text: summary, confidence } = parsePersonaSummary(result.text);
    const profile = parseProfile(body);
    if (!profile) throw new Error('empty profile');
    saveProfile(profileFile, {
      month: monthKey,
      at: Date.now(),
      profile,
      ...(summary ? { personaSummary: { text: summary, confidence } } : {})
    });
    log(`心理侧写：${monthKey} 已生成（${result.provider}，${profile.length} 字${summary ? `，摘要 ${summary.length} 字 confidence ${confidence}` : '，无摘要'}）`);
  } catch (error) {
    log(`心理侧写：模型不可用或结果为空，跳过（${String(error?.message ?? error).slice(0, 160)}）`);
  }
}

// 月度性格演化：月报与侧写都处理完后，跑一次 persona-evolve（独立进程，
// 自带"同月只跑一次"幂等；dry 时透传 --dry，不调用模型、不写文件）。
async function maybePersonaEvolve({ monthKey }) {
  const script = path.join(ROOT, 'scripts', 'persona-evolve.mjs');
  if (!fs.existsSync(script)) {
    log(`性格演化：${script} 不存在，跳过`);
    return;
  }
  if (dry) {
    console.log(`[persona dry] 将运行性格演化（月份 ${monthKey}）：node scripts/persona-evolve.mjs --dry`);
    return;
  }
  await new Promise((resolve) => {
    try {
      const child = spawn(process.execPath, [script], { stdio: 'inherit', windowsHide: true });
      child.on('exit', (code) => {
        log(`性格演化：退出码 ${code ?? 'null'}（同月已跑过会自行跳过）`);
        resolve();
      });
      child.on('error', (error) => {
        log(`性格演化：启动失败（${String(error?.message ?? error).slice(0, 160)}）`);
        resolve();
      });
    } catch (error) {
      log(`性格演化：启动异常（${String(error?.message ?? error).slice(0, 160)}）`);
      resolve();
    }
  });
}

async function maybeMonthly({ now, memory, updated }) {
  const monthKey = lastMonthKey(now);
  const weeklies = (() => {
    try {
      return fs.readdirSync(archiveDir)
        .filter((f) => f.startsWith(`weekly-${monthKey}-`) && f.endsWith('.md'))
        .sort();
    } catch {
      return [];
    }
  })();
  if (weeklies.length < 3) {
    log(`月报检查：上月 ${monthKey} 的周报 ${weeklies.length} 个（<3），不生成月报`);
    return;
  }
  const target = path.join(archiveDir, `monthly-${monthKey}.md`);
  if (fs.existsSync(target)) {
    log(`月报检查：上月 ${monthKey} 周报 ${weeklies.length} 个，但 monthly-${monthKey}.md 已存在，跳过`);
    await maybeProfile({ monthKey });
    await maybePersonaEvolve({ monthKey });
    return;
  }
  log(`月报检查：上月 ${monthKey} 的周报 ${weeklies.length} 个（>=3），将生成 monthly-${monthKey}.md`);
  const parts = weeklies.map((f) => {
    let text = '';
    try { text = fs.readFileSync(path.join(archiveDir, f), 'utf8'); } catch { }
    return { file: f, text };
  });
  if (dry) {
    console.log(`\n[monthly dry] 将生成：${target}`);
    console.log(`[monthly dry] 素材：${weeklies.join('、')}`);
    console.log('[monthly dry] 模板降级预览（dry 不调用模型）：');
    console.log(monthlyTemplate(monthKey, parts));
    await maybeProfile({ monthKey });
    await maybePersonaEvolve({ monthKey });
    return;
  }
  let content = null;
  let degraded = false;
  try {
    const result = await generateText({
      system: MONTHLY_SYSTEM,
      user: monthlyUser(monthKey, parts, memory, updated),
      maxTokens: 2400,
      temperature: 0.4
    });
    content = result.text;
    log(`monthly-${monthKey}.md 由模型生成（${result.provider}）`);
  } catch (error) {
    log(`月报模型失败（降级模板）：${String(error?.message ?? error).slice(0, 200)}`);
    degraded = true;
    content = monthlyTemplate(monthKey, parts);
  }
  try {
    atomicWriteFile(target, content.endsWith('\n') ? content : content + '\n');
    log(`已写 monthly-${monthKey}.md（${degraded ? 'degraded 模板' : '模型'}，${content.length} 字）`);
  } catch (error) {
    log(`月报写入失败：${String(error?.message ?? error)}`);
    process.exit(1);
  }
  await maybeProfile({ monthKey });
  await maybePersonaEvolve({ monthKey });
}

// ---------- 主流程 ----------

// 主流程收进 main()：被测试 import 时只拿到纯函数导出，不跑归档、不写文件（守卫生效）。
async function main() {
const now = new Date();
const monday = lastWeekMonday(now);
const sunday = addDays(monday, 6);
const weekLabel = `${fmtDate(monday)}（周一）~ ${fmtDate(sunday)}（周日）`;
const weeklyFile = path.join(archiveDir, `weekly-${fmtDate(monday)}.md`);
const memory = readMemorySummary();
const updated = memory.at ? `最后更新 ${fmtDate(new Date(memory.at))}` : '无更新时间';
const factsInfo = factsMaterial(readFacts(), monday, addDays(sunday, 1));

log(`[weekly-archive] ${dry ? 'dry run' : 'run'} 目标周：${weekLabel}${force ? '（--force）' : ''}`);
log(`输出：${weeklyFile}`);

if (fs.existsSync(weeklyFile) && !force) {
  log('目标文件已存在且未 --force，跳过（幂等）');
  await maybeMonthly({ now, memory, updated });
  process.exit(0);
}

if (dry) {
  console.log(`输入：memory-summary.md ${memory.text.length} 字（${updated}）；备忘共 ${factsInfo.total} 条（本周新增 ${factsInfo.newCount} 条）`);
  console.log('\n--- 以下为模板降级内容预览（dry 不调用模型；实际运行会先尝试模型生成叙事）---\n');
  console.log(weeklyTemplate({ weekLabel, memory, factsText: factsInfo.text, updated }));
  await maybeMonthly({ now, memory, updated });
  process.exit(0);
}

let content = null;
let degraded = false;
try {
  const result = await generateText({
    system: WEEKLY_SYSTEM,
    user: weeklyUser({ weekLabel, memory, factsText: factsInfo.text, updated }),
    maxTokens: 1600,
    temperature: 0.4
  });
  content = result.text;
  log(`weekly-${fmtDate(monday)}.md 由模型生成（${result.provider}）`);
} catch (error) {
  log(`周报模型失败（降级模板）：${String(error?.message ?? error).slice(0, 200)}`);
  degraded = true;
  content = weeklyTemplate({ weekLabel, memory, factsText: factsInfo.text, updated });
}

try {
  atomicWriteFile(weeklyFile, content.endsWith('\n') ? content : content + '\n');
  log(`已写 weekly-${fmtDate(monday)}.md（${degraded ? 'degraded 模板' : '模型'}，${content.length} 字）`);
} catch (error) {
  log(`周报写入失败：${String(error?.message ?? error)}`);
  process.exit(1);
}

await maybeMonthly({ now, memory, updated });
if (degraded) console.log('[weekly-archive] degraded（模型不可用，已用模板写入）');
}

const entry = process.argv[1];
let isMain = false;
try { isMain = import.meta.url === pathToFileURL(path.resolve(entry)).href; } catch { isMain = false; }
if (isMain) await main();
