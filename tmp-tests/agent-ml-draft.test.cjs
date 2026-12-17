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
  const api = createAgentMlDraft({ pool: fakePool(), request: fakeMl().request, headVideo: async () => false });
  const ids = (await api.candidatos({ limite: '50' })).map((c) => c.productId);
  assert.ok(!ids.includes('ce') && !ids.includes('cm'), ids.join(','));
  await assert.rejects(api.base({ productId: 'ce' }), (e) => e.statusCode === 409 && /custo igual ou maior que o preço/.test(e.message));
});

test('candidatos: se o ML não responde para um SKU, na dúvida o produto fica fora', async () => {
  const ml = fakeMl({ '/users/416389239/items/search': (r) => { if (/SKU-a3/.test(r)) throw new Error('timeout'); return { results: /SKU-REMOTO/.test(r) ? ['MLB123'] : [] }; } });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).candidatos({});
  assert.deepEqual(out.map((c) => c.productId), ['a2', 'a1', 'nm']);
});

test('base: rascunho do cadastro (porta do createDraft) e recusa celular ou já anunciado', async () => {
  const api = createAgentMlDraft({ pool: fakePool(), request: fakeMl().request, headVideo: async () => false });
  const b = await api.base({ productId: 'a2' });
  assert.equal(b.productId, 'a2'); assert.equal(b.sku, 'SKU-a2'); assert.equal(b.titulo, 'Carregador Turbo 33W');
  assert.equal(b.descricao, 'Cabo bom'); assert.deepEqual(b.fotos, ['https://img.example/a.png']); assert.equal(b.gtin, '7891234567895');
  assert.deepEqual(b.atributos, { BRAND: 'Lcx', MODEL: 'SKU-A2', COLOR: 'Preto' }); // ml-modelo-sku-v1: sem Modelo no cadastro vai o SKU assert.equal(b.condicao, 'new'); assert.equal(b.preco, 29.9); assert.equal(b.estoque, 9);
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
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).categoria({ titulo: 'Cabo HDMI 2 metros 4K', atributos: [{ id: 'BRAND', valor: 'Lcx' }] });
  assert.deepEqual(out.sugestoes, [
    { id: 'MLB5672', nome: 'Cabos', caminho: 'Informática > Cabos', limiteTitulo: 60, bloqueada: false },
    { id: 'MLB1055', nome: 'Celulares e Smartphones', caminho: 'Celulares e Telefones > Celulares e Smartphones', limiteTitulo: 60, bloqueada: true },
  ]);
  assert.deepEqual(out.obrigatorios, [
    { id: 'BRAND', nome: 'Marca', tipo: 'string', maxValores: 1, preenchido: true },
    { id: 'MODEL', nome: 'Modelo', tipo: 'string', maxValores: 1, preenchido: false },
    { id: 'LENGTH', nome: 'Comprimento', tipo: 'number_unit', maxValores: 1, unidades: ['m'], preenchido: false },
    { id: 'CONNECTOR', nome: 'Conector', tipo: 'list', valores: ['HDMI', 'USB-C'], maxValores: 1, preenchido: false },
  ]);
  assert.ok(ml.calls.every((c) => c.method === 'GET'));
  await assert.rejects(createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).categoria({ titulo: 'x' }), (e) => e.statusCode === 400);
});

// agent-ml-draft-v2 (07/12): a busca pública /sites/MLB/search dá 403 para todos; a referência vem do catálogo e dos mais vendidos.
const PROD_SEARCH = { results: [{ id: 'MLB111', name: 'Cabo HDMI 2m 4K' }, { id: 'MLB222', name: 'Cabo HDMI 3m' }, { id: 'MLB333', name: 'Cabo sem item' }] };
const PROD_ITEMS = { MLB111: { results: [{ item_id: 'MLB9001', price: 29.9, seller_id: 77 }, { item_id: 'MLB9002', price: 31, seller_id: 78 }] }, MLB222: { results: [{ item_id: 'MLB9003', price: 35.5, seller_id: 79 }] }, MLB333: { results: [] } };
const prodItems = (resource) => { const id = /^\/products\/(MLB\d+)\/items/.exec(resource)?.[1]; if (!PROD_ITEMS[id]) throw Object.assign(new Error('404'), { remoteStatus: 404 }); return PROD_ITEMS[id]; };
const proibido = () => { throw Object.assign(new Error('Mercado Livre API 403: forbidden'), { remoteStatus: 403 }); };

