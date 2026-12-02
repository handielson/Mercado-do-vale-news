'use strict';
// sale-duplicate-guard-v1: trava de venda duplicada no PDV.
// 1) Chave de idempotência = id da venda, gerado uma vez por carrinho no PDV. A chave primária de `sales`
//    é o índice único: a mesma chave nunca cria uma segunda venda; a API devolve a venda já criada.
// 2) O mesmo aparelho (serialized_unit_id ou IMEI) não entra numa segunda venda paga (exceto se foi devolvido).
// 3) Venda quase igual (mesmo cliente, mesmos itens e total, poucos minutos) com chave diferente NÃO é bloqueada:
//    a rota /sales/similar-recent só informa, e o PDV pede confirmação ao operador.

const SIMILAR_WINDOW_MINUTES = 15;
const MAX_SIMILAR_WINDOW_MINUTES = 60;

function guardError(statusCode, message, code, extra = {}) {
  return Object.assign(new Error(message), { statusCode, code, ...extra });
}
const cleanId = (value) => String(value ?? '').trim().slice(0, 80);
function imeiKey(value) {
  const text = String(value ?? '').replace(/\s+/g, '').trim();
  return text.length >= 8 && text.length <= 40 ? text : null;
}
const unique = (list) => [...new Set(list.filter(Boolean))];
const shortId = (id) => String(id || '').slice(0, 8).toUpperCase();
const tail = (imei) => String(imei || '').slice(-6);

// Itens de outras vendas PAGAS com o mesmo aparelho, ignorando item já devolvido (sale_return_items).
async function findUnitConflicts(db, { saleId = '', unitIds = [], imeis = [] } = {}) {
  const ids = unique(unitIds.map(cleanId));
  const codes = unique(imeis.map(imeiKey));
  if (!ids.length && !codes.length) return [];
  const match = [];
  const params = [cleanId(saleId)];
  if (ids.length) { match.push('si.serialized_unit_id IN (?)'); params.push(ids); }
  if (codes.length) { match.push('si.imei IN (?)'); params.push(codes); }
  const base = `SELECT si.id AS sale_item_id, si.sale_id, si.serialized_unit_id, si.imei, si.product_name, s.created_at
    FROM sale_items si JOIN sales s ON s.id = si.sale_id
    WHERE s.payment_status = 'paid' AND si.sale_id <> ? AND (${match.join(' OR ')})`;
  try {
    const [rows] = await db.query(`${base} AND NOT EXISTS (SELECT 1 FROM sale_return_items ri WHERE ri.sale_item_id = si.id)
      ORDER BY s.created_at DESC LIMIT 5`, params);
    return rows;
  } catch (error) {
    if (error?.code !== 'ER_NO_SUCH_TABLE') throw error;
    const [rows] = await db.query(`${base} ORDER BY s.created_at DESC LIMIT 5`, params);
    return rows;
  }
}

function unitConflictMessage(conflict) {
  const imei = conflict.imei ? ` (IMEI final ${tail(conflict.imei)})` : '';
  return `Este aparelho${imei} já está na venda #${shortId(conflict.sale_id)}, que está paga. `
    + 'O mesmo aparelho não pode ser vendido duas vezes. Confira a venda anterior ou devolva o aparelho antes.';
}

// Venda com IMEI (rota /sales/finalize-serialized): chamada dentro da transação, depois de travar as unidades.
async function assertUnitsNotInOtherPaidSale(db, { saleId, units = [] }) {
  const conflicts = await findUnitConflicts(db, {
    saleId,
    unitIds: units.map((unit) => unit?.id),
    imeis: units.flatMap((unit) => [unit?.imei_1, unit?.imei_2]),
  });
  if (conflicts.length) throw guardError(409, unitConflictMessage(conflicts[0]), 'unit_already_sold', { conflict: conflicts[0] });
}

// Itens gravados pela rota genérica /table-data/sale_items(/bulk).
async function assertSaleItemRowsUnitsFree(db, rows = []) {
  const bySale = new Map();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const unitId = cleanId(row.serialized_unit_id);
    const imei = imeiKey(row.imei);
    if (!unitId && !imei) continue;
    const saleId = cleanId(row.sale_id);
    const entry = bySale.get(saleId) || { unitIds: [], imeis: [] };
    if (unitId) entry.unitIds.push(unitId);
    if (imei) entry.imeis.push(imei);
    bySale.set(saleId, entry);
  }
  for (const [saleId, entry] of bySale) {
    if (entry.unitIds.length) {
      const [units] = await db.query('SELECT id, status, sale_id, imei_1, imei_2 FROM units WHERE id IN (?)', [unique(entry.unitIds)]);
      for (const unit of units) {
        if (unit.status === 'sold' && unit.sale_id && cleanId(unit.sale_id) !== saleId) {
          throw guardError(409, unitConflictMessage({ sale_id: unit.sale_id, imei: unit.imei_1 || unit.imei_2 }), 'unit_already_sold');
        }
        entry.imeis.push(unit.imei_1, unit.imei_2);
      }
    }
    const conflicts = await findUnitConflicts(db, { saleId, unitIds: entry.unitIds, imeis: entry.imeis });
    if (conflicts.length) throw guardError(409, unitConflictMessage(conflicts[0]), 'unit_already_sold', { conflict: conflicts[0] });
  }
}

