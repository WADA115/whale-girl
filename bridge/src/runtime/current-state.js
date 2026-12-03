// 全局状态合成层（P0-1，GWT-3 广播 / GWT-2 选择性注意）。
// 把原本并列注入的 mood/attitude/trait/hotConcerns/uncertainties/perception/unfinished
// 汇合成一条「她现在」的共享状态文本（§5.1）。零运行时依赖、纯函数：
// 所有输入可选、非法类型按空处理、永不抛异常。
//
// 合成顺序（优先级即 GWT-2 的「选择性注意」竞争规则，超长从低优先级开始截断）：
//   1 时间与在场（timeText/gapText 进括号；momentText 是「她带着的回忆」）
//   2 情绪与因果（moodText；attitudeText 语义不一致时并列标注张力，不仲裁）
//   3 特质态（traitText）
//   4 牵挂（hotConcerns 前 2 条）
//   5 不确定（uncertainties 前 2 条 + corrections 最后 1 条）
//   6 此刻感知（perceptionText 压成一行）
//   7 没想完的（unfinishedText + undercurrentText 尾部最近几行）
// 输出形如：你现在（约 H 时·距上次见他 X）：心情…；脾气底色…；放不下…；
// 不确定…；刚看到/听到…；还在想…，总长 ≤600 字。

const LIMIT = 600;          // 总长上限（字）
const ELLIPSIS = '…';       // 截断尾巴
const UNDER_TAIL_LINES = 3; // 暗流是多行文本，只取尾部最近几行

// 情绪/态度极性启发式（P1-1 前的最简版）：只用词面方向判断，不做语义仲裁。
// 心情正 + 态度负、或心情负 + 态度正 → 视为张力，显式并列标注。
const MOOD_POS_RE = /(心情不错|想黏人|开心|高兴|安心|喜欢|期待|放心|温暖|兴奋|满足|轻松|幸福)/;
const MOOD_NEG_RE = /(生气|不高兴|情绪有点低|不想说话|难过|伤心|委屈|害怕|担心|不安|坐不住|失望|低落|焦虑|难受|心疼|不爽|赌气|郁闷|烦躁|烦)/;
const ATT_NEG_RE = /(不高兴|生气|来气|怼|没过去|不耐烦|委屈|烦|恼)/;
const ATT_POS_RE = /(气消|高兴|开心|乐意|原谅|心软|好受)/;

