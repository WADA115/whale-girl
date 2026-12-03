// P0-1 全局状态合成层 + P0-2 元认知措辞 的测试。
// 独立可跑：node tests/current-state.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { synthesizeCurrentState } from '../src/runtime/current-state.js';
import { createMetacognition, confidenceWording } from '../src/character/metacognition.js';

// —— 合成顺序：各段按 §5.1 优先级 1→7 出现，且只取限定的条数 ——
{
  const out = synthesizeCurrentState({
    timeText: '约下午三点',
    gapText: '距上次见他大半天',
    momentText: 'MOMENT',
    moodText: '因为被夸，所以心情不错，有点想黏人',
    traitText: 'TRAIT',
    hotConcerns: [{ text: 'CONCERN1' }, { text: 'CONCERN2' }, { text: 'CONCERN3' }],
    uncertainties: ['UNC1', 'UNC2', 'UNC3'],
    corrections: [{ text: 'CORR1' }, { text: 'CORR2' }],
    perceptionText: 'PERC',
    unfinishedText: 'UNFIN',
    undercurrentText: 'UNDER1\nUNDER2\nUNDER3\nUNDER4'
  });
  assert.ok(out.startsWith('你现在（约下午三点·距上次见他大半天）：'), out);
  const marks = [
    '还会想起MOMENT',
    '因为被夸，所以心情不错',
    '脾气底色TRAIT',
    '放不下CONCERN1、CONCERN2',
    '不确定UNC1、UNC2',
    '他还纠正过你：CORR2',
    '刚看到/听到PERC',
    '还在想UNFIN',
    '暗流UNDER2 UNDER3 UNDER4'
  ];
  let last = 0;
  for (const mark of marks) {
    const at = out.indexOf(mark);
    assert.ok(at >= last, `合成顺序错位：${mark} @ ${at}，前一段结束于 ${last}：${out}`);
    last = at + mark.length;
  }
  // 条数限制：牵挂前 2、不确定前 2、纠正最后 1、暗流尾部 3 行
  assert.ok(!out.includes('CONCERN3'));
  assert.ok(!out.includes('UNC3'));
  assert.ok(!out.includes('CORR1'));
  assert.ok(!out.includes('UNDER1'));
}

// —— 情绪与因果：mood 前缀不重复；态度张力并列标注、不仲裁 ——
{
  assert.equal(synthesizeCurrentState({ moodText: '心情不错' }), '你现在：心情不错');
  assert.equal(synthesizeCurrentState({ moodText: '烦死了' }), '你现在：心情烦死了');
  const tension = synthesizeCurrentState({
    moodText: '因为被夸，所以心情不错，有点想黏人',
    attitudeText: '你现在他刚才怼你，还有点不高兴，不想把话说圆。别装没事，也别长篇解释；可以短，可以说不高兴。不要道歉，不要抢着认错，不要把对方的话接成自己的错。'
  });
  assert.match(tension, /嘴上还硬着，心里其实/);
  assert.match(tension, /还有点不高兴/);
  assert.match(tension, /心情不错/);
  // 同向（心情正 + 态度正）不标注张力，但态度 note 仍并列保留
  const calm = synthesizeCurrentState({
    moodText: '因为被夸，所以心情不错，有点想黏人',
    attitudeText: '你现在他道歉了，气消了一点，但还没完全过去。别装没事，也别长篇解释。'
  });
  assert.doesNotMatch(calm, /嘴上还硬着/);
  assert.match(calm, /气消了一点/);
}

// —— 600 字截断：低优先级段先被截，高优先级保留完整 ——
{
  const long = synthesizeCurrentState({
    timeText: '约下午三点',
    moodText: 'M'.repeat(300),
    traitText: 'T'.repeat(300),
    hotConcerns: [{ text: 'C'.repeat(200) }],
    perceptionText: 'P'.repeat(200),
    unfinishedText: 'U'.repeat(200)
  });
  assert.ok(long.length <= 600, `超长未截断：${long.length}`);
  assert.ok(long.startsWith('你现在（约下午三点）：'));
  assert.ok(long.includes('心情' + 'M'.repeat(300)), '优先级 2 的情绪段应完整保留');
  assert.ok(long.includes('脾气底色'), '优先级 3 的特质段应保留（段内可截字）');
  assert.ok(long.endsWith('…'), '被截断处应带省略号');
  assert.ok(!long.includes('放不下'), '低优先级牵挂段应整段被截');
  assert.ok(!long.includes('刚看到'), '低优先级感知段应整段被截');
  assert.ok(!long.includes('还在想'), '最低优先级尾巴应整段被截');
}

