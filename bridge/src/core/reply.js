import { stripThink } from './router.js';

export function buildPrompt(batch, config, extras = {}) {
  const role = config.role?.name || '小鲸鱼';
  const aliases = [role, ...(config.role?.aliases ?? [])].filter(Boolean).join('、');
  const lines = batch.map((message) => {
    const from = message.senderName || message.userId || '群友';
    return `${from}：${message.text || '[图片]'}`;
  });
  const system = [
    ...(extras.roleText ? [String(extras.roleText).slice(0, 4000)] : []),
    `你是「${role}」，群友可能叫你：${aliases}。`,
    '你在 QQ 群里聊天。只输出要发的那一句回复，不要解释，不要 Markdown，不要输出思考过程。',
    '默认只发一条，最多一条；控制在 60 字以内；不刷屏，不连续追问，不复述旧故障。',
    '如果没什么值得回的就只回复一个「嗯」或直接输出空字符串。'
  ].join('\n');
  const context = [
    ...(extras.memoryLines ?? []),
    ...(extras.knowledgeLines ?? []),
    ...(extras.imageDesc ? ['[当前图片] ' + extras.imageDesc] : [])
  ].filter(Boolean);
  return {
    system,
    user: [
      context.length ? '背景：\n' + context.join('\n') : '',
      `最近的群聊/私聊消息：\n${lines.join('\n')}`,
      '请只回复最后一条。'
    ].filter(Boolean).join('\n\n')
  };
}

export const AI_LEAD = /^(?:首先|其次|再次|最后|另外|此外|总之|总的来说|综上所述|总而言之|需要注意的是|值得一提的是|建议|说实话|其实|总结|概括|好的|当然|嗯嗯+|了解|明白了?|收到|没问题|不客气|是这样的)(?:一下|来说|而言|就一句)?[，,、:：\s]+/i;
export const AI_META = /^(?:希望[^。！？!?]*(?:帮助|参考)|如果你(?:还)?(?:需要|有)|我可以(?:帮你|为你)|作为一个?(?:AI|人工智能)|作为AI)[，,、:：\s]/i;
const AI_FRAGMENT = /(?:希望(?:这|以上内容|我的回答)?对你有(?:所)?帮助|如果你(?:还)?有(?:其他|任何)?(?:问题|需要)[，,]?\s*(?:随时|可以|欢迎)[^。！？!?]*[。！？!?]?)/g;

// P0-3：书面词 → 口语词映射表（与 actor-prompt.js 提示词词表对齐：生成侧禁什么、执行侧换什么）。
// 统计器 text-stats.js 与替换逻辑共用这一份词表，避免两处漂移。
export const WRITTEN_WORDS = {
  因此: '所以',
  此外: '还有',
  非常: '挺',
  进行: '弄',
  关于: '就',
  以及: '还有',
  该: '这',
  请: '',
  立刻: '马上',
  然而: '不过',
  显然: '明显是'
};

// 词内字符：中日韩表意/假名/谚文 + 字母数字下划线（“词边界独立命中”判断用）
const WORD_CHAR = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7afA-Za-z0-9_]/;
const CJK_ONLY = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
// 多字词的后邻成词保护：后一个字让整词变成长词/专名时跳过（因此刻/非常人/非常规/进行曲/进行时）
const FOLLOW_EXCLUSIONS = { 因此: '刻', 非常: '人规见态时', 进行: '曲时式' };
// 单字词“该”的后邻口语动词表：该睡了/该走了/该说的……是口语“应该”，不做 该→这；
// “该问题/该用户”等正式名词用法照换（问/用不在表内）
const GAI_EXCLUSIONS = '睡休走回去吃喝洗上下玩学写做来有出进说看听拿买卖见想要得放送试找换加交收你他她它';
// 全部书面词键的联合匹配（多字词在前，避免子串干扰）
const WRITTEN_PATTERN = /因此|此外|非常|进行|关于|以及|立刻|然而|显然|该|请/g;

// 与 speech.js 相同的 31 倍字符串 hash：决定句号收尾抖动方向，同文本稳定、不同文本抖动
function hash31(text) {
  let value = 0;
  for (let i = 0; i < text.length; i += 1) value = (value * 31 + text.charCodeAt(i)) >>> 0;
  return value;
}

// 收集“不许动”区间 [start, end)：成对中英文引号、反引号代码段、英文标识符
function collectProtected(text) {
  const ranges = [];
  const pairs = { '“': '”', '‘': '’', '「': '」', '『': '』', '"': '"', "'": "'" };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (Object.prototype.hasOwnProperty.call(pairs, ch) || ch === '`') {
      const close = ch === '`' ? '`' : pairs[ch];
      const end = text.indexOf(close, i + 1);
      if (end > i) {
        ranges.push([i, end + 1]);
        i = end;
      }
    }
  }
  const ascii = /[A-Za-z][A-Za-z0-9_]*/g;
  let match;
  while ((match = ascii.exec(text))) ranges.push([match.index, match.index + match[0].length]);
  return ranges;
}

