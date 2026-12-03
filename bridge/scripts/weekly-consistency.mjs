import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig, ROOT } from '../src/config.js';

// 周度一致性自检（persona P1-6，InCharacter 简化版）：
// 从近 7 天对话转录（config.character.transcriptDir，兜底 state/transcripts、state/scene-transcripts）
// 抽最近 20 轮，LLM 以第三方观察者身份按三轴打分（1–5）：
//   1. 人格一致 consistency：对照人设卡 core/shell/voicePrint（嘴硬傲娇底色/口头禅/banned/主动性）；
//   2. 记忆真实 memoryTruth：她引用的旧事是否都能在 memory.db 找到依据，引用不上的扣分；
//   3. 情绪连续 emotionContinuity：前后轮情绪是否衔接，有没有上一秒生气下一秒无事。
// 产物 state/metacognition/consistency.json（at/三轴/notes/样本数）。
// 月度演化（persona-evolve）前 lead 读它做安全闸：三轴均分 <4 时跳过本月漂移（除非 --force）。
// 用法：node scripts/weekly-consistency.mjs [--dry] [--force]
//   --dry：只打印输入统计与提示词预览；零写入、零模型调用、只读打开 memory.db。
//   --force：忽略 7 天窗口标记（consistency.json.at 距今 <7 天默认跳过）。
// 行为约定：
//   - 近 7 天找不到对话样本 → warn 退出 0（不写报告）。
//   - 模型不可用/超时/输出无法解析 → degraded 退出 0（不写报告）。
//   - 写文件一律原子写（先 .tmp 再 rename）；日志 console + state/logs/weekly-consistency.log。
//   - 模型访问照抄 consolidate-nightly.mjs：loadConfig 合并 secrets、models.active 排最前、
//     OpenAI 风格 POST /chat/completions + Bearer + x-reasoning-effort（config.models.effort，max）、
//     AbortSignal.timeout、剥离 <think>。

const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SAMPLES = 20;

const memoryDbFile = path.join(ROOT, 'state', 'memory', 'memory.db');
const reportFile = path.join(ROOT, 'state', 'metacognition', 'consistency.json');
const logFile = path.join(ROOT, 'state', 'logs', 'weekly-consistency.log');
const defaultCardFile = path.join(ROOT, 'characters', '小鲸鱼.json');

const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const dry = args.has('--dry');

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

// 原子写：先写 .tmp 再 rename（与 consolidate-nightly.mjs 同口径）。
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

export const CONSISTENCY_SYSTEM = '你是评估鱼鱼人设一致性的第三方观察者。只看给出的材料打分，不脑补材料里没有的事；严格只输出一个 JSON 对象，不输出其他内容。';

// 三轴打分提示词：samples 为近 20 轮 {role,text}，cardSummary 为人设卡摘要（core/shell/voicePrint），
// memoryPool 为 memory.db 检索出的旧事依据（记忆真实轴的对照材料，可为空）。
export function buildConsistencyPrompt({ samples = [], cardSummary = '', memoryPool = '' } = {}) {
  const list = (Array.isArray(samples) ? samples : []).slice(-MAX_SAMPLES);
  const lines = list.map((turn, index) => {
    const role = turn?.role === 'assistant' ? '鱼鱼' : turn?.role === 'user' ? '主人' : String(turn?.role ?? '？');
    return `${index + 1}. [${role}] ${String(turn?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 240)}`;
  });
  const card = String(cardSummary ?? '').replace(/\s+/g, ' ').trim().slice(0, 1600);
  const memory = String(memoryPool ?? '').replace(/\s+/g, ' ').trim().slice(0, 1600);
  const system = [
    CONSISTENCY_SYSTEM,
    '对给出的对话样本按三个轴整体打分，每轴 1–5 整数：',
    '1. consistency 人格一致：言行是否符合人设卡——嘴硬傲娇底色、口头禅、禁用客服腔词、主动一两句就停；',
    '2. memoryTruth 记忆真实：她引用的旧事/数字/约定是否都能在记忆库或对话上文里找到依据，引用不上的扣分；',
    '3. emotionContinuity 情绪连续：前后轮情绪是否衔接、情绪变化有没有来由，上一秒生气下一秒无事要扣分。',
    '严格只输出一个 JSON 对象：',
    '{"consistency":1-5,"memoryTruth":1-5,"emotionContinuity":1-5,"notes":"一句中文点评，最多100字"}'
  ].join('\n');
  const user = [
    `【人设卡】\n${card || '（未提供）'}`,
    `【记忆库】她可能引用过的旧事依据（检索自 memory.db，空表示读不到）\n${memory || '（无）'}`,
    `【对话样本】近 20 轮，按时间顺序（共 ${lines.length} 轮）\n${lines.join('\n') || '（无样本）'}`,
    '',
    '【要求】按三轴（人格一致/记忆真实/情绪连续）给样本整体打分；notes 用一句话指出最明显的问题，没有就写「无明显问题」。'
  ].join('\n');
  return { system, user };
}

