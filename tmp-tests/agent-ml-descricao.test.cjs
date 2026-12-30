'use strict';
// agent-ml-descricao-v1 (07/12/2026): rotas só de leitura da Débora da Descrição (painel 1.43.0).
// Prova: só GET no ML (espião), anúncio de outra conta = 404, celular/tablet/IMEI fora, cache de 24 h da descrição,
// retry com backoff no 429, sem dado de cliente.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAgentMlDescricao, registerAgentMlDescricaoRoutes, tituloDeAparelho, CACHE_DESCRICAO_MS, BACKOFF_MS } = require('../services/agentMercadoLivreDescricao.cjs');

const SELLER = '123456';
const ITENS = {
  MLB1001: { id: 'MLB1001', title: 'Cabo USB-A para USB-C 1 m 2,4 A', seller_id: 123456, category_id: 'MLB1', sold_quantity: 40, seller_custom_field: 'CABO1', status: 'active',
    attributes: [{ id: 'BRAND', name: 'Marca', value_name: 'B-Max' }, { id: 'LENGTH', name: 'Comprimento', value_name: '1 m' }, { id: 'SELLER_SKU', name: 'SKU', value_name: 'CABO1' }],
    sale_terms: [{ id: 'WARRANTY_TYPE', value_name: 'Garantia do vendedor' }, { id: 'WARRANTY_TIME', value_name: '90 dias' }], permalink: 'https://produto.mercadolivre.com.br/MLB-1001' },
  MLB1002: { id: 'MLB1002', title: 'Redmi Note 14 256GB 8GB Preto', seller_id: 123456, category_id: 'MLB1055', sold_quantity: 99, seller_custom_field: 'RN14', status: 'active', attributes: [] },
  MLB1003: { id: 'MLB1003', title: 'Película 3D Compatível com Redmi Note 12', seller_id: 123456, category_id: 'MLB1', sold_quantity: 5, seller_custom_field: 'PEL1', status: 'active', attributes: [] },
  MLB9999: { id: 'MLB9999', title: 'Anúncio de outro', seller_id: 777, category_id: 'MLB1', sold_quantity: 1, status: 'active', attributes: [] },
};
const DESC = { MLB1001: { plain_text: 'Cabo bom.\nLigue no carregador.' }, MLB1003: { plain_text: 'Película.' } };

function fakeMl({ falhar429 = 0 } = {}) {
  const calls = [];
  let f429 = falhar429;
  const request = async (resource, options = {}) => {
    calls.push({ resource, method: options.method || 'GET', body: options.body });
    if (f429 > 0) { f429--; throw Object.assign(new Error('Mercado Livre API 429: too many'), { remoteStatus: 429 }); }
    if (resource.startsWith(`/users/${SELLER}/items/search?`)) return { paging: { total: 4 }, results: Object.keys(ITENS) };
    if (resource.startsWith('/items?')) throw Object.assign(new Error('Mercado Livre API 410: Gone'), { remoteStatus: 410 }); // ml-um-por-um-v1: o ML desligou a consulta em lote
    if (resource.startsWith('/visits/items?')) { assert.doesNotMatch(resource, /%2C/i); }
    if (resource.startsWith('/visits/items?')) { const id = resource.split('ids=')[1]; assert.doesNotMatch(id, /,/, '1 por chamada'); return { [id]: { MLB1001: 300, MLB1003: 900 }[id] ?? 0 }; }
    const m = /^\/items\/(MLB\d+)(\/description)?/.exec(resource);
    if (m) {
      if (m[2]) { if (!DESC[m[1]]) throw Object.assign(new Error('Mercado Livre API 404'), { remoteStatus: 404 }); return DESC[m[1]]; }
      return ITENS[m[1]];
    }
    if (resource === '/categories/MLB1') return { id: 'MLB1', name: 'Cabos', path_from_root: [{ name: 'Celulares e Telefones' }, { name: 'Acessórios' }, { name: 'Cabos' }] };
    if (resource === '/categories/MLB1055') return { id: 'MLB1055', name: 'Celulares e Smartphones', path_from_root: [{ name: 'Celulares e Telefones' }, { name: 'Celulares e Smartphones' }] };
    throw new Error(`rota inesperada ${resource}`);
  };
  return { calls, request };
}
const PRODUTOS = [
  { id: 'p-cabo', sku: 'CABO1', name: 'Cabo B-Max USB-A para USB-C', category_id: 'cat-cabo', specs: '{}' },
  { id: 'p-pel', sku: 'PEL1', name: 'Película 3D para Redmi Note 12', category_id: '99757fa4-25a6-4cf7-9ae3-3db676c61c59', specs: '{}' },
  { id: 'p-rn', sku: 'RN14', name: 'Redmi Note 14', category_id: '8b7c4852-c195-4527-8fd7-c3cc2debda42', specs: '{"imei":"35000"}' },
];
const fakePool = () => ({ query: async (sql, params = []) => {
  if (/mercado_livre_settings/.test(sql)) return [[{ user_id: SELLER }]];
  if (/FROM categories/.test(sql) && /parent_id/.test(sql)) return [[{ id: 'cat-cabo', name: 'Cabo de carregamento', parent_id: null }]];
  if (/FROM units/.test(sql)) return [[{ product_id: 'p-rn', n: 2 }]];
  if (/FROM mercado_livre_products/.test(sql)) return [[{ product_id: 'p-cabo', item_id: 'MLB1001', seller_sku: 'CABO1' }]];
  if (/warranty_days/.test(sql)) return [[{ warranty_type: 'category', warranty_days: 90 }]];
  if (/FROM products p WHERE p\.(id|sku) IN/.test(sql)) return [PRODUTOS.filter((p) => params.includes(p.id) || params.includes(p.sku))];
  return [[]];
} });
const CLIENTE = /cpf|telefone|phone|email|e-mail|buyer|comprador|endere/i;
const semEspera = { espera: async () => {}, espacoMs: 0 };

