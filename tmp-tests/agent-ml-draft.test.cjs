'use strict';
// agent-ml-draft-v1: rotas do monitor ML para a equipe de anúncios (Parte A, só rascunho).
// Só GET e /items/validate; nunca POST /items. Sem celular, tablet ou IMEI. Sem dado de cliente.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAgentMlDraft, registerAgentMlDraftRoutes, motivoExclusao, faltaParaAnunciar, SERIALIZED_DEVICE_CATEGORY_IDS, ACCESSORY_CATEGORY_IDS } = require('../services/agentMercadoLivreDraft.cjs');
const { patch, MARK, ANCHOR, MODULES } = require('../scripts/deploy-agent-ml-draft.cjs');

const SMARTPHONES = '8b7c4852-c195-4527-8fd7-c3cc2debda42';
const TABLETS = '4397aa39-99c3-48a5-aecf-0b04d9d12016';
const CAPINHAS = '0cf32f52-d562-4df8-b3bb-5be890a8fd22'; // id real (árvore do MdV)
const PELICULAS = '99757fa4-25a6-4cf7-9ae3-3db676c61c59';
const CATEGORIAS = [
  { id: 'cel', name: 'Celulares', parent_id: null },
  { id: SMARTPHONES, name: 'Smartphones', parent_id: 'cel' },
  { id: CAPINHAS, name: 'Capinhas', parent_id: 'cel' },
  { id: PELICULAS, name: 'Películas', parent_id: 'cel' },
  { id: 'out', name: 'Outros', parent_id: null },
  { id: 'car', name: 'Carregadores', parent_id: 'cel' },
  { id: TABLETS, name: 'Tablets', parent_id: null },
  { id: 'can', name: 'Canetas', parent_id: TABLETS },
  { id: 'rec', name: 'Receptor', parent_id: 'rtv' },
  { id: 'rtv', name: 'Receptores', parent_id: null },
  { id: 'cab', name: 'Cabo HDMI', parent_id: 'inf' },
  { id: 'inf', name: 'Informática', parent_id: null },
];
const FOTO = '["https://img.example/a.png","http://inseguro.example/b.png"]';
const base = { status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 0, specs: '{}', images: FOTO, image_url: null, ean: null, brand_name: 'Lcx', model_name: null };
const P = (id, extra) => ({ id, sku: `SKU-${id}`, name: `Produto ${id}`, price_retail: '2990.00', price_cost: '1000.00', stock_quantity: 3, category_id: 'cab', ...base, ...extra });
const PRODUTOS = [
  P('a1', { name: 'Cabo HDMI 2m', stock_quantity: 5 }),
  P('a2', { name: 'Carregador Turbo 33W', category_id: 'car', stock_quantity: 9, ean: '7891234567895' }),
  P('a3', { name: 'Cabo HDMI 5m', stock_quantity: 1 }),
  P('ph', { name: 'Xiaomi 14T 512GB', category_id: SMARTPHONES }), // celular pela categoria
  P('tb', { name: 'Pad 6 128GB', category_id: TABLETS }), // tablet pela categoria
  P('pe', { name: 'Caneta stylus', category_id: 'can' }), // filho de Tablets: na dúvida, fora
  P('im', { name: 'Aparelho sem categoria', category_id: 'inf', specs: '{"imei1":"350000000000001"}' }), // IMEI no cadastro
  P('un', { name: 'Item com unidades', category_id: 'cab' }), // tem unidade serializada
  P('rc', { name: 'Receptor tocombox', category_id: 'rec' }), // categoria RECEPTOR (regra de products.ts)
  P('nm', { name: 'Capinha Redmi Note 15', category_id: CAPINHAS, stock_quantity: 4 }), // nome com redmi em categoria de acessório: entra (decisão do dono)
  P('rn', { name: 'Redmi Note 15 256GB', category_id: 'out' }), // nome de celular fora de acessório: fora
  P('ia', { name: 'Película com IMEI', category_id: PELICULAS, specs: '{"imei1":"350000000000002"}' }), // IMEI em acessório: fora
  P('ua', { name: 'Capinha iPhone 16 com unidade', category_id: CAPINHAS }), // unidade serializada em acessório: fora
  P('sm', { name: 'SMARTPHONE de vitrine', category_id: 'inf' }),
  P('ln', { name: 'Cabo ligado ao ML' }), // já anunciado (product_id)
  P('ls', { name: 'Cabo com SKU no ML', sku: 'SKU-LIGADO' }), // já anunciado (seller_sku)
  P('rm', { name: 'Cabo anunciado sem vínculo', sku: 'SKU-REMOTO' }), // SKU achado no ML
  P('z0', { name: 'Cabo sem estoque', stock_quantity: 0 }),
  P('zf', { name: 'Cabo sem foto', images: '[]' }),
  P('zc', { name: 'Cabo sem custo', price_cost: '0.00' }),
  P('zp', { name: 'Cabo sem preço', price_retail: null }),
  P('zi', { name: 'Cabo inativo', status: 'inactive' }),
  P('zk', { name: 'Kit cabo', is_combo: 1 }),
  P('ce', { name: 'Cabo custo igual ao preço', price_cost: '2990.00', stock_quantity: 50 }), // custo = preço: fora (decisão 07/12)
  P('cm', { name: 'Cabo custo maior que o preço', price_cost: '3500.00', stock_quantity: 40 }), // custo > preço: fora
];
const UNIDADES = [{ product_id: 'un', n: 2 }, { product_id: 'ua', n: 1 }];
const VENDAS = [{ product_id: 'a3', qtd: '7' }, { product_id: 'a1', qtd: '2' }, { product_id: 'a2', qtd: '2' }];
const LINKS = [{ product_id: 'ln', seller_sku: 'X' }, { product_id: 'outro', seller_sku: 'SKU-LIGADO' }];

