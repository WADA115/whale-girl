// repeat-guard.js：防复读纯函数工具集（零依赖，供 actor-model.js 调用）。
// 2-gram 切词 + Jaccard 相似度 + 重投判定 + 身份词命中 + 提示词尾注。
// 全部纯函数/常量，无 IO、无随机源，node --check 可过。

// 单字停用词：只用于过滤“孤立单字”（中文 run 长度 < 2 且命中此表才跳过）。
// 中文连续串按 2-gram 处理时是双字组，因此我/你等字在长串里照常进入 bigram。
const SINGLE_STOP_WORDS = new Set([
  '的', '了', '是', '在', '有', '和', '就', '都', '还', '也',
  '我', '你', '他', '她', '这', '那', '什么', '怎么', '等'
]);

const CJK_CHAR = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
const ASCII_WORD = /[A-Za-z0-9]+/g;

/**
 * 2-gram 切词：中文连续串按相邻双字切（孤立单字若为停用词则跳过），
 * 英文/数字按整词切（小写归一）；标点与空白不进 token。
 * @returns {string[]}
 */
export function tokensOf(text) {
  const value = String(text ?? '');
  const tokens = [];
  let run = '';
  const flush = () => {
    if (!run) return;
    if (run.length < 2) {
      if (!SINGLE_STOP_WORDS.has(run)) tokens.push(run);
      run = '';
      return;
    }
    for (let i = 0; i + 2 <= run.length; i += 1) tokens.push(run.slice(i, i + 2));
    run = '';
  };
  for (const ch of value) {
    if (CJK_CHAR.test(ch)) run += ch;
    else flush();
  }
  flush();
  for (const word of value.toLowerCase().match(ASCII_WORD) || []) tokens.push(word);
  return tokens;
}

/**
 * 两个文本的 2-gram Jaccard 相似度（0..1）：gram 集交集大小 / 并集大小。
 * 任一文本无 token（并集为空）时返回 0，避免除零。
 * @returns {number}
 */
export function repeatRate(a, b) {
  const setA = new Set(tokensOf(a));
  const setB = new Set(tokensOf(b));
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const token of setA) if (setB.has(token)) inter += 1;
  const union = new Set([...setA, ...setB]).size;
  return inter / union;
}

/**
 * 开头句式：取中文/字母数字连续串的前 2 个字符（忽略前导标点与空白）。
 * 用于检测"又是…/又是…"这类同款开头（Jaccard 抓不到的低重叠复读）。
 * @returns {string}
 */
export function leadingToken(text) {
  const value = String(text ?? '');
  const cleaned = value.replace(/^[\s，。！？~～…、,.!?]+/, '');
  const run = cleaned.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7afA-Za-z0-9]{2,}/);
  return run ? run[0].slice(0, 2) : '';
}

/**
 * text 与 recentTexts（数组，最新在前）中任一条的 repeatRate >= threshold 即 true；
 * 另外：与最近一条的"开头 2 字"完全相同也算（同款句式开头的轻度复读）。
 * text 为空或 recentTexts 为空返回 false。
 * @returns {boolean}
 */
export function shouldReroll(text, recentTexts, threshold = 0.5) {
  const value = String(text ?? '');
  if (!value || !Array.isArray(recentTexts) || recentTexts.length === 0) return false;
  for (let i = 0; i < recentTexts.length; i += 1) {
    const recent = recentTexts[i];
    if (repeatRate(value, recent) >= threshold) return true;
    if (i === 0) {
      const leadA = leadingToken(value);
      const leadB = leadingToken(recent);
      if (leadA && leadB && leadA === leadB && leadA.length === 2) return true;
    }
  }
  return false;
}

/**
 * 身份词命中数：markers（如 ['鱼鱼','鲸','尾巴','水','主人']）中在 text 里出现过的种类数。
 * @returns {number} 整数命中数
 */
export function identityScore(text, markers) {
  const value = String(text ?? '');
  if (!value || !Array.isArray(markers)) return 0;
  let hits = 0;
  for (const marker of markers) {
    if (String(marker) && value.includes(String(marker))) hits += 1;
  }
  return hits;
}

/**
 * 追加到 user 提示词尾部的防复读注记。
 * @returns {string}
 */
export function buildAntiRepeatTail() {
  return '\n（别和上一句换汤不换药；换个说法或换个点。）';
}
