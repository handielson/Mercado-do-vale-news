'use strict';
// agent-ml-video-v1 (07/12/2026): vídeo do produto nos rascunhos do ML (pedido do dono: "nos anúncios estou sentindo falta dos vídeos").
// Prova: rascunho (rota base) com vídeo; kit de um produto herda; variação usa o do pai/irmã; <SKU>.mp4 por HEAD;
// sem vídeo = null; descrição dos publicados diz o que o ML já tem e o que o MdV tem; NENHUMA escrita no ML (espião).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createVideoResolver, videoNoMl, VIDEO_BASE_PADRAO } = require('../services/agentMercadoLivreVideo.cjs');
const { createAgentMlDraft } = require('../services/agentMercadoLivreDraft.cjs');
const { createAgentMlDescricao } = require('../services/agentMercadoLivreDescricao.cjs');

const V = (sku) => `https://videos.mercadodovale.com.br/${sku}.mp4`;
const PROD = {
  cabo: { id: 'cabo', sku: 'CCRG6100', video_url: V('CCRG6100'), parent_id: null, is_combo: 0 },
  kit: { id: 'kit', sku: '2CCRG6100', video_url: null, parent_id: null, is_combo: 1 }, // 2x o mesmo cabo
  kitmix: { id: 'kitmix', sku: 'KITCP', video_url: null, parent_id: null, is_combo: 1 }, // capa + película
  capa: { id: 'capa', sku: 'CAPA1', video_url: V('CAPA1'), parent_id: null, is_combo: 0 },
  pel: { id: 'pel', sku: 'PEL1', video_url: null, parent_id: null, is_combo: 0 },
  pai: { id: 'pai', sku: 'FONE', video_url: null, parent_id: null, is_combo: 0 },
  azul: { id: 'azul', sku: 'FONE-AZ', video_url: null, parent_id: 'pai', is_combo: 0 },
  preto: { id: 'preto', sku: 'FONE-PT', video_url: V('FONE-PT'), parent_id: 'pai', is_combo: 0 },
  arq: { id: 'arq', sku: 'Mo-689-Z', video_url: '', parent_id: null, is_combo: 0 },
  nada: { id: 'nada', sku: 'SEMVID', video_url: null, parent_id: null, is_combo: 0 },
};
const COMBOS = { kit: ['cabo', 'cabo'], kitmix: ['capa', 'pel'] };

function fakePool() {
  const sqls = [];
  return { sqls, query: async (sql, params = []) => {
    sqls.push(sql);
    if (/^\s*(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|REPLACE)/i.test(sql)) throw new Error('rota tem que ser só leitura');
    if (/(access_token|refresh_token|client_secret|app_secret|tiktok_)/i.test(sql)) throw new Error('não pode ler segredo');
    if (/FROM company_settings/i.test(sql)) return [[{ synology_video_base_url: VIDEO_BASE_PADRAO, synology_video_extension: '.mp4' }]];
    if (/FROM product_combos/i.test(sql)) return [[...new Set(COMBOS[params[0]] || [])].map((c) => ({ child_product_id: c }))];
    if (/FROM products WHERE id = \? LIMIT 1/i.test(sql)) return [[PROD[params[0]]].filter(Boolean)];
    if (/WHERE \(id = \? OR parent_id = \?\)/i.test(sql)) return [Object.values(PROD).filter((p) => (p.id === params[0] || p.parent_id === params[1]) && p.id !== params[2] && p.video_url)];
    throw new Error(`SQL inesperado: ${sql.slice(0, 60)}`);
  } };
}
const headSpy = (existe = []) => { const calls = []; return { calls, head: async (url) => { calls.push(url); return existe.includes(url); } }; };

test('rascunho com vídeo: o próprio products.video_url (sem HEAD)', async () => {
  const h = headSpy();
  const { resolverVideo } = createVideoResolver({ pool: fakePool(), head: h.head });
  assert.deepEqual(await resolverVideo(PROD.cabo), { url: V('CCRG6100'), sku: 'CCRG6100', origem: 'produto' });
  assert.equal(h.calls.length, 0);
});

