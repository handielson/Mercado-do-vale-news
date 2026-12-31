'use strict';

// agent-reajuste-v1 (08/12/2026, pedido aprovado pelo dono às 21:26): reajuste de preço dos anúncios que dão prejuízo.
// Rotas do monitor (chave x-agent-key) para o Paulo do Preço (painel do CCE, src/reajuste.js):
// - GET  /agent/monitor/reajuste/anuncios?canal=ml|shopee_m|shopee_g|tiktok&offset=&limite=&skus=
//        anúncios ATIVOS com preço ao vivo (API do canal), custo do produto, custo de envio do MdV (insumos) e a regra de taxa do canal.
// - POST /agent/monitor/reajuste/preco  {canal, connectionId?, itemId, modelId?, skuId?, productId, precoAtualCents, precoNovoCents,
//        motivo, origem, modo: 'validar'|'aplicar'}. 'validar' só lê o canal e confere as travas (nunca escreve).
// - GET  /agent/monitor/reajuste/vendas-negativas?desde=ISO  vendas com lucro negativo (marketplace_sale_profit) e os SKUs.
// - GET  /agent/monitor/reajuste/historico?limite=           antes/depois/por quê de cada pedido de preço.
// Travas da API (valem mesmo se o painel errar):
// - nunca baixa preço; no máximo +200% por vez (+60% com cadastro duvidoso); o preço do canal tem que ser o que o painel viu (senão 409 "preço mudou");
// - só anúncio ativo; ML: fora catálogo (catalog_listing), automação de preço, promoção, preço por quantidade e canal além do
//   marketplace (as quatro últimas pela mesma conferência do mercadoLivreListingPrice.cjs); Shopee: fora promoção (preço atual
//   menor que o original); no máximo 200 aplicações por hora.
// - celular/tablet com IMEI fica fora (unidade serializada, IMEI no cadastro ou categoria de celular/tablet, mesma regra da equipe
//   de anúncios: agentMercadoLivreDraft.cjs).
// Taxas por unidade (o painel calcula com a regra que esta rota manda):
// - Shopee: tabela oficial por faixa (Política de Comissão, vigente desde 01/10/2026): até R$ 79,99 = 20% + R$ 4,50;
//   R$ 80 a 99,99 = 14% + R$ 16; R$ 100 a 199,99 = 14% + R$ 20; a partir de R$ 200 = 14% + R$ 26; abaixo de R$ 9 a parte fixa é
//   metade do preço. Calibrada com os repasses reais (get_escrow_detail, dez/2026): a Shopee M (CNPJ) paga +5% sobre a faixa
//   (5,99 → 75% de taxa no pedido 261209DF706XPD; 79,00 → 30,7%; 150,00 → 32,3% com 14% + 5%); a Shopee G (CPF) paga a tabela pura.
// - TikTok: tabela do canal no MdV (channel_fee_settings 'tiktok'; padrão = tabela publicada, vigente desde 15/07/2026):
//   abaixo de R$ 50 = 10% + R$ 4 por item; a partir de R$ 50 = 6% + R$ 6; programa de frete 6% (teto R$ 50).
// - ML: o painel consulta a rota de custos (listing_prices do ML: comissão, taxa fixa por faixa e frete do vendedor).

const { conferidos, createPausaPrejuizo } = require('./pausaPrejuizo.cjs');
const MARK = 'agent-reajuste-v1';
const CANAIS = ['ml', 'shopee_m', 'shopee_g', 'tiktok'];
// reajuste-teto-cadastro-v1 (dono, 31/12/2026: "tire esse limite", "coloque 200"): com o cadastro confiável o preço sobe até +200% de uma vez;
// com o cadastro duvidoso (medida padrão, sem medida, custo >= preço da loja) continua o teto de +60%. Por quê: o AL-A155 vendia a R$ 10,00 no
// prejuízo porque precisava de +79% e o robô só sugeria kit. Fila: 200 por hora (eram 60; havia 880 esperando).
const TETO_AUMENTO = 0.6;
const TETO_CONFIAVEL = 2;
const MAX_APLICAR_HORA = 200;
const SHOPEE_PRIMARY = 'primary';
const SHOPEE_FAIXAS = [
  { ateCents: 7999, pct: 20, fixoCents: 450 },
  { ateCents: 9999, pct: 14, fixoCents: 1600 },
  { ateCents: 19999, pct: 14, fixoCents: 2000 },
  { ateCents: null, pct: 14, fixoCents: 2600 },
];
const SHOPEE_EXTRA_PCT = { shopee_m: 5, shopee_g: 0 };
const TIKTOK_PADRAO = { commissionPct: 6, fixedFeeCents: 0, tiers: [{ upToCents: 4999, fixedCents: 400, commissionPct: 10 }, { upToCents: null, fixedCents: 600, commissionPct: 6 }], shippingProgramPct: 6, shippingProgramCapCents: 5000 };
// Mesma regra da equipe de anúncios (agentMercadoLivreDraft.cjs): aparelhos vendidos por unidade (IMEI/serial).
const SERIALIZED_DEVICE_CATEGORY_IDS = new Set(['8b7c4852-c195-4527-8fd7-c3cc2debda42', 'fd2b4b01-e8d7-4085-848e-18176aa58a66', '4397aa39-99c3-48a5-aecf-0b04d9d12016']);
const SERIAL_SPECS = ['imei', 'imei1', 'imei2', 'imei_1', 'imei_2', 'serial', 'serial_number'];

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const txt = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const json = (v, f = {}) => { if (v == null) return f; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return f; } };
const cents = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null; };
const intOk = (v) => Number.isSafeInteger(Number(v)) && Number(v) > 0;
const lotes = (lista, n) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