test('referencia: catálogo (/products/search + itens do produto), nunca a busca pública', async () => {
  const ml = fakeMl({ '/products/search': PROD_SEARCH, '/products/': prodItems, '/sites/MLB/search': proibido });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).referencia({ q: 'cabo hdmi' });
  assert.ok(Array.isArray(out));
  assert.deepEqual(out, [
    { itemId: 'MLB9001', titulo: 'Cabo HDMI 2m 4K', preco: 29.9, catalogoProductId: 'MLB111' },
    { itemId: 'MLB9002', titulo: 'Cabo HDMI 2m 4K', preco: 31, catalogoProductId: 'MLB111' },
    { itemId: 'MLB9003', titulo: 'Cabo HDMI 3m', preco: 35.5, catalogoProductId: 'MLB222' },
  ]);
  assert.match(ml.calls[0].resource, /^\/products\/search\?status=active&site_id=MLB&q=cabo\+hdmi/);
  assert.ok(ml.calls.every((c) => c.method === 'GET' && !c.resource.startsWith('/sites/MLB/search')), 'não usa a busca pública');
  assert.doesNotMatch(JSON.stringify(out), /seller/);
});

test('referencia: com categoria soma os mais vendidos (/highlights + /items?ids), sem repetir, no máximo 10', async () => {
  const content = [...Array.from({ length: 12 }, (_, i) => ({ id: `MLB70${i}`, position: i + 1, type: 'ITEM' })), { id: 'MLB111', position: 13, type: 'PRODUCT' }, { id: 'MLBU1', position: 14, type: 'USER_PRODUCT' }];
  const ml = fakeMl({
    '/products/search': { results: [PROD_SEARCH.results[1]] }, '/products/MLB222/items': prodItems,
    '/highlights/MLB/category/MLB5672': { content },
    '/items?ids=': (resource) => new URL(`https://x${resource}`).searchParams.get('ids').split(',').map((id, i) => (i === 1 ? { code: 403, body: { id, error: 'access_denied' } }
      : { code: 200, body: { id, title: `Cabo ${id}`, price: 20 + i, sold_quantity: 5 * i, catalog_product_id: i === 0 ? 'MLB555' : null, seller_id: 1 } })),
  });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).referencia({ q: 'cabo hdmi', categoria: 'MLB5672' });
  assert.equal(out.length, 10);
  assert.deepEqual(out[0], { itemId: 'MLB9003', titulo: 'Cabo HDMI 3m', preco: 35.5, catalogoProductId: 'MLB222' });
  assert.deepEqual(out[1], { itemId: 'MLB700', titulo: 'Cabo MLB700', preco: 20, vendidos: 0, catalogoProductId: 'MLB555' });
  assert.ok(!out.some((x) => x.itemId === 'MLB701'), 'item que o ML negou fica fora');
  assert.equal(new Set(out.map((x) => x.itemId)).size, out.length);
  const ids = ml.calls.find((c) => c.resource.startsWith('/items?ids='));
  assert.match(ids.resource, /attributes=id%2Ctitle%2Cprice%2Csold_quantity%2Ccatalog_product_id/);
  assert.ok(new URL(`https://x${ids.resource}`).searchParams.get('ids').split(',').length <= 20);
  assert.ok(ml.calls.every((c) => c.method === 'GET'));
  await assert.rejects(createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).referencia({ q: 'cabo', categoria: 'XYZ' }), (e) => e.statusCode === 400);
  await assert.rejects(createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).referencia({ q: 'x' }), (e) => e.statusCode === 400);
});

