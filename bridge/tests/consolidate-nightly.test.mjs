import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { createMindStore } from '../src/mind/store.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const scriptUrl = pathToFileURL(path.join(ROOT, 'scripts', 'consolidate-nightly.mjs')).href;

// 导入脚本本身：必须不触发主流程（守卫生效），只拿到纯函数导出。
const {
  EXTRACT_SYSTEM,
  buildExtractPrompt,
  parseExtractedFacts,
  localDateKey,
  shouldConsolidate,
  selectDiaryEntries,
  nextDiaryUpToAt,
  WANDER_SYSTEM,
  buildWanderPrompt,
  parseWanderSeeds,
  moodLabelOf,
  selectNostalgiaRows,
  buildNostalgiaSeed,
  COUNTERFACTUAL_SYSTEM,
  buildCounterfactualPrompt,
  parseCounterfactual
} = await import(scriptUrl);

test('导入 consolidate-nightly.mjs 不触发主流程，纯函数可导出', () => {
  assert.equal(typeof parseExtractedFacts, 'function');
  assert.equal(typeof buildExtractPrompt, 'function');
  assert.equal(typeof localDateKey, 'function');
  assert.equal(typeof shouldConsolidate, 'function');
  assert.equal(typeof selectDiaryEntries, 'function');
  assert.equal(typeof nextDiaryUpToAt, 'function');
  assert.equal(typeof buildWanderPrompt, 'function');
  assert.equal(typeof parseWanderSeeds, 'function');
  assert.equal(typeof WANDER_SYSTEM, 'string');
  assert.equal(typeof moodLabelOf, 'function');
  assert.equal(typeof selectNostalgiaRows, 'function');
  assert.equal(typeof buildNostalgiaSeed, 'function');
  assert.equal(typeof COUNTERFACTUAL_SYSTEM, 'string');
  assert.equal(typeof buildCounterfactualPrompt, 'function');
  assert.equal(typeof parseCounterfactual, 'function');
});

test('parseExtractedFacts：行、序号前缀、空行、「无」', () => {
  const raw = [
    '1. 主人喜欢猫',
    '2、每周五晚上打游戏',
    '- 主人不吃香菜',
    '* 主人爱喝冰美式',
    '',
    '   ',
    '无',
    '无。'
  ].join('\n');
  assert.deepEqual(parseExtractedFacts(raw), [
    '主人喜欢猫',
    '每周五晚上打游戏',
    '主人不吃香菜',
    '主人爱喝冰美式'
  ]);
});

test('parseExtractedFacts：只有「无」/空/非字符串 → 空数组', () => {
  assert.deepEqual(parseExtractedFacts('无'), []);
  assert.deepEqual(parseExtractedFacts('无。'), []);
  assert.deepEqual(parseExtractedFacts(''), []);
  assert.deepEqual(parseExtractedFacts('   \n\n  '), []);
  assert.deepEqual(parseExtractedFacts(null), []);
});

test('parseExtractedFacts：去掉序号后保留行内内容与缩进', () => {
  assert.deepEqual(parseExtractedFacts('  1. 第一条  \n  第二条\n3) 第三条'), ['第一条', '第二条', '第三条']);
});

test('buildExtractPrompt：含日记内容、日期与上限 5 条指令', () => {
  const prompt = buildExtractPrompt([
    { text: '主人今天说以后每周五晚上都要一起打游戏。', at: 1000, date: '2026-11-27' },
    { text: '主人不喜欢吃香菜。', at: 2000, date: '2026-11-28' }
  ]);
  assert.ok(prompt.includes('主人今天说以后每周五晚上都要一起打游戏。'));
  assert.ok(prompt.includes('主人不喜欢吃香菜。'));
  assert.ok(prompt.includes('(2026-11-27)'));
  assert.ok(prompt.includes('(2026-11-28)'));
  assert.ok(prompt.includes('最多 5 条'));
  assert.ok(prompt.includes('共 2 条'));
});

test('buildExtractPrompt：每条截 300 字；空列表仍含指令', () => {
  const longText = 'x'.repeat(350);
  const prompt = buildExtractPrompt([{ text: longText, at: 1 }]);
  assert.ok(prompt.includes('x'.repeat(300)));
  assert.ok(!prompt.includes('x'.repeat(301)));
  const empty = buildExtractPrompt([]);
  assert.ok(empty.includes('共 0 条'));
  assert.ok(empty.includes('最多 5 条'));
});

