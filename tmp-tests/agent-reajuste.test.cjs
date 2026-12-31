'use strict';
// agent-reajuste-v1 (08/12/2026, pedido aprovado pelo dono): reajuste de preços dos anúncios com prejuízo.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentRepricing, regraTaxas, taxasPorFaixa, conferirPedido, motivoAparelho, canalShopee, precoShopee, precoTiktok, TETO_AUMENTO, TETO_CONFIAVEL, duvidaCadastro } = require('../services/agentRepricing.cjs');
const { patch, MARK } = require('../scripts/deploy-agent-reajuste.cjs');

test('Shopee M: calibrada pelo repasse real (5 × R$ 5,99 deu R$ 22,47 de taxa; 79,00 → 24,25; 37,99 → 14,00; 150 → 48,50)', () => {
  const r = regraTaxas('shopee_m');
  const t = taxasPorFaixa(r, 5.99);
  assert.ok(Math.abs((t.comissao + t.taxaFixa) * 5 - 22.47) < 0.05); // abaixo de R$ 9: parte fixa = metade do preço (real: 22,47)
  const soma = (p) => { const x = taxasPorFaixa(r, p); return Math.round((x.comissao + x.taxaFixa) * 100) / 100; };
  assert.equal(soma(79), 24.25);
  assert.equal(soma(37.99), 14);
  assert.equal(soma(150), 48.5);
  assert.equal(soma(10.99), 7.25);
});
test('Shopee G (CPF): tabela pura (19,90 → 8,48; 29,00 → 10,30)', () => {
  const r = regraTaxas('shopee_g');
  const soma = (p) => { const x = taxasPorFaixa(r, p); return Math.round((x.comissao + x.taxaFixa) * 100) / 100; };
  assert.equal(soma(19.9), 8.48);
  assert.equal(soma(29), 10.3);
  assert.equal(canalShopee('primary'), 'shopee_m');
  assert.equal(canalShopee('9e06ff3a'), 'shopee_g');
});
test('TikTok: tabela do canal (abaixo de R$ 50: 10% + R$ 4; depois 6% + R$ 6; programa de frete 6%, teto R$ 50)', () => {
  const r = regraTaxas('tiktok');
  assert.deepEqual(taxasPorFaixa(r, 30), { comissao: 4.8, taxaFixa: 4 });
  assert.deepEqual(taxasPorFaixa(r, 100), { comissao: 12, taxaFixa: 6 });
  assert.equal(taxasPorFaixa(r, 1000).comissao, 110); // 6% + programa no teto de R$ 50
  const salvo = regraTaxas('tiktok', { commissionPct: 7, fixedFeeCents: 0, tiers: [{ upToCents: null, fixedCents: 500, commissionPct: null }], shippingProgramPct: 0 });
  assert.deepEqual(taxasPorFaixa(salvo, 100), { comissao: 7, taxaFixa: 5 });
  assert.equal(regraTaxas('ml').tipo, 'ml-api');
});
test('travas do pedido: nunca baixa, teto de +200%, modo obrigatório, ids válidos', () => {
  const base = { canal: 'shopee_m', modo: 'validar', itemId: '123', productId: 'p1', precoAtualCents: 599, precoNovoCents: 790 };
  assert.equal(conferirPedido(base).connectionId, 'primary');
  assert.throws(() => conferirPedido({ ...base, precoNovoCents: 599 }), /nunca baixa/);
  assert.throws(() => conferirPedido({ ...base, precoNovoCents: 500 }), /nunca baixa/);
  assert.throws(() => conferirPedido({ ...base, precoNovoCents: Math.round(599 * (1 + TETO_CONFIAVEL)) + 1 }), /acima de 200%/);
  assert.equal(conferirPedido({ ...base, precoNovoCents: Math.round(599 * (1 + TETO_AUMENTO)) + 1 }).novo, 959);
  assert.throws(() => conferirPedido({ ...base, modo: undefined }), /modo/);
  assert.throws(() => conferirPedido({ ...base, canal: 'ml' }), /ML inválido/);
  assert.throws(() => conferirPedido({ ...base, canal: 'tiktok' }), /SKU do TikTok/);
});
test('celular/tablet com IMEI fica fora (unidade, IMEI no cadastro, categoria e filhas)', () => {
  const categorias = new Map([['8b7c4852-c195-4527-8fd7-c3cc2debda42', { id: '8b7c4852-c195-4527-8fd7-c3cc2debda42', parent_id: null }], ['filha', { id: 'filha', parent_id: '8b7c4852-c195-4527-8fd7-c3cc2debda42' }], ['cabos', { id: 'cabos', parent_id: null }]]);
  assert.match(motivoAparelho({ id: 'a', category_id: 'cabos' }, { categorias, unidades: new Map([['a', 2]]) }), /IMEI/);
  assert.match(motivoAparelho({ id: 'b', category_id: 'cabos', specs: '{"imei":"123"}' }, { categorias }), /IMEI/);
  assert.match(motivoAparelho({ id: 'c', category_id: 'filha' }, { categorias }), /celular/);
  assert.equal(motivoAparelho({ id: 'd', category_id: 'cabos' }, { categorias }), '');
});
test('preço lido: Shopee original (promoção = atual menor), TikTok sale_price', () => {
  assert.deepEqual(precoShopee([{ original_price: 10.99, current_price: 10.99 }]), { precoCents: 1099, promocao: false, atualCents: 1099 });
  assert.equal(precoShopee([{ original_price: 10.99, current_price: 8.99 }]).promocao, true);
  assert.equal(precoTiktok({ price: { sale_price: '29.90', currency: 'BRL' } }), 2990);
});

