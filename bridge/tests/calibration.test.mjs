import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { createCalibration } from '../src/character/calibration.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const scriptUrl = pathToFileURL(path.join(ROOT, 'scripts', 'weekly-consistency.mjs')).href;

// 导入脚本本身：必须不触发主流程（守卫生效），只拿到纯函数导出。
const { buildConsistencyPrompt, parseConsistency, CONSISTENCY_SYSTEM } = await import(scriptUrl);

const HOUR = 60 * 60 * 1000;
const T = Date.UTC(2026, 10, 20, 8, 0, 0); // 固定基准时间，避免真实时钟影响窗口判断

function tempFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'calib-')), 'calibration.json');
}

// ---------- 校准账本（consciousness P1-3） ----------

test('record：默认 confidence/kind、清洗文本、返回条目并入账', () => {
  const cal = createCalibration({ file: '' });
  const item = cal.record({ text: '  我肯定  周五有空  ', at: T });
  assert.equal(item.text, '我肯定 周五有空');
  assert.equal(item.confidence, 0.6);
  assert.equal(item.kind, 'belief');
  assert.equal(item.at, T);
  assert.equal(item.verdict, null);
  assert.equal(cal.snapshot().records.length, 1);
});

test('record：confidence clamp/非法回默认、kind 只认 belief|memory、空文本不入账', () => {
  const cal = createCalibration({ file: '' });
  assert.equal(cal.record({ text: '甲甲', confidence: 3 }).confidence, 1);
  assert.equal(cal.record({ text: '乙乙', confidence: -1 }).confidence, 0);
  assert.equal(cal.record({ text: '丙丙', confidence: 'x' }).confidence, 0.6);
  assert.equal(cal.record({ text: '丁丁', kind: 'memory' }).kind, 'memory');
  assert.equal(cal.record({ text: '戊戊', kind: 'whatever' }).kind, 'belief');
  assert.equal(cal.record({ text: '' }), null);
  assert.equal(cal.record({ text: ' ' }), null);
  assert.equal(cal.record({ text: 'x' }), null); // 清洗后 <2 字
  assert.equal(cal.record(), null); // 无参数也不抛异常
  assert.equal(cal.snapshot().records.length, 5);
});

test('recordCorrection：72h 内文本相关（包含关系/公共 2-gram）→ 判 wrong，返回匹配数', () => {
  const cal = createCalibration({ file: '' });
  const r1 = cal.record({ text: 'BLUE-47 阈值 73.5%', confidence: 0.8, at: T });
  const r2 = cal.record({ text: '端口 4567 还没定模型', confidence: 0.7, at: T + 1 * HOUR });
  const r3 = cal.record({ text: '周五晚上一起打游戏', confidence: 0.6, at: T + 2 * HOUR });
  // 纠正文本包含记录关键词（BLUE-47/阈值）
  const matched = cal.recordCorrection({ text: '不是 BLUE-47，阈值是 82%', at: T + 3 * HOUR });
  assert.equal(matched, 1);
  assert.equal(r1.verdict, 'wrong');
  assert.ok(r1.correctedAt);
  assert.equal(r2.verdict, null);
  assert.equal(r3.verdict, null);
  // 公共 2-gram 匹配（端口）
  const matched2 = cal.recordCorrection({ text: '端口记错了，是 8899', at: T + 4 * HOUR });
  assert.equal(matched2, 1);
  assert.equal(r2.verdict, 'wrong');
  // 同一纠正可命中多条相关未裁决记录（共享「周五」）
  const a = cal.record({ text: '周五晚上一起打游戏', at: T + 5 * HOUR });
  const b = cal.record({ text: '周五晚上打游戏九点', at: T + 5 * HOUR });
  const matched3 = cal.recordCorrection({ text: '周五不打了，改成周六', at: T + 6 * HOUR });
  assert.equal(matched3, 3);
  assert.equal(r3.verdict, 'wrong');
  assert.equal(a.verdict, 'wrong');
  assert.equal(b.verdict, 'wrong');
});