function fakePool() {
  const sqls = [];
  return { sqls, query: async (sql, params) => {
    sqls.push({ sql, params });
    if (/^\s*(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|REPLACE)/i.test(sql)) throw new Error('rota tem que ser só leitura');
    if (/\b(customers?|customer_\w+|phone|email|cpf\w*|access_token|refresh_token|client_secret)\b/i.test(sql)) throw new Error('consulta não pode ler cliente nem segredo');
    if (/FROM\s+mercado_livre_settings/i.test(sql)) return [[{ user_id: '416389239' }]];
    if (/FROM\s+products\s+p\b/i.test(sql)) { // produto principal (antes: o SQL tem subconsultas de categorias e marcas)
      if (params && params.length === 1 && /WHERE\s+p\.id\s*=\s*\?/i.test(sql)) return [PRODUTOS.filter((p) => p.id === params[0]).map((p) => ({ ...p, description: 'Cabo bom', weight_kg: '0.1', dimensions: '{"height_cm":2,"width_cm":10,"depth_cm":15}', color: 'Preto', condition: 'new', warranty_type: 'brand', warranty_days: 90, ml_product: null, ml_parent: null, ml_model: null, ml_category: null }))];
      return [PRODUTOS];
    }
    if (/FROM\s+categories/i.test(sql)) return [CATEGORIAS];
    if (/FROM\s+units/i.test(sql)) return [UNIDADES];
    if (/FROM\s+sale_items/i.test(sql)) return [VENDAS];
    if (/FROM\s+mercado_livre_products/i.test(sql)) return [LINKS];
    throw new Error(`SQL inesperado: ${sql.slice(0, 80)}`);
  } };
}

function fakeMl(respostas = {}) {
  const calls = [];
  const request = async (resource, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    calls.push({ resource, method, body: options.body });
    if (method !== 'GET' && resource !== '/items/validate') throw new Error(`chamada proibida: ${method} ${resource}`);
    for (const [prefixo, resp] of Object.entries(respostas)) if (resource.startsWith(prefixo)) return typeof resp === 'function' ? resp(resource, options) : resp;
    if (resource.startsWith('/users/416389239/items/search')) {
      const sku = new URL(`https://x${resource}`).searchParams.get('seller_sku');
      return { results: sku === 'SKU-REMOTO' ? ['MLB123'] : [], paging: { total: sku === 'SKU-REMOTO' ? 1 : 0 } };
    }
    throw new Error(`ML inesperado: ${resource}`);
  };
  return { calls, request };
}

const CLIENTE = /customer|cliente|phone|telefone|email|cpf|buyer|comprador/i;

