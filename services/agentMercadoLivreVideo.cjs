'use strict';
// agent-ml-video-v1 (07/12/2026): vídeo do produto para a equipe de anúncios do ML do painel do CCE (pedido do dono:
// "nos anúncios estou sentindo falta dos vídeos"). Parte A: só LEITURA. Nada é enviado ao ML aqui (o envio é da Lia, Parte B).
// - resolverVideo(row): o vídeo do cadastro do MdV para o rascunho, nesta ordem:
//   1. products.video_url do próprio produto (origem 'produto');
//   2. kit de UM produto só (product_combos com um filho): o vídeo do produto (origem 'kit'; mesma regra do kit-video-inherit-v1,
//      que copia no banco a cada hora; aqui vale na hora, mesmo antes da cópia);
//   3. variação: o vídeo do pai ou de uma irmã (origem 'variacao'; igual ao resolveTikTokDraftVideoUrlVps);
//   4. o arquivo <SKU>.mp4 no servidor de vídeos (company_settings.synology_video_base_url), confirmado por HEAD (origem 'arquivo-sku').
//   Kit com produtos diferentes (capa + película) não herda: não há um vídeo que represente o kit.
// - videoNoMl(get, itemId, videoId): o que o anúncio já tem no ML. `video_id` (YouTube) o ML não aceita mais
//   (erro item.video_id.dropped: "Youtube videos are not longer supported"); clips: GET /marketplace/items/{id}/clips
//   (documentado para o Global Selling; para a conta principal o ML respondeu 403 PolicyAgent em 07/12). Só GET.
// Por quê: o card do anúncio mostra o vídeo (ou "falta vídeo") e a Lia já recebe o campo pronto para enviar o clip na Parte B.

const MARK = 'agent-ml-video-v1';
const VIDEO_BASE_PADRAO = 'https://videos.mercadodovale.com.br/';
const CACHE_CONFIG_MS = 10 * 60e3;
const texto = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const https = (v) => { try { const u = new URL(String(v || '').trim()); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };

/** HEAD no servidor de vídeos do MdV: existe e é vídeo? Falha = não tem (na dúvida, "falta vídeo"). */
async function headPadrao(url) {
  try {
    const r = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(5000) });
    return r.ok && /video/i.test(String(r.headers.get('content-type') || ''));
  } catch { return false; }
}

function createVideoResolver({ pool, head = headPadrao, now = () => Date.now() } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error('agent-ml-video: falta pool');
  const consulta = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
  let cfg = null;
  async function configVideos() {
    if (cfg && now() - cfg.em < CACHE_CONFIG_MS) return cfg.v;
    let base = VIDEO_BASE_PADRAO, ext = '.mp4';
    try {
      const [s] = await consulta('SELECT synology_video_base_url, synology_video_extension FROM company_settings LIMIT 1');
      if (https(s?.synology_video_base_url)) base = String(s.synology_video_base_url).trim().replace(/\/*$/, '/');
      const e = texto(s?.synology_video_extension, 10);
      if (/^\.?[a-z0-9]{2,5}$/i.test(e)) ext = e.startsWith('.') ? e : `.${e}`;
    } catch {}
    cfg = { em: now(), v: { base, ext } };
    return cfg.v;
  }
  const achado = (url, sku, origem) => ({ url: String(url).trim().slice(0, 500), sku: texto(String(sku || ''), 60) || null, origem });

  /** row: { id, sku, video_url, parent_id, is_combo }. Devolve { url, sku, origem } ou null. */
  async function resolverVideo(row) {
    if (!row || !row.id) return null;
    const id = String(row.id);
    const sku = String(row.sku || '').trim();
    if (https(row.video_url)) return achado(row.video_url, sku, 'produto');
    if (Number(row.is_combo)) {
      const filhos = await consulta('SELECT DISTINCT child_product_id FROM product_combos WHERE combo_product_id = ?', [id]);
      if (filhos.length === 1) {
        const [c] = await consulta('SELECT id, sku, video_url FROM products WHERE id = ? LIMIT 1', [String(filhos[0].child_product_id)]);
        if (c && https(c.video_url)) return achado(c.video_url, c.sku, 'kit');
      }
    }
    const pai = String(row.parent_id || '').trim();
    if (pai) {
      const fam = await consulta(`SELECT id, sku, video_url FROM products
        WHERE (id = ? OR parent_id = ?) AND id <> ? AND video_url IS NOT NULL AND TRIM(video_url) <> '' LIMIT 20`, [pai, pai, id]);
      const v = fam.find((f) => String(f.id) === pai && https(f.video_url)) || fam.find((f) => https(f.video_url));
      if (v) return achado(v.video_url, v.sku, 'variacao');
    }
    if (sku) {
      const { base, ext } = await configVideos();
      const url = `${base}${encodeURIComponent(sku.replace(/\s+/g, ''))}${ext}`;
      if (await head(url)) return achado(url, sku, 'arquivo-sku');
    }
    return null;
  }
  return { resolverVideo, configVideos };
}

/** O que o anúncio já tem no ML. Só GET. get = request do ML que lança {remoteStatus} no erro. */
async function videoNoMl(get, itemId, videoId = null) {
  const out = { videoId: texto(videoId == null ? '' : String(videoId), 80) || null, clips: null };
  try {
    const r = await get(`/marketplace/items/${itemId}/clips`);
    const lista = Array.isArray(r) ? r : Array.isArray(r?.clips) ? r.clips : Array.isArray(r?.results) ? r.results : [];
    out.clips = { acesso: true, total: lista.length,
      publicados: lista.filter((c) => /PUBLISHED/i.test(String(c?.moderation_status || c?.status || ''))).length,
      status: [...new Set(lista.map((c) => texto(String(c?.moderation_status || c?.status || ''), 40)).filter(Boolean))].slice(0, 5) };
  } catch (e) {
    const st = Number(e?.remoteStatus) || 0;
    out.clips = st === 404 ? { acesso: true, total: 0, publicados: 0, status: [] } : { acesso: false, status: st || null };
  }
  return out;
}

module.exports = { MARK, VIDEO_BASE_PADRAO, createVideoResolver, videoNoMl, headPadrao };
