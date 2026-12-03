// 口语文本预处理（P0-3）：清洗 → 限长 → 情绪填充词，供 speak 合成前调用（actor-executor
// 与 async-voice 的补发路径都要走这里）。任何异常一律原样透传文本，保证不因预处理丢语音；
// 零依赖、纯函数、不抛异常。半句停：逗号/省略号等中文标点原样保留（ChatTTS 对中文标点有停顿还原）。

// 颜文字符号表：emoji 范围覆盖不到、但常见于 kaomoji 的字符（中文标点全部保留）。
const KAOMOJI_SYMBOLS = new Set('・･ω∀∂∈∋∇∮´｀ˊˋ＾￣⌒°ゝゞ〃≡～〜︿﹀ヽヾノヮツッシヅヂﾂｼﾟﾉ｡дДε⊙‿ᴗᵔᵕᵒ꒳๑ㅂو٩۶•̀́˚˙˘¨≧≦＞＜×˶'.split(''));

// emoji/装饰符号 Unicode 范围：emoji 扩展、箭头、几何形状、杂项符号、dingbats。
// ZWJ/Variation Selector 单独删，避免残留下半截组合序列。
const EMOJI_RANGES = /[\u{1F000}-\u{1FAFF}\u{FE0F}\u{200D}\u{2190}-\u{21FF}\u{25A0}-\u{25FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu;
const STAGE_RE = /[（(][^（）()]*[）)]/g; // 舞台指示（全角/半角括号，含括号本身）

// 反复扫除直到无变化：replace 的单轮扫描会在命中内层括号后跳过外层配对，
// 嵌套（"（他（小声）说）"）必须循环多轮才能清空。
function stripStage(text) {
  let out = text;
  let prev;
  do {
    prev = out;
    out = out.replace(STAGE_RE, '');
  } while (out !== prev);
  return out;
}
const MARKDOWN_RE = /[*_#`>^~]/g;       // markdown 符号（* _ # ` > 及 ^ ~ 删除线/上标）
const SENTENCE_SPLIT_RE = /(?<=[。！？…])(?![。！？…])/;
const ELLIPSIS_ONLY_RE = /^…+$/;
const ONOMATO_START_RE = /^(啧|哼|唉|切|嘿|呸|咦|嘶|哎|啊|哦|噢|喂|哈|嚯)/;
const ANXIOUS_FILL_RE = /^(那个|呃|嗯)/;
const TRAIL_PUNCT_RE = /[。！？…]+$/;

const DEFAULT_MAX_CHARS = 40;
const DEFAULT_MAX_SENTENCES = 2;

// 清洗：舞台指示 → emoji 范围 → 颜文字符号表 → markdown 符号 → 空白合并。
function cleanSpokenText(text) {
  let out = stripStage(String(text))
    .replace(EMOJI_RANGES, '');
  out = [...out].filter((ch) => !KAOMOJI_SYMBOLS.has(ch)).join('');
  return out.replace(MARKDOWN_RE, '').replace(/\s+/g, ' ').trim();
}

// 按句末标点（。！？…）切句；起首/游离的纯省略号是停顿不是句子，并入相邻句
// （"……嗯，我在听。"算一句，"嗯。……啊。"的省略号贴前句）。
function splitSentences(text) {
  const pieces = text.split(SENTENCE_SPLIT_RE);
  const sentences = [];
  let lead = '';
  for (const piece of pieces) {
    const trimmed = piece.trim();
    if (!trimmed) continue;
    if (ELLIPSIS_ONLY_RE.test(trimmed)) {
      lead += trimmed;
      continue;
    }
    sentences.push(lead + trimmed);
    lead = '';
  }
  if (lead) {
    if (sentences.length) sentences[sentences.length - 1] += lead;
    else sentences.push(lead);
  }
  return sentences;
}

// 限长：最多 maxSentences 句、总长 ≤ maxChars；超出按句丢弃（保前面的句子），
// 单句超 maxChars 截断到 maxChars。
function limitSentences(text, maxChars, maxSentences) {
  const sentences = splitSentences(text);
  let out = '';
  let count = 0;
  for (const sentence of sentences) {
    if (count >= maxSentences) break;
    if (out.length + sentence.length > maxChars) {
      if (count === 0) out = sentence.slice(0, maxChars);
      break;
    }
    out += sentence;
    count += 1;
  }
  return out;
}

// 情绪填充词（附 A"文本层"列的工程选词）：只有 label 明确为四情绪之一才加戏。
// angry 二选一稳定取"啧，"（文本已以拟声开头则不加，避免"啧啧"叠音）；
// sad 无省略号尾加"……"；anxious 无填充词时前加"那个…"；
// affection 结尾无"哈/啦/呀"时在句末标点前补"啦"。calm / label 缺失一律不动。
function applyFillWords(text, label) {
  if (label === 'angry') {
    return ONOMATO_START_RE.test(text) ? text : `啧，${text}`;
  }
  if (label === 'sad') {
    return /…|\.\.\./.test(text) ? text : `${text}……`;
  }
  if (label === 'anxious') {
    if (ANXIOUS_FILL_RE.test(text)) return text;
    // 文本已以省略号起头（停顿已存在）时填充词不再带省略号，避免叠出三连点
    return text.startsWith('…') ? `那个${text}` : `那个…${text}`;
  }
  if (label === 'affection') {
    const tail = TRAIL_PUNCT_RE.exec(text);
    const endPunct = tail ? tail[0] : '';
    const body = tail ? text.slice(0, text.length - endPunct.length) : text;
    if (/[哈啦呀]$/.test(body)) return text;
    return `${body}啦${endPunct}`; // "啦"插在句末标点前："真拿你没办法。→ 真拿你没办法啦。"
  }
  return text;
}

export function toSpoken(text, mood, opts = {}) {
  let original = '';
  try {
    original = String(text ?? '');
  } catch {
    return ''; // 连字符串化都失败：当空串处理，不抛
  }
  try {
    const label = String(mood?.label ?? '').toLowerCase();
    const rawChars = Number(opts?.maxChars);
    const rawSentences = Number(opts?.maxSentences);
    const maxChars = Number.isFinite(rawChars) && rawChars > 0 ? Math.floor(rawChars) : DEFAULT_MAX_CHARS;
    const maxSentences = Number.isFinite(rawSentences) && rawSentences >= 1
      ? Math.floor(rawSentences)
      : DEFAULT_MAX_SENTENCES;
    let out = cleanSpokenText(original);
    if (!out) return ''; // 清洗后无内容（纯舞台指示/emoji）→ 无话可念
    out = limitSentences(out, maxChars, maxSentences);
    return applyFillWords(out, label);
  } catch {
    return original; // 任何异常：原样透传，保证不丢语音
  }
}
