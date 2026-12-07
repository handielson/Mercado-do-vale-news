'use strict';
// entry-family-sku-v1 (07/12/2026, pedido do dono): variação nova criada pela Entrada sem SKU segue o padrão da família,
// com o mesmo gerador da tela da família (services/familySkuPattern.mjs). Caso real: Poco C85 Verde 6/128 entrou pela
// Entrada como "MODELO-8A498590F5E90FE3BA8A-01" / "Poco C85 - MODELO-…-01"; o certo é PC856128V / "Poco C85 - Verde / 6GB / 128GB - PC856128V".
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCatalogEntry } = require('../services/catalogEntryServer.cjs');
const { fakeDb } = require('./helpers/catalogEntryFakeDb.cjs');

const IMEI = '863715061138763';
const PRICES = { price_retail: 94900, price_reseller: 89900, price_wholesale: 84900 };
const parent = { id: 'P', name: 'Poco C85', sku: 'MODELO-8A498590F5E90FE3BA8A', model_id: 'm1', company_id: 'c', parent_id: null, is_parent: 1,
  price_retail: 0, price_reseller: 0, price_wholesale: 0, stock_quantity: 0, specs: '{}' };
const child = (id, sku, color, ram, storage, prices = PRICES, status = 'active') => ({ id, name: 'Poco C85', sku, model_id: 'm1', company_id: 'c',
  parent_id: 'P', is_parent: 0, status, ...prices, stock_quantity: 0, specs: JSON.stringify({ ram, storage, version: 'Global', color }) });
const C85 = [
  parent,
  child('a', 'PC858256R', 'Roxo', '8GB', '256GB', { price_retail: 114000, price_reseller: 109000, price_wholesale: 104000 }),
  child('b', 'PC858256V', 'Verde', '8GB', '256GB', { price_retail: 114000, price_reseller: 109000, price_wholesale: 104000 }),
  child('c', 'PC856128P', 'Preto', '6GB', '128GB'),
  child('d', 'PC856128R', 'Roxo', '6GB', '128GB'),
];
const item = (color, ram = '6GB', storage = '128GB') => ({ source: 'manual', model_id: 'm1', configuration: { ram, storage }, color,
  identity: { imei1: IMEI }, quantity: 1, cost_cents: 70000, location_id: 'L1' });

function c85Db(products) {
  const db = fakeDb({ products });
  db.state.models.find(m => m.id === 'm1').name = 'Poco C85';
  return db;
}

async function commit(db, items) {
  const preview = await runCatalogEntry(db.pool, items, { commit: false, deps: db.deps });
  assert.equal(preview.ok, true, JSON.stringify(preview.plan));
  const result = await runCatalogEntry(db.pool, items, { commit: true, expectedHash: preview.hash, deps: db.deps });
  assert.equal(result.ok, true, JSON.stringify(result.plan));
  return result;
}

test('caso do dono: Verde 6/128 pela Entrada sai PC856128V com nome de cor e memória', async () => {
  const db = c85Db(structuredClone(C85));
  const r = await commit(db, [item('Verde')]);
  assert.equal(r.plan[0].variation, 'new');
  assert.equal(r.plan[0].sku, 'PC856128V');
  const created = db.state.products.find(p => p.sku === 'PC856128V');
  assert.ok(created, 'variação criada');
  assert.equal(created.name, 'Poco C85 - Verde / 6GB / 128GB - PC856128V');
  assert.equal(created.parent_id, 'P');
  assert.match(created.slug, /pc856128v$/);
  assert.ok(!db.state.products.some(p => /^MODELO-.*-\d+$/.test(p.sku)), 'nada de MODELO-…-NN');
});

test('SKU do padrão já usado fora da família: volta ao automático do pai', async () => {
  const outro = { ...child('x', 'PC856128V', 'Verde', '6GB', '128GB'), model_id: 'outro', parent_id: null };
  const db = c85Db([...structuredClone(C85), outro]);
  const r = await commit(db, [item('Verde')]);
  assert.equal(r.plan[0].sku, 'MODELO-8A498590F5E90FE3BA8A-01');
});

test('cor sem letra conhecida na família: automático do pai, como antes', async () => {
  const db = c85Db(structuredClone(C85));
  const r = await commit(db, [item('Azul')]);
  assert.equal(r.plan[0].sku, 'MODELO-8A498590F5E90FE3BA8A-01');
});

test('varredura: o que conta como SKU automático e o padrão do Redmi 17 4G', async () => {
  const P = await import('../services/familySkuPattern.mjs');
  assert.equal(P.isAutomaticFamilySku('MODELO-8A498590F5E90FE3BA8A-01', 'MODELO-8A498590F5E90FE3BA8A'), true);
  assert.equal(P.isAutomaticFamilySku('POCO0002-03', 'POCO0002'), true);
  assert.equal(P.isAutomaticFamilySku('PC856128V', 'MODELO-8A498590F5E90FE3BA8A'), false);
  assert.equal(P.isAutomaticFamilySku('25078PC3EG', 'MODELO-8A498590F5E90FE3BA8A'), false);
  const redmi = [['R17G44128V', 'Verde'], ['R17G44128A', 'Azul'], ['R17G44128R', 'Roxo']].map(([sku, color], i) =>
    ({ id: String(i), sku, specs: { color, ram: '4GB', storage: '128GB' } }));
  assert.equal(P.suggestFamilyPatternSku(redmi, { color: 'Roxo', ram: '6GB', storage: '256GB' }), 'R17G46256R');
  assert.equal(P.suggestFamilyPatternSku(redmi, { color: 'Preto', ram: '6GB', storage: '256GB' }), '');
  assert.equal(P.familyVariationName('Poco C85', { color: 'Verde', ram: '6GB', storage: '128GB' }, 'PC856128V'), 'Poco C85 - Verde / 6GB / 128GB - PC856128V');
});
