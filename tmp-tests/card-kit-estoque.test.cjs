'use strict';
// card-kit-estoque-v1 (dono 16/12/2026, LEY-28K3: "que erro é esse se o produto foi criado e postado, o erro está só no kit?"):
// o kit não tem estoque próprio no MdV; o card conta os kits que dá para montar com o estoque do componente.
process.env.MDV_TESTE = '1';
const test = require('node:test');
const assert = require('node:assert');
const { createEntradaConferencia } = require('../services/entradaConferenciaServer.cjs');
test('kit com estoque 0 no MdV e 6 avulsas (kit de 3) = 2 kits: não aparece "sem estoque"', async () => {
  const kit = { id: 'k1', sku: 'LEY-28K3', name: 'Kit 3 Mouse', status: 'active', bling_id: '1', price_cost: 1305, stock_quantity: 0, images: '[]', image_url: 'https://x/1.png', video_url: 'https://x/v.mp4', description: 'x'.repeat(300), is_parent: 0, parent_id: null };
  const pool = { query: async (sql) => {
    if (/FROM products WHERE id IN/.test(sql)) return [[kit]];
    if (/FROM product_combos pc JOIN products ch/.test(sql)) return [[{ kit: 'k1', qtd: 3, est: 6 }]];
    return [[]];
  } };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, pausaMs: 0, fetchFn: async () => ({ ok: false, json: async () => ({}) }) });
  const r = await api.statusProdutos({ ids: ['k1'] });
  const txt = JSON.stringify(r.itens.k1);
  assert.ok(!/sem estoque/.test(txt), txt);
});
