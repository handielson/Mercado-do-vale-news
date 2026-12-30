'use strict';
// agent-ml-video-subir-v1 (07/12/2026): lista "🎬 Vídeos para subir no ML" do painel do CCE.
// Prova: todos os ativos (celular também), vídeo do cadastro, visitas e nota (clip) só para quem tem vídeo,
// ordem por vendidos e visitas, clip pela nota do anúncio (UP_SHORTS), espera curta da rota, e SÓ GET no ML (espião).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentMlDescricao } = require('../services/agentMercadoLivreDescricao.cjs');
const { clipPelaNota, videoNoMl } = require('../services/agentMercadoLivreVideo.cjs');

const SELLER = '416389239';
const ITENS = {
  MLB1001: { id: 'MLB1001', title: 'Cabo USB-C', seller_id: 416389239, sold_quantity: 10, seller_custom_field: 'CABO1', status: 'active', permalink: 'https://produto.mercadolivre.com.br/MLB-1001-cabo', thumbnail: 'http://http2.mlstatic.com/D_1.jpg' },
  MLB1002: { id: 'MLB1002', title: 'Redmi Note 14 256GB', seller_id: 416389239, sold_quantity: 50, seller_custom_field: 'RN14', status: 'active', permalink: 'https://produto.mercadolivre.com.br/MLB-1002', thumbnail: 'http://http2.mlstatic.com/D_2.jpg' },
  MLB1003: { id: 'MLB1003', title: 'Película', seller_id: 416389239, sold_quantity: 10, seller_custom_field: 'PEL1', status: 'active', permalink: 'javascript:alert(1)' },
  MLB1004: { id: 'MLB1004', title: 'Sem vídeo', seller_id: 416389239, sold_quantity: 99, seller_custom_field: 'SEMV', status: 'active' },
  MLB1009: { id: 'MLB1009', title: 'De outro', seller_id: 1, sold_quantity: 1, status: 'active' },
};
const perf = (status, rejeitado = false) => ({ calculated_at: '2026-12-07T10:00:00Z', buckets: [{ variables: [{ key: 'UP_SHORTS', status, calculated_at: '2026-12-07T10:00:00Z',
  rules: [{ key: 'UP_HAS_SHORTS', status }, ...(rejeitado ? [{ key: 'UP_SHORTS_REJECTED', status: 'PENDING', wordings: { title: 'Seu vídeo foi recusado' } }] : [])] }] }] });
function fakeMl() {
  const calls = [];
  const request = async (resource, options = {}) => {
    calls.push({ resource, method: options.method || 'GET', body: options.body });
    if (resource.startsWith(`/users/${SELLER}/items/search?`)) return { paging: { total: 5 }, results: Object.keys(ITENS) };
    if (resource.startsWith('/items?')) throw Object.assign(new Error('Mercado Livre API 410: Gone'), { remoteStatus: 410 }); // ml-um-por-um-v1: o ML desligou a consulta em lote
    const um = /^\/items\/(MLB\d+)\?/.exec(resource); if (um) return ITENS[um[1]];
    if (resource.startsWith('/visits/items?')) { const id = resource.split('ids=')[1]; assert.doesNotMatch(id, /,/); return { [id]: { MLB1001: 500, MLB1003: 20 }[id] ?? 0 }; }
    const m = /^\/item\/(MLB\d+)\/performance$/.exec(resource);
    if (m) { if (m[1] === 'MLB1001') return perf('PENDING'); if (m[1] === 'MLB1002') return perf('COMPLETED'); throw Object.assign(new Error('404'), { remoteStatus: 404 }); }
    throw new Error(`rota inesperada ${resource}`);
  };
  return { calls, request };
}
const PRODUTOS = [
  { id: 'p1', sku: 'CABO1', video_url: 'https://videos.mercadodovale.com.br/CABO1.mp4', parent_id: null, is_combo: 0 },
  { id: 'p2', sku: 'RN14', video_url: 'https://videos.mercadodovale.com.br/RN14.mp4', parent_id: null, is_combo: 0 },
  { id: 'p3', sku: 'PEL1', video_url: 'https://videos.mercadodovale.com.br/PEL1.mp4', parent_id: null, is_combo: 0 },
  { id: 'p4', sku: 'SEMV', video_url: null, parent_id: null, is_combo: 0 },
];
const fakePool = () => ({ query: async (sql, params = []) => {
  assert.doesNotMatch(sql, /SELECT \*/i, 'nunca SELECT *');
  if (/mercado_livre_settings/.test(sql)) return [[{ user_id: SELLER }]];
  if (/FROM mercado_livre_products/.test(sql)) return [[{ product_id: 'p2', item_id: 'MLB1002' }]];
  if (/FROM products WHERE (id|sku) IN/.test(sql)) return [PRODUTOS.filter((p) => params.includes(p.id) || params.includes(p.sku))];
  if (/company_settings/.test(sql)) return [[{}]];
  return [[]];
} });
const semEspera = { espera: async () => {}, espacoMs: 0, headVideo: async () => false };