test('regra de exclusão: celular, tablet, IMEI, unidade serializada, receptor e nome suspeito', () => {
  const cats = new Map(CATEGORIAS.map((c) => [c.id, c]));
  const ctx = { categorias: cats, unidades: new Map([['un', 2], ['ua', 1]]) };
  assert.ok(SERIALIZED_DEVICE_CATEGORY_IDS.has(SMARTPHONES));
  for (const id of ['ph', 'tb', 'pe', 'im', 'un', 'rc', 'rn', 'ia', 'ua', 'sm']) assert.ok(motivoExclusao(PRODUTOS.find((p) => p.id === id), ctx), `deveria excluir ${id}`);
  for (const id of ['a1', 'a2', 'a3', 'nm']) assert.equal(motivoExclusao(PRODUTOS.find((p) => p.id === id), ctx), '', `não deveria excluir ${id}`);
  for (const nome of ['Película iPhone 15', 'Capa Galaxy A15', 'Suporte POCO X6', 'Tablet infantil', 'celular básico']) assert.ok(motivoExclusao(P('x', { name: nome }), ctx), nome);
  assert.ok(motivoExclusao(P('x', { specs: { serial_number: 'ABC' } }), ctx));
  assert.ok(motivoExclusao(P('x', { category_id: 'cat-que-nao-existe-mais' }), ctx) === '', 'categoria órfã não é aparelho');
});

test('filtro de nome só fora de acessório (decisão do dono); as outras barreiras valem também no acessório', () => {
  const cats = new Map(CATEGORIAS.map((c) => [c.id, c]));
  const ctx = { categorias: cats, unidades: new Map([['ua', 1]]) };
  assert.ok(ACCESSORY_CATEGORY_IDS.has(CAPINHAS) && ACCESSORY_CATEGORY_IDS.has(PELICULAS));
  assert.ok(!ACCESSORY_CATEGORY_IDS.has('8b7c4852-c195-4527-8fd7-c3cc2debda42'), 'Smartphones nunca é acessório');
  assert.equal(motivoExclusao(P('x', { name: 'Capinha Redmi Note 15', category_id: CAPINHAS }), ctx), '');
  assert.equal(motivoExclusao(P('x', { name: 'Película Galaxy A56', category_id: PELICULAS }), ctx), '');
  assert.match(motivoExclusao(P('x', { name: 'Redmi Note 15', category_id: 'out' }), ctx), /nome/);
  assert.match(motivoExclusao(P('x', { name: 'Redmi Note 15', category_id: null }), ctx), /nome/);
  assert.match(motivoExclusao(P('x', { name: 'Película', category_id: PELICULAS, specs: { imei1: '350000000000002' } }), ctx), /IMEI/);
  assert.match(motivoExclusao(P('ua', { name: 'Capinha', category_id: CAPINHAS }), ctx), /serializada/);
  // a lista é configurável: sem Capinhas na lista, o nome volta a barrar
  assert.match(motivoExclusao(P('x', { name: 'Capinha Redmi Note 15', category_id: CAPINHAS }), { ...ctx, acessorios: new Set([PELICULAS]) }), /nome/);
});

test('candidatos: só acessório com estoque, foto, preço e custo, sem anúncio, na ordem vendas30d e estoque', async () => {
  const pool = fakePool(); const ml = fakeMl();
  const api = createAgentMlDraft({ pool, request: ml.request, now: () => Date.parse('2026-12-06T15:00:00Z') });
  const out = await api.candidatos({ limite: '20' });
  assert.deepEqual(out.map((c) => c.productId), ['a3', 'a2', 'a1', 'nm']); // 7 vendas; empate 2/2 → estoque 9 antes de 5; capinha redmi entra
  const a2 = out.find((c) => c.productId === 'a2');
  assert.deepEqual(a2, { productId: 'a2', sku: 'SKU-a2', nome: 'Carregador Turbo 33W', marca: 'Lcx', modelo: null, gtin: '7891234567895', preco: 29.9, custo: 10, estoque: 9, fotos: ['https://img.example/a.png'], vendas30d: 2, categoriaMdv: 'Carregadores' });
  assert.equal(out.find((c) => c.productId === 'a1').gtin, null);
  // conferiu o SKU no ML (inclusive anúncio sem vínculo) e excluiu o SKU-REMOTO
  assert.ok(ml.calls.some((c) => /seller_sku=SKU-REMOTO/.test(c.resource)));
  assert.ok(ml.calls.every((c) => c.method === 'GET'));
  assert.doesNotMatch(JSON.stringify(out), CLIENTE);
  // vendas30d: só vendas pagas dos últimos 30 dias
  const vendasSql = pool.sqls.find((s) => /FROM\s+sale_items/i.test(s.sql));
  assert.match(vendasSql.sql, /payment_status\s*=\s*'paid'/);
  assert.equal(vendasSql.params[0], '2026-11-06 15:00:00');
  assert.deepEqual((await api.candidatos({ limite: '2' })).map((c) => c.productId), ['a3', 'a2']);
});

