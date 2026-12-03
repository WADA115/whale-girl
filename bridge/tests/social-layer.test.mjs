// social-layer.test.mjs：社交层新增模块的测试集。
// 覆盖：runtime/repeat-guard（防复读纯函数）、character/catchphrases（口头禅库）、
// persona/mood.pickBodyLine（身体感文案）、character/director 群聊 chime（话茬钩子）、
// autonomy/engine 新闸门（activity 打断成本门 / 未回应质量退避 / touch 清零）。
// 全部纯函数或轻 mock，不调网络。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  tokensOf, repeatRate, shouldReroll, identityScore, buildAntiRepeatTail, leadingToken
} from '../src/runtime/repeat-guard.js';
import { CATCHPHRASES, buildCatchphraseLine } from '../src/character/catchphrases.js';
import { pickBodyLine } from '../src/persona/mood.js';
import { createDirector } from '../src/character/director.js';
import { createAutonomy } from '../src/autonomy/engine.js';
import { buildGroupJudgePrompt, parseGroupJudge } from '../src/runtime/group-judge.js';

// ---------------------------------------------------------------------------
// 1. src/runtime/repeat-guard.js
// ---------------------------------------------------------------------------
test('repeat-guard：tokensOf 切词（停用单字/中文 2-gram/英文小写归一）', () => {
  assert.deepEqual(tokensOf('我'), []);
  assert.deepEqual(tokensOf('你我'), ['你我']);
  assert.ok(tokensOf('睡到中午还不饿吗').includes('睡到'));
  assert.deepEqual(tokensOf('HELLO world 99'), ['hello', 'world', '99']);
  assert.deepEqual(tokensOf(''), []);
});

test('repeat-guard：repeatRate 相同=1、无关=0、近似句居中', () => {
  assert.equal(repeatRate('睡到中午还不饿吗', '睡到中午还不饿吗'), 1);
  assert.equal(repeatRate('甲乙丙', '东西南北'), 0);
  const rate = repeatRate('睡到中午还不饿吗', '睡到中午啊，肚子不饿吗');
  console.log('repeatRate(近似句) =', rate);
  assert.ok(rate >= 0.3 && rate <= 0.9, `实测 rate=${rate}，应落在 0.3~0.9`);
});

test('repeat-guard：shouldReroll 空输入/重复/阈值', () => {
  assert.equal(shouldReroll('', ['在吗']), false);
  assert.equal(shouldReroll('在吗', []), false);
  assert.equal(shouldReroll('在吗', ['在吗', '别的']), true);
  // 开头同款是独立信号（不受 Jaccard 阈值约束）
  assert.equal(shouldReroll('甲乙', ['甲乙丙'], 0.9), true);
  // 开头不同、重叠不足阈值 → 不重投
  assert.equal(shouldReroll('丙丁', ['甲乙丙'], 0.9), false);
  assert.equal(shouldReroll('甲乙', ['甲乙丙'], 0.5), true);
});

test('repeat-guard：identityScore 与 buildAntiRepeatTail', () => {
  const score = identityScore('我是鱼鱼，尾巴在动', ['鱼鱼', '鲸', '尾巴', '水', '主人']);
  assert.ok(score >= 2, `identityScore=${score}`);
  const tail = buildAntiRepeatTail();
  assert.equal(typeof tail, 'string');
  assert.ok(tail.includes('换汤不换药'));
});

// ---------------------------------------------------------------------------
// 2. src/character/catchphrases.js
// ---------------------------------------------------------------------------
test('catchphrases：三档非空且注入行含口头禅与 daily 第一条', () => {
  assert.ok(Array.isArray(CATCHPHRASES.daily) && CATCHPHRASES.daily.length > 0);
  assert.ok(Array.isArray(CATCHPHRASES.teased) && CATCHPHRASES.teased.length > 0);
  assert.ok(Array.isArray(CATCHPHRASES.jabbed) && CATCHPHRASES.jabbed.length > 0);
  const line = buildCatchphraseLine();
  assert.equal(typeof line, 'string');
  assert.ok(line.includes('口头禅'));
  assert.ok(line.includes(CATCHPHRASES.daily[0]));
});

