import fs from 'node:fs';
import path from 'node:path';

/**
 * Small persistent social graph.
 * It tracks who people are to her, how often they talk, and a rough
 * relationship stance. It does not make decisions for her.
 */
export function createSocialGraph({ file = '', logger = null, ownerId = '', otherBots = [] } = {}) {
  let data = {};
  try {
    if (file && fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
  } catch {
    data = {};
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
  const owner = String(ownerId || '').trim();
  const bots = new Set((Array.isArray(otherBots) ? otherBots : []).map((x) => String(x).toLowerCase()));

  function persist() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
    } catch (error) {
      logger?.warn('social.write_failed', { error: String(error?.message ?? error) });
    }
  }

  function kindOf(id, name) {
    if (owner && id === owner) return 'owner';
    if (bots.has(String(name || '').toLowerCase())) return 'other-bot';
    return '';
  }

  function baseline(kind) {
    if (kind === 'owner') return { affinity: 85, trust: 80 };
    if (kind === 'other-bot') return { affinity: 15, trust: 20 };
    return { affinity: 50, trust: 50 };
  }

  function observe({ id = '', name = '', key = '', text = '' } = {}) {
    const uid = String(id || '').trim();
    if (!uid) return;
    const body = String(text || '');
    const current = data[uid] || {
      id: uid, name: String(name || '').slice(0, 32), kind: '', keys: [],
      firstAt: Date.now(), lastAt: 0, count: 0, directCount: 0, groupCount: 0,
      affinity: 50, trust: 50, notes: []
    };
    if (name) current.name = String(name).slice(0, 32);
    if (!current.kind) current.kind = kindOf(uid, name) || (String(key).startsWith('group:') ? 'group' : 'private');
    if (key && !current.keys.includes(key)) current.keys = [...current.keys, key].slice(-8);
    current.lastAt = Date.now();
    current.lastText = body.replace(/\s+/g, ' ').trim().slice(0, 50);
    current.count = Number(current.count || 0) + 1;
    if (String(key).startsWith('group:')) current.groupCount = Number(current.groupCount || 0) + 1;
    else current.directCount = Number(current.directCount || 0) + 1;
    const base = baseline(current.kind);
    let bump = 0.4;
    if (/\b(谢谢|谢了|辛苦|厉害|可爱|喜欢|贴贴|抱抱|晚安|早安)\b/.test(body)) bump += 0.8;
    if (/(滚|闭嘴|傻|蠢|垃圾|废物|烦死|别来|别烦)/.test(body)) bump -= 1.2;
    current.affinity = Math.max(0, Math.min(100, Number(current.affinity || base.affinity) + bump));
    current.trust = Math.max(0, Math.min(100, Number(current.trust || base.trust) + bump * 0.6));
    if (current.count === 1) {
      current.affinity = base.affinity;
      current.trust = base.trust;
    }
    data[uid] = current;
    persist();
    return current;
  }

  function label(person) {
    if (!person) return '';
    if (person.kind === 'owner') return '主人';
    if (person.kind === 'other-bot') return '别的 AI';
    const direct = Number(person.directCount || 0);
    if (direct <= 0 && Number(person.groupCount || 0) > 0) return '只在群里见过的人';
    if ((person.count || 0) >= 15 && direct >= 3) return '聊过很多次的熟人';
    if ((person.count || 0) >= 3) return '聊过几次的人';
    if ((person.count || 0) >= 1) return '刚认识，还不算熟';
    return '还没说过话的人';
  }

  function describe({ id = '', name = '', key = '', groupLines = [] } = {}) {
    const person = data[String(id || '')];
    const parts = [];
    if (person) {
      parts.push(`你现在在跟${person.name || name || '这个人'}说话。关系上，他是${label(person)}。`);
      if (person.kind === 'owner') parts.push('你对他偏心、护短，嘴硬但会往他那边站。');
      else if (person.kind === 'other-bot') parts.push('你知道他是别的 AI；对他不用客气，但只骂输出，不骂背后的人。');
      else parts.push('他在群里/私聊里；保持你自己的分寸，不用一上来就掏心。');
      if (person.lastText) parts.push(`他上次说：${person.lastText}`);
      const notes = (person.notes || []).slice(-3).map((x) => x.text).filter(Boolean);
      if (notes.length) parts.push(`你记得：${notes.join(' / ')}`);
    } else if (name) {
      parts.push(`你还在跟${name}说话，但你对这个人没什么印象。`);
    }
    const members = [...new Set((groupLines || []).map((line) => String(line).split('：')[0]).filter(Boolean))].slice(0, 8);
    if (members.length) parts.push(`这个场景里还有：${members.join('、')}。`);
    return parts.join('\n').slice(0, 900);
  }

  function list() {
    return Object.values(data)
      .filter((person) => Number(person.count || 0) > 0)
      .map((person) => {
        const keys = Array.isArray(person.keys) ? person.keys : [];
        const directCount = Number(person.directCount || (keys.some((key) => String(key).startsWith('private:')) ? person.count : 0));
        const groupCount = Number(person.groupCount || (keys.some((key) => String(key).startsWith('group:')) ? person.count : 0));
        return { ...person, directCount, groupCount };
      })
      .sort((a, b) => Number(b.lastAt || 0) - Number(a.lastAt || 0));
  }

  return { observe, describe, list };
}