test('custo igual ou maior que o preço fica fora dos candidatos e da base (decisão 07/12, por segurança)', async () => {
  assert.equal(faltaParaAnunciar(P('x', { price_cost: '2990.00' })), 'custo igual ou maior que o preço');
  assert.equal(faltaParaAnunciar(P('x', { price_cost: '2990.01' })), 'custo igual ou maior que o preço');
  assert.equal(faltaParaAnunciar(P('x', { price_cost: '2989.99' })), '');
  const api = createAgentMlDraft({ pool: fakePool(), request: fakeMl().request });
  const ids = (await api.candidatos({ limite: '50' })).map((c) => c.productId);
  assert.ok(!ids.includes('ce') && !ids.includes('cm'), ids.join(','));
  await assert.rejects(api.base({ productId: 'ce' }), (e) => e.statusCode === 409 && /custo igual ou maior que o preço/.test(e.message));
});

test('candidatos: se o ML não responde para um SKU, na dúvida o produto fica fora', async () => {
  const ml = fakeMl({ '/users/416389239/items/search': (r) => { if (/SKU-a3/.test(r)) throw new Error('timeout'); return { results: /SKU-REMOTO/.test(r) ? ['MLB123'] : [] }; } });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request }).candidatos({});
  assert.deepEqual(out.map((c) => c.productId), ['a2', 'a1', 'nm']);
});

test('base: rascunho do cadastro (porta do createDraft) e recusa celular ou já anunciado', async () => {
  const api = createAgentMlDraft({ pool: fakePool(), request: fakeMl().request });
  const b = await api.base({ productId: 'a2' });
  assert.equal(b.productId, 'a2'); assert.equal(b.sku, 'SKU-a2'); assert.equal(b.titulo, 'Carregador Turbo 33W');
  assert.equal(b.descricao, 'Cabo bom'); assert.deepEqual(b.fotos, ['https://img.example/a.png']); assert.equal(b.gtin, '7891234567895');
  assert.deepEqual(b.atributos, { BRAND: 'Lcx', COLOR: 'Preto' }); assert.equal(b.condicao, 'new'); assert.equal(b.preco, 29.9); assert.equal(b.estoque, 9);
  assert.deepEqual(b.medidas, { grams: 100, height: 2, width: 10, length: 15 }); assert.deepEqual(b.garantia, { tipo: 'Garantia do vendedor', tempo: '90 dias' });
  assert.equal(b.custo, undefined, 'base não leva custo (o custo vem em candidatos)');
  await assert.rejects(api.base({ productId: 'ph' }), (e) => e.statusCode === 409 && /celular|tablet|IMEI|aparelho/i.test(e.message));
  await assert.rejects(api.base({ productId: 'ln' }), (e) => e.statusCode === 409 && /anunciado/i.test(e.message));
  await assert.rejects(api.base({ productId: 'nao-existe' }), (e) => e.statusCode === 404);
});