test('título de aparelho: celular com memória sai; capa/película "para Redmi" fica', () => {
  assert.equal(tituloDeAparelho('Redmi Note 14 256GB'), true);
  assert.equal(tituloDeAparelho('Celular Galaxy A15'), true);
  assert.equal(tituloDeAparelho('Película 3D Compatível com Redmi Note 12'), false);
  assert.equal(tituloDeAparelho('Cabo USB-C 1 m'), false);
});

test('publicados: ativos da conta, celular fora, ordem por vendidos e visitas, só GET', async () => {
  const ml = fakeMl();
  const api = createAgentMlDescricao({ pool: fakePool(), request: ml.request, now: () => 1, ...semEspera });
  const out = await api.publicados({});
  assert.deepEqual(out.itens.map((x) => x.itemId), ['MLB1001', 'MLB1003']);
  assert.equal(out.fora, 1); // o Redmi Note 14 (categoria de celular)
  assert.equal(out.itens[0].productId, 'p-cabo'); assert.equal(out.itens[1].productId, 'p-pel'); // vínculo e SKU
  assert.equal(out.itens[0].visitas, null, 'quem vende não precisa de visita'); assert.equal(out.itens[1].visitas, null);
  assert.ok(ml.calls.every((c) => c.method === 'GET' && !c.body), 'só GET, sem corpo');
  assert.doesNotMatch(JSON.stringify(out), CLIENTE);
  const n = ml.calls.length; await api.publicados({}); assert.equal(ml.calls.length, n, 'lista em cache');
});

test('descrição: texto atual, atributos, garantia; outra conta 404; celular 409; cache 24 h', async () => {
  let agora = 1000;
  const ml = fakeMl();
  const api = createAgentMlDescricao({ pool: fakePool(), request: ml.request, now: () => agora, ...semEspera });
  const d = await api.descricao({ itemId: 'MLB1001' });
  assert.equal(d.descricao, 'Cabo bom.\nLigue no carregador.');
  assert.equal(d.productId, 'p-cabo'); assert.equal(d.sku, 'CABO1');
  assert.deepEqual(d.garantiaAnuncio, { tipo: 'Garantia do vendedor', tempo: '90 dias' });
  assert.deepEqual(d.garantiaCadastro, { dias: 90, tipo: 'category' });
  assert.ok(d.atributos.some((a) => a.id === 'LENGTH' && a.valor === '1 m')); assert.ok(!d.atributos.some((a) => a.id === 'SELLER_SKU'));
  const n = ml.calls.length;
  agora += CACHE_DESCRICAO_MS - 1; assert.equal((await api.descricao({ itemId: 'MLB1001' })).cache, true); assert.equal(ml.calls.length, n);
  agora += 2; await api.descricao({ itemId: 'MLB1001' }); assert.ok(ml.calls.length > n, 'depois de 24 h lê de novo');
  await assert.rejects(api.descricao({ itemId: 'MLB9999' }), (e) => e.statusCode === 404);
  await assert.rejects(api.descricao({ itemId: 'MLB1002' }), (e) => e.statusCode === 409 && /celular/.test(e.message));
  await assert.rejects(api.descricao({ itemId: 'xx' }), (e) => e.statusCode === 400);
  assert.ok(ml.calls.every((c) => c.method === 'GET' && !c.body));
});