// ---------- serviço com espiões: validar nunca escreve; aplicar chama o endpoint certo ----------
function poolFake() {
  const q = [];
  return { q, query: async (sql, params) => {
    q.push(sql);
    if (/FROM shopee_products WHERE shopee_item_id = \?/.test(sql)) return [[{ x: 1 }]];
    if (/FROM tiktok_shop_products WHERE tiktok_product_id = \?/.test(sql)) return [[{ x: 1 }]];
    if (/SELECT sku FROM products WHERE id = \?/.test(sql)) return [[{ sku: 'FLP2P+TF' }]];
    if (/SELECT id, category_id, specs, price_cost, price_retail, dimensions FROM products WHERE id = \?/.test(sql)) return [[{ id: params[0], category_id: 'cabos', specs: null, price_cost: 270, price_retail: 999 }]];
    if (/FROM categories/.test(sql)) return [[{ id: 'cabos', parent_id: null }]];
    if (/FROM units/.test(sql)) return [[]];
    return [[]];
  } };
}
function shopeeFake({ original = 5.99, atual = original, depois = null } = {}) {
  const chamadas = []; let preco = original;
  return { chamadas, get: async (conn, apiPath, params) => {
    chamadas.push(['GET', conn, apiPath, params]);
    if (apiPath.endsWith('get_item_base_info')) return { error: '', response: { item_list: [{ item_id: Number(params.item_id_list), item_status: 'NORMAL', has_model: false, price_info: [{ original_price: preco, current_price: atual === original ? preco : atual }] }] } };
    return { response: { model: [] } };
  }, post: async (conn, apiPath, body) => { chamadas.push(['POST', conn, apiPath, body]); preco = depois ?? body.price_list[0].original_price; return { error: '', response: { success_list: [{}] } }; } };
}
test('Shopee: validar só lê; aplicar manda update_price e confere; histórico grava antes/depois/por quê', async () => {
  const pool = poolFake(); const sh = shopeeFake();
  const api = createAgentRepricing({ pool, shopee: sh, ml: {}, tiktok: {}, now: () => Date.parse('2026-12-08T22:00:00Z') });
  const pedido = { canal: 'shopee_m', itemId: '555', productId: 'p1', precoAtualCents: 599, precoNovoCents: 890, motivo: 'prejuízo', origem: 'teste' };
  const v = await api.preco({ ...pedido, modo: 'validar' });
  assert.equal(v.validado, true);
  assert.equal(sh.chamadas.filter((c) => c[0] === 'POST').length, 0, 'validar nunca escreve');
  assert.ok(!pool.q.some((s) => /INSERT INTO mdv_reajuste_historico/.test(s)), 'validar não grava histórico');
  const a = await api.preco({ ...pedido, modo: 'aplicar' });
  assert.equal(a.aplicado, true);
  const post = sh.chamadas.find((c) => c[0] === 'POST');
  assert.equal(post[2], '/api/v2/product/update_price');
  assert.deepEqual(post[3], { item_id: 555, price_list: [{ model_id: 0, original_price: 8.9 }] });
  assert.ok(pool.q.some((s) => /INSERT INTO mdv_reajuste_historico/.test(s)));
});
test('Shopee: preço mudou no canal ou promoção ativa = recusa sem escrever', async () => {
  const sh = shopeeFake({ original: 6.49 });
  const api = createAgentRepricing({ pool: poolFake(), shopee: sh, ml: {}, tiktok: {} });
  await assert.rejects(api.preco({ canal: 'shopee_m', itemId: '1', productId: 'p1', precoAtualCents: 599, precoNovoCents: 890, modo: 'aplicar' }), /mudou/);
  const sh2 = shopeeFake({ original: 5.99, atual: 4.99 });
  const api2 = createAgentRepricing({ pool: poolFake(), shopee: sh2, ml: {}, tiktok: {} });
  await assert.rejects(api2.preco({ canal: 'shopee_m', itemId: '1', productId: 'p1', precoAtualCents: 599, precoNovoCents: 890, modo: 'aplicar' }), /Promoção/);
  assert.equal([...sh.chamadas, ...sh2.chamadas].filter((c) => c[0] === 'POST').length, 0);
});
test('TikTok: validar só GET; aplicar = prices/update com amount e moeda', async () => {
  const chamadas = []; let preco = '29.90';
  const tiktok = { call: async (o) => { chamadas.push(o); if (o.method === 'POST') { preco = o.body.skus[0].price.amount; return { code: 0 }; } return { data: { status: 'ACTIVATE', skus: [{ id: '77', price: { sale_price: preco, currency: 'BRL' } }] } }; } };
  const api = createAgentRepricing({ pool: poolFake(), tiktok, ml: {}, shopee: {} });
  const p = { canal: 'tiktok', itemId: '1729', skuId: '77', productId: 'p1', precoAtualCents: 2990, precoNovoCents: 3490 };
  await api.preco({ ...p, modo: 'validar' });
  assert.ok(chamadas.every((c) => c.method === 'GET'));
  await api.preco({ ...p, modo: 'aplicar' });
  const post = chamadas.find((c) => c.method === 'POST');
  assert.equal(post.pathname, '/product/202309/products/1729/prices/update');
  assert.deepEqual(post.body, { skus: [{ id: '77', price: { amount: '34.90', currency: 'BRL' } }] });
});
test('ML: catálogo é recusado antes de qualquer PUT', async () => {
  const chamadas = [];
  const pool = poolFake();
  const q0 = pool.query; pool.query = async (sql, params) => { if (/FROM mercado_livre_products WHERE item_id = \?/.test(sql)) return [[{ x: 1 }]]; if (/FROM mercado_livre_settings/.test(sql)) return [[{ user_id: '123' }]]; return q0(sql, params); };
  const ml = { request: async (r, o = {}) => { chamadas.push([o.method || 'GET', r]); if (/catalog_listing/.test(r)) return { id: 'MLB1', status: 'active', catalog_listing: true }; throw new Error('não devia chegar aqui'); } };
  const api = createAgentRepricing({ pool, ml, shopee: {}, tiktok: {} });
  await assert.rejects(api.preco({ canal: 'ml', itemId: 'MLB1', productId: 'p1', precoAtualCents: 1000, precoNovoCents: 1290, modo: 'aplicar' }), /Catálogo/);
  assert.ok(chamadas.every((c) => c[0] === 'GET'));
});
test('deploy: patch registra as rotas depois do insumos e é idempotente', () => {
  const src = ['async function getShopeeCatalogCredentialsVps(){}', 'async function shopeeCatalogGetVps(){}', 'async function shopeeCatalogPostVps(){}', 'function encodeShopeeCatalogParamsVps(){}',
    'async function callTikTokShopOpenApiVps(){}', 'async function loadTikTokShopOAuthSettingsVps(){}', 'const botMonitorApiVps = {};', 'insumosEnvioVps.start();'].join('\n');
  const out = patch(src);
  assert.ok(out.includes(MARK) && out.includes("require('./services/agentRepricing.cjs').createAgentRepricing("));
  assert.equal(patch(out), out);
  assert.throws(() => patch('nada'), /âncora/);
});

