// return-profit-recalc-v1: "Atualizar Custos/Lucro" desconta as devoluções (produto, custo e margem da taxa estornada).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../services/saleReturnCore.cjs');
const real = [{ method: 'credit', amount: 147000, installments: 8, fee_percentage: 9.33, fee_amount: 13715,
  operator_fee_percentage: 8.33, operator_fee_amount: 12245, total_with_fee: 160715 }];

async function load() { return import('../services/saleReturnProfit.mjs'); }

test('caso real 61d062e9: devolução completa → lucro recalculado 0', async () => {
  const { profitAfterReturns } = await load();
  // getSaleRealProfit já tira (returned_cents − returned_cost_cents): 160715 − 127750 − 12245 − 19250 = 1470.
  const returns = [{ items: [{ sale_item_id: 'phone', quantity: 1 }], refunds: [{ payment_index: 0, method: 'credit', goods_cents: 147000, refund_cents: 160715 }] }];
  assert.equal(profitAfterReturns(1470, real, returns), 0);
});

test('devolução parcial tira a margem proporcional', async () => {
  const { profitAfterReturns } = await load();
  const payments = [{ method: 'credit', amount: 100000, fee_amount: 10000, operator_fee_amount: 8000, total_with_fee: 110000 }];
  const returns = [{ items: [{ sale_item_id: 'a', quantity: 1 }], refunds: [{ payment_index: 0, goods_cents: 50000, refund_cents: 55000 }] }];
  assert.equal(profitAfterReturns(12000, payments, returns), 11000);
});

test('venda sem devolução e devolução em outra forma não mudam o lucro', async () => {
  const { profitAfterReturns } = await load();
  assert.equal(profitAfterReturns(20720, real, []), 20720);
  assert.equal(profitAfterReturns(500, real, [{ items: [], refunds: [{ payment_index: null, method: 'money', goods_cents: 100, refund_cents: 100 }] }]), 500);
});

test('mesma regra da devolução no servidor (feeMarginOf)', async () => {
  const { returnFeeMargin } = await load();
  const cases = [[real, [{ payment_index: 0, goods_cents: 147000, refund_cents: 160715 }]],
    [real, [{ payment_index: 0, goods_cents: 73500, refund_cents: 80358 }]],
    [[{ method: 'pix', amount: 1000, total_with_fee: 1000 }], [{ payment_index: 0, goods_cents: 1000, refund_cents: 1000 }]]];
  for (const [p, plan] of cases) assert.equal(returnFeeMargin(p, plan), core.feeMarginOf(p, plan));
});

test('itens devolvidos mantêm o custo gravado na devolução', async () => {
  const { returnedSaleItemIds } = await load();
  assert.deepEqual([...returnedSaleItemIds([{ items: [{ sale_item_id: 'a', quantity: 1 }, { sale_item_id: 'b', quantity: 0 }] }])], ['a']);
});

test('saleService: o recálculo usa as devoluções da venda', () => {
  const src = fs.readFileSync('services/saleService.ts', 'utf8');
  const fn = src.slice(src.indexOf('export const updateSaleCostsAndProfit'), src.indexOf('export async function resolveRefundCashSessionId'));
  assert.match(fn, /\/admin\/sales\/\$\{encodeURIComponent\(saleId\)\}\/returns/);
  assert.match(fn, /returnedSaleItemIds\(/);
  assert.match(fn, /profitAfterReturns\(/);
});