test('localDateKey / shouldConsolidate：marker 逻辑', () => {
  const now = new Date(2026, 10, 28, 14, 0); // 本地时区 2026-11-28
  assert.equal(localDateKey(now), '2026-11-28');
  assert.equal(shouldConsolidate({ lastConsolidatedAt: '2026-11-28', now }), false);
  assert.equal(shouldConsolidate({ lastConsolidatedAt: '2026-11-28', now, force: true }), true);
  assert.equal(shouldConsolidate({ lastConsolidatedAt: '2026-11-27', now }), true);
  assert.equal(shouldConsolidate({ lastConsolidatedAt: null, now }), true);
});

test('selectDiaryEntries：增量过滤（at > upTo）、升序、最多 max 条', () => {
  const items = [
    { text: 'a', at: 100 },
    { text: 'b', at: 300 },
    { text: 'c', at: 200 },
    { text: 'd', at: 400 }
  ];
  assert.deepEqual(selectDiaryEntries(items, 150).map((i) => i.at), [200, 300, 400]);
  assert.deepEqual(selectDiaryEntries(items, 150, 2).map((i) => i.at), [300, 400]);
  assert.deepEqual(selectDiaryEntries(items, 400), []);
  assert.deepEqual(selectDiaryEntries([], 0), []);
});

test('nextDiaryUpToAt：推进到新条目最大 at，无新条目保持原值', () => {
  assert.equal(nextDiaryUpToAt([{ at: 100 }, { at: 300 }], 50), 300);
  assert.equal(nextDiaryUpToAt([], 50), 50);
  assert.equal(nextDiaryUpToAt([{ at: 50 }], 100), 100);
});

test('EXTRACT_SYSTEM 包含核心指令', () => {
  assert.ok(EXTRACT_SYSTEM.includes('最多 5 条'));
  assert.ok(EXTRACT_SYSTEM.includes('无'));
});

