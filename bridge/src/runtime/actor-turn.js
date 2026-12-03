import { shadowReply } from '../core/reply.js';
import { matchSlang } from '../character/slang.js';
import { buildNotices } from './notices.js';
import { selectRelevantSlices } from '../story/retrieval.js';
import { createWriteGate } from './write-gate.js';
import { createGroupFloodGuard } from './group-flood.js';
import { buildLeanActorSystem } from './actor-prompt.js';
import { buildBiliTools } from './actor-bili.js';
import { buildCreativeTools } from './actor-creative.js';
import { buildSocialTools } from './actor-social.js';
import { buildMemoryTools } from './actor-memory.js';
import { createToolExecutor } from './actor-executor.js';
import { buildChatContext } from './actor-context.js';
import { buildGroupTools } from './actor-group.js';
import { createEditorQueue } from './actor-editor.js';
import { deliverActorReply } from './actor-reply.js';
import { readMediaContext } from './actor-media.js';
import { buildToolset } from './actor-toolset.js';
import { generateActorReply } from './actor-model.js';
import { reviewReplyWithSelf } from './self-review.js';
import { selectCurrentMessage } from './actor-inbound.js';
import { buildMoodText, pickBodyLine } from '../persona/mood.js';
import { collectToneWords, toneWordsOf } from '../core/text-stats.js';
import { detectAttitude } from '../persona/attitude.js';
import { buildTraitText } from '../persona/traits.js';
import { synthesizeCurrentState } from './current-state.js';
import { durationWord } from '../mind/time.js';
import { delayProfile } from './rhythm.js';

// Wave2：上一轮她的回复快照（因果模型在下一轮用对方反应结算）
const lastReplyByKey = new Map();
// 社交层：身体感标记每会话限额（防"尾巴"变成新复读）+ 会话统计（小冰 CPS 口径）
const bodyUsedByKey = new Map();
const sessionByKey = new Map();
import fs from 'node:fs';
import path from 'node:path';

const TOPIC_STOP_BIGRAMS = new Set([
  '今天', '明天', '昨天', '现在', '刚才', '这个', '那个', '什么', '怎么', '为什么', '觉得', '自己',
  '一个', '就是', '不是', '可以', '因为', '所以', '但是', '然后', '还是', '真的', '有点', '已经',
  '知道', '看到', '记得', '我们', '你们', '他们', '时候', '应该', '可能', '没有', '这么', '那么',
  '个人', '怎么样', '如何', '是什', '么样', '我这', '你那'
]);

function contentBigrams(value) {
  const tokens = new Set();
  const text = String(value || '').toLowerCase();
  for (const match of text.matchAll(/[\u4e00-\u9fff]{2,}|[a-z0-9]{3,}/g)) {
    const part = match[0];
    if (/^[a-z0-9]{3,}$/.test(part)) {
      tokens.add(part);
      continue;
    }
    for (let i = 0; i + 2 <= part.length; i += 1) {
      const bigram = part.slice(i, i + 2);
      if (!TOPIC_STOP_BIGRAMS.has(bigram)) tokens.add(bigram);
    }
  }
  return tokens;
}

function shouldIsolateTopic(text, turns = []) {
  const current = String(text || '').trim();
  if (!current || !turns.length) return false;
  if (/^(那|这|所以|然后|后来|结果|还有|可是|但是|不过|至于|咋办|怎么办|然后呢|后来呢|那你|那我|刚才|你说的|你说|他|她|它)/.test(current)) {
    return false;
  }
  const currentTokens = contentBigrams(current);
  if (!currentTokens.size) return false;
  const historyTokens = contentBigrams(turns.slice(-6).map((turn) => turn.text || '').join('\n'));
  for (const token of currentTokens) {
    if (historyTokens.has(token)) return false;
  }
  return true;
}

export function canUseBiliWrite({ kind = '', key = '', permissions = null } = {}) {
  return createWriteGate({ kind, key, permissions }).canUse();
}

