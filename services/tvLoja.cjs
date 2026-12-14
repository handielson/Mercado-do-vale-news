'use strict';
// tv-loja-v1 (14/12/2026, dono: "essa seria a parte individual de cada celular, agora estou pensando em deixar uma pagina onde
// mostra todos os celulares divididos por marca e com controle acho que no dashboard, para quando um cliente quiser ver algum
// o operador selecionar e abrir a tela individual"). Dados da TV da loja (página /tv do site, app MdV TV):
// - GET  /public/tv/catalogo  → celulares à venda (mesma regra da lista de preços), por marca, com memórias, Pix, 12x e cores.
// - GET  /public/tv/estado    → o que a TV mostra agora (catálogo ou um modelo); o modelo volta sozinho ao catálogo em 2 min.
// - POST /admin/tv/mostrar    → { modelo } abre a tela do modelo; { modelo: null } volta ao catálogo.
const { buildPriceListGroups, resolveBrand } = require('./phonePriceListServer.cjs');
const { normalizeProductSpecsRam } = require('./physicalRamCore.cjs');

const VOLTA_MS = 2 * 60e3;
const CACHE_MS = 60e3;
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const parse = (v, f) => { try { return typeof v === 'string' ? JSON.parse(v) : (v ?? f); } catch { return f; } };
const lista = (v) => { const a = parse(v, []); return Array.isArray(a) ? a.filter((u) => typeof u === 'string' && /^https:\/\//.test(u)) : []; };

/** "4GB RAM • 128GB" → { curta: "4/128 GB", longa: "4GB + 128GB" }. Pura. */
function memorias(texto) {
  const m = String(texto || '').match(/(\d+)\s*GB\s*RAM\s*•\s*(\d+)\s*(GB|TB)/i);
  if (!m) return { curta: String(texto || ''), longa: String(texto || '').replace(/\s*RAM\s*•\s*/i, ' + ') };
  return { curta: `${m[1]}/${m[2]} ${m[3].toUpperCase()}`, longa: `${m[1]}GB + ${m[2]}${m[3].toUpperCase()}` };
}
const corDe = (p) => { const s = normalizeProductSpecsRam(p.specs) || {}; const c = parse(p.custom_fields, {}) || {}; return String(s.color || s.cor || c.color || c.cor || '').trim(); };

/**
 * Agrupa os cards da lista de preços (modelo+memória) em modelos com as memórias dentro. Pura.
 * grupos: saída de buildPriceListGroups; hex: Map(nome normalizado → #hex); cartao: Map(preço → {installments,value,total}).
 */
function montarCatalogo(grupos, { hex = new Map(), cartao = new Map() } = {}) {
  const modelos = new Map();
  for (const g of grupos) {
    const chave = String(g.id).split('|').slice(0, 2).join('|');
    if (!modelos.has(chave)) modelos.set(chave, { id: Buffer.from(chave).toString('base64url'), marca: g.brand, nome: g.name, foto: '', variacoes: [] });
    const mod = modelos.get(chave);
    const cores = new Map();
    for (const p of g.products) {
      const nome = corDe(p) || 'Única';
      const foto = [...lista(p.model_color_images), ...lista(p.resolved_images), ...lista(p.images)][0] || '';
      if (!cores.has(norm(nome))) cores.set(norm(nome), { nome, hex: hex.get(norm(nome)) || '', foto });
      if (!mod.foto && foto) mod.foto = foto;
    }
    const c = cartao.get(g.priceCents) || null;
    mod.variacoes.push({ ...memorias(g.memory), pix: g.priceCents,
      cartao: c ? { parcelas: c.installments, parcela: c.value, total: c.total } : null, cores: [...cores.values()] });
  }
  const marcas = [];
  for (const m of modelos.values()) {
    let b = marcas.find((x) => x.marca === m.marca);
    if (!b) { b = { marca: m.marca, modelos: [] }; marcas.push(b); }
    b.modelos.push(m);
  }
  return marcas;
}

function createTvLoja({ pool, calculateCardInstallment, attachCatalogModelColorImages, loadBrandOrder, agora = () => Date.now() }) {
  let cache = null; let cacheEm = 0; let carregando = null;
  let estado = { modo: 'catalogo', modelo: null, ate: 0, em: 0 };

  async function gerar() {
    const [rows] = await pool.query(`SELECT p.id,p.name,p.brand,p.model_id,p.specs,p.custom_fields,p.images,
      p.price_retail,p.price_promo,p.promo_start,p.promo_end,p.stock_quantity,p.status,p.hide_from_catalog,p.offer_visibility,p.is_parent,p.is_combo,
      (SELECT COUNT(*) FROM units u1 WHERE u1.product_id=p.id) AS serialized_unit_count,
      (SELECT COUNT(*) FROM units u2 WHERE u2.product_id=p.id AND u2.status='available') AS available_serialized_units,
      c.name AS category_name,b.name AS brand_name,m.name AS model_name FROM products p
      LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN brands b ON b.id=p.brand LEFT JOIN models m ON m.id=p.model_id
      WHERE p.status='active' ORDER BY p.name,p.id`);
    let ordem = null; try { ordem = loadBrandOrder ? await loadBrandOrder() : null; } catch { ordem = null; }
    const grupos = buildPriceListGroups(rows, null, null, 'cash', ordem);
    const usados = new Set(grupos.flatMap((g) => g.products.map((p) => String(p.id))));
    const comFoto = attachCatalogModelColorImages ? await attachCatalogModelColorImages(rows.filter((r) => usados.has(String(r.id))), 'https://mercadodovale.com.br') : rows;
    const porId = new Map(comFoto.map((p) => [String(p.id), p]));
    for (const g of grupos) g.products = g.products.map((p) => porId.get(String(p.id)) || p);
    const hex = new Map();
    try { const [cs] = await pool.query('SELECT name, hex_code FROM colors WHERE active=1'); for (const c of cs) if (c.hex_code) hex.set(norm(c.name), String(c.hex_code)); } catch { /* sem cores: só o nome */ }
    const cartao = new Map();
    for (const p of new Set(grupos.map((g) => g.priceCents))) { try { const c = calculateCardInstallment ? await calculateCardInstallment(p, 12) : null; if (c) cartao.set(p, c); } catch { /* sem taxa: só Pix */ } }
    return { atualizadoEm: new Date(agora()).toISOString(), tema: 'natal-azul', instagram: '@mercadodovale_', site: 'www.mercadodovale.com.br',
      marcas: montarCatalogo(grupos, { hex, cartao }) };
  }

  async function catalogo() {
    if (cache && agora() - cacheEm < CACHE_MS) return cache;
    if (!carregando) carregando = gerar().then((c) => { cache = c; cacheEm = agora(); return c; }).finally(() => { carregando = null; });
    try { return await carregando; } catch (e) { if (cache) return cache; throw e; }
  }

  function lerEstado() {
    if (estado.modo === 'modelo' && agora() > estado.ate) estado = { modo: 'catalogo', modelo: null, ate: 0, em: agora() };
    return { ...estado, agora: agora() };
  }

  async function mostrar(body = {}) {
    const id = body.modelo == null || body.modelo === '' ? null : String(body.modelo).slice(0, 300);
    if (!id) { estado = { modo: 'catalogo', modelo: null, ate: 0, em: agora() }; return lerEstado(); }
    const cat = await catalogo();
    if (!cat.marcas.some((b) => b.modelos.some((m) => m.id === id))) throw Object.assign(new Error('Esse celular não está mais à venda. Atualize a lista.'), { statusCode: 404 });
    estado = { modo: 'modelo', modelo: id, ate: agora() + VOLTA_MS, em: agora() };
    return lerEstado();
  }

  return { catalogo, lerEstado, mostrar };
}

function registerTvLojaRoutes(fastify, deps) {
  const tv = createTvLoja({ ...deps, loadBrandOrder: deps.loadBrandOrder || (deps.pool ? require('./brandOrder.cjs').createBrandOrder({ pool: deps.pool }).ler : null) });
  const erro = (reply, e) => reply.code(e?.statusCode || 500).send({ error: e?.statusCode ? e.message : 'TV indisponível agora.' });
  fastify.get('/public/tv/catalogo', async (req, reply) => { try { reply.header('Cache-Control', 'no-store'); return await tv.catalogo(); } catch (e) { return erro(reply, e); } });
  fastify.get('/public/tv/estado', async (req, reply) => { reply.header('Cache-Control', 'no-store'); return tv.lerEstado(); });
  if (typeof deps.requireAdminBearerToken === 'function') fastify.post('/admin/tv/mostrar', { preHandler: deps.requireAdminBearerToken }, async (req, reply) => { try { reply.header('Cache-Control', 'no-store'); return await tv.mostrar(req.body || {}); } catch (e) { return erro(reply, e); } });
  return tv;
}

module.exports = { registerTvLojaRoutes, createTvLoja, montarCatalogo, memorias, VOLTA_MS };
