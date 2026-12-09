'use strict';
// agent-ml-publish-v1 (07/12/2026, decisão do dono): a Lia publica no ML o anúncio que o dono aprovou, em clássico e premium.
// Rodar: node tmp-tests/agent-ml-publish.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const pub = require(path.join(__dirname, '..', 'services', 'agentMercadoLivrePublish.cjs'));

const PROD = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
function fakeDb({ produto = {}, unidades = 0, linksExistentes = [] } = {}) {
  const p = { id: PROD, sku: 'CABO1', name: 'Cabo USB-C', status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 0,
    stock_quantity: 5, price_retail: 2990, price_cost: 1000, category_id: 'cat-cabo', specs: '{}', images: '["https://x.com/a.jpg"]', image_url: null, ...produto };
  const pubs = new Map(); const links = [...linksExistentes]; const log = [];
  const query = async (sql, params = []) => {
    log.push(sql.replace(/\s+/g, ' ').trim());
    if (/^CREATE TABLE/i.test(sql.trim())) return [[]];
    if (/^ALTER TABLE mercado_livre_products ADD COLUMN max_quantity/i.test(sql.trim())) return [[]]; // ml-teto-v1
    if (/UPDATE mercado_livre_products SET max_quantity/.test(sql)) { for (const l of links) if (l.product_id === params[1] && l.item_id === params[2]) l.max_quantity = params[0]; return [{ affectedRows: 1 }]; }
    if (/GET_LOCK/.test(sql)) return [[{ acquired: 1 }]];
    if (/RELEASE_LOCK/.test(sql)) return [[{}]];
    if (/FROM categories/.test(sql)) return [[{ id: 'cat-cabo', name: 'Cabos', parent_id: null }, { id: 'cat-cel', name: 'Smartphones', parent_id: null }]];
    if (/FROM units/.test(sql)) return [[{ n: unidades }]];
    if (/FROM products WHERE id/.test(sql)) return [[p]];
    if (/FROM agent_ml_publications WHERE proposta_id/.test(sql)) { const r = pubs.get(`${params[0]}|${params[1]}`); return [r ? [r] : []]; }
    if (/FROM agent_ml_publications WHERE product_id/.test(sql)) return [[...pubs.values()].filter((r) => r.product_id === params[0] && r.listing_type === params[1] && r.proposta_id !== params[2] && r.item_id)];
    if (/INSERT INTO agent_ml_publications/.test(sql)) { const [proposta_id, listing_type, product_id, sku, aprovado_por, aprovado_em] = params; pubs.set(`${proposta_id}|${listing_type}`, { proposta_id, listing_type, product_id, sku, aprovado_por, aprovado_em, status: 'enviando', item_id: null }); return [{ affectedRows: 1 }]; }
    if (/UPDATE agent_ml_publications SET/.test(sql)) { const key = `${params.at(-2)}|${params.at(-1)}`; const r = pubs.get(key); if (/item_id = \?/.test(sql)) { r.status = params[0]; r.item_id = params[1]; r.permalink = params[2]; } else { r.status = params[0]; r.erro = params[1]; } return [{ affectedRows: 1 }]; }
    if (/FROM mercado_livre_products WHERE item_id/.test(sql)) return [links.filter((l) => l.item_id === params[0])];
    if (/INSERT IGNORE INTO mercado_livre_products/.test(sql)) { links.push({ product_id: params[0], item_id: params[1] }); return [{ affectedRows: 1 }]; }
    throw new Error('SQL inesperado: ' + sql);
  };
  const conn = { query, release() {} };
  return { pool: { query, getConnection: async () => conn }, pubs, links, log, produto: p };
}
function fakeMl({ falhaPost = false, validacaoFalha = false, tags = [], catalogo = [] } = {}) {
  const calls = []; let seq = 100;
  const request = async (resource, opts = {}) => {
    const method = opts.method || 'GET'; const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ method, resource, body });
    if (resource === '/users/me') return { id: 1, tags };
    if (/^\/items\/MLB\d+\?attributes=/.test(resource)) { const id = resource.split('?')[0].split('/')[2]; return { id, catalog_listing: catalogo.includes(id) }; }
    if (resource === '/items/validate') { if (validacaoFalha) throw Object.assign(new Error('Mercado Livre recusou a validação: item.price.invalid'), { statusCode: 400 }); return null; }
    if (resource === '/items' && method === 'POST') { if (falhaPost) throw Object.assign(new Error('timeout'), { remoteStatus: 504 }); seq++; return { id: `MLB${seq}`, permalink: `https://produto.mercadolivre.com.br/MLB-${seq}-x`, seller_id: 1 }; }
    if (/\/items\/MLB\d+\/description$/.test(resource)) { if (method === 'GET') throw Object.assign(new Error('nf'), { remoteStatus: 404 }); return { ok: true }; }
    throw new Error('chamada inesperada ' + method + ' ' + resource);
  };
  return { calls, request, posts: () => calls.filter((c) => c.method === 'POST' && c.resource === '/items') };
}
const pedido = (extra = {}) => ({
  propostaId: 'p-77', listingType: 'gold_special', productId: PROD, sku: 'CABO1', descricao: 'Cabo USB-C\nRecarga rápida',
  aprovacao: { por: 'Dono (painel do servidor)', em: '2026-12-07T22:00:00.000Z' },
  payload: { title: 'Cabo USB-C 1m Compatível Com Celulares', category_id: 'MLB1234', price: 29.9, currency_id: 'BRL', available_quantity: 9,
    buying_mode: 'buy_it_now', condition: 'new', listing_type_id: 'gold_pro', pictures: [{ source: 'https://x.com/a.jpg' }], attributes: [{ id: 'BRAND', value_name: 'Genérica' }] },
  ...extra,
});

