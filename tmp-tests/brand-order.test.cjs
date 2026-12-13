const test = require('node:test');
const assert = require('node:assert/strict');
const { PADRAO, chaveMarca, posicaoMarca, validar, createBrandOrder } = require('../services/brandOrder.cjs');
const { buildPriceListGroups } = require('../services/phonePriceListServer.cjs');
const { patch } = require('../scripts/deploy-brand-order.cjs');

test('brand-order-v1: padrão com Samsung primeiro e o resto como era', () => {
  assert.deepEqual([...PADRAO], ['Samsung', 'Xiaomi', 'POCO', 'Apple', 'Motorola', 'Realme', 'Infinix']);
  assert.equal(chaveMarca('Xiaomi / Redmi'), 'xiaomi'); assert.equal(chaveMarca('Apple / iPhone'), 'apple'); assert.equal(chaveMarca('POCO'), 'poco');
  assert.equal(posicaoMarca(PADRAO, 'Samsung'), 0); assert.equal(posicaoMarca(PADRAO, 'Redmi'), 1); assert.equal(posicaoMarca(PADRAO, 'Oukitel'), Infinity);
  assert.deepEqual(validar([' Samsung', 'Galaxy', '', 'Xiaomi']), ['Samsung', 'Xiaomi'], 'repetida (Galaxy = Samsung) e vazia saem');
  assert.throws(() => validar([]), /vazia/);
});

test('brand-order-v1: grava e lê a lista (uma linha), com o padrão quando não tem', async () => {
  const qs = []; let linha = null;
  const pool = { query: async (sql, p) => { qs.push(sql); if (/^SELECT/.test(sql)) return [linha ? [linha] : []]; if (/^INSERT/.test(sql.trim())) linha = { marcas: p[0] }; return [[]]; } };
  const bo = createBrandOrder({ pool });
  assert.deepEqual(await bo.ler(), [...PADRAO]);
  assert.deepEqual(await bo.salvar(['Motorola', 'Samsung'], 'dono'), ['Motorola', 'Samsung']);
  assert.deepEqual(await bo.ler(), ['Motorola', 'Samsung']);
});

test('brand-order-v1: lista de preços agrupa pela ordem das marcas e, dentro, pelo preço', () => {
  const p = (id, name, brand, price) => ({ id, name, brand_name: brand, price_retail: price, stock_quantity: 1, status: 'active', category_name: 'Smartphones', specs: '{"ram":"4GB","armazenamento":"128GB"}' });
  const rows = [p('1', 'Redmi 15C', 'Xiaomi', 80000), p('2', 'Galaxy A17', 'Samsung', 120000), p('3', 'Galaxy A07', 'Samsung', 90000), p('4', 'Oukitel C1', 'Oukitel', 50000)];
  const sem = buildPriceListGroups(rows, null, null, 'none');
  const com = buildPriceListGroups(rows, null, null, 'none', [...PADRAO]);
  assert.equal(com.length, 4);
  {
    assert.deepEqual(com.map((g) => g.brand.toLowerCase()).filter((b, i, a) => a.indexOf(b) === i).slice(0, 2), ['samsung', 'xiaomi']);
    assert.equal(com[com.length - 1].brand.toLowerCase(), 'oukitel', 'marca fora da lista vai no fim');
    assert.notDeepEqual(sem.map((g) => g.id), com.map((g) => g.id));
  }
});

test('brand-order-v1: deploy pendura as rotas antes da Cora, 1 vez', () => {
  const src = 'x\nasync function requireSyncKeyOrAdmin(r){}\n// combos-auto-v1: Cora dos Combos\ny';
  const a = patch(src); assert.match(a, /brand-order-v1/); assert.equal(patch(a), a);
});