test('recordCorrection：超 72h 窗口、纠正早于记录、已裁决 → 不匹配', () => {
  const cal = createCalibration({ file: '' });
  const old = cal.record({ text: 'BLUE-47 阈值 73.5%', at: T });
  assert.equal(cal.recordCorrection({ text: 'BLUE-47 说错了', at: T + 73 * HOUR }), 0);
  assert.equal(old.verdict, null);
  const future = cal.record({ text: '端口 4567', at: T + 100 * HOUR });
  assert.equal(cal.recordCorrection({ text: '端口说错了', at: T + 50 * HOUR }), 0);
  assert.equal(future.verdict, null);
  const done = cal.record({ text: '端口 4567', at: T + 200 * HOUR });
  assert.equal(cal.recordCorrection({ text: '端口 4567 错了', at: T + 201 * HOUR }), 1);
  assert.equal(cal.recordCorrection({ text: '端口 4567 又错了', at: T + 202 * HOUR }), 0);
  assert.equal(done.verdict, 'wrong');
});

test('recordCorrection：空文本忽略、文本无关不匹配', () => {
  const cal = createCalibration({ file: '' });
  cal.record({ text: '主人周五有空', at: T });
  assert.equal(cal.recordCorrection({ text: ' ' }), 0);
  assert.equal(cal.recordCorrection({ text: '明天要下雨', at: T + 1 * HOUR }), 0);
  assert.equal(cal.snapshot().records[0].verdict, null);
});

test('stats：总体与分档准确率（Fleming 曲线数据），pending 不虚增正确率', () => {
  const cal = createCalibration({ file: '' });
  const now = T + 200 * HOUR;
  cal.record({ text: '主人周五有空', confidence: 0.9, at: T }); // 存活 → right
  cal.record({ text: '主人周四开会', confidence: 0.85, at: T }); // 稍后纠正 → wrong
  cal.record({ text: '端口 4567 已定', confidence: 0.6, at: T }); // 纠正 → wrong
  cal.record({ text: '明天要下雨', confidence: 0.4, at: T }); // 存活 → right
  cal.record({ text: '后天聚餐', confidence: 0.3, at: now - 1 * HOUR }); // 窗口内 → pending
  cal.record({ text: '项目代号 BLUE-47', confidence: 0.75, kind: 'memory', at: T }); // 存活 → right
  cal.recordCorrection({ text: '不是周四，是周三开会', at: T + 1 * HOUR });
  cal.recordCorrection({ text: '端口不是 4567，是 8899', at: T + 2 * HOUR });

  const s = cal.stats(now);
  assert.deepEqual(s, {
    n: 6,
    wrong: 2,
    accuracy: 0.6,
    byConfidence: [
      { tier: 'high', n: 3, wrong: 1, accuracy: 0.667 },
      { tier: 'mid', n: 1, wrong: 1, accuracy: 0 },
      { tier: 'low', n: 2, wrong: 0, accuracy: 1 }
    ],
    byKind: [
      { kind: 'belief', n: 5, wrong: 2, accuracy: 0.5 },
      { kind: 'memory', n: 1, wrong: 0, accuracy: 1 }
    ]
  });
});

test('stats/pendingCount：空账本与非法 now 不抛异常', () => {
  const cal = createCalibration({ file: '' });
  assert.deepEqual(cal.stats(T), {
    n: 0,
    wrong: 0,
    accuracy: 0,
    byConfidence: [
      { tier: 'high', n: 0, wrong: 0, accuracy: 0 },
      { tier: 'mid', n: 0, wrong: 0, accuracy: 0 },
      { tier: 'low', n: 0, wrong: 0, accuracy: 0 }
    ],
    byKind: [
      { kind: 'belief', n: 0, wrong: 0, accuracy: 0 },
      { kind: 'memory', n: 0, wrong: 0, accuracy: 0 }
    ]
  });
  assert.equal(cal.pendingCount(T), 0);
  assert.equal(cal.pendingCount('bad'), 0);
  assert.deepEqual(cal.downgradeHints(), []);
});

