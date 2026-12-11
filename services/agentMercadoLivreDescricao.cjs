'use strict';

// agent-ml-descricao-v1 (07/12/2026): rotas do monitor ML para a Débora da Descrição (painel do CCE 1.43.0). Pedido do dono.
// Só LEITURA. Nada é publicado nem alterado no ML: este módulo só faz GET (tmp-tests/agent-ml-descricao.test.cjs prova com espião).
// - GET /agent/monitor/ml/publicados?limite=  → anúncios ATIVOS da conta principal para o rodízio da Débora:
//   itemId, título, vendidos, visitas, categoria, SKU e productId do MdV (vínculo ou SKU). Celular, tablet e IMEI ficam fora
//   (agent-ml-catalogo-fora-v1, 08/12: anúncio de catálogo também fica fora, contado em `catalogo`; /descricao dele responde 409)
//   (mesma regra da equipe: motivoExclusao do agentMercadoLivreDraft + categoria do ML de celular/tablet + nome de aparelho).
// - GET /agent/monitor/ml/descricao?itemId=MLB… → descrição atual (GET /items/{id}/description, texto simples), título,
//   categoria, atributos do anúncio, vendidos, garantia do anúncio (sale_terms) e do cadastro, SKU e productId.
//   Anúncio de outra conta → 404. Celular/tablet/IMEI → 409.
//   agent-ml-video-v1 (07/12): também `video: { ml: {videoId, clips}, mdv: {url, sku, origem} | null }`: se o anúncio já tem vídeo/clip
//   no ML e se o MdV tem um para enviar na Parte B (Lia). Só GET (clips: GET /marketplace/items/{id}/clips).
// Regras:
// - Conta: a principal (mercado_livre_settings), o mesmo token das vendas.
// - Sem dado de cliente: só anúncio e produto.
// - Limite de chamadas do ML: uma chamada de cada vez, com espaço mínimo entre elas (ESPACO_MS), e retry com backoff no 429
//   (1 s, 2 s, 4 s). Cache: descrição 24 h, lista de publicados 6 h, categoria 24 h. Por quê: o painel roda de hora em hora
//   e o ML limita a aplicação inteira (vendas, publicação e agentes usam o mesmo app).

const { motivoExclusao, ACCESSORY_CATEGORY_IDS } = require('./agentMercadoLivreDraft.cjs');
const { createVideoResolver, videoNoMl, clipNoMl, qualidadeNoMl } = require('./agentMercadoLivreVideo.cjs');
const { brandWarrantySql } = require('./brandWarranty.cjs'); // brand-warranty-phone-v1

const MARK = 'agent-ml-descricao-v1';
const MARK_VIDEOS = 'agent-ml-video-subir-v1';
const CACHE_CLIP_MS = 30 * 60e3;
const ESPERA_ROTA_VIDEOS_MS = 25000;
const MAX_VISITAS_VIDEOS = 400;
const CACHE_DESCRICAO_MS = 24 * 3600e3;
const CACHE_PUBLICADOS_MS = 6 * 3600e3;
const CACHE_CATEGORIA_MS = 24 * 3600e3;
const ESPACO_MS = 100;
const MAX_VISITAS = 100;
const BACKOFF_MS = [1000, 2000, 4000];
const MAX_PUBLICADOS = 1000;
const CATEGORIA_ML_BLOQUEADA = /^(celulares( e smartphones)?|smartphones?|tablets?|tablets e ipads?|ipads?)$/;
const NOME_DE_APARELHO = /\b(celular(es)?|smartphones?|tablets?|iphones?|redmi|poco|galaxy)\b/;
const NOME_DE_ACESSORIO = /\b(capa|capas|capinha|case|pelicula|vidro|carregador|fonte|cabo|fone|fones|headset|suporte|adaptador|bateria externa|power ?bank|caneta|pulseira|lente|protetor|chaveiro|tripe|bolsa|controle|mouse|teclado)\b/;
const MEMORIA = /\b\d{2,4}\s?gb\b|\b[12]\s?tb\b/;

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const semAcento = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const texto = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const inteiro = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.round(n)) : null; };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** Título do ML com cara de aparelho (celular/tablet) e sem palavra de acessório, ou com memória ("128GB"). Na dúvida, fora. */
function tituloDeAparelho(titulo) {
  const t = semAcento(titulo);
  if (!NOME_DE_APARELHO.test(t)) return false;
  return MEMORIA.test(t) || !NOME_DE_ACESSORIO.test(t);
}