// ---------------------------------------------------------------------------
// 3. src/persona/mood.js pickBodyLine
// ---------------------------------------------------------------------------
test('pickBodyLine：三情绪非空、calm 低 valence 空串、非法输入不抛错', () => {
  assert.equal(typeof pickBodyLine({ label: 'affection' }), 'string');
  assert.ok(pickBodyLine({ label: 'affection' }).length > 0);
  assert.ok(pickBodyLine({ label: 'angry' }).length > 0);
  assert.ok(pickBodyLine({ label: 'sad' }).length > 0);
  assert.equal(pickBodyLine({ label: 'calm', valence: 0.1 }), '');
  assert.equal(pickBodyLine({ label: 'calm', valence: -0.2 }), '');
  assert.equal(pickBodyLine(null), '');
  assert.equal(pickBodyLine(undefined), '');
  assert.equal(pickBodyLine('mood'), '');
  assert.equal(pickBodyLine(42), '');
  assert.equal(pickBodyLine({}), '');
});

// ---------------------------------------------------------------------------
// 4. src/character/director.js 群聊 chime
// ---------------------------------------------------------------------------
// 最小 in-memory sceneStore：update/pushTurn/get 均返回对象。
function makeSceneStore() {
  const scenes = new Map();
  return {
    update(key, patch) {
      const next = { ...(scenes.get(key) || {}), ...patch };
      scenes.set(key, next);
      return next;
    },
    pushTurn(key, role, text) {
      const next = { ...(scenes.get(key) || {}) };
      next.turns = [...(next.turns || []), { role, text }];
      scenes.set(key, next);
      return next;
    },
    get(key) {
      return scenes.get(key) || {};
    }
  };
}

function groupDirector(chime = { enabled: true }) {
  return createDirector({
    sceneStore: makeSceneStore(),
    privateOnly: false,
    groupTrigger: 'mention',
    aliases: ['鱼鱼'],
    groupChime: chime
  });
}

test('director 群聊 chime：三句话茬各交判定层（legacy enabled=true → mood 档）', () => {
  const cases = [
    ['你家鱼今天会说话吗', 'name-talk'],
    ['有人知道塔科夫护甲吗', 'help-q'],
    ['笑死我了哈哈哈哈哈', 'react']
  ];
  for (const [text] of cases) {
    const decision = groupDirector().observe({ key: 'group:1', kind: 'group', text, senderName: '甲' });
    assert.equal(decision.respond, 'judge', text);
    assert.match(decision.reason, /group-chime/, text);
  }
});

test('director 群聊 v2：observer 档全部沉默、assistant 档不收 react', () => {
  const observer = createDirector({ sceneStore: makeSceneStore(), privateOnly: false, groupTrigger: 'mention', aliases: ['鱼鱼'], groupMode: 'observer' });
  assert.equal(observer.observe({ key: 'group:1', kind: 'group', text: '你家鱼今天会说话吗', senderName: '甲' }).respond, false);
  assert.equal(observer.observe({ key: 'group:1', kind: 'group', text: '笑死我了哈哈哈哈哈', senderName: '甲' }).respond, false);
  const assistant = createDirector({ sceneStore: makeSceneStore(), privateOnly: false, groupTrigger: 'mention', aliases: ['鱼鱼'], groupMode: 'assistant' });
  assert.equal(assistant.observe({ key: 'group:2', kind: 'group', text: '有人知道塔科夫护甲吗', senderName: '乙' }).respond, 'judge');
  assert.equal(assistant.observe({ key: 'group:3', kind: 'group', text: '笑死我了哈哈哈哈哈', senderName: '乙' }).respond, false);
});

test('director 群聊 chime：无关消息沉默', () => {
  const decision = groupDirector().observe({ key: 'group:1', kind: 'group', text: '今天天气不错', senderName: '甲' });
  assert.equal(decision.respond, false);
  assert.equal(decision.reason, 'group-not-mentioned');
});