test('pendingCount：只算 72h 窗口内未裁决，过期未纠正按存活、已纠正不算', () => {
  const cal = createCalibration({ file: '' });
  const now = T + 200 * HOUR;
  cal.record({ text: '窗口内未裁决', at: now - 1 * HOUR });
  cal.record({ text: '过期未纠正', at: T });
  const wrong = cal.record({ text: '被纠正过', at: now - 2 * HOUR });
  cal.recordCorrection({ text: '被纠正过的纠正文本', at: now - 1 * HOUR });
  assert.equal(wrong.verdict, 'wrong');
  assert.equal(cal.pendingCount(now), 1);
  assert.equal(cal.pendingCount(T + 10 * HOUR), 2);
});

test('downgradeHints：被纠正样本文本去重、新的在前，未纠正不出现', () => {
  const cal = createCalibration({ file: '' });
  cal.record({ text: '端口 4567', at: T });
  cal.record({ text: '端口 4567', at: T + 1 * HOUR }); // 同文本重复记录
  cal.record({ text: 'BLUE-47', at: T + 2 * HOUR });
  cal.record({ text: '没被纠正的', at: T + 3 * HOUR });
  cal.recordCorrection({ text: '端口记错了', at: T + 4 * HOUR });
  cal.recordCorrection({ text: 'BLUE-47 也错了', at: T + 5 * HOUR });
  assert.deepEqual(cal.downgradeHints(), ['BLUE-47', '端口 4567']);
});

test('持久化：写入文件、新实例读回；损坏文件降级空账本不抛异常', () => {
  const file = tempFile();
  const cal = createCalibration({ file });
  cal.record({ text: '会持久化的一条', at: T });
  const again = createCalibration({ file });
  assert.equal(again.snapshot().records.length, 1);
  assert.equal(again.snapshot().records[0].text, '会持久化的一条');
  assert.ok(fs.existsSync(file));

  const bad = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'calib-bad-')), 'calibration.json');
  fs.writeFileSync(bad, '{坏掉的 JSON', 'utf8');
  const cal3 = createCalibration({ file: bad });
  assert.deepEqual(cal3.snapshot().records, []);
  const item = cal3.record({ text: '损坏文件上也能记', at: T });
  assert.ok(item);
  assert.equal(createCalibration({ file: bad }).snapshot().records.length, 1); // 写回覆盖了损坏文件
});

test('写入失败降级内存态：save 抛错不冒泡，账本仍在内存', () => {
  const blocker = fs.mkdtempSync(path.join(os.tmpdir(), 'calib-block-'));
  const notDir = path.join(blocker, 'not-a-dir');
  fs.writeFileSync(notDir, 'x', 'utf8'); // 让 mkdirSync(path.dirname(file)) 失败
  const cal = createCalibration({ file: path.join(notDir, 'calibration.json') });
  const item = cal.record({ text: '内存态也能记', at: T });
  assert.ok(item);
  assert.equal(cal.snapshot().records.length, 1);
});

test('账本上限 500 滚动，最旧被裁掉', () => {
  const cal = createCalibration({ file: '' });
  for (let i = 1; i <= 505; i += 1) cal.record({ text: `判断${i}`, at: T + i });
  const records = cal.snapshot().records;
  assert.equal(records.length, 500);
  assert.equal(records[0].text, '判断6');
  assert.equal(records[499].text, '判断505');
});

// ---------- 周度一致性自检（persona P1-6） ----------

test('导入 weekly-consistency.mjs 不触发主流程，纯函数可导出', () => {
  assert.equal(typeof buildConsistencyPrompt, 'function');
  assert.equal(typeof parseConsistency, 'function');
  assert.equal(typeof CONSISTENCY_SYSTEM, 'string');
  assert.ok(CONSISTENCY_SYSTEM.includes('第三方观察者'));
});

