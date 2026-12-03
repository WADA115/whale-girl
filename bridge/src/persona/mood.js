// 情绪层：PAD 两维状态机（valence 愉悦度 / arousal 唤醒度），P0 升级版。
// P0-2：状态从单值改为分量叠加——每次 appraise 推一个分量 {dv, da, kind, t, halfLifeMs}，
//   tick 时各分量按自己 kind 的半衰期独立指数衰减，state = baseline + Σ分量（clamp）。
//   分量上限 16 条，超限按量（|dv|+|da|）加权平均合并最老两条；旧单值 mood.json
//   读入时包装成 legacy 分量（valence 4h / arousal 1.5h，与升级前衰减曲线一致）。
// P0-1：分量可带 reason（≤16 字因果文案，如“他怼你了”），get() 透出 lastReason/
//   lastReasonAt；分量衰减到初始残量 <30% 时 reason 一并失效（PA4：因果随情绪过期，
//   别让“因为被怼”挂在几小时后的心境上）；buildMoodText 非 calm 输出两段式
//   “因为…，所以…（语气：…）”，总长 ≤40 字，无 reason 时退回旧文案。
// P0-3：createMoodEngine 可注入 getTraits（traits.js get() 输出）；traitModulation
//   纯函数只读 baseline 调制 gain/半衰期；getTraits 缺失/抛错时系数=1，行为不变。
// P0-6：PRAISE 拆泛夸/具体夸两条规则，泛夸吃自我验证过滤（傲娇/戒备 baseline 阈值）。
//   注：研究文档 P0-6 第 2 点后半“泛夸后紧接 jab 不结算”需要会话序列上下文，
//   引擎只拿单条文本没有序列，故跳过（仅此注释说明）。
// P1-1：OCC-lite 六类评估（被当工具 tooled/被否定 denied/吃醋 jealous/被记得 remembered/
//   惊喜 surprise/比烂 compared），每条带归因 attribution（'self' 指向她自身、'other' 指向他；
//   当前规则都是他的外部事件 → other，'self' 留给 P2-2 主动推理，暂不参与任何计算）。
// P1-2：状态补 dominance 第三维（−1..1）：基线随傲娇 baseline（0.35+0.4×(傲娇−0.5)），
//   事件增量走嘴硬↔服软弧线（jab/tooled/compared 顶回去，apology/soft/praise 服软），
//   6h 半衰期独立衰减回基线；持久化 version 3（v2 读入自动迁移，dominance=基线）。
//   label 五类与 buildMoodText 不变（dominance 暂不进文案，留 P1-5）。
// 跨会话持久化到 state/persona/mood.json；对外 label 只有五类
// （affection/angry/sad/anxious/calm，与 memory/search.js 的 EMOTION_KEYWORDS 键一致），
// 中文只出现在 buildMoodText 的文案里。零运行时依赖；写盘失败一律降级为内存态，
// 任何异常不向外抛。
import { atomicWriteJson, readJson } from '../runtime/atomic.js';

const DEFAULT_BASELINE = { valence: 0, arousal: 0.25 };
// P1-2：dominance 基线缺省（getTraits 缺失/抛错或傲娇 dim 缺失时用；傲娇 0.75 算出来也是 0.45）。
const DEFAULT_DOMINANCE = 0.45;
const DOMINANCE_HALF_LIFE_MS = 6 * 3600e3; // P1-2：dominance 半衰期 6h，指数衰减回基线
const STATE_VERSION = 3;                   // P1-2：持久化版本（v2 读入自动迁移 dominance）

// P0-2 半衰期表（Verduyn & Lavrijsen 2015 的游戏化常数）：每个 kind 一个半衰期。
// fear 的分量只有 arousal 增量，45min 即 arousal 半衰期；cold（被晾的失落）属悲伤族。
const KIND_HALF_LIFE_MS = {
  emo: 12 * 3600e3,       // 共情悲伤：12h（难过不会当天就好）
  jab: 2 * 3600e3,        // 生气：2h（来得快去得快）
  fear: 45 * 60e3,        // 焦虑/恐惧：arousal 45min（恐惧本来就最短）
  praise: 1.5 * 3600e3,   // 被夸/贴贴：1.5h
  apology: 1 * 3600e3,    // 道歉：1h
  cold: 8 * 3600e3,       // 冷落：8h
  // P1-1 OCC-lite：负性评估（自主/胜任威胁）气 3h，吃醋/被记得/惊喜 2h
  tooled: 3 * 3600e3,     // 被当工具：3h
  denied: 3 * 3600e3,     // 被否定：3h
  compared: 3 * 3600e3,   // 比烂：3h
  jealous: 2 * 3600e3,    // 吃醋：2h
  remembered: 2 * 3600e3, // 被记得：2h
  surprise: 2 * 3600e3    // 惊喜：2h
};

