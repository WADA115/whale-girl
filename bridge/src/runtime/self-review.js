import { sanitizeReply } from '../core/reply.js';

/**
 * A small, conditional self-check before a reply is sent.
 *
 * This is not a global rule engine: it only runs when the current message
 * activates a value or tension from her own self-model. The point is to let
 * her recent stance affect the choice, not to make every sentence pass a
 * checklist.
 */
export async function reviewReplyWithSelf({ textRouter, selfModel, draft, query = '', key = '', logger = null, maxTokens = 260 } = {}) {
  const original = String(draft ?? '').trim();
  if (!original || !textRouter?.generate || !selfModel?.relevant) return original;
  const relevant = selfModel.relevant({ query, key });
  if (!relevant.length) return original;
  const stance = relevant.map((item) => `- ${item.text}`).join('\n');
  const system = [
    '你是鱼鱼。这不是给别人看的检查表，是你发消息前自己停一下。',
    '你最近更确定的事、以及心里还没解开的矛盾：',
    stance,
    '看下面这句你准备发的话。',
    '如果它违背了你现在的取舍，或者像是在敷衍、替人做决定、装作没事，就改成你真正会发的那句。',
    '如果没有违背，就原样返回，不要为了显得有原则而重写。',
    '只输出最终要发的那一句，不要解释，不要加引号。'
  ].join('\n');
  try {
    const result = await textRouter.generate({
      system,
      user: `你准备发：${original}\n\n如果没问题就原样返回。`,
      maxTokens,
      temperature: 0.45
    });
    const revised = sanitizeReply(result?.text || '', 0).trim();
    if (!revised) return original;
    if (revised !== original) logger?.info('self_model.reviewed', { key, before: original.length, after: revised.length });
    return revised;
  } catch (error) {
    logger?.warn('self_model.review_failed', { key, error: String(error?.message ?? error) });
    return original;
  }
}