export function createActorTurn({
  config,
  character,
  storyStore,
  storyEditor,
  textRouter,
  autonomy,
  storyAgency,
  tasks,
  taskExecutor,
  visionRouter,
  screen,
  asr,
  tts,
  chattts,
  rvc,
  mansui,
  permissions,
  conversationLog,
  conversationState,
  conversationSummary,
  perceptionCache,
  transcriptRetriever,
  selfModel,
  metacognition,
  contacts,
  styleStore,
  expressionCorpus,
  socialGraph,
  moments,
  diary,
  milestones,
  memorySummary,
  memorySearch,
  memoryStore,
  memoryWriter,
  openLoops,
  rehearsal,
  memoryCommands,
  moodEngine,
  attitudeStore,
  traitEngine,
  textMetrics,
  relationshipStore,
  needsEngine,
  calibration,
  rhythmStore,
  causeEffect,
  visionLimiter,
  asrLimiter,
  rvcLimiter,
  draw,
  sing,
  mind,
  knowledge,
  memewiki,
  missLog,
  wikiLookup,
  pendingMemes,
  facts,
  asyncVoice,
  media = null,
  slang,
  stickers,
  gateway,
  logger,
  groupCooldowns,
  expressionCooldowns,
  stats,
  metrics,
  inboundSeq,
  liveGroup,
  activity,
  bilibili,
  callModels
}) {
  const enqueueEditor = createEditorQueue({ storyStore, storyEditor, character, logger });
  const floodGuard = createGroupFloodGuard({ ...(config.actor?.groupFlood || {}), logger });

  // 备忘展示优先读新记忆库（单一事实源），库空/未迁移时回落旧 facts 文件
  function buildFactsText() {
    if (memoryStore) {
      try {
        const items = memoryStore.list({ kind: 'fact', state: 'active', limit: 12 });
        if (items.length) {
          return `主人让你记住的备忘：\n${items.map((item) => `- ${item.text}`).join('\n')}\n（备忘只在相关话题里自然带一句，不要主动报清单，也不要说“备忘”这个词。）`;
        }
      } catch (error) {
        logger.warn('memory.facts_read_failed', { error: String(error?.message ?? error) });
      }
    }
    return facts?.describe?.() || '';
  }

  return async function onTurn(key, batch) {
    const last = batch[batch.length - 1];
    const kind = last?.kind || 'unknown';
    const startedAt = Date.now();
    const turnSeq = inboundSeq?.get(key) || 0;
    const interrupted = () => (inboundSeq?.get(key) || 0) !== turnSeq;
    metrics?.inc('qqbot_turns_total', { kind });
    metrics?.inc('qqbot_messages_received_total', { kind }, batch.length);
    const text = batch.map((m) => m.text).filter(Boolean).join('\n');
    // 会话统计（小冰 CPS 口径）：同一 key 距离上次消息 >2 小时视为新会话，
    // 结束时记上一会话的轮数，作为"社交感"的量化指标。
    const sessNow = Date.now();
    const prevSess = sessionByKey.get(key);
    if (prevSess && sessNow - prevSess.at > 2 * 60 * 60 * 1000) {
      // CPS 统计与落库在 app.js 会话层统一记（session.cps 事件），这里只负责身体感限额的会话边界。
      sessionByKey.set(key, { startedAt: sessNow, at: sessNow, turns: 1 });
      bodyUsedByKey.set(key, 0);
    } else if (prevSess) {
      prevSess.at = sessNow;
      prevSess.turns += 1;
      sessionByKey.set(key, prevSess);
    } else {
      sessionByKey.set(key, { startedAt: sessNow, at: sessNow, turns: 1 });
    }
    // 态度层：怼她/道歉 → 持久化的瞬时态度（跨重启保留，替代旧内存 Map）
    let attitude = null;
    try {
      if (attitudeStore) {
        const detected = detectAttitude(text);
        if (detected?.kind === 'jab') {
          attitudeStore.set(key, { until: Date.now() + Number(detected.untilMs || 0), note: detected.note, tier: detected.tier || 'light' });
        } else if (detected?.kind === 'apology') {
          // 道歉只在她还在生气时生效：没生气时道歉不制造"气消了一点"的假态度
          const existing = attitudeStore.get(key);
          if (existing) {
            attitudeStore.set(key, { until: Date.now() + Number(detected.untilMs || 0), note: detected.note });
          }
        }
        attitude = attitudeStore.get(key);
      }
    } catch (error) {
      logger.warn('persona.attitude_failed', { key, error: String(error?.message ?? error) });
    }
    const styleStoreText = styleStore?.describe?.(key) || '';
    try { collectToneWords(key, text); } catch { /* 语气词收集失败不阻塞 */ }
    const toneTop = toneWordsOf(key, 4);
    const styleText = [
      styleStoreText,
      toneTop.length ? `他说话爱用：${toneTop.join('、')}` : ''
    ].filter(Boolean).join('；');
    const corpusText = expressionCorpus?.describe?.(text, 5) || '';
    logger.info('actor.turn', {
      key,
      count: batch.length,
      lastTextChars: String(last?.text ?? '').length,
      images: batch.reduce((n, m) => n + (m.images?.length ?? 0), 0),
      mode: config.mode,
      character: Boolean(character)
    });
    autonomy?.touch(key);
    storyAgency?.touch(key);

    if (!character) return;

    const current = await selectCurrentMessage({ batch, key, tasks, taskExecutor, character, config, gateway, logger, textRouter, liveGroup });
    if (!current) return;
    metacognition?.observeUser?.(text, key);
    if (current.kind === 'private') metacognition?.touchActivity?.();
    const metacognitionText = metacognition?.describe?.(key) || '';
    let factNote = '';
    let factsText = '';
    if (current.kind === 'private' && facts) {
      const rawText = String(current.text || '').trim();
      const rememberMatch = /^(?:鱼鱼|小鲸鱼|鲸鱼娘)?\s*[，,：: ]?\s*(?:记住|记下|记一下|记着|帮我记(?:着|住)?|别忘了|备注一下)\s*[，,：: ]?\s*(.{2,80})$/.exec(rawText);
      const forgetMatch = /^(?:鱼鱼|小鲸鱼|鲸鱼娘)?\s*[，,：: ]?\s*(?:忘掉|别记了|不要记|删除记忆)\s*[，,：: ]?\s*(.{2,80})$/.exec(rawText);
      if (rememberMatch) {
        const value = String(rememberMatch[1]).trim().replace(/[。！!？?]+$/, '');
        if (/[?？]/.test(value) || /吗$/.test(value)) {
          // “记住我说的话了吗”不是要记的内容，交给正常对话
        } else {
          const added = facts.add(value);
          // 双写：新记忆库走仲裁（合并/冲突不写）
          if (memoryWriter) {
            try {
              const result = await memoryWriter.addFact(value, { source: 'owner' });
              const action = result?.action || 'new';
              if (action === 'conflict' && result?.similar) {
                logger.info('memory.write_conflict', { key, similarId: result.similar.id, text: value.slice(0, 40) });
                factNote = added
                  ? '他让你记住的事和你记得的另一件很像但不一样。存是存了，但先别当同一件事说；如果拿不准，可以问一句他是不是这个意思。'
                  : factNote;
              }
            } catch (error) {
              logger.warn('memory.addFact_failed', { key, error: String(error?.message ?? error) });
            }
          }
          if (!factNote) {
            factNote = added
              ? '他刚才让你记住的事，你已经存好了。自然确认一句（比如“记下了”），别把原话整个复述一遍。'
              : '他让你记住的事，你之前已经记过一样的了。自然应一句就行。';
          }
        }
      } else if (forgetMatch) {
        const removed = facts.removeLike(String(forgetMatch[1]).trim().replace(/[。！!？?]+$/, ''));
        // 双写：新记忆库把匹配条目软归档
        if (memoryStore) {
          try {
            const target = String(forgetMatch[1]).trim().replace(/[。！!？?]+$/, '');
            for (const entry of memoryStore.list({ kind: 'fact', state: 'active', limit: 100 })) {
              if (String(entry.text || '').includes(target)) memoryStore.archive(entry.id);
            }
          } catch (error) {
            logger.warn('memory.forget_failed', { key, error: String(error?.message ?? error) });
          }
        }
        if (removed) factNote = '他让你忘掉的那条，你已经从备忘录里删了。自然应一句，别说“已删除”这种客服话。';
      }
      factsText = buildFactsText();
    }
    // 指令式记忆编辑：回显/加权/纠错/恢复/了结
    if (current.kind === 'private' && memoryCommands) {
      try {
        const cmd = await memoryCommands.handle(String(current.text || ''));
        if (cmd?.handled && cmd?.note) factNote = factNote || cmd.note;
      } catch (error) {
        logger.warn('memory.commands_hook_failed', { key, error: String(error?.message ?? error) });
      }
    }
    // open loops：私聊里捕获"没说完的话"、了结检测（蔡格尼克）
    if (current.kind === 'private' && openLoops) {
      try {
        openLoops.capture({ text: String(current.text || '') });
        openLoops.settle({ text: String(current.text || '') });
      } catch (error) {
        logger.warn('memory.loops_hook_failed', { key, error: String(error?.message ?? error) });
      }
    }
    conversationState?.observe?.(key, { userText: text });
    selfModel?.noteConcernAddressed?.({ query: text, key });
    const conversationStateText = conversationState?.describe?.(key, { maxChars: 1000 }) || '';
    const rawSelf = selfModel?.describe?.({ query: text, key, maxChars: 800 }) || '';
    // 身份优先（社交层）：自我复盘只作参考，与身份设定冲突时以身份为准。
    const selfModelText = rawSelf
      ? `（以下是你之前的自我复盘，只作参考；与你的身份设定冲突时，以你的身份设定为准。）\n${rawSelf}`
      : '';
    const sceneNow = character.scenes?.get?.(key);
    // Only bring up her outbound ledger when the user is actually asking
    // about a message/link. Injecting it every turn makes her randomly say
    // "I sent it" in unrelated conversations.
    const asksAboutSent = /(发过|发了什么|说的是|链接|网址|消息记录|你刚才|你自己发|没发|这个是你)/.test(text);
    const selfSentText = asksAboutSent
      ? (sceneNow?.turns || [])
        .filter((turn) => turn.role === 'assistant' && turn.text)
        .slice(-3)
        .map((turn) => `- ${turn.text}`)
        .join('\n')
      : '';
    const ownerId = String(config.allow?.private?.[0] || '');
    const socialText = socialGraph?.describe?.({
      id: current.local ? (ownerId || current.userId) : current.userId,
      name: current.senderName,
      key,
      groupLines: liveGroup?.recent?.(key) || []
    }) || '';
    if (current.kind === 'group') {
      const cooldownMs = Number(character.groupCooldownMs) || 8000;
      const lastAt = groupCooldowns.get(key) || 0;
      if (Date.now() - lastAt < cooldownMs) {
        logger.info('character.group_cooldown', { key, remainingMs: cooldownMs - (Date.now() - lastAt) });
        return;
      }
      const flood = floodGuard.admit(key, batch.length);
      if (!flood.admit) {
        logger.info('character.group_flood', { key, reason: flood.reason });
        return;
      }
    }
    if (config.mode === 'shadow' && !callModels) {
      logger.info('shadow.would_reply', {
        key,
        count: batch.length,
        text: shadowReply(batch),
        reason: 'character_shadow_no_model'
      });
      return;
    }
    const scene = character.scenes.get(key);
    const conversationSummaryText = conversationSummary?.describe?.(key) || '';
    if (conversationSummary?.maybeSummarize) {
      Promise.resolve()
        .then(() => conversationSummary.maybeSummarize({ key, turns: scene.turns, router: textRouter, facts: conversationStateText }))
        .catch(() => { /* summary is best-effort */ });
    }
    const story = storyStore?.read(key, character.card) ?? null;
    const personId = String(current.userId || current.id || '');
    const person = storyStore?.readPerson?.(key, personId, character.card) ?? null;
    const notices = buildNotices({ message: current, text, person });
    const { imageDesc, imagePending, voiceDesc, voicePending } = await readMediaContext({ current, config, visionRouter, visionLimiter, asr, asrLimiter, mind, stats, metrics, logger, key, perception: perceptionCache });
    const perceptionText = perceptionCache?.describe?.({ query: text, maxChars: 700, key }) || '';
    const slangLines = matchSlang(text, slang);
    const slangBlock = slangLines.length ? `黑话：${slangLines.join('；')}` : '';
    let groupHistory = '';
    let recentRoomText = '';
    let groupFact = '';
    const liveRoom = (liveGroup?.recent?.(key) || []).slice(-9, -1);
    if (current.kind === 'group' && liveRoom.length) {
      groupHistory = `群里的原话：\n${liveRoom.slice(-8).join('\n')}`;
    }
    if (current.kind === 'private' && liveRoom.length) {
      recentRoomText = liveRoom.slice(-8).join('\n');
    }
    if (/群里|群消息|看看群|他们刚才|刚才.*(说|聊)/.test(text)) {
      const groupIds = current.kind === 'group'
        ? [current.id]
        : (config.allow?.groups || []);
      try {
        const names = [];
        const blocks = [];
        for (const groupId of groupIds) {
          const keyOfGroup = `group:${groupId}`;
          const live = liveGroup?.recent(keyOfGroup) || [];
          const liveName = liveGroup?.name(keyOfGroup) || '';
          if (liveName) names.push(liveName);
          if (live.length) {
            blocks.push(`${liveName || groupId}：\n${live.join('\n')}`);
          } else {
            const { groupName, lines } = await readGroupHistory({ gateway, groupId });
            if (groupName) names.push(groupName);
            if (lines.length) blocks.push(`${groupName || groupId}：\n${lines.join('\n')}`);
          }
        }
        if (names.length || blocks.length) {
          if (names.length) groupFact = `事实：你在这些群里：${[...new Set(names)].join('、')}。这些群的原话你可以读。`;
          groupHistory = blocks.length
            ? `群里的原话：\n${blocks.join('\n\n')}`
            : '';
          logger.info('group.history_read', { key, groups: groupIds.length, names: names.length });
        }
      } catch (error) {
        logger.warn('group.history_failed', { key, error: String(error?.message ?? error) });
      }
    }

    const activityText = current.kind === 'private' ? (activity?.describe?.() || '') : '';
    // A bare meme/abbreviation is for understanding, not a dictionary request.
    // Only preload the article when he actually asks what it means.
    const asksMemeDefinition = /(是什么梗|什么意思|啥意思|什么梗|怎么用|解释一下)/.test(text);
    const memeText = asksMemeDefinition
      ? ((memewiki?.describe?.(text) || '') || (memewiki?.enabled ? '（梗库没查到这条：不要硬编，就说没听过或拿不准。）' : ''))
      : '';
    const { groupTool, lookAtGroups } = buildGroupTools({ current, config, liveGroup, gateway });
    const writeGate = createWriteGate({ kind: current.kind, key, permissions, logger });
    const canWriteBili = writeGate.canUse();
    const biliTools = buildBiliTools({ bilibili, canWriteBili });
    const { knowledgeTool, speakTool, permissionTool, askOwnerTool, confideTool, searchMemoryTool, runKnowledge, runSearchMemory } = buildSocialTools({ knowledge, memewiki, missLog, wikiLookup, pendingMemes, tts, mansui, permissions, current, config, logger, key, memorySearch });
    const { milestoneTool, diaryTool, readDiaryTool, momentTool, forgetTool, screenTool } = buildMemoryTools({ milestones, diary, moments, contacts, screen, current });
    const { drawTool, singTool, runDraw, runSing } = buildCreativeTools({ draw, sing, gateway, current, stats, logger, key });
    if (!story) {
      logger.warn('story.missing', { key });
      return;
    }
    const recentTurns = scene.turns.slice(-1);
    const lastUserIndex = recentTurns.map((t) => t.role).lastIndexOf('user');
    const promptTurns = recentTurns.map((turn, index) => {
      if (index !== lastUserIndex || (!imageDesc && !voiceDesc)) return turn;
      const seen = [imageDesc ? `[图片：${imageDesc}]` : '', voiceDesc ? `[语音：${voiceDesc}]` : ''].filter(Boolean).join(' ');
      return { ...turn, text: seen || turn.text };
    });
    const storyForPrompt = selectRelevantSlices(story, text);
    const wake = mind?.takeWake?.() ?? null;
    if (wake) logger.info('mind.wake_injected', { word: wake.word });
    const mindState = mind?.read?.() ?? null;
  const pendingVoice = mind?.takeVoice?.() || '';
    const pendingRead = mind?.peekPendingRead?.() ?? null;
    const wantsMemory = /之前|上次|后来|那个|还没|想完|记得|忘了|那天|以前/.test(text);
    const wantsSeen = /视频|B站|BV|看过|大肥鱼|表情|动态/.test(text);
    const permissionText = permissions?.activeText?.(key) || '';
  const globalContext = conversationLog?.format?.({ excludeKey: key, limit: 12, redactPrivate: current.kind === 'group' }) || '';
  const contactText = contacts?.describe?.(current.userId) || '';
  const momentText = moments?.text?.(3) || '';
  const diaryEntries = diary?.list?.() ?? [];
  const diaryIndexText = diaryEntries.slice(-12).map((item) => {
    const d = item.date ? String(item.date) : new Date(Number(item.at) || Date.now()).toLocaleDateString('sv-SE');
    const first = String(item.text || '').replace(/\s+/g, ' ').slice(0, 60);
    return `${d} · ${first}`;
  }).join('\n');
  const milestoneText = milestones?.recent?.(4)?.map?.((x) => x.what).join(' / ') || '';
  const memorySummaryText = current.kind === 'private' ? (memorySummary?.read?.() || '') : '';
  const now = new Date();
  const hour = now.getHours();
  const weekday = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][now.getDay()];
  const clockText = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${weekday} ${String(hour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const previousAt = Number(scene.turns[scene.turns.length - 2]?.at || scene.turns[scene.turns.length - 1]?.at || 0);
  const gapMs = Number(current.at || Date.now()) - previousAt;
  const staleGap = previousAt > 0 && gapMs > 30 * 60 * 1000;
  const previousTurns = scene.turns.slice(0, -1);
  const isolateTopic = staleGap || shouldIsolateTopic(text, previousTurns);
  // 人格层：情绪引擎（PAD 式、跨会话持续、衰减回基线）+ 六维特质（慢变量）
  let moodText = '';
  try {
    if (moodEngine) {
      const hourGap = previousAt > 0 ? Math.max(0, gapMs / 3600e3) : 0;
      moodEngine.tick(Date.now());
      moodEngine.appraise({ text: String(text || ''), hourGap });
      const mood = moodEngine.get();
      moodText = buildMoodText(mood);
      // 社交层·身体感标记：非平静时按 mood 补一句身体动作，每会话 ≤2 次
      const bodyUsed = bodyUsedByKey.get(key) || 0;
      if (moodText && bodyUsed < 2) {
        const bodyLine = pickBodyLine(mood);
        if (bodyLine) {
          moodText = `${moodText}（${bodyLine}）`;
          bodyUsedByKey.set(key, bodyUsed + 1);
        }
      }
      // 场景卡展示用：把真实情绪标签写回，不再吃恒定的"平静"
      try { character.scenes.update(key, { mood: String(mood?.label || 'calm') }); } catch { /* 展示用，失败不阻塞 */ }
    }
  } catch (error) {
    logger.warn('persona.mood_failed', { key, error: String(error?.message ?? error) });
  }
  let traitText = '';
  try {
    if (traitEngine) {
      traitEngine.tick(Date.now());
      const detected = detectAttitude(text);
      if (detected?.kind === 'jab') traitEngine.push('耐心', -0.05, 'jab');
      else if (detected?.kind === 'apology') traitEngine.push('耐心', 0.03, 'apology');
      if (/(喜欢|爱你|贴贴|抱抱|亲亲|么么|mua|好可爱|夸|厉害|牛|真棒)/i.test(text)) {
        traitEngine.push('傲娇', 0.02, 'praise');
        traitEngine.push('依恋', 0.02, 'praise');
      }
      if (/(好累|心累|emo|破防|难过|难受|委屈)/.test(text)) traitEngine.push('温柔', 0.03, 'empathy');
      traitText = buildTraitText(traitEngine.active());
    }
  } catch (error) {
    logger.warn('persona.traits_failed', { key, error: String(error?.message ?? error) });
  }
  // Wave1：关系层事件（Gottman bids/修复/资本化/重聚/冷落）+ SDT 需求评估 + 主动倾向
  let initiativeHint = '';
  try {
    if (relationshipStore) {
      const now = Date.now();
      relationshipStore.tick(now);
      const gapHours = previousAt > 0 ? gapMs / 3600e3 : 0;
      const detected = detectAttitude(text);
      if (gapHours >= 1 && gapHours < 72) relationshipStore.observe(key, { kind: 'reunion', at: now });
      else if (gapHours >= 6) relationshipStore.observe(key, { kind: 'cold', at: now });
      if (detected?.kind === 'jab') relationshipStore.observe(key, { kind: 'bid', valence: -1, at: now });
      else if (/(对不起|抱歉|我错了)/.test(text)) relationshipStore.observe(key, { kind: 'repair', at: now });
      else if (/(好消息|成了|拿到|过了|买了|中了|升职|涨工资|搞定|通过了)/.test(text)) relationshipStore.observe(key, { kind: 'capitalization', at: now });
      else relationshipStore.observe(key, { kind: 'bid', valence: 1, at: now });
    }
    needsEngine?.appraise?.(text);
    if (traitEngine && moodEngine) {
      const dims = traitEngine.get().dims ?? {};
      const lively = Number(dims['活泼']?.current ?? dims['活泼']?.baseline ?? 0.6);
      const attach = Number(dims['依恋']?.current ?? dims['依恋']?.baseline ?? 0.65);
      const mood = moodEngine.get();
      const warm = mood?.label === 'affection' || (mood?.label === 'calm' && Number(mood.valence) >= 0.3);
      const low = mood?.label === 'angry' || mood?.label === 'sad';
      if ((lively >= 0.6 || attach >= 0.8 || warm) && !low) {
        initiativeHint = (new Date().getHours() % 2 === 0)
          ? '今天想多说点，可以主动开话题、分享你想到的事，一句就好'
          : '可以主动一点：接着他的话多问一句，或者问问他最近怎么样，别只答题';
      }
    }
  } catch (error) {
    logger.warn('persona.relation_failed', { key, error: String(error?.message ?? error) });
  }
  // Wave2：延迟镜像（学对方回复节奏）+ 结构化注意（焦点切换）+ 因果模型（上一轮她的输出 vs 本轮反应）
  try {
    if (rhythmStore && previousAt > 0 && gapMs > 0 && gapMs < 10 * 60 * 1000) rhythmStore.observe(key, gapMs);
    if (metacognition && text) metacognition.noteFocus?.(String(text).slice(0, 24));
    if (causeEffect && current.kind === 'private' && moodEngine) {
      const last = lastReplyByKey.get(key);
      if (last) {
        const trimmedUser = String(text || '').trim();
        const reaction = /(哈哈|笑死|好|行|对|不错|牛|厉害|可以|谢谢|懂了|明白)/.test(trimmedUser)
          ? 'positive'
          : /(不对|不是|烦|别说了|滚|没用|傻|闭嘴)/.test(trimmedUser)
            ? 'negative'
            : /^[哦嗯啊诶]{1,3}[。！？~～\s]*$/.test(trimmedUser)
              ? 'ignored'
              : 'neutral';
        const moodAfter = (() => { try { return moodEngine.get().label; } catch { return 'calm'; } })();
        causeEffect.record({
          initiatedText: String(last.text).slice(0, 120),
          kind: 'reply',
          reaction,
          moodBefore: last.mood,
          moodAfter,
          at: Date.now()
        });
      }
    }
  } catch (error) {
    logger.warn('persona.wave2_hooks_failed', { key, error: String(error?.message ?? error) });
  }
  // P0-1（意识线·GWT-3 全局广播）：把散层合成一份"当前全局状态"，替代并列块进提示词
  const isOpening = isolateTopic || previousTurns.length === 0;
  // 顶嘴分级（社交层）：重顶撞冷处理；轻顶撞走傲娇三段式（嘴硬→在意→不承认）。
  const attitudeText = attitude
    ? (attitude.tier === 'heavy'
        ? `他刚才用重话顶了你（${attitude.note}）。你现在不想热脸贴冷屁股：可以短、可以冷、可以不理；不道歉、不解释、不哄。`
        : attitude.tier === 'light'
          ? `你现在${attitude.note}。别装没事，也别长篇解释；可以反呛一句带点玩笑，但心里其实是在意的，傲娇一点，别真生气。`
          : `你现在${attitude.note}。别装没事，也别长篇解释；可以短，可以说不高兴。不要道歉，不要抢着认错，不要把对方的话接成自己的错。`)
    : '';
  let currentStateText = '';
  try {
    const concerns = (selfModel?.hotConcerns?.({ key, limit: 2, minHeat: 0.24 }) ?? [])
      .map((item) => String(item?.text ?? '')).filter(Boolean).join('；');
    const meta = metacognition?.snapshot?.() ?? {};
    // 复盘块保鲜：超过 3 天的不确定/纠正不参与当前状态合成（与 describe 同一口径）。
    const metaFresh = Number(meta.reflectedAt) > Date.now() - 3 * 24 * 60 * 60 * 1000;
    const uncertainties = metaFresh && Array.isArray(meta.uncertainties) ? meta.uncertainties.slice(-2) : [];
    const corrections = metaFresh && Array.isArray(meta.corrections)
      ? meta.corrections
          .filter((item) => Number(item?.at || 0) > Date.now() - 7 * 24 * 60 * 60 * 1000)
          .slice(-1)
          .map((item) => String(item?.text ?? '')).filter(Boolean)
      : [];
    currentStateText = synthesizeCurrentState({
      timeText: `现在是${clockText}`,
      // 复读治理：隔时线索只在开场轮注入一次，之后不再每轮提醒"很久没见"
      gapText: isOpening && previousAt > 0 && gapMs > 60 * 1000 ? `距上次见他${durationWord(gapMs)}` : '',
      moodText,
      attitudeText,
      traitText,
      hotConcerns: concerns,
      relationText: (() => { try { return relationshipStore?.describe?.(key) ?? ''; } catch { return ''; } })(),
      needsText: (() => { try { return needsEngine?.describe?.() ?? ''; } catch { return ''; } })(),
      uncertainties,
      corrections,
      perceptionText,
      unfinishedText: mindState?.unfinished ? String(mindState.unfinished).slice(-240) : '',
      undercurrentText: mindState?.undercurrent ? String(mindState.undercurrent).slice(-300) : '',
      momentText,
      initiativeHint
    });
  } catch (error) {
    logger.warn('persona.current_state_failed', { key, error: String(error?.message ?? error) });
  }
  // 开场注入：open loops（没说完的话）+ 间隔复述台词 + 月度心理侧写
  const memoryStateDir = path.resolve('state', 'memory');
  let openingMemoryText = '';
  if (isOpening && openLoops) {
    try {
      openingMemoryText = openLoops.buildOpeningText?.({ limit: 2 }) || '';
      const linesFile = path.join(memoryStateDir, 'rehearsal-lines.json');
      if (fs.existsSync(linesFile)) {
        const doc = JSON.parse(fs.readFileSync(linesFile, 'utf8'));
        const lines = Array.isArray(doc?.lines) ? doc.lines : [];
        if (lines.length) {
          const line = lines[0];
          const lineText = String(line?.text || '').trim();
          if (lineText) {
            openingMemoryText = [openingMemoryText, `（你忽然想起：${lineText}）`].filter(Boolean).join('\n');
            try {
              const next = await rehearsal?.consume?.({ entryId: String(line.entryId || ''), lineText, now: Date.now() });
              if (next?.consumed !== false) {
                fs.writeFileSync(linesFile, JSON.stringify({ ...doc, lines: lines.slice(1) }, null, 2) + '\n', 'utf8');
              }
            } catch (error) {
              logger.warn('memory.rehearsal_consume_failed', { key, error: String(error?.message ?? error) });
            }
          }
        }
      }
    } catch (error) {
      logger.warn('memory.opening_inject_failed', { key, error: String(error?.message ?? error) });
    }
    // P0-3（意识线·内在流消费）：开场时若睡前种子与当前话题词面重叠，注入一条（消费即删）
    try {
      if (mind && typeof mind.readSeeds === 'function' && typeof mind.writeSeeds === 'function') {
        const seeds = mind.readSeeds(Date.now()) ?? [];
        const overlap = (seedText) => {
          const run = String(seedText ?? '').match(/[\u4e00-\u9fff]{2,}/g);
          if (!run) return false;
          for (const part of run) {
            for (let i = 0; i + 2 <= part.length; i += 1) {
              if (String(text || '').includes(part.slice(i, i + 2))) return true;
            }
          }
          return false;
        };
        const seed = seeds.find((item) => item?.type !== 'moodShift' && overlap(item?.text));
        if (seed) {
          openingMemoryText = [openingMemoryText, `（你睡前想过：${String(seed.text).slice(0, 60)}）`].filter(Boolean).join('\n');
          try { mind.writeSeeds(seeds.filter((item) => item !== seed)); } catch { /* 消费失败下次再试 */ }
          logger.info('mind.seed_consumed', { key, type: seed.type });
        }
      }
    } catch (error) {
      logger.warn('mind.seed_consume_failed', { key, error: String(error?.message ?? error) });
    }
  }
  let profileText = '';
  try {
    const profileFile = path.join(memoryStateDir, 'profile.json');
    if (fs.existsSync(profileFile)) {
      const doc = JSON.parse(fs.readFileSync(profileFile, 'utf8'));
      const profile = String(doc?.profile || '').trim();
      if (profile) profileText = profile;
    }
  } catch { /* 侧写缺失不阻塞 */ }
  const senseText = [`现在是${clockText}`, hour >= 23 || hour < 6 ? '现在是深夜' : hour < 9 ? '现在是清早' : hour >= 18 ? '现在是晚上' : '', current.kind === 'group' ? '这句话是当众说的' : '这句话是私下说的', imageDesc ? '他发了图' : '', voiceDesc ? '他发了语音' : '', staleGap ? '中间隔了很久，先接当前这句，不要主动续旧话题' : ''].filter(Boolean).join('，');
  const deniedText = permissions?.deniedText?.(key) || '';
  // CAG：system 只放字节级稳定的内容；随回合变化的全部进 user 备注，保证前缀命中 DeepSeek 缓存。
  const chimeNote = current.kind === 'group' && String(scene?.intent || '').includes('没点你名');
  const kindNote = current.kind === 'group'
    ? (chimeNote
        ? '你在 QQ 群里，这句没点你名，是你自己插的话：接得自然就接，接不上就 [silent]，别硬凑、别刷屏。'
        : '你在 QQ 群里，能群里问就在群里问，私事私聊。')
    : '你在 QQ 私聊里，和对方很熟。';
  const factNoteText = factNote || '';
  const permissionNoteText = permissionText ? `主人已经给的临时许可：${permissionText}` : '';
  const chatSystem = buildLeanActorSystem({
    character,
    screen,
    permissions,
    contacts,
    diary,
    milestones,
    tts,
    mansui
  });
    const historyLimit = isolateTopic ? 0 : Math.max(8, Math.min(40, Number(config.actor?.historyTurns) || 20));
    const historyWindowAt = Number(current.at || Date.now()) - 5 * 60 * 1000;
    const historyTurns = isolateTopic
      ? []
      : previousTurns
          .filter((turn) => !turn?.at || Number(turn.at) >= historyWindowAt)
          .slice(-historyLimit);
    const historyChars = Math.max(1200, Math.min(8000, Number(config.actor?.historyChars) || 3600));
    const historyLines = [];
    let historyUsed = 0;
    for (let i = historyTurns.length - 1; i >= 0; i -= 1) {
      const turn = historyTurns[i];
      const label = turn.role === 'assistant' ? '我' : '对方';
      const raw = String(turn.text || '').replace(/\s+/g, ' ').trim();
      if (!raw) continue;
      const text = raw.slice(0, turn.role === 'assistant' ? 160 : 400);
      const line = `${label}：${text}`;
      if (historyUsed + line.length > historyChars && historyLines.length > 0) break;
      historyLines.unshift(line);
      historyUsed += line.length;
    }
    const omittedHistory = historyTurns.length - historyLines.length;
    let historyText = historyLines.join('\n');
    if (omittedHistory > 0) {
      const pinned = extractPinnedFacts(historyTurns.slice(0, omittedHistory));
      historyText = [
        `（更早的 ${omittedHistory} 轮没有逐字放进上下文）`,
        pinned ? `更早聊到的具体信息：${pinned}` : '',
        historyText
      ].filter(Boolean).join('\n');
    }
    const historyCutoff = historyTurns[0]?.at || scene.turns.at(-1)?.at || Date.now();
    const olderTranscriptText = (isolateTopic || historyTurns.length === 0) ? '' : ((await transcriptRetriever?.search?.({
      key,
      query: text,
      beforeAt: historyCutoff,
      limit: 2,
      maxChars: 500
    })) || '');
    if (olderTranscriptText) logger.info('character.transcript_retrieval', { key, chars: olderTranscriptText.length });
    const { chatNotes, chatUser, chatTail } = buildChatContext({
      historyText,
      recentRoomText,
      activityText,
      memeText,
      current,
      groupFact,
      pendingRead,
      wantsSeen,
      mindState,
      wantsMemory,
      groupHistory,
      slangBlock,
      globalContext,
      contactText,
      momentText,
      diaryIndexText,
      milestoneText,
      memorySummaryText: (isolateTopic || historyTurns.length === 0) ? '' : memorySummaryText,
      deniedText,
      imageDesc,
      imagePending,
      voiceDesc,
      voicePending,
      pendingVoice,
      styleText,
      corpusText,
      socialText,
      metacognitionText,
      conversationStateText: (isolateTopic || historyTurns.length === 0) ? '' : conversationStateText,
      conversationSummaryText: (isolateTopic || historyTurns.length === 0) ? '' : conversationSummaryText,
      olderTranscriptText,
      selfModelText,
      perceptionText,
      selfSentText,
      wake,
      text,
      kindNote,
      moodText,
      attitudeText,
      traitText,
      currentStateText,
      factsText,
      factNoteText,
      permissionText: permissionNoteText,
      openingMemoryText,
      profileText
    });
    const userBudget = Math.max(2000, Number(config.actor?.maxPromptChars) || 16000);
    // The current message must never be the part that gets clipped. Trim the
    // background notes first, then append the current turn verbatim.
    const tail = chatTail || '';
    const notesBudget = Math.max(800, userBudget - tail.length - 120);
    const boundedNotes = chatNotes.length > notesBudget
      ? `${chatNotes.slice(0, notesBudget).trimEnd()}\n…`
      : chatNotes;
    const boundedUser = [boundedNotes, tail].filter(Boolean).join('\n\n');
    if (boundedUser.length !== chatUser.length) logger.info('character.prompt_clipped', { key, before: chatUser.length, after: boundedUser.length, tail: tail.length });
    const prompt = { system: chatSystem, user: boundedUser, chars: chatSystem.length + boundedUser.length };
    logger.info('character.actor_prompt', { key, chars: prompt.chars, story: true });
    logger.info('character.context_budget', {
      key,
      notes: chatNotes.length,
      user: boundedUser.length,
      history: historyText.length,
      historyTurns: historyLines.length,
      historyOmitted: omittedHistory,
      image: String(imageDesc || '').length,
      voice: String(voiceDesc || '').length,
      metacognition: String(metacognitionText || '').length
    });
    logger.info('character.actor_prompt_tail', { key, tail: prompt.user.slice(-700) });
    let reply = '';
    let provider = '';
    try {
      const biliList = Array.isArray(biliTools) ? biliTools : [];
      const biliByName = new Map(biliList.map((tool) => [tool?.function?.name, tool]));
      const groups = {
        biliSearch: ['bili_popular', 'bili_search'].map((name) => biliByName.get(name)).filter(Boolean),
        biliContent: ['bili_video_content', 'bili_comments'].map((name) => biliByName.get(name)).filter(Boolean),
        biliFeed: ['bili_dynamics', 'bili_favorites', 'bili_history'].map((name) => biliByName.get(name)).filter(Boolean),
        knowledge: knowledgeTool ? [knowledgeTool] : [],
        permission: permissionTool ? [permissionTool] : [],
        social: [askOwnerTool, confideTool, groupTool].filter(Boolean),
        memory: [forgetTool, milestoneTool, diaryTool, readDiaryTool, searchMemoryTool].filter(Boolean),
        screen: screenTool ? [screenTool] : [],
        voice: speakTool ? [speakTool] : [],
        creative: [drawTool, singTool].filter(Boolean),
        moment: momentTool ? [momentTool] : []
      };
      const actorTools = buildToolset({ biliTools, knowledgeTool, permissionTool, askOwnerTool, forgetTool, confideTool, milestoneTool, diaryTool, readDiaryTool, screenTool, momentTool, speakTool, drawTool, singTool, groupTool, searchMemoryTool });
      const toolsMode = String(process.env.ACTOR_TOOLS_MODE || config.actor?.toolsMode || 'auto').toLowerCase();
      const wants = {
        biliSearch: /(B站|bilibili|视频|热门|搜一下|搜搜|查一下|找一下)/i.test(text) && !/(BV|bilibili\.com)/i.test(text),
        biliContent: /(BV|bilibili\.com|视频链接|这条视频|这个视频)/i.test(text),
        biliFeed: /(动态|关注|收藏|历史)/.test(text),
        knowledge: /(资料|知识库|查资料|知识点)/i.test(text),
        screen: /(屏幕|桌面|看屏幕|画面)/.test(text),
        voice: /(语音|念一下|读一下|说出来|说句话|说点什么|发个语音|讲一句|念出来)/.test(text),
        memory: /(记住|忘了|回忆|日记|记一下|之前那|想不起来|还记得|记得吗|记不记得)/.test(text),
        social: /(许可|问一下主人|私聊|群里|告诉他|保密)/.test(text),
        creative: /(画一|画个|唱歌|唱一)/.test(text),
        moment: /(念头|记个瞬间)/.test(text),
        permission: /(允许|许可|能不能帮我|可以帮我)/.test(text)
      };
      const selected = Object.entries(wants).filter(([, yes]) => yes).map(([name]) => name);
      if (wants.permission && !selected.includes('social')) selected.push('social');
      const selectedTools = selected.flatMap((name) => groups[name] || []);
      const activeTools = toolsMode === 'off'
        ? []
        : toolsMode === 'full'
          ? actorTools
          : selectedTools;
      logger.info('character.toolset', {
        key,
        mode: toolsMode,
        groups: selected.join(','),
        count: activeTools.length,
        chars: JSON.stringify(activeTools).length
      });
      const generated = await generateActorReply({
        textRouter,
        prompt,
        tools: activeTools,
        execute: createToolExecutor({ lookAtGroups, runKnowledge, config, gateway, moments, milestones, current, screen, visionRouter, logger, key, diaryEntries, diary, contacts, permissions, mansui, chattts, tts, rvc, rvcLimiter, runDraw, runSing, bilibili, mind, writeGate, perception: perceptionCache, asyncVoice, runSearchMemory, moodEngine, media }),
        recent: [lastReplyByKey.get(key)?.text].filter(Boolean),
        logger
      });
      reply = generated.text;
      provider = generated.provider;
      if (reply && config.character?.selfCheck !== false) {
        reply = await reviewReplyWithSelf({
          textRouter,
          selfModel,
          draft: reply,
          query: text,
          key,
          logger
        });
      }
    } catch (error) {
      metrics?.inc('qqbot_errors_total', { area: 'model' });
      logger.error('turn.model_failed', { key, error: String(error?.message ?? error) });
      return;
    }
    if (/^\[?(silent|不回|沉默)\]?$/i.test(String(reply).trim())) {
      logger.info('turn.silent', { key });
      try { gateway.endLocalTurn?.(); } catch { /* best-effort */ }
      return;
    }
    if (!reply) {
      logger.info('turn.withheld', { key });
      if (current.dryRun) logger.info('simulate.withheld', { key });
      try { gateway.endLocalTurn?.(); } catch { /* best-effort */ }
      return;
    }
    const moodSnapshot = moodEngine
      ? (() => { try { return moodEngine.get(); } catch { return null; } })()
      : null;
    const rhythmBaselineMs = rhythmStore ? (() => { try { return delayProfile(rhythmStore.medianDelay(key)); } catch { return null; } })() : null;
    await deliverActorReply({ config, current, character, text, stickers, expressionCooldowns, logger, key, stats, metrics, startedAt, gateway, reply, interrupted, storyEditor, story, notices, enqueueEditor, personId, scene, imageDesc, voiceDesc, groupCooldowns, provider, mood: moodSnapshot, textMetrics, rhythmBaselineMs });
    // Wave2：记录她本轮发出去的话（下一轮用对方反应结算因果模型）
    if (current.kind === 'private' && causeEffect) {
      try { lastReplyByKey.set(key, { text: String(reply || '').slice(0, 160), mood: moodSnapshot?.label ?? 'calm' }); } catch { /* 快照失败不阻塞 */ }
    }
    // P0-4（意识线·写回闭环）：强烈情绪写回 mind 快照，下次醒来有连续性
    try {
      if (mind && moodEngine) {
        const mood = moodEngine.get();
        if (Math.abs(Number(mood.valence)) >= 0.45 || Number(mood.intensity) >= 0.7) {
          const sign = Number(mood.valence) >= 0 ? '+' : '';
          mind.writeSection?.('now', `心情：${mood.label}（${sign}${mood.valence}）`);
        }
      }
    } catch (error) {
      logger.warn('persona.writeback_failed', { key, error: String(error?.message ?? error) });
    }
    // Wave1：校准账本——他纠正你 → 记纠正事件；你用了确定措辞 → 记待裁决样本
    try {
      if (calibration) {
        if (/(不对|不是这样|你记错|说错|错了|搞错|别乱说)/.test(String(text || ''))) {
          calibration.recordCorrection({ text: String(text).slice(0, 200), at: Date.now() });
        }
        if (reply && /(肯定|一定|绝对|我记得|确定|就是|没错)/.test(String(reply))) {
          calibration.record({ text: String(reply).slice(0, 200), confidence: 0.7, kind: 'belief', at: Date.now() });
        }
      }
    } catch (error) {
      logger.warn('persona.calibration_failed', { key, error: String(error?.message ?? error) });
    }
    if (current.kind === 'group' && !current.dryRun && config.mode !== 'shadow') floodGuard.noteReply(key);
  };
}

/**
 * 历史压缩的兜底：从被折叠的旧轮里捞回少量“具体信息”候选。
 * 不做语义总结，只保留数字/型号/英文标识，避免旧上下文里最重要的参数彻底消失。
 */
function extractPinnedFacts(turns = []) {
  const text = turns.map((turn) => String(turn?.text || '')).join(' ');
  const found = text.match(/[A-Za-z][A-Za-z0-9_.:/-]{2,}|\d+(?:\.\d+)?\s*(?:ms|s|k|w|%|token|参数|层|维|GB|MB|分钟|小时|天)?/g) || [];
  const seen = new Set();
  const picked = [];
  for (const raw of found) {
    const value = raw.trim();
    if (!value || value.length < 2) continue;
    if (/^(?:https?|www|com|the|and|for|with|this|that)$/i.test(value)) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    picked.push(value);
    if (picked.length >= 12) break;
  }
  return picked.join(' / ');
}