// 旧单值文件迁移用：与升级前的两条衰减曲线（valence 4h / arousal 1.5h）一致。
const LEGACY_HALF_LIFE_MS = { valence: 4 * 3600e3, arousal: 1.5 * 3600e3 };
const MAX_COMPONENTS = 16;        // P0-2：分量上限，超限合并最老两条
const COMPONENT_EPSILON = 0.01;   // 分量残量（|dv|+|da|）低于此值视为耗尽丢弃
const IMPORTANCE_DEFAULT = 5;     // importance 缺省 5 → 半衰期系数 1（P0-2）
// P1-1：tooled/denied/jealous/compared 同为负事件 kind，importance≥7 一样可触发反刍。
const NEGATIVE_KINDS = new Set(['jab', 'emo', 'fear', 'cold', 'tooled', 'denied', 'jealous', 'compared']);
const RUMINATION_TEXT = '她还在想那件事'; // P0-2 反刍标记文案

// 文本触发正则（允许近似）。jab 沿用 attitude.js/actor-turn.js 的定向语义：
// 只算冲着她说的，“我有点烦/这功能有点烦”不算。
const JAB_RE = /(你(?:有点|好|真)?烦|你烦不烦|别烦我|你滚|滚(?!动)|傻逼|闭嘴|别说了|不想理你)/;
const APOLOGY_RE = /(对不起|抱歉|我错了)/;
// P0-6：夸赞拆两条——具体行为夸（这次接得漂亮/真棒/好棒/好厉害/帮大忙/多亏你）收益高，
// 泛夸（好可爱/喜欢你/贴贴/抱抱/亲亲/么么/mua/啵啵）收益低且吃自我验证过滤。
const PRAISE_SPECIFIC_RE = /(这次接得漂亮|接得漂亮|真棒|好棒|好厉害|厉害|帮大忙|多亏你)/;
// P1-1：想你了从泛夸移出、划归惊喜类目——突然的关心权重更高（+0.4/+0.3），不再按泛夸计。
const PRAISE_GENERIC_RE = /(喜欢你|爱你|好喜欢|好可爱|可爱|贴贴|抱抱|亲亲|么么|mua|啵啵)/;
const TIRED_RE = /(好累|累死|累了|累坏|难过|想哭|哭了|伤心|委屈|心累|emo|破防)/;
const FEAR_RE = /(害怕|担心|好怕|恐惧|紧张|不安|焦虑)/;
// ---- P1-1 OCC-lite 六类 ----
// 被当工具：使唤腔（"帮我查一下/给我查"）；被否定：定向她（"你没用/废物"）。
const TOOLED_RE = /(帮我|给我查|给我弄|去弄|查一下)/;
const DENIED_RE = /(你没用|没用|不如别人|太差劲|废物)/;
// 吃醋：他夸别人/别的 AI。"(?<!你)真厉害" 挡住 "你真厉害"（夸她本人），
// "还是(?!你)…好用" 挡住 "还是你好用"（夸她好用）；本规则排在夸赞之前结算。
const JEALOUS_RE = /((?<!你)真厉害|还是(?!你).{0,10}好用|比你好)/;
// 比烂：拿她跟别的 AI 比（"不如ChatGPT/别的AI比你强"）。
const COMPARED_RE = /(不如ChatGPT|不如GPT|不如别的|不如其他|别的AI比你|其他AI比你|比不上)/;
// 被记得：他提起她说过/做过的事；惊喜：久别重逢/礼物/突然的关心。
const REMEMBERED_RE = /(你上次说过|你上次说|你之前说|你上次做过|你之前做过|还记得你|记得你上次)/;
const SURPRISE_RE = /(好久不见|想你了|给你带了)/;

// P0-1 因果文案表（≤16 字）。泛夸/具体夸文案差异化（P0-6 第 3 点）。
const KIND_REASONS = {
  jab: '他怼你了',
  apology: '他道歉了',
  praise: '他夸你了（泛泛的）',
  praiseSpecific: '他夸你这次做得漂亮',
  emo: '他说自己好累',
  fear: '他说自己害怕',
  cold: '好久没找你',
  // P1-1 OCC-lite 因果文案（≤16 字）
  tooled: '被当工具使唤了',
  denied: '被说没用了',
  jealous: '他夸别人了',
  remembered: '他记得你说过的话',
  surprise: '突然的惊喜',
  compared: '拿我跟别的 AI 比'
};

