import { chooseSticker } from '../character/expression.js';
import { getPetEmotionHub } from '../character/pet-emotion.js';
import { getPetEventsHub } from './pet-events.js';
import { sendHumanReply } from './speech.js';
import { analyze } from '../core/text-stats.js';
import { shouldReflect } from '../story/reflect.js';

// P0-5：per-key 每日表情上限（与 10 分钟冷却叠加）
const stickerDaily = new Map();
// P1-4：per-key 3 分钟气泡窗（私聊轰炸防护的执行层底线）
const recentBubbles = new Map();
// P1-4：连续问号检测（"不连续追问"的执行层落地）
const questionStreak = new Map();

export async function deliverActorReply({
  config, current, character, text, stickers, expressionCooldowns, logger, key,
  stats, metrics, startedAt, gateway, reply, interrupted, storyEditor, story,
  notices, enqueueEditor, personId, scene, imageDesc, voiceDesc, groupCooldowns, provider,
  mood = null, textMetrics = null, rhythmBaselineMs = null
}) {
    // P1-4 连续问号：连续 ≥2 轮以问号收尾时，本轮尾问号转句号，不再追问
    const trimmed = String(reply || '').trim();
    let finalReply = trimmed;
    const endsWithQ = /[？?]$/.test(trimmed);
    const prevStreak = questionStreak.get(key) || 0;
    if (endsWithQ && prevStreak >= 2) {
      finalReply = trimmed.replace(/[？?]+$/, '。');
      questionStreak.set(key, 0);
      logger.info('persona.question_gate', { key });
    } else {
      questionStreak.set(key, endsWithQ ? prevStreak + 1 : 0);
    }
    // P0-1：发送前统计草稿（中断也记），只读副作用、失败静默
    if (textMetrics) {
      try {
        const statsObj = analyze(finalReply);
        statsObj.text = finalReply.slice(0, 300); // 面板 AI 味打分用原文
        textMetrics.note({
          key,
          kind: current.kind,
          hour: new Date().getHours(),
          mood: String(mood?.label ?? ''),
          stats: statsObj
        });
      } catch (error) {
        try { logger?.warn?.('textstats.note_failed', { key, error: String(error?.message ?? error) }); } catch { }
      }
    }
    // P0-2 发送硬规则默认值：群 3 泡×40 字、私 4 泡×60 字（已放宽字数）；P1-4 气泡窗把上限再收窄（至少 1 泡）
    const nowMs = Date.now();
    const win = (recentBubbles.get(key) || []).filter((t) => nowMs - t < 3 * 60 * 1000);
    const kindMaxBubbles = current.kind === 'group' ? 3 : 4;
    const maxBubbles = Math.max(1, Math.min(kindMaxBubbles, 5 - win.length));
    const maxCharsPerBubble = current.kind === 'group' ? 40 : 60;
    const sendOpts = { maxBubbles, maxCharsPerBubble, hour: new Date().getHours(), baselineMs: rhythmBaselineMs };
    // P0-5：表情接 mood + 每日上限（默认 8 次/天）
    const today = new Date().toDateString();
    const daily = stickerDaily.get(key);
    const dailyLeft = daily && daily.date === today ? Math.max(0, 8 - daily.count) : 8;
    const expression = config.character?.expression ?? {};
    const canExpression = expression.enabled !== false
      && (!expression.privateOnly || current.kind === 'private')
      && Date.now() - (expressionCooldowns.get(key) || 0) >= Number(expression.cooldownMs || 600000)
      && dailyLeft > 0;
    const sticker = canExpression ? chooseSticker(text, stickers, mood) : null;
    if (current.dryRun) {
      character.director.recordReply(key, finalReply);
      logger.info('simulate.would_send', { key, kind: current.kind, provider: provider, chars: finalReply.length, sticker: sticker?.desc ?? '' });
      return;
    }
    if (config.mode === 'shadow') {
      character.director.recordReply(key, finalReply);
      if (current.kind === 'group') groupCooldowns.set(key, Date.now());
      logger.info('shadow.would_send', { key, provider: provider, chars: finalReply.length, sticker: sticker?.desc ?? '' });
      return;
    }
    try {
      const delivery = await sendHumanReply({
        gateway,
        kind: current.kind,
        id: current.id,
        text: finalReply,
        sticker,
        interrupted,
        logger,
        opts: sendOpts
      });
      if (!delivery.bubbles) {
        logger.info('turn.interrupted_before_send', { key });
        return;
      }
      const deliveredReply = delivery.deliveredText || finalReply;
      // P1-4：把本轮实际发出的气泡数记进 3 分钟窗
      try {
        const sent = Number(delivery.bubbles) || 1;
        win.push(...Array(sent).fill(nowMs));
        recentBubbles.set(key, win.slice(-20));
      } catch { /* 记窗失败不影响发送 */ }
      stats.sent += 1;
      metrics?.inc('qqbot_replies_sent_total', { kind: current.kind });
      metrics?.observe('qqbot_turn_duration_seconds', (Date.now() - startedAt) / 1000, { kind: current.kind });
      if (delivery.stickerSent) {
        expressionCooldowns.set(key, Date.now());
        const d = stickerDaily.get(key);
        stickerDaily.set(key, d && d.date === today ? { date: today, count: d.count + 1 } : { date: today, count: 1 });
      }
      if (delivery.voiceSent) metrics?.inc('qqbot_tts_requests_total', { outcome: 'ok' });
      character.director.recordReply(key, deliveredReply);
      try { getPetEmotionHub()?.note?.({ text: deliveredReply, source: 'reply' }); } catch { /* best-effort */ }
      try {
        const petEvents = getPetEventsHub();
        petEvents?.emit?.('say', {
          via: current.kind === 'group' ? 'qq-group' : 'qq-private',
          text: deliveredReply
        });
        const pet = getPetEmotionHub()?.current?.();
        if (pet?.emotion) petEvents?.emit?.('mood', { emotion: pet.emotion, intensity: Number(pet.intensity) || 0 });
      } catch { /* best-effort */ }
      if (current.kind === 'group') groupCooldowns.set(key, Date.now());
      if (storyEditor && story && shouldReflect({ text, imageDesc, voiceDesc, notices })) {
        void enqueueEditor({
          key,
          card: character.card,
          personId,
          notices,
          turns: scene.turns.slice(0, -1),
          userText: text,
          reply: deliveredReply
        }).catch((error) => logger.warn('story.editor_failed', { key, error: String(error?.message ?? error) }));
      }
      logger.info('turn.sent', { key, provider: provider, chars: deliveredReply.length, interrupted: delivery.interrupted });
    } catch (error) {
      metrics?.inc('qqbot_errors_total', { area: 'send' });
      logger.error('turn.send_failed', { key, error: String(error?.message ?? error) });
    }
    try { gateway.endLocalTurn?.(); } catch { /* best-effort */ }

}
