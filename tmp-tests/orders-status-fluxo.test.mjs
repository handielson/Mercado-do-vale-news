// v1.2.1291: todo status que o site oferece tem que caber em orders.status, e "Pago" registra o pagamento.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const quoted = (s) => [...s.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
const sql = read('migrations/20261223_orders_status_fluxo.sql');
const coluna = quoted(sql.match(/enum\(([^)]*)\)/)[1]);

test('a coluna aceita todos os status do tipo e do painel, sem perder os antigos', () => {
  const tipo = quoted(read('types/order.ts').match(/export type OrderStatus =([\s\S]*?);/)[1]);
  const painel = [...read('pages/admin/orders/OnlineOrdersPage.tsx').match(/STATUS_LABELS[^{]*\{([\s\S]*?)\};/)[1].matchAll(/^\s*([a-z_]+):/gm)].map((m) => m[1]);
  for (const s of [...tipo, ...painel]) assert.ok(coluna.includes(s), `orders.status não aceita ${s}`);
  assert.deepEqual(coluna.slice(0, 6), ['pending', 'confirmed', 'preparing', 'shipped', 'delivered', 'cancelled'], 'a ordem antiga não muda');
});

function servico(order) {
  const src = read('services/orderService.ts');
  const corte = (de, ate) => src.slice(src.indexOf(de), src.indexOf(ate, src.indexOf(de)));
  const code = corte('function orderHadNumericStockDecrement', 'async function restoreOrderStockForItems')
    + corte('export async function updateOrderStatus', '// ─── Finalizar pedido com pagamento na entrega');
  const calls = [];
  const spy = (name, ret) => (...a) => { calls.push([name, ...a]); return Promise.resolve(ret); };
  const ctx = { console, exports: {}, loadOrderWithItemsById: spy('load', order), loadOrderWithItemsByGatewayPaymentId: spy('loadGw', order), patchOrder: spy('patch'),
    confirmPendingCoins: spy('coins'), processReferralReward: spy('referral', { success: true }), notifyPaidOrderTelegram: spy('telegram'),
    finalizeOrderStockByPriority: spy('stock'), syncOrderItemsStockToBling: spy('bling'), autoReserveOrderItems: spy('reserve'), markOrderUnitsAsSold: spy('sold'), formatReferenceNumber: (x) => x };
  vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { module: 'CommonJS', target: 'ES2020' } }).outputText, ctx);
  return { calls, api: ctx.exports, n: (k) => calls.filter((c) => c[0] === k).length };
}
const pedido = (x) => ({ id: 'p1', status: 'pending', payment_status: 'pending', subtotal: 100, discount: 0, items: [{ product_id: 'a', quantity: 1 }], ...x });

test('Pago grava status e payment_status e baixa o estoque uma vez', async () => {
  const s = servico(pedido());
  await s.api.updateOrderStatus('p1', 'paid');
  assert.deepEqual(JSON.parse(JSON.stringify(s.calls.find((c) => c[0] === 'patch').slice(1))), ['p1', { status: 'paid', payment_status: 'paid' }]);
  assert.equal(s.n('stock'), 1); assert.equal(s.n('coins'), 1);
});
test('Pago em pedido já pago não baixa de novo', async () => {
  const s = servico(pedido({ status: 'confirmed', payment_status: 'paid' }));
  await s.api.updateOrderStatus('p1', 'paid');
  assert.equal(s.n('stock'), 0); assert.equal(s.n('telegram'), 0);
});
test('os outros status continuam só mudando a situação', async () => {
  const s = servico(pedido());
  await s.api.updateOrderStatus('p1', 'preparing');
  assert.deepEqual(s.calls.map((c) => c[0]), ['patch']);
});
