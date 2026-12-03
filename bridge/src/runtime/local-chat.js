import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

export function createLocalChat({ gateway, dispatch, media = null, history = null, logger = null, timeoutMs = 45000, maxQueue = 2 } = {}) {
  const turnContext = new AsyncLocalStorage();
  const originalSendText = gateway.sendText.bind(gateway);
  const originalSendMessage = gateway.sendMessage.bind(gateway);
  let active = null;
  let finishActive = null;
  let queued = 0;
  let chain = Promise.resolve();

  gateway.sendText = async (kind, id, text) => {
    if (String(id) !== 'local') return originalSendText(kind, id, text);
    if (!active || active.closed || turnContext.getStore() !== active.turnId) {
      logger?.warn('local_chat.no_active_turn', { kind: 'text', inTurn: Boolean(turnContext.getStore()) });
      return { ok: false, reason: 'no-active-turn' };
    }
    active.push(String(text ?? ''));
    return { ok: true };
  };

  gateway.sendMessage = async (kind, id, segments) => {
    if (String(id) !== 'local') return originalSendMessage(kind, id, segments);
    if (!active || active.closed || turnContext.getStore() !== active.turnId) {
      logger?.warn('local_chat.no_active_turn', { kind: 'segments', inTurn: Boolean(turnContext.getStore()) });
      return { ok: false, reason: 'no-active-turn' };
    }
    await active.pushSegments(segments);
    return { ok: true };
  };

  gateway.endLocalTurn = () => {
    const finish = finishActive;
    finishActive = null;
    if (finish) {
      try { finish(); } catch { /* best-effort */ }
    }
  };

  const EXT_MIME = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.gif': 'image/gif', '.webp': 'image/webp',
    '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.webm': 'audio/webm', '.m4a': 'audio/mp4'
  };
  function mimeForPath(raw, fallback) {
    const ext = path.extname(String(raw || '')).toLowerCase();
    return EXT_MIME[ext] || fallback;
  }

  async function cacheSegment(segment) {
    if (!media) return null;
    const type = String(segment?.type || '');
    const data = segment?.data || {};
    try {
      const file = String(data.file || '');
      const url = String(data.url || '');
      const isRemote = /^https?:/i.test(url) || /^data:/i.test(url);
      const ingest = async (kind, mime, name) => {
        if (file) {
          return media.addBuffer({ scope: 'her', kind, buffer: fs.readFileSync(file), mime: mimeForPath(file, mime), name });
        }
        if (isRemote) return media.addUrl({ scope: 'her', kind, url, mime, name });
        if (url) {
          return media.addBuffer({ scope: 'her', kind, buffer: fs.readFileSync(url), mime: mimeForPath(url, mime), name });
        }
        return null;
      };
      if (type === 'record') {
        const item = await ingest('voice', 'audio/wav', 'voice.wav');
        if (!item) return null;
        return { kind: 'voice', url: item.url, mime: item.mime };
      }
      if (type === 'image' || type === 'local-sticker' || type === 'mface') {
        if (!file && !url) return null;
        const kind = type === 'image' ? 'image' : 'sticker';
        const item = await ingest(kind, '', kind === 'sticker' ? 'sticker' : 'image');
        if (!item) return null;
        return { kind, url: item.url, mime: item.mime };
      }
    } catch (error) {
      logger?.warn('local_chat.media_cache_failed', { type, error: String(error?.message ?? error) });
      return null;
    }
    return null;
  }

  function run(text, attachments = [], origin = '') {
    return new Promise((resolve) => {
      const chunks = [];
      const output = [];
      let settled = false;
      let timer = null;
      let deadline = null;
      let turn = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (deadline) clearTimeout(deadline);
        if (turn) turn.closed = true;
        if (active === turn) active = null;
        if (finishActive === finish) finishActive = null;
        const reply = chunks.join('\n').trim();
        history?.add?.({ role: 'assistant', text: reply, segments: output });
        resolve({ ok: true, reply, segments: output });
      };
      turn = {
        turnId: crypto.randomUUID(),
        closed: false,
        push(value) {
          if (turn.closed) return;
          const body = String(value ?? '').trim();
          if (!body) return;
          chunks.push(body);
          if (timer) clearTimeout(timer);
          timer = setTimeout(finish, 5000);
        },
        async pushSegments(segments) {
          for (const seg of Array.isArray(segments) ? segments : []) {
            if (turn.closed) return;
            const cached = await cacheSegment(seg);
            if (turn.closed) return;
            if (cached?.url) output.push(cached);
            // Image/sticker/voice payloads belong in `segments`; never mirror
            // them into the text reply as literal "[图片]" / "[语音]" markers.
          }
          if (turn.closed) return;
          if (timer) clearTimeout(timer);
          timer = setTimeout(finish, 5000);
        }
      };
      active = turn;
      finishActive = finish;

      const base = origin || 'http://127.0.0.1:3201';
      const segments = [];
      for (const attachment of Array.isArray(attachments) ? attachments : []) {
        const kind = String(attachment?.kind || 'image');
        const url = String(attachment?.url || '');
        if (!url) continue;
        let absolute = url;
        try { absolute = new URL(url, base).href; } catch { /* best-effort */ }
        if (kind === 'voice') segments.push({ type: 'record', data: { url: absolute } });
        else segments.push({ type: 'image', data: { file: absolute } });
      }
      history?.add?.({ role: 'user', text: String(text ?? ''), segments: attachments });
      const message = {
        kind: 'private',
        id: 'local',
        key: 'private:local',
        userId: 'local',
        selfId: String(gateway.selfId || ''),
        messageId: `local-${Date.now()}`,
        text: String(text ?? ''),
        segments,
        images: segments.filter((seg) => seg.type === 'image').map((seg) => seg.data),
        voices: segments.filter((seg) => seg.type === 'record').map((seg) => seg.data),
        at: [],
        senderName: '主人',
        local: true,
        raw: null
      };
      Promise.resolve()
        .then(() => turnContext.run(turn.turnId, () => dispatch(message)))
        .catch((error) => {
          logger?.warn('local_chat.dispatch_failed', { error: String(error?.message ?? error) });
          finish();
        });
      deadline = setTimeout(() => { if (!settled) { finish(); logger?.warn('local_chat.timeout', {}); } }, timeoutMs);
    });
  }

  function send(text, attachments = [], options = {}) {
    if (queued >= Math.max(1, Number(maxQueue) || 2)) {
      logger?.warn('local_chat.queue_full', { queued });
      return Promise.resolve({ ok: false, error: 'busy', reason: 'busy' });
    }
    queued += 1;
    const job = chain.then(() => run(text, attachments, options.origin || ''));
    chain = job.catch(() => {});
    return job.finally(() => { queued = Math.max(0, queued - 1); });
  }

  return { send };
}
