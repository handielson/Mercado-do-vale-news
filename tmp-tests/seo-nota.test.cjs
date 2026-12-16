'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { passoSeo } = require('../services/entradaConferenciaServer.cjs');

test('passo de SEO: 85+ ok com a nota; abaixo = a Rafa reescreve (azul); sem nota ou inativo = sem passo', () => {
  assert.strictEqual(passoSeo(null), null);
  assert.strictEqual(passoSeo({ nota: 50, problemas: [] }, false), null);
  const ok = passoSeo({ nota: 92, problemas: ['img-sem-alt'] });
  assert.strictEqual(ok.estado, 'ok'); assert.strictEqual(ok.nota, 92); assert.match(ok.det, /foto sem texto alternativo/);
  const baixa = passoSeo({ nota: 65, problemas: ['titulo-repetido', 'descricao-repetida'] });
  assert.strictEqual(baixa.estado, 'fazendo'); assert.match(baixa.det, /Rafa/); assert.match(baixa.log, /título igual/);
});
test('card mostra o selo SEO com a cor da nota e a rota recebe as notas', () => {
  const card = fs.readFileSync('components/products/ProductCard.tsx', 'utf8');
  assert.strictEqual((card.match(/SEO \{notaSeo\}/g) || []).length, 2);
  assert.match(fs.readFileSync('services/produtoStatus.ts', 'utf8'), /export function corNotaSeo/);
  assert.match(fs.readFileSync('services/entradaConferenciaServer.cjs', 'utf8'), /'\/agent\/monitor\/seo\/notas'/);
});

test('situacao-equipe-v1: o card diz por que não postou e o vídeo fica azul (a Vivi faz)', () => {
  const { createEntradaConferencia } = require('../services/entradaConferenciaServer.cjs');
  const api = createEntradaConferencia({ pool: { query: async () => [[]] }, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} } });
  const p = { id: 'p1', sku: 'LEY-28', status: 'active', bling_id: 1, price_cost: 435, stock_quantity: 6, images: '["https://api/x/1.png","https://api/x/2.png"]', description: 'x'.repeat(300) };
  const r = api.passosDoProduto(p, { lojas: { M: true }, equipe: { shopee: { estado: 'erro', det: 'a publicação da #843 deu erro (a API respondeu 502); a equipe tenta de novo' }, tiktok: { estado: 'aviso', det: 'fora: Anatel' } } });
  const de = (id) => r.passos.find((x) => x.id === id);
  assert.strictEqual(de('shopee_g').estado, 'erro'); assert.match(de('shopee_g').det, /#843/);
  assert.match(de('ml').det, /ainda não chegou a vez/);
  assert.strictEqual(de('tiktok').det, 'fora: Anatel');
  assert.strictEqual(de('video').estado, 'fazendo'); assert.match(de('video').det, /Vivi da Vitrine monta/);
  const s = api.passosDoProduto({ ...p, images: '["https://api/x/bling-1.png"]' }, {});
  assert.strictEqual(s.passos.find((x) => x.id === 'video').estado, 'aviso');
  const card = fs.readFileSync('components/products/ProductCard.tsx', 'utf8');
  assert.match(card, /statusPassos\.some\(x => x\.id === 'tiktok'\) && !isTikTokSynced/);
});