function createAgentMlDescricao({ pool, request, now = () => Date.now(), espera = dormir, espacoMs = ESPACO_MS, headVideo, esperaRotaMs = ESPERA_ROTA_VIDEOS_MS, arquivoPublicados = null } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error('agent-ml-descricao: falta pool');
  if (typeof request !== 'function') throw new Error('agent-ml-descricao: falta request do ML');
  const consulta = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };

  // fila: uma chamada ao ML de cada vez, com espaço mínimo; 429 → espera 1 s, 2 s, 4 s e tenta de novo
  let fila = Promise.resolve();
  let ultima = 0;
  const chamadas = { total: 0, retries429: 0 };
  const get = (resource) => {
    const vez = fila.then(async () => {
      for (let t = 0; ; t++) {
        const falta = ultima + espacoMs - now();
        if (falta > 0) await espera(falta);
        ultima = now();
        chamadas.total++;
        try { return await request(resource, { method: 'GET' }); }
        catch (e) {
          if (Number(e?.remoteStatus) === 429 && t < BACKOFF_MS.length) { chamadas.retries429++; await espera(BACKOFF_MS[t]); continue; }
          throw e;
        }
      }
    });
    fila = vez.catch(() => {});
    return vez;
  };

  const videos = createVideoResolver({ pool, now, ...(headVideo ? { head: headVideo } : {}) }); // agent-ml-video-v1
  const cacheDesc = new Map(); // itemId → { em, v }
  const cacheCat = new Map(); // categoryId → { em, v }
  // ml-publicados-disco-v1 (11/12/2026, Débora parada por 524 depois de cada reinício da API): a lista fica também em arquivo
  // (sobrevive ao reinício) e, velha, volta na hora enquanto atualiza por trás. Só dados públicos dos anúncios (sem chave).
  const fs = require('node:fs');
  const lerDisco = () => { if (!arquivoPublicados) return null; try { const j = JSON.parse(fs.readFileSync(arquivoPublicados, 'utf8')); return j && Array.isArray(j.itens) ? j : null; } catch { return null; } };
  const gravarDisco = (m) => { if (!arquivoPublicados) return; try { fs.writeFileSync(`${arquivoPublicados}.tmp`, JSON.stringify(m)); fs.renameSync(`${arquivoPublicados}.tmp`, arquivoPublicados); } catch {} };
  let cachePub = lerDisco();
  let pubEmCurso = null;

  async function seller() {
    const rows = await consulta('SELECT user_id FROM mercado_livre_settings WHERE id = 1 LIMIT 1');
    const id = String(rows[0]?.user_id || '');
    if (!/^\d+$/.test(id)) throw fail('Conecte a conta principal do Mercado Livre.', 409);
    return id;
  }
  async function categoriaMl(id) {
    if (!/^MLB\d+$/.test(String(id || ''))) return null;
    const c = cacheCat.get(id);
    if (c && now() - c.em < CACHE_CATEGORIA_MS) return c.v;
    let v = null;
    try {
      const cat = await get(`/categories/${id}`);
      const caminho = Array.isArray(cat?.path_from_root) ? cat.path_from_root.map((n) => String(n?.name || '')).filter(Boolean) : [];
      v = { id, nome: texto(cat?.name, 120) || id, caminho: caminho.join(' > ').slice(0, 300) || texto(cat?.name, 120),
        bloqueada: id === 'MLB1055' || CATEGORIA_ML_BLOQUEADA.test(semAcento(cat?.name).trim()) || caminho.some((n) => CATEGORIA_ML_BLOQUEADA.test(semAcento(n).trim())) };
    } catch { v = { id, nome: id, caminho: id, bloqueada: false, semDado: true }; }
    cacheCat.set(id, { em: now(), v });
    return v;
  }
  async function contexto() {
    const cats = await consulta('SELECT id, name, parent_id FROM categories');
    const uni = await consulta('SELECT product_id, COUNT(*) AS n FROM units GROUP BY product_id');
    const links = await consulta('SELECT product_id, item_id, seller_sku FROM mercado_livre_products');
    return { acessorios: ACCESSORY_CATEGORY_IDS, categorias: new Map(cats.map((c) => [String(c.id), c])), unidades: new Map(uni.map((u) => [String(u.product_id), Number(u.n)])),
      porItem: new Map(links.map((l) => [String(l.item_id), String(l.product_id)])) };
  }
  const skuDoItem = (it) => texto(it?.seller_custom_field, 120) || texto((Array.isArray(it?.attributes) ? it.attributes : []).find((a) => a?.id === 'SELLER_SKU')?.value_name, 120);
  async function produtos(ids, skus) {
    const lista = [];
    if (ids.length) lista.push(...await consulta(`SELECT p.id, p.sku, p.name, p.category_id, p.specs FROM products p WHERE p.id IN (${ids.map(() => '?').join(',')})`, ids));
    if (skus.length) lista.push(...await consulta(`SELECT p.id, p.sku, p.name, p.category_id, p.specs FROM products p WHERE p.sku IN (${skus.map(() => '?').join(',')})`, skus));
    return { porId: new Map(lista.map((r) => [String(r.id), r])), porSku: new Map(lista.map((r) => [String(r.sku), r])) };
  }
  /** Motivo do anúncio ficar FORA da Débora (celular, tablet, IMEI) ou ''. */
  function foraDe(it, prod, cat, ctx) {
    if (cat?.bloqueada) return 'categoria do ML de celular/tablet';
    if (prod) { const m = motivoExclusao(prod, ctx); if (m) return m; }
    if (tituloDeAparelho(it?.title)) return 'título de celular/tablet';
    return '';
  }

  async function montarPublicados() {
    const vendedor = await seller();
    const ids = [];
    for (let offset = 0; offset < MAX_PUBLICADOS; offset += 100) {
      const r = await get(`/users/${vendedor}/items/search?${new URLSearchParams({ status: 'active', limit: '100', offset: String(offset) })}`);
      const lote = (Array.isArray(r?.results) ? r.results : []).filter((x) => /^MLB\d+$/.test(String(x)));
      ids.push(...lote);
      const total = inteiro(r?.paging?.total) || 0;
      if (!lote.length || offset + 100 >= total) break;
    }
    const itens = [];
    let semLer = 0;
    for (let i = 0; i < ids.length; i += 20) {
      // vírgula LITERAL: com %2C o ML responde 403 "ResourceDeprecated" (visto em produção, 07/12)
      const lote = ids.slice(i, i + 20);
      const CAMPOS = 'id,title,sold_quantity,category_id,seller_custom_field,attributes,status,seller_id,catalog_listing';
      let r = null;
      try { r = await get(`/items?ids=${lote.join(',')}&attributes=${CAMPOS}`); }
      catch (e) {
        // 07/12 em produção: alguns lotes respondem 403 "ResourceDeprecated" no multiget; aí lê um por um (o que falhar fica de fora)
        if (Number(e?.remoteStatus) !== 403) throw e;
        r = [];
        for (const id of lote) { try { r.push({ code: 200, body: await get(`/items/${id}?attributes=${CAMPOS}`) }); } catch (e2) { if (Number(e2?.remoteStatus) === 429) throw e2; semLer++; } }
      }
      for (const x of Array.isArray(r) ? r : []) if (x?.code === 200 && x.body?.id && String(x.body.seller_id) === vendedor) itens.push(x.body);
    }
    // visitas: o ML só aceita 1 anúncio por chamada em /visits/items (07/12: "maximum amount of items to query is 1").
    // Só para desempatar os que não venderam: os MAX_VISITAS primeiros sem venda (os que vendem já vêm primeiro pelos vendidos).
    const visitas = new Map();
    for (const it of itens.filter((x) => !(Number(x.sold_quantity) > 0)).slice(0, MAX_VISITAS)) {
      try {
        const v = await get(`/visits/items?ids=${it.id}`);
        if (v && typeof v === 'object' && v[it.id] != null) visitas.set(String(it.id), inteiro(v[it.id]));
      } catch (e) { if (Number(e?.remoteStatus) === 429) throw e; } // sem visitas: ordena só pelos vendidos
    }
    const ctx = await contexto();
    const linkIds = [...new Set(itens.map((it) => ctx.porItem.get(String(it.id))).filter(Boolean))];
    const skus = [...new Set(itens.map(skuDoItem).filter(Boolean))];
    const pr = await produtos(linkIds, skus);
    const cats = new Map();
    for (const c of [...new Set(itens.map((it) => String(it.category_id || '')))]) cats.set(c, await categoriaMl(c));
    const out = [];
    let fora = 0;
    let catalogo = 0;
    for (const it of itens) {
      // agent-ml-catalogo-fora-v1 (08/12): anúncio de catálogo sai do rodízio: o ML usa a descrição do produto de catálogo e não deixa mudar (#238)
      if (it.catalog_listing === true) { catalogo++; continue; }
      const sku = skuDoItem(it);
      const prod = pr.porId.get(ctx.porItem.get(String(it.id)) || '') || (sku ? pr.porSku.get(sku) : null) || null;
      const cat = cats.get(String(it.category_id || ''));
      if (foraDe(it, prod, cat, ctx)) { fora++; continue; }
      out.push({ itemId: String(it.id), titulo: texto(it.title, 200), vendidos: inteiro(it.sold_quantity) || 0, visitas: visitas.has(String(it.id)) ? visitas.get(String(it.id)) : null,
        categoria: cat ? { id: cat.id, nome: cat.nome } : null, sku: sku || null, productId: prod ? String(prod.id) : null });
    }
    out.sort((a, b) => (b.vendidos - a.vendidos) || ((b.visitas || 0) - (a.visitas || 0)) || a.itemId.localeCompare(b.itemId));
    return { atualizadoEm: now(), total: itens.length, fora, catalogo, semLer, itens: out };
  }

  async function publicados(query = {}) {
    const pedido = Number.parseInt(query.limite, 10);
    const limite = Number.isFinite(pedido) && pedido > 0 ? Math.min(pedido, MAX_PUBLICADOS) : MAX_PUBLICADOS;
    const fresco = cachePub && now() - cachePub.atualizadoEm < CACHE_PUBLICADOS_MS;
    if (!fresco && !pubEmCurso) {
      pubEmCurso = montarPublicados().then((m) => { cachePub = m; gravarDisco(m); return m; }).finally(() => { pubEmCurso = null; });
      pubEmCurso.catch(() => {});
    }
    // ml-publicados-disco-v1: velha → devolve na hora e atualiza por trás (a 1ª leitura leva ~100 s e o Cloudflare corta em 100 s: 524)
    if (!fresco && cachePub) return { ...cachePub, atualizando: true, itens: cachePub.itens.slice(0, limite), chamadas: { ...chamadas } };
    if (!fresco) {
      const emCurso = pubEmCurso;
      let tm = null;
      const pronto = await Promise.race([emCurso.then(() => true), new Promise((ok) => { tm = setTimeout(() => ok(false), 80000); tm.unref?.(); })]).finally(() => clearTimeout(tm));
      if (!pronto || !cachePub) throw Object.assign(new Error('Lendo os anúncios do ML pela primeira vez: tente de novo em 2 minutos.'), { statusCode: 503 });
    }
    return { ...cachePub, itens: cachePub.itens.slice(0, limite), chamadas: { ...chamadas } };
  }

  async function garantiaCadastro(productId) {
    if (!productId) return null;
    const rows = await consulta(`SELECT p.warranty_type,
      CASE p.warranty_type
        WHEN 'brand' THEN ${brandWarrantySql('p')}
        WHEN 'category' THEN (SELECT c.warranty_days FROM categories c WHERE c.id = p.category_id LIMIT 1)
      END AS warranty_days FROM products p WHERE p.id = ?`, [productId]);
    const d = rows[0]?.warranty_days == null ? null : Number(rows[0].warranty_days);
    return Number.isSafeInteger(d) && d >= 0 ? { dias: d, tipo: texto(rows[0]?.warranty_type, 30) || null } : null;
  }

  /** agent-ml-video-v1: vídeo do cadastro do produto ligado ao anúncio (só leitura; falha = null). */
  async function videoDoProduto(prod) {
    if (!prod?.id) return null;
    try {
      const [row] = await consulta('SELECT id, sku, video_url, parent_id, is_combo FROM products WHERE id = ? LIMIT 1', [String(prod.id)]);
      return row ? await videos.resolverVideo(row) : null;
    } catch (error) { console.warn('[agent-ml-video] descrição sem vídeo:', String(error?.message || error).slice(0, 120)); return null; }
  }

  async function descricao(query = {}) {
    const itemId = String(query.itemId || '').trim().toUpperCase().replace(/^MLB-/, 'MLB');
    if (!/^MLB\d{3,15}$/.test(itemId)) throw fail('Informe o itemId (MLB...).');
    const c = cacheDesc.get(itemId);
    if (c && now() - c.em < CACHE_DESCRICAO_MS) return { ...c.v, cache: true };
    const vendedor = await seller();
    const it = await get(`/items/${itemId}?attributes=id,title,seller_id,category_id,attributes,sold_quantity,sale_terms,status,seller_custom_field,permalink,video_id,catalog_listing`);
    if (!it?.id || String(it.seller_id) !== vendedor) throw fail('Anúncio não é da conta principal.', 404);
    if (it.catalog_listing === true) throw fail('Anúncio de catálogo: o ML não deixa mudar a descrição dele (vem do produto de catálogo).', 409); // agent-ml-catalogo-fora-v1
    const ctx = await contexto();
    const sku = skuDoItem(it);
    const pr = await produtos([ctx.porItem.get(itemId)].filter(Boolean), sku ? [sku] : []);
    const prod = pr.porId.get(ctx.porItem.get(itemId) || '') || (sku ? pr.porSku.get(sku) : null) || null;
    const cat = await categoriaMl(String(it.category_id || ''));
    const motivo = foraDe(it, prod, cat, ctx);
    if (motivo) throw fail(`Anúncio fora da Débora: ${motivo} (celular, tablet e IMEI não entram).`, 409);
    let atual = '';
    try { const d = await get(`/items/${itemId}/description`); atual = typeof d?.plain_text === 'string' ? d.plain_text : ''; }
    catch (e) { if (Number(e?.remoteStatus) !== 404) throw e; } // 404 = anúncio sem descrição
    const termos = Array.isArray(it.sale_terms) ? it.sale_terms : [];
    const termo = (id) => texto(termos.find((t) => t?.id === id)?.value_name, 80) || null;
    const v = {
      itemId, titulo: texto(it.title, 200), status: texto(it.status, 20), permalink: /^https:\/\//.test(String(it.permalink || '')) ? String(it.permalink).slice(0, 300) : null,
      descricao: atual.slice(0, 50000), vendidos: inteiro(it.sold_quantity) || 0,
      categoria: cat ? { id: cat.id, nome: cat.nome, caminho: cat.caminho } : null,
      atributos: (Array.isArray(it.attributes) ? it.attributes : []).filter((a) => a?.id && a.id !== 'SELLER_SKU' && texto(a.value_name, 200))
        .slice(0, 80).map((a) => ({ id: String(a.id), nome: texto(a.name, 80) || String(a.id), valor: texto(a.value_name, 200) })),
      garantiaAnuncio: { tipo: termo('WARRANTY_TYPE'), tempo: termo('WARRANTY_TIME') },
      garantiaCadastro: await garantiaCadastro(prod ? String(prod.id) : null),
      sku: sku || null, productId: prod ? String(prod.id) : null,
      video: { ml: await videoNoMl(get, itemId, it.video_id), mdv: await videoDoProduto(prod) }, // agent-ml-video-v1
      qualidadeMl: await qualidadeNoMl(get, itemId), // ml-qualidade-v1: a nota do anúncio no próprio ML
      lidoEm: now(),
    };
    cacheDesc.set(itemId, { em: now(), v });
    if (cacheDesc.size > 2000) cacheDesc.delete(cacheDesc.keys().next().value);
    return v;
  }

  // ---------- agent-ml-video-subir-v1: lista "🎬 Vídeos para subir no ML" (painel do CCE) ----------
  // GET /agent/monitor/ml/videos → TODOS os anúncios ATIVOS da conta (celular também: o clip vale para qualquer anúncio),
  //   com foto, link, vendidos, visitas, SKU, o vídeo do cadastro do MdV (mesma regra da rota base: próprio, kit, variação, <SKU>.mp4)
  //   e, para quem tem vídeo no MdV, se o anúncio já tem vídeo no ML pela nota do anúncio (clipNoMl). Cache 6 h; a 1ª montagem leva
  //   alguns minutos (uma chamada ao ML por vez): a rota espera até 25 s e, se não ficou pronta, responde {preparando: true}.
  // GET /agent/monitor/ml/clip?itemId= → o anúncio tem vídeo no ML agora? (cache 30 min). Para conferir depois do "✅ Subi".
  // Só GET no ML (tmp-tests/agent-ml-video-subir.test.cjs prova com espião).
  const cacheVid = { v: null, emCurso: null };
  const cacheClip = new Map();
  const httpsDe = (u) => { const s = String(u || '').trim().replace(/^http:\/\//i, 'https://'); return /^https:\/\/[^\s"'<>]+$/.test(s) ? s.slice(0, 300) : null; };
  async function emLotes(lista, n, fn) {
    const out = new Array(lista.length);
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => { while (i < lista.length) { const k = i++; out[k] = await fn(lista[k], k); } }));
    return out;
  }
  async function produtosVideo(ids, skus) {
    const lista = [];
    for (let i = 0; i < ids.length; i += 400) { const l = ids.slice(i, i + 400); lista.push(...await consulta(`SELECT id, sku, video_url, parent_id, is_combo FROM products WHERE id IN (${l.map(() => '?').join(',')})`, l)); }
    for (let i = 0; i < skus.length; i += 400) { const l = skus.slice(i, i + 400); lista.push(...await consulta(`SELECT id, sku, video_url, parent_id, is_combo FROM products WHERE sku IN (${l.map(() => '?').join(',')})`, l)); }
    return { porId: new Map(lista.map((r) => [String(r.id), r])), porSku: new Map(lista.map((r) => [String(r.sku), r])) };
  }
  async function montarVideos() {
    const vendedor = await seller();
    const ids = [];
    for (let offset = 0; offset < MAX_PUBLICADOS; offset += 100) {
      const r = await get(`/users/${vendedor}/items/search?${new URLSearchParams({ status: 'active', limit: '100', offset: String(offset) })}`);
      const lote = (Array.isArray(r?.results) ? r.results : []).filter((x) => /^MLB\d+$/.test(String(x)));
      ids.push(...lote);
      const total = inteiro(r?.paging?.total) || 0;
      if (!lote.length || offset + 100 >= total) break;
    }
    const CAMPOS = 'id,title,sold_quantity,seller_custom_field,attributes,status,seller_id,permalink,thumbnail,secure_thumbnail';
    const itens = [];
    let semLer = 0;
    for (let i = 0; i < ids.length; i += 20) {
      const lote = ids.slice(i, i + 20); // vírgula LITERAL (com %2C o ML responde 403)
      let r = null;
      try { r = await get(`/items?ids=${lote.join(',')}&attributes=${CAMPOS}`); }
      catch (e) {
        if (Number(e?.remoteStatus) !== 403) throw e;
        r = [];
        for (const id of lote) { try { r.push({ code: 200, body: await get(`/items/${id}?attributes=${CAMPOS}`) }); } catch (e2) { if (Number(e2?.remoteStatus) === 429) throw e2; semLer++; } }
      }
      for (const x of Array.isArray(r) ? r : []) if (x?.code === 200 && x.body?.id && String(x.body.seller_id) === vendedor && String(x.body.status || 'active') === 'active') itens.push(x.body);
    }
    const links = await consulta('SELECT product_id, item_id FROM mercado_livre_products');
    const porItem = new Map(links.map((l) => [String(l.item_id), String(l.product_id)]));
    const pr = await produtosVideo([...new Set(itens.map((it) => porItem.get(String(it.id))).filter(Boolean))], [...new Set(itens.map(skuDoItem).filter(Boolean))]);
    let semProduto = 0;
    const base = await emLotes(itens, 6, async (it) => {
      const sku = skuDoItem(it);
      const prod = pr.porId.get(porItem.get(String(it.id)) || '') || (sku ? pr.porSku.get(sku) : null) || null;
      if (!prod) semProduto++;
      let video = null;
      try { video = prod ? await videos.resolverVideo(prod) : null; } catch (error) { console.warn('[agent-ml-video-subir] sem vídeo:', String(error?.message || error).slice(0, 120)); }
      return { itemId: String(it.id), titulo: texto(it.title, 200), thumbnail: httpsDe(it.secure_thumbnail || it.thumbnail),
        permalink: httpsDe(it.permalink) && /mercadoli(vre|bre)\.com/.test(String(it.permalink)) ? httpsDe(it.permalink) : `https://produto.mercadolivre.com.br/MLB-${String(it.id).slice(3)}`,
        vendidos: inteiro(it.sold_quantity) || 0, visitas: null, sku: sku || (prod?.sku ? String(prod.sku) : null), productId: prod ? String(prod.id) : null, video, clip: null };
    });
    // só quem tem vídeo no MdV precisa de visita (ordem da lista) e da nota (já tem vídeo no ML?): uma chamada por vez, pela fila
    const comVideo = base.filter((x) => x.video);
    // v1.2.999: a nota (clip) vale para TODOS com vídeo (antes parava nos 400 primeiros e 206 anúncios ficavam sem saber); visita só nos 400 primeiros
    for (const [k, x] of comVideo.entries()) {
      if (k < MAX_VISITAS_VIDEOS) {
        try { const v = await get(`/visits/items?ids=${x.itemId}`); if (v && typeof v === 'object' && v[x.itemId] != null) x.visitas = inteiro(v[x.itemId]); }
        catch (e) { if (Number(e?.remoteStatus) === 429) throw e; }
      }
      x.clip = await clipNoMl(get, x.itemId);
      cacheClip.set(x.itemId, { em: now(), v: x.clip });
    }
    base.sort((a, b) => (b.vendidos - a.vendidos) || ((b.visitas || 0) - (a.visitas || 0)) || a.itemId.localeCompare(b.itemId));
    return { atualizadoEm: now(), total: base.length, semLer, semProduto, comVideo: comVideo.length, itens: base };
  }
  async function videosAnuncios() {
    const fresco = cacheVid.v && now() - cacheVid.v.atualizadoEm < CACHE_PUBLICADOS_MS;
    if (!fresco && !cacheVid.emCurso) {
      cacheVid.emCurso = montarVideos().then((v) => { cacheVid.v = v; cacheVid.erro = null; return v; })
        .catch((e) => { cacheVid.erro = String(e?.message || e).slice(0, 160); throw e; })
        .finally(() => { cacheVid.emCurso = null; });
      cacheVid.emCurso.catch(() => {});
    }
    if (fresco) return { ...cacheVid.v, chamadas: { ...chamadas } };
    if (cacheVid.v) return { ...cacheVid.v, atualizando: true, chamadas: { ...chamadas } }; // velho: devolve na hora e atualiza por trás
    const emCurso = cacheVid.emCurso;
    let t;
    const pronto = await Promise.race([emCurso.then(() => true), new Promise((ok) => { t = setTimeout(() => ok(false), esperaRotaMs); })]).finally(() => clearTimeout(t));
    if (pronto && cacheVid.v) return { ...cacheVid.v, chamadas: { ...chamadas } };
    return { preparando: true, aviso: 'Lendo os anúncios no ML (leva alguns minutos na 1ª vez). Tente de novo em 2 min.', chamadas: { ...chamadas } };
  }
  async function clip(query = {}) {
    const itemId = String(query.itemId || '').trim().toUpperCase().replace(/^MLB-/, 'MLB');
    if (!/^MLB\d{3,15}$/.test(itemId)) throw fail('Informe o itemId (MLB...).');
    const c = cacheClip.get(itemId);
    if (c && now() - c.em < CACHE_CLIP_MS) return { itemId, ...c.v, lidoEm: c.em, cache: true };
    const v = await clipNoMl(get, itemId);
    cacheClip.set(itemId, { em: now(), v });
    if (cacheClip.size > 3000) cacheClip.delete(cacheClip.keys().next().value);
    return { itemId, ...v, lidoEm: now() };
  }

  // ml-qualidade-v1: GET /agent/monitor/ml/qualidade?itemId=MLB…[&fresco=1] → nota do anúncio no ML (cache 30 min; fresco=1 lê na hora)
  const cacheQual = new Map();
  async function qualidade(query = {}) {
    const itemId = String(query.itemId || '').trim().toUpperCase().replace(/^MLB-/, 'MLB');
    if (!/^MLB\d{3,15}$/.test(itemId)) throw fail('Informe o itemId (MLB...).');
    const c = cacheQual.get(itemId);
    if (c && String(query.fresco) !== '1' && now() - c.em < CACHE_CLIP_MS) return { itemId, ...c.v, lidoEm: c.em, cache: true };
    const v = await qualidadeNoMl(get, itemId);
    cacheQual.set(itemId, { em: now(), v });
    if (cacheQual.size > 3000) cacheQual.delete(cacheQual.keys().next().value);
    return { itemId, ...v, lidoEm: now() };
  }

  return { publicados, descricao, videos: videosAnuncios, clip, qualidade, chamadas };
}

