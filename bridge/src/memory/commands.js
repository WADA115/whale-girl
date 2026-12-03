// 指令式记忆编辑（memory commands）。
// 私聊里主人一句话直接指挥记忆：问「你记得我什么」回显清单、
// 「记住X很重要」加权、「这条不对，Y」再巩固、「恢复X」从归档找回、
// 「那事过去了 / 不聊了 / 别提了」了结 open loop。
// note 是给她的指令（由 lead 注入提示词，参考 factNote 风格），
// 让她用自己的话回应，绝不直接发给用户。
// Node ESM / 零依赖；store、writer、logger 全部外部注入。
// 本模块对外绝不抛异常；失败 logger.warn 后给出兜底 note。
// 集成点（lead）：actor-turn 私聊分支，在「记住/忘掉」处理之后调用 handle，
// 返回 { handled: true, note } 时把 note 注入 factNote。

// 称呼前缀，同 actor-turn 的风格：可选「鱼鱼/小鲸鱼/鲸鱼娘」+ 可选标点。
const ADDRESS = String.raw`^(?:鱼鱼|小鲸鱼|鲸鱼娘)?\s*[，,：: ]?\s*`;

// 1) 回显：尾随只允许标点/语气词（呀/啊/呢）；「你记得我吗」是是非问句，不触发。
const ECHO_RE = new RegExp(`${ADDRESS}(?:你记得我|记得我|你还记得我)(什么|啥|哪些|些什么)?(.*)$`);
// 2) 加权：两分支（「记住X很重要」 / 「X这条(那事/这个)很重要」），容忍尾随标点。
const IMPORT_RE = new RegExp(`${ADDRESS}(?:记住)(.{2,60}?)(?:很|最)重要[。！!？?…~～]*$`);
const IMPORT_POINT_RE = new RegExp(`${ADDRESS}(.{2,60}?)(?:这条|那事|这个)(?:很|最)重要[。！!？?…~～]*$`);
// 3) 纠错（再巩固）
const CORRECT_RE = new RegExp(`${ADDRESS}(?:这条|那个|那事|这个)不对[，,：: ]?(.{2,80})$`);
// 4) 恢复归档
const RESTORE_RE = new RegExp(`${ADDRESS}(?:恢复|找回)[，,：: ]?(.{2,80})$`);
// 5) 了结：非锚定，出现即命中。
const CLOSE_RE = /(?:那事|这事|那个)过去了|不聊(?:这个|那事|那|它)了|别提了/;

// 「找到的是不是真像」的最低分：文本包含关系恒命中；
// 仅「主人」这类公共词重合不算数（否则几乎所有 fact 都含「主人」）。
const MIN_HIT_SCORE = 4;

// —— 兜底 note（指令式，注入提示词，不是发给用户的文案）——

const NOTE_IMPORTANCE_HIT = '他刚说这事很重要，你把它看重点。自然应一句。';
const NOTE_IMPORTANCE_MISS = '你没找到对应的事，先别装记得，回他一句问清楚是哪件。';
const NOTE_CORRECT_HIT = '他纠正了你记错的那条，你已经改过来了。自然应一句，别提"已更新"。';
const NOTE_CORRECT_MISS = '你没找到他说的是哪条，让他再说清楚点。';
const NOTE_CORRECT_SAME = '他纠正的事和你记的其实一样，你记的没错。自然应一句。';
const NOTE_RESTORE_HIT = '他让找回的那件事，你已经找回来了。自然应一句，别提"已恢复"。';
const NOTE_RESTORE_MISS = '你没找到他说的哪件事，先别装记得，让他说清楚点。';
const NOTE_CLOSE_LOOP = '他让这事翻篇了，你不用再记挂。自然接一句。';
const NOTE_ECHO_FALLBACK = '他问你还记得他什么。你现在一时想不起来，别装记得，就说你还没记住多少。';

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// 去掉捕获文本的尾随标点/空白（「主人养了两只猫。」→「主人养了两只猫」）。
function stripTrailing(text) {
  return String(text ?? '').trim().replace(/[。！!？?…~～\s]+$/, '');
}

// 清洗关键词：去掉「记住/记下」与「这条/那事/这个/这事」这类指代残留。
function cleanKeyword(raw) {
  return String(raw ?? '').trim()
    .replace(/^(?:记住|记下)?(?:这事|那事|这条|那个|这个)/, '')
    .replace(/(?:这事|那事|这条|那个|这个)$/, '')
    .trim();
}

function bigramsOf(text) {
  const set = new Set();
  for (let i = 0; i < text.length - 1; i += 1) set.add(text.slice(i, i + 2));
  return set;
}

// 纠错用相似度：包含关系给高分（必然命中）；否则按双字重合数 + 单字重合兜底计分。
function overlapScore(a, b) {
  const x = String(a ?? '').trim();
  const y = String(b ?? '').trim();
  if (!x || !y) return 0;
  if (x.includes(y) || y.includes(x)) {
    return 10 + Math.min(x.length, y.length) / Math.max(x.length, y.length);
  }
  const bx = bigramsOf(x);
  const by = bigramsOf(y);
  let sharedBigrams = 0;
  for (const gram of bx) if (by.has(gram)) sharedBigrams += 1;
  let sharedChars = 0;
  for (const ch of new Set(x)) if (y.includes(ch)) sharedChars += 1;
  return sharedBigrams * 2 + sharedChars * 0.5;
}