test('脚本 --dry 独立运行：退出码 0 且打印计划（零写入、不调模型）', async () => {
  const script = path.join(ROOT, 'scripts', 'consolidate-nightly.mjs');
  const child = spawn(process.execPath, [script, '--dry'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stderr.on('data', (chunk) => { err += chunk; });
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('--dry spawn 超时'));
    }, 30000);
    child.on('exit', (c) => { clearTimeout(timer); resolve(c); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
  assert.equal(code, 0, `exit=${code} stderr=${err.slice(0, 400)}`);
  assert.match(out, /dry run/);
  assert.match(out, /计划：/);
});

test('脚本 --dry --force：完整计划里打印怀旧重放与反事实想象两步（零写入、不调模型）', async () => {
  // 用 --force 绕过「今天已跑过」的跳过分支，让完整计划确定性地打印出来。
  const script = path.join(ROOT, 'scripts', 'consolidate-nightly.mjs');
  const child = spawn(process.execPath, [script, '--dry', '--force'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stderr.on('data', (chunk) => { err += chunk; });
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('--dry --force spawn 超时'));
    }, 30000);
    child.on('exit', (c) => { clearTimeout(timer); resolve(c); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
  assert.equal(code, 0, `exit=${code} stderr=${err.slice(0, 400)}`);
  assert.match(out, /计划：执行/);
  // 两步标题与结论必须出现在计划里（触发与否取决于状态，但步骤标题始终打印）。
  assert.match(out, /怀旧重放/);
  assert.match(out, /反事实想象/);
});

// ---------- 思绪漫游（P0-3） ----------

test('WANDER_SYSTEM：睡前发呆精神 + 不解决/不下结论 + 格式指令', () => {
  assert.ok(WANDER_SYSTEM.includes('睡前发呆'));
  assert.ok(WANDER_SYSTEM.includes('不是工作报告'));
  assert.ok(WANDER_SYSTEM.includes('不需要解决任何问题'));
  assert.ok(WANDER_SYSTEM.includes('不需要下结论'));
  assert.ok(WANDER_SYSTEM.includes('[念头]/[心情]/[话题]'));
});

test('buildWanderPrompt：含输入各段与睡前发呆精神', () => {
  const prompt = buildWanderPrompt({
    summaryText: '昨天他说了截图的事。',
    moodText: 'valence=0.2',
    concernsText: '还没正面回他。',
    memoryText: '旧事：托盘溢出面板。',
    undercurrentText: '猫都替你躺平了。'
  });
  assert.ok(prompt.includes('昨天他说了截图的事。'));
  assert.ok(prompt.includes('valence=0.2'));
  assert.ok(prompt.includes('还没正面回他。'));
  assert.ok(prompt.includes('旧事：托盘溢出面板。'));
  assert.ok(prompt.includes('猫都替你躺平了。'));
  assert.ok(prompt.includes('睡前发呆'));
  assert.ok(prompt.includes('不是工作报告'));
  assert.ok(prompt.includes('[念头]/[心情]/[话题]'));
});

test('buildWanderPrompt：空输入仍有要求与精神', () => {
  const prompt = buildWanderPrompt({});
  assert.ok(prompt.includes('【要求】'));
  assert.ok(prompt.includes('睡前发呆'));
  assert.ok(prompt.includes('1-3 条'));
});

test('parseWanderSeeds：三类型归类、非法行丢弃、最多 3 条', () => {
  const raw = [
    '[念头] 明天想问他截图找到了没有',
    '这句没有前缀，丢弃',
    '[心情] 有点想他',
    '[话题] 托盘面板那个 bug',
    '[念头] 第四条，超出上限丢弃',
    ''
  ].join('\n');
  assert.deepEqual(parseWanderSeeds(raw), [
    { type: 'thought', text: '明天想问他截图找到了没有' },
    { type: 'moodShift', text: '有点想他' },
    { type: 'topicSeed', text: '托盘面板那个 bug' }
  ]);
});

test('parseWanderSeeds：剥 think 与围栏、认【】、空回退', () => {
  const raw = [
    '```',
    '【念头】隔着屏幕也想问一句',
    '```',
    '<think>他会不会已经睡了</think>',
    '[心情]：有一点慌'
  ].join('\n');
  assert.deepEqual(parseWanderSeeds(raw), [
    { type: 'thought', text: '隔着屏幕也想问一句' },
    { type: 'moodShift', text: '有一点慌' }
  ]);
  assert.deepEqual(parseWanderSeeds(null), []);
  assert.deepEqual(parseWanderSeeds(''), []);
  assert.deepEqual(parseWanderSeeds('  随便写点什么没有前缀'), []);
  assert.deepEqual(parseWanderSeeds('[念头]'), []);
});

// ---------- mind store seeds（P0-3 种子存储） ----------

const SEED_TTL = 48 * 60 * 60 * 1000;

test('seeds：addSeeds 合并去重（同 text 去重）、非法条目丢弃、持久化读写', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-seeds-'));
  const mind = createMindStore({ root, character: { card: { name: '鱼' } } });
  const now = 1000000;
  const added = mind.addSeeds([
    { type: 'thought', text: '想他', source: 'wander', createdAt: now, ttl: SEED_TTL },
    { type: 'thought', text: '想他', source: 'wander', createdAt: now, ttl: SEED_TTL }, // 同 text 去重
    { type: 'moodShift', text: '有点慌', source: 'wander', createdAt: now },
    { type: 'badType', text: '非法类型丢弃', source: 'wander', createdAt: now }
  ], now);
  assert.equal(added.length, 2);
  assert.deepEqual(added.map((s) => s.text).sort(), ['想他', '有点慌']);
  assert.deepEqual(added.map((s) => s.type).sort(), ['moodShift', 'thought']);

  // 同实例读回 + 新实例（模拟另一进程）从文件读回
  assert.equal(mind.readSeeds(now).length, 2);
  const again = createMindStore({ root, character: { card: { name: '鱼' } } });
  const fresh = again.readSeeds(now);
  assert.equal(fresh.length, 2);
  assert.ok(fresh.every((s) => s.createdAt > 0 && s.ttl === SEED_TTL));
  // ttl 过期过滤：48h 后全部作废
  assert.deepEqual(again.readSeeds(now + SEED_TTL + 1), []);
});

test('seeds：文件缺失/损坏 → readSeeds 空数组，不抛错', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-seeds-bad-'));
  const mind = createMindStore({ root, character: { card: { name: '鱼' } } });
  assert.deepEqual(mind.readSeeds(), []);
  fs.writeFileSync(path.join(root, 'seeds.json'), '{不是数组', 'utf8');
  assert.deepEqual(mind.readSeeds(), []);
});

