// 运行时游戏 wiki 查询：事实/攻略层现查不囤库。
// 并行竞速多个 wiki（Promise.any），单个 6s 超时，全失败返回空串 -> 上游记 miss。
export function createWikiLookup({ wikis = [], logger = null } = {}) {
  if (!Array.isArray(wikis) || !wikis.length) {
    return { search: async () => '', enabled: false };
  }

  async function searchOne(wiki, query, limit) {
    const api = String(wiki.api || '').replace(/\/+$/, '');
    const url = `${api}` +
      `?action=query&list=search&srsearch=${encodeURIComponent(query)}` +
      `&srlimit=${Math.max(1, Math.min(5, limit))}&format=json&srprop=snippet`;
    const headers = {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36',
      'accept-language': 'zh-CN,zh;q=0.9'
    };
    if (api.includes('/api.php')) headers.referer = `${api.slice(0, api.indexOf('/api.php'))}/`;
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) throw new Error(`http ${res.status}`);
    const data = await res.json();
    const hits = (data?.query?.search || []).filter((x) => x?.title).slice(0, limit);
    if (!hits.length) return '';
    return hits.map((h, i) => {
      const snippet = String(h.snippet || '')
        .replace(/<[^>]+>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 150);
      return `【${wiki.name || wiki.id}：${h.title}】${snippet}`;
    }).join('\n');
  }

  async function search(query, { limit = 3 } = {}) {
    const value = String(query || '').trim();
    if (!value) return '';
    try {
      return await Promise.any(wikis.map((wiki) => searchOne(wiki, value, limit)));
    } catch (error) {
      logger?.warn('wiki.lookup_failed', { error: String(error?.message ?? error) });
      return '';
    }
  }

  return { search, enabled: true };
}