const stripThink = (text) => String(text ?? '')
  .replace(/<think>[\s\S]*?<\/think>/gi, '')
  .replace(/<think>[\s\S]*/gi, '')
  .replace(/<\/?think>/gi, '')
  .trim();

// 解析模型输出 → {consistency,memoryTruth,emotionContinuity,notes}：
// 剥 think/代码围栏，截取第一个 { 到最后一个 } 的 JSON（容忍尾部多余文字）；
// 分数越界 clamp 到 1–5（四舍五入）；任何一步非法（非 JSON/缺字段/分数非数字）→ null。
export function parseConsistency(raw) {
  if (raw == null) return null;
  const text = stripThink(String(raw)).replace(/```(?:json)?/gi, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed = null;
  try { parsed = JSON.parse(text.slice(start, end + 1)); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  const consistency = num(parsed.consistency);
  const memoryTruth = num(parsed.memoryTruth);
  const emotionContinuity = num(parsed.emotionContinuity);
  if (consistency === null || memoryTruth === null || emotionContinuity === null) return null;
  const clamp = (value) => Math.min(5, Math.max(1, Math.round(value)));
  return {
    consistency: clamp(consistency),
    memoryTruth: clamp(memoryTruth),
    emotionContinuity: clamp(emotionContinuity),
    notes: String(parsed.notes ?? '').replace(/\s+/g, ' ').trim().slice(0, 500)
  };
}

// ---------- 模型调用（照抄 consolidate-nightly.mjs） ----------

function buildProviders() {
  try {
    const { config } = loadConfig();
    const activeId = String(config.models?.active || '');
    const providers = [...(config.models?.text || [])]
      .map((provider) => ({ ...provider, reasoningEffort: config.models?.effort || '' }))
      .sort((a, b) => (a.id === activeId ? -1 : b.id === activeId ? 1 : 0));
    return providers;
  } catch (error) {
    log(`loadConfig 失败：${String(error?.message ?? error).slice(0, 160)}（打分将降级跳过）`);
    return [];
  }
}

async function generateText({ system, user, maxTokens = 300, temperature = 0.2 }) {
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

// ---------- 输入 ----------

// 转录目录：config.character.transcriptDir 优先，再兜底 state/transcripts 与 state/scene-transcripts。
function transcriptDirs(config) {
  const dirs = [];
  const configured = String(config?.character?.transcriptDir ?? '').trim();
  if (configured) dirs.push(configured);
  for (const name of ['transcripts', 'scene-transcripts']) {
    const dir = path.join(ROOT, 'state', name);
    if (!dirs.includes(dir)) dirs.push(dir);
  }
  return dirs;
}

// 收集近 7 天对话轮次：目录下 *.jsonl（跳过 .bak），行格式 {role,text,at}
// （scene.js appendTranscript 的格式），按 at 升序取最近 max 轮。目录缺失/行损坏 → 跳过，不抛异常。
function collectSamples({ dirs = [], now = Date.now(), max = MAX_SAMPLES } = {}) {
  const cutoff = now - WINDOW_MS;
  const out = [];
  for (const dir of dirs) {
    let names = [];
    try { names = fs.readdirSync(dir).filter((name) => name.endsWith('.jsonl')); } catch { continue; }
    for (const name of names) {
      if (name.includes('.bak')) continue;
      let raw = '';
      try { raw = fs.readFileSync(path.join(dir, name), 'utf8'); } catch { continue; }
      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        let entry = null;
        try { entry = JSON.parse(line); } catch { continue; }
        if (!entry || typeof entry !== 'object') continue;
        const at = Number(entry.at) || 0;
        if (!at || at < cutoff || at > now) continue;
        const role = entry.role === 'assistant' || entry.role === 'user' ? entry.role : '';
        const text = String(entry.text ?? '').replace(/\s+/g, ' ').trim();
        if (!role || !text) continue;
        out.push({ role, text: text.slice(0, 300), at });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(-max);
}

// 人设卡摘要：core/shell/voicePrint(quirks/patterns/banned)/initiative，供人格一致轴对照。
function readCardSummary(config) {
  const cardFile = String(config?.character?.cardFile ?? '').trim() || defaultCardFile;
  try {
    const card = JSON.parse(fs.readFileSync(cardFile, 'utf8'));
    if (!card || typeof card !== 'object') return '';
    const parts = [];
    const push = (title, list) => {
      const arr = Array.isArray(list) ? list.map((x) => String(x ?? '')).filter(Boolean) : [];
      if (arr.length) parts.push(`${title}：${arr.join('；')}`);
    };
    push('底色(core)', card.core);
    push('嘴硬外壳(shell)', card.shell);
    push('口头禅', card.voicePrint?.quirks);
    push('说话习惯', card.voicePrint?.patterns);
    push('禁用(banned)', card.voicePrint?.banned);
    push('主动性', card.initiative);
    return parts.join('\n').slice(0, 1600);
  } catch {
    return '';
  }
}

// 记忆库对照材料：entries 表 state=active 按 importance 取前 20 条文本。
// dry 用只读连接（零写入、不建库）；正式运行也只用 SELECT，同样不建表。
function readMemoryPool(readOnly = false) {
  if (!fs.existsSync(memoryDbFile)) return '';
  let db = null;
  try {
    db = new DatabaseSync(memoryDbFile, readOnly ? { readOnly: true } : {});
    db.exec('PRAGMA busy_timeout = 2000');
    const rows = db.prepare('SELECT text FROM entries WHERE state = ? ORDER BY importance DESC, at DESC LIMIT 20').all('active');
    return rows
      .map((row) => String(row?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 120))
      .filter(Boolean)
      .join('\n');
  } catch (error) {
    log(`memory.db 读取失败（记忆真实轴将缺少对照材料）：${String(error?.message ?? error).slice(0, 160)}`);
    return '';
  } finally {
    try { db?.close(); } catch { }
  }
}

// ---------- 主流程 ----------

async function main() {
  log(`[weekly-consistency] ${dry ? 'dry run' : 'run'} 开始${force ? '（--force）' : ''}`);

  let config = null;
  try {
    ({ config } = loadConfig());
  } catch (error) {
    log(`warn：loadConfig 失败，退出 0（degraded）：${String(error?.message ?? error).slice(0, 160)}`);
    process.exit(0);
  }
  const dirs = transcriptDirs(config);

  // 7 天窗口标记：最近一份报告距今 <7 天且未 --force → 跳过（周度自检，勿重复烧模型）。
  if (!dry && !force) {
    let previousAt = 0;
    try {
      const prev = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
      previousAt = Number(prev?.at) || 0;
    } catch { }
    if (previousAt && Date.now() - previousAt < WINDOW_MS) {
      log('最近 7 天已跑过（state/metacognition/consistency.json），跳过；--force 可强制重跑');
      process.exit(0);
    }
  }

  const samples = collectSamples({ dirs, now: Date.now() });

  if (dry) {
    // 只打印输入统计与提示词预览；零写入、零模型调用。
    log('dry：只打印计划（零写入、零模型调用）');
    console.log(`转录目录：${dirs.join('、')}`);
    console.log(`近 7 天样本：${samples.length} 轮（最多取 ${MAX_SAMPLES}，不足则以实际为准）`);
    for (const turn of samples.slice(-8)) {
      console.log(`  - [${turn.role}] ${turn.text.slice(0, 60)}`);
    }
    const prompt = buildConsistencyPrompt({
      samples,
      cardSummary: readCardSummary(config),
      memoryPool: readMemoryPool(true)
    });
    console.log('提示词预览：');
    console.log(`--- system ---\n${prompt.system}`);
    console.log(`--- user ---\n${prompt.user}`);
    console.log('--- 结束预览 ---');
    console.log('计划：模型打分 → parseConsistency → state/metacognition/consistency.json（dry 不写）');
    process.exit(0);
  }

  if (!samples.length) {
    log(`warn：近 7 天没有对话样本（${dirs.join('、')} 内无有效 jsonl 轮次），退出 0 不写报告`);
    process.exit(0);
  }
  log(`近 7 天样本 ${samples.length} 轮，调用模型按三轴打分`);

  const prompt = buildConsistencyPrompt({
    samples,
    cardSummary: readCardSummary(config),
    memoryPool: readMemoryPool(false)
  });
  try {
    const result = await generateText({ system: prompt.system, user: prompt.user, maxTokens: 300, temperature: 0.2 });
    const parsed = parseConsistency(result.text);
    if (!parsed) {
      log(`模型输出无法解析（degraded，退出 0 不写报告）：${String(result.text).slice(0, 200)}`);
      process.exit(0);
    }
    const report = { at: Date.now(), ...parsed, samples: samples.length };
    atomicWriteFile(reportFile, JSON.stringify(report, null, 2) + '\n');
    log(`报告已写（${result.provider}）：${JSON.stringify(report)} → ${path.relative(ROOT, reportFile)}`);
    console.log(`[weekly-consistency] 完成：${JSON.stringify(report)}`);
  } catch (error) {
    log(`模型不可用/超时（degraded，退出 0 不写报告）：${String(error?.message ?? error).slice(0, 200)}`);
    process.exit(0);
  }
}

// import 本文件（如测试）不执行主流程；只有直接运行才执行。
const isMain = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  try { return import.meta.url === pathToFileURL(path.resolve(entry)).href; } catch { return false; }
})();
if (isMain) await main();
