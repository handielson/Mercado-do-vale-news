'use strict';
const test = require('node:test');
const assert = require('node:assert');
const t = require('../services/agentTikTokDraft.cjs');
const dep = require('../scripts/deploy-agent-tiktok.cjs');

test('motivos de reprovação viram texto', () => {
  const m = t.motivosReprovacao({ audit_failed_reasons: [{ position: 'title', reasons: ['Contém marca'], suggestions: ['Tire a marca'] }] });
  assert.deepStrictEqual(m, ['title: Contém marca', 'sugestão: Tire a marca']);
  assert.deepStrictEqual(t.motivosReprovacao({}), []);
});
test('atributos e escolhas', () => {
  const a = t.atributosDaCategoria([{ id: '1', name: 'Material', is_required: true, values: [{ id: '10', name: 'Silicone' }] }, { id: '2', name: 'Modelo', values: [] }, { id: '3', name: 'Cor', type: 'SALES_PROPERTY' }]);
  assert.strictEqual(a.length, 2);
  const e = t.escolhasParaApi(a, { 1: 'silicone', 2: 'iPhone 15', 9: 'x' });
  assert.deepStrictEqual(e.lista, [{ id: '1', value_id: '10', value_name: 'Silicone' }, { id: '2', value_name: 'iPhone 15' }]);
  assert.deepStrictEqual(t.escolhasParaApi(a, { 1: 'Couro' }).invalidos, ['Material']);
});
test('situação do vínculo', () => {
  assert.strictEqual(t.situacaoDoVinculo(null), 'novo');
  assert.strictEqual(t.situacaoDoVinculo({ tiktok_product_id: '1', status: 'DRAFT' }), 'rascunho');
  assert.strictEqual(t.situacaoDoVinculo({ tiktok_product_id: '1', status: 'FAILED' }), 'reprovado');
  assert.strictEqual(t.situacaoDoVinculo({ tiktok_product_id: '1', status: 'ACTIVATE' }), '');
  assert.strictEqual(t.situacaoDoVinculo({ tiktok_product_id: '1', status: 'PENDING' }), '');
});
test('publicar exige aprovação e título', async () => {
  const pool = { query: async () => [[]] };
  const ag = t.createAgentTikTok({ pool, tiktok: async () => ({}), armazens: async () => [], listagem: (x) => x, comAtributos: async (x) => x });
  await assert.rejects(ag.publicar({ productId: 'a', titulo: 'x'.repeat(30), categoriaId: '123' }), /aprovação/);
  await assert.rejects(ag.publicar({ productId: 'a', titulo: 'curto', categoriaId: '123', aprovacao: { por: 'x', em: '2026' } }), /Título/);
});
test('deploy: bloco entra uma vez antes da âncora', () => {
  const src = ['async function callTikTokShopOpenApiVps', 'async function loadTikTokShopOAuthSettingsVps', 'async function loadTikTokShopWarehousesVps', 'function buildTikTokShopListingPayloadVps',
    'async function applyTikTokShopAutomaticAttributesVps', 'async function syncMarketplaceStockAfterLocalMutationVps', 'botMonitorApiVps', "'/api/tiktok-shop/products/drafts'", 'const insumosEnvioVps = {}', dep.ANCHOR].join('\n');
  const out = dep.patch(src);
  assert.ok(out.indexOf(dep.MARK) < out.indexOf(dep.ANCHOR)); assert.ok(out.includes('insumos: insumosEnvioVps,'));
  assert.strictEqual(dep.patch(out), out);
  assert.throws(() => dep.patch('nada'), /âncora/);
});
// tiktok-fila-inteira-v1 (27/12/2026, dono: "aumente o numero de postagens"): com teto de 100 itens, os travados (Anatel, sem margem)
// ocupavam o começo da lista e a equipe nunca via os produtos liberados que vinham depois.
test('candidatos: a fila inteira chega na equipe, não só os 100 primeiros', async () => {
  const rows = Array.from({ length: 700 }, (_, i) => ({ id: `p${i}`, sku: `SKU${String(i).padStart(4, '0')}`, name: `Cabo de teste ${i}`, status: 'active', price_retail: 3000, price_cost: 500,
    stock_quantity: 5, images: '["https://exemplo.com/a.jpg"]', specs: '{}', weight_kg: 0.1, dimensions: '{"height":2,"width":10,"depth":10}', is_parent: 0, is_combo: 0 }));
  const pool = { query: async (sql) => [/FROM products p WHERE p\.status = 'active'/.test(sql) ? rows : []] };
  const ag = t.createAgentTikTok({ pool, tiktok: async () => ({}), armazens: async () => [], listagem: (x) => x, comAtributos: async (x) => x });
  assert.strictEqual((await ag.candidatos({ limite: 2000 })).length, 700);
  assert.strictEqual((await ag.candidatos({ limite: 30 })).length, 30);
  assert.strictEqual((await ag.candidatos({})).length, 20);
});