test('referencia: produto de catálogo entre os mais vendidos entra com o nome do produto', async () => {
  const ml = fakeMl({ '/products/search': { results: [] }, '/highlights/MLB/category/MLB5672': { content: [{ id: 'MLB111', type: 'PRODUCT' }, { id: 'MLBU9', type: 'USER_PRODUCT' }] },
    '/products/MLB111/items': prodItems, '/products/MLB111': { id: 'MLB111', name: 'Cabo HDMI 2m 4K' } });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).referencia({ q: 'cabo hdmi', categoria: 'MLB5672' });
  assert.deepEqual(out.map((x) => [x.itemId, x.titulo, x.catalogoProductId]), [['MLB9001', 'Cabo HDMI 2m 4K', 'MLB111'], ['MLB9002', 'Cabo HDMI 2m 4K', 'MLB111']]);
});

test('referencia: se tudo falhar (403/500 ou sem preço) responde lista vazia com aviso, sem detalhe do ML', async () => {
  const quebra = () => { throw Object.assign(new Error('Mercado Livre API 403: {"segredo":"abc"}'), { remoteStatus: 403 }); };
  const ml = fakeMl({ '/products/search': PROD_SEARCH, '/products/': quebra, '/highlights/': quebra, '/items?ids=': quebra });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).referencia({ q: 'cabo hdmi', categoria: 'MLB5672' });
  assert.deepEqual(out.itens, []);
  assert.match(out.aviso, /sem referência de mercado/i);
  assert.doesNotMatch(JSON.stringify(out), /segredo|abc/);
  const vazio = await createAgentMlDraft({ pool: fakePool(), request: fakeMl({ '/products/search': quebra, headVideo: async () => false }).request }).referencia({ q: 'cabo hdmi' });
  assert.deepEqual(vazio.itens, []); assert.match(vazio.aviso, /sem referência de mercado/i);
});

test('custos: comissão e taxa fixa do listing_prices, frete do vendedor a partir de R$ 79', async () => {
  const fees = (resource) => { const u = new URL(`https://x${resource}`); const price = Number(u.searchParams.get('price')); return [{ listing_type_id: u.searchParams.get('listing_type_id'), currency_id: 'BRL', sale_fee_amount: Number((price * 0.14 + (price < 79 ? 6.25 : 0)).toFixed(2)), listing_fee_amount: 0, sale_fee_details: { fixed_fee: price < 79 ? 6.25 : 0 } }]; };
  const ml = fakeMl({ '/sites/MLB/listing_prices': fees, '/users/416389239/shipping_options/free': { coverage: { all_country: { list_cost: 21.45 } } } });
  const api = createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false });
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

