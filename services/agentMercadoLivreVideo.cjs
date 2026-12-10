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

/**
 * agent-ml-video-subir-v1 (07/12/2026, lista "🎬 Vídeos para subir no ML" do painel do CCE): no Brasil o ML NÃO deixa ler nem
 * enviar clip pela API (GET/POST /marketplace/items/{id}/clips = 403 PolicyAgent; o assistente de Developers do ML confirmou).
 * Mas a "qualidade do anúncio" (GET /item/{id}/performance, testado em 07/12 com o token da conta) traz a variável UP_SHORTS
 * ("Crie um vídeo para não perder vendas"): regra UP_HAS_SHORTS COMPLETED = o anúncio TEM vídeo (clip); PENDING = não tem;
 * regra UP_SHORTS_REJECTED pendente = o ML recusou o vídeo. `calculated_at` = quando o ML recalculou (pode atrasar).
 * Amostra de 07/12 (52 anúncios ativos): 33 com vídeo, 8 sem, 11 sem nota (404). Só leitura.
 */
function clipPelaNota(perf) {
  const vars = (Array.isArray(perf?.buckets) ? perf.buckets : []).flatMap((b) => (Array.isArray(b?.variables) ? b.variables : []));
  const v = vars.find((x) => x?.key === 'UP_SHORTS');
  const calc = (x) => { const t = Date.parse(String(x || '')); return Number.isFinite(t) ? t : null; };
  if (!v) return { estado: 'desconhecido', calculadoEm: calc(perf?.calculated_at), motivo: 'a nota do anúncio não traz o item de vídeo' };
  const regras = Array.isArray(v.rules) ? v.rules : [];
  const st = (r) => String(r?.status || '').toUpperCase();
  const tem = regras.find((r) => r?.key === 'UP_HAS_SHORTS');
  const rec = regras.find((r) => r?.key === 'UP_SHORTS_REJECTED');
  const em = calc(v.calculated_at) ?? calc(perf?.calculated_at);
  if (rec && st(rec) === 'PENDING') return { estado: 'recusado', calculadoEm: em, motivo: texto(rec?.wordings?.title, 200) || 'o ML recusou o vídeo' };
  if (tem && st(tem) === 'COMPLETED') return { estado: 'tem', calculadoEm: em };
  if (tem && st(tem) === 'PENDING') return { estado: 'nao-tem', calculadoEm: em };
  return { estado: 'desconhecido', calculadoEm: em, motivo: 'a regra de vídeo veio sem status' };
}
/** Clip pela nota do anúncio. 429 sobe (quem chama trata); outro erro = desconhecido com o motivo. Só GET. */
async function clipNoMl(get, itemId) {
  try { return clipPelaNota(await get(`/item/${itemId}/performance`)); }
  catch (e) {
    const st = Number(e?.remoteStatus) || 0;
    if (st === 429) throw e;
    return { estado: 'desconhecido', calculadoEm: null, motivo: st === 404 ? 'o ML não tem a nota deste anúncio (404)' : `o ML não respondeu a nota (${st || 'erro'})` };
  }
}

/** ml-qualidade-v1 (10/12/2026, dono: "tem como retornar com a nota do próprio anúncio de acordo com a plataforma?"):
 *  a nota de qualidade do ML (GET /item/{id}/performance): 0–100, nível (Básica/Satisfatória/Profissional) e o que falta (regras PENDING). Pura. */
function qualidadePelaNota(perf) {
  const calc = (x) => { const t = Date.parse(String(x || '')); return Number.isFinite(t) ? t : null; };
  const n = Number(perf?.score);
  const pendentes = [];
  for (const b of Array.isArray(perf?.buckets) ? perf.buckets : []) {
    for (const v of Array.isArray(b?.variables) ? b.variables : []) {
      for (const r of Array.isArray(v?.rules) ? v.rules : []) {
        if (String(r?.status || '').toUpperCase() !== 'PENDING') continue;
        const titulo = texto(r?.wordings?.title, 160) || texto(v?.title, 160) || texto(String(r?.key || ''), 80);
        if (titulo && !pendentes.some((p) => p.titulo === titulo)) pendentes.push({ titulo, grupo: texto(b?.title, 60) || texto(String(b?.key || ''), 40) || null });
      }
    }
  }
  return { score: Number.isFinite(n) ? Math.round(n) : null, nivel: texto(perf?.level_wording, 40) || texto(perf?.level, 40) || null,
    calculadoEm: calc(perf?.calculated_at), pendentes: pendentes.slice(0, 8) };
}
/** Nota de qualidade do anúncio no ML. 429 sobe; outro erro = {score: null, motivo}. Só GET. */
async function qualidadeNoMl(get, itemId) {
  try { return qualidadePelaNota(await get(`/item/${itemId}/performance`)); }
  catch (e) {
    const st = Number(e?.remoteStatus) || 0;
    if (st === 429) throw e;
    return { score: null, nivel: null, calculadoEm: null, pendentes: [], motivo: st === 404 ? 'o ML não tem a nota deste anúncio (404)' : `o ML não respondeu a nota (${st || 'erro'})` };
  }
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
  // agent-ml-video-subir-v1: sem acesso aos clips, a nota do anúncio diz se ele tem vídeo
  if (!out.clips?.acesso) { try { out.nota = await clipNoMl(get, itemId); } catch { out.nota = { estado: 'desconhecido', calculadoEm: null, motivo: 'o ML limitou as chamadas (429)' }; } }
  return out;
}

module.exports = { MARK, VIDEO_BASE_PADRAO, createVideoResolver, videoNoMl, headPadrao, clipPelaNota, clipNoMl, qualidadePelaNota, qualidadeNoMl };