test('seeds：每类上限裁剪（thought≤10、moodShift≤5），新者优先', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-seedcap-'));
  const mind = createMindStore({ root, character: { card: { name: '鱼' } } });
  const thoughts = [];
  for (let i = 1; i <= 12; i += 1) {
    thoughts.push({ type: 'thought', text: `念头${i}`, source: 'wander', createdAt: 1000 + i, ttl: SEED_TTL });
  }
  const saved = mind.addSeeds(thoughts, 2000);
  assert.equal(saved.length, 10);
  assert.ok(!saved.some((s) => s.text === '念头1')); // 最旧的被裁掉
  assert.ok(!saved.some((s) => s.text === '念头2'));
  assert.ok(saved.some((s) => s.text === '念头12'));

  const moods = Array.from({ length: 7 }, (_, i) => ({ type: 'moodShift', text: `心情${i}`, source: 'wander', createdAt: 2000 + i, ttl: SEED_TTL }));
  const saved2 = mind.addSeeds(moods, 3000);
  assert.equal(saved2.filter((s) => s.type === 'moodShift').length, 5);
  assert.equal(saved2.filter((s) => s.type === 'thought').length, 10); // 旧 thought 不被 mood 挤掉
});

test('seeds：总上限裁剪（≤20）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-seedtotal-'));
  const mind = createMindStore({ root, character: { card: { name: '鱼' } } });
  const items = [];
  for (let i = 1; i <= 10; i += 1) items.push({ type: 'thought', text: `念头${i}`, source: 'wander', createdAt: 1000 + i, ttl: SEED_TTL });
  for (let i = 1; i <= 5; i += 1) items.push({ type: 'moodShift', text: `心情${i}`, source: 'wander', createdAt: 2000 + i, ttl: SEED_TTL });
  for (let i = 1; i <= 10; i += 1) items.push({ type: 'topicSeed', text: `话题${i}`, source: 'wander', createdAt: 3000 + i, ttl: SEED_TTL });
  const saved = mind.addSeeds(items, 4000);
  assert.equal(saved.length, 20);
  assert.equal(saved.filter((s) => s.type === 'topicSeed').length, 10);
  assert.equal(saved.filter((s) => s.type === 'moodShift').length, 5);
  assert.equal(saved.filter((s) => s.type === 'thought').length, 5); // 只剩最新的 5 条念头
});

// ---------- 怀旧重放（P1-2 后半，H17） ----------

test('buildNostalgiaSeed：拼「想起那次…」并截断超长文本', () => {
  assert.equal(buildNostalgiaSeed({ text: '主人夸我乖，还摸了摸头' }), '想起那次主人夸我乖，还摸了摸头');
  const long = '暖'.repeat(300);
  const out = buildNostalgiaSeed({ text: long });
  assert.ok(out.startsWith('想起那次'));
  assert.equal(out.length, '想起那次'.length + 240 + 1); // 240 字 + 省略号
});

test('buildNostalgiaSeed：非法输入（null/非对象/空文本）→ null', () => {
  assert.equal(buildNostalgiaSeed(null), null);
  assert.equal(buildNostalgiaSeed('不是对象'), null);
  assert.equal(buildNostalgiaSeed({}), null);
  assert.equal(buildNostalgiaSeed({ text: '   ' }), null);
});

test('moodLabelOf：显式 label 直通、按 valence/arousal 推导、非法回退 calm', () => {
  assert.equal(moodLabelOf({ label: 'sad' }), 'sad');
  assert.equal(moodLabelOf({ label: 'angry', valence: 0.5 }), 'angry'); // 显式 label 优先
  assert.equal(moodLabelOf({ valence: -0.5, arousal: 0.7 }), 'angry');
  assert.equal(moodLabelOf({ valence: -0.5, arousal: 0.3 }), 'sad');
  assert.equal(moodLabelOf({ valence: 0, arousal: 0.9 }), 'anxious');
  assert.equal(moodLabelOf({ valence: 0.4, arousal: 0.4 }), 'calm');
  assert.equal(moodLabelOf(null), 'calm');
  assert.equal(moodLabelOf({}), 'calm');
});