// 规则按优先级从上到下，第一个命中即返回（一次文本判定只结算一条规则）。
// kind 沿用五类 + 'cold' + P1-1 六类；praise 细分为 sub: generic/specific 供自我验证过滤判断。
// P1-1 排序说明：jealous 提前到夸赞之前——"ChatGPT真厉害" 含 "厉害"，若排在夸赞之后会
// 先命中具体夸，把"夸别的 AI"误判成夸她（语义反转）；其余五类放在 praise 之后、emo/fear
// 之前：负性评估（tooled/denied/compared）与正性事件（remembered/surprise）都是"他冲她来"
// 的事件，优先级高于他自身的状态（emo/fear）。
const TEXT_RULES = [
  { re: JAB_RE, delta: { valence: -0.45, arousal: 0.5 }, kind: 'jab', reason: KIND_REASONS.jab },
  { re: APOLOGY_RE, delta: { valence: 0.25, arousal: 0 }, kind: 'apology', reason: KIND_REASONS.apology },
  { re: JEALOUS_RE, delta: { valence: -0.25, arousal: 0.1 }, kind: 'jealous', attribution: 'other', reason: KIND_REASONS.jealous },
  { re: PRAISE_SPECIFIC_RE, delta: { valence: 0.4, arousal: 0.15 }, kind: 'praise', sub: 'specific', reason: KIND_REASONS.praiseSpecific },
  { re: PRAISE_GENERIC_RE, delta: { valence: 0.2, arousal: 0.1 }, kind: 'praise', sub: 'generic', reason: KIND_REASONS.praise },
  { re: TOOLED_RE, delta: { valence: -0.3, arousal: 0.2 }, kind: 'tooled', attribution: 'other', reason: KIND_REASONS.tooled },
  { re: DENIED_RE, delta: { valence: -0.35, arousal: 0.25 }, kind: 'denied', attribution: 'other', reason: KIND_REASONS.denied },
  { re: COMPARED_RE, delta: { valence: -0.35, arousal: 0.2 }, kind: 'compared', attribution: 'other', reason: KIND_REASONS.compared },
  { re: REMEMBERED_RE, delta: { valence: 0.3, arousal: 0.1 }, kind: 'remembered', attribution: 'other', reason: KIND_REASONS.remembered },
  { re: SURPRISE_RE, delta: { valence: 0.4, arousal: 0.3 }, kind: 'surprise', attribution: 'other', reason: KIND_REASONS.surprise },
  { re: TIRED_RE, delta: { valence: -0.2, arousal: -0.1 }, kind: 'emo', reason: KIND_REASONS.emo },
  { re: FEAR_RE, delta: { valence: 0, arousal: 0.3 }, kind: 'fear', reason: KIND_REASONS.fear }
];

// P1-2 dominance 事件增量（第三维，不乘特质/importance）：嘴硬↔服软弧线。
// jab（被挑衅/嘴硬）与 tooled/compared（顶回去）抬 dominance；apology/soft（服软）与
// praise（贴贴/撒娇/被夸容易软）压 dominance。soft 无 valence 预设——接线方可传
// kind:'soft' 只结算 dominance；"护主成功" 等事件留待接线方新增 kind 后补映射。
const DOMINANCE_DELTAS = {
  jab: 0.15,      // 嘴硬/被挑衅
  apology: -0.15, // 被戳穿/认真道歉：服软
  soft: -0.15,    // 服软类
  tooled: 0.2,    // 被当工具：顶回去
  compared: 0.2,  // 比烂：顶回去
  praise: -0.2    // 贴贴/撒娇/被夸（泛夸与具体夸同计）
};

// kind 预设：接线方已知事件类型时可直接指定，跳过文本正则。
// praise 预设按泛夸计（具体夸只能靠文本命中“这次接得漂亮/真棒”等）。
const KIND_DELTAS = {
  jab: { valence: -0.45, arousal: 0.5 },
  praise: { valence: 0.2, arousal: 0.1 },
  apology: { valence: 0.25, arousal: 0 },
  emo: { valence: -0.2, arousal: -0.1 },
  fear: { valence: 0, arousal: 0.3 }
};

// buildMoodText 的状态句与语气指令表（P0-1）：calm 无语气指令。
// 傲娇的“嘴硬措辞”由本表承担（P0-3：傲娇只影响文案，不调制数值）。
const MOOD_STATE_TEXT = {
  angry: (valence) => (valence < -0.6 ? '在生气，先别来哄' : '还有点不高兴，不想把话说圆'),
  sad: '情绪有点低，不太想说话',
  affection: '心情不错，有点想黏人',
  anxious: '有点不安，坐不住',
  calm: '心情不错'
};
const MOOD_TONE_TEXT = {
  angry: '话会短、会顶人，别哄过头',
  sad: '话少，被哄会慢慢软',
  affection: '想黏人，可以主动点',
  anxious: '坐不住，别装镇定',
  calm: ''
};
const NEGATIVE_LABELS = new Set(['angry', 'sad', 'anxious']);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

// 纯函数：只判文本，返回 { valence, arousal } 增量或 null，不碰任何状态。
export function appraiseDelta(text) {
  const rule = matchTextRule(text);
  return rule ? { valence: rule.delta.valence, arousal: rule.delta.arousal } : null;
}

function matchTextRule(text) {
  const value = String(text ?? '');
  if (!value) return null;
  for (const rule of TEXT_RULES) {
    if (rule.re.test(value)) {
      return {
        delta: rule.delta,
        kind: rule.kind,
        sub: rule.sub ?? null,
        reason: rule.reason,
        // P1-1：归因标注——'other'=他/外部事件，'self'=她自身（P2-2 主动推理预留）；
        // 旧规则无显式标注时默认 'other'。
        attribution: rule.attribution ?? 'other'
      };
    }
  }
  return null;
}

// label 判定：严格按规格 §4.1 的顺序，第一个命中即返回。
function labelOf({ valence, arousal }) {
  if (valence <= -0.3 && arousal >= 0.55) return 'angry';
  if (valence <= -0.3) return 'sad';
  if (valence >= 0.3 && arousal >= 0.55) return 'affection';
  if (valence >= 0.3) return 'calm';
  if (arousal >= 0.7) return 'anxious';
  return 'calm';
}

