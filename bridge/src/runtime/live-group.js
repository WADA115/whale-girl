import { atomicWriteJson, readJson } from './atomic.js';

const MAX_ROOMS = 80;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function createLiveGroup({ limit = 20, file = '', logger = null } = {}) {
  const rooms = new Map();
  let persistTimer = null;

  function load() {
    if (!file) return;
    try {
      const data = readJson(file, null);
      const source = data?.rooms && typeof data.rooms === 'object' ? data.rooms : {};
      const now = Date.now();
      for (const [key, room] of Object.entries(source)) {
        if (!room || !Array.isArray(room.lines)) continue;
        const at = Number(room.at) || 0;
        if (at && now - at > MAX_AGE_MS) continue;
        const lines = room.lines
          .map((line) => {
            if (typeof line === 'string') return { text: line, at };
            return { text: String(line?.text || ''), at: Number(line?.at) || at };
          })
          .filter((line) => line.text && (!line.at || now - line.at <= MAX_AGE_MS))
          .slice(-limit);
        if (!lines.length) continue;
        rooms.set(String(key), { name: String(room.name || ''), at, lines });
      }
    } catch (error) {
      logger?.warn('live_group.load_failed', { error: String(error?.message ?? error) });
    }
  }

  function persist() {
    if (!file) return;
    try {
      const payload = { version: 1, at: Date.now(), rooms: {} };
      for (const [key, room] of rooms) payload.rooms[key] = room;
      atomicWriteJson(file, payload);
    } catch (error) {
      logger?.warn('live_group.save_failed', { error: String(error?.message ?? error) });
    }
  }

  function schedulePersist() {
    if (!file || persistTimer) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      persist();
    }, 800);
    persistTimer.unref?.();
  }

  function trimRooms() {
    if (rooms.size <= MAX_ROOMS) return;
    const entries = [...rooms.entries()].sort((a, b) => Number(a[1].at || 0) - Number(b[1].at || 0));
    while (entries.length > MAX_ROOMS) rooms.delete(entries.shift()[0]);
  }

  function observe(message) {
    if (!message || !message.key) return;
    if (message.kind !== 'group') return;
    const text = String(message.text ?? '').trim();
    if (!text && !(message.images || []).length) return;
    const line = `${String(message.senderName || message.userId || '群友').slice(0, 24)}：${text || '[图片]'}`;
    const room = rooms.get(message.key) || { name: '', at: 0, lines: [] };
    if (message.groupName) room.name = String(message.groupName);
    room.at = Date.now();
    room.lines.push({ text: line, at: room.at });
    while (room.lines.length > limit) room.lines.shift();
    rooms.set(message.key, room);
    trimRooms();
    schedulePersist();
  }

  function recent(key) {
    return (rooms.get(key)?.lines || []).map((line) => line.text);
  }

  function name(key) {
    return rooms.get(key)?.name || '';
  }

  function flush() {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    persist();
  }

  load();
  return { observe, recent, name, flush };
}