test('429: espera com backoff (1 s, 2 s, 4 s) e tenta de novo; chamadas espaçadas', async () => {
  const esperas = [];
  const ml = fakeMl({ falhar429: 2 });
  let agora = 0;
  const api = createAgentMlDescricao({ pool: fakePool(), request: ml.request, now: () => agora, espera: async (ms) => { esperas.push(ms); agora += ms; }, espacoMs: 250 });
  const d = await api.descricao({ itemId: 'MLB1003' });
  assert.equal(d.descricao, 'Película.');
  assert.deepEqual(esperas.filter((x) => x >= 1000), BACKOFF_MS.slice(0, 2));
  assert.equal(api.chamadas.retries429, 2);
  const ml2 = fakeMl({ falhar429: 9 });
  const api2 = createAgentMlDescricao({ pool: fakePool(), request: ml2.request, now: () => 0, ...semEspera });
  await assert.rejects(api2.descricao({ itemId: 'MLB1003' }), (e) => e.remoteStatus === 429);
});

test('código: nenhum POST/PUT/DELETE/PATCH e o método do request padrão é fixo em GET', () => {
  const src = fs.readFileSync(path.join(__dirname, '../services/agentMercadoLivreDescricao.cjs'), 'utf8');
  assert.doesNotMatch(src, /method\s*:\s*['"](POST|PUT|DELETE|PATCH)['"]/i);
  assert.doesNotMatch(src, /fastify\.(post|put|delete|patch)\(/);
  assert.match(src, /mlRequest\(pool, resource, \{ method: 'GET'/);
});

test('rotas: sem chave 401; 429 do ML vira 429 sem detalhe; registro pelo módulo da equipe', async () => {
  const rotas = {};
  registerAgentMlDescricaoRoutes({ get: (u, fn) => { rotas[u] = fn; }, post: (u) => { throw new Error(`POST ${u}`); } },
    { pool: fakePool(), authorize: (h) => h['x-agent-key'] === 'k', request: async () => { throw Object.assign(new Error('Mercado Livre API 429: {"segredo":"x"}'), { remoteStatus: 429 }); }, now: () => 0 });
  assert.deepEqual(Object.keys(rotas).sort(), ['/agent/monitor/ml/clip', '/agent/monitor/ml/descricao', '/agent/monitor/ml/publicados', '/agent/monitor/ml/qualidade', '/agent/monitor/ml/videos'] /* agent-ml-video-subir-v1: + clip e videos */);
  const reply = () => { const r = { status: 200, headers: {}, code(c) { r.status = c; return r; }, header(k, v) { r.headers[k] = v; return r; }, send(b) { r.body = b; return r; } }; return r; };
  const r1 = reply(); await rotas['/agent/monitor/ml/descricao']({ headers: {}, query: { itemId: 'MLB1001' } }, r1); assert.equal(r1.status, 401);
  const src = fs.readFileSync(path.join(__dirname, '../services/agentMercadoLivreDraft.cjs'), 'utf8');
  assert.match(src, /agentMercadoLivreDescricao\.cjs'\)\.registerAgentMlDescricaoRoutes/);
});

// agent-ml-catalogo-fora-v1 (08/12): anúncio de catálogo sai do rodízio e /descricao responde 409 (caso real #238: o ML não deixa mudar)
test('catálogo: fora do rodízio (contado em catalogo) e descrição 409', async () => {
  ITENS.MLB1004 = { id: 'MLB1004', title: 'Kit 10 Adaptador de Tomada', seller_id: 123456, category_id: 'MLB1', sold_quantity: 7, seller_custom_field: 'AT10', status: 'active', attributes: [], catalog_listing: true };
  try {
    const ml = fakeMl();
    const api = createAgentMlDescricao({ pool: fakePool(), request: ml.request, now: () => 1, ...semEspera });
    const out = await api.publicados({});
    assert.ok(!out.itens.some((x) => x.itemId === 'MLB1004'));
    assert.equal(out.catalogo, 1);
    assert.match(ml.calls.find((c) => /^\/items\/MLB\d+\?/.test(c.resource)).resource, /catalog_listing/);
    await assert.rejects(api.descricao({ itemId: 'MLB1004' }), (e) => e.statusCode === 409 && /catálogo/.test(e.message));
    assert.ok(!ml.calls.some((c) => c.resource === '/items/MLB1004/description'), 'nem lê a descrição');
  } finally { delete ITENS.MLB1004; }
});

test('ml-publicados-disco-v1: lista vai para o arquivo; depois do reinício volta na hora; velha volta e atualiza por trás', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const arq = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mlpub-')), 'pub.json');
  let agora = 1;
  const ml = fakeMl();
  const api = createAgentMlDescricao({ pool: fakePool(), request: ml.request, now: () => agora, ...semEspera, arquivoPublicados: arq });
  const a = await api.publicados({});
  assert.ok(fs.existsSync(arq), 'gravou no arquivo');
  const ml2 = fakeMl(); // "reinício": API nova, lê do arquivo sem chamar o ML
  const api2 = createAgentMlDescricao({ pool: fakePool(), request: ml2.request, now: () => agora, ...semEspera, arquivoPublicados: arq });
  const b = await api2.publicados({});
  assert.deepEqual(b.itens.map((x) => x.itemId), a.itens.map((x) => x.itemId));
  assert.equal(ml2.calls.length, 0, 'não chamou o ML');
  agora += 7 * 3600e3; // velha
  const c = await api2.publicados({});
  assert.equal(c.atualizando, true, 'devolve na hora e atualiza por trás');
  fs.rmSync(path.dirname(arq), { recursive: true, force: true });
});

test('ml-um-por-um-v1: anúncio que falha fica de fora; se todos falharem, a lista antiga não é trocada', async () => {
  const ml = fakeMl(); const um = (falha) => async (r, o) => { if (falha(r)) throw Object.assign(new Error('fora'), { remoteStatus: 500 }); return ml.request(r, o); };
  const novo = (falha) => createAgentMlDescricao({ pool: fakePool(), request: um(falha), now: () => 1, ...semEspera });
  const out = await novo((r) => r.startsWith('/items/MLB1001?')).publicados({});
  assert.equal(out.semLer, 1); assert.ok(out.itens.length > 0 && !out.itens.some((x) => x.itemId === 'MLB1001'));
  await assert.rejects(novo((r) => /^\/items\/MLB\d+\?/.test(r)).publicados({}));
});

test('ml-scan-v1: conta com mais de 1.000 anúncios é lida inteira (scan com scroll_id, sem offset)', async () => {
  const ml = fakeMl(); const ids = Array.from({ length: 1057 }, (_, i) => `MLB${900000 + i}`); let p = 0;
  const request = async (r, o) => {
    if (r.includes('/items/search?')) { const q = new URLSearchParams(r.split('?')[1]); assert.equal(q.get('search_type'), 'scan'); assert.equal(q.get('offset'), null); assert.equal(q.get('scroll_id'), p ? `s${p}` : null); const lote = ids.slice(p * 100, p * 100 + 100); p++; return { paging: { total: 1057 }, results: lote, scroll_id: `s${p}` }; }
    const m = /^\/items\/(MLB9\d+)\?/.exec(r); if (m) return { ...ITENS.MLB1001, id: m[1] };
    return ml.request(r, o);
  };
  const out = await createAgentMlDescricao({ pool: fakePool(), request, now: () => 1, ...semEspera }).publicados({});
  assert.equal(out.total, 1057); assert.equal(p, 11);
});