test('director 群聊 chime：maxPerWindow=2 时第 3 次限额', () => {
  const director = groupDirector({ enabled: true, maxPerWindow: 2 });
  const first = director.observe({ key: 'group:1', kind: 'group', text: '你家鱼今天会说话吗', senderName: '甲' });
  assert.equal(first.respond, 'judge');
  const second = director.observe({ key: 'group:2', kind: 'group', text: '有人知道塔科夫护甲吗', senderName: '乙' });
  assert.equal(second.respond, 'judge');
  const third = director.observe({ key: 'group:3', kind: 'group', text: '笑死我了哈哈哈哈哈', senderName: '丙' });
  assert.equal(third.respond, false);
  assert.equal(third.reason, 'group-chime-limit');
});

test('director 群聊 chime：enabled=false 不接话茬', () => {
  const decision = groupDirector({ enabled: false }).observe({ key: 'group:1', kind: 'group', text: '你家鱼今天会说话吗', senderName: '甲' });
  assert.equal(decision.respond, false);
  assert.equal(decision.reason, 'group-not-mentioned');
});

test('director：点名与私聊路径不受 chime 影响', () => {
  const director = groupDirector({ enabled: true });
  const mention = director.observe({ key: 'group:9', kind: 'group', text: '@鱼鱼 在吗', senderName: '甲' });
  assert.equal(mention.respond, true);
  assert.equal(mention.reason, 'group');
  const priv = director.observe({ key: 'private:1', kind: 'private', text: '在吗' });
  assert.equal(priv.respond, true);
  assert.equal(priv.reason, 'private');
});

test('director：回复引用她的话 = 对她说（multi-party hangover 修复）', () => {
  const director = groupDirector({ enabled: false }); // chime 关闭，纯看 reply 检测
  // 引用的是她自己的消息（quoted.userId === selfId）→ 直接回应
  const byId = director.observe({ key: 'group:1', kind: 'group', text: '说得对', senderName: '甲', selfId: '100', quoted: { userId: '100', senderName: '某群友', text: '我之前说过' } });
  assert.equal(byId.respond, true);
  assert.equal(byId.reason, 'group');
  // 引用的是她（senderName 命中别名）→ 直接回应
  const byName = director.observe({ key: 'group:2', kind: 'group', text: '哈哈哈哈', senderName: '乙', selfId: '100', quoted: { userId: '999', senderName: '鱼鱼', text: '我说的' } });
  assert.equal(byName.respond, true);
  assert.equal(byName.reason, 'group');
  // 引用的是别人 → 不算对她说，chime 关闭则沉默
  const other = director.observe({ key: 'group:3', kind: 'group', text: '说得对', senderName: '丙', selfId: '100', quoted: { userId: '999', senderName: '丁', text: '别人的话' } });
  assert.equal(other.respond, false);
});

// ---------------------------------------------------------------------------
// 5. src/autonomy/engine.js 新闸门
// ---------------------------------------------------------------------------
function autonomyConfig(extra = {}) {
  return {
    enabled: true,
    owner: '1',
    notifyOwner: true,
    maxPerDay: 1,
    quietStart: 0,
    quietEnd: 0,
    minGapMinutes: 0,
    minIdleMinutes: 0,
    maxItems: 2,
    sources: { bilibili: true, bilibiliSearch: false, qzone: false },
    ...extra
  };
}

function collectLogger() {
  const logs = [];
  return { logs, logger: { info: (tag) => logs.push(String(tag)), warn: () => {} } };
}