// —— 空输入回退 '' ——
{
  assert.equal(synthesizeCurrentState(), '');
  assert.equal(synthesizeCurrentState({}), '');
  assert.equal(synthesizeCurrentState({ timeText: '约三点' }), ''); // 光有时间没有可说的状态 → 空
  assert.equal(synthesizeCurrentState({ moodText: '', attitudeText: '  ', hotConcerns: [] }), '');
}

// —— 非法字段容错：非字符串文本字段按空，清单只收数组里的字符串/{text} ——
{
  const out = synthesizeCurrentState({
    timeText: 12345,
    gapText: ['x'],
    momentText: { a: 1 },
    moodText: 42,
    attitudeText: 99,
    traitText: null,
    hotConcerns: '不是数组',
    uncertainties: { text: 'x' },
    corrections: [null, { text: '有效纠正' }],
    perceptionText: 123,
    unfinishedText: undefined,
    undercurrentText: 7
  });
  assert.equal(out, '你现在：他还纠正过你：有效纠正');
  // 顶层非对象也按空处理，不抛异常
  assert.equal(synthesizeCurrentState('乱来'), '');
  assert.equal(synthesizeCurrentState(null), '');
  assert.equal(synthesizeCurrentState(42), '');
}

// —— metacognition：confidenceWording 三档边界 ——
{
  assert.equal(confidenceWording(1), '我挺确定');
  assert.equal(confidenceWording(0.7), '我挺确定');
  assert.equal(confidenceWording(0.71), '我挺确定');
  assert.equal(confidenceWording(0.69), '我有点信但不保真');
  assert.equal(confidenceWording(0.5), '我有点信但不保真');
  assert.equal(confidenceWording(0.6), '我有点信但不保真');
  assert.equal(confidenceWording(0.49), '我不太确定');
  assert.equal(confidenceWording(0), '我不太确定');
  assert.equal(confidenceWording(-1), '我不太确定');
  assert.equal(confidenceWording(Number.NaN), '我不太确定');
  assert.equal(confidenceWording(Infinity), '我不太确定');
  assert.equal(confidenceWording(undefined), '我不太确定');
  assert.equal(confidenceWording(null), '我不太确定');
  assert.equal(confidenceWording('0.9'), '我不太确定');
}

// —— metacognition：describe 末尾追加「你不确定的事」，旧前缀不变 ——
{
  // uncertainties 只能通过复盘写入（applyReflection 未导出），这里用状态文件播种。
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-meta-'));
  const file = path.join(dir, 'meta.json');
  fs.writeFileSync(file, JSON.stringify({
    uncertainties: ['他上次说的日期我不确定', '还要不要继续弄 BLUE-47', '第三条'],
    reflectedAt: Date.now()
  }), 'utf8');
  const mc = createMetacognition({ file });
  const text = mc.describe();
  const sections = text.split('\n\n');
  assert.equal(sections.length, 2);
  // 旧输出前缀不变：第一段就是旧 describe 的全部内容
  assert.equal(sections[0], '你还不确定：\n- 还要不要继续弄 BLUE-47\n- 第三条');
  // 追加段只取 uncertainties 尾部 2 条
  assert.equal(sections[1], '你不确定的事：\n- 还要不要继续弄 BLUE-47\n- 第三条');
  assert.ok(!text.includes('他上次说的日期我不确定'));

  // 没有 uncertainties（只有 corrections）时不追加新段
  const corrected = createMetacognition({});
  corrected.observeUser('你错了，不是这样的', 'private:x');
  const correctedText = corrected.describe();
  assert.equal(correctedText, '他最近纠正过你：\n- 你错了，不是这样的');
  assert.ok(!correctedText.includes('你不确定的事'));

  // 每条 ≤160 字（复盘写入会截到 200，describe 再截到 160）
  const longFile = path.join(dir, 'long.json');
  fs.writeFileSync(longFile, JSON.stringify({ uncertainties: ['长'.repeat(200)], reflectedAt: Date.now() }), 'utf8');
  const long = createMetacognition({ file: longFile });
  const longText = long.describe();
  assert.ok(longText.includes(`你不确定的事：\n- ${'长'.repeat(160)}`));
  assert.ok(!longText.includes('长'.repeat(161)));
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('current-state.test: assertions passed');