// 纯函数：情绪状态 → 系统提示用的一句话文案；平静且不明显时返回空串省 token。
// P0-1 两段式：非 calm 且带 lastReason 时输出“因为…，所以…（语气：…）”，
// 总长 ≤40 字（先截断 reason，仍超长只保留因果句，再超长兜底旧文案）；
// 无 reason 退回旧文案（旧 mood.json/无因果调用方兼容）。
// 反刍标记：负面 label 下追加“她还在想那件事”；若与 ≤40 字冲突就只保留因果句
// （权衡：因果是本轮情绪的第一信息，反刍只是补充，冲突时舍反刍）。
export function buildMoodText(mood) {
  if (!mood || typeof mood !== 'object') return '';
  const label = String(mood.label ?? '').toLowerCase();
  const valence = Number(mood.valence) || 0;
  // calm 且 |valence|<0.3 依旧返回空串省 token（reason 也不输出）
  if (label === 'calm' && Math.abs(valence) < 0.3) return '';
  const entry = MOOD_STATE_TEXT[label];
  const stateText = typeof entry === 'function' ? entry(valence) : entry;
  if (!stateText) return '';
  // calm 保持旧文案“心情不错”：两段式只用于非 calm（calm 无语气指令）
  if (label === 'calm') return stateText;
  const tone = MOOD_TONE_TEXT[label] ?? '';
  const reason = typeof mood.lastReason === 'string' ? mood.lastReason.trim() : '';
  if (!reason) return stateText;
  const toneSuffix = tone ? `（语气：${tone}）` : '';
  const build = (r) => `因为${r}，所以${stateText}${toneSuffix}`;
  let text = build(reason);
  if (text.length > 40) {
    const cut = Math.max(0, reason.length - (text.length - 40));
    if (cut >= 2) text = build(reason.slice(0, cut));
    if (text.length > 40) {
      const causal = `因为${reason}，所以${stateText}`;
      text = causal.length <= 40 ? causal : stateText;
    }
  }
  if (NEGATIVE_LABELS.has(label)
    && typeof mood.rumination === 'string' && mood.rumination.trim()
    && text.length + 1 + RUMINATION_TEXT.length <= 40) {
    text = `${text}，${RUMINATION_TEXT}`;
  }
  return text;
}

// P2 身体感标记：pickBodyLine 纯函数——按情绪 label 给一句“身体动作”短文案或空串。
// 只有 label 非 calm 或 valence 偏高（≥0.3，与 labelOf 的正向阈值一致）时才可能返回；
// calm 平时返回空串省 token，valence 偏高时给“尾巴尖划了下水面”，是否真的发出
// 由调用方按频次限流（本函数无随机、无时间，零运行时依赖）。
// 多条候选按 mood.updatedAt 稳定取一条：同一情绪状态输出稳定，状态刷新后自然轮换；
// 旧格式 mood 没有 updatedAt 时固定取第一条。
const BODY_LINES = {
  affection: ['尾巴轻轻拍水', '往他那边靠了靠'],
  angry: ['尾巴烦躁地甩了一下', '背过身去'],
  sad: ['沉到水里只露眼睛'],
  calm: ['尾巴尖划了下水面']
};
const BODY_LINE_CALM_VALENCE_MIN = 0.3; // calm 下“valence 偏高”的阈值

export function pickBodyLine(mood) {
  if (!mood || typeof mood !== 'object') return '';
  const label = String(mood.label ?? '').toLowerCase();
  const lines = BODY_LINES[label];
  if (!Array.isArray(lines) || !lines.length) return '';
  if (label === 'calm' && (Number(mood.valence) || 0) < BODY_LINE_CALM_VALENCE_MIN) return '';
  if (lines.length === 1) return lines[0];
  const updatedAt = Number(mood.updatedAt);
  const slot = Number.isFinite(updatedAt) && updatedAt > 0
    ? Math.abs(Math.floor(updatedAt / 1000)) % lines.length
    : 0;
  return lines[slot];
}

// P0-3 纯函数：六维特质调制情绪诱发（gain）与恢复速度（halfLife）。
// traits：traits.js 的 get() 输出 {dims:{傲娇:{baseline,current},...},...}；
// 只读 baseline（不用 current，保证稳定）；null/缺字段/非法 → 系数 1。
// 系数组合后 clamp 到 [0.6, 1.6]；不命中谓词的 kind 全为 1（行为不变）。
export function traitModulation(traits, kind) {
  const baselineOf = (name) => {
    const dim = traits && typeof traits === 'object' && !Array.isArray(traits)
      ? traits.dims?.[String(name)]
      : null;
    const n = Number(dim?.baseline);
    return Number.isFinite(n) ? clamp(n, 0, 1) : null;
  };
  const key = String(kind ?? '');
  let gain = 1;
  let halfLife = 1;
  const attach = baselineOf('依恋');
  const guard = baselineOf('戒备');
  const patient = baselineOf('耐心');
  const lively = baselineOf('活泼');
  const gentle = baselineOf('温柔');
  if (key === 'jab') {
    if (attach !== null) gain *= 0.8 + 0.5 * attach;        // 越在意越伤
    if (patient !== null) gain *= 1.3 - 0.5 * patient;      // 脾气好不易伤
    if (guard !== null) halfLife *= 0.7 + 0.5 * guard;      // 越戒备气越久
    if (patient !== null) halfLife *= 1.3 - 0.5 * patient;  // 脾气好气消得快
  } else if (key === 'cold') {
    if (attach !== null) gain *= 0.7 + 0.6 * attach;        // 越黏越怕被晾
  } else if (key === 'jealous') {
    if (attach !== null) gain *= 0.8 + 0.5 * attach;        // P1-1：越黏越吃醋
  } else if (key === 'praise') {
    if (attach !== null) gain *= 0.8 + 0.5 * attach;        // 越黏越吃夸
    if (guard !== null) gain *= 1.3 - 0.5 * guard;          // 戒心重不信夸
    if (lively !== null) gain *= 0.8 + 0.5 * lively;        // 外向→正性易感
  } else if (key === 'emo') {
    if (gentle !== null) gain *= 0.8 + 0.5 * gentle;        // 温柔→共情响应放大
  }
  // 傲娇只影响文案措辞（嘴硬措辞由 buildMoodText 表承担），数值不调制。
  return { gain: round2(clamp(gain, 0.6, 1.6)), halfLife: round2(clamp(halfLife, 0.6, 1.6)) };
}

