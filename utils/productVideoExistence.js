// product-video-exists-v1 (07/12/2026, pedido do dono): o botão "VÍDEO" só aparece quando o arquivo existe de verdade,
// e a gravação automática de <SKU>.mp4 só acontece quando o arquivo existe.
// A checagem é a da API /check-video (com cache no servidor e no navegador: vpsApiService.checkVideoBySku),
// a mesma que o painel e o robô já usam. Link de fora do CDN (YouTube etc.) não é checado.

export const CATALOG_VIDEO_HOST = 'videos.mercadodovale.com.br';

export function isCatalogCdnVideoUrl(url) {
  try { return new URL(String(url || '')).hostname === CATALOG_VIDEO_HOST; } catch { return false; }
}

async function confirmed(fn, value) {
  const clean = String(value || '').trim();
  if (!clean || typeof fn !== 'function') return null;
  try {
    const result = await fn(clean);
    return result && result.exists && result.url ? String(result.url) : null;
  } catch {
    return null;
  }
}

/**
 * Endereço do vídeo para mostrar no site, ou null (sem botão "VÍDEO").
 * ownUrl: vídeo do produto (video_url ou marketing_video_url). siblings: variações irmãs já na ordem de preferência.
 * checkUrl: confere um link do CDN (/check-video-url, HEAD com cache). checkSku: confere <SKU>.mp4 (/check-video).
 */
export async function resolveDisplayVideoUrl({ ownUrl, sku, siblings = [], checkUrl, checkSku, isCancelled = () => false }) {
  const own = String(ownUrl || '').trim();
  if (own && !isCatalogCdnVideoUrl(own)) return own;
  if (own) {
    const verified = (await confirmed(checkUrl, own)) || (await confirmed(checkSku, sku));
    if (isCancelled()) return null;
    if (verified) return verified;
  }
  for (const sibling of siblings) {
    const siblingUrl = String(sibling?.video_url || '').trim();
    if (!siblingUrl) continue;
    if (!isCatalogCdnVideoUrl(siblingUrl)) return siblingUrl;
    const verified = await confirmed(checkUrl, siblingUrl);
    if (isCancelled()) return null;
    if (verified) return verified;
  }
  if (own) return null; // o SKU já foi conferido acima
  const bySku = await confirmed(checkSku, sku);
  return isCancelled() ? null : bySku;
}

/** Link automático de vídeo na gravação: só com o arquivo confirmado; senão null ("sem vídeo"). */
export async function resolveAutoVideoUrl({ sku, check }) {
  return confirmed(check, sku);
}