// ---------- núcleo puro (testado em tmp-tests/agent-reajuste.test.cjs) ----------
/** Canal da Shopee pela conexão: 'primary' = Shopee M (loja principal, CNPJ); outra = Shopee G (CPF). */
function canalShopee(connectionId) { return String(connectionId || SHOPEE_PRIMARY) === SHOPEE_PRIMARY ? 'shopee_m' : 'shopee_g'; }
/** Regra de taxa por unidade do canal (dados; o painel calcula). */
function regraTaxas(canal, tiktokSalvo = null) {
  if (canal === 'shopee_m' || canal === 'shopee_g') {
    return { tipo: 'faixas', porUnidade: true, faixas: SHOPEE_FAIXAS.map((f) => ({ ...f })), extraPct: SHOPEE_EXTRA_PCT[canal] || 0, metadeAbaixoCents: 900,
      programaPct: 0, programaTetoCents: null, fonte: 'Shopee: Política de Comissão (desde 01/10/2026) + calibração pelos repasses reais (dez/2026)' };
  }
  if (canal === 'tiktok') {
    const t = tiktokSalvo && typeof tiktokSalvo === 'object' && Array.isArray(tiktokSalvo.tiers) && tiktokSalvo.tiers.length ? tiktokSalvo : TIKTOK_PADRAO;
    const geral = Number(t.commissionPct) || 0;
    return { tipo: 'faixas', porUnidade: true, extraPct: 0, metadeAbaixoCents: null,
      faixas: [...t.tiers].sort((a, b) => (a.upToCents ?? Infinity) - (b.upToCents ?? Infinity)).map((x) => ({ ateCents: x.upToCents == null || x.upToCents === '' ? null : Math.round(Number(x.upToCents)),
        pct: x.commissionPct == null || x.commissionPct === '' ? geral : Number(x.commissionPct), fixoCents: Math.round(Number(x.fixedCents) || 0) + Math.round(Number(t.fixedFeeCents) || 0) })),
      programaPct: Number(t.shippingProgramPct) || 0, programaTetoCents: Number(t.shippingProgramCapCents) > 0 ? Math.round(Number(t.shippingProgramCapCents)) : null,
      fonte: tiktokSalvo ? 'TikTok: tabela do canal no MdV (channel_fee_settings)' : 'TikTok: tabela publicada (desde 15/07/2026)' };
  }
  return { tipo: 'ml-api', fonte: 'ML: listing_prices (comissão e taxa fixa por faixa) + frete do vendedor (rota /agent/monitor/ml/custos)' };
}
/** Taxas de UMA unidade a um preço (R$) pela regra de faixas: { comissao, taxaFixa } em R$. */
function taxasPorFaixa(regra, preco) {
  const p = Number(preco) || 0; const c = Math.round(p * 100);
  const f = (regra?.faixas || []).find((x) => x.ateCents == null || c <= x.ateCents) || { pct: 0, fixoCents: 0 };
  let programa = p * (Number(regra?.programaPct) || 0) / 100;
  if (regra?.programaTetoCents) programa = Math.min(programa, regra.programaTetoCents / 100);
  const comissao = p * ((Number(f.pct) || 0) + (Number(regra?.extraPct) || 0)) / 100 + programa;
  let taxaFixa = (Number(f.fixoCents) || 0) / 100;
  if (regra?.metadeAbaixoCents && c < regra.metadeAbaixoCents) taxaFixa = p / 2;
  return { comissao: Math.round(comissao * 100) / 100, taxaFixa: Math.round(taxaFixa * 100) / 100 };
}
/** Motivo para o produto ficar fora (celular/tablet com IMEI) ou ''. ctx = {categorias: Map id→{id,parent_id}, unidades: Map id→n}. */
function motivoAparelho(row, { categorias = new Map(), unidades = new Map() } = {}) {
  if (Number(unidades.get(String(row?.id)) || 0) > 0) return 'celular/tablet com IMEI (unidade serializada)';
  const specs = json(row?.specs, {});
  if (specs && typeof specs === 'object' && SERIAL_SPECS.some((k) => String(specs[k] || '').trim())) return 'IMEI/serial no cadastro';
  let atual = categorias.get(String(row?.category_id || '')); const vistos = new Set();
  if (SERIALIZED_DEVICE_CATEGORY_IDS.has(String(row?.category_id || ''))) return 'categoria de celular/tablet';
  while (atual && !vistos.has(atual.id)) {
    vistos.add(atual.id);
    if (SERIALIZED_DEVICE_CATEGORY_IDS.has(String(atual.id))) return 'categoria de celular/tablet';
    atual = atual.parent_id ? categorias.get(String(atual.parent_id)) : null;
  }
  return '';
}
/** Por que o cadastro não dá para confiar num aumento grande, ou '' (confiável). e = envio do MdV (insumos.paraProdutos); conf = o que a pessoa
 *  confirmou em Pendências ({ medidas, custo }: "está certo"). */
function duvidaCadastro(p, e, conf = {}) {
  const custo = Number(p?.price_cost) || 0; const loja = Number(p?.price_retail) || 0;
  if (!(custo > 0)) return 'sem custo no cadastro';
  if (loja > 0 && custo >= loja * 0.9 && !conf?.custo) return 'custo quase igual (ou maior) que o preço da loja';
  if (!e) return 'sem custo de envio calculado';
  if (e.medidaPadrao && !conf?.medidas) return 'medida padrão no cadastro';
  if (e.semAuto) return 'sem medida no cadastro';
  return '';
}
/** Travas da API para um pedido de preço (antes de falar com o canal). Volta o corpo normalizado ou lança 400. */
function conferirPedido(body = {}) {
  const canal = String(body.canal || '');
  if (!CANAIS.includes(canal)) throw fail('Canal inválido (ml, shopee_m, shopee_g ou tiktok).');
  const modo = body.modo === 'aplicar' ? 'aplicar' : body.modo === 'validar' ? 'validar' : null;
  if (!modo) throw fail("Informe modo: 'validar' (só confere) ou 'aplicar'.");
  const atual = Number(body.precoAtualCents), novo = Number(body.precoNovoCents);
  if (!intOk(atual) || !intOk(novo) || novo > 10 ** 9) throw fail('Preços inválidos (centavos inteiros).');
  if (novo <= atual) throw fail('O reajuste nunca baixa preço (o novo tem que ser maior que o atual).');
  if (novo > Math.round(atual * (1 + TETO_CONFIAVEL))) throw fail(`Aumento acima de ${Math.round(TETO_CONFIAVEL * 100)}%: não muda sozinho (vira sugestão de kit).`);
  const itemId = txt(body.itemId, 40);
  if (canal === 'ml' && !/^MLB\d{1,30}$/.test(itemId)) throw fail('Anúncio do ML inválido.');
  if (canal !== 'ml' && !/^\d{1,30}$/.test(itemId)) throw fail('Anúncio inválido.');
  const productId = txt(body.productId, 64);
  if (!productId) throw fail('Falta o produto do MdV.');
  const modelId = body.modelId == null || body.modelId === '' || Number(body.modelId) === 0 ? null : txt(body.modelId, 40);
  if (modelId && !/^\d{1,30}$/.test(modelId)) throw fail('Variação inválida.');
  const skuId = body.skuId == null || body.skuId === '' ? null : txt(body.skuId, 40);
  if (canal === 'tiktok' && !(skuId && /^\d{1,30}$/.test(skuId))) throw fail('Falta o SKU do TikTok.');
  return { canal, modo, atual, novo, itemId, productId, modelId, skuId, connectionId: canal === 'shopee_g' ? txt(body.connectionId, 64) : canal === 'shopee_m' ? SHOPEE_PRIMARY : null,
    motivo: txt(body.motivo, 300), origem: txt(body.origem || 'manual', 20), rodada: txt(body.rodada, 40) };
}
/** Preço (centavos) de um item/modelo da Shopee: original_price; promoção = preço atual menor que o original. */
function precoShopee(priceInfo) {
  const p = Array.isArray(priceInfo) ? priceInfo[0] : priceInfo;
  const original = cents(p?.original_price), atual = cents(p?.current_price);
  return { precoCents: original, promocao: !!(original && atual && atual < original), atualCents: atual };
}
/** Preço (centavos) de um SKU do TikTok (202309: price.sale_price; senão tax_exclusive_price ou amount). */
function precoTiktok(sku) {
  const p = sku?.price || {};
  return cents(p.sale_price ?? p.tax_exclusive_price ?? p.amount);
}