test('categoria: preditor do ML, caminho, limite do título e obrigatórios; categoria de celular vem bloqueada', async () => {
  const ml = fakeMl({
    '/sites/MLB/domain_discovery/search': [{ category_id: 'MLB5672', category_name: 'Cabos' }, { category_id: 'MLB1055', category_name: 'Celulares e Smartphones' }],
    '/categories/MLB5672/attributes': [
      { id: 'BRAND', name: 'Marca', value_type: 'string', tags: { required: true } },
      { id: 'MODEL', name: 'Modelo', value_type: 'string', tags: { catalog_required: true } },
      { id: 'LENGTH', name: 'Comprimento', value_type: 'number_unit', tags: { new_required: true }, allowed_units: [{ id: 'm' }] },
      { id: 'CONNECTOR', name: 'Conector', value_type: 'list', tags: { required: true }, values: [{ id: '1', name: 'HDMI' }, { id: '2', name: 'USB-C' }] },
      { id: 'COLOR', name: 'Cor', value_type: 'list', tags: {} },
      { id: 'SELLER_SKU', name: 'SKU', value_type: 'string', tags: { required: true, read_only: true } },
    ],
    '/categories/MLB5672': { id: 'MLB5672', name: 'Cabos', settings: { max_title_length: 60, listing_allowed: true }, path_from_root: [{ name: 'Informática' }, { name: 'Cabos' }] },
    '/categories/MLB1055/attributes': [],
    '/categories/MLB1055': { id: 'MLB1055', name: 'Celulares e Smartphones', settings: { max_title_length: 60 }, path_from_root: [{ name: 'Celulares e Telefones' }, { name: 'Celulares e Smartphones' }] },
  });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request }).categoria({ titulo: 'Cabo HDMI 2 metros 4K', atributos: [{ id: 'BRAND', valor: 'Lcx' }] });
  assert.deepEqual(out.sugestoes, [
    { id: 'MLB5672', nome: 'Cabos', caminho: 'Informática > Cabos', limiteTitulo: 60, bloqueada: false },
    { id: 'MLB1055', nome: 'Celulares e Smartphones', caminho: 'Celulares e Telefones > Celulares e Smartphones', limiteTitulo: 60, bloqueada: true },
  ]);
  assert.deepEqual(out.obrigatorios, [
    { id: 'BRAND', nome: 'Marca', tipo: 'string', preenchido: true },
    { id: 'MODEL', nome: 'Modelo', tipo: 'string', preenchido: false },
    { id: 'LENGTH', nome: 'Comprimento', tipo: 'number_unit', unidades: ['m'], preenchido: false },
    { id: 'CONNECTOR', nome: 'Conector', tipo: 'list', valores: ['HDMI', 'USB-C'], preenchido: false },
  ]);
  assert.ok(ml.calls.every((c) => c.method === 'GET'));
  await assert.rejects(createAgentMlDraft({ pool: fakePool(), request: ml.request }).categoria({ titulo: 'x' }), (e) => e.statusCode === 400);
});

test('referencia: busca pública, no máximo 10, sem vendedor nem comprador', async () => {
  const results = Array.from({ length: 15 }, (_, i) => ({ id: `MLB${i}`, title: `Cabo ${i}`, price: 20 + i, sold_quantity: i, catalog_product_id: i === 0 ? 'MLB999' : null, seller: { id: 1, nickname: 'LOJA' } }));
  const ml = fakeMl({ '/sites/MLB/search': { results } });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request }).referencia({ q: 'cabo hdmi', categoria: 'MLB5672' });
  assert.equal(out.length, 10);
  assert.deepEqual(out[0], { itemId: 'MLB0', titulo: 'Cabo 0', preco: 20, vendidos: 0, catalogoProductId: 'MLB999' });
  assert.equal(out[1].catalogoProductId, undefined);
  assert.match(ml.calls[0].resource, /^\/sites\/MLB\/search\?q=cabo\+hdmi&category=MLB5672&limit=10$/);
  assert.doesNotMatch(JSON.stringify(out), /seller|nickname|LOJA/);
  await assert.rejects(createAgentMlDraft({ pool: fakePool(), request: ml.request }).referencia({ q: 'cabo', categoria: 'XYZ' }), (e) => e.statusCode === 400);
});

test('custos: comissão e taxa fixa do listing_prices, frete do vendedor a partir de R$ 79', async () => {
  const fees = (resource) => { const u = new URL(`https://x${resource}`); const price = Number(u.searchParams.get('price')); return [{ listing_type_id: u.searchParams.get('listing_type_id'), currency_id: 'BRL', sale_fee_amount: Number((price * 0.14 + (price < 79 ? 6.25 : 0)).toFixed(2)), listing_fee_amount: 0, sale_fee_details: { fixed_fee: price < 79 ? 6.25 : 0 } }]; };
  const ml = fakeMl({ '/sites/MLB/listing_prices': fees, '/users/416389239/shipping_options/free': { coverage: { all_country: { list_cost: 21.45 } } } });
  const api = createAgentMlDraft({ pool: fakePool(), request: ml.request });
  assert.deepEqual(await api.custos({ categoria: 'MLB5672', preco: 29.9 }), { comissao: 4.19, taxaFixa: 6.25, frete: 0, liquido: 19.46, listingType: 'gold_special', avisos: ['Abaixo de R$ 79 o frete é pago pelo comprador.'] });
  const caro = await api.custos({ categoria: 'MLB5672', preco: 100, listingType: 'gold_pro', peso: 300, dimensoes: { altura: 5, largura: 10, comprimento: 20 } });
  assert.deepEqual(caro, { comissao: 14, taxaFixa: 0, frete: 21.45, liquido: 64.55, listingType: 'gold_pro', avisos: [] });
  assert.match(ml.calls.find((c) => c.resource.includes('shipping_options')).resource, /dimensions=5x10x20%2C300/);
  const semMedida = await api.custos({ categoria: 'MLB5672', preco: 100 });
  assert.equal(semMedida.frete, null); assert.match(semMedida.avisos.join(' '), /peso e medidas/);
  const doCadastro = await api.custos({ categoria: 'MLB5672', preco: 100, productId: 'a1' }); // medidas do cadastro
  assert.equal(doCadastro.frete, 21.45);
  assert.ok(ml.calls.every((c) => c.method === 'GET'));
  await assert.rejects(api.custos({ categoria: 'MLB5672', preco: 0 }), (e) => e.statusCode === 400);
});