// agent-ml-draft-v4 (07/12, decisão do dono): o Paulo testa vários preços para achar o mais vantajoso.
// Correção: custos aceita {precos: [...]} (até 12) e responde {opcoes, limites}; cache de 10 min na rota.
// Por quê: subir R$ 1 pode mudar a faixa do ML (taxa fixa, frete grátis a partir de R$ 79) e o Paulo não pode martelar o ML.
test('custos em lote: uma resposta por preço (sem repetir), limites conhecidos do ML e cache na rota', async () => {
  let nFees = 0;
  const fees = (resource) => { nFees++; const u = new URL(`https://x${resource}`); const price = Number(u.searchParams.get('price')); const fixa = price < 12.5 ? Number((price / 2).toFixed(2)) : 0; return [{ listing_type_id: u.searchParams.get('listing_type_id'), currency_id: 'BRL', sale_fee_amount: Number((price * 0.13 + fixa).toFixed(2)), listing_fee_amount: 0, sale_fee_details: { fixed_fee: fixa } }]; };
  const ml = fakeMl({ '/sites/MLB/listing_prices': fees, '/users/416389239/shipping_options/free': { coverage: { all_country: { list_cost: 21.45 } } } });
  const api = createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false });
  const out = await api.custos({ categoria: 'MLB12953', precos: [12.9, 11.9, 12.9, 79.9, 78.9], productId: 'a1' });
  assert.deepEqual(out.opcoes.map((o) => o.preco), [11.9, 12.9, 78.9, 79.9], 'em ordem, sem repetir');
  const o119 = out.opcoes[0], o129 = out.opcoes[1];
  assert.equal(o119.taxaFixa, 5.95); assert.equal(o129.taxaFixa, 0);
  assert.ok(o129.liquido > o119.liquido + 5, 'a R$ 12,90 sobra muito mais que a R$ 11,90');
  assert.equal(out.opcoes[2].frete, 0); assert.equal(out.opcoes[3].frete, 21.45, 'a partir de R$ 79 o vendedor paga o frete');
  for (const o of out.opcoes) assert.deepEqual(Object.keys(o).sort(), ['avisos', 'comissao', 'frete', 'liquido', 'preco', 'taxaFixa']);
  assert.deepEqual(out.limites, [12.5, 29, 50, 79]);
  assert.equal(out.listingType, 'gold_special');
  assert.equal(nFees, 4);
  await api.custos({ categoria: 'MLB12953', precos: [11.9, 12.9], productId: 'a1' });
  await api.custos({ categoria: 'MLB12953', preco: 12.9 });
  assert.equal(nFees, 4, 'mesmo preço, categoria e tipo dentro de 10 min: vem do cache');
  await assert.rejects(api.custos({ categoria: 'MLB12953', precos: Array.from({ length: 13 }, (_, i) => 10 + i) }), (e) => e.statusCode === 400 && /12/.test(e.message));
  await assert.rejects(api.custos({ categoria: 'MLB12953', precos: [0] }), (e) => e.statusCode === 400);
  assert.ok(ml.calls.every((c) => c.method === 'GET'));
});

// agent-ml-draft-v4: a categoria traz os atributos de compatibilidade (ex.: COMPATIBLE_CELLPHONE_TABLET_AND_GPS_MODELS nas películas).
// Por quê: a marca do aparelho vai no atributo de compatibilidade, e não como marca do produto (risco de "produto pirata").
test('categoria: atributos de compatibilidade opcionais (sem read_only) vêm em compatibilidade, com multivalor', async () => {
  const ml = fakeMl({
    '/sites/MLB/domain_discovery/search': [{ category_id: 'MLB12953', category_name: 'Películas Protetoras' }],
    '/categories/MLB12953/attributes': [
      { id: 'BRAND', name: 'Marca da película de tela', value_type: 'string', tags: { required: true } },
      { id: 'COMPATIBLE_CELLPHONE_TABLET_AND_GPS_BRANDS', name: 'Marcas de celulares, tablets e GPS compatíveis', value_type: 'string', tags: { multivalued: true } },
      { id: 'COMPATIBLE_CELLPHONE_TABLET_AND_GPS_MODELS', name: 'Modelos de celulares, tablets e GPS compatíveis', value_type: 'string', tags: { multivalued: true } },
      { id: 'COMPATIBLE_CELLPHONE_MODELS', name: 'Modelos compatíveis', value_type: 'string', tags: { hidden: true, multivalued: true, read_only: true } },
      { id: 'HAS_COMPATIBILITIES', name: 'Tem compatibilidades', value_type: 'boolean', tags: { hidden: true, read_only: true } },
    ],
    '/categories/MLB12953': { id: 'MLB12953', name: 'Películas Protetoras', settings: { max_title_length: 60 }, path_from_root: [{ name: 'Celulares e Telefones' }, { name: 'Películas Protetoras' }] },
  });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).categoria({ titulo: 'Película 3D Compatível com Redmi Note 12' });
  assert.deepEqual(out.obrigatorios.map((o) => o.id), ['BRAND']);
  assert.deepEqual(out.compatibilidade, [
    { id: 'COMPATIBLE_CELLPHONE_TABLET_AND_GPS_BRANDS', nome: 'Marcas de celulares, tablets e GPS compatíveis', multivalor: true },
    { id: 'COMPATIBLE_CELLPHONE_TABLET_AND_GPS_MODELS', nome: 'Modelos de celulares, tablets e GPS compatíveis', multivalor: true },
  ]);
});

