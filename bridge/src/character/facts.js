import fs from 'node:fs';
import path from 'node:path';

// 个人记事：主人明确说“记住/帮我记”时存下；“忘掉/别记了”时删除。
// 只在私聊注入（和 memorySummary 一样），备忘只在相关话题自然带出。
export function createFacts({ file = '', logger = null } = {}) {
  function read() {
    try {
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(doc?.items) ? doc : { items: [] };
    } catch {
      return { items: [] };
    }
  }

  function write(doc) {
    try {
      if (file) fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n', 'utf8');
    } catch (error) {
      logger?.warn('facts.write_failed', { error: String(error?.message ?? error) });
    }
  }

  function list(limit = 12) {
    const { items } = read();
    return items.slice(-Math.max(1, Math.min(50, Number(limit) || 12)));
  }

  function add(text) {
    const value = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!value) return false;
    const doc = read();
    const items = doc.items || [];
    if (items.some((item) => String(item.text) === value)) return false;
    items.push({ text: value, at: Date.now() });
    if (items.length > 200) items.splice(0, items.length - 200);
    doc.items = items;
    write(doc);
    return true;
  }

  function removeLike(text) {
    const value = String(text || '').replace(/\s+/g, ' ').trim();
    if (!value) return 0;
    const doc = read();
    const items = doc.items || [];
    const next = items.filter((item) => !String(item.text).includes(value));
    const removed = items.length - next.length;
    if (removed) {
      doc.items = next;
      write(doc);
    }
    return removed;
  }

  function describe({ limit = 12 } = {}) {
    const items = list(limit);
    if (!items.length) return '';
    return `主人让你记住的备忘：\n${items.map((item) => `- ${item.text}`).join('\n')}\n（备忘只在相关话题里自然带一句，不要主动报清单，也不要说“备忘”这个词。）`;
  }

  return { list, add, removeLike, describe };
}