test('clipPelaNota: COMPLETED = tem, PENDING = não tem, rejeitado = recusado, sem item = desconhecido', () => {
  assert.equal(clipPelaNota(perf('COMPLETED')).estado, 'tem');
  assert.equal(clipPelaNota(perf('PENDING')).estado, 'nao-tem');
  assert.equal(clipPelaNota(perf('COMPLETED', true)).estado, 'recusado');
  assert.equal(clipPelaNota({ buckets: [] }).estado, 'desconhecido');
  assert.equal(clipPelaNota(perf('COMPLETED')).calculadoEm, Date.parse('2026-12-07T10:00:00Z'));
});

test('videos: todos os ativos da conta, ordem por vendidos e visitas, clip só para quem tem vídeo, só GET', async () => {
  const ml = fakeMl();
  const api = createAgentMlDescricao({ pool: fakePool(), request: ml.request, now: () => 1000, ...semEspera });
  const out = await api.videos();
  assert.deepEqual(out.itens.map((x) => x.itemId), ['MLB1004', 'MLB1002', 'MLB1001', 'MLB1003'], 'vendidos, depois visitas (MLB1001 500 > MLB1003 20); MLB1009 é de outro');
  const by = Object.fromEntries(out.itens.map((x) => [x.itemId, x]));
  assert.equal(by.MLB1002.video.url, 'https://videos.mercadodovale.com.br/RN14.mp4', 'celular entra (vínculo)');
  assert.equal(by.MLB1002.clip.estado, 'tem');
  assert.equal(by.MLB1001.clip.estado, 'nao-tem');
  assert.equal(by.MLB1003.clip.estado, 'desconhecido');
  assert.equal(by.MLB1004.video, null); assert.equal(by.MLB1004.clip, null); assert.equal(by.MLB1004.visitas, null);
  assert.equal(by.MLB1001.thumbnail, 'https://http2.mlstatic.com/D_1.jpg', 'foto em https');
  assert.equal(by.MLB1003.permalink, 'https://produto.mercadolivre.com.br/MLB-1003', 'link estranho vira o link padrão');
  assert.equal(out.comVideo, 3);
  assert.ok(!ml.calls.some((c) => /visits|performance/.test(c.resource) && /MLB1004/.test(c.resource)), 'sem vídeo: nada de visita/nota');
  assert.ok(ml.calls.every((c) => c.method === 'GET' && !c.body), 'só GET, sem corpo');
  // 2ª chamada: cache de 6 h (nenhuma chamada nova ao ML)
  const n = ml.calls.length;
  await api.videos();
  assert.equal(ml.calls.length, n);
});

test('videos: 1ª montagem demorada responde {preparando} e depois entrega', async () => {
  const ml = fakeMl();
  let solta;
  const trava = new Promise((ok) => { solta = ok; });
  const request = async (r, o) => { await trava; return ml.request(r, o); };
  const api = createAgentMlDescricao({ pool: fakePool(), request, now: () => 1000, ...semEspera, esperaRotaMs: 10 });
  const r1 = await api.videos();
  assert.equal(r1.preparando, true);
  solta();
  await new Promise((ok) => setTimeout(ok, 50));
  const r2 = await api.videos();
  assert.equal(r2.itens.length, 4);
});

test('clip?itemId: lê a nota uma vez e guarda 30 min; itemId inválido = 400', async () => {
  const ml = fakeMl();
  let t = 0;
  const api = createAgentMlDescricao({ pool: fakePool(), request: ml.request, now: () => t, ...semEspera });
  assert.equal((await api.clip({ itemId: 'MLB1002' })).estado, 'tem');
  await api.clip({ itemId: 'MLB-1002' });
  assert.equal(ml.calls.filter((c) => c.resource === '/item/MLB1002/performance').length, 1);
  t = 31 * 60e3; await api.clip({ itemId: 'MLB1002' });
  assert.equal(ml.calls.filter((c) => c.resource === '/item/MLB1002/performance').length, 2);
  await assert.rejects(() => api.clip({ itemId: 'x' }), /itemId/);
  assert.ok(ml.calls.every((c) => c.method === 'GET'));
});

test('videoNoMl: clips 403 → usa a nota do anúncio (só GET)', async () => {
  const calls = [];
  const get = async (r) => { calls.push(r); if (/clips/.test(r)) throw Object.assign(new Error('403'), { remoteStatus: 403 }); return perf('COMPLETED'); };
  const v = await videoNoMl(get, 'MLB1002', null);
  assert.equal(v.clips.acesso, false);
  assert.equal(v.nota.estado, 'tem');
  assert.deepEqual(calls, ['/marketplace/items/MLB1002/clips', '/item/MLB1002/performance']);
});

test('videos: a nota (clip) vale para todos com vídeo, mesmo depois dos 400 primeiros (v1.2.999)', async () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../services/agentMercadoLivreDescricao.cjs'), 'utf8');
  assert.doesNotMatch(src, /comVideo\.slice\(0, MAX_VISITAS_VIDEOS\)/, 'o corte de 400 é só da visita');
  assert.match(src, /if \(k < MAX_VISITAS_VIDEOS\)/);
});
