import { createHash } from 'node:crypto';

/**
 * Ollama 嵌入封装：供记忆库迁移与统一检索共用。
 * 签名与 transcript-retrieval.js 内的 embed() 一致：embedFn(texts[]) → vectors[][]。
 * 任何失败都不上抛（返回空数组），调用方自行降级。
 */
export function createOllamaEmbedder({
  url = 'http://127.0.0.1:11434',
  model = 'bge-m3',
  timeoutMs = 6000,
  batchSize = 32,
  logger = null
} = {}) {
  const base = String(url || '').replace(/\/+$/, '');
  const cache = new Map();

  function keyOf(text) {
    return createHash('sha256').update(String(text ?? '')).digest('hex').slice(0, 24);
  }

  async function embedBatch(texts) {
    const response = await fetch(`${base}/api/embed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, input: texts }),
      signal: AbortSignal.timeout(Number(timeoutMs) || 6000)
    });
    if (!response.ok) throw new Error(`embed http ${response.status}`);
    const data = await response.json();
    return Array.isArray(data?.embeddings) ? data.embeddings : [];
  }

  async function embed(texts) {
    const input = (Array.isArray(texts) ? texts : []).map((text) => String(text ?? '').slice(0, 1200));
    const out = new Array(input.length).fill(null);
    const pending = [];
    for (let i = 0; i < input.length; i += 1) {
      const hash = keyOf(input[i]);
      const hit = cache.get(hash);
      if (Array.isArray(hit)) out[i] = hit;
      else pending.push({ i, hash, text: input[i] });
    }
    for (let start = 0; start < pending.length; start += Math.max(1, Number(batchSize) || 32)) {
      const chunk = pending.slice(start, start + Math.max(1, Number(batchSize) || 32));
      try {
        const vectors = await embedBatch(chunk.map((item) => item.text));
        for (let j = 0; j < chunk.length && j < vectors.length; j += 1) {
          if (Array.isArray(vectors[j]) && vectors[j].length) {
            out[chunk[j].i] = vectors[j];
            if (cache.size < 4000) cache.set(chunk[j].hash, vectors[j]);
          }
        }
      } catch (error) {
        logger?.warn('memory.embed_failed', { error: String(error?.message ?? error), batch: chunk.length });
        break;
      }
    }
    return out;
  }

  return { embed };
}
