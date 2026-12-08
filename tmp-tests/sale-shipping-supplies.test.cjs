'use strict';
// sale-shipping-supplies-v1 + insumos-envio-v2 (08/12/2026): lucro da venda com o custo de envio do pedido
// (mesma regra de services/insumosEnvio.cjs) e status de "saiu da loja" conferidos no banco (Shopee/TikTok/ML).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { envioDaVenda, custoPedido, itensSaidos, createInsumosEnvio } = require('../services/insumosEnvio.cjs');
const fin = require('../services/marketplaceSaleFinancials.cjs');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const INS = [
  { id: 1, nome: 'Etiqueta', tipo: 'etiqueta', custo_cents: 30, sempre: 1, ativo: 1, ordem: 1 },
  { id: 2, nome: 'Caixa P', tipo: 'caixa', custo_cents: 80, sempre: 0, ativo: 1, ordem: 10 },
  { id: 3, nome: 'Caixa M', tipo: 'caixa', custo_cents: 120, sempre: 0, ativo: 1, ordem: 11 },
  { id: 6, nome: 'Plástico bolha', tipo: 'protecao', custo_cents: 10, sempre: 0, ativo: 1, ordem: 20 },
];

test('envioDaVenda: insumos do pedido + imposto % do valor da venda', () => {
  const c = custoPedido([{ caixaId: 2, extras: [6] }, { caixaId: 3, extras: [6] }], INS, { gasolina_viagem_cents: 3000, pacotes_por_viagem: 20 });
  const e = envioDaVenda(c, 6, 10000);
  assert.equal(e.insumos_cents, 30 + 120 + 10 + 150);
  assert.equal(e.imposto_cents, 600);
  assert.equal(e.total_cents, 310 + 600);
  assert.deepEqual(e.linhas.map((l) => l.nome), ['Etiqueta', 'Caixa M', 'Plástico bolha', 'Gasolina (por pacote)']);
  const zero = envioDaVenda({ cents: 0, linhas: [] }, null, 10000);
  assert.equal(zero.total_cents, 0); assert.equal(zero.imposto_pct, null);
});

test('status de saída conferidos no banco: Shopee, TikTok e ML (shipment_status do print job)', () => {
  const s = (status, extra = {}) => ({ status, ...extra, sale_json: JSON.stringify({ details: { items: [{ sku: 'A' }] } }) });
  for (const st of ['SHIPPED', 'TO_CONFIRM_RECEIVE', 'COMPLETED', 'TO_RETURN']) assert.ok(itensSaidos(s(st)), `Shopee ${st}`);
  for (const st of ['PROCESSED', 'READY_TO_SHIP', 'CANCELLED', 'UNPAID']) assert.equal(itensSaidos(s(st)), null, `Shopee ${st}`);
  for (const st of ['IN_TRANSIT', 'DELIVERED', 'COMPLETED', 'PARTIALLY_SHIPPING']) assert.ok(itensSaidos(s(st)), `TikTok ${st}`);
  for (const st of ['AWAITING_SHIPMENT', 'AWAITING_COLLECTION', 'CANCELLED']) assert.equal(itensSaidos(s(st)), null, `TikTok ${st}`);
  // ML: o cache só tem paid/cancelled; vale o shipment_status de mercado_livre_print_jobs
  assert.equal(itensSaidos(s('paid')), null);
  for (const st of ['shipped', 'delivered', 'not_delivered']) assert.ok(itensSaidos(s('paid', { envio_status: st })), `ML ${st}`);
  assert.ok(itensSaidos(s('cancelled', { envio_status: 'delivered' })), 'ML cancelado depois de entregue: insumos foram usados');
  assert.equal(itensSaidos(s('paid', { envio_status: 'ready_to_ship' })), null);
  const svc = read('services/insumosEnvio.cjs');
  assert.match(svc, /SELECT j\.shipment_status FROM mercado_livre_print_jobs j WHERE j\.order_id = m\.external_id/);
  assert.doesNotMatch(svc, /SELECT \*/);
});