// P0-3 ①：书面词保守替换——只换词边界独立命中、不在引号/英文/代码段内的实例
function replaceWrittenWords(text) {
  if (!text) return text;
  const ranges = collectProtected(text);
  const isProtected = (index) => ranges.some(([start, end]) => index >= start && index < end);
  let out = '';
  let cursor = 0;
  let match;
  WRITTEN_PATTERN.lastIndex = 0;
  while ((match = WRITTEN_PATTERN.exec(text))) {
    const key = match[0];
    const index = match.index;
    const before = index > 0 ? text[index - 1] : '';
    const next = text[index + key.length] || '';
    out += text.slice(cursor, index);
    let replaced = false;
    if (!isProtected(index)) {
      if (key.length > 1) {
        // 多字词：允许前邻中文（中文无空格分词，词边界靠后邻判断）；
        // 后邻是保护表里的字 → 变成长词/专名，跳过；紧邻英文 → 视为英文段，跳过
        const guard = FOLLOW_EXCLUSIONS[key] || '';
        const nearAscii = /[A-Za-z0-9]/.test(before) || /[A-Za-z0-9]/.test(next);
        if (!nearAscii && (!guard || !next || !guard.includes(next))) {
          out += WRITTEN_WORDS[key];
          replaced = true;
        }
      } else if (CJK_ONLY.test(next)) {
        // 单字词（请/该）：必须是词首（前邻非词字符）+ 后邻是中文；
        // “该”的后邻是口语动词时是“应该”的意思，不替换
        const atWordStart = !before || !WORD_CHAR.test(before);
        const guardOk = key !== '该' || !GAI_EXCLUSIONS.includes(next);
        if (atWordStart && guardOk) {
          out += WRITTEN_WORDS[key];
          replaced = true;
        }
      }
    }
    if (!replaced) out += key;
    cursor = index + key.length;
  }
  out += text.slice(cursor);
  return out;
}

// QQ 口吻尾标池：句号收尾抖动的 10% 保留档不再只留"。"，而是从池里挑一个尾标。
// 池子：。×2 / …… / ~ / ？；仍由 hash31 派生（同文本稳定、不同文本抖动），不引入新随机源。
const PERIOD_POOL = ['。', '。', '……', '~', '？'];

// 相槌词常量：只导出供他人使用。humanizeReply 不做自动插入（防止破坏语义）。
export const backchannelWords = ['嗯', '哈哈', '笑死', '真的假的', '行', '？'];

// P0-3 ②：句号收尾抖动——真人语料句号收尾率约 5%，而 LLM 输出普遍 80%+（text-selftest 实测），
// 这是最典型的"AI 味"真特征。对任意以句号收尾的回复按 hash31(text) 抖动：
// 75% 去末句号、15% 换"……"、10% 保留档从 PERIOD_POOL 挑尾标（QQ 口吻）；
// 非句号收尾（？/~ /……）一律不动。同文本稳定、不同文本抖动。
function jitterFinalPeriod(text) {
  if (!text || !/。$/.test(text)) return text;
  const bucket = hash31(text) % 100;
  if (bucket < 75) return text.replace(/。+$/, '');
  if (bucket < 90) return text.replace(/。$/, '……');
  const tail = PERIOD_POOL[hash31(`${text}\u0000`) % PERIOD_POOL.length];
  return text.replace(/。$/, tail);
}

/**
 * 不依赖提示词的去 AI 腔后处理。
 *
 * 只做保守的“格式/套话”清理，不改写事实和语气：
 * - 去掉 Markdown 的标题、列表、加粗、代码块
 * - 去掉“首先/其次/总之/希望对你有所帮助”这类模板句
 * - “您”改“你”，长破折号改逗号
 * - 合并多余空行
 *
 * 真正的语感靠模型和语料；这里只负责把最像客服/助手的壳剥掉。
 */
export function humanizeReply(raw) {
  let text = String(raw ?? '');
  if (!text.trim()) return '';
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/^\s*#{1,6}\s+/gm, '');
  text = text.replace(/^\s*[-*+]\s+/gm, '');
  text = text.replace(/\*\*(.*?)\*\*/g, '$1').replace(/__(.*?)__/g, '$1');
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/^\s*(?:回复|回答|输出)[:：]\s*/i, '');
  text = text.replace(AI_FRAGMENT, '');
  text = text.replace(/您/g, '你');
  text = text.replace(/——|—/g, '，');

  const lines = text.split(/\n+/).map((line) => {
    const parts = line
      .split(/(?<=[。！？!?])/)
      .map((part) => part.trim().replace(AI_LEAD, ''))
      .filter(Boolean)
      .filter((part) => !AI_META.test(part));
    let joined = '';
    for (const part of parts) {
      if (joined && !/[。！？!?]$/.test(joined) && !/[，,、；;：:]$/.test(joined)) joined += '，';
      joined += part;
    }
    return joined.trim();
  }).filter(Boolean);
  text = lines.length ? lines.join('\n') : text;
  // 只归一连续句号/逗号；连续"！！！""？？？"保留（真实口语特征，附 A #13）
  text = text.replace(/。{2,}/g, '。').replace(/，{2,}/g, '，');

  text = text.replace(/[ \t\f\v]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  text = text.replace(/^[，,、；;：:]\s*/, '').replace(/[，,、；;：:]\s*$/, '');
  // ===== P0-3 追加（下面全是新逻辑，上面一行不动）：书面词替换 + 句号收尾抖动 =====
  text = replaceWrittenWords(text);
  // “句号+空格+句号”归一（连续重复标点保留，不做额外归一）
  text = text.replace(/。\s+。/g, '。');
  text = jitterFinalPeriod(text);
  // 替换可能暴露句首/句尾标点（如“请，”被删后），再收一次
  text = text.replace(/^[，,、；;：:]\s*/, '').replace(/[，,、；;：:]\s*$/, '');
  return text.trim();
}

export function sanitizeReply(raw, maxChars = 160) {
  let text = humanizeReply(stripThink(raw));
  if (!text) return '';
  if (maxChars > 0 && text.length > maxChars) text = text.slice(0, maxChars).replace(/[，,、；;：:]\s*$/, '');
  return text;
}

export function shadowReply(batch) {
  const last = batch[batch.length - 1];
  const count = batch.length;
  return `[shadow] ${count} 条消息，最后一条：${String(last?.text ?? '').slice(0, 80)}`;
}
