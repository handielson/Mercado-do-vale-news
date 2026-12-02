'use strict';
// stock-auditor-v1: leitura (só SELECT) de tudo que o auditor cruza. Volume pequeno: cabe na memória.
// Datas sempre como texto UTC 'AAAA-MM-DD HH:MM:SS' (o pool da API devolve Date; o banco está em UTC).
const normDate = (v) => (v instanceof Date ? v.toISOString().slice(0, 19).replace('T', ' ') : v);
function normRows(rows) { return (rows || []).map((r) => { const o = {}; for (const [k, v] of Object.entries(r)) o[k] = normDate(v); return o; }); }
const parse = (v, fb) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v); } catch { return fb; } };

async function loadAuditData(db, { blingBalances = null, now = Date.now() } = {}) {
  const q = async (sql, params = []) => normRows((await db.query(sql, params))[0]);
  const products = await q(`SELECT id, sku, name, category_id, track_inventory, is_combo, is_parent, stock_quantity, bling_id, status FROM products`);
  const units = await q(`SELECT u.id, u.product_id, u.imei, u.imei_1, u.imei_2, u.serial, u.status, u.created_at, u.updated_at, u.sold_at,
      u.sale_id, u.order_id, u.location_id, u.deposit_id, u.internal_notes, l.name AS location_name, d.name AS deposit_name
    FROM units u LEFT JOIN stock_locations l ON l.id = u.location_id LEFT JOIN stock_deposits d ON d.id = u.deposit_id`);
  const sales = await q(`SELECT id, customer_id, total, profit, payment_method, payment_methods, payment_status, finalization_status,
      finalization_error_summary, finalization_log, return_status, created_at FROM sales`);
  const saleItems = await q(`SELECT id, sale_id, product_id, product_name, product_sku, quantity, total, imei, serialized_unit_id FROM sale_items`);
  const saleMovements = await q(`SELECT product_id, reference_type, reference_id, movement_type, quantity, created_at FROM stock_location_movements
    WHERE reference_type IN ('sale','order','sale_restore','order_restore')`);
  const locations = await q(`SELECT psl.product_id, psl.quantity, psl.reserved_quantity, psl.location_id, l.name AS location_name
    FROM product_stock_locations psl LEFT JOIN stock_locations l ON l.id = psl.location_id`);
  const walkIn = await q(`SELECT id FROM customers WHERE JSON_EXTRACT(custom_data, '$.walk_in_customer') = true`).catch(() => []);
  // Última movimentação real do aparelho: eventos de local/situação e mudanças de status/local no diário.
  const activityRows = await q(`SELECT unit_id, MAX(t) AS t FROM (
      SELECT unit_id, occurred_at AS t FROM unit_events WHERE event_type <> 'location_set'
      UNION ALL
      SELECT unit_id, recorded_at AS t FROM unit_journal_events WHERE event_type = 'unit_update' AND (
        NOT (JSON_EXTRACT(before_data,'$.status') <=> JSON_EXTRACT(after_data,'$.status'))
        OR NOT (JSON_EXTRACT(before_data,'$.location_id') <=> JSON_EXTRACT(after_data,'$.location_id')))
    ) x GROUP BY unit_id`).catch(() => []);
  const unitActivity = new Map(activityRows.map((r) => [r.unit_id, r.t]));
  // Saídas avisadas pelo Bling (operação S), sem repetir o mesmo aviso.
  const outRows = await q(`SELECT JSON_UNQUOTE(JSON_EXTRACT(payload,'$.eventId')) AS event_id,
      JSON_UNQUOTE(JSON_EXTRACT(payload,'$.data.produto.id')) AS bling_id,
      JSON_EXTRACT(payload,'$.data.quantidade') AS qty, MIN(received_at) AS at
    FROM webhook_logs WHERE source = 'bling-webhook' AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.data.operacao')) = 'S'
    GROUP BY event_id, bling_id, qty`).catch(() => []);
  const blingOutEvents = outRows.map((r) => ({ bling_id: String(r.bling_id), qty: Number(r.qty) || 0, at: r.at }));
  const failed = await q(`SELECT JSON_UNQUOTE(JSON_EXTRACT(payload,'$.data.produto.id')) AS bling_id, COUNT(*) AS count,
      MAX(received_at) AS last_received_at, MAX(last_error) AS last_error
    FROM bling_stock_webhook_inbox WHERE status IN ('failed','failed_notified') GROUP BY bling_id`).catch(() => []);
  const byBling = new Map(products.filter((p) => p.bling_id).map((p) => [String(p.bling_id), p.id]));
  const blingInboxFailed = failed.map((r) => ({ ...r, product_id: byBling.get(String(r.bling_id)) || null }));

  // Cancelamentos que devolveram ao estoque.
  const cancelRestores = [];
  for (const m of saleMovements.filter((r) => r.reference_type === 'sale_restore' || r.reference_type === 'order_restore')) {
    cancelRestores.push({ origem: m.reference_type === 'sale_restore' ? 'Venda PDV cancelada' : 'Pedido do site cancelado', ref: m.reference_id,
      sale_id: m.reference_type === 'sale_restore' ? m.reference_id : null, product_id: m.product_id, quantidade: Number(m.quantity) || 0, quando: m.created_at });
  }
  const saleById = new Map(sales.map((s) => [s.id, s]));
  const unitById = new Map(units.map((u) => [u.id, u]));
  for (const item of saleItems) {
    const sale = saleById.get(item.sale_id);
    const unit = item.serialized_unit_id ? unitById.get(item.serialized_unit_id) : null;
    if (!sale || sale.payment_status !== 'cancelled' || !unit || unit.status !== 'available') continue;
    cancelRestores.push({ origem: 'Venda PDV cancelada (aparelho)', ref: `${sale.id}:${unit.id}`, sale_id: sale.id, unit_id: unit.id,
      imei: unit.imei_1 || unit.imei || '', product_id: unit.product_id, quantidade: 1, quando: sale.created_at, local: unit.location_name || null });
  }
  const cancels = await q(`SELECT c.channel, c.external_id, c.created_at, m.sale_json FROM marketplace_cancel_moves c
    LEFT JOIN marketplace_sales_cache m ON m.channel = c.channel AND m.external_id = c.external_id WHERE c.action = 'cancelado'`).catch(() => []);
  const bySku = new Map(products.filter((p) => p.sku).map((p) => [String(p.sku).toUpperCase(), p.id]));
  for (const c of cancels) {
    for (const item of parse(c.sale_json, {})?.details?.items || []) {
      cancelRestores.push({ origem: `Marketplace cancelado (${c.channel})`, ref: `${c.channel}:${c.external_id}:${item.sku || ''}`,
        product_id: bySku.get(String(item.sku || '').toUpperCase()) || null, quantidade: Number(item.quantity) || 1, quando: c.created_at });
    }
  }
  return { now, products, units, sales, saleItems, saleMovements, locations, walkInCustomerIds: walkIn.map((r) => r.id), unitActivity,
    blingOutEvents, blingInboxFailed, cancelRestores, blingBalances };
}

module.exports = { loadAuditData, normRows, normDate };
