'use strict';
// pedido-imei-reserva-v1 (24/12/2026): pagamento confirmado pelo Mercado Pago no servidor também separa o IMEI do pedido.
// Antes só o painel fazia isso, e o aparelho pago pelo site seguia livre para outra venda.

/** Liga ao pedido os aparelhos que faltam (mais antigo primeiro). Pode rodar de novo sem reservar em dobro. */
async function reserveOrderUnits(pool, orderId) {
  const c = await pool.getConnection();
  try {
    await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await c.beginTransaction();
    const [[order]] = await c.query('SELECT id, status, payment_status FROM orders WHERE id = ? FOR UPDATE', [orderId]);
    const produtos = new Set();
    if (order && order.payment_status === 'paid' && !['cancelled', 'completed'].includes(String(order.status))) {
      const [items] = await c.query('SELECT product_id, SUM(quantity) AS quantity FROM order_items WHERE order_id = ? AND product_id IS NOT NULL GROUP BY product_id ORDER BY product_id', [orderId]);
      for (const item of items) {
        const [[ligados]] = await c.query("SELECT COUNT(*) AS n FROM units WHERE order_id = ? AND product_id = ? AND status IN ('reserved', 'sold')", [orderId, item.product_id]);
        const faltam = Math.max(0, Math.trunc(Number(item.quantity) || 0) - Number(ligados.n));
        if (!faltam) continue;
        const [livres] = await c.query("SELECT id FROM units WHERE product_id = ? AND status = 'available' ORDER BY created_at ASC, id ASC LIMIT ? FOR UPDATE", [item.product_id, faltam]);
        for (const unit of livres) {
          const [r] = await c.query("UPDATE units SET status = 'reserved', order_id = ?, sale_id = NULL, reserved_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'available'", [orderId, unit.id]);
          if (r.affectedRows === 1) produtos.add(String(item.product_id));
        }
      }
    }
    await c.commit();
    return [...produtos];
  } catch (error) { try { await c.rollback(); } catch { /* conexão perdida */ } throw error; }
  finally { c.release(); }
}
module.exports = { reserveOrderUnits };