function poolEstoque(vendas) {
  const st = { mov: [], ins: [{ id: 1, nome: 'Etiqueta', tipo: 'etiqueta', custo_cents: 30, sempre: 1, ativo: 1, ordem: 1, estoque: 10, estoque_min: null }] };
  st.pool = { query: async (sql, a = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^CREATE TABLE|^ALTER TABLE mdv_insumos ADD COLUMN (comp|larg|alt)_cm |^INSERT IGNORE INTO mdv_insumos_config/.test(s)) return [{}]; // insumos-medidas-v1: ALTER das medidas
    if (/^SELECT COUNT\(\*\) AS n FROM mdv_insumos$/.test(s)) return [[{ n: 1 }]];
    if (/^SELECT k, v FROM mdv_insumos_config$/.test(s)) return [[{ k: 'estoque_desde', v: '2026-12-01T00:00:00Z' }]];
    if (/FROM mdv_insumos WHERE ativo = 1 ORDER BY/.test(s)) return [st.ins];
    if (/FROM mdv_envio_regra$/.test(s)) return [[]];
    if (/FROM marketplace_sales_cache m WHERE m.occurred_at >= \?/.test(s)) return [vendas];
    if (/^SELECT 1 AS x FROM mdv_insumos_mov/.test(s)) return [[st.mov.find((m) => m.ref === a[0])]];
    if (/FROM products WHERE sku IN/.test(s)) return [[]];
    if (/^INSERT IGNORE INTO mdv_insumos_mov/.test(s)) { st.mov.push({ id: a[0], ref: a[1] }); return [{ affectedRows: 1 }]; }
    if (/^UPDATE mdv_insumos SET estoque = estoque - 1/.test(s)) { st.ins[0].estoque -= 1; return [{}]; }
    if (/estoque <= estoque_min/.test(s)) return [[]];
    throw new Error(`sql não previsto: ${s}`);
  } };
  return st;
}

test('baixa: carrinho do ML (pack) = um pacote; ML sai pelo shipment_status', async () => {
  const v = (channel, ext, status, extra, details) => ({ channel, external_id: ext, status, ...extra, sale_json: JSON.stringify({ details: { items: [{ sku: 'A' }], ...details } }) });
  const st = poolEstoque([
    v('mercado_livre', '1', 'paid', { envio_status: 'shipped' }, { pack_id: 'P9' }),
    v('mercado_livre', '2', 'paid', { envio_status: 'shipped' }, { pack_id: 'P9' }),
    v('mercado_livre', '3', 'paid', { envio_status: 'delivered' }, { pack_id: null }),
    v('mercado_livre', '4', 'paid', { envio_status: null }, {}),
    v('tiktok', 'T1', 'IN_TRANSIT', {}, {}),
    v('tiktok', 'T2', 'AWAITING_SHIPMENT', {}, {}),
  ]);
  const svc = createInsumosEnvio({ pool: st.pool, logger: { warn: (...x) => { throw new Error(x.join(' ')); } }, tickMs: 0 });
  const r = await svc.tick();
  assert.equal(r.pedidos, 3);
  assert.deepEqual(st.mov.map((m) => m.ref), ['mercado_livre:pack:P9', 'mercado_livre:3', 'tiktok:T1']);
  assert.equal(st.ins[0].estoque, 7);
});

test('lucro da venda: desconta o custo de envio; zero não muda; cancelado não muda', () => {
  const base = { state: 'final', product_revenue_cents: 10000, profit_cents: 3000, margin_pct: 30, cost: { items: [] } };
  const envio = envioDaVenda({ cents: 310, linhas: [{ nome: 'Etiqueta', cents: 30 }] }, 6, 10000);
  const r = fin.applyShippingSupplies(base, envio);
  assert.equal(r.profit_cents, 3000 - 910);
  assert.equal(Math.round(r.margin_pct * 10) / 10, 20.9);
  assert.equal(r.shipping_supplies.total_cents, 910);
  assert.equal(fin.applyShippingSupplies(base, envioDaVenda({ cents: 0, linhas: [] }, null, 10000)), base, 'sem custo cadastrado: igual');
  const cancel = { ...base, state: 'cancelled' };
  assert.equal(fin.applyShippingSupplies(cancel, envio), cancel);
  const indisponivel = { state: 'unavailable', product_revenue_cents: 10000, profit_cents: null };
  const u = fin.applyShippingSupplies(indisponivel, envio);
  assert.equal(u.profit_cents, null, 'a tela estima e desconta');
  assert.equal(u.shipping_supplies.total_cents, 910);
});

