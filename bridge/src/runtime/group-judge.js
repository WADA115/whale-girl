// group-judge.js：群聊参与判定层（GroupGPT 小-大模型分工的"小模型"侧）。
// 轻量、低 maxTokens、temperature 0，只判定"该不该说话 + 对谁说 + 理由"。
// 零依赖纯函数构建提示词与解析输出。

const MODE_RULES = {
  assistant: [
    '只有两种情况才 speak：① 这段在议论你（提到你、问关于你的事）；② 这是一句公开求助（有人问大家一个问题），而且你确实答得上。',
    '纯闲聊、情绪发泄、起哄、跟你无关的话题：silent。',
    '没把握答对的求助：silent。'
  ],
  mood: [
    '这段在议论你（提到你、问关于你的事）：speak。',
    '大家在明显起哄、大笑、玩梗，而你有一句短而有趣的反应：speak。',
    '求助但你答不上、或者话题跟你完全无关：silent。'
  ]
};

export function buildGroupJudgePrompt({ mode = 'assistant', herName = '鱼鱼', threadText = '', hook = '' }) {
  const rules = MODE_RULES[mode] || MODE_RULES.assistant;
  const system = [
    `你是${herName}，在一个 QQ 群里。`,
    '你在决定要不要主动插一句话。宁可沉默，也不要刷存在感；插话也要短。',
    ...rules,
    '只输出一行 JSON：{"speak":true或false,"to":"对谁说（名字，对全体就写全体）","reason":"一句话理由"}'
  ].join('\n');
  const user = `群里最近的对话：\n${String(threadText || '(空)')}\n钩子类型：${hook}\n决定：`;
  return { system, user };
}

export function parseGroupJudge(text) {
  try {
    const match = String(text || '').match(/\{[\s\S]*\}/);
    if (!match) return { speak: false, to: '', reason: 'parse-failed' };
    const data = JSON.parse(match[0]);
    return {
      speak: data.speak === true,
      to: String(data.to || '').slice(0, 30),
      reason: String(data.reason || 'no-reason').slice(0, 120)
    };
  } catch {
    return { speak: false, to: '', reason: 'parse-failed' };
  }
}