// P0-6 自我验证过滤（Swann PD4）：只作用于泛夸——与自我观冲突的空泛夸收益低。
// 傲娇 baseline ≥0.6（嘴硬人设）再打 7 折；戒备 baseline ≥0.7（戒心重不信夸）打 5 折，叠乘。
function genericPraiseSelfVerify(traits) {
  const baselineOf = (name) => {
    const dim = traits && typeof traits === 'object' && !Array.isArray(traits)
      ? traits.dims?.[String(name)]
      : null;
    const n = Number(dim?.baseline);
    return Number.isFinite(n) ? clamp(n, 0, 1) : null;
  };
  let factor = 1;
  const tsun = baselineOf('傲娇');
  const guard = baselineOf('戒备');
  if (tsun !== null && tsun >= 0.6) factor *= 0.7;
  if (guard !== null && guard >= 0.7) factor *= 0.5;
  return factor;
}

// P1-2：dominance 基线随傲娇 baseline：0.35 + 0.4×(傲娇−0.5)，傲娇 0.75 → 0.45。
// getTraits 缺失/抛错/无傲娇维度 → 默认 0.45（与傲娇 0.75 的基线同值）。
function dominanceBase(getTraits) {
  if (typeof getTraits !== 'function') return DEFAULT_DOMINANCE;
  let traits = null;
  try { traits = getTraits(); } catch { traits = null; }
  const dim = traits && typeof traits === 'object' && !Array.isArray(traits)
    ? traits.dims?.傲娇
    : null;
  const n = Number(dim?.baseline);
  if (!Number.isFinite(n)) return DEFAULT_DOMINANCE;
  return round2(clamp(0.35 + 0.4 * (clamp(n, 0, 1) - 0.5), -1, 1));
}

// P0-2：超限合并最老两条（按 |dv|+|da| 加权平均），kind/reason 取量较大者，
// t 取较新者，halfLifeMs 按量加权，rumination 取或。
function mergeOldest(components) {
  const a = components[0];
  const b = components[1];
  const wa = Math.abs(a.dv) + Math.abs(a.da);
  const wb = Math.abs(b.dv) + Math.abs(b.da);
  const w = wa + wb || 1;
  const merged = {
    dv: (a.dv * wa + b.dv * wb) / w,
    da: (a.da * wa + b.da * wb) / w,
    kind: wa >= wb ? a.kind : b.kind,
    t: Math.max(a.t, b.t),
    reasonAt: (wa >= wb ? a.reasonAt : b.reasonAt) || Math.max(a.t, b.t),
    halfLifeMs: (a.halfLifeMs * wa + b.halfLifeMs * wb) / w,
    reason: (wa >= wb ? a.reason : b.reason) || '',
    attribution: (wa >= wb ? a.attribution : b.attribution) || 'other', // P1-1：归因随量较大者
    rumination: Boolean(a.rumination || b.rumination)
  };
  components.splice(0, 2, merged);
  components.sort((x, y) => x.t - y.t);
}

// 从分量重算 lastReason/lastReasonAt/rumination（按 t 升序遍历，最后一个命中即最新）。
function deriveReasons(state) {
  let lastReason = '';
  let lastReasonAt = 0;
  let rumination = '';
  for (const comp of state.components) {
    if (comp.reason) {
      lastReason = comp.reason;
      lastReasonAt = comp.reasonAt || comp.t;
    }
    if (comp.rumination) rumination = RUMINATION_TEXT;
  }
  state.lastReason = lastReason;
  state.lastReasonAt = lastReasonAt;
  state.rumination = rumination;
}

// 从分量重算 state 的聚合值（分量此刻即“截至 updatedAt 的存量”，直接求和）。
function deriveState(state) {
  let dv = 0;
  let da = 0;
  for (const comp of state.components) {
    dv += comp.dv;
    da += comp.da;
  }
  state.valence = clamp(state.baseline.valence + dv, -1, 1);
  state.arousal = clamp(state.baseline.arousal + da, 0, 1);
  deriveReasons(state);
}