// agent-ml-draft-v4: base diz se o produto está marcado como original no cadastro (specs.original).
// Por quê: a Regina só deixa marca famosa no atributo Marca com o produto marcado como original (e mesmo assim vai como "precisa de ajuda").
test('base: original vem de specs.original (true, 1 ou "sim"); sem marcação = false', async () => {
  const sem = await createAgentMlDraft({ pool: fakePool(), request: fakeMl().request, headVideo: async () => false }).base({ productId: 'a2' });
  assert.equal(sem.original, false);
  const i = PRODUTOS.findIndex((p) => p.id === 'a2');
  const antes = PRODUTOS[i];
  for (const v of ['{"original":true}', '{"original":"sim"}', '{"original":1}']) {
    PRODUTOS[i] = { ...antes, specs: v };
    try { assert.equal((await createAgentMlDraft({ pool: fakePool(), request: fakeMl().request, headVideo: async () => false }).base({ productId: 'a2' })).original, true, v); }
    finally { PRODUTOS[i] = antes; }
  }
});

test('validar: chama só /items/validate e nunca POST /items; categoria de celular nem vai ao ML', async () => {
  const ml = fakeMl({ '/items/validate': null, '/categories/MLB5672': { id: 'MLB5672', name: 'Cabos', path_from_root: [{ name: 'Informática' }, { name: 'Cabos' }] }, '/categories/MLB1055': { id: 'MLB1055', name: 'Celulares e Smartphones', path_from_root: [{ name: 'Celulares e Telefones' }, { name: 'Celulares e Smartphones' }] } });
  const api = createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false });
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

test('validar: conta no modelo novo (user_product_seller) manda family_name no lugar do title; conta antiga mantém title', async () => {
  const PAY = { title: 'Película 3D Redmi Note 12', category_id: 'MLB12953', price: 12.9, currency_id: 'BRL', available_quantity: 1, buying_mode: 'buy_it_now', condition: 'new', listing_type_id: 'gold_special', pictures: [{ source: 'https://img.x/a.png' }], attributes: [{ id: 'BRAND', value_name: 'Genérica' }] };
  const cat = { id: 'MLB12953', name: 'Películas Protetoras', path_from_root: [{ name: 'Celulares e Telefones' }, { name: 'Películas Protetoras' }] };
  const aviso = { cause: [{ type: 'warning', code: 'shipping.free_shipping.cost_exceeded', message: 'Free shipping costs exceeds sale' }] };
  const novo = fakeMl({ '/categories/': cat, '/users/me': { id: 416389239, tags: ['normal', 'user_product_seller'] }, '/items/validate': aviso });
  const r = await createAgentMlDraft({ pool: fakePool(), request: novo.request, headVideo: async () => false }).validar({ payload: PAY });
  const enviado = JSON.parse(novo.calls.find((c) => c.resource === '/items/validate').body);
  assert.equal(enviado.family_name, 'Película 3D Redmi Note 12');
  assert.equal(enviado.title, undefined, 'o ML recusa title no modelo novo (body.invalid_fields)');
  assert.deepEqual(r, { ok: true, erros: [], avisos: [{ code: 'shipping.free_shipping.cost_exceeded', message: 'Free shipping costs exceeds sale' }] });
  const antiga = fakeMl({ '/categories/': cat, '/users/me': { id: 1, tags: ['normal'] }, '/items/validate': aviso });
  await createAgentMlDraft({ pool: fakePool(), request: antiga.request, headVideo: async () => false }).validar({ payload: PAY });
  const env2 = JSON.parse(antiga.calls.find((c) => c.resource === '/items/validate').body);
  assert.equal(env2.title, 'Película 3D Redmi Note 12'); assert.equal(env2.family_name, undefined);
  assert.ok([...novo.calls, ...antiga.calls].every((c) => c.method === 'GET' || c.resource === '/items/validate'));
});