test('autonomy 新闸门：主人在用电脑（idle<60s）推迟主动消息', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-auto-active-'));
  const sent = [];
  const { logs, logger } = collectLogger();
  const auto = createAutonomy({
    config: autonomyConfig(),
    bili: { popular: async () => [{ bvid: 'BV1xx411c7mD', title: '测试视频', owner: 'UP' }] },
    gateway: { sendText: async (_k, _id, text) => sent.push(text) },
    textRouter: { generate: async () => ({ text: '来看看。' }) },
    getActivity: () => ({ current: () => ({ idleSeconds: 5, at: Date.now() }) }),
    logger,
    stateFile: path.join(dir, 'autonomy.json')
  });
  const result = await auto.tick();
  assert.equal(sent.length, 0);
  assert.deepEqual(result, []);
  assert.ok(logs.includes('autonomy.deferred_active'), `logs=${JSON.stringify(logs)}`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('autonomy 新闸门：idle 300s 正常发送', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-auto-idle-'));
  const sent = [];
  const auto = createAutonomy({
    config: autonomyConfig(),
    bili: { popular: async () => [{ bvid: 'BV1yy411c7mD', title: '测试视频', owner: 'UP' }] },
    gateway: { sendText: async (_k, _id, text) => sent.push(text) },
    textRouter: { generate: async () => ({ text: '来看看这个视频。' }) },
    getActivity: () => ({ current: () => ({ idleSeconds: 300, at: Date.now() }) }),
    logger: { info: () => {}, warn: () => {} },
    stateFile: path.join(dir, 'autonomy.json')
  });
  await auto.tick();
  assert.equal(sent.length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('autonomy 新闸门：连续 2 条主动消息未被回应则停发', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-auto-unreplied-'));
  const sent = [];
  const { logs, logger } = collectLogger();
  fs.writeFileSync(path.join(dir, 'autonomy.json'), JSON.stringify({
    proactive: { sentAt: Date.now(), replied: false, streak: 2 }
  }));
  const auto = createAutonomy({
    config: autonomyConfig(),
    bili: { popular: async () => [{ bvid: 'BV1zz411c7mD', title: '测试视频', owner: 'UP' }] },
    gateway: { sendText: async (_k, _id, text) => sent.push(text) },
    textRouter: { generate: async () => ({ text: '来看看。' }) },
    logger,
    stateFile: path.join(dir, 'autonomy.json')
  });
  await auto.tick();
  assert.equal(sent.length, 0);
  assert.ok(logs.includes('autonomy.deferred_unreplied'), `logs=${JSON.stringify(logs)}`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('autonomy touch：主人说话清零连败并落盘', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-auto-touch-'));
  const stateFile = path.join(dir, 'autonomy.json');
  fs.writeFileSync(stateFile, JSON.stringify({
    proactive: { sentAt: Date.now(), replied: false, streak: 2 }
  }));
  const auto = createAutonomy({
    config: autonomyConfig(),
    gateway: { sendText: async () => {} },
    logger: { info: () => {}, warn: () => {} },
    stateFile
  });
  auto.touch('private:1');
  assert.equal(auto.status().proactive.replied, true);
  assert.equal(auto.status().proactive.streak, 0);
  // save() 走 500ms 防抖定时器，等一拍再读盘确认。
  await new Promise((resolve) => setTimeout(resolve, 700));
  const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.equal(saved.proactive.replied, true);
  assert.equal(saved.proactive.streak, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

// 6. repeat-guard 开头句式 + group-judge 判定层
test('repeat-guard leadingToken：开头 2 字提取', () => {
  assert.equal(leadingToken('又是这句，我哪知道'), '又是');
  assert.equal(leadingToken('。。。又是新功能'), '又是');
  assert.equal(leadingToken('在。'), '');
  assert.equal(leadingToken('哈哈'), '哈哈');
});

test('repeat-guard shouldReroll：同款开头触发重投', () => {
  const prev = '又是这句，我哪知道你说的哪个新功能';
  const next = '又是新功能，你是复读机啊';
  assert.equal(shouldReroll(next, [prev]), true); // 开头同款（Jaccard 只有 0.07，靠 starter 抓）
  assert.equal(shouldReroll('换个说法，你想找啥', [prev]), false);
});

test('group-judge：判定提示词与解析', () => {
  const { system, user } = buildGroupJudgePrompt({ mode: 'assistant', herName: '鱼鱼', threadText: '甲：有人知道塔科夫护甲吗', hook: 'help-q' });
  assert.match(system, /鱼鱼/);
  assert.match(system, /silent/);
  assert.match(user, /塔科夫/);
  const good = parseGroupJudge('{"speak":true,"to":"甲","reason":"我知道一点"}');
  assert.deepEqual(good, { speak: true, to: '甲', reason: '我知道一点' });
  const bad = parseGroupJudge('废话一堆没有json');
  assert.equal(bad.speak, false);
  assert.equal(bad.reason, 'parse-failed');
});