const tests = []; const test = (n, f) => tests.push({ n, f });

test('publica o aprovado: valida, cria ativo com o tipo pedido e ME2, liga ao SKU e grava a descrição', async () => {
  const db = fakeDb(); const ml = fakeMl();
  const api = pub.createAgentMlPublish({ pool: db.pool, request: ml.request });
  const r = await api.publicar(pedido());
  assert.equal(r.itemId, 'MLB101'); assert.match(r.permalink, /^https:\/\/produto\.mercadolivre\.com\.br\//); assert.equal(r.jaPublicado, false);
  const post = ml.posts()[0].body;
  assert.equal(post.listing_type_id, 'gold_special', 'o tipo vem do pedido, não do payload');
  assert.equal(post.shipping.mode, 'me2'); assert.equal(post.buying_mode, 'buy_it_now'); assert.equal(post.currency_id, 'BRL');
  assert.equal(post.available_quantity, 5, 'nunca acima do estoque do MdV');
  assert.equal(post.status, undefined, 'entra ativo (padrão do ML)');
  assert.ok(post.attributes.some((a) => a.id === 'SELLER_SKU' && a.value_name === 'CABO1'));
  assert.ok(ml.calls.findIndex((c) => c.resource === '/items/validate') < ml.calls.findIndex((c) => c.resource === '/items' && c.method === 'POST'));
  assert.deepEqual(db.links, [{ product_id: PROD, item_id: 'MLB101' }]);
  assert.ok(ml.calls.some((c) => c.method === 'POST' && c.resource === '/items/MLB101/description' && c.body.plain_text.includes('Recarga')));
});

test('idempotente: pedir de novo a mesma proposta e tipo devolve o mesmo anúncio, sem novo POST', async () => {
  const db = fakeDb(); const ml = fakeMl(); const api = pub.createAgentMlPublish({ pool: db.pool, request: ml.request });
  await api.publicar(pedido()); const r2 = await api.publicar(pedido());
  assert.equal(r2.itemId, 'MLB101'); assert.equal(r2.jaPublicado, true); assert.equal(ml.posts().length, 1);
});

test('clássico e premium da mesma proposta viram dois anúncios ligados ao mesmo produto', async () => {
  const db = fakeDb(); const ml = fakeMl(); const api = pub.createAgentMlPublish({ pool: db.pool, request: ml.request });
  const a = await api.publicar(pedido()); const b = await api.publicar(pedido({ listingType: 'gold_pro', payload: { ...pedido().payload, price: 34.9 } }));
  assert.notEqual(a.itemId, b.itemId); assert.equal(ml.posts()[1].body.listing_type_id, 'gold_pro'); assert.equal(db.links.length, 2);
});

test('envio que caiu no meio (sem resposta) não manda de novo sozinho', async () => {
  const db = fakeDb(); const ml = fakeMl({ falhaPost: true }); const api = pub.createAgentMlPublish({ pool: db.pool, request: ml.request });
  await assert.rejects(api.publicar(pedido()));
  const ml2 = fakeMl(); const api2 = pub.createAgentMlPublish({ pool: db.pool, request: ml2.request });
  await assert.rejects(api2.publicar(pedido()), /confira a conta/i);
  assert.equal(ml2.posts().length, 0);
});

test('travas: sem aprovação, celular, IMEI, abaixo do preço da loja, sem estoque, SKU trocado, tipo inválido', async () => {
  const casos = [
    [{}, pedido({ aprovacao: null }), /aprova/i],
    [{ produto: { category_id: 'cat-cel', name: 'Redmi Note 15' } }, pedido(), /celular|tablet|aparelho serializado/i],
    [{ unidades: 2 }, pedido(), /IMEI|serial/i],
    [{}, pedido({ payload: { ...pedido().payload, price: 29.0 } }), /preço da loja/i],
    [{ produto: { stock_quantity: 0 } }, pedido(), /estoque/i],
    [{}, pedido({ sku: 'OUTRO' }), /SKU/i],
    [{}, pedido({ listingType: 'free' }), /tipo/i],
    [{ produto: { status: 'inactive' } }, pedido(), /ativo|inativo/i],
  ];
  for (const [opt, body, re] of casos) {
    const db = fakeDb(opt); const ml = fakeMl(); const api = pub.createAgentMlPublish({ pool: db.pool, request: ml.request });
    await assert.rejects(api.publicar(body), (e) => { if (!re.test(e.message)) throw new Error(`caso ${JSON.stringify(opt)} esperava ${re}, veio: ${e.message}`); return true; });
    assert.equal(ml.posts().length, 0);
  }
});

test('validate recusado = não publica e devolve o motivo', async () => {
  const db = fakeDb(); const ml = fakeMl({ validacaoFalha: true }); const api = pub.createAgentMlPublish({ pool: db.pool, request: ml.request });
  await assert.rejects(api.publicar(pedido()), /item\.price\.invalid/);
  assert.equal(ml.posts().length, 0);
});

test('descrição aprovada da Débora: só em anúncio ligado ao MdV, com aprovação, idempotente', async () => {
  const db = fakeDb({ linksExistentes: [{ product_id: PROD, item_id: 'MLB555' }] }); const ml = fakeMl();
  const api = pub.createAgentMlPublish({ pool: db.pool, request: ml.request });
  const corpo = { propostaId: 'd-9', itemId: 'MLB555', descricao: 'Nova descrição\nEm linhas', aprovacao: { por: 'Dono', em: '2026-12-07T22:00:00Z' } };
  const r = await api.aplicarDescricao(corpo);
  assert.equal(r.aplicada, true);
  assert.ok(ml.calls.some((c) => c.method === 'POST' && c.resource === '/items/MLB555/description' && c.body.plain_text === 'Nova descrição\nEm linhas'));
  await assert.rejects(api.aplicarDescricao({ ...corpo, itemId: 'MLB999' }), /não está ligado/);
  await assert.rejects(api.aplicarDescricao({ ...corpo, aprovacao: null }), /aprova/i);
  assert.equal(ml.posts().length, 0, 'descrição nunca cria anúncio');
});

test('conta no modelo novo do ML (user_product_seller): vai family_name no lugar do title (validate e POST)', async () => {
  const db = fakeDb(); const ml = fakeMl({ tags: ['normal', 'user_product_seller'] }); const api = pub.createAgentMlPublish({ pool: db.pool, request: ml.request });
  await api.publicar(pedido());
  for (const c of ml.calls.filter((x) => x.method === 'POST' && ['/items/validate', '/items'].includes(x.resource))) {
    assert.equal(c.body.title, undefined, c.resource); assert.equal(c.body.family_name, 'Cabo USB-C 1m Compatível Com Celulares', c.resource);
  }
});

test('descrição em anúncio de catálogo: recusa com motivo claro, sem tentar escrever (caso real #219)', async () => {
  const db = fakeDb({ linksExistentes: [{ product_id: PROD, item_id: 'MLB5130529717' }] }); const ml = fakeMl({ catalogo: ['MLB5130529717'] });
  const api = pub.createAgentMlPublish({ pool: db.pool, request: ml.request });
  await assert.rejects(api.aplicarDescricao({ propostaId: 'd-219', itemId: 'MLB5130529717', descricao: 'x', aprovacao: { por: 'Dono', em: '2026-12-07T22:00:00Z' } }),
    (e) => e.statusCode === 409 && /catálogo/.test(e.message));
  assert.equal(ml.calls.some((c) => /description/.test(c.resource)), false);
});

test('agent-ml-fotos-v1: fotos novas do MdV no anúncio publicado: simular só conta; aplica com aprovação; nunca menos fotos; só o produto ligado; catálogo não', async () => {
  const db = fakeDb({ produto: { images: '["https://x.com/a.jpg","https://x.com/b.jpg","https://x.com/c.jpg","https://x.com/d.jpg"]' }, linksExistentes: [{ product_id: PROD, item_id: 'MLB777' }, { product_id: PROD, item_id: 'MLB778' }] });
  const calls = []; let fotosMl = 2;
  const request = async (resource, opts = {}) => { const method = opts.method || 'GET'; calls.push({ method, resource, body: opts.body ? JSON.parse(opts.body) : null });
    if (/^\/items\/MLB\d+\?attributes=/.test(resource)) { const id = resource.split('?')[0].split('/')[2]; return { id, catalog_listing: id === 'MLB778', pictures: Array.from({ length: fotosMl }, (_, i) => ({ id: String(i) })) }; }
    if (method === 'PUT') return { id: resource.split('/')[2] };
    throw new Error('ML inesperado: ' + method + ' ' + resource); };
  const api = pub.createAgentMlPublish({ pool: db.pool, request });
  const ap = { por: 'dono (regra: foto nova do cadastro vai para o anúncio)', em: '2026-12-08T23:00:00Z' };
  const s = await api.aplicarFotos({ productId: PROD, itemId: 'MLB777', simular: true });
  assert.deepEqual([s.mdv, s.ml], [4, 2]);
  assert.equal(calls.some((c) => c.method === 'PUT'), false, 'simular não escreve');
  await assert.rejects(api.aplicarFotos({ productId: PROD, itemId: 'MLB777' }), /aprovação/);
  const r = await api.aplicarFotos({ productId: PROD, itemId: 'MLB777', complementares: ['https://x.com/usbc.jpg'], aprovacao: ap });
  assert.equal(r.fotos, 5);
  const put = calls.find((c) => c.method === 'PUT');
  assert.equal(put.resource, '/items/MLB777'); assert.deepEqual(put.body.pictures.map((x) => x.source), ['https://x.com/a.jpg', 'https://x.com/b.jpg', 'https://x.com/c.jpg', 'https://x.com/d.jpg', 'https://x.com/usbc.jpg']);
  assert.deepEqual(Object.keys(put.body), ['pictures'], 'só as fotos (nada de preço, título ou estoque)');
  await assert.rejects(api.aplicarFotos({ productId: PROD, itemId: 'MLB999', aprovacao: ap }), /não está ligado/);
  await assert.rejects(api.aplicarFotos({ productId: PROD, itemId: 'MLB778', aprovacao: ap }), (e) => e.statusCode === 409 && /catálogo/.test(e.message));
  fotosMl = 8;
  await assert.rejects(api.aplicarFotos({ productId: PROD, itemId: 'MLB777', aprovacao: ap }), /menos fotos/);
});

(async () => { let f = 0; for (const { n, f: fn } of tests) { try { await fn(); console.log('ok - ' + n); } catch (e) { f++; console.log('FALHOU - ' + n + '\n  ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n  ')); } } console.log(`${tests.length - f}/${tests.length}`); if (f) process.exit(1); })();