test('kit de um produto só herda o vídeo do produto; kit misto não herda', async () => {
  const h = headSpy();
  const { resolverVideo } = createVideoResolver({ pool: fakePool(), head: h.head });
  assert.deepEqual(await resolverVideo(PROD.kit), { url: V('CCRG6100'), sku: 'CCRG6100', origem: 'kit' });
  assert.equal(await resolverVideo(PROD.kitmix), null, 'capa + película: não há um vídeo que represente o kit');
  assert.deepEqual(h.calls, [V('KITCP')], 'kit misto só tenta o arquivo com o SKU do próprio kit');
});

test('variação usa o vídeo do pai ou de uma irmã; <SKU>.mp4 por HEAD (nome exato do SKU); sem vídeo = null', async () => {
  const h = headSpy([`${VIDEO_BASE_PADRAO}Mo-689-Z.mp4`]);
  const { resolverVideo } = createVideoResolver({ pool: fakePool(), head: h.head });
  assert.deepEqual(await resolverVideo(PROD.azul), { url: V('FONE-PT'), sku: 'FONE-PT', origem: 'variacao' });
  assert.deepEqual(await resolverVideo(PROD.arq), { url: `${VIDEO_BASE_PADRAO}Mo-689-Z.mp4`, sku: 'Mo-689-Z', origem: 'arquivo-sku' });
  assert.equal(await resolverVideo(PROD.nada), null);
  assert.ok(h.calls.every((u) => u.startsWith(VIDEO_BASE_PADRAO)), 'HEAD só no servidor de vídeos do MdV');
});

test('videoNoMl: só GET; 403 = sem acesso; 404 = nenhum clip; lista conta os publicados', async () => {
  const chamadas = [];
  const get = (resp) => async (r, op = {}) => { chamadas.push({ r, m: op.method || 'GET' }); if (resp instanceof Error) throw resp; return resp; };
  assert.deepEqual(await videoNoMl(get(Object.assign(new Error('403'), { remoteStatus: 403 })), 'MLB1', null), { videoId: null, clips: { acesso: false, status: 403 },
    nota: { estado: 'desconhecido', calculadoEm: null, motivo: 'o ML não respondeu a nota (403)' } }); // agent-ml-video-subir-v1: sem clips, tenta a nota
  assert.deepEqual((await videoNoMl(get(Object.assign(new Error('404'), { remoteStatus: 404 })), 'MLB1', null)).clips, { acesso: true, total: 0, publicados: 0, status: [] });
  const c = await videoNoMl(get([{ moderation_status: 'PUBLISHED' }, { moderation_status: 'UNDER_REVIEW' }]), 'MLB1', 'abc');
  assert.equal(c.videoId, 'abc'); assert.equal(c.clips.total, 2); assert.equal(c.clips.publicados, 1);
  assert.ok(chamadas.every((x) => x.m === 'GET' && ['/marketplace/items/MLB1/clips', '/item/MLB1/performance'].includes(x.r)));
});

test('rota base traz o vídeo do rascunho (pool e ML espiões: nada escrito)', async () => {
  const pool = fakePool();
  const base = { status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 0, specs: '{}', images: '["https://img.example/a.png"]', image_url: null, ean: null, brand_name: 'Lcx', model_name: null,
    price_retail: '2990', price_cost: '1000', stock_quantity: 3, category_id: 'c', description: 'Cabo', weight_kg: null, dimensions: null, condition: 'new', warranty_type: null, warranty_days: null };
  const q0 = pool.query;
  pool.query = async (sql, params) => {
    if (/FROM\s+products\s+p\b/i.test(sql) && /WHERE\s+p\.id\s*=\s*\?/i.test(sql)) return [[{ ...base, ...PROD[params[0]], name: 'Cabo' }]];
    if (/FROM\s+categories/i.test(sql)) return [[{ id: 'c', name: 'Cabos', parent_id: null }]];
    if (/FROM\s+units/i.test(sql) || /FROM\s+mercado_livre_products/i.test(sql)) return [[]];
    return q0(sql, params);
  };
  const ml = []; const request = async (r, op = {}) => { ml.push({ r, m: op.method || 'GET' }); throw new Error('ML não deve ser chamado pela base'); };
  const api = createAgentMlDraft({ pool, request, headVideo: async () => false });
  assert.deepEqual((await api.base({ productId: 'cabo' })).video, { url: V('CCRG6100'), sku: 'CCRG6100', origem: 'produto' });
  assert.equal((await api.base({ productId: 'nada' })).video, null);
  assert.equal(ml.length, 0);
});