test('buildConsistencyPrompt：含样本、人设卡与三轴要求', () => {
  const { system, user } = buildConsistencyPrompt({
    samples: [
      { role: 'user', text: '今天心情怎么样' },
      { role: 'assistant', text: '嘁，还行吧' }
    ],
    cardSummary: '底色(core)：嘴硬傲娇'
  });
  assert.ok(system.includes('第三方观察者'));
  assert.ok(system.includes('consistency'));
  assert.ok(system.includes('memoryTruth'));
  assert.ok(system.includes('emotionContinuity'));
  assert.ok(system.includes('1–5'));
  assert.ok(user.includes('今天心情怎么样'));
  assert.ok(user.includes('嘁，还行吧'));
  assert.ok(user.includes('鱼鱼'));
  assert.ok(user.includes('嘴硬傲娇'));
  assert.ok(user.includes('人格一致'));
  assert.ok(user.includes('记忆真实'));
  assert.ok(user.includes('情绪连续'));
  assert.ok(user.includes('共 2 轮'));
  assert.ok(user.includes('记忆库'));
});

test('buildConsistencyPrompt：空输入不抛异常，仍含三轴要求与结构', () => {
  const { system, user } = buildConsistencyPrompt({});
  assert.ok(system.includes('consistency'));
  assert.ok(user.includes('共 0 轮'));
  assert.ok(user.includes('人设卡'));
  assert.ok(user.includes('（无）'));
});

test('parseConsistency：剥 think/围栏、解析 JSON、容忍尾部文字', () => {
  const raw = '<think>先想想</think>\n```json\n{"consistency":4,"memoryTruth":3,"emotionContinuity":2,"notes":"嘴硬还在，但情绪有断片"}\n```';
  assert.deepEqual(parseConsistency(raw), {
    consistency: 4,
    memoryTruth: 3,
    emotionContinuity: 2,
    notes: '嘴硬还在，但情绪有断片'
  });
  assert.deepEqual(parseConsistency('{"consistency":4,"memoryTruth":3,"emotionContinuity":2} 以上是结论'), {
    consistency: 4,
    memoryTruth: 3,
    emotionContinuity: 2,
    notes: ''
  });
});

test('parseConsistency：越界 clamp 到 1–5、小数四舍五入', () => {
  assert.deepEqual(parseConsistency('{"consistency":9,"memoryTruth":0,"emotionContinuity":3.6,"notes":""}'), {
    consistency: 5,
    memoryTruth: 1,
    emotionContinuity: 4,
    notes: ''
  });
});

test('parseConsistency：非法输入回 null', () => {
  assert.equal(parseConsistency(null), null);
  assert.equal(parseConsistency(''), null);
  assert.equal(parseConsistency('完全不是 JSON'), null);
  assert.equal(parseConsistency('{"consistency":4,"memoryTruth":3}'), null); // 缺轴
  assert.equal(parseConsistency('{"consistency":"4","memoryTruth":3,"emotionContinuity":2}'), null); // 分数非数字
  assert.equal(parseConsistency('{"consistency":4,"memoryTruth":3,"emotionContinuity":2'), null); // 截断 JSON
  assert.equal(parseConsistency('[1,2,3]'), null); // 数组
});

test('脚本 --dry 独立运行：退出码 0、打印统计与提示词预览、不写报告', async () => {
  const report = path.join(ROOT, 'state', 'metacognition', 'consistency.json');
  const existed = fs.existsSync(report);
  const before = existed ? fs.statSync(report).mtimeMs : 0;
  const script = path.join(ROOT, 'scripts', 'weekly-consistency.mjs');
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
  assert.match(out, /提示词预览/);
  assert.match(out, /--- system ---/);
  if (!existed) {
    assert.ok(!fs.existsSync(report), '--dry 不应写 consistency.json');
  } else {
    assert.equal(fs.statSync(report).mtimeMs, before, '--dry 不应改写已有 consistency.json');
  }
});
