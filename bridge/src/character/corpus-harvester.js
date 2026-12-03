/**
 * Background expression harvester.
 * Pulls short human lines from Bilibili comments so the character has a
 * broader pool than just the owner's messages. It is deliberately
 * rate-limited and best-effort.
 */
export function createCorpusHarvester({
  bilibili,
  corpus,
  config = {},
  logger = null
} = {}) {
  const enabled = config.enabled !== false && Boolean(bilibili?.comments && corpus?.observeMany);
  const intervalMs = Math.max(5 * 60 * 1000, Number(config.intervalMs) || 30 * 60 * 1000);
  const maxVideos = Math.min(6, Math.max(1, Number(config.maxVideos) || 3));
  const maxComments = Math.min(20, Math.max(3, Number(config.maxComments) || 10));
  const queries = Array.isArray(config.queries) && config.queries.length
    ? config.queries.map(String).filter(Boolean).slice(0, 12)
    : ['日常吐槽', '游戏', '互联网', '生活', 'AI'];
  let timer = null;
  let running = false;
  let queryIndex = 0;

  async function runOnce() {
    if (!enabled || running) return 0;
    running = true;
    let added = 0;
    try {
      const videos = [];
      try {
        const popular = await bilibili.popular(maxVideos + 1);
        for (const item of popular || []) if (item?.bvid) videos.push(item);
      } catch (error) {
        logger?.warn('corpus.popular_failed', { error: String(error?.message ?? error) });
      }
      try {
        const query = queries[queryIndex % queries.length];
        queryIndex += 1;
        const found = await bilibili.search(query, 2);
        for (const item of found || []) if (item?.bvid) videos.push(item);
      } catch (error) {
        logger?.warn('corpus.search_failed', { error: String(error?.message ?? error) });
      }

      const seen = new Set();
      for (const video of videos) {
        if (seen.has(video.bvid)) continue;
        if (seen.size >= maxVideos) break;
        seen.add(video.bvid);
        try {
          const result = await bilibili.comments(video.bvid, maxComments);
          added += corpus.observeMany((result?.list || []).map((item) => ({
            text: item.text,
            source: 'bilibili-comment',
            platform: 'bilibili'
          })));
        } catch (error) {
          logger?.warn('corpus.comments_failed', { bvid: video.bvid, error: String(error?.message ?? error) });
        }
      }
      logger?.info('corpus.harvested', { videos: seen.size, added });
      return added;
    } finally {
      running = false;
    }
  }

  function start() {
    if (!enabled) return false;
    if (timer) return true;
    const first = setTimeout(() => { runOnce(); }, 12_000);
    first.unref?.();
    timer = setInterval(() => { runOnce(); }, intervalMs);
    timer.unref?.();
    return true;
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { start, stop, runOnce };
}
