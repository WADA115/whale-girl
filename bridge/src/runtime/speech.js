function hash(text) {
  let value = 0;
  for (let i = 0; i < text.length; i += 1) value = (value * 31 + text.charCodeAt(i)) >>> 0;
  return value;
}

function wait(ms, interrupted) {
  return new Promise((resolve) => {
    const started = Date.now();
    const timer = setInterval(() => {
      let stop = false;
      try { stop = Boolean(interrupted?.()); } catch { stop = true; }
      if (stop || Date.now() - started >= ms) {
        clearInterval(timer);
        resolve(!stop);
      }
    }, 90);
  });
}

// 深夜判定：hour ∈ [23, 6]（23 点到次日 6 点，含边界）；hour 缺省/非法不降速。
function isLateNight(hour) {
  const value = Number(hour);
  return Number.isFinite(value) && (value >= 23 || value <= 6);
}

// P0-2 纯函数：延迟计算。mode 'pause' 为发送前停顿（与长度挂钩 + hash 抖动 + 群聊 ×0.8），
// mode 'typing' 为泡间打字延迟（与字数/标点挂钩，日间上限 1900）。
// 深夜（23–6 点）：pause 系数 ×1.25、typing 上限降到 1400（C7：停顿是表达；D2：线索与场合匹配）。
// P1-2 延迟镜像：opts.baselineMs 为对方回复延迟基线（delayProfile 输出，null=现状）。
// 以现有 pause 基线 900ms 为中点整体平移 pause/typing（对方快我们快、慢我们慢），
// 平移后 clamp 0..12000，再走群聊 ×0.8 / 深夜系数与上限（照旧生效）。
// opts 缺省（mode 缺省 typing、hour 缺省 null、baselineMs 缺省 null）时数值与旧 pauseMs/typingMs 完全一致。
export function delayMs(chars, opts = {}) {
  const value = String(chars ?? '');
  const o = opts && typeof opts === 'object' ? opts : {};
  const mode = o.mode === 'pause' ? 'pause' : 'typing';
  const night = isLateNight(o.hour);
  const rawBaseline = Number(o.baselineMs);
  const shift = Number.isFinite(rawBaseline) && rawBaseline > 0 ? rawBaseline - 900 : 0;
  const clampBaseline = (ms) => Math.min(12000, Math.max(0, ms + shift));
  if (mode === 'pause') {
    const base = 900 + Math.min(1800, value.length * 13);
    const variance = hash(value) % 420;
    const raw = Math.round(clampBaseline(base + variance) * (o.kind === 'group' ? 0.8 : 1));
    return Math.min(12000, night ? Math.round(raw * 1.25) : raw);
  }
  const marks = (value.match(/[，,。！？!?；;：:]/g) || []).length;
  const raw = 240 + Math.min(1900, value.length * 34 + marks * 90);
  return night ? Math.min(1400, Math.round(clampBaseline(raw))) : Math.round(clampBaseline(raw));
}

// P0-2 长度切割断点：句号/问号/感叹号/逗号（标点留在前一段，避免切断词）。
const LENGTH_SPLIT_RE = /[。！？!?，,、]/;

// 单泡按 maxChars 再切：优先在标点后断开；窗口内无标点的超长句按字强制截断。
function splitByLength(line, maxChars) {
  const parts = [];
  let start = 0;
  while (start < line.length) {
    const end = start + maxChars;
    if (end >= line.length) {
      parts.push(line.slice(start));
      break;
    }
    // 从窗口右端向左找最后一个标点断点；窗口右界恰是标点时也收进来，避免标点孤悬下段开头
    let cut = -1;
    for (let i = Math.min(end + 1, line.length); i > start; i -= 1) {
      if (LENGTH_SPLIT_RE.test(line[i - 1])) { cut = i; break; }
    }
    parts.push(line.slice(start, cut < 0 ? end : cut));
    start = cut < 0 ? end : cut;
  }
  return parts;
}

// P0-2 纯函数：气泡拆分。既有按换行拆分逻辑不变；opts.maxCharsPerBubble>0 时按标点
// 再切（超长句按字强制截断），opts.maxBubbles>0 时气泡超限截断丢弃尾部
// （宁可不说，不压成一条长消息）。opts 缺省（两项均为 0）行为与旧版完全一致。
export function splitBubbles(text, opts = {}) {
  const value = String(text ?? '').replace(/\r/g, '').trim();
  if (!value) return [];
  const o = opts && typeof opts === 'object' ? opts : {};
  const maxChars = Number(o.maxCharsPerBubble);
  const maxBubbles = Number(o.maxBubbles);
  const lines = value
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const cut = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 0;
  const limit = Number.isFinite(maxBubbles) && maxBubbles > 0 ? Math.floor(maxBubbles) : 0;
  let bubbles = lines;
  if (cut > 0) {
    bubbles = [];
    for (const line of lines) {
      for (const part of splitByLength(line, cut)) {
        const trimmed = part.trim();
        if (trimmed) bubbles.push(trimmed);
      }
    }
  }
  if (limit > 0 && bubbles.length > limit) bubbles = bubbles.slice(0, limit);
  return bubbles;
}

