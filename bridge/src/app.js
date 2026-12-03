import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadConfig, ROOT } from './config.js';
import { createLogger } from './log.js';
import { OneBotGateway } from './gateway/onebot.js';
import { createActorRegistry } from './core/actor.js';
import { decide } from './core/policy.js';
import { createModelRouter } from './core/router.js';
import { bingSearch } from './core/websearch.js';
import { webSearch as legacyWebSearch } from './platform/web-search.js';
import { createVisionRouter } from './core/vision.js';
import { createAsr } from './core/asr.js';
import { createTts } from './core/tts.js';
import { createChatTts } from './core/chattts.js';
import { createPetEvents, attachPetEvents } from './runtime/pet-events.js';
import { createRvc } from './core/rvc.js';
import { createMansui } from './core/mansui.js';
import { createPermissions } from './core/permissions.js';
import { createConversationLog } from './core/conversation-log.js';
import { createContacts } from './core/contacts.js';
import { createStyleStore } from './character/style-store.js';
import { createExpressionCorpus } from './character/expression-corpus.js';
import { createMetacognition } from './character/metacognition.js';
import { createSelfModel } from './character/self-model.js';
import { createCorpusHarvester } from './character/corpus-harvester.js';
import { createSocialGraph } from './character/social-graph.js';
import { createMoments } from './core/moments.js';
import { createLimiter } from './core/limiter.js';
import { createDiary } from './core/diary.js';
import { createMilestones } from './core/milestones.js';
import { createMemorySummary } from './core/memory-summary.js';
import { createDraw } from './core/draw.js';
import { createSing } from './core/sing.js';
import { createKnowledge } from './core/knowledge.js';
import { createMemeWiki } from './character/memewiki.js';
import { createMissLog } from './character/misslog.js';
import { createWikiLookup } from './character/wiki-lookup.js';
import { createFacts } from './character/facts.js';
import { createPendingMemes } from './character/pending-memes.js';
import { createAsyncVoice } from './runtime/async-voice.js';
import { loadCharacterCard } from './character/actor.js';
import { createSceneStore } from './character/scene.js';
import { createConversationState } from './character/conversation-state.js';
import { createConversationSummaries } from './character/conversation-summary.js';
import { createPerceptionCache } from './runtime/perception-cache.js';
import { createTranscriptRetriever } from './runtime/transcript-retrieval.js';
import { createMemoryStore } from './memory/store.js';
import { createMemorySearch } from './memory/search.js';
import { createMemoryWriter } from './memory/writer.js';
import { createOpenLoops } from './memory/open-loops.js';
import { createRehearsal } from './memory/rehearsal.js';
import { createMemoryCommands } from './memory/commands.js';
import { createOllamaEmbedder } from './memory/embed.js';
import { createMoodEngine } from './persona/mood.js';
import { createAttitudeStore } from './persona/attitude.js';
import { createTraitEngine } from './persona/traits.js';
import { createTextMetrics } from './core/text-stats.js';
import { createRelationshipStore } from './persona/relationship.js';
import { createNeedsEngine } from './persona/needs.js';
import { createCalibration } from './character/calibration.js';
import { createRhythmStore } from './runtime/rhythm.js';
import { createCauseEffect } from './character/cause-effect.js';
import { createDirector } from './character/director.js';
import { createTaskInbox } from './character/tasks.js';
import { createTaskExecutor } from './character/executor.js';
import { loadStickers } from './character/expression.js';
import { loadSlang } from './character/slang.js';
import { createSlangObserver } from './character/slang-observer.js';
import { createBilibili } from './platform/bilibili.js';
import { createAutonomy } from './autonomy/engine.js';
import { createStoryStore } from './story/store.js';
import { createStoryEditor } from './story/editor.js';
import { createStoryAgency } from './story/agency.js';
import { createActorTurn } from './runtime/actor-turn.js';
import { createPanelHandler } from './http/routes.js';
import { createCapabilities } from './runtime/capabilities.js';
import { createMetrics } from './runtime/metrics.js';
import { createLiveGroup } from './runtime/live-group.js';
import { createActivity } from './runtime/activity.js';
import { createWorldObserver } from './runtime/world-observer.js';
import { createLocalChat } from './runtime/local-chat.js';
import { createMediaLibrary } from './core/media-library.js';
import { createLocalHistory } from './core/local-history.js';
import { createDailyDiary } from './core/daily-diary.js';
import { createScreen } from './core/screen.js';
import { createRoomServer } from './room/server.js';
import { createRoomAI } from './room/ai.js';
import { acquireRuntimeLock } from './runtime/lock.js';
import { ignoreError } from './runtime/safe.js';
import { createMindStore } from './mind/store.js';
import { createDaydream } from './mind/daydream.js';

const V1_ROOT = path.join(ROOT, '..', 'qq-bridge');
const FFMPEG = process.env.FFMPEG_PATH || (fs.existsSync(path.join(V1_ROOT, 'tools', 'ffmpeg', 'ffmpeg.exe')) ? path.join(V1_ROOT, 'tools', 'ffmpeg', 'ffmpeg.exe') : path.join(ROOT, 'tools', 'ffmpeg', 'ffmpeg.exe'));
const TTS_SCRIPT = process.env.TTS_SCRIPT || (fs.existsSync(path.join(ROOT, 'servers', 'edge-tts', 'tts-edge.mjs')) ? path.join(ROOT, 'servers', 'edge-tts', 'tts-edge.mjs') : path.join(V1_ROOT, 'src', 'tts-edge.mjs'));