// Mesma chave (id) de novo: devolve a venda já criada, sem criar outra.
async function findSaleReplay(db, body = {}) {
  const id = cleanId(body.id);
  if (!id) return null;
  const [rows] = await db.query('SELECT * FROM sales WHERE id = ? LIMIT 1', [id]);
  const existing = rows[0];
  if (!existing) return null;
  const sameCustomer = cleanId(existing.customer_id) === cleanId(body.customer_id);
  const sameTotal = body.total == null || Math.abs(Number(existing.total) - Number(body.total)) <= 1;
  if (!sameCustomer || !sameTotal) {
    throw guardError(409, 'Esta venda já existe com outros dados. Atualize o PDV e confira antes de tentar de novo.', 'sale_key_conflict');
  }
  const [[count]] = await db.query('SELECT COUNT(*) AS n FROM sale_items WHERE sale_id = ?', [id]);
  return { ...existing, idempotent_replay: true, idempotent_items_count: Number(count?.n || 0) };
}

// Chamado pelas rotas /table-data/:name e /table-data/:name/bulk antes do INSERT.
// Devolve null (pode seguir) ou { statusCode, body }.
async function guardTableInsert(db, name, rows, { bulk = false } = {}) {
  try {
    if (name === 'sales') {
      if (bulk) {
        const ids = unique(rows.map((row) => cleanId(row?.id)));
        if (!ids.length) return null;
        const [existing] = await db.query('SELECT id FROM sales WHERE id IN (?) LIMIT 1', [ids]);
        if (existing.length) return { statusCode: 409, body: { error: `A venda #${shortId(existing[0].id)} já foi registrada.`, code: 'sale_already_exists' } };
        return null;
      }
      const replay = await findSaleReplay(db, rows[0]);
      return replay ? { statusCode: 200, body: replay } : null;
    }
    if (name === 'sale_items') await assertSaleItemRowsUnitsFree(db, rows);
    return null;
  } catch (error) {
    if (!error.statusCode) throw error;
    return { statusCode: error.statusCode, body: { error: error.message, code: error.code } };
  }
}

function itemsSignature(items = []) {
  const totals = new Map();
  for (const item of items) {
    const productId = cleanId(item?.product_id);
    if (!productId) continue;
    totals.set(productId, (totals.get(productId) || 0) + Number(item?.quantity || 0));
  }
  return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, qty]) => `${id}:${qty}`).join('|');
}

// Venda quase igual recente (só aviso, nunca bloqueia).
async function findSimilarRecentSales(db, input = {}) {
  const customerId = cleanId(input.customer_id);
  const signature = itemsSignature(Array.isArray(input.items) ? input.items : []);
  if (!customerId || !signature) return [];
  const minutes = Math.min(Math.max(Math.round(Number(input.window_minutes) || SIMILAR_WINDOW_MINUTES), 1), MAX_SIMILAR_WINDOW_MINUTES);
  const [sales] = await db.query(`SELECT id, created_at, total, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS age_seconds
    FROM sales WHERE payment_status = 'paid' AND customer_id = ? AND created_at >= NOW() - INTERVAL ? MINUTE AND id <> ?
    ORDER BY created_at DESC LIMIT 10`, [customerId, minutes, cleanId(input.exclude_sale_id)]);
  if (!sales.length) return [];
  const total = input.total == null ? null : Number(input.total);
  const candidates = sales.filter((sale) => total == null || !Number.isFinite(total) || Math.abs(Number(sale.total) - total) <= 1);
  if (!candidates.length) return [];
  const [items] = await db.query('SELECT sale_id, product_id, quantity FROM sale_items WHERE sale_id IN (?)', [candidates.map((sale) => sale.id)]);
  return candidates
    .filter((sale) => itemsSignature(items.filter((item) => item.sale_id === sale.id)) === signature)
    .map((sale) => ({
      id: sale.id,
      short_id: shortId(sale.id),
      created_at: sale.created_at,
      total: Number(sale.total),
      minutes_ago: Math.max(0, Math.floor(Number(sale.age_seconds || 0) / 60)),
    }));
}

function registerSaleDuplicateRoutes(fastify, { pool, preHandler }) {
  fastify.post('/sales/similar-recent', { preHandler }, async (req) => ({
    window_minutes: SIMILAR_WINDOW_MINUTES,
    similar: await findSimilarRecentSales(pool, req.body || {}),
  }));
}

module.exports = {
  SIMILAR_WINDOW_MINUTES,
  findUnitConflicts,
  assertUnitsNotInOtherPaidSale,
  assertSaleItemRowsUnitsFree,
  findSaleReplay,
  guardTableInsert,
  itemsSignature,
  findSimilarRecentSales,
  registerSaleDuplicateRoutes,
};
