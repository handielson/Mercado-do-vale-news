// return-profit-recalc-v1: regra do lucro depois de devoluções, usada pelo "Atualizar Custos/Lucro".
// Mesma regra de services/saleReturnCore.cjs feeMarginOf (return-fee-margin-v1); o teste
// tmp-tests/sale-return-profit-recalc.test.mjs garante que as duas dão o mesmo valor.
const cents = v => Math.round(Number(v) || 0);
const parse = v => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };
const feeOf = p => Math.max(0, cents(p.total_with_fee ?? p.amount) - cents(p.amount));

// Margem da taxa do cartão (taxa do cliente − taxa da operadora) que saiu com os estornos.
export function returnFeeMargin(payments, refunds) {
  const list = Array.isArray(parse(payments)) ? parse(payments) : [];
  let margin = 0;
  for (const r of refunds || []) {
    const p = r.payment_index == null ? null : list[r.payment_index];
    if (!p) continue;
    const customerFee = feeOf(p);
    const feeRefunded = Math.min(customerFee, Math.max(0, cents(r.refund_cents) - cents(r.goods_cents)));
    if (!customerFee || !feeRefunded) continue;
    const operatorFee = Math.max(0, cents(p.operator_fee_amount ?? p.operator_fee_cents ?? 0));
    margin += feeRefunded - Math.round(operatorFee * feeRefunded / customerFee);
  }
  return margin;
}

// Itens com devolução: o custo gravado na devolução (returned_cost_cents) depende do unit_cost deles.
export function returnedSaleItemIds(returns) {
  const ids = new Set();
  for (const ret of returns || []) for (const item of ret.items || []) if (Number(item.quantity) > 0 && item.sale_item_id) ids.add(String(item.sale_item_id));
  return ids;
}

// O lucro recalculado já desconta (returned_cents − returned_cost_cents); falta a margem da taxa estornada.
export function profitAfterReturns(profit, payments, returns) {
  const refunds = (returns || []).flatMap(ret => ret.refunds || []);
  return cents(profit) - returnFeeMargin(payments, refunds);
}