function parseArgs(argv) {
  const args = { shadow: false, configPath: path.join(ROOT, 'config.json') };

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--shadow') args.shadow = true;
    else if (argv[i] === '--config' && argv[i + 1]) {
      args.configPath = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return args;
}


export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const { config, configPath } = loadConfig({ configPath: args.configPath });
  if (args.shadow) config.mode = 'shadow';
  const logger = createLogger({ dir: path.join(ROOT, 'state', 'logs'), level: 'info' });
  const runtimeLock = acquireRuntimeLock({ file: path.join(ROOT, 'state', 'runtime.lock'), logger });
  if (!runtimeLock.ok) return { skipped: true, reason: 'already-running' };
  const lockHeartbeat = setInterval(() => runtimeLock.heartbeat?.(), 30_000);
  lockHeartbeat.unref?.();
  const shutdownTokenFile = path.join(ROOT, 'state', 'shutdown.token');
  let shutdownToken = '';
  try { shutdownToken = fs.readFileSync(shutdownTokenFile, 'utf8').trim(); } catch (error) { logger.warn('shutdown_token.read_failed', { error: String(error?.message ?? error) }); }
  if (!shutdownToken) {
    shutdownToken = randomUUID();
    fs.mkdirSync(path.dirname(shutdownTokenFile), { recursive: true });
    fs.writeFileSync(shutdownTokenFile, shutdownToken, 'utf8');
  }
  const gateway = new OneBotGateway({ ...config.gateway, logger });
  const activeModelId = String(config.models?.active || '');
  const textProviders = [...(config.models?.text || [])]
    .map((provider) => ({ ...provider, reasoningEffort: config.models?.effort || '' }))
    .sort((a, b) => {
    if (a.id === activeModelId) return -1;
    if (b.id === activeModelId) return 1;
    return 0;
  });
  const textRouter = createModelRouter({
    providers: textProviders,
    logger,
    contextLimits: {
      maxInputChars: Number(config.actor?.context?.maxInputChars) || 24000,
      maxToolResultChars: Number(config.actor?.context?.maxToolResultChars) || 4000,
      maxTotalToolResultChars: Number(config.actor?.context?.maxTotalToolResultChars) || 8000
    }
  });
  const visionLimiter = createLimiter({ limit: 1 });
  const asrLimiter = createLimiter({ limit: 1 });
  const rvcLimiter = createLimiter({ limit: 1 });
  const visionRouter = createVisionRouter({
    providers: config.vision?.providers ?? [],
    ffmpegPath: FFMPEG,
    cacheFile: path.join(ROOT, 'state', 'cache', 'vision.json'),
    logger
  });
  visionRouter?.warmup?.().catch(() => {});
  const asr = config.asr?.enabled !== false
    ? createAsr({
      url: config.asr?.url || 'http://127.0.0.1:3199',
      ffmpegPath: config.asr?.ffmpegPath || FFMPEG,
      timeoutMs: Number(config.asr?.timeoutMs) || 30000,
      cacheFile: path.join(ROOT, 'state', 'cache', 'asr.json'),
      vad: config.asr?.vad !== false,
      logger
    })
    : null;
  const tts = config.tts?.enabled
    ? createTts({
      scriptPath: config.tts.scriptPath || TTS_SCRIPT,
      voice: config.tts.voice || 'zh-CN-XiaoyiNeural',
      rate: config.tts.rate || '-4%',
      pitch: config.tts.pitch || '+0Hz',
      style: config.tts.style || '',
      outDir: config.tts.outDir || path.join(ROOT, 'state', 'voice'),
      timeoutMs: Number(config.tts.timeoutMs) || 30000,
      logger
    })
    : null;
  const chattts = config.chattts?.enabled && config.chattts.pythonPath && config.chattts.scriptPath
    ? createChatTts({
        url: config.chattts.url || 'http://127.0.0.1:9882/tts',
        pythonPath: config.chattts.pythonPath,
        scriptPath: config.chattts.scriptPath,
        cwd: config.chattts.cwd || '',
        outDir: config.chattts.outDir || path.join(ROOT, 'state', 'voice'),
        idleMs: Number(config.chattts.idleMs) || 1800000,
        startTimeoutMs: Number(config.chattts.startTimeoutMs) || 120000,
        autoStart: config.chattts.autoStart !== false,
        logger
      })
    : null;
  const mansui = config.mansui?.enabled && config.mansui.pythonPath && config.mansui.scriptPath
    ? createMansui({
        url: config.mansui.url,
        refAudio: config.mansui.refAudio,
        promptText: config.mansui.promptText,
        promptLang: config.mansui.promptLang,
        outDir: config.mansui.outDir || path.join(ROOT, 'state', 'voice'),
        idleMs: Number(config.mansui.idleMs) || 1800000,
        logger
      })
    : null;
  const rvc = config.rvc?.enabled && config.rvc.scriptPath && config.rvc.pythonPath
    ? createRvc({
        scriptPath: config.rvc.scriptPath,
        pythonPath: config.rvc.pythonPath,
        model: config.rvc.model,
        device: config.rvc.device || 'cpu',
        url: config.rvc.url || '',
        outDir: config.rvc.outDir || path.join(ROOT, 'state', 'voice'),
        logger
      })
    : null;
  const draw = config.draw?.enabled !== false
    ? createDraw({
      pythonPath: config.draw?.pythonPath || '',
      outDir: config.draw?.outDir || path.join(ROOT, 'state', 'draw'),
      logger
    })
    : null;
  const sing = config.sing?.enabled !== false
    ? createSing({
      voice: config.tts?.voice || 'zh-CN-XiaoyiNeural',
      ttsScript: config.tts?.scriptPath || TTS_SCRIPT,
      outDir: config.sing?.outDir || path.join(ROOT, 'state', 'sing'),
      logger
    })
    : null;

  const knowledge = config.knowledge?.enabled
    ? createKnowledge({ dbPath: config.knowledge.dbPath, topK: config.knowledge.topK, logger })
    : null;
  const memewiki = createMemeWiki({
    file: path.join(ROOT, 'state', 'memewiki', 'memes.db'),
    logger
  });
  const missLog = createMissLog({ file: path.join(ROOT, 'state', 'misslog', 'misses.db'), logger });
  const wikiLookup = createWikiLookup({ wikis: config.games?.wikis || [], logger });
  const facts = createFacts({ file: config.character?.factsFile || path.join(ROOT, 'state', 'facts.json'), logger });
  const pendingMemes = createPendingMemes({ file: path.join(ROOT, 'state', 'memewiki', 'pending-memes.json'), logger });
  // 人格层：持久化情绪引擎（PAD 式、跨会话衰减）+ 态度层 + 六维特质（慢变量）
  const personaDir = path.join(ROOT, 'state', 'persona');
  const traitEngine = createTraitEngine({ file: path.join(personaDir, 'traits.json'), logger });
  const moodEngine = createMoodEngine({
    file: path.join(personaDir, 'mood.json'),
    logger,
    // P0-3（ALMA 式接线）：六维特质基线调制情绪的诱发与恢复速度
    getTraits: () => {
      try { return traitEngine.get(); } catch { return null; }
    }
  });
  const attitudeStore = createAttitudeStore({ file: path.join(personaDir, 'attitude.json'), logger });
  // 文字输出统计器（P0-1）：每轮回复滚动聚合，供自测报告与调参
  const textMetrics = createTextMetrics({ file: path.join(ROOT, 'state', 'text-metrics.json'), logger });
  // Wave1：关系层（per-contact 账本）+ SDT 需求层 + 元认知校准账本
  const relationshipStore = createRelationshipStore({ file: path.join(personaDir, 'relationship.json'), logger });
  const needsEngine = createNeedsEngine({ file: path.join(personaDir, 'needs.json'), logger });
  const calibration = createCalibration({ file: path.join(ROOT, 'state', 'metacognition', 'calibration.json'), logger });
  // Wave2：延迟镜像画像 + 输出-输入因果模型
  const rhythmStore = createRhythmStore({ file: path.join(personaDir, 'rhythm.json'), logger });
  const causeEffect = createCauseEffect({ file: path.join(ROOT, 'state', 'metacognition', 'cause-effect.json'), logger });
  // 记忆中枢：统一 SQLite 记忆库 + 加权检索（CAG/情绪偏置/检索即强化）
  const memoryEmbedder = createOllamaEmbedder({
    url: config.retrieval?.embedUrl || 'http://127.0.0.1:11434',
    model: config.retrieval?.embedModel || 'bge-m3',
    // bge-m3 冷加载可能超过 6s，嵌入调用给足时间，失败降级不阻塞
    timeoutMs: 45000,
    logger
  });
  const memoryStore = createMemoryStore({
    file: path.join(ROOT, 'state', 'memory', 'memory.db'),
    logger,
    embedFn: memoryEmbedder.embed
  });
  const memorySearch = createMemorySearch({
    store: memoryStore,
    embedFn: memoryEmbedder.embed,
    getMood: () => {
      try {
        // 人格情绪引擎：持续性情绪替代瞬时表情反应，检索的情绪偏置才有意义
        const m = moodEngine.get();
        if (!m) return null;
        if (m.label === 'calm' && Number(m.intensity || 0) < 0.3) return null;
        return { emotion: String(m.label), intensity: Number(m.intensity) || 0 };
      } catch { return null; }
    },
    // P0-5（Conway 工作自我引导检索）：六维特质基线偏置检索权重
    getTraits: () => {
      try { return traitEngine.get(); } catch { return null; }
    },
    logger
  });
  const memoryWriter = createMemoryWriter({ store: memoryStore, embedFn: memoryEmbedder.embed, textRouter, logger });
  const openLoops = createOpenLoops({ store: memoryStore, logger });
  const rehearsal = createRehearsal({ store: memoryStore, logger });
  const memoryCommands = createMemoryCommands({ store: memoryStore, writer: memoryWriter, logger });
  // 一次性迁移旧记忆文件进库（幂等：meta.migratedAt；嵌入失败不阻断）
  Promise.resolve()
    .then(() => memoryStore.migrateLegacy({
      factsFile: config.character?.factsFile || path.join(ROOT, 'state', 'facts.json'),
      diaryFile: path.join(ROOT, 'state', 'diary.json'),
      momentsFile: path.join(ROOT, 'state', 'moments.json'),
      milestonesFile: path.join(ROOT, 'state', 'milestones.json')
    }))
    .then((result) => logger.info('memory.migrated', result || {}))
    .then(() => backfillMemoryEmbeddings(1))
    .catch((error) => logger.warn('memory.migrate_failed', { error: String(error?.message ?? error) }));

  // 迁移/冷启动时嵌入可能因 Ollama 冷加载超时留空：补跑 3 次，间隔 60s
  async function backfillMemoryEmbeddings(attempt = 1) {
    const missing = memoryStore.all({ state: 'active', limit: 500 }).filter((entry) => !entry?.embedding);
    if (!missing.length) return;
    try {
      const vectors = await memoryEmbedder.embed(missing.map((entry) => entry.text));
      let filled = 0;
      for (let i = 0; i < missing.length; i += 1) {
        if (Array.isArray(vectors[i]) && vectors[i].length) {
          memoryStore.update(missing[i].id, { embedding: vectors[i] });
          filled += 1;
        }
      }
      logger.info('memory.embed_backfill', { attempt, missing: missing.length, filled });
    } catch (error) {
      logger.warn('memory.embed_backfill_failed', { attempt, error: String(error?.message ?? error) });
    }
    if (attempt < 3) setTimeout(() => { backfillMemoryEmbeddings(attempt + 1).catch(() => {}); }, 60_000).unref?.();
  }
  async function webSearchCompat(query, { limit = 5 } = {}) {
    const provider = String(config.webSearch?.provider || 'auto');
    const key = process.env.DEEPSEEK_API_KEY || (config.models?.text ?? []).find((item) => item.apiKey)?.apiKey || '';
    try {
      const result = await legacyWebSearch(query, {
        config: {
          provider,
          maxResults: Number(limit) || Number(config.webSearch?.maxResults) || 6,
          apiKey: key,
          baseURL: config.webSearch?.baseURL,
          timeoutMs: Number(config.webSearch?.timeoutMs) || 15000
        }
      });
      logger.info('websearch.result', { provider: result.provider, fallback: result.fallbackFrom || '', count: result.results?.length || 0 });
      return result.results || [];
    } catch (error) {
      logger.warn('websearch.failed', { provider, error: String(error?.message ?? error) });
      throw error;
    }
  }
  const tasks = createTaskInbox({ file: config.character?.taskFile, logger });
  const taskExecutor = createTaskExecutor({
    tasks,
    textRouter,
    search: webSearchCompat,
    logger,
    outDir: path.join(ROOT, 'state', 'tasks', 'results'),
    onResult: async (task) => {
      if (!task || task.status !== 'done' || !task.result) return;
      if (config.mode !== 'live' || !connected) return;
      const [kind, id] = String(task.key || '').split(':');
      if (!['private', 'group'].includes(kind) || !id) return;
      await gateway.sendText(kind, id, String(task.result));
      logger.info('task.sent', { id: task.id, kind });
    }
  });
  const stickers = loadStickers(config.character?.expression?.stickersFile);
  const expressionCooldowns = new Map();
  const slang = loadSlang(config.character?.slangFile, config.knowledge?.dbPath);
  const slangObserver = createSlangObserver({
    file: config.character?.slangFile,
    dbPath: config.knowledge?.dbPath,
    entries: slang,
    textRouter,
    vision: visionRouter,
    config: { ...(config.slangObserver || {}), allowedGroups: config.allow?.groups || [] },
    logger
  });
  slangObserver.start();
  const petEvents = createPetEvents({ logger, file: path.join(ROOT, 'state', 'pet-events.seq') });
  attachPetEvents(petEvents);
  const bilibili = config.bilibili?.enabled ? createBilibili({ file: config.bilibili.cookieFile, logger }) : null;
  const autonomy = createAutonomy({
    config: { ...(config.autonomy ?? {}), owner: config.autonomy?.owner || config.allow.private?.[0] || '' },
    bili: bilibili,
    gateway,
    logger,
    stateFile: config.autonomy?.stateFile,
    textRouter,
    getCharacter: () => character,
    getCorpus: () => expressionCorpus,
    getStyle: () => styleStore,
    getSelfModel: () => selfModel,
    getActivity: () => activity,
    // 记忆连续性素材：近期、较重要、且不是刚聊过的记忆条目。
    getMemoryItem: async () => {
      try {
        const rows = memoryStore?.list?.({ stage: 'active', limit: 60 }) || [];
        const now = Date.now();
        const candidates = rows
          .filter((r) => r && r.text && (Number(r.importance || 1) >= 1.5 || Number(r.strength || 1) >= 1.5))
          .filter((r) => now - Number(r.at || 0) > 60 * 60 * 1000 && now - Number(r.at || 0) < 30 * 24 * 60 * 60 * 1000)
          .sort((a, b) => Number(b.at || 0) - Number(a.at || 0));
        const pick = candidates[0];
        return pick ? { text: String(pick.text).slice(0, 160), at: Number(pick.at) } : null;
      } catch { return null; }
    },
    onSent: ({ owner, text }) => {
      // Autonomy bypasses the normal actor turn. Record it as an assistant
      // turn or she will deny having sent it in the next conversation.
      character?.director?.recordReply(`private:${owner}`, text);
      try { conversationLog?.add?.({ key: `private:${owner}`, kind: 'private', id: owner, sender: '鱼鱼', text, at: Date.now() }); } catch { /* best-effort */ }
      // 桌宠事件：自主消息 = notify（钉住气泡）。
      try { petEvents.emit('notify', { text: String(text || ''), pinned: true }); } catch { /* best-effort */ }
    }
  });
  autonomy.start();
  let character = null;
  if (config.character?.enabled) {
    try {
      const card = loadCharacterCard(config.character.cardFile);
      const scenes = createSceneStore({
        file: config.character.sceneFile,
        logger,
        maxTurns: Math.max(20, Math.min(400, Number(config.character.sceneTurns) || 200)),
        transcriptDir: config.character.transcriptDir || path.join(ROOT, 'state', 'transcripts')
      });
      character = {
        card,
        cardFile: config.character.cardFile,
        scenes,
        director: createDirector({ sceneStore: scenes, privateOnly: config.character.privateOnly !== false, groupTrigger: config.role?.groupTrigger || 'mention', aliases: config.role?.aliases || [], groupMode: config.role?.groupMode || null, groupPolicy: config.role?.groupPolicy || {}, logger }),
        maxChars: Number(config.character.maxChars) || 2500,
        groupCooldownMs: Number(config.character.groupCooldownMs) || 8000
      };
    } catch (error) {
      logger.error('character.init_failed', { error: String(error?.message ?? error) });
    }
  }
  const metacognition = createMetacognition({ file: path.join(ROOT, 'state', 'metacognition.json'), logger });
  const selfModel = createSelfModel({ file: path.join(ROOT, 'state', 'self-model.json'), logger });
  const reflectOwner = String(config.allow?.private?.[0] || '');
  let reflectTimer = null;
  let idleTimer = null;
  let lastReflectAt = 0;
  let reflectDay = '';
  let reflectCount = 0;
  async function doReflection(reason, force = false) {
    if (!character || !metacognition || !reflectOwner) return null;
    const now = Date.now();
    const day = new Date().toLocaleDateString('sv-SE');
    if (day !== reflectDay) { reflectDay = day; reflectCount = 0; }
    if (!force && (reflectCount >= 2 || now - lastReflectAt < 20 * 60 * 1000)) return null;
    // 本地桌面频道与 QQ 私聊是同一个人：两边最近的对话合并起来复盘，
    // 否则只聊桌面时 selfView 会一直停留在 QQ 时代的旧心境里。
    const merged = [];
    for (const sceneKey of [`private:${reflectOwner}`, 'private:local']) {
      for (const turn of character.scenes?.get?.(sceneKey)?.turns || []) {
        merged.push({ ...turn, _key: sceneKey });
      }
    }
    merged.sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
    const turns = merged.slice(-16);
    if (turns.length < 2) return null;
    lastReflectAt = now;
    reflectCount += 1;
    const lines = await metacognition.reflect({ textRouter, turns, card: character.card, logger });
    const latestKey = String(turns[turns.length - 1]?._key || `private:${reflectOwner}`);
    selfModel?.ingestReflection?.(lines || [], latestKey);
    logger.info('metacognition.digest', { reason, lines: lines?.length || 0, key: latestKey });
    return lines;
  }
  function scheduleReflection(reason, delayMs = 90_000) {
    if (reflectTimer) return;
    reflectTimer = setTimeout(() => {
      reflectTimer = null;
      doReflection(reason).catch((error) => logger.warn('metacognition.digest_failed', { error: String(error?.message ?? error) }));
    }, Math.max(1000, delayMs));
    reflectTimer.unref?.();
  }
  metacognition.onCorrection = () => scheduleReflection('correction', 60_000);
  metacognition.onActivity = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => scheduleReflection('idle', 0), 30 * 60 * 1000);
    idleTimer.unref?.();
  };
  let lastVideoCommentAt = 0;
  async function videoComment(faceText) {
    if (!character || !reflectOwner) return '';
    const now = Date.now();
    if (now - lastVideoCommentAt < 8000) return '';
    const scene = character.scenes?.get?.(`private:${reflectOwner}`);
    const recent = (scene?.turns || []).slice(-4).map((t) => `${t.role === 'assistant' ? '你' : '他'}：${String(t.text || '').slice(0, 160)}`).join('\n');
    const week = ['日', '一', '二', '三', '四', '五', '六'][new Date().getDay()];
    const clock = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const system = [
      `你是${character.card?.name || '鱼鱼'}，正在和主人打视频。`,
      String(character.card?.identity || '').slice(0, 400),
      '你刚看到他的样子，用一句很短的话回应他。',
      '可以笑他、关心、嘴硬、吐槽，别描述画面，别解释你在观察，别客服腔。',
      '只写会从你嘴里说出去的那一句。'
    ].filter(Boolean).join('\n');
    const user = `现在是 ${clock}，周${week}。你看到：${faceText}。\n刚才：\n${recent || '刚开始视频'}\n说一句。`;
    try {
      const generated = await textRouter.generate({ system, user, maxTokens: 240, temperature: 0.8 });
      const text = String(generated?.text || '').trim().split('\n')[0].slice(0, 80);
      if (!text) return '';
      lastVideoCommentAt = now;
      try { character.director.recordReply(`private:${reflectOwner}`, text); } catch { /* best-effort */ }
      logger.info('video.comment', { chars: text.length });
      return text;
    } catch (error) {
      logger.warn('video.comment_failed', { error: String(error?.message ?? error) });
      return '';
    }
  }
  const storyStore = config.story?.enabled ? createStoryStore({ root: config.story.dir, logger }) : null;
  const storyEditor = storyStore && config.story?.editor?.enabled !== false
    ? createStoryEditor({ store: storyStore, textRouter, logger })
    : null;
  const storyAgency = storyStore && config.story?.agency?.enabled
    ? createStoryAgency({
      store: storyStore,
      gateway,
      textRouter,
      card: character?.card,
      getScene: (key) => character?.scenes?.get(key) ?? { turns: [] },
      logger,
      config: config.story.agency,
      stateFile: config.story.agency.stateFile
    })
    : null;
  storyAgency?.start();
  const capabilities = createCapabilities({
    config,
    gateway,
    asr,
    tts,
    textRouter,
    visionProviders: config.vision?.providers ?? [],
    bilibili,
    storyStore,
    character
  });
  const callModels = config.mode === 'live' || config.shadow?.callModels === true;
  const startedAt = Date.now();
  let connected = false;
  const groupCooldowns = new Map();
  const inboundSeq = new Map();
  const liveGroup = createLiveGroup({
    file: path.join(ROOT, 'state', 'live-rooms.json'),
    logger
  });
  const activity = createActivity({
    file: path.join(ROOT, 'state', 'activity.json'),
    logger
  });
  activity.start();
  activity.setOnChange((next, previous) => autonomy.onActivity?.(next, previous));

  const stats = { sent: 0, imageCount: 0 };
  // CPS 会话统计（小冰口径）：同一 key 距上一条消息 >2 小时视为上一会话结束。
  const sessionByKey = new Map();
  const metrics = createMetrics();
  const mind = createMindStore({ root: path.join(ROOT, 'state', 'mind'), character, logger });
  const session = mind.beginSession();
  logger.info('mind.session', { woke: Boolean(session.wake), gap: session.gap });
  const heartbeat = setInterval(() => { try { mind.heartbeat(); } catch { /* best-effort */ } }, 60 * 1000);
  heartbeat.unref?.();
  const conversationLog = createConversationLog({ limit: 80 });
  const contacts = createContacts({ file: path.join(ROOT, 'state', 'contacts.json'), logger });
  const styleStore = createStyleStore({ file: path.join(ROOT, 'state', 'style-profiles.json'), logger });
  async function lookupExpression(text) {
    const term = (String(text ?? '').match(/[A-Za-z][A-Za-z0-9_+.-]{1,}/) || [''])[0];
    if (!term) return null;
    try {
      const hits = await webSearchCompat(`${term} 意思 梗 用法`, { limit: 3 });
      if (!hits.length) return null;
      return {
        term,
        source: hits.map((x) => x.url).filter(Boolean).join(' '),
        meaning: hits.map((x) => x.snippet).filter(Boolean).slice(0, 2).join(' / ').slice(0, 180)
      };
    } catch {
      return null;
    }
  }
  const expressionCorpus = createExpressionCorpus({ file: path.join(ROOT, 'state', 'expressions.json'), limit: 2000, logger, lookup: lookupExpression });
  const socialGraph = createSocialGraph({
    file: path.join(ROOT, 'state', 'social.json'),
    logger,
    ownerId: config.allow?.private?.[0] || '',
    otherBots: config.role?.otherBots || []
  });
  try {
    const seen = mind.read()?.seen;
    if (seen) expressionCorpus.observe({ text: seen, source: 'bilibili', platform: 'bilibili' });
  } catch { /* best-effort */ }
  if (bilibili?.comments) {
    (async () => {
      try {
        const reads = mind.read()?.reads ?? [];
        const bvids = [...new Set(reads.map((item) => item?.bvid).filter(Boolean))].slice(0, 3);
        for (const bvid of bvids) {
          try {
            const result = await bilibili.comments(bvid, 10);
            expressionCorpus.observeMany((result?.list ?? []).map((item) => ({
              text: item.text,
              source: 'bilibili-comment',
              platform: 'bilibili'
            })));
          } catch { /* best-effort */ }
        }
        logger.info('expressions.bilibili_seeded', { videos: bvids.length });
      } catch { /* best-effort */ }
    })();
  }
  const corpusHarvester = createCorpusHarvester({
    bilibili,
    corpus: expressionCorpus,
    config: config.styleLearning || {},
    logger
  });
  corpusHarvester.start();
  const moments = createMoments({ file: path.join(ROOT, 'state', 'moments.json'), logger });
  const diary = createDiary({ file: path.join(ROOT, 'state', 'diary.json'), logger });
  const milestones = createMilestones({ file: path.join(ROOT, 'state', 'milestones.json'), logger });
  const memorySummary = createMemorySummary({
    file: path.join(ROOT, 'state', 'memory-summary.md'),
    metaFile: path.join(ROOT, 'state', 'memory-summary.meta.json'),
    textRouter, diary, milestones, contacts, logger
  });
  memorySummary.refresh({ force: false }).catch(() => {});
  const summaryTimer = setInterval(() => memorySummary.refresh().catch(() => {}), 6 * 60 * 60 * 1000);
  summaryTimer.unref?.();
  gateway.on('sent', ({ kind, id, segments }) => {
    const text = (Array.isArray(segments) ? segments : []).filter((x) => x?.type === 'text').map((x) => String(x?.data?.text ?? '')).join(' ').trim();
    if (text) conversationLog.add({ key: `${kind}:${id}`, kind, id: String(id), sender: '我', text, at: Date.now() });
  });
  const permissions = createPermissions({
    file: path.join(ROOT, 'state', 'permissions.json'),
    logger
  });
  const daydream = createDaydream({ mind, textRouter, storyStore, character, gateway, permissions, config, liveGroup, logger });
  daydream.start();
  const screen = createScreen({
    root: path.join(ROOT, 'state'),
    scriptPath: path.join(ROOT, 'scripts', 'capture-screen.ps1'),
    powershell: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    logger
  });
  const conversationState = createConversationState({
    file: path.join(ROOT, 'state', 'conversation-state.json'),
    logger
  });
  const conversationSummary = createConversationSummaries({
    file: path.join(ROOT, 'state', 'conversation-summary.json'),
    logger,
    minTurns: Number(config.character?.summary?.minTurns) || 12,
    maxNewTurns: Number(config.character?.summary?.maxNewTurns) || 40,
    maxChars: Number(config.character?.summary?.maxChars) || 240
  });
  const perceptionCache = createPerceptionCache({
    file: path.join(ROOT, 'state', 'perception.json'),
    logger,
    ttlMs: Number(config.perception?.ttlMs) || 30 * 60 * 1000,
    maxEntries: Number(config.perception?.maxEntries) || 30,
    maxSummaryChars: Number(config.perception?.maxSummaryChars) || 1200,
    maxFullChars: Number(config.perception?.maxFullChars) || 12000
  });
  const transcriptRetriever = createTranscriptRetriever({
    dir: config.character.transcriptDir || path.join(ROOT, 'state', 'transcripts'),
    logger,
    embedding: config.retrieval?.embedding !== false,
    embedUrl: config.retrieval?.embedUrl || 'http://127.0.0.1:11434',
    embedModel: config.retrieval?.embedModel || 'bge-m3',
    timeoutMs: Number(config.retrieval?.timeoutMs) || 6000,
    maxEmbedEntries: Number(config.retrieval?.maxEmbedEntries) || 240
  });
  const mediaLibrary = createMediaLibrary({ root: path.join(ROOT, 'state', 'media'), logger });
  const localHistory = createLocalHistory({ file: path.join(ROOT, 'state', 'local-history.json'), logger });
  const asyncVoice = createAsyncVoice({ gateway, chattts, mansui, tts, rvc, rvcLimiter, media: mediaLibrary, localHistory, logger });
  const actorTurn = createActorTurn({
    config,
    character,
    conversationState,
    conversationSummary,
    perceptionCache,
    transcriptRetriever,
    selfModel,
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
    media: mediaLibrary,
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
  });

  const worldObserver = storyStore ? createWorldObserver({
    config: config.world ?? {},
    storyStore,
    liveGroup,
    gateway,
    bilibili,
    textRouter,
    character,
    logger
  }) : null;
  worldObserver?.start();

  const actors = createActorRegistry({
    coalesceMs: config.actor.coalesceMs,
    maxQueue: config.actor.maxQueue,
    logger,
    onTurn: actorTurn
  });
  let slangBackfillStarted = false;
  async function backfillSlang() {
    const groups = (config.allow?.groups || []).map(String);
    const markerFile = path.join(ROOT, 'state', 'slang-backfill.json');
    let marks = {};
    try { marks = JSON.parse(fs.readFileSync(markerFile, 'utf8')); } catch (error) { logger.warn('slang.marker_read_failed', { error: String(error?.message ?? error) }); }
    const now = Date.now();
    let changed = false;
    for (const groupId of groups) {
      if (now - Number(marks[groupId] || 0) < 6 * 60 * 60 * 1000) continue;
      try {
        const result = await gateway.getGroupHistory({ groupId, count: 30 });
        const messages = result?.data?.messages || result?.messages || [];
        for (const raw of messages) {
          try {
            slangObserver.observe(gateway.normalize(raw));
          } catch (error) {
            logger.warn('slang.observe_failed', { error: String(error?.message ?? error) });
          }
        }
        marks[groupId] = now;
        changed = true;
        logger.info('slang.backfilled', { groupId, count: messages.length });
      await slangObserver.flush();
      } catch (error) {
        logger.warn('slang.backfill_failed', { groupId, error: String(error?.message ?? error) });
      }
    }
    if (changed) {
      try {
        fs.mkdirSync(path.dirname(markerFile), { recursive: true });
        fs.writeFileSync(markerFile, JSON.stringify(marks, null, 2), 'utf8');
      } catch (error) {
        logger.warn('slang.marker_write_failed', { error: String(error?.message ?? error) });
      }
    }
  }
  gateway.on('ready', (login) => {
    connected = true;
    logger.info('gateway.ready', { id: login.id, nickname: login.nickname, selfId: gateway.selfId });
    if (!slangBackfillStarted) {
      slangBackfillStarted = true;
      setTimeout(() => { backfillSlang().catch(() => {}); }, 1500);
    }
  });
  gateway.on('status', ({ connected: up }) => {
    connected = Boolean(up);
    if (up) backfillSlang().catch((error) => logger.warn('slang.backfill_failed', { error: String(error?.message ?? error) }));
  });

  async function interpretPermissionReply(text, key = '') {
    const pending = permissions.candidates(key);
    if (!pending.length || !String(text || '').trim()) return;
    try {
      const list = pending.map((x) => `${x.id}｜${x.what}｜${x.why || '没解释'}`).join('\n');
      const who = key.startsWith('group:') ? '群友' : '主人';
      const answer = await textRouter.generate({
        system: `你在判断${who}对一条权限请求的回复。口语可能很随意：行、给、可以、批了、拿去、随你、没问题都算同意；不行、算了、不给、想得美、滚都算拒绝；闲聊、追问、普通聊天、没明确表态算 none。还要听范围和时间：再加20分钟 addMinutes=20；减少/缩短20分钟 addMinutes=-20；改成10分钟 setMinutes=10；不要私聊/私聊不行 exclude=["private"]；不要群聊/群里不行 exclude=["group"]；默认都开 exclude=[]。只输出 JSON：{"decision":"approve|deny|none","id":"编号","addMinutes":0,"setMinutes":0,"exclude":[]}。不确定就 none。`,
        user: `待批/已给：\n${list}\n\n${who}说：${text}`,
        maxTokens: 600,
        temperature: 0
      });
      const match = String(answer?.text || '').match(/\{[\s\S]*\}/);
      if (!match) return;
      const parsed = JSON.parse(match[0]);
      if (parsed.decision === 'approve' || parsed.decision === 'deny') {
        const req = permissions.decide(parsed.id, parsed.decision === 'approve', key);
        if (req) logger.info('permission.answered', { id: req.id, decision: parsed.decision, chars: String(text).length });
      }
      const addMinutes = Number(parsed.addMinutes) || 0;
      const setMinutes = Number(parsed.setMinutes) || 0;
      const exclude = Array.isArray(parsed.exclude) ? parsed.exclude : [];
      if (addMinutes || setMinutes || exclude.length) {
        permissions.adjust(parsed.id, { addMinutes, setMinutes, exclude }, key);
      }
    } catch (error) {
      logger.warn('permission.interpret_failed', { error: String(error?.message ?? error) });
    }
  }

  async function interpretProactiveGrant(text, key = '') {
    const raw = String(text || '').trim();
    if (!raw || raw.length > 80) return;
    if (!/可以|允许|准|给你|拿去|骂|权限|分钟|小时|今天|这次|随便/.test(raw)) return;
    if (permissions.candidates(key).length) return;
    try {
      const who = key.startsWith('group:') ? '群友' : '主人';
      const answer = await textRouter.generate({
        system: `你在判断${who}是不是在主动给一个权限，不是回复待批请求。只有明确说“可以骂/允许你/给你十分钟/今天随便”才算；普通聊天、反问、拒绝都不算。输出 JSON：{"grant":true,"what":"要允许的事","addMinutes":0,"setMinutes":0,"exclude":[]} 或 {"grant":false}。不要解释。`,
        user: `${who}说：${raw}`,
        maxTokens: 500,
        temperature: 0
      });
      const match = String(answer?.text || '').match(/\{[\s\S]*\}/);
      if (!match) return;
      const parsed = JSON.parse(match[0]);
      if (parsed.grant !== true) return;
      const owner = String(config.allow?.private?.[0] || '');
      const ownerKey = owner ? `private:${owner}` : '';
      const keys = key.startsWith('group:') ? [key, ownerKey].filter(Boolean) : [];
      const add = Number(parsed.addMinutes) || 0;
      const set = Number(parsed.setMinutes) || 0;
      const durationMs = set ? set * 60_000 : (30 + add) * 60_000;
      const grant = permissions.grant({ what: parsed.what || raw, why: `${who}主动给的`, keys, approvedBy: key, durationMs });
      if (grant && Array.isArray(parsed.exclude) && parsed.exclude.length) {
        permissions.adjust(grant.id, { exclude: parsed.exclude }, key);
      }
      logger.info('permission.direct_grant', { id: grant?.id, what: grant?.what, keys: grant?.keys, approvedBy: key });
    } catch (error) {
      logger.warn('permission.grant_interpret_failed', { error: String(error?.message ?? error) });
    }
  }

  const groupApprovers = String(config.permissions?.groupApprovers || 'owner').toLowerCase() === 'any' ? 'any' : 'owner';

  async function dispatchMessage(message) {
    if (gateway.isSelf(message)) {
      logger.debug('message.self_ignored', { key: message.key });
      return;
    }
    liveGroup.observe(message);
    if (message.kind === 'group') slangObserver.observe(message);
    {
      const ownerId = String(config.allow?.private?.[0] || '');
      const socialId = message.local ? (ownerId || message.userId) : message.userId;
      if (autonomy && message.kind === 'private' && socialId) autonomy.touch(`private:${socialId}`);
      if (socialGraph) socialGraph.observe({
        id: socialId,
        name: message.senderName,
        key: message.key,
        text: message.text
      });
      if (message.text && expressionCorpus) expressionCorpus.observe({
        text: message.text,
        source: message.kind === 'group' ? 'qq-group' : (message.local ? 'local' : 'qq-private'),
        platform: message.local ? 'local' : 'qq'
      });
      if (message.text && styleStore) styleStore.observe({ key: message.key, text: message.text });
    }
    conversationLog.add({
      key: message.key, kind: message.kind, id: message.id,
      sender: message.senderName || message.userId || '',
      text: message.text || (message.images?.length ? '[图片]' : ''), at: Date.now()
    });
    if (message.text && !message.local) contacts.remember({ id: message.userId, name: message.senderName, key: message.key, text: message.text });
    if (message.replyTo) {
      try { message.quoted = await gateway.getMessage(message.replyTo); } catch { /* best-effort */ }
    }
    const ownerId = String(config.allow?.private?.[0] || '');
    if (message.kind === 'private' && String(message.id) === ownerId) {
      const waiting = permissions.pending(message.key).length > 0;
      if (waiting) interpretPermissionReply(message.text, message.key).catch(() => {});
      else {
        interpretPermissionReply(message.text, message.key).catch(() => {});
        interpretProactiveGrant(message.text, message.key).catch(() => {});
      }
    } else if (message.kind === 'group' && groupApprovers !== 'owner') {
      const waiting = permissions.pending(message.key).length > 0;
      if (waiting) interpretPermissionReply(message.text, message.key).catch(() => {});
      else {
        interpretPermissionReply(message.text, message.key).catch(() => {});
        interpretProactiveGrant(message.text, message.key).catch(() => {});
      }
    }
    mind.touchContact();
    const decision = message.local ? { handle: true, reason: 'local' } : decide({ message, config, selfId: gateway.selfId });
    if (!decision.handle && !message.dryRun) {
      logger.debug('message.skipped', { key: message.key, reason: decision.reason, chars: String(message.text ?? '').length });
      return;
    }
    // CPS 会话统计：只统计被处理的消息；会话结束（>2h 无消息）时把轮数写进 stats/healthz。
    const sessNow = Date.now();
    const sess = sessionByKey.get(message.key);
    if (sess && sessNow - sess.at > 2 * 60 * 60 * 1000) {
      stats.sessions = (stats.sessions || 0) + 1;
      stats.cps = Math.round(sess.turns * 100) / 100;
      logger.info('session.cps', { key: message.key, turns: sess.turns, minutes: Math.round((sessNow - sess.startedAt) / 60000) });
      sessionByKey.set(message.key, { startedAt: sessNow, at: sessNow, turns: 1 });
    } else if (sess) {
      sess.at = sessNow;
      sess.turns += 1;
      sessionByKey.set(message.key, sess);
    } else {
      sessionByKey.set(message.key, { startedAt: sessNow, at: sessNow, turns: 1 });
    }
    inboundSeq.set(message.key, (inboundSeq.get(message.key) || 0) + 1);
    actors.enqueue(message.key, message);
  }

  let stickerImportJob = null;
  async function importQQStickers() {
    if (stickerImportJob) return stickerImportJob;
    stickerImportJob = (async () => {
      let imported = 0;
      let failed = 0;
      const list = Array.isArray(stickers) ? stickers : [];
      for (let i = 0; i < list.length; i += 4) {
        await Promise.all(list.slice(i, i + 4).map(async (item) => {
          try {
            await mediaLibrary.addUrl({ scope: 'user', kind: 'sticker', url: item.url, name: item.desc || item.id || 'QQ表情', desc: item.desc || '', origin: item.url });
            imported += 1;
          } catch { failed += 1; }
        }));
      }
      logger.info('stickers.imported', { imported, failed });
      return { total: list.length, imported, failed };
    })().finally(() => { stickerImportJob = null; });
    return stickerImportJob;
  }
  const dailyDiary = createDailyDiary({ diary, localHistory, textRouter, character, logger });
  setTimeout(() => dailyDiary.maybeWrite().catch(() => {}), 6000).unref?.();
  setInterval(() => dailyDiary.maybeWrite().catch(() => {}), 30 * 60 * 1000).unref?.();
  let roomAI = null;
  const roomPort = Number(config.room?.port) || 3210;
  const roomServer = createRoomServer({
    port: roomPort,
    root: path.join(ROOT, 'state', 'rooms'),
    aiName: character?.card?.name || '小鲸鱼',
    onMessage: (room, message) => roomAI?.observe(room, message),
    onAIEnabled: (room) => roomAI?.greet(room),
    logger
  });
  roomAI = createRoomAI({ roomServer, textRouter, character, asr, mediaBase: `http://127.0.0.1:${roomPort}`, aliases: config.role?.aliases || [], logger });
  roomServer.start().catch(() => {});
  const localChat = createLocalChat({ gateway, dispatch: dispatchMessage, media: mediaLibrary, history: localHistory, logger });

  gateway.on('message', (payload) => {
    dispatchMessage(gateway.normalize(payload)).catch((error) => logger.warn('message.dispatch_failed', { error: String(error?.message ?? error) }));
  });

  function snapshotState() {
    return {
      status: {
        mode: config.mode,
        connected,
        selfId: gateway.selfId,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        sent: stats.sent,
        imageCount: stats.imageCount,
        tasks: tasks.count()
      },
      card: character?.card ?? null,
      scenes: character?.scenes.snapshot() ?? {},
      bilibili: bilibili?.status() ?? { enabled: false, loggedIn: false },
      autonomy: autonomy.status(),
      story: storyStore?.listChats() ?? [],
      tasks: tasks.list({ limit: 20 })
    };
  }

  function healthState() {
    return {
      ok: connected || (config.mode === 'shadow' && config.gateway.enabled === false),
      mode: config.mode,
      connected,
      selfId: gateway.selfId,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      sent: stats.sent,
      imageCount: stats.imageCount,
      sessions: stats.sessions || 0,
      cps: stats.cps || 0,
      actors: actors.snapshot(),
      knowledge: Boolean(knowledge),
      character: Boolean(character),
      tasks: tasks.count(),
      memoryFile: config.memoryFile
    };
  }

  function metricsState() {
    return {
      mode: config.mode,
      connected,
      sent: stats.sent,
      imageCount: stats.imageCount,
      actorCount: Object.keys(actors.snapshot()).length,
      actors: actors.snapshot(),
      router: textRouter.health(),
      metrics: metrics.snapshot()
    };
  }

  function metricsText() {
    return metrics.prometheus();
  }

  let shutdownHandler = null;
  const panelTokenFile = path.join(ROOT, 'state', 'panel.token');
  let panelToken = '';
  try { panelToken = fs.readFileSync(panelTokenFile, 'utf8').trim(); } catch (error) { logger.warn('panel_token.read_failed', { error: String(error?.message ?? error) }); }
  if (!/^[a-f0-9]{48}$/.test(panelToken)) {
    panelToken = crypto.randomBytes(24).toString('hex');
    try { fs.mkdirSync(path.dirname(panelTokenFile), { recursive: true }); fs.writeFileSync(panelTokenFile, panelToken, { encoding: 'utf8', mode: 0o600 }); } catch (error) { logger.warn('panel_token.write_failed', { error: String(error?.message ?? error) }); }
  }
  const handler = createPanelHandler({
    root: ROOT,
    config,
    configPath,
    logger,
    gateway,
    character,
    bilibili,
    mind,
    metacognition,
    selfModel,
    reflectNow: () => doReflection('manual', true),
    videoComment,
    daydream,
    autonomy,
    storyStore,
    tasks,
    taskExecutor,
    actors,
    knowledge,
    slang,
    permissions,
    contacts,
    socialGraph,
    diary,
    milestones,
    memoryStore,
    moodEngine,
    attitudeStore,
    traitEngine,
    textMetrics,
    relationshipStore,
    needsEngine,
    calibration,
    rhythmStore,
    causeEffect,
    textRouter,
    isConnected: () => connected,
    snapshot: snapshotState,
    health: healthState,
    metrics: metricsText,
    metricsJson: metricsState,
    dispatch: dispatchMessage,
    localChat,
    localHistory,
    mediaLibrary,
    asyncVoice,
    screen,
    tts,
    importQQStickers,
    capabilities,
    panelToken,
    petEvents,
    shutdownToken,
    shutdown: () => shutdownHandler?.()
  });
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.healthPort, '127.0.0.1', resolve);
  });
  logger.info('app.started', {
    mode: config.mode,
    healthPort: config.healthPort,
    callModels,
    vision: Boolean(visionRouter),
    asr: Boolean(asr),
    tts: Boolean(tts),
    knowledge: Boolean(knowledge)
  });
  if (config.gateway.enabled !== false) gateway.connect();

  const shutdown = () => {
    logger.info('app.shutdown', {});
    ignoreError(() => mind.markShutdown());
    ignoreError(() => runtimeLock.release());
    gateway.close();
    ignoreError(() => liveGroup.flush());
    activity.stop();
    slangObserver.stop();
    corpusHarvester.stop();
    knowledge?.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };
  shutdownHandler = shutdown;
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return { gateway, server, actors, router: textRouter, config };
}
