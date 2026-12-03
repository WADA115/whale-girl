// 宠物事件流（长轮询）：core → Unity 桌宠的实时通道。
// 事件只增不减：{seq, at, kind, text?, via?, emotion?, intensity?, pinned?}
// - say      她发出了一条回复（QQ 私聊/群/面板）
// - incoming 收到消息（QQ 私聊/群）
// - mood     情绪变化（与 pet-emotion hub 同源）
// - notify   自主消息（钉住气泡，用户手动关闭）
// - command  托盘/面板命令（cockpit/quiet/clickthrough）
// Unity 端：GET /api/pet/events?since=<seq>&wait=<ms>，x-panel-token 鉴权。
// seq 持久化到文件：核心重启后序号单调不回退，桌宠游标永远有效。
import fs from 'node:fs';
import { atomicWriteJson } from './atomic.js';

export function createPetEvents({ logger = null, maxEvents = 200, waitMs = 20000, file = null } = {}) {
  let seq = 0;
  try {
    if (file && fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (raw && Number.isFinite(Number(raw.seq))) seq = Math.max(0, Number(raw.seq));
    }
  } catch (error) {
    try { logger?.warn?.('pet_events.seq_load_failed', { error: String(error?.message ?? error) }); } catch { /* never throw */ }
  }
  const ring = [];
  const waiters = new Set();

  const warn = (event, error) => { try { logger?.warn?.(event, { error: String(error?.message ?? error) }); } catch { /* never throw */ } };

  let saveTimer = null;
  function persist() {
    if (!file) return;
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try { atomicWriteJson(file, { seq }); } catch (error) { warn('pet_events.persist_failed', error); }
    }, 500);
    saveTimer.unref?.();
  }

  function emit(kind, data = {}) {
    try {
      const event = {
        seq: ++seq,
        at: Date.now(),
        kind: String(kind || 'unknown').slice(0, 32)
      };
      const text = String(data.text ?? '');
      if (text) event.text = text.slice(0, 512);
      const via = String(data.via ?? '');
      if (via) event.via = via.slice(0, 32);
      const emotion = String(data.emotion ?? '');
      if (emotion) event.emotion = emotion.slice(0, 32);
      const intensity = Number(data.intensity);
      if (Number.isFinite(intensity)) event.intensity = Math.min(1, Math.max(0, intensity));
      if (data.pinned) event.pinned = true;
      ring.push(event);
      if (ring.length > Math.max(1, Number(maxEvents) || 200)) ring.splice(0, ring.length - maxEvents);
      persist();
      for (const waiter of [...waiters]) {
        if (waiter.afterSeq < seq) {
          clearTimeout(waiter.timer);
          waiters.delete(waiter);
          waiter.resolve();
        }
      }
      return event;
    } catch (error) {
      warn('pet_events.emit_failed', error);
      return null;
    }
  }

  function collect(afterSeq) {
    const since = Number(afterSeq) || 0;
    const events = ring.filter((event) => event.seq > since).slice(-100);
    return { events, next: seq };
  }

  function waitFor(afterSeq, timeoutMs = waitMs) {
    const since = Number(afterSeq) || 0;
    if (seq > since) return Promise.resolve();
    return new Promise((resolve) => {
      const waiter = { afterSeq: since, resolve };
      waiter.timer = setTimeout(() => {
        waiters.delete(waiter);
        resolve();
      }, Math.min(Math.max(Number(timeoutMs) || waitMs, 100), 60_000));
      waiter.timer.unref?.();
      waiters.add(waiter);
    });
  }

  return { emit, collect, waitFor, snapshot: () => ({ next: seq, buffered: ring.length }) };
}

let hub = null;

export function getPetEventsHub() {
  return hub;
}

export function attachPetEvents(instance) {
  hub = instance;
}
