import fs from 'node:fs';

// 待审核梗队列：misslog 里反复被问、网上查过但还没人工确认的条目。
// 运行时只读：查到时给出“查过但没最终确认”的有来源回答，而不是硬编。
// 入库由 scripts/approve-pending-memes.mjs 完成。
export function createPendingMemes({ file = '', logger = null } = {}) {
  function read() {
    try {
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(doc?.items) ? doc.items : [];
    } catch {
      return [];
    }
  }

  function search(query) {
    const value = String(query || '').trim();
    if (!value) return '';
    const hit = read().find((item) => {
      const title = String(item.title || '').trim();
      if (!title) return false;
      if (value.includes(title)) return true;
      const aliases = String(item.aliases || '').split(/[,，、\s]+/).filter((x) => x.length >= 2);
      return aliases.some((alias) => value.includes(alias));
    });
    if (!hit) return '';
    const summary = String(hit.summary || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    const source = String(hit.source || '网上查的').replace(/\s+/g, ' ').trim().slice(0, 120);
    return `【梗：${hit.title}】释义：${summary}（我查过但还没完全确认，来源：${source}，先当参考）`;
  }

  return { search, read };
}