test('validar: erros e avisos do ML viram {code, message}', async () => {
  const cat = { '/categories/MLB5672': { id: 'MLB5672', name: 'Cabos', path_from_root: [] } };
  const avisos = fakeMl({ ...cat, '/items/validate': { error: 'validation_error', cause: [{ type: 'warning', code: 'item.attributes.missing_catalog_required', message: 'Faltam atributos' }] } });
  assert.deepEqual(await createAgentMlDraft({ pool: fakePool(), request: avisos.request, headVideo: async () => false }).validar({ payload: { category_id: 'MLB5672' } }),
    { ok: true, erros: [], avisos: [{ code: 'item.attributes.missing_catalog_required', message: 'Faltam atributos' }] });
  const recusa = fakeMl({ ...cat, '/items/validate': () => { throw Object.assign(new Error('Mercado Livre recusou a validação: item.title.length_invalid, item.price.invalid'), { statusCode: 400, remoteStatus: 400 }); } });
  const out = await createAgentMlDraft({ pool: fakePool(), request: recusa.request, headVideo: async () => false }).validar({ payload: { category_id: 'MLB5672' } });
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
  assert.deepEqual(Object.keys(rotas).sort(), ['GET /agent/monitor/ml/avisos-anuncios', 'GET /agent/monitor/ml/base', 'GET /agent/monitor/ml/candidatos', 'GET /agent/monitor/ml/certificacao/anatel', /* cert-caixa-v1 */ 'GET /agent/monitor/ml/clip', 'GET /agent/monitor/ml/descricao', 'GET /agent/monitor/ml/item/situacao', /* marca-proibida-v1 */ 'GET /agent/monitor/ml/mural', 'GET /agent/monitor/ml/publicados', 'GET /agent/monitor/ml/qualidade', /* ml-qualidade-v1 */ 'GET /agent/monitor/ml/referencia', 'GET /agent/monitor/ml/videos', 'POST /agent/monitor/ml/categoria', 'POST /agent/monitor/ml/certificacao', 'POST /agent/monitor/ml/custos', 'POST /agent/monitor/ml/descricao/aplicar', 'POST /agent/monitor/ml/flex/rodar', /* ml-flex-conta-v1 */ 'POST /agent/monitor/ml/fotos/aplicar', 'POST /agent/monitor/ml/item/excluir', 'POST /agent/monitor/ml/publicar', 'POST /agent/monitor/ml/validar']);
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
  const r2 = reply(); await quebrado['/agent/monitor/ml/categoria']({ headers: {}, body: { titulo: 'Cabo HDMI 2m' } }, r2);
  assert.equal(r2.status, 502); assert.doesNotMatch(JSON.stringify(r2.body), /segredo|abc/);
  // agent-ml-draft-v2: a referência nunca derruba o rascunho — ML fora vira 200 com lista vazia e aviso
  const r4 = reply(); const ref = await quebrado['/agent/monitor/ml/referencia']({ headers: {}, query: { q: 'cabo hdmi' } }, r4);
  assert.equal(r4.status, 200); assert.deepEqual(ref.itens, []); assert.match(ref.aviso, /sem referência/i); assert.doesNotMatch(JSON.stringify(ref), /segredo|abc/);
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
  assert.deepEqual(MODULES, ['services/agentMercadoLivreDraft.cjs', 'services/agentMercadoLivreMural.cjs', 'services/agentMercadoLivreDescricao.cjs', 'services/agentMercadoLivreVideo.cjs', 'services/agentMercadoLivrePublish.cjs', 'services/mercadoLivrePublication.cjs', 'services/agentMercadoLivreCertificacao.cjs', 'services/agentMarcaProibida.cjs', 'services/agentMercadoLivreFlex.cjs']); // ml-flex-conta-v1 // marca-proibida-v1 // agent-ml-certificacao-v1: + certificação e avisos // kit-um-produto-v1: + mercadoLivrePublication.cjs // agent-ml-publish-v1: + Lia (Parte B); agent-ml-mural-v1 + agent-ml-descricao-v1 + agent-ml-video-v1
});

