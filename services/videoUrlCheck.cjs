'use strict';
// product-video-exists-v1 (07/12/2026, pedido do dono): GET /check-video-url?url=<link do CDN de vídeos>
// confere se o arquivo existe (HEAD) antes do site mostrar o botão "VÍDEO". Só aceita o CDN da loja (sem SSRF).
// Cache em memória: existe = 60 min, não existe = 10 min (o mesmo jeito do /check-video por SKU).
const MARK = 'product-video-exists-v1';
const HOST = 'videos.mercadodovale.com.br';
const TTL_EXISTS_MS = 60 * 60 * 1000;
const TTL_MISSING_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 5000;

function normalizeCatalogVideoUrl(raw) {
  try {
    const url = new URL(String(raw || '').trim());
    if (url.protocol !== 'https:' || url.hostname !== HOST || url.username || url.password || url.port) return null;
    if (!/\.(mp4|webm|mov|m4v)$/i.test(url.pathname)) return null;
    url.hash = '';
    return url.toString();
  } catch { return null; }
}

function createVideoUrlChecker({ fetchImpl = fetch, now = () => Date.now(), timeoutMs = 3000 } = {}) {
  const cache = new Map();
  return async function checkVideoUrl(raw) {
    const url = normalizeCatalogVideoUrl(raw);
    if (!url) return { exists: false, url: null, invalid: true };
    const hit = cache.get(url);
    if (hit && now() - hit.at < (hit.exists ? TTL_EXISTS_MS : TTL_MISSING_MS)) return { exists: hit.exists, url: hit.exists ? url : null };
    let exists = false;
    try {
      const res = await fetchImpl(url, { method: 'HEAD', signal: AbortSignal.timeout(timeoutMs) });
      exists = Boolean(res && res.ok);
      if (!exists && res && res.status !== 404) return { exists: false, url: null, transient: true }; // erro do CDN: não guarda
    } catch {
      return { exists: false, url: null, transient: true };
    }
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
    cache.set(url, { exists, at: now() });
    return { exists, url: exists ? url : null };
  };
}

function registerVideoUrlCheck(fastify, options = {}) {
  const checkVideoUrl = createVideoUrlChecker(options);
  fastify.get('/check-video-url', { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (req, reply) => {
    const result = await checkVideoUrl(req.query && req.query.url);
    if (result.invalid) return reply.code(400).send({ error: 'url do CDN de vídeos obrigatória', exists: false });
    reply.header('Cache-Control', result.transient ? 'no-store' : 'public, max-age=300');
    return { exists: result.exists, url: result.url };
  });
  return checkVideoUrl;
}

module.exports = { registerVideoUrlCheck, createVideoUrlChecker, normalizeCatalogVideoUrl, MARK };