test('loaders (Shopee/ML/TikTok) passam os produtos, o valor da venda e a data para o custo de envio', async () => {
  const calls = [];
  const shippingSuppliesCost = async (args) => { calls.push(args); return envioDaVenda({ cents: 200, linhas: [] }, null, args.receitaCents); };
  const pool = { query: async (sql) => (/FROM tiktok_shop_products/.test(sql) ? [[{ product_id: 'p1', tiktok_product_id: 'TP', tiktok_sku_id: 'TS' }]]
    : /FROM products WHERE/.test(sql) ? [[{ id: 'p1', name: 'X', sku: 'A', price_cost: 1000 }]] : /FROM units/.test(sql) ? [[]] : [[]]) };
  const load = fin.createTikTokSaleFinancialsLoader({ pool, shippingSuppliesCost,
    fetchStatement: async () => ({ statement_transactions: [{ revenue_amount: '50.00', settlement_amount: '40.00' }] }),
    fetchOrder: async () => ({ line_items: [{ product_name: 'X', seller_sku: 'A', product_id: 'TP', sku_id: 'TS', quantity: 1, sale_price: '50.00' }] }) });
  const r = await load({ external_id: 'T1', status: 'DELIVERED', occurred_at: '2026-12-01T10:00:00Z' });
  assert.deepEqual(calls[0], { productIds: ['p1'], receitaCents: 5000, data: '2026-12-01T10:00:00Z' });
  assert.equal(r.profit_cents, 4000 - 1000 - 200);
  const falha = fin.createTikTokSaleFinancialsLoader({ pool, shippingSuppliesCost: async () => { throw new Error('banco fora'); },
    fetchStatement: async () => ({ statement_transactions: [{ revenue_amount: '50.00', settlement_amount: '40.00' }] }) });
  const orig = console.error; console.error = () => {};
  try { assert.equal((await falha({ external_id: 'T1', status: 'DELIVERED' })).profit_cents, 4000 - 0, 'custo de envio fora: lucro de antes'); } finally { console.error = orig; }
  const src = read('services/marketplaceSaleFinancials.cjs');
  assert.match(src, /require\('\.\/insumosEnvio\.cjs'\)\.createInsumosEnvio/, 'reusa a regra do insumosEnvio (não duplica)');
  assert.equal((src.match(/withShippingSupplies\(build(Shopee|MercadoLivre|TikTok)SaleFinancials/g) || []).length, 3);
});

test('custoDaVenda: custo da época pelo histórico e imposto da época', async () => {
  const pool = { query: async (sql, a = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^CREATE TABLE|^ALTER TABLE mdv_insumos ADD COLUMN (comp|larg|alt)_cm |^INSERT IGNORE INTO mdv_insumos_config/.test(s)) return [{}]; // insumos-medidas-v1: ALTER das medidas
    if (/^SELECT COUNT\(\*\) AS n FROM mdv_insumos$/.test(s)) return [[{ n: 1 }]];
    if (/^SELECT k, v FROM mdv_insumos_config$/.test(s)) return [[{ k: 'imposto_pct', v: '8' }]];
    if (/FROM mdv_insumos WHERE ativo = 1 ORDER BY/.test(s)) return [[{ id: 1, nome: 'Etiqueta', tipo: 'etiqueta', custo_cents: 50, sempre: 1, ativo: 1, ordem: 1 }]];
    if (/FROM mdv_envio_regra$/.test(s)) return [[]];
    if (/FROM products WHERE id IN/.test(s)) return [[{ id: 'p1', name: 'X', sku: 'A', category_id: 'c1' }]];
    if (/FROM mdv_insumos_custo WHERE desde <= \?/.test(s)) return [[{ insumo_id: 1, custo_cents: 30, desde: '2026-11-01T00:00:00Z' }].filter((h) => new Date(h.desde) <= a[0])];
    if (/FROM mdv_insumos_config_hist WHERE desde <= \?/.test(s)) return [[{ k: 'imposto_pct', v: '6', desde: '2026-11-01T00:00:00Z' }].filter((h) => new Date(h.desde) <= a[0])];
    throw new Error(`sql não previsto: ${s}`);
  } };
  const svc = createInsumosEnvio({ pool, tickMs: 0 });
  const antiga = await svc.custoDaVenda({ productIds: ['p1'], receitaCents: 10000, data: '2026-11-20T00:00:00Z' });
  assert.equal(antiga.insumos_cents, 30); assert.equal(antiga.imposto_cents, 600);
  const atual = await svc.custoDaVenda({ productIds: ['p1'], receitaCents: 10000 });
  assert.equal(atual.insumos_cents, 50); assert.equal(atual.imposto_cents, 800);
});

test('tela: linha do custo de envio no Financeiro da venda e estimativa desconta', () => {
  const ui = read('components/admin/sales/MarketplaceSaleFinancialSummary.tsx');
  assert.match(ui, /sale-shipping-supplies-v1/);
  assert.match(ui, /Custo de envio/);
  assert.match(ui, /shipping_supplies/);
  assert.match(read('services/adminMarketplaceSalesService.ts'), /shipping_supplies\?:/);
  assert.match(read('utils/marketplaceSaleEstimate.js'), /shipping_supplies/);
});

test('deploy: --insumos-envio-only sobe o insumosEnvio e o financeiro da venda juntos', () => {
  const d = require('../scripts/deploy-insumos-envio.cjs');
  assert.deepEqual(d.MODULES, ['services/insumosEnvio.cjs', 'services/marketplaceSaleFinancials.cjs']);
});