test('validar: chama só /items/validate e nunca POST /items; categoria de celular nem vai ao ML', async () => {
  const ml = fakeMl({ '/items/validate': null, '/categories/MLB5672': { id: 'MLB5672', name: 'Cabos', path_from_root: [{ name: 'Informática' }, { name: 'Cabos' }] }, '/categories/MLB1055': { id: 'MLB1055', name: 'Celulares e Smartphones', path_from_root: [{ name: 'Celulares e Telefones' }, { name: 'Celulares e Smartphones' }] } });
  const api = createAgentMlDraft({ pool: fakePool(), request: ml.request });
  const payload = { title: 'Cabo HDMI 2m', category_id: 'MLB5672', price: 29.9, currency_id: 'BRL', available_quantity: 1, buying_mode: 'buy_it_now', listing_type_id: 'gold_special', condition: 'new', pictures: [{ source: 'https://img.example/a.png' }] };
  assert.deepEqual(await api.validar({ payload }), { ok: true, erros: [], avisos: [] });
  const validate = ml.calls.filter((c) => c.method === 'POST');
  assert.equal(validate.length, 1); assert.equal(validate[0].resource, '/items/validate'); assert.deepEqual(JSON.parse(validate[0].body), payload);
  assert.equal(ml.calls.some((c) => c.method === 'POST' && c.resource === '/items'), false);
  const cel = await api.validar({ payload: { ...payload, category_id: 'MLB1055' } });
  assert.equal(cel.ok, false); assert.equal(cel.erros[0].code, 'mdv.celular_tablet_bloqueado');
  assert.equal(ml.calls.filter((c) => c.method === 'POST').length, 1, 'categoria bloqueada não chega ao validate');
  await assert.rejects(api.validar({ payload: 'x' }), (e) => e.statusCode === 400);
  await assert.rejects(api.validar({ payload: { ...payload, id: 'MLB1' } }), (e) => e.statusCode === 400, 'payload de anúncio existente não');
});

test('validar: erros e avisos do ML viram {code, message}', async () => {
  const cat = { '/categories/MLB5672': { id: 'MLB5672', name: 'Cabos', path_from_root: [] } };
  const avisos = fakeMl({ ...cat, '/items/validate': { error: 'validation_error', cause: [{ type: 'warning', code: 'item.attributes.missing_catalog_required', message: 'Faltam atributos' }] } });
  assert.deepEqual(await createAgentMlDraft({ pool: fakePool(), request: avisos.request }).validar({ payload: { category_id: 'MLB5672' } }),
    { ok: true, erros: [], avisos: [{ code: 'item.attributes.missing_catalog_required', message: 'Faltam atributos' }] });
  const recusa = fakeMl({ ...cat, '/items/validate': () => { throw Object.assign(new Error('Mercado Livre recusou a validação: item.title.length_invalid, item.price.invalid'), { statusCode: 400, remoteStatus: 400 }); } });
  const out = await createAgentMlDraft({ pool: fakePool(), request: recusa.request }).validar({ payload: { category_id: 'MLB5672' } });
  assert.equal(out.ok, false); assert.deepEqual(out.erros.map((e) => e.code), ['item.title.length_invalid', 'item.price.invalid']);
  assert.ok(out.erros.every((e) => typeof e.message === 'string' && e.message.length));
});