// atributos-escolha-v1 (08/12, caso #245): obrigatório com várias respostas (Celular compatível) diz multivalor e traz todas as opções
test('categoria: obrigatório multivalor e até 500 opções', async () => {
  const valores = Array.from({ length: 300 }, (_, i) => ({ id: String(i), name: `Modelo ${i}` }));
  const ml = fakeMl({
    '/sites/MLB/domain_discovery/search': [{ category_id: 'MLB3813', category_name: 'Capas', domain_id: 'MLB-CELLPHONE_COVERS' }],
    '/categories/MLB3813/attributes': [{ id: 'COMPATIBLE_CELLPHONE', name: 'Celular compatível', value_type: 'string', values: valores, tags: { required: true, multivalued: true } }],
    '/categories/MLB3813': { id: 'MLB3813', name: 'Capas', settings: { max_title_length: 60 }, path_from_root: [{ name: 'Capas' }] },
  });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).categoria({ titulo: 'Capa Redmi A5' });
  const o = out.obrigatorios.find((x) => x.id === 'COMPATIBLE_CELLPHONE');
  assert.equal(o.multivalor, true); assert.equal(o.valores.length, 300); assert.equal(o.tipo, 'string');
});

// ml-limite-valores-v1 + ml-validate-mensagem-v1 (08/12, dono, caso #245 CTRA5 em MLB5095):
// o ML recusou COMPATIBLE_CELLPHONE com 2 valores ("Maximum values allowed is 1"). Sem a tag multivalued = 1 valor só.
test('categoria: obrigatório sem multivalued diz maxValores 1 (MLB5095 COMPATIBLE_CELLPHONE real)', async () => {
  const ml = fakeMl({
    '/sites/MLB/domain_discovery/search': [{ category_id: 'MLB5095', category_name: 'Capas' }],
    '/categories/MLB5095/attributes': [
      { id: 'COMPATIBLE_CELLPHONE', name: 'Celular compatível', value_type: 'string', tags: { required: true } },
      { id: 'COMPATIBLE_CELLPHONE_MODELS', name: 'Modelos', value_type: 'string', tags: { hidden: true, multivalued: true, read_only: true } },
    ],
    '/categories/MLB5095': { id: 'MLB5095', name: 'Capas', settings: { max_title_length: 150 }, path_from_root: [{ name: 'Capas' }] },
  });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).categoria({ titulo: 'Capa Compatível com Redmi A5 e Poco C71' });
  const o = out.obrigatorios.find((x) => x.id === 'COMPATIBLE_CELLPHONE');
  assert.equal(o.multivalor, undefined); assert.equal(o.maxValores, 1);
});