export function createMemoryCommands({ store, writer, logger = null } = {}) {
  const warn = (event, error) => {
    try { logger?.warn?.(event, { error: String(error?.message ?? error) }); } catch { /* 日志失败不影响主链路 */ }
  };

  async function handleEcho(text) {
    const m = ECHO_RE.exec(text);
    if (!m) return null;
    // 尾随不是标点/语气词 → 不是回显命令（如「你记得我吗」「你记得我哪些事」）
    if (!/^[\s。！!？?，,：:…~～呀啊呢]*$/.test(m[2] ?? '')) return null;
    try {
      const facts = (store?.list?.({ kind: 'fact', state: 'active', limit: 200 }) ?? [])
        .filter((entry) => entry && typeof entry.text === 'string')
        .sort((a, b) => num(b.importance, 0) - num(a.importance, 0))
        .slice(0, 8);
      const stages = (store?.listStages?.() ?? []).slice(0, 3);
      const activeTotal = (store?.all?.({ state: 'active' }) ?? []).length;
      const archivedTotal = (store?.all?.({ state: 'archived' }) ?? []).length;
      const openLoops = (store?.listLoops?.('open', 1000) ?? []).length;

      const statsLine = `在记 ${activeTotal} 条，归档 ${archivedTotal} 条，没放下的事 ${openLoops} 件。`;
      if (!facts.length && !stages.length) {
        return {
          handled: true,
          note: `他问你还记得他什么。你现在还没记下他的事（${statsLine}）别装记得，就说你还没记住什么，让他多讲讲。`
        };
      }

      const factLines = facts.map((entry) => `- ${entry.text}`).join('\n');
      const stageLines = stages
        .map((stage) => `- ${String(stage?.name || '（未命名阶段）')}：${String(stage?.summary ?? '')}`)
        .join('\n');
      const note = [
        '他问你还记得他什么。你记下关于他的事，按要紧程度排：',
        factLines,
        stageLines ? `\n阶段：\n${stageLines}` : '',
        `\n${statsLine}`,
        '用你自己的话把这些说给他听，挑 3-5 条最像你会主动说的；别念编号，别说"备忘"这个词。'
      ].filter(Boolean).join('\n');
      return { handled: true, note };
    } catch (error) {
      warn('memory.commands.echo_failed', error);
      return { handled: true, note: NOTE_ECHO_FALLBACK };
    }
  }

  function handleImportance(text) {
    const m = IMPORT_RE.exec(text) || IMPORT_POINT_RE.exec(text);
    if (!m) return null;
    const keyword = cleanKeyword(m[1]);
    try {
      if (!keyword) return { handled: true, note: NOTE_IMPORTANCE_MISS };
      const candidates = store?.list?.({ kind: 'fact', state: 'active', limit: 200 }) ?? [];
      const hit = candidates.find((entry) => String(entry?.text ?? '').includes(keyword));
      if (!hit) return { handled: true, note: NOTE_IMPORTANCE_MISS };
      store?.update?.(hit.id, { importance: Math.min(10, num(hit.importance, 1) + 2) });
      return { handled: true, note: NOTE_IMPORTANCE_HIT };
    } catch (error) {
      warn('memory.commands.importance_failed', error);
      return { handled: true, note: NOTE_IMPORTANCE_MISS };
    }
  }

  async function handleCorrect(text) {
    const m = CORRECT_RE.exec(text);
    if (!m) return null;
    const newText = stripTrailing(m[1]);
    try {
      if (!newText) return { handled: true, note: NOTE_CORRECT_MISS };
      const candidates = store?.list?.({ kind: 'fact', state: 'active', limit: 200 }) ?? [];
      let best = null;
      let bestScore = 0;
      for (const entry of candidates) {
        const score = overlapScore(entry?.text, newText);
        if (score > bestScore) { bestScore = score; best = entry; }
      }
      if (!best || bestScore < MIN_HIT_SCORE) return { handled: true, note: NOTE_CORRECT_MISS };
      const changed = typeof writer?.reconsolidate === 'function'
        ? await writer.reconsolidate(best.id, newText)
        : null;
      return { handled: true, note: changed ? NOTE_CORRECT_HIT : NOTE_CORRECT_SAME };
    } catch (error) {
      warn('memory.commands.correct_failed', error);
      return { handled: true, note: NOTE_CORRECT_MISS };
    }
  }

  function handleRestore(text) {
    const m = RESTORE_RE.exec(text);
    if (!m) return null;
    const keyword = cleanKeyword(stripTrailing(m[1]));
    try {
      if (!keyword) return { handled: true, note: NOTE_RESTORE_MISS };
      const candidates = store?.list?.({ state: 'archived', limit: 200 }) ?? [];
      const hit = candidates.find((entry) => String(entry?.text ?? '').includes(keyword));
      if (!hit) return { handled: true, note: NOTE_RESTORE_MISS };
      store?.restore?.(hit.id);
      return { handled: true, note: NOTE_RESTORE_HIT };
    } catch (error) {
      warn('memory.commands.restore_failed', error);
      return { handled: true, note: NOTE_RESTORE_MISS };
    }
  }

  function handleCloseLoop(text) {
    if (!CLOSE_RE.test(text)) return null;
    try {
      const open = store?.listLoops?.('open', 1) ?? [];
      if (open[0]?.id && typeof store?.closeLoop === 'function') store.closeLoop(open[0].id);
    } catch (error) {
      warn('memory.commands.closeloop_failed', error);
    }
    return { handled: true, note: NOTE_CLOSE_LOOP };
  }

  // 按顺序匹配，命中即返回；找不到匹配命令 → null（交正常对话）。
  async function handle(rawText) {
    const text = typeof rawText === 'string' ? String(rawText).trim() : '';
    if (!text) return null;
    try {
      return (await handleEcho(text))
        ?? handleImportance(text)
        ?? (await handleCorrect(text))
        ?? handleRestore(text)
        ?? handleCloseLoop(text)
        ?? null;
    } catch (error) {
      warn('memory.commands.handle_failed', error);
      return null;
    }
  }

  return { handle };
}
