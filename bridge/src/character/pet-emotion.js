import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from '../runtime/atomic.js';
import { TEXT_REACTION_RULES } from './expression.js';

const EMOTIONS = new Set(['calm', 'anxious', 'angry', 'sad', 'affection']);
const SOURCE_WEIGHT = { reply: 1.0, incoming: 0.8 };
const DEFAULT_WEIGHT = 0.7;
const STALE_MS = 15 * 60 * 1000;

// Reuse the exact shared regexes from expression.js where a sticker rule maps
// to a pet emotion; fall back to an equivalent literal if the shared table
// ever changes shape. None of these regexes carry the /g or /y flags, so
// RegExp.test is stateless and safe to share across consumers.
function shared(source) {
  const found = TEXT_REACTION_RULES.find((rule) => rule?.re?.source === source);
  return found ? found.re : new RegExp(source);
}

// Priority order matters: affection > angry > sad > anxious, then calm.
const EMOTION_RULES = [
  {
    emotion: 'affection',
    patterns: [
      { re: shared('(笑死|哈哈哈|草)'), boost: 0.5 },
      { re: shared('(喜欢|爱你|贴贴|抱抱)'), boost: 0.75 },
      { re: /(亲亲|么么|mua|啵啵|好可爱)/i, boost: 0.7 }
    ]
  },
  {
    emotion: 'angry',
    patterns: [
      { re: shared('(不服|生气|红温)'), boost: 0.75 },
      { re: /(滚|烦死|烦人|讨厌|闭嘴|欠揍|垃圾|辣鸡)/, boost: 0.8 }
    ]
  },
  {
    emotion: 'sad',
    patterns: [
      { re: shared('(委屈|难过|想哭)'), boost: 0.7 },
      { re: /(哭了|伤心|好累|心累|emo|破防)/, boost: 0.65 }
    ]
  },
  {
    emotion: 'anxious',
    patterns: [
      { re: /(害怕|担心|焦虑|不安|紧张|恐惧|怕)/, boost: 0.65 }
    ]
  }
];

export function classifyEmotion(text) {
  try {
    const value = String(text ?? '');
    if (!value.trim()) return { emotion: 'calm', intensity: 0.1 };
    for (const rule of EMOTION_RULES) {
      let intensity = 0;
      for (const pattern of rule.patterns) {
        if (pattern.re.test(value) && pattern.boost > intensity) intensity = pattern.boost;
      }
      if (intensity > 0) return { emotion: rule.emotion, intensity: Math.min(1, intensity) };
    }
    return { emotion: 'calm', intensity: 0.1 };
  } catch {
    return { emotion: 'calm', intensity: 0.1 };
  }
}

export function createPetEmotion({ file = path.join(process.cwd(), 'state', 'pet-emotion.json'), logger = null } = {}) {
  let memory = null;
  let loaded = false;

  const warn = (event, error) => { try { logger?.warn?.(event, { error: String(error?.message ?? error) }); } catch { /* never throw */ } };
  const info = (event, fields) => { try { logger?.info?.(event, fields); } catch { /* never throw */ } };

  function load() {
    if (loaded) return memory;
    loaded = true;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (raw && typeof raw === 'object' && EMOTIONS.has(raw.emotion)) {
        memory = {
          emotion: raw.emotion,
          intensity: Math.min(1, Math.max(0, Number(raw.intensity) || 0)),
          source: String(raw.source || ''),
          at: Number(raw.at) || 0,
          updatedAt: Number(raw.updatedAt) || Number(raw.at) || 0
        };
      }
    } catch {
      memory = null;
    }
    return memory;
  }

  function persist(next) {
    try {
      atomicWriteJson(file, next);
    } catch (error) {
      warn('pet_emotion.write_failed', error);
    }
  }

  function note({ text = '', source = 'incoming', at = Date.now() } = {}) {
    try {
      const result = classifyEmotion(text);
      const weight = Number(SOURCE_WEIGHT[source] ?? DEFAULT_WEIGHT);
      const weighted = Math.min(1, result.intensity * weight);
      const current = load();
      const stale = !current || (at - (Number(current.at) || 0)) > STALE_MS;
      if (!stale && weighted <= Number(current.intensity || 0)) return current;
      const next = {
        emotion: result.emotion,
        intensity: Math.round(weighted * 100) / 100,
        source: String(source || ''),
        at: Number(at) || Date.now(),
        updatedAt: Number(at) || Date.now()
      };
      memory = next;
      persist(next);
      info('pet_emotion.updated', { emotion: next.emotion, intensity: next.intensity, source: next.source });
      return next;
    } catch (error) {
      warn('pet_emotion.note_failed', error);
      return null;
    }
  }

  function current() {
    try { return load(); } catch { return null; }
  }

  return { note, current };
}

let hub = null;

export function getPetEmotionHub() {
  if (hub) return hub;
  hub = createPetEmotion({
    file: path.join(process.cwd(), 'state', 'pet-emotion.json'),
    logger: console
  });
  return hub;
}