// ---------- serviço ----------
function createAgentRepricing({ pool, ml, shopee, tiktok, insumos, now = () => Date.now(), logger = console } = {}) {
  if (!pool?.query) throw new Error(`${MARK}: falta pool`);
  const consulta = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
  let pronto = null;
  function ensure() {
    if (!pronto) pronto = pool.query(`CREATE TABLE IF NOT EXISTS mdv_reajuste_historico (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, em DATETIME NOT NULL, canal VARCHAR(12) NOT NULL, connection_id VARCHAR(64) NULL,
      item_id VARCHAR(40) NOT NULL, model_id VARCHAR(40) NULL, sku_id VARCHAR(40) NULL, product_id VARCHAR(64) NULL, sku VARCHAR(120) NULL,
      preco_antes_cents INT NOT NULL, preco_depois_cents INT NOT NULL, motivo VARCHAR(300) NULL, origem VARCHAR(20) NULL, rodada VARCHAR(40) NULL,
      modo VARCHAR(10) NOT NULL, resultado VARCHAR(12) NOT NULL, detalhe VARCHAR(300) NULL,
      KEY idx_mdv_reajuste_em (em), KEY idx_mdv_reajuste_item (canal, item_id)) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { pronto = null; throw e; });
    return pronto;
  }

  async function contexto() {
    const cats = await consulta('SELECT id, parent_id FROM categories');
    const uni = await consulta('SELECT product_id, COUNT(*) AS n FROM units GROUP BY product_id');
    return { categorias: new Map(cats.map((c) => [String(c.id), c])), unidades: new Map(uni.map((u) => [String(u.product_id), Number(u.n)])) };
  }
  async function produtos(ids) {
    const lista = [...new Set(ids.map((x) => txt(x, 64)).filter(Boolean))];
    const out = new Map();
    for (const l of lotes(lista, 500)) {
      for (const r of await consulta('SELECT id, sku, name, price_cost, price_retail, dimensions, status, category_id, specs FROM products WHERE id IN (?)', [l])) out.set(String(r.id), r);
    }
    return out;
  }
  async function envios(ids) {
    if (!insumos?.paraProdutos) return { impostoPct: null, envio: {} };
    const out = { impostoPct: null, envio: {} };
    for (const l of lotes([...new Set(ids)], 400)) {
      const r = await insumos.paraProdutos(l);
      out.impostoPct = r?.config?.imposto_pct ?? out.impostoPct;
      Object.assign(out.envio, r?.envio || {});
    }
    return out;
  }
  async function tiktokSalvo() {
    try { const [r] = await consulta("SELECT config FROM channel_fee_settings WHERE channel = 'tiktok' LIMIT 1"); return r ? json(r.config, null) : null; } catch { return null; }
  }
  /** Completa cada anúncio com o produto (custo, nome, SKU), o envio do MdV e o motivo para ficar fora. */
  async function completar(linhas) {
    const ctx = await contexto();
    const prods = await produtos(linhas.map((l) => l.productId));
    const env = await envios([...prods.keys()]);
    const conf = await conferidos(consulta, [...prods.values()]);
    return { impostoPct: env.impostoPct, itens: linhas.map((l) => {
      const p = prods.get(String(l.productId));
      const custoCents = p ? Math.round(Number(p.price_cost) || 0) : 0;
      const e = p ? env.envio[String(p.id)] : null;
      let excluir = l.excluir || '';
      if (!excluir && !p) excluir = 'produto do vínculo não existe no MdV';
      if (!excluir) excluir = motivoAparelho(p, ctx);
      if (!excluir && !(custoCents > 0)) excluir = 'sem custo no cadastro';
      if (!excluir && !(l.precoCents > 0)) excluir = 'preço não lido no canal';
      // mesma decisão da equipe de anúncios (07/12): custo >= preço é cadastro suspeito; não sobe preço às cegas
      if (!excluir && custoCents >= l.precoCents) excluir = 'custo igual ou maior que o preço (conferir o custo no cadastro)';
      // medida-padrao-v1: só no TikTok (entrou no reajuste em 27/12/2026); ML e Shopee continuam como estavam
      const envioCents = l.canal === 'tiktok' ? require('./insumosEnvio.cjs').envioParaPreco(e) : e ? Math.max(0, Math.round(Number(e.custoCents) || 0)) : 0;
      return { ...l, sku: txt(p?.sku || l.sku, 120), nome: txt(p?.name || l.titulo, 160), custoCents, envioCents,
        ...(l.canal === 'tiktok' && e?.medidaPadrao ? { medidaPadrao: true } : {}), envioResumo: txt(e?.resumo, 120), duvida: duvidaCadastro(p, e, conf.get(String(p?.id))), excluir };
    }) };
  }

  // --- ML ---
  async function seller() {
    const [r] = await consulta('SELECT user_id FROM mercado_livre_settings WHERE id = 1 LIMIT 1');
    const id = String(r?.user_id || '');
    if (!/^\d+$/.test(id)) throw fail('Conecte a conta principal do Mercado Livre.', 409);
    return id;
  }
  async function anunciosMl({ offset, limite, skus }) {
    const rows = await consulta(`SELECT ml.item_id, ml.variation_id, ml.product_id, p.sku, p.price_cost FROM mercado_livre_products ml
      LEFT JOIN products p ON p.id COLLATE utf8mb4_unicode_ci = ml.product_id COLLATE utf8mb4_unicode_ci
      ${skus.length ? 'WHERE p.sku IN (?)' : ''} ORDER BY ml.item_id`, skus.length ? [skus] : []);
    const porItem = new Map();
    for (const r of rows) {
      const id = String(r.item_id || '').toUpperCase(); if (!/^MLB\d+$/.test(id)) continue;
      const atual = porItem.get(id);
      // item com variações ligadas a produtos diferentes: fica o de MAIOR custo (conta conservadora)
      if (!atual || Number(r.price_cost || 0) > Number(atual.price_cost || 0)) porItem.set(id, r);
    }
    const ids = [...porItem.keys()]; const total = ids.length;
    const pagina = ids.slice(offset, offset + limite);
    const linhas = [];
    const conta = await seller().catch(() => '');
    for (const l of lotes(pagina, 20)) {
      const ATR = 'id,title,price,status,category_id,listing_type_id,catalog_listing,shipping,variations,tags,channels,seller_id';
      let resp = [];
      try { resp = await ml.request(`/items?ids=${l.join(',')}&attributes=${ATR}`); }
      catch (e) {
        // o ML nega (403) o lote inteiro quando um item do lote não é mais da conta: lê um por um
        resp = [];
        for (const id of l) {
          try { resp.push({ code: 200, body: await ml.request(`/items/${id}?attributes=${ATR}`) }); }
          catch (e2) { linhas.push({ canal: 'ml', itemId: id, productId: porItem.get(id).product_id, precoCents: null, excluir: `ML não respondeu (${txt(e2?.remoteStatus || e2?.message, 40)})` }); }
        }
      }
      for (const x of Array.isArray(resp) ? resp : []) {
        const b = x?.body || {}; const id = String(b.id || '').toUpperCase();
        if (!porItem.has(id)) continue;
        const vinc = porItem.get(id);
        const vars = Array.isArray(b.variations) ? b.variations : [];
        const precos = [...new Set(vars.map((v) => cents(v.price)).filter(Boolean))];
        let excluir = '';
        if (x.code !== 200) excluir = `ML respondeu ${x.code}`;
        else if (conta && b.seller_id && String(b.seller_id) !== conta) excluir = 'anúncio de outra conta do ML';
        else if (b.status !== 'active') excluir = b.status === 'paused' ? 'pausado' : `status ${txt(b.status, 20)}`;
        else if (b.catalog_listing === true) excluir = 'catálogo do ML (preço disputado no catálogo)';
        else if (Array.isArray(b.tags) && b.tags.includes('dynamic_standard_price')) excluir = 'automação de preço do ML';
        else if (precos.length > 1) excluir = 'variações com preços diferentes';
        else if (Array.isArray(b.channels) && !(b.channels.length === 1 && b.channels[0] === 'marketplace')) excluir = 'anúncio em outros canais além do marketplace';
        linhas.push({ canal: 'ml', itemId: id, modelId: null, productId: String(vinc.product_id || ''), titulo: txt(b.title, 160), status: txt(b.status, 20),
          precoCents: precos[0] || cents(b.price), excluir,
          ml: { categoria: txt(b.category_id, 20), listingType: txt(b.listing_type_id, 20), logistica: txt(b.shipping?.logistic_type, 30), freteGratis: b.shipping?.free_shipping === true, variacoes: vars.length } });
      }
    }
    return { total, linhas };
  }

  // --- Shopee ---
  async function anunciosShopee(canal, { offset, limite, skus }) {
    const rows = await consulta(`SELECT sp.connection_id, sp.shopee_item_id, sp.shopee_model_id, sp.product_id, p.sku FROM shopee_products sp
      LEFT JOIN products p ON p.id COLLATE utf8mb4_unicode_ci = sp.product_id COLLATE utf8mb4_unicode_ci
      WHERE sp.shopee_item_id > 0 ${canal === 'shopee_m' ? "AND (sp.connection_id = 'primary' OR sp.connection_id IS NULL OR sp.connection_id = '')" : "AND sp.connection_id <> 'primary' AND sp.connection_id <> ''"}
      ${skus.length ? 'AND p.sku IN (?)' : ''} ORDER BY sp.shopee_item_id`, skus.length ? [skus] : []);
    const porItem = new Map();
    for (const r of rows) {
      const conn = canal === 'shopee_m' ? SHOPEE_PRIMARY : String(r.connection_id);
      const k = `${conn}|${r.shopee_item_id}`;
      if (!porItem.has(k)) porItem.set(k, { conn, itemId: String(r.shopee_item_id), vinculos: new Map() });
      porItem.get(k).vinculos.set(String(Number(r.shopee_model_id) > 0 ? r.shopee_model_id : 0), String(r.product_id || ''));
    }
    const itens = [...porItem.values()]; const total = itens.length;
    const pagina = itens.slice(offset, offset + limite);
    const linhas = [];
    const porConexao = new Map();
    for (const it of pagina) { if (!porConexao.has(it.conn)) porConexao.set(it.conn, []); porConexao.get(it.conn).push(it); }
    for (const [conn, lista] of porConexao) {
      for (const l of lotes(lista, 50)) {
        let base = [];
        try { const r = await shopee.get(conn, '/api/v2/product/get_item_base_info', { item_id_list: l.map((x) => x.itemId).join(',') }); if (r?.error) throw new Error(r.message || r.error); base = r?.response?.item_list || []; }
        catch (e) { for (const it of l) for (const [m, pid] of it.vinculos) linhas.push({ canal, connectionId: conn, itemId: it.itemId, modelId: m === '0' ? null : m, productId: pid, precoCents: null, excluir: `Shopee não respondeu (${txt(e?.message, 60)})` }); continue; }
        const mapa = new Map(base.map((b) => [String(b.item_id), b]));
        for (const it of l) {
          const b = mapa.get(it.itemId);
          const status = txt(b?.item_status, 20);
          const exStatus = !b ? 'anúncio não encontrado na Shopee' : status !== 'NORMAL' ? (status === 'UNLIST' ? 'pausado (deslistado)' : `status ${status}`) : '';
          const temModelo = b && (b.has_model === true || b.has_model === 1 || b.has_model === '1');
          if (!temModelo) {
            const pr = precoShopee(b?.price_info);
            const pid = it.vinculos.get('0') || [...it.vinculos.values()][0];
            linhas.push({ canal, connectionId: conn, itemId: it.itemId, modelId: null, productId: pid, titulo: txt(b?.item_name, 160), status, precoCents: pr.precoCents,
              excluir: exStatus || (pr.promocao ? 'promoção ativa na Shopee' : '') });
            continue;
          }
          let modelos = [];
          if (!exStatus) {
            try { const r = await shopee.get(conn, '/api/v2/product/get_model_list', { item_id: it.itemId }); if (r?.error) throw new Error(r.message || r.error); modelos = r?.response?.model || []; }
            catch (e) { for (const [m, pid] of it.vinculos) linhas.push({ canal, connectionId: conn, itemId: it.itemId, modelId: m === '0' ? null : m, productId: pid, titulo: txt(b?.item_name, 160), precoCents: null, excluir: `Shopee não respondeu (${txt(e?.message, 60)})` }); continue; }
          }
          const porModelo = new Map(modelos.map((m) => [String(m.model_id), m]));
          for (const [m, pid] of it.vinculos) {
            const mod = porModelo.get(m);
            const pr = precoShopee(mod?.price_info);
            linhas.push({ canal, connectionId: conn, itemId: it.itemId, modelId: m === '0' ? null : m, productId: pid, titulo: txt(`${b?.item_name || ''}${mod?.model_name ? ` (${mod.model_name})` : ''}`, 160), status, precoCents: pr.precoCents,
              excluir: exStatus || (m === '0' ? 'anúncio com variações sem a variação no vínculo' : !mod ? 'variação não encontrada na Shopee' : pr.promocao ? 'promoção ativa na Shopee' : '') });
          }
        }
      }
    }
    return { total, linhas };
  }

  // --- TikTok ---
  async function anunciosTiktok({ offset, limite, skus }) {
    const rows = await consulta(`SELECT t.product_id, t.tiktok_product_id, t.tiktok_sku_id, p.sku FROM tiktok_shop_products t
      LEFT JOIN products p ON p.id COLLATE utf8mb4_unicode_ci = t.product_id COLLATE utf8mb4_unicode_ci
      WHERE t.status = 'ACTIVATE' AND t.tiktok_product_id IS NOT NULL AND t.tiktok_product_id <> '' ${skus.length ? 'AND (p.sku IN (?) OR p.id IN (SELECT f.parent_id FROM products f WHERE f.sku IN (?)))' : ''} ORDER BY t.tiktok_product_id`, skus.length ? [skus, skus] : []);
    const total = rows.length;
    const pagina = rows.slice(offset, offset + limite);
    const linhas = [];
    for (const r of pagina) {
      const base = { canal: 'tiktok', itemId: String(r.tiktok_product_id), skuId: r.tiktok_sku_id ? String(r.tiktok_sku_id) : null, productId: String(r.product_id || '') };
      try {
        const d = (await tiktok.call({ method: 'GET', pathname: `/product/202309/products/${encodeURIComponent(base.itemId)}` }))?.data || {};
        const lista = Array.isArray(d.skus) ? d.skus : [];
        // tiktok-cores-v1 (27/12/2026): o custo da família fica em cada cor, não no pai ("sem custo no cadastro" tirava 145 anúncios do reajuste).
        // Anúncio com cores = uma linha por cor, casada pelo SKU da cor.
        const cores = lista.length ? await consulta('SELECT id, sku FROM products WHERE parent_id = ? AND sku IN (?)', [base.productId, lista.map((s) => txt(s.seller_sku, 120) || '-')]) : [];
        const porSku = new Map(cores.filter((c) => c?.sku).map((c) => [String(c.sku), String(c.id)]));
        if (porSku.size) {
          for (const s of lista) {
            const pid = porSku.get(txt(s.seller_sku, 120));
            linhas.push({ ...base, skuId: String(s.id), productId: pid || base.productId, sku: txt(s.seller_sku, 120), titulo: txt(d.title, 160), status: txt(d.status, 20), precoCents: precoTiktok(s),
              excluir: d.status && d.status !== 'ACTIVATE' ? `status ${txt(d.status, 20)}` : pid ? '' : 'cor do TikTok não encontrada no MdV' });
          }
          continue;
        }
        const sku = (base.skuId ? lista.find((s) => String(s.id) === base.skuId) : null) || (lista.length === 1 ? lista[0] : null);
        const status = txt(d.status, 20);
        linhas.push({ ...base, skuId: sku ? String(sku.id) : base.skuId, titulo: txt(d.title, 160), status, precoCents: sku ? precoTiktok(sku) : null,
          excluir: status && status !== 'ACTIVATE' ? `status ${status}` : !sku ? 'SKU do TikTok não encontrado no produto' : '' });
      } catch (e) { linhas.push({ ...base, precoCents: null, excluir: `TikTok não respondeu (${txt(e?.message, 60)})` }); }
    }
    return { total, linhas };
  }

  async function anuncios(query = {}) {
    const canal = String(query.canal || '');
    if (!CANAIS.includes(canal)) throw fail('Informe canal: ml, shopee_m, shopee_g ou tiktok.');
    const offset = Math.max(0, Number.parseInt(query.offset, 10) || 0);
    const limite = Math.min(200, Math.max(1, Number.parseInt(query.limite, 10) || 100));
    const skus = [...new Set(String(query.skus || '').split(',').map((s) => txt(s, 120)).filter(Boolean))].slice(0, 50);
    const r = canal === 'ml' ? await anunciosMl({ offset, limite, skus }) : canal === 'tiktok' ? await anunciosTiktok({ offset, limite, skus }) : await anunciosShopee(canal, { offset, limite, skus });
    const c = await completar(r.linhas);
    return { canal, offset, limite, total: r.total, proximo: offset + limite < r.total ? offset + limite : null, impostoPct: c.impostoPct,
      regra: regraTaxas(canal, canal === 'tiktok' ? await tiktokSalvo() : null), itens: c.itens };
  }

  // --- pedido de preço (validar / aplicar) ---
  const emAndamento = new Set();
  const aplicadas = [];
  async function registrar(p, resultado, detalhe, sku = null) {
    try {
      await ensure();
      await pool.query(`INSERT INTO mdv_reajuste_historico (em, canal, connection_id, item_id, model_id, sku_id, product_id, sku, preco_antes_cents, preco_depois_cents, motivo, origem, rodada, modo, resultado, detalhe)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [new Date(now()), p.canal, p.connectionId, p.itemId, p.modelId, p.skuId, p.productId, sku, p.atual, p.novo, p.motivo || null, p.origem, p.rodada || null, p.modo, resultado, txt(detalhe, 300) || null]);
    } catch (e) { logger.warn?.(`[${MARK}] histórico:`, e?.message || e); }
  }
  async function vinculado(p) {
    if (p.canal === 'ml') return (await consulta('SELECT 1 AS x FROM mercado_livre_products WHERE item_id = ? AND product_id = ? LIMIT 1', [p.itemId, p.productId])).length > 0;
    if (p.canal === 'tiktok') return (await consulta(`SELECT 1 AS x FROM tiktok_shop_products WHERE tiktok_product_id = ? AND (product_id = ?
      OR product_id COLLATE utf8mb4_unicode_ci = (SELECT f.parent_id COLLATE utf8mb4_unicode_ci FROM products f WHERE f.id = ? LIMIT 1)) LIMIT 1`, [p.itemId, p.productId, p.productId])).length > 0;
    const conn = p.canal === 'shopee_m' ? "(connection_id = 'primary' OR connection_id IS NULL OR connection_id = '')" : 'connection_id = ?';
    return (await consulta(`SELECT 1 AS x FROM shopee_products WHERE shopee_item_id = ? AND product_id = ? AND ${conn} LIMIT 1`, [p.itemId, p.productId, ...(p.canal === 'shopee_g' ? [p.connectionId] : [])])).length > 0;
  }
  async function precoMl(p) {
    const { createListingPriceHandlers } = require('./mercadoLivreListingPrice.cjs');
    const vendedor = await seller();
    const h = createListingPriceHandlers({ pool, settings: async () => ({ user_id: vendedor }), request: ml.request });
    const req = { params: { itemId: p.itemId }, query: { parentId: p.productId }, body: {} };
    const extra = await ml.request(`/items/${p.itemId}?attributes=id,status,catalog_listing`);
    if (extra?.catalog_listing === true) throw fail('Catálogo do ML: o preço é disputado no catálogo, não mexo.', 409);
    const atual = await h.read(req, { requireMdvListingLink: true });
    if (atual.status !== 'active') throw fail(`Anúncio ${atual.status || 'sem status'}: só mexo em anúncio ativo.`, 409);
    if (atual.automated || !atual.automationKnown) throw fail('Automação de preço do ML ativa (ou não deu para conferir).', 409);
    if (atual.promotion) throw fail('Promoção vigente no ML.', 409);
    if (atual.quantityPricing) throw fail('Preço por quantidade/B2B no ML.', 409);
    if (!Array.isArray(atual.channels) || atual.channels.length !== 1 || atual.channels[0] !== 'marketplace') throw fail('Anúncio em outros canais além do marketplace.', 409);
    if (atual.priceCents !== p.atual) throw fail(`O preço no ML mudou (agora ${atual.priceCents} centavos). Consulte de novo.`, 409);
    if (p.modo === 'validar') return { validado: true, precoCanalCents: atual.priceCents };
    const r = await h.update({ ...req, body: { confirm: true, priceCents: p.novo, expectedPriceCents: p.atual, confirmAllVariations: true } });
    return { aplicado: true, precoCanalCents: r.priceCents };
  }
  async function lerShopee(p) {
    const r = await shopee.get(p.connectionId, '/api/v2/product/get_item_base_info', { item_id_list: p.itemId });
    if (r?.error) throw fail(`Shopee: ${txt(r.message || r.error, 120)}`, 502);
    const b = r?.response?.item_list?.[0];
    if (!b) throw fail('Anúncio não encontrado na Shopee.', 404);
    if (b.item_status !== 'NORMAL') throw fail(`Anúncio ${txt(b.item_status, 20)} na Shopee: só mexo em anúncio ativo.`, 409);
    const temModelo = b.has_model === true || b.has_model === 1 || b.has_model === '1';
    if (!temModelo) { if (p.modelId) throw fail('O anúncio não tem mais variações.', 409); return { modelos: null, alvo: precoShopee(b.price_info) }; }
    if (!p.modelId) throw fail('Anúncio com variações: falta a variação do vínculo.', 409);
    const m = await shopee.get(p.connectionId, '/api/v2/product/get_model_list', { item_id: p.itemId });
    if (m?.error) throw fail(`Shopee: ${txt(m.message || m.error, 120)}`, 502);
    const modelos = (m?.response?.model || []).map((x) => ({ modelId: String(x.model_id), ...precoShopee(x.price_info) }));
    const alvo = modelos.find((x) => x.modelId === p.modelId);
    if (!alvo) throw fail('Variação não encontrada na Shopee.', 409);
    if (modelos.some((x) => !(x.precoCents > 0))) throw fail('Não deu para ler o preço de todas as variações.', 502);
    return { modelos, alvo };
  }
  async function precoShopeePedido(p) {
    const lido = await lerShopee(p);
    if (lido.alvo.promocao) throw fail('Promoção ativa na Shopee.', 409);
    if (lido.alvo.precoCents !== p.atual) throw fail(`O preço na Shopee mudou (agora ${lido.alvo.precoCents} centavos). Consulte de novo.`, 409);
    if (p.modo === 'validar') return { validado: true, precoCanalCents: lido.alvo.precoCents };
    // Com variações a Shopee completa as omitidas com o primeiro preço: manda todas, as outras com o preço atual (igual ao channelPricing.ts).
    const priceList = lido.modelos ? lido.modelos.map((x) => ({ model_id: Number(x.modelId), original_price: (x.modelId === p.modelId ? p.novo : x.precoCents) / 100 }))
      : [{ model_id: 0, original_price: p.novo / 100 }];
    const r = await shopee.post(p.connectionId, '/api/v2/product/update_price', { item_id: Number(p.itemId), price_list: priceList });
    if (r?.error || (Array.isArray(r?.response?.failure_list) && r.response.failure_list.length)) throw fail(`A Shopee recusou: ${txt(r?.message || r?.error || r?.response?.failure_list?.[0]?.failed_reason, 160)}`, 409);
    const depois = await lerShopee(p).catch(() => null);
    if (!depois || depois.alvo.precoCents !== p.novo) throw fail('A Shopee não confirmou o preço novo. Confira o anúncio antes de repetir.', 502);
    return { aplicado: true, precoCanalCents: depois.alvo.precoCents };
  }
  async function lerTiktok(p) {
    const d = (await tiktok.call({ method: 'GET', pathname: `/product/202309/products/${encodeURIComponent(p.itemId)}` }))?.data || {};
    if (d.status && d.status !== 'ACTIVATE') throw fail(`Produto ${txt(d.status, 20)} no TikTok: só mexo em anúncio ativo.`, 409);
    const sku = (Array.isArray(d.skus) ? d.skus : []).find((s) => String(s.id) === p.skuId);
    if (!sku) throw fail('SKU não encontrado no TikTok.', 409);
    return { precoCents: precoTiktok(sku), moeda: txt(sku.price?.currency || 'BRL', 3) || 'BRL' };
  }
  async function precoTiktokPedido(p) {
    const lido = await lerTiktok(p);
    if (lido.precoCents !== p.atual) throw fail(`O preço no TikTok mudou (agora ${lido.precoCents} centavos). Consulte de novo.`, 409);
    if (p.modo === 'validar') return { validado: true, precoCanalCents: lido.precoCents };
    await tiktok.call({ method: 'POST', pathname: `/product/202309/products/${encodeURIComponent(p.itemId)}/prices/update`,
      body: { skus: [{ id: p.skuId, price: { amount: (p.novo / 100).toFixed(2), currency: lido.moeda } }] } });
    const depois = await lerTiktok(p).catch(() => null);
    if (!depois || depois.precoCents !== p.novo) throw fail('O TikTok não confirmou o preço novo (pode levar alguns minutos). Confira antes de repetir.', 502);
    return { aplicado: true, precoCanalCents: depois.precoCents };
  }
  async function preco(body = {}) {
    const p = conferirPedido(body);
    const chave = `${p.canal}|${p.itemId}`;
    if (emAndamento.has(chave)) throw fail('Já há um pedido de preço em andamento para este anúncio.', 409);
    if (p.modo === 'aplicar') {
      while (aplicadas.length && now() - aplicadas[0] > 3600e3) aplicadas.shift();
      if (aplicadas.length >= MAX_APLICAR_HORA) throw fail(`Limite de ${MAX_APLICAR_HORA} mudanças de preço por hora.`, 429);
    }
    emAndamento.add(chave);
    let sku = null;
    try {
      if (!(await vinculado(p))) throw fail('Este anúncio não está vinculado a esse produto no MdV.', 404);
      sku = (await consulta('SELECT sku FROM products WHERE id = ? LIMIT 1', [p.productId]))[0]?.sku || null;
      const [prod] = await consulta('SELECT id, category_id, specs, price_cost, price_retail, dimensions FROM products WHERE id = ? LIMIT 1', [p.productId]);
      const aparelho = prod ? motivoAparelho(prod, await contexto()) : '';
      if (aparelho) throw fail(`Fora do reajuste: ${aparelho}.`, 409);
      if (p.novo > Math.round(p.atual * (1 + TETO_AUMENTO))) { // a API confere o cadastro de novo: não confia no painel
        const duvida = duvidaCadastro(prod, (await envios([p.productId])).envio[p.productId], (await conferidos(consulta, [prod])).get(String(prod.id)));
        if (duvida) throw fail(`Aumento acima de ${Math.round(TETO_AUMENTO * 100)}% com cadastro duvidoso (${duvida}): corrija o cadastro antes.`, 409);
      }
      if (p.modo === 'aplicar') aplicadas.push(now());
      const r = p.canal === 'ml' ? await precoMl(p) : p.canal === 'tiktok' ? await precoTiktokPedido(p) : await precoShopeePedido(p);
      if (p.modo === 'aplicar') await registrar(p, 'aplicado', '', sku);
      return { ok: true, canal: p.canal, itemId: p.itemId, modo: p.modo, precoAntesCents: p.atual, precoNovoCents: p.novo, ...r };
    } catch (e) {
      if (p.modo === 'aplicar') await registrar(p, e?.statusCode && e.statusCode < 500 ? 'recusado' : 'erro', e?.message || String(e), sku);
      throw e;
    } finally { emAndamento.delete(chave); }
  }

  // --- vendas com lucro negativo (gatilho "a cada venda nova com prejuízo") ---
  async function vendasNegativas(query = {}) {
    const desde = query.desde && Number.isFinite(Date.parse(query.desde)) ? new Date(query.desde) : new Date(now() - 24 * 3600e3);
    const lim = Math.min(100, Math.max(1, Number.parseInt(query.limite, 10) || 50));
    const rows = await consulta(`SELECT p.channel, p.connection_id, p.external_id, p.profit_cents, p.computed_at,
        JSON_EXTRACT(c.sale_json, '$.details.items') AS itens
      FROM marketplace_sale_profit p
      LEFT JOIN marketplace_sales_cache c ON c.external_id COLLATE utf8mb4_unicode_ci = p.external_id COLLATE utf8mb4_unicode_ci
        AND c.channel = (CASE WHEN p.channel LIKE 'shopee%' THEN 'shopee' ELSE p.channel END)
      WHERE p.profit_cents < 0 AND p.computed_at > ? ORDER BY p.computed_at LIMIT ?`, [desde, lim]);
    const canalDe = (c) => (c === 'mercado_livre' ? 'ml' : c === 'shopee_mv' ? 'shopee_m' : c === 'shopee_g' ? 'shopee_g' : c === 'tiktok' ? 'tiktok' : null);
    return { vendas: rows.map((r) => ({ canal: canalDe(r.channel), connectionId: txt(r.connection_id, 64), externalId: txt(r.external_id, 80), lucroCents: Number(r.profit_cents),
      em: r.computed_at, itens: (json(r.itens, []) || []).map((i) => ({ sku: txt(i?.sku, 120), quantidade: Math.max(1, Number(i?.quantity) || 1), precoUnitCents: Number(i?.unit_price_cents) || null })).filter((i) => i.sku) })).filter((v) => v.canal) };
  }
  async function historico(query = {}) {
    await ensure();
    const lim = Math.min(500, Math.max(1, Number.parseInt(query.limite, 10) || 100));
    const rows = await consulta(`SELECT em, canal, item_id, model_id, sku, preco_antes_cents, preco_depois_cents, motivo, origem, modo, resultado, detalhe
      FROM mdv_reajuste_historico ORDER BY id DESC LIMIT ?`, [lim]);
    return { historico: rows };
  }

  // pausa-prejuizo-v1: anúncio no prejuízo com cadastro duvidoso sai do ar e volta sozinho quando o cadastro é corrigido em Pendências
  const local = (rota, corpo) => fetch(`http://127.0.0.1:${process.env.PORT || 4000}${rota}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-agent-key': String(process.env.MDV_MONITOR_KEY || '') }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(60000) });
  const pausa = createPausaPrejuizo({ pool, shopee, tiktok, ml, vinculado, duvidaCadastro, insumosDe: envios, logger,
    taxasDoCanal: async (canal) => { const regra = regraTaxas(canal, canal === 'tiktok' ? await tiktokSalvo() : null); return (preco) => taxasPorFaixa(regra, preco); },
    custosMl: async (corpo) => { const r = await local('/agent/monitor/ml/custos', corpo); const j = await r.json().catch(() => ({})); if (!r.ok || !Array.isArray(j.opcoes)) throw new Error('os custos do ML não responderam'); return corpo.precos.map((x) => { const o = j.opcoes.find((y) => Math.abs(y.preco - x) < 0.005); return o && !(o.frete == null && x >= 79) ? o : null; }); },
    avisar: (grupo, linhas) => local('/agent/monitor/alert', { grupo, text: linhas.join('\n') }).catch(() => {}),
    mudarPreco: async ({ canal, conn, itemId, ref, productId, sku, atual, novo, vivo }) => {
      const p = { canal, connectionId: conn || null, itemId, modelId: canal.startsWith('shopee') ? ref || null : null, skuId: canal === 'tiktok' ? ref : null, productId, atual, novo, motivo: 'cadastro corrigido em Pendências', origem: 'pendencias', modo: 'aplicar' };
      const reais = (c) => c / 100;
      try {
        if (canal === 'ml') await ml.request(`/items/${itemId}`, { method: 'PUT', body: JSON.stringify(vivo.variacoes?.length ? { variations: vivo.variacoes.map((id) => ({ id, price: reais(novo) })) } : { price: reais(novo) }) });
        else if (canal === 'tiktok') await tiktok.call({ method: 'POST', pathname: `/product/202309/products/${encodeURIComponent(itemId)}/prices/update`, body: { skus: [{ id: ref, price: { amount: reais(novo).toFixed(2), currency: 'BRL' } }] } });
        else {
          const r = await shopee.post(conn, '/api/v2/product/update_price', { item_id: Number(itemId), price_list: vivo.skus.map((s) => ({ model_id: Number(s.ref) || 0, original_price: reais(s.ref === ref || vivo.skus.length === 1 ? novo : s.precoCents) })) });
          if (r?.error || r?.response?.failure_list?.length) throw new Error(`A Shopee recusou: ${txt(r?.message || r?.error || r.response.failure_list[0]?.failed_reason, 160)}`);
        }
        await registrar(p, 'aplicado', '', sku);
      } catch (e) { await registrar(p, 'recusado', e?.message || String(e), sku); throw e; }
    } });

  function register(fastify, { authorize }) {
    if (typeof authorize !== 'function') throw new Error(`${MARK}: falta authorize`);
    const rota = (fn, de) => async (req, reply) => {
      if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
      try { reply.header('Cache-Control', 'no-store'); return await fn(de === 'body' ? (req.body || {}) : (req.query || {})); }
      catch (error) {
        if (error?.statusCode) return reply.code([502, 504].includes(error.statusCode) ? 422 : error.statusCode).send({ error: error.message }); // a Cloudflare esconde o corpo do 502
        if (error?.remoteStatus) return reply.code(502).send({ error: `O canal não respondeu (status ${Number(error.remoteStatus) || 0}).` });
        logger.error?.(`[${MARK}]`, txt(error?.message || error, 200));
        return reply.code(500).send({ error: 'Falha no reajuste de preços.' });
      }
    };
    fastify.get('/agent/monitor/reajuste/anuncios', rota(anuncios, 'query'));
    fastify.post('/agent/monitor/reajuste/preco', rota(preco, 'body'));
    fastify.get('/agent/monitor/reajuste/vendas-negativas', rota(vendasNegativas, 'query'));
    fastify.get('/agent/monitor/reajuste/historico', rota(historico, 'query'));
    fastify.post('/agent/monitor/reajuste/pausar', rota(pausa.pausar, 'body'));
    fastify.get('/agent/monitor/reajuste/pausados', rota(pausa.resumo, 'query'));
    pausa.start();
  }
  return { anuncios, preco, vendasNegativas, historico, register, ensure };
}

module.exports = { MARK, CANAIS, TETO_AUMENTO, TETO_CONFIAVEL, duvidaCadastro, MAX_APLICAR_HORA, SHOPEE_FAIXAS, SHOPEE_EXTRA_PCT, createAgentRepricing, canalShopee, regraTaxas, taxasPorFaixa,
  motivoAparelho, conferirPedido, precoShopee, precoTiktok };
