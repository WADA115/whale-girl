import { sanitizeReply } from '../core/reply.js';
import { shouldReroll, identityScore, buildAntiRepeatTail } from './repeat-guard.js';

// 身份标记（复读守卫的双生成重排用）：带身份锚生成 vs 不带，选身份感更强的一版。
const IDENTITY_MARKERS = ['鱼鱼', '鲸', '尾巴', '鳍', '水', '主人'];
// 与 actor-prompt.js 身份锚块的首行前缀一致；重排时据此剥掉身份锚。
const IDENTITY_LINE_PREFIX = '你的身份（永远不变）';

export async function generateActorReply({ textRouter, prompt, tools, execute, recent = [], logger = null }) {
  const once = async (p) => {
    const result = textRouter.generateWithTools
      ? await textRouter.generateWithTools({ ...p, tools, execute })
      : await textRouter.generate(p);
    return { text: sanitizeReply(result?.text, 0), provider: result?.provider || '' };
  };

  let out = await once(prompt);
  const recents = (Array.isArray(recent) ? recent : []).map((x) => String(x ?? '')).filter(Boolean).slice(0, 2);
  if (!recents.length || !shouldReroll(out.text, recents)) return out;

  // 复读守卫：带"别换汤不换药"重掷一次
  logger?.warn?.('reply.repeat_guard', {});
  const retried = await once({ ...prompt, user: `${String(prompt.user ?? '')}\n${buildAntiRepeatTail()}` });
  if (!shouldReroll(retried.text, recents)) return retried;

  // 双生成重排（Contrastive Decoding 的 API 近似）：无身份锚生成一版，选身份标记最多者
  const strippedSystem = String(prompt.system ?? '')
    .split('\n')
    .filter((line) => !line.startsWith(IDENTITY_LINE_PREFIX))
    .join('\n');
  const alt = await once({ ...prompt, system: strippedSystem });
  const scores = {
    first: identityScore(out.text, IDENTITY_MARKERS),
    retried: identityScore(retried.text, IDENTITY_MARKERS),
    stripped: identityScore(alt.text, IDENTITY_MARKERS)
  };
  logger?.warn?.('reply.dual_rerank', { scores });
  const best = Math.max(scores.first, scores.retried, scores.stripped);
  if (best === scores.retried) return retried;
  if (best === scores.stripped) return alt;
  return out;
}