// P1-3 backchannel：opts 之外新增顶层 backchannel 参数（1-2 字回执，如"嗯/在听/然后呢"）。
// 有值时先发一个回执气泡（短延迟 500–799ms），再走原气泡流；回执不占 maxBubbles 配额、
// 不计入 bubbles/deliveredText（正文字段语义不变），只在返回值加 backchannelSent 标记。
// 缺省（null/空串）行为与旧版完全一致。
export async function sendHumanReply({
  gateway,
  kind,
  id,
  text,
  sticker = null,
  tts = null,
  ttsAllowed = false,
  interrupted = null,
  timing = true,
  logger = null,
  opts = null,
  backchannel = null
}) {
  const bubbles = splitBubbles(text, opts);
  const receipt = typeof backchannel === 'string' ? backchannel.trim() : '';
  if (!bubbles.length && !receipt) return { bubbles: 0, deliveredText: '', stickerSent: false, voiceSent: false, interrupted: false, backchannelSent: false };
  if (interrupted?.()) return { bubbles: 0, deliveredText: '', stickerSent: false, voiceSent: false, interrupted: true, backchannelSent: false };

  // P1-3：先发回执（短延迟；timing=false 时立即发），再走原气泡流
  let backchannelSent = false;
  if (receipt) {
    if (timing) {
      const ready = await wait(500 + hash(receipt) % 300, interrupted);
      if (!ready) return { bubbles: 0, deliveredText: '', stickerSent: false, voiceSent: false, interrupted: true, backchannelSent: false };
    }
    await gateway.sendText(kind, id, receipt);
    backchannelSent = true;
    try { logger?.info('speech.backchannel_sent', { key: `${kind}:${id}`, chars: receipt.length }); } catch { /* 日志失败不影响发送 */ }
  }

  // 只有回执没有正文（text 为空/全空白）：回执即整轮，不再等 pause
  if (!bubbles.length) {
    const stopped = Boolean(interrupted?.());
    return { bubbles: 0, deliveredText: '', stickerSent: false, voiceSent: false, interrupted: stopped, backchannelSent };
  }

  if (timing) {
    const ready = await wait(delayMs(text, { mode: 'pause', kind, hour: opts?.hour, baselineMs: opts?.baselineMs }), interrupted);
    if (!ready) return { bubbles: 0, deliveredText: '', stickerSent: false, voiceSent: false, interrupted: true, backchannelSent };
  }

  const delivered = [];
  for (let i = 0; i < bubbles.length; i += 1) {
    if (interrupted?.()) break;
    await gateway.sendText(kind, id, bubbles[i]);
    delivered.push(bubbles[i]);
    if (timing && i < bubbles.length - 1) {
      const ready = await wait(delayMs(bubbles[i], { mode: 'typing', hour: opts?.hour, baselineMs: opts?.baselineMs }), interrupted);
      if (!ready) break;
    }
  }
  const stopped = Boolean(interrupted?.());
  if (!delivered.length) return { bubbles: 0, deliveredText: '', stickerSent: false, voiceSent: false, interrupted: true, backchannelSent };

  let stickerSent = false;
  if (sticker && !stopped) {
    const emojiId = String(sticker.md5 || (String(sticker.resId || sticker.id || '').match(/[0-9a-fA-F]{32}/)?.[0]) || '');
    const segment = String(id) === 'local'
      ? { type: 'local-sticker', data: { url: sticker.url || '', text: sticker.desc || '[表情]' } }
      : emojiId
        ? { type: 'mface', data: { emojiId, emojiPackageId: String(sticker.emojiPackageId || ''), emojiKey: String(sticker.resId || sticker.id || ''), text: sticker.desc || '[表情]' } }
        : { type: 'image', data: { file: sticker.url } };
    try {
      await gateway.sendMessage(kind, id, [segment]);
      stickerSent = true;
    } catch (error) {
      logger?.warn('expression.mface_failed', { error: String(error?.message ?? error) });
      try {
        await gateway.sendMessage(kind, id, [{ type: 'image', data: { file: sticker.url } }]);
        stickerSent = true;
      } catch (fallbackError) {
        logger?.warn('expression.fallback_failed', { error: String(fallbackError?.message ?? fallbackError) });
      }
    }
    if (stickerSent) logger?.info('expression.sent', { key: `${kind}:${id}`, desc: sticker.desc });
  }

  let voiceSent = false;
  if (ttsAllowed && tts && !stopped) {
    try {
      const file = await tts.synthesize(text);
      if (file) {
        await gateway.sendMessage(kind, id, [{ type: 'record', data: { file } }]);
        voiceSent = true;
      }
    } catch (error) {
      logger?.warn('tts.failed', { key: `${kind}:${id}`, error: String(error?.message ?? error) });
    }
  }

  return { bubbles: delivered.length, deliveredText: delivered.join('\n'), stickerSent, voiceSent, interrupted: stopped, backchannelSent };
}