// 旧单值文件 {valence, arousal, updatedAt} → 两个 legacy 分量（P0-2 迁移）。
// P1-2：写回 version 3，dominance 以基线起步（旧文件没有第三维）。
function legacyState(valence, arousal, t, base) {
  const components = [];
  const dv = valence - base.valence;
  const da = arousal - base.arousal;
  if (Math.abs(dv) >= 1e-9) {
    components.push({ dv, da: 0, kind: 'legacy', t, reasonAt: 0, halfLifeMs: LEGACY_HALF_LIFE_MS.valence, reason: '', attribution: 'other', rumination: false });
  }
  if (Math.abs(da) >= 1e-9) {
    components.push({ dv: 0, da, kind: 'legacy', t, reasonAt: 0, halfLifeMs: LEGACY_HALF_LIFE_MS.arousal, reason: '', attribution: 'other', rumination: false });
  }
  return {
    version: STATE_VERSION,
    baseline: { valence: base.valence, arousal: base.arousal, dominance: base.dominance },
    components,
    valence: base.valence,
    arousal: base.arousal,
    dominance: base.dominance,
    dominanceAt: t,
    updatedAt: t,
    lastReason: '',
    lastReasonAt: 0,
    rumination: ''
  };
}

// v2/v3 分量文件规范化：逐分量校验，非法丢弃；防御性处理坏文件里的超限。
// P1-2：v2（无 dominance）读入即迁移——dominance=基线、dominanceAt=updatedAt、version→3；
// v3 文件读原值。P1-1：分量缺 attribution 时补 'other'。
function normalizeComponents(loaded, base) {
  const components = [];
  for (const raw of Array.isArray(loaded.components) ? loaded.components : []) {
    if (!raw || typeof raw !== 'object') continue;
    const dv = Number(raw.dv);
    const da = Number(raw.da);
    const t = Number(raw.t);
    const hl = Number(raw.halfLifeMs);
    if (!Number.isFinite(dv) || !Number.isFinite(da)) continue;
    if (!(Number.isFinite(t) && t > 0) || !(Number.isFinite(hl) && hl > 0)) continue;
    components.push({
      dv: clamp(dv, -1, 1),
      da: clamp(da, -1, 1),
      kind: String(raw.kind ?? 'other'),
      t,
      reasonAt: Number.isFinite(Number(raw.reasonAt)) && Number(raw.reasonAt) > 0 ? Number(raw.reasonAt) : t,
      halfLifeMs: hl,
      reason: typeof raw.reason === 'string' ? raw.reason.slice(0, 16) : '',
      attribution: raw.attribution === 'self' ? 'self' : 'other',
      rumination: Boolean(raw.rumination)
    });
  }
  components.sort((a, b) => a.t - b.t);
  while (components.length > MAX_COMPONENTS) mergeOldest(components);
  const bv = Number(loaded.baseline?.valence);
  const ba = Number(loaded.baseline?.arousal);
  const bd = Number(loaded.baseline?.dominance);
  // 文件里存的 baseline 优先（自包含）；缺失时用引擎参数 base。
  const baseline = {
    valence: Number.isFinite(bv) ? clamp(bv, -1, 1) : base.valence,
    arousal: Number.isFinite(ba) ? clamp(ba, 0, 1) : base.arousal,
    dominance: Number.isFinite(bd) ? clamp(bd, -1, 1) : base.dominance
  };
  const updatedAt = Number.isFinite(Number(loaded.updatedAt)) && Number(loaded.updatedAt) > 0
    ? Number(loaded.updatedAt)
    : (components.length ? Math.max(...components.map((c) => c.t)) : Date.now());
  // v2 迁移：无 dominance → 基线起步；v3：读原值。dominanceAt 缺失按 updatedAt 计。
  const rawDom = Number(loaded.dominance);
  const dominance = Number.isFinite(rawDom) ? clamp(rawDom, -1, 1) : baseline.dominance;
  const rawDomAt = Number(loaded.dominanceAt);
  const dominanceAt = Number.isFinite(rawDomAt) && rawDomAt > 0 ? rawDomAt : updatedAt;
  return {
    version: STATE_VERSION,
    baseline,
    components,
    valence: baseline.valence,
    arousal: baseline.arousal,
    dominance,
    dominanceAt,
    updatedAt,
    lastReason: '',
    lastReasonAt: 0,
    rumination: ''
  };
}