test('custo igual ou maior que o preço fica fora (cadastro suspeito, mesma decisão da equipe de anúncios)', async () => {
  const pool = { query: async (sql) => {
    if (/FROM tiktok_shop_products t/.test(sql)) return [[{ product_id: 'p1', tiktok_product_id: '9', tiktok_sku_id: '8', sku: 'X' }]];
    if (/FROM products WHERE id IN/.test(sql)) return [[{ id: 'p1', sku: 'X', name: 'Tábua', price_cost: 19900, status: 'active', category_id: 'c', specs: null }]];
    return [[]];
  } };
  const tiktok = { call: async () => ({ data: { status: 'ACTIVATE', skus: [{ id: '8', price: { sale_price: '199.00' } }] } }) };
  const api = createAgentRepricing({ pool, tiktok, ml: {}, shopee: {} });
  const r = await api.anuncios({ canal: 'tiktok' });
  assert.match(r.itens[0].excluir, /custo igual ou maior/);
});

// tiktok-cores-v1 + medida-padrao-v1 (27/12/2026)
test('TikTok com cores: uma linha por cor com o custo da cor; medida padrão usa o envelope', async () => {
  const pool = { query: async (sql, params) => {
    if (/FROM tiktok_shop_products t/.test(sql)) return [[{ product_id: 'pai', tiktok_product_id: '9', tiktok_sku_id: '8', sku: 'CAPA' }]];
    if (/WHERE parent_id = \? AND sku IN/.test(sql)) return [[{ id: 'azul', sku: 'CAPA-AZ' }, { id: 'rosa', sku: 'CAPA-RS' }]];
    if (/FROM products WHERE id IN/.test(sql)) return [[{ id: 'azul', sku: 'CAPA-AZ', name: 'Capa azul', price_cost: 500, status: 'active' }, { id: 'rosa', sku: 'CAPA-RS', name: 'Capa rosa', price_cost: 400, status: 'active' }, { id: 'pai', sku: 'CAPA', name: 'Capa', price_cost: null }].filter((x) => params[0].includes(x.id))];
    return [[]];
  } };
  const sku = (id, s) => ({ id, seller_sku: s, price: { sale_price: '14.90' } });
  const tiktok = { call: async () => ({ data: { status: 'ACTIVATE', title: 'Capa', skus: [sku('1', 'CAPA-AZ'), sku('2', 'CAPA-RS'), sku('3', 'SUMIU')] } }) };
  const insumos = { paraProdutos: async () => ({ config: { imposto_pct: 6 }, envio: { azul: { custoCents: 714, minimoCents: 287, medidaPadrao: true }, rosa: { custoCents: 287 } } }) };
  const r = await createAgentRepricing({ pool, tiktok, insumos, ml: {}, shopee: {} }).anuncios({ canal: 'tiktok' });
  assert.deepEqual(r.itens.map((x) => [x.skuId, x.sku, x.custoCents, x.envioCents, x.excluir]), [['1', 'CAPA-AZ', 500, 287, ''], ['2', 'CAPA-RS', 400, 287, ''], ['3', 'CAPA', 0, 0, 'cor do TikTok não encontrada no MdV']]);
});
test('medida padrão: só 20 × 14 × 7 conta, em qualquer ordem', () => {
  const { medidaPadrao, envioParaPreco } = require('../services/insumosEnvio.cjs');
  assert.equal(medidaPadrao({ height_cm: 14, width_cm: 20, depth_cm: 7 }), true); assert.equal(medidaPadrao('{"height_cm":17,"width_cm":8,"depth_cm":2}'), false); assert.equal(medidaPadrao(null), false);
  assert.equal(envioParaPreco({ custoCents: 714, minimoCents: 287 }), 287); assert.equal(envioParaPreco({ custoCents: 714 }), 714); assert.equal(envioParaPreco(null), 0);
});

