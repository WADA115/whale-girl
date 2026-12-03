import { routeIncoming } from '../character/ingress.js';
import { getPetEmotionHub } from '../character/pet-emotion.js';
import { getPetEventsHub } from './pet-events.js';
import { buildGroupJudgePrompt, parseGroupJudge } from './group-judge.js';

export async function selectCurrentMessage({ batch, key, tasks, taskExecutor, character, config, gateway, logger, textRouter, liveGroup }) {
    let current = null;
    for (const msg of batch) {
      const route = routeIncoming(msg?.text);
      if (route.kind === 'task') {
        const task = tasks.add({ key, text: route.text, kind: route.kind, userId: msg.userId });
        logger.info('ingress.task_queued', { key, id: task?.id ?? null, chars: route.text.length });
        if (task && config.character.taskAutoRun === true) {
          taskExecutor.runPending({ limit: 1 }).catch((error) => logger.warn('task.auto_run_failed', { error: String(error?.message ?? error) }));
        }
        const ack = String(config.character.taskAck || '').trim();
        let ackSent = false;
        if (ack && config.mode === 'live' && (msg.kind === 'private' || config.character.taskAckGroups === true)) {
          try {
            await gateway.sendText(msg.kind, msg.id, ack);
            ackSent = true;
            logger.info('ingress.task_ack_sent', { key });
          } catch (error) {
            logger.warn('ingress.task_ack_failed', { key, error: String(error?.message ?? error) });
          }
        }
        if (ackSent) continue;
      }
      const decision = character.director.observe(msg);
      if (!decision.respond) {
        logger.info('character.skipped', { key, reason: decision.reason });
        continue;
      }
      if (decision.respond === 'judge') {
        // 群聊 v2 判定层（小模型）：该不该插话 + 对谁说 + 理由；silent 是默认。
        const mode = config.role?.groupMode || 'assistant';
        const recent = (liveGroup?.recent?.(key) || []).slice(-8);
        const quotedText = msg.quoted ? `（引用）${String(msg.quoted.senderName || '对方')}：${String(msg.quoted.text || '[非文字]')}` : '';
        const threadText = [...recent, quotedText, String(msg.text || '')].filter(Boolean).join('\n');
        const { system, user } = buildGroupJudgePrompt({
          mode,
          herName: config.role?.name || '鱼鱼',
          threadText,
          hook: decision.hook || ''
        });
        let verdict = { speak: false, to: '', reason: 'judge-unavailable' };
        try {
          const generated = await textRouter.generate({ system, user, maxTokens: 160, temperature: 0 });
          verdict = parseGroupJudge(generated?.text || '');
        } catch (error) {
          logger.warn('group.judge_failed', { key, error: String(error?.message ?? error) });
        }
        logger.info('group.intervention', {
          key,
          hook: decision.hook,
          speak: verdict.speak,
          to: verdict.to,
          reason: verdict.reason,
          replyTo: Boolean(msg.replyTo),
          quotedSender: String(msg.quoted?.senderName || '')
        });
        if (!verdict.speak) continue;
        const delayMs = Number(config.role?.groupPolicy?.speakDelayMs || 8000);
        if (delayMs > 0) {
          // 参与延迟：让真人先答（Koala 研究结论）。
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        current = msg;
        continue;
      }
      current = msg;
    }

  if (current) {
    try { getPetEmotionHub()?.note?.({ text: String(current.text ?? ''), source: 'incoming' }); } catch { /* best-effort */ }
    try {
      const petEvents = getPetEventsHub();
      petEvents?.emit?.('incoming', {
        via: current.kind === 'group' ? 'qq-group' : 'qq-private',
        text: String(current.text ?? '')
      });
      const pet = getPetEmotionHub()?.current?.();
      if (pet?.emotion) petEvents?.emit?.('mood', { emotion: pet.emotion, intensity: Number(pet.intensity) || 0 });
    } catch { /* best-effort */ }
  }
  return current;
}
