// Pedido online de celular: ao Concluir, o IMEI sai de reservado/disponível para vendido, com uma única baixa e um único alerta.
// Tudo em memória: orderService e units são os arquivos reais; banco, Bling, Telegram e cashback são simulados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const tick = (ms = 1) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = () => tick(120);

function loadTs(file, stubs) {
  const code = ts.transpileModule(read(file), { compilerOptions: { module: 'CommonJS', target: 'ES2020', esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  const localRequire = (name) => {
    if (!(name in stubs)) throw new Error(`import sem simulação em ${file}: ${name}`);
    return stubs[name];
  };
  vm.runInNewContext(code, { module, exports: module.exports, require: localRequire, console: { log() {}, warn() {}, error() {} }, setTimeout, Date, crypto: globalThis.crypto, encodeURIComponent });
  return module.exports;
}

function cenario({ order = {}, units = 2, quantity = 1, unitDelay = 1, reserva = true } = {}) {
  const db = {
    order: { id: 'pedido-ficticio', status: 'pending', payment_status: 'pending', payment_method: 'pix', delivery_type: 'pickup', customer_id: 'c1', customer_name: 'Teste', subtotal: 1000, discount: 0, total: 1000, ...order },
    items: [{ id: 'i1', order_id: 'pedido-ficticio', product_id: 'celular', product_name: 'Aparelho fictício', quantity, unit_price: 1000, subtotal: 1000 * quantity }],
    units: Array.from({ length: units }, (_, i) => ({ id: `u${i + 1}`, product_id: 'celular', imei_1: `FICTICIO-${i + 1}`, status: 'available', order_id: null, sale_id: null })),
    consumed: !reserva,
    failUnitsByOrder: false,
  };
  const n = { baixa: 0, telegram: 0, bling: 0, moedas: 0 };
  const vpsClient = {
    get: async (url) => { await tick(); return { rows: url.includes('/order_items') ? db.items.map((r) => ({ ...r })) : [{ ...db.order }] }; },
    patch: async (_url, patch) => { await tick(); Object.assign(db.order, JSON.parse(JSON.stringify(patch))); return { ...db.order }; },
  };
  const vpsApiService = {
    invalidateProductCache() {},
    getProductsByIds: async () => [],
    getUnitsByOrder: async (id) => { await tick(unitDelay); return db.failUnitsByOrder ? null : db.units.filter((u) => u.order_id === id).map((u) => ({ ...u })); },
    getUnitsByProduct: async (id, status) => { await tick(unitDelay); return db.units.filter((u) => u.product_id === id && (!status || u.status === status)).map((u) => ({ ...u })); },
    // Mesma trava do PUT /units/:id no vps_server.js: "sold" com pedido exige available/reserved; sem pedido exige available.
    updateUnit: async (id, data) => {
      await tick(unitDelay);
      const unit = db.units.find((u) => u.id === id);
      const allowed = data.order_id ? ['available', 'reserved'] : ['available'];
      if (data.status === 'sold' && !allowed.includes(unit.status)) return null;
      Object.assign(unit, data);
      return { ...unit };
    },
  };
  const fieldStandards = { UnitStatus: { AVAILABLE: 'available', RESERVED: 'reserved', SOLD: 'sold', RMA: 'rma' } };
  const base = { './vpsClient': { vpsClient }, './vpsApiService': { vpsApiService }, './companyContext': { getCompanyId: async () => 'empresa' }, '../utils/field-standards': fieldStandards };
  const { unitService } = loadTs('services/units.ts', base);
  const api = loadTs('services/orderService.ts', {
    ...base,
    './units': { unitService },
    './telegramBot': { telegramBotService: { notifyOnlineOrderPaid() { n.telegram += 1; } } },
    './cashbackService': { confirmPendingCoins: async () => { n.moedas += 1; }, cancelPendingCoins: async () => {}, cancelReferralReward: async () => {}, processReferralReward: async () => ({ success: true }) },
    './stockLocationService': { stockLocationService: {
      consumeOrderStockReservations: async () => { await tick(); if (db.consumed) return []; db.consumed = true; n.baixa += 1; return [{ product_id: 'celular' }]; },
      decrementStockByPriority: async () => { n.baixa += 1; },
    } },
    './blingService': { syncStockToBling: async () => { n.bling += 1; } },
    './vpsAuthService': { requestAuthJson: async () => ({}), vpsAuthService: { getStoredToken: () => '' } },
    '../utils/saleCalculations': { formatCurrency: String },
    '../utils/referenceNumber': { formatReferenceNumber: String },
  });
  const doPedido = () => db.units.filter((u) => u.order_id === db.order.id);
  return { db, n, api, doPedido, resumo: () => ({ status: db.order.status, imeis: doPedido().map((u) => u.status), ...n }) };
}

const ID = 'pedido-ficticio';
const UMA_VEZ = { baixa: 1, telegram: 1, bling: 1, moedas: 1 };

test('Pago → Concluído → Concluído: uma baixa, um alerta e IMEI vendido', async (t) => {
  const s = cenario();
  await s.api.updateOrderStatus(ID, 'paid'); await settle();
  assert.deepEqual(s.doPedido().map((u) => u.status), ['reserved']);
  await s.api.completeOnDeliveryOrder(ID); await settle();
  t.diagnostic(JSON.stringify(s.resumo()));
  await s.api.completeOnDeliveryOrder(ID); await settle();
  t.diagnostic(JSON.stringify(s.resumo()));
  assert.deepEqual(s.resumo(), { status: 'completed', imeis: ['sold'], ...UMA_VEZ });
});

test('Pagamento na entrega: Pendente → Concluído → Concluído', async (t) => {
  const s = cenario({ order: { payment_method: 'on_delivery' } });
  await s.api.completeOnDeliveryOrder(ID); await settle();
  await s.api.completeOnDeliveryOrder(ID); await settle();
  t.diagnostic(JSON.stringify(s.resumo()));
  assert.deepEqual(s.resumo(), { status: 'completed', imeis: ['sold'], ...UMA_VEZ });
});

test('Pago pelo Mercado Pago no servidor (sem IMEI ligado) → Concluído vende um IMEI, sem nova baixa nem alerta', async (t) => {
  // Estado que handleMercadoPagoWebhookVps deixa: confirmed/paid, reserva numérica já consumida, nenhum aparelho ligado.
  const s = cenario({ order: { status: 'confirmed', payment_status: 'paid' }, reserva: false });
  await s.api.completeOnDeliveryOrder(ID); await settle();
  t.diagnostic(JSON.stringify(s.resumo()));
  assert.deepEqual(s.resumo(), { status: 'completed', imeis: ['sold'], baixa: 0, telegram: 0, bling: 0, moedas: 0 });
});

test('Concluído logo depois de Pago, com a rede lenta, não duplica nem deixa IMEI reservado', async (t) => {
  const s = cenario({ unitDelay: 15 });
  await s.api.updateOrderStatus(ID, 'paid');
  await s.api.completeOnDeliveryOrder(ID); await settle();
  t.diagnostic(JSON.stringify(s.resumo()));
  assert.deepEqual(s.resumo(), { status: 'completed', imeis: ['sold'], ...UMA_VEZ });
});

test('Dois aparelhos no pedido, um já reservado: completa só o que falta', async () => {
  const s = cenario({ order: { status: 'paid', payment_status: 'paid' }, quantity: 2, units: 3, reserva: false });
  Object.assign(s.db.units[1], { status: 'reserved', order_id: ID });
  await s.api.completeOnDeliveryOrder(ID); await settle();
  assert.deepEqual(s.db.units.map((u) => u.status), ['sold', 'sold', 'available']);
});

test('Pedido já concluído sem IMEI não puxa aparelho novo do estoque', async () => {
  const s = cenario({ order: { status: 'completed', payment_status: 'paid' }, reserva: false });
  await s.api.completeOnDeliveryOrder(ID); await settle();
  assert.deepEqual(s.db.units.map((u) => u.status), ['available', 'available']);
});

test('Falha ao consultar os IMEIs do pedido não reserva um segundo aparelho', async () => {
  const s = cenario();
  await s.api.updateOrderStatus(ID, 'paid'); await settle();
  s.db.failUnitsByOrder = true;
  await s.api.completeOnDeliveryOrder(ID); await settle();
  assert.deepEqual(s.db.units.map((u) => u.status), ['reserved', 'available']);
});

for (const passos of [['preparing'], ['preparing', 'shipped'], ['shipped', 'delivered']]) {
  test('Pagamento na entrega passando por ' + passos.join(' → ') + ': a baixa sai no Concluído, uma vez', async () => {
    const s = cenario({ order: { payment_method: 'on_delivery' } });
    for (const p of passos) await s.api.updateOrderStatus(ID, p);
    await settle();
    assert.equal(s.n.baixa, 0);
    await s.api.completeOnDeliveryOrder(ID); await settle();
    await s.api.completeOnDeliveryOrder(ID); await settle();
    assert.deepEqual(s.resumo(), { status: 'completed', imeis: ['sold'], ...UMA_VEZ });
  });
}

test('Pagamento na entrega: Em Separação → Pago → Enviado → Concluído baixa uma vez', async () => {
  const s = cenario({ order: { payment_method: 'on_delivery' } });
  for (const p of ['preparing', 'paid', 'shipped']) await s.api.updateOrderStatus(ID, p);
  await settle();
  await s.api.completeOnDeliveryOrder(ID); await settle();
  assert.deepEqual(s.resumo(), { status: 'completed', imeis: ['sold'], ...UMA_VEZ });
});

function banco({ order, itens, units }) {
  const log = [];
  const query = async (sql, a = []) => {
    log.push(sql.split(' ')[0]);
    if (/FROM orders/.test(sql)) return [[order].filter(Boolean)];
    if (/FROM order_items/.test(sql)) return [itens];
    if (/COUNT\(\*\)/.test(sql)) return [[{ n: units.filter((u) => u.order_id === a[0] && u.product_id === a[1] && u.status !== 'available').length }]];
    if (/^SELECT id FROM units/.test(sql)) return [units.filter((u) => u.product_id === a[0] && u.status === 'available').slice(0, a[1])];
    if (/^UPDATE units/.test(sql)) { const u = units.find((x) => x.id === a[1]); if (u.status !== 'available') return [{ affectedRows: 0 }]; Object.assign(u, { status: 'reserved', order_id: a[0] }); return [{ affectedRows: 1 }]; }
    return [{}];
  };
  return { log, units, pool: { getConnection: async () => ({ query, beginTransaction: async () => {}, commit: async () => log.push('commit'), rollback: async () => log.push('rollback'), release: () => log.push('release') }) } };
}
const { reserveOrderUnits } = require('../services/orderUnitReservation.cjs');
const livres = () => [1, 2, 3].map((i) => ({ id: 'u' + i, product_id: 'cel', status: 'available', order_id: null }));

test('servidor: pagamento do Mercado Pago separa o IMEI uma vez, mesmo com aviso repetido', async () => {
  const b = banco({ order: { id: ID, status: 'confirmed', payment_status: 'paid' }, itens: [{ product_id: 'cel', quantity: '2' }, { product_id: 'capa', quantity: '1' }], units: livres() });
  assert.deepEqual(await reserveOrderUnits(b.pool, ID), ['cel']);
  assert.deepEqual(await reserveOrderUnits(b.pool, ID), []);
  assert.deepEqual(b.units.map((u) => u.status), ['reserved', 'reserved', 'available']);
  assert.equal(b.log.filter((x) => x === 'release').length, 2);
});
test('servidor: pedido não pago, cancelado ou concluído não separa aparelho', async () => {
  for (const order of [null, { status: 'pending', payment_status: 'pending' }, { status: 'cancelled', payment_status: 'paid' }, { status: 'completed', payment_status: 'paid' }]) {
    const b = banco({ order, itens: [{ product_id: 'cel', quantity: 1 }], units: livres() });
    assert.deepEqual(await reserveOrderUnits(b.pool, ID), []);
    assert.ok(b.units.every((u) => u.status === 'available'));
  }
});
test('servidor: webhook e cartão aprovado chamam a separação', () => {
  const src = read('vps_server.js');
  assert.equal(src.split('await reserveOrderUnitsVps(order.id);').length - 1, 2);
  const { patch } = require('../scripts/deploy-pedido-imei.cjs');
  assert.equal(patch(src), src);
});
