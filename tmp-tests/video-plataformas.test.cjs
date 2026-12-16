'use strict';
// video-plataformas-v1: vídeo em cada plataforma na janela de progresso; o ML traz o link para postar o clip.
process.env.MDV_TESTE = '1';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { createEntradaConferencia } = require('../services/entradaConferenciaServer.cjs');

function montar({ sp = [], ml = [], tk = [], video = 'https://cdn/x.mp4', respostas = {} } = {}) {
  const pool = { query: async (sql) => {
    if (/FROM products WHERE id = \? OR parent_id/.test(sql)) return [[{ id: 'p1', video_url: video, marketing_video_url: null }]];
    if (/FROM shopee_products/.test(sql)) return [sp];
    if (/FROM mercado_livre_products/.test(sql)) return [ml];
    if (/FROM tiktok_shop_products/.test(sql)) return [tk];
    return [[]];
  } };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {}, warn() {} } });
  const urls = [];
  const fastify = { post() {}, get() {}, inject: async ({ url, headers }) => {
    urls.push(url); assert.ok('x-agent-key' in headers);
    const k = Object.keys(respostas).find((p) => url.startsWith(p));
    return k ? { statusCode: 200, body: JSON.stringify(respostas[k]) } : { statusCode: 500, body: '{}' };
  } };
  api.register(fastify, {});
  return { api, urls };
}

test('Shopee M com vídeo, G sem; ML sem clip traz o link de postar e o de baixar; TikTok sem anúncio', async () => {
  const { api, urls } = montar({
    sp: [{ connection_id: 'primary', shopee_item_id: 111 }, { connection_id: '9e06', shopee_item_id: 222 }],
    ml: [{ item_id: 'MLB123456' }],
    respostas: { '/agent/monitor/shopee/videos': { itens: { 'primary:111': true, '9e06:222': false } }, '/agent/monitor/ml/clip': { estado: 'nao-tem' } },
  });
  const { video } = await api.videosPlataformas({ productId: 'p1' });
  assert.equal(video.shopee_m.estado, 'ok');
  assert.equal(video.shopee_g.estado, 'aviso'); assert.match(video.shopee_g.det, /ainda não foi para este anúncio/);
  assert.equal(video.ml.estado, 'aviso');
  assert.deepEqual(video.ml.links.map((l) => l.url), ['https://vendedores.mercadolivre.com.br/video/creator/upload?item_id=MLB123456', 'https://cdn/x.mp4']);
  assert.match(video.tiktok.det, /só as fotos/);
  assert.ok(urls.some((u) => u.includes('primary%3A111%2C9e06%3A222')));
});

test('ML recusado = erro com o motivo; ML com clip = ok; sem anúncio = depois que sair; falha de leitura = conferindo', async () => {
  let r = await montar({ ml: [{ item_id: 'MLB9' }], respostas: { '/agent/monitor/ml/clip': { estado: 'recusado', motivo: 'tem texto em outro idioma' } } }).api.videosPlataformas({ productId: 'p1' });
  assert.equal(r.video.ml.estado, 'erro'); assert.match(r.video.ml.det, /outro idioma/); assert.match(r.video.ml.links[0].url, /item_id=MLB9$/);
  r = await montar({ ml: [{ item_id: 'MLB9' }], respostas: { '/agent/monitor/ml/clip': { estado: 'tem' } } }).api.videosPlataformas({ productId: 'p1' });
  assert.equal(r.video.ml.estado, 'ok'); assert.equal(r.video.ml.links, undefined);
  r = await montar({}).api.videosPlataformas({ productId: 'p1' });
  assert.match(r.video.ml.det, /depois que o anúncio sair/); assert.match(r.video.shopee_m.det, /vai junto/);
  r = await montar({ sp: [{ connection_id: 'primary', shopee_item_id: 5 }], tk: [{ tiktok_product_id: '1729999' }] }).api.videosPlataformas({ productId: 'p1' });
  assert.match(r.video.shopee_m.det, /não consegui conferir/); assert.match(r.video.tiktok.det, /não consegui conferir/);
});

test('rotas novas da equipe e a janela mostram o vídeo de cada plataforma', () => {
  assert.match(fs.readFileSync('services/agentShopeeDraft.cjs', 'utf8'), /fastify\.get\('\/agent\/monitor\/shopee\/videos'/);
  assert.match(fs.readFileSync('services/agentTikTokDraft.cjs', 'utf8'), /fastify\.get\('\/agent\/monitor\/tiktok\/videos'/);
  const modal = fs.readFileSync('components/products/ProdutoStatusModal.tsx', 'utf8');
  assert.match(modal, /produtoStatusService\.videos\(productId\)/); assert.match(modal, /🎬 vídeo:/);
});

test('Shopee: videosDosItens lê video_info em lote e guarda', async () => {
  const { createAgentShopee } = require('../services/agentShopeeDraft.cjs');
  let chamadas = 0;
  const a = createAgentShopee({ pool: { query: async () => [[]] }, logger: { error() {} }, shopee: async (conta, m, cam, d) => { chamadas++; assert.equal(cam, '/api/v2/product/get_item_base_info');
    return { response: { item_list: String(d.item_id_list).split(',').map((id) => ({ item_id: Number(id), video_info: id === '111' ? [{ video_url: 'v' }] : [] })) } }; } });
  const r = await a.videosDosItens({ itens: 'primary:111,primary:112,xx' });
  assert.deepEqual(r.itens, { 'primary:111': true, 'primary:112': false });
  await a.videosDosItens({ itens: 'primary:111' }); assert.equal(chamadas, 1);
});