test('nenhum caminho do módulo faz POST/PUT em /items (espião em todas as rotas + leitura do código)', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../services/agentMercadoLivreDraft.cjs'), 'utf8');
  assert.doesNotMatch(src, /mercadoLivrePublication\.cjs'\)\.(publish|createPublicationHandlers\([^)]*\)\.publish)/);
  assert.doesNotMatch(src, /\.publish(Erp)?\s*\(/);
  assert.doesNotMatch(src, /method\s*:\s*['"](PUT|DELETE|PATCH)['"]/i);
  const posts = src.match(/method\s*:\s*['"]POST['"]/gi) || [];
  assert.equal(posts.length, 1, 'só um POST no módulo (o /items/validate)');
  assert.match(src, /'\/items\/validate',\s*\{\s*method:\s*'POST'/);
});

test('rotas: sem chave → 401; com chave responde sem dado de cliente; erro do ML vira 502 sem detalhe', async () => {
  const rotas = {};
  const fastify = { get: (u, fn) => { rotas[`GET ${u}`] = fn; }, post: (u, fn) => { rotas[`POST ${u}`] = fn; } };
  const ml = fakeMl();
  registerAgentMlDraftRoutes(fastify, { pool: fakePool(), authorize: (h) => h['x-agent-key'] === 'k', request: ml.request });
  assert.deepEqual(Object.keys(rotas).sort(), ['GET /agent/monitor/ml/base', 'GET /agent/monitor/ml/candidatos', 'GET /agent/monitor/ml/referencia', 'POST /agent/monitor/ml/categoria', 'POST /agent/monitor/ml/custos', 'POST /agent/monitor/ml/validar']);
  const reply = () => { const r = { status: 200, headers: {}, body: undefined, code(c) { r.status = c; return r; }, header(k, v) { r.headers[k] = v; return r; }, send(b) { r.body = b; return r; } }; return r; };
  for (const [nome, fn] of Object.entries(rotas)) {
    const r = reply(); const out = await fn({ headers: {}, query: {}, body: {} }, r);
    assert.equal(r.status, 401, nome); assert.match(JSON.stringify(out ?? r.body), /Chave do monitor/);
  }
  assert.equal(ml.calls.length, 0, 'sem chave não chama o ML');
  const r = reply(); const out = await rotas['GET /agent/monitor/ml/candidatos']({ headers: { 'x-agent-key': 'k' }, query: {} }, r);
  assert.equal(r.status, 200); assert.equal(r.headers['Cache-Control'], 'no-store'); assert.equal(out.length, 4);
  assert.doesNotMatch(JSON.stringify(out), CLIENTE);
  const quebrado = {}; registerAgentMlDraftRoutes({ get: (u, fn) => { quebrado[u] = fn; }, post: (u, fn) => { quebrado[u] = fn; } }, { pool: fakePool(), authorize: () => true,
    request: async () => { throw Object.assign(new Error('Mercado Livre API 500: {"segredo":"abc"}'), { remoteStatus: 500 }); } });
  const r2 = reply(); await quebrado['/agent/monitor/ml/referencia']({ headers: {}, query: { q: 'cabo hdmi' } }, r2);
  assert.equal(r2.status, 502); assert.doesNotMatch(JSON.stringify(r2.body), /segredo|abc/);
  const r3 = reply(); await quebrado['/agent/monitor/ml/base']({ headers: {}, query: {} }, r3);
  assert.equal(r3.status, 400);
});

test('deploy: só acrescenta a linha depois do registro do monitor, idempotente, e leva só o módulo novo', () => {
  const src = `a\n${ANCHOR}\nb\n`;
  const out = patch(src);
  assert.ok(out.includes(MARK));
  assert.ok(out.includes("require('./services/agentMercadoLivreDraft.cjs').registerAgentMlDraftRoutes(fastify, { pool, authorize: botMonitorApiVps.authorize });"));
  assert.ok(out.indexOf(ANCHOR) < out.indexOf(MARK));
  assert.equal(patch(out), out);
  assert.equal(out.replace(/\n\/\/ agent-ml-draft-v1[^\n]*\nrequire\('\.\/services\/agentMercadoLivreDraft\.cjs'\)[^\n]*/, ''), src);
  assert.throws(() => patch('sem âncora'), /anchor/);
  assert.throws(() => patch(`${ANCHOR}\n${ANCHOR}`), /anchor/);
  assert.deepEqual(MODULES, ['services/agentMercadoLivreDraft.cjs']);
});