/** request padrão: o mlRequest da conta principal (token do MdV), com timeout. SEMPRE GET (o método é fixo aqui). */
function requestPadrao(pool) {
  return async (resource) => {
    const { mlRequest } = require('./mercadoLivreServer.cjs');
    const response = await mlRequest(pool, resource, { method: 'GET', signal: AbortSignal.timeout(20000) });
    return response.status === 204 ? null : response.json();
  };
}

function registerAgentMlDescricaoRoutes(fastify, { pool, authorize, request, now, headVideo, arquivoPublicados } = {}) {
  if (typeof authorize !== 'function') throw new Error('agent-ml-descricao: falta authorize');
  const api = createAgentMlDescricao({ pool, request: request || requestPadrao(pool), now, ...(headVideo ? { headVideo } : {}), arquivoPublicados: arquivoPublicados === undefined ? '/var/tmp/mdv-ml-publicados.json' : arquivoPublicados }); // ml-publicados-disco-v1
  const rota = (fn) => async (req, reply) => {
    if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try {
      reply.header('Cache-Control', 'no-store');
      return await fn(req.query || {});
    } catch (error) {
      if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      if (Number(error?.remoteStatus) === 429) return reply.code(429).send({ error: 'O Mercado Livre limitou as chamadas agora. Tente na próxima rodada.' });
      if (error?.remoteStatus) return reply.code(502).send({ error: `O Mercado Livre não respondeu (status ${Number(error.remoteStatus) || 0}). Tente de novo.` });
      console.error('[agent-ml-descricao] falhou:', String(error?.message || error).slice(0, 200));
      return reply.code(500).send({ error: 'Falha na rota de descrição do ML.' });
    }
  };
  fastify.get('/agent/monitor/ml/publicados', rota(api.publicados));
  fastify.get('/agent/monitor/ml/descricao', rota(api.descricao));
  fastify.get('/agent/monitor/ml/videos', rota(api.videos)); // agent-ml-video-subir-v1
  fastify.get('/agent/monitor/ml/clip', rota(api.clip)); // agent-ml-video-subir-v1
  fastify.get('/agent/monitor/ml/qualidade', rota(api.qualidade)); // ml-qualidade-v1
  return api;
}

module.exports = { MARK, MARK_VIDEOS, CACHE_CLIP_MS, CACHE_DESCRICAO_MS, CACHE_PUBLICADOS_MS, BACKOFF_MS, tituloDeAparelho, createAgentMlDescricao, registerAgentMlDescricaoRoutes };