test('descrição dos publicados: o que o ML já tem (video_id/clips) e o vídeo do MdV para a Parte B; só GET', async () => {
  const calls = [];
  const request = async (r, op = {}) => {
    calls.push({ r, m: op.method || 'GET', body: op.body });
    if (/\/marketplace\/items\/MLB1001\/clips/.test(r)) throw Object.assign(new Error('403'), { remoteStatus: 403 });
    if (r === '/item/MLB1001/performance') return { buckets: [{ variables: [{ key: 'UP_SHORTS', calculated_at: '2026-12-07T10:00:00Z', rules: [{ key: 'UP_HAS_SHORTS', status: 'PENDING' }] }] }] };
    if (r.startsWith('/items/MLB1001/description')) return { plain_text: 'Cabo bom.' };
    if (r.startsWith('/items/MLB1001')) return { id: 'MLB1001', title: 'Cabo USB-A para USB-C 1 m', seller_id: 1, category_id: 'MLB1', sold_quantity: 3, status: 'active', seller_custom_field: 'CCRG6100', attributes: [], sale_terms: [], video_id: null };
    if (r === '/categories/MLB1') return { id: 'MLB1', name: 'Cabos', path_from_root: [{ name: 'Cabos' }] };
    throw new Error(`rota inesperada ${r}`);
  };
  const pool = fakePool(); const q0 = pool.query;
  pool.query = async (sql, params = []) => {
    if (/mercado_livre_settings/.test(sql)) return [[{ user_id: '1' }]];
    if (/FROM categories/.test(sql)) return [[]];
    if (/FROM units/.test(sql)) return [[]];
    if (/FROM mercado_livre_products/.test(sql)) return [[{ product_id: 'cabo', item_id: 'MLB1001', seller_sku: 'CCRG6100' }]];
    if (/warranty_days/.test(sql)) return [[]];
    if (/FROM products p WHERE p\.(id|sku) IN/.test(sql)) return [[{ id: 'cabo', sku: 'CCRG6100', name: 'Cabo', category_id: 'x', specs: '{}' }]];
    if (/SELECT id, sku, video_url, parent_id, is_combo FROM products WHERE id = \?/.test(sql)) return [[PROD[params[0]]]];
    return q0(sql, params);
  };
  const api = createAgentMlDescricao({ pool, request, now: () => 1, espera: async () => {}, espacoMs: 0, headVideo: async () => false });
  const d = await api.descricao({ itemId: 'MLB1001' });
  assert.deepEqual(d.video, { ml: { videoId: null, clips: { acesso: false, status: 403 }, nota: { estado: 'nao-tem', calculadoEm: Date.parse('2026-12-07T10:00:00Z') } }, mdv: { url: V('CCRG6100'), sku: 'CCRG6100', origem: 'produto' } });
  assert.ok(calls.every((c) => c.m === 'GET' && !c.body), 'só GET, sem corpo');
});

test('código: o módulo de vídeo não envia nada ao ML (sem POST/PUT/DELETE, sem upload)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../services/agentMercadoLivreVideo.cjs'), 'utf8');
  assert.doesNotMatch(src, /method\s*:\s*['"](POST|PUT|DELETE|PATCH)['"]/i);
  assert.doesNotMatch(src, /clips\/upload|multipart|FormData/i);
  assert.doesNotMatch(src, /UPDATE\s|INSERT\s|DELETE\s+FROM/i);
});