test('selectNostalgiaRows：importance≥6 + 正向筛选，按 importance 取前 2', () => {
  const rows = [
    { text: '主人凶我，说我烦', importance: 9, tags: [] }, // 非正向
    { text: '主人夸我乖', importance: 8, tags: [] }, // 文本正向
    { text: '一起看剧那次很开心', importance: 7, tags: ['affection'] }, // tag 正向
    { text: '贴贴很暖', importance: 5, tags: ['affection'] }, // importance 不够
    { text: '', importance: 9, tags: ['affection'] }, // 空文本
    null, // 非法行
    { text: '周末打游戏', importance: 9, tags: [] } // 非正向
  ];
  assert.deepEqual(selectNostalgiaRows(rows).map((r) => r.text), ['主人夸我乖', '一起看剧那次很开心']);
});

test('selectNostalgiaRows：空/非数组/无正向候选 → 空数组', () => {
  assert.deepEqual(selectNostalgiaRows(null), []);
  assert.deepEqual(selectNostalgiaRows([]), []);
  assert.deepEqual(selectNostalgiaRows([{ text: '普通旧事', importance: 6 }]), []);
});

// ---------- 反事实想象（P2-3，H16+E14） ----------

test('buildCounterfactualPrompt：三元组入 prompt + 反事实句式要求', () => {
  const prompt = buildCounterfactualPrompt({ said: '你都不回我消息', reaction: 'negative', mood: 'sad' });
  assert.ok(prompt.includes('你都不回我消息'));
  assert.ok(prompt.includes('negative'));
  assert.ok(prompt.includes('sad'));
  assert.ok(prompt.includes('如果我上次那样说，他大概会'));
});

test('buildCounterfactualPrompt：字段别名兼容、非法输入 → null', () => {
  const alias = buildCounterfactualPrompt({ initiated: '先睡了', response: 'ignored', emotion: 'anxious' });
  assert.ok(alias.includes('先睡了'));
  assert.ok(alias.includes('ignored'));
  assert.ok(alias.includes('anxious'));
  // 与 src/character/cause-effect.js 的三元组字段对齐（initiatedText/moodAfter/reaction）。
  const real = buildCounterfactualPrompt({ initiatedText: '你都不回我消息', reaction: 'negative', moodAfter: 'sad' });
  assert.ok(real.includes('你都不回我消息'));
  assert.ok(real.includes('negative'));
  assert.ok(real.includes('sad'));
  assert.equal(buildCounterfactualPrompt(null), null);
  assert.equal(buildCounterfactualPrompt({}), null);
  assert.equal(buildCounterfactualPrompt({ said: '', reaction: '', mood: 'sad' }), null);
});

test('parseCounterfactual：剥 think/围栏/序号，取第一条有效行', () => {
  const raw = [
    '```',
    '<think>复盘一下</think>',
    '1. 如果我上次直接问，他大概会告诉我。',
    '2. 第二句会被忽略'
  ].join('\n');
  assert.equal(parseCounterfactual(raw), '如果我上次直接问，他大概会告诉我。');
  assert.equal(parseCounterfactual('  - 如果我直接说想他'), '如果我直接说想他');
});

test('parseCounterfactual：空/无有效行 → null', () => {
  assert.equal(parseCounterfactual(null), null);
  assert.equal(parseCounterfactual(''), null);
  assert.equal(parseCounterfactual('```\n- \n<think>只有思考</think>'), null);
});

test('COUNTERFACTUAL_SYSTEM：反事实精神 + 单条输出要求', () => {
  assert.ok(COUNTERFACTUAL_SYSTEM.includes('反事实'));
  assert.ok(COUNTERFACTUAL_SYSTEM.includes('只输出一条'));
  assert.ok(COUNTERFACTUAL_SYSTEM.includes('如果我上次那样说，他大概会'));
});