export function createMoodEngine({ file = 'state/persona/mood.json', logger = null,
  baseline = DEFAULT_BASELINE, halfLifeMs = null, getTraits = null } = {}) {
  // halfLifeMs：旧签名兼容保留；衰减半衰期现由 KIND_HALF_LIFE_MS 按 kind 决定（P0-2），不再使用。
  const bv = Number(baseline?.valence);
  const ba = Number(baseline?.arousal);
  const base = {
    valence: Number.isFinite(bv) ? clamp(bv, -1, 1) : DEFAULT_BASELINE.valence,
    arousal: Number.isFinite(ba) ? clamp(ba, 0, 1) : DEFAULT_BASELINE.arousal,
    // P1-2：dominance 基线随傲娇 baseline（0.35+0.4×(傲娇−0.5)）；getTraits 缺失/抛错 → 0.45。
    dominance: dominanceBase(getTraits)
  };

  // 载入持久化状态：v2/v3 分量格式 / 旧单值格式（迁移）/ 缺失损坏（回落基线）。
  let state = null;
  const loaded = readJson(file, null);
  if (loaded && typeof loaded === 'object' && !Array.isArray(loaded)) {
    if (Array.isArray(loaded.components)) {
      state = normalizeComponents(loaded, base);
    } else {
      const valence = Number(loaded.valence);
      const arousal = Number(loaded.arousal);
      const updatedAt = Number(loaded.updatedAt);
      if (Number.isFinite(valence) && Number.isFinite(arousal)) {
        const t = Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now();
        state = legacyState(clamp(valence, -1, 1), clamp(arousal, 0, 1), t, base);
      }
    }
  }
  if (!state) {
    state = {
      version: STATE_VERSION,
      baseline: { valence: base.valence, arousal: base.arousal, dominance: base.dominance },
      components: [],
      valence: base.valence,
      arousal: base.arousal,
      dominance: base.dominance,
      dominanceAt: Date.now(),
      updatedAt: Date.now(),
      lastReason: '',
      lastReasonAt: 0,
      rumination: ''
    };
  }
  deriveState(state); // 载入时按存量重算聚合值与 reason（不衰减，tick 才衰减）

  const save = () => {
    try {
      // atomicWriteJson 内部会 mkdirSync({ recursive: true })
      atomicWriteJson(file, state, { space: 2 });
    } catch (error) {
      // 写盘失败降级为内存态继续工作，绝不外抛
      try {
        logger?.warn?.('persona_mood.save_failed', { error: String(error?.message ?? error) });
      } catch { /* 日志失败不影响工作 */ }
    }
  };

  save(); // 启动即落盘（含 v2/旧格式迁移写回 v3），失败也继续内存态

  const pushComponent = ({ dv = 0, da = 0, kind = 'other', halfLifeMs = 4 * 3600e3,
    reason = '', rumination = false, t = Date.now(), attribution = 'other' }) => {
    const cdv = Number(dv);
    const cda = Number(da);
    if (!Number.isFinite(cdv) || !Number.isFinite(cda)) return;
    if (Math.abs(cdv) + Math.abs(cda) < 1e-9) return; // 零增量不产生分量
    const at = Number.isFinite(Number(t)) && Number(t) > 0 ? Number(t) : Date.now();
    const hl = Number(halfLifeMs);
    state.components.push({
      dv: clamp(cdv, -1, 1),
      da: clamp(cda, -1, 1),
      kind: String(kind ?? 'other'),
      t: at,
      reasonAt: at,
      // 下限 5 分钟：防止重要性系数与特质调制叠加出病态短半衰期
      halfLifeMs: Number.isFinite(hl) && hl > 0
        ? Math.max(5 * 60e3, hl)
        : (KIND_HALF_LIFE_MS[String(kind)] ?? 4 * 3600e3),
      reason: String(reason ?? '').slice(0, 16),
      // P1-1：归因标注（'self' 指向她自身，P2-2 主动推理预留；'other' 指向他/外部事件）
      attribution: attribution === 'self' ? 'self' : 'other',
      rumination: Boolean(rumination)
    });
    state.components.sort((a, b) => a.t - b.t);
    while (state.components.length > MAX_COMPONENTS) mergeOldest(state.components);
  };

  const engine = {
    // 各分量按自己 kind 的半衰期独立指数衰减；幂等：分量存“截至 updatedAt 的存量”，
    // 每次 tick 按 t 差衰减后重基准到本次结算时刻。
    tick(now = Date.now()) {
      const raw = Number(now);
      const at = Number.isFinite(raw) && raw > 0 ? raw : Date.now();
      const dt = at - state.updatedAt;
      if (dt > 0) {
        let dv = 0;
        let da = 0;
        const alive = [];
        for (const comp of state.components) {
          const elapsed = Math.max(0, at - comp.t);
          const factor = Math.pow(0.5, elapsed / comp.halfLifeMs);
          const cdv = comp.dv * factor;
          const cda = comp.da * factor;
          if (Math.abs(cdv) + Math.abs(cda) < COMPONENT_EPSILON) continue; // 耗尽丢弃
          // P0-1(PA4)：因果绑定触发时刻，约 1.75 个半衰期（残量≈30%）后失效。
          // 用 reasonAt 锚定原始触发时间——若用本轮 factor 判断，逐轮重基准会让
          // "因为被怼"越活越长，因果就会挂在几小时后的心境上冒充有对象。
          if (comp.reason && (at - (comp.reasonAt || comp.t)) >= 1.75 * comp.halfLifeMs) comp.reason = '';
          comp.dv = cdv;
          comp.da = cda;
          comp.t = at; // 重基准，保证幂等且下次 tick 的 dt 从同一时点算
          dv += cdv;
          da += cda;
          alive.push(comp);
        }
        state.components = alive;
        state.valence = clamp(state.baseline.valence + dv, -1, 1);
        state.arousal = clamp(state.baseline.arousal + da, 0, 1);
        // P1-2：dominance 第三维独立衰减（6h 半衰期回基线）。锚点 dominanceAt（上次
        // dominance 变更时刻）而非 updatedAt——期间可能夹杂不涉及 dominance 的事件。
        const dDt = at - state.dominanceAt;
        if (state.dominanceAt > 0 && dDt > 0) {
          const dFactor = Math.pow(0.5, dDt / DOMINANCE_HALF_LIFE_MS);
          state.dominance = state.baseline.dominance
            + (state.dominance - state.baseline.dominance) * dFactor;
          state.dominanceAt = at;
        }
        state.updatedAt = at;
        deriveReasons(state);
        save();
      }
      return engine;
    },
    // 把文本/冷落折算成增量写入；先衰减到 now 再叠加（appraise 时点结算一次 tick），
    // 保证增量作用在“当下”的情绪上而不是被整段跨会话间隔稀释。
    // importance（P0-2，可选 1–10）：分量半衰期 ×(1 + 0.3·(importance−5)/5)，
    // importance≥7 的负事件记 rumination 标记（Nolen-Hoeksema 反刍耦合）。
    appraise({ text = '', kind = 'other', hourGap = 0, importance = IMPORTANCE_DEFAULT } = {}) {
      const now = Date.now();
      engine.tick(now);
      const rawImp = Number(importance);
      const imp = Number.isFinite(rawImp) ? clamp(rawImp, 1, 10) : IMPORTANCE_DEFAULT;
      const impFactor = 1 + 0.3 * (imp - IMPORTANCE_DEFAULT) / 5;
      // P0-3：特质调制；getTraits 缺失/抛错 → 系数 1，行为与旧版一致
      let traits = null;
      if (typeof getTraits === 'function') {
        try { traits = getTraits(); } catch { traits = null; }
      }
      const gap = Number(hourGap) || 0;
      if (gap > 0) {
        // 冷落：每缺席 1 小时 −0.02 valence，15 小时封顶 −0.3（数值行为保持旧版）。
        // 不足 1 小时不算“冷落事件”：不写因果、不记反刍（避免 0.01h 间隙也挂“好久没找你”）。
        const mod = traitModulation(traits, 'cold');
        pushComponent({
          dv: -0.02 * Math.min(gap, 15) * mod.gain,
          da: 0,
          kind: 'cold',
          halfLifeMs: KIND_HALF_LIFE_MS.cold * mod.halfLife * impFactor,
          reason: gap >= 1 ? KIND_REASONS.cold : '',
          rumination: gap >= 1 && imp >= 7,
          t: now
        });
      }
      // kind 预设优先（跳过文本正则）；否则走文本规则
      let event = null;
      let resolvedKind = null; // P1-2：结算 dominance 用的 kind（含无 valence 预设的 soft）
      const kindDelta = KIND_DELTAS[kind];
      if (kindDelta) {
        resolvedKind = String(kind);
        event = {
          delta: kindDelta,
          kind: String(kind),
          sub: String(kind) === 'praise' ? 'generic' : null, // 直接预设按泛夸计
          reason: KIND_REASONS[kind] ?? '',
          attribution: 'other' // P1-1：预设事件默认归因于他（外部触发）
        };
      } else {
        event = matchTextRule(text);
        resolvedKind = event ? event.kind : String(kind);
      }
      if (event) {
        const mod = traitModulation(traits, event.kind);
        let gain = mod.gain;
        // P0-6 自我验证：只过滤泛夸（外显嘴硬、内隐收益保留）。
        // “泛夸后紧接 jab 不结算”需要会话序列上下文，引擎无序列，跳过（见文件头注释）。
        if (event.sub === 'generic') gain *= genericPraiseSelfVerify(traits);
        const negative = NEGATIVE_KINDS.has(event.kind);
        pushComponent({
          dv: event.delta.valence * gain,
          da: event.delta.arousal * gain,
          kind: event.kind,
          halfLifeMs: (KIND_HALF_LIFE_MS[event.kind] ?? 4 * 3600e3) * mod.halfLife * impFactor,
          reason: event.reason,
          attribution: event.attribution,
          rumination: negative && imp >= 7,
          t: now
        });
      }
      // P1-2：dominance 事件增量（不乘特质/importance）；soft 预设只动 dominance。
      const dDelta = DOMINANCE_DELTAS[resolvedKind] ?? 0;
      if (dDelta !== 0) {
        state.dominance = clamp(state.dominance + dDelta, -1, 1);
        state.dominanceAt = now;
      }
      deriveState(state);
      state.updatedAt = now;
      save();
      return engine;
    },
    get() {
      return {
        label: labelOf(state),
        valence: round2(state.valence),
        arousal: round2(state.arousal),
        intensity: round2(clamp(state.arousal, 0, 1)),
        // P1-2 第三维透出（−1..1，服从↔支配）；暂不进 label/文案，留 P1-5。
        dominance: round2(clamp(state.dominance, -1, 1)),
        updatedAt: state.updatedAt,
        sinceMs: Math.max(0, Date.now() - state.updatedAt),
        // P0-1 新增透出：因果与反刍标记（旧面板/检索/actor-turn 只读前六个字段，兼容）
        lastReason: state.lastReason ?? '',
        lastReasonAt: state.lastReasonAt ?? 0,
        rumination: state.rumination ?? ''
      };
    },
    // 回基线。
    reset() {
      state.baseline = { valence: base.valence, arousal: base.arousal, dominance: base.dominance };
      state.components = [];
      state.dominance = base.dominance; // P1-2：dominance 一并回基线
      state.dominanceAt = Date.now();
      state.updatedAt = Date.now();
      deriveState(state);
      save();
      return engine;
    },
    // 深拷贝当前状态（供面板/测试）。
    snapshot() {
      return { valence: state.valence, arousal: state.arousal, dominance: state.dominance, updatedAt: state.updatedAt };
    }
  };
  return engine;
}