test('validar: recusa do ML devolve code + message real + tradução (too many values)', async () => {
  const { traduzirCausaMl } = require('../services/agentMercadoLivreDraft.cjs');
  const msg = 'Attribute COMPATIBLE_CELLPHONE has too many values (2). Maximum values allowed is 1.';
  assert.deepEqual(traduzirCausaMl(msg), { atributo: 'COMPATIBLE_CELLPHONE', maxValores: 1, traducao: 'COMPATIBLE_CELLPHONE aceita só 1 valor (foram 2)' });
  assert.deepEqual(traduzirCausaMl('outra coisa'), {});
  const cat = { '/categories/MLB5095': { id: 'MLB5095', name: 'Capas', path_from_root: [] } };
  const recusa = fakeMl({ ...cat, '/items/validate': () => { throw Object.assign(new Error('Mercado Livre recusou a validação: item.attribute.values.invalid'), { statusCode: 400, remoteStatus: 400,
    mlCauses: [{ type: 'error', code: 'item.attribute.values.invalid', message: msg, cause_id: 395 }, { type: 'warning', code: 'item.x', message: 'aviso' }] }); } });
  const out = await createAgentMlDraft({ pool: fakePool(), request: recusa.request, headVideo: async () => false }).validar({ payload: { category_id: 'MLB5095' } });
  assert.equal(out.ok, false);
  assert.deepEqual(out.erros, [{ code: 'item.attribute.values.invalid', message: msg, atributo: 'COMPATIBLE_CELLPHONE', maxValores: 1, traducao: 'COMPATIBLE_CELLPHONE aceita só 1 valor (foram 2)' }]);
  assert.deepEqual(out.avisos, [{ code: 'item.x', message: 'aviso' }]);
});

test('mlRequest: /items/validate 400 leva mlCauses (code + message, sem token) e mantém a mensagem só com os códigos', async () => {
  const { mlValidationCauses } = require('../services/mercadoLivreServer.cjs');
  const c = mlValidationCauses([{ type: 'error', code: 'item.attribute.values.invalid', message: 'Attribute A has too many values (2).\nMaximum values allowed is 1. APP_USR-123-abc', cause_id: 395 }, null, { code: 'x y' }]);
  assert.deepEqual(c, [
    { type: 'error', code: 'item.attribute.values.invalid', message: 'Attribute A has too many values (2). Maximum values allowed is 1. [oculto]', cause_id: 395 },
    { type: 'error', code: 'desconhecido', message: '' },
  ]);
  const src = fs.readFileSync(path.join(__dirname, '../services/mercadoLivreServer.cjs'), 'utf8');
  assert.match(src, /recusou a validação\$\{codes\.length[^\n]*mlCauses \}\);/);
});

// agent-ml-categoria-fixa-v1 (dono, 09/12/2026 #199): categoriaId (regra do painel) vem primeiro; a sugestão do ML fica como alternativa.
test('categoria: categoriaId fixa vem primeiro, com os atributos dela', async () => {
  const ml = fakeMl({
    '/sites/MLB/domain_discovery/search': [{ category_id: 'MLB435077', category_name: 'Outros' }],
    '/categories/MLB12953/attributes': [{ id: 'BRAND', name: 'Marca da película de tela', value_type: 'string', tags: { required: true } }],
    '/categories/MLB12953': { id: 'MLB12953', name: 'Películas Protetoras', settings: { max_title_length: 60 }, path_from_root: [{ name: 'Celulares e Telefones' }, { name: 'Películas Protetoras' }] },
    '/categories/MLB435077': { id: 'MLB435077', name: 'Outros', path_from_root: [{ name: 'Saúde' }, { name: 'Outros' }] },
  });
  const out = await createAgentMlDraft({ pool: fakePool(), request: ml.request, headVideo: async () => false }).categoria({ titulo: 'Película Hidrogel Transparente Corte a Laser', categoriaId: 'MLB12953' });
  assert.equal(out.sugestoes[0].id, 'MLB12953');
  assert.equal(out.sugestoes[0].nome, 'Películas Protetoras');
  assert.ok(out.sugestoes.some((x) => x.id === 'MLB435077'));
  assert.deepEqual(out.obrigatorios.map((o) => o.id), ['BRAND']);
});