// reajuste-teto-cadastro-v1 (dono, 31/12/2026: "tire esse limite", "coloque 200")
test('cadastro duvidoso: sem custo, custo perto do preço da loja, medida padrão ou sem medida', () => {
  const p = { price_cost: 398, price_retail: 1000 }; const e = { custoCents: 287 };
  assert.equal(duvidaCadastro(p, e), '');
  assert.match(duvidaCadastro({ ...p, price_cost: 0 }, e), /sem custo/);
  assert.match(duvidaCadastro({ ...p, price_cost: 950 }, e), /preço da loja/);
  assert.match(duvidaCadastro(p, { ...e, medidaPadrao: true }), /medida padrão/);
  assert.match(duvidaCadastro(p, { ...e, semAuto: 'x' }), /sem medida/);
  assert.match(duvidaCadastro(p, null), /envio/);
});
test('acima de +60%: passa com o cadastro confiável (caso AL-A155) e é recusado com medida padrão, sem escrever no canal', async () => {
  const pedido = { canal: 'shopee_m', itemId: '555', productId: 'p1', precoAtualCents: 1000, precoNovoCents: 1890, modo: 'aplicar' };
  const com = (envio) => { const sh = shopeeFake({ original: 10 }); return { sh, api: createAgentRepricing({ pool: poolFake(), shopee: sh, ml: {}, tiktok: {}, insumos: { paraProdutos: async () => ({ envio: { p1: envio } }) } }) }; };
  const bom = com({ custoCents: 287 });
  assert.equal((await bom.api.preco(pedido)).aplicado, true);
  const ruim = com({ custoCents: 714, medidaPadrao: true, minimoCents: 287 });
  await assert.rejects(ruim.api.preco(pedido), /cadastro duvidoso \(medida padrão/);
  assert.equal(ruim.sh.chamadas.length, 0);
  assert.equal((await ruim.api.preco({ ...pedido, precoNovoCents: 1590 })).aplicado, true, 'até +60% continua igual');
});