// 文本字段只收字符串；数字/对象/null 等非法类型一律按空处理。
function textOf(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

// 清单条目兼容字符串与 { text } 两种形态（selfModel.hotConcerns 输出即后者）。
function itemText(item) {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object' && typeof item.text === 'string') return item.text;
  return '';
}

function listOf(value) {
  if (!Array.isArray(value)) return [];
  return value.map(itemText).map(textOf).filter(Boolean);
}

// attitudeText 形如「你现在{note}。别装没事，也别长篇解释……」，只取 {note} 参与
// 极性判定，避免模板里的「别装没事/不要道歉」这类指令词污染启发式。
function attitudeNote(attitudeText) {
  const match = String(attitudeText ?? '').match(/你现在(.+?)。/);
  return match ? textOf(match[1]) : textOf(attitudeText);
}

function hasTension(mood, note) {
  const moodPos = MOOD_POS_RE.test(mood);
  const moodNeg = MOOD_NEG_RE.test(mood);
  const notePos = ATT_POS_RE.test(note);
  const noteNeg = ATT_NEG_RE.test(note);
  return (moodPos && noteNeg) || (moodNeg && notePos);
}

// 情绪分句：buildMoodText 的文案自带状态词开头（「心情不错/情绪有点低/因为…」），
// 此时不再加「心情」前缀，避免出现「心情心情不错」。
function moodClause(moodText) {
  const mood = textOf(moodText);
  if (!mood) return '';
  const bare = /^(心情|因为|有点|在生气|情绪|挺|很|特别|非常|不太)/.test(mood);
  return `${bare ? '' : '心情'}${mood}`;
}

// 情绪与因果：不一致时「嘴上还硬着，心里其实…」显式并列，不仲裁——
// 把张力显式交给渲染，而不是让 LLM 猜（§5.1 第 3 点）。
function emotionClause(moodText, attitudeText) {
  const moodPart = moodClause(moodText);
  const note = attitudeNote(attitudeText);
  if (!moodPart && !note) return '';
  const mood = textOf(moodText);
  if (mood && note && hasTension(mood, note)) {
    return `${moodPart}；嘴上还硬着，心里其实${note}`;
  }
  return [moodPart, note && note !== mood ? note : ''].filter(Boolean).join('；');
}

// 暗流是多行文本，只取尾部最近几行（与 actor-context 旧块「暗流」的取法一致）。
// 非字符串一律按空处理（数字 7 之类不能 String 强转后混进来）。
function undercurrentTail(text) {
  const lines = (typeof text === 'string' ? text : '').split('\n').map(textOf).filter(Boolean);
  return lines.slice(-UNDER_TAIL_LINES).join(' ');
}

// 按优先级逐段截断：段按 1→7 排列，低优先级段先被整段丢弃；
// 轮到装不下的段时按字截取（段内可截字，留 … 尾巴），高优先级段保持完整。
function truncateToLimit(header, body) {
  if (header.length >= LIMIT) return `${Array.from(header).slice(0, LIMIT - 1).join('')}${ELLIPSIS}`;
  let out = header;
  for (const segment of body) {
    if (out.length >= LIMIT) break;
    const sep = out.endsWith('：') ? '' : '；';
    const candidate = out + sep + segment;
    if (candidate.length <= LIMIT) { out = candidate; continue; }
    const room = LIMIT - out.length - sep.length - ELLIPSIS.length;
    if (room <= 0) break; // 连标点都放不下：整段丢弃
    out = out + sep + Array.from(segment).slice(0, room).join('') + ELLIPSIS;
    break;
  }
  return out;
}

/**
 * 合成「她现在」的全局状态文本（§5.1）。
 * @param {object} [input] 全部字段可选，缺失/非法按空处理：
 *   { timeText, gapText, moodText, attitudeText, traitText, hotConcerns,
 *     relationText, needsText, uncertainties, corrections, perceptionText,
 *     unfinishedText, undercurrentText, momentText, initiativeHint }
 * @returns {string} ≤600 字的合成文本；没有任何正文分句时返回 ''。
 */
export function synthesizeCurrentState(input = {}) {
  try {
    const source = input && typeof input === 'object' ? input : {};
    // 1 时间与在场
    const timeBits = [textOf(source.timeText), textOf(source.gapText)].filter(Boolean);
    const header = `你现在${timeBits.length ? `（${timeBits.join('·')}）` : ''}：`;
    const presence = textOf(source.momentText) ? `还会想起${textOf(source.momentText)}` : '';
    // 2 情绪与因果（张力并列标注，不仲裁）
    const emotion = emotionClause(source.moodText, source.attitudeText);
    // 3 特质态
    const trait = textOf(source.traitText) ? `脾气底色${textOf(source.traitText)}` : '';
    // 4 牵挂：hotConcerns 前 2 条
    const concerns = listOf(source.hotConcerns).slice(0, 2);
    const concern = concerns.length ? `放不下${concerns.join('、')}` : '';
    // 4.5 关系与需求（Wave1：关系层/SDT 需求层只输出显著偏离，文案由各自模块生成）
    const relation = textOf(source.relationText) ? `和他：${textOf(source.relationText)}` : '';
    const needs = textOf(source.needsText) ? `自己这边：${textOf(source.needsText)}` : '';
    // 5 不确定：uncertainties 前 2 条 + corrections 最后 1 条
    const uncertainties = listOf(source.uncertainties).slice(0, 2);
    const corrections = listOf(source.corrections).slice(-1);
    const uncertain = [
      uncertainties.length ? `不确定${uncertainties.join('、')}` : '',
      corrections.length ? `他还纠正过你：${corrections[0]}` : ''
    ].filter(Boolean).join('；');
    // 6 此刻感知：压成一行
    const perception = textOf(source.perceptionText) ? `刚看到/听到${textOf(source.perceptionText)}` : '';
    // 7 没想完的
    const unfinished = textOf(source.unfinishedText) ? `还在想${textOf(source.unfinishedText)}` : '';
    const under = undercurrentTail(source.undercurrentText);
    const tail = [
      unfinished,
      under ? `暗流${under}` : ''
    ].filter(Boolean).join('；');
    // 8 主动倾向（P1-5 机制化的最小形态：文案由调用方按活泼/依恋/情绪调制）
    const initiative = textOf(source.initiativeHint) ? `主动倾向：${textOf(source.initiativeHint)}` : '';

    const body = [presence, emotion, trait, concern, relation, needs, uncertain, perception, tail, initiative].filter(Boolean);
    if (!body.length) return ''; // 光有时间没有可说的状态，也按空处理
    return truncateToLimit(header, body);
  } catch {
    return ''; // 不抛异常：任何意外都按空处理
  }
}
