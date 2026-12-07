'use strict';
// product-archive-v1 (07/12/2026, pedido do dono): status 'archived' para cadastro que não volta (ex.: repetido).
// Arquivado se comporta como inativo em todo lugar (site, robô e marketplaces só leem status 'active').
// Arquivar só muda products.status e grava product_status_log: nenhum estoque, preço, Bling ou marketplace é tocado,
// então nenhum sincronizador é disparado (o bling_id pode ser o mesmo de um cadastro ativo).
const crypto = require('crypto');

const LINK_TABLES = [
  ['shopee_products', 'Shopee'],
  ['shopee_stock_extra_links', 'Shopee (vínculo extra)'],
  ['mercado_livre_products', 'Mercado Livre'],
  ['tiktok_shop_products', 'TikTok Shop'],
];
const fail = (statusCode, message, extra = {}) => { throw Object.assign(new Error(message), { statusCode, ...extra }); };

async function ensureProductArchiveSchema(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS product_status_log (
    id CHAR(36) NOT NULL PRIMARY KEY, product_id CHAR(36) NOT NULL, from_status VARCHAR(20) NULL, to_status VARCHAR(20) NOT NULL,
    reason VARCHAR(500) NULL, actor_user_id VARCHAR(80) NULL, actor_name VARCHAR(200) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_product_status_log_product (product_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
}

async function archiveBlockers(db, product) {
  const reasons = [];
  if (Number(product.stock_quantity) > 0) reasons.push(`Tem ${Number(product.stock_quantity)} em estoque.`);
  const [[units]] = await db.query("SELECT COUNT(*) AS n FROM units WHERE product_id = ? AND status = 'available'", [product.id]);
  if (Number(units?.n) > 0) reasons.push(`Tem ${Number(units.n)} aparelho(s) disponível(is).`);
  if (Number(product.is_parent) === 1) {
    const [[children]] = await db.query("SELECT COUNT(*) AS n FROM products WHERE parent_id = ? AND status <> 'archived'", [product.id]);
    if (Number(children?.n) > 0) reasons.push('Arquive as variações da família antes do pai.');
  }
  for (const [table, label] of LINK_TABLES) {
    try {
      const [[row]] = await db.query(`SELECT COUNT(*) AS n FROM \`${table}\` WHERE product_id = ?`, [product.id]);
      if (Number(row?.n) > 0) reasons.push(`Tem anúncio ligado no ${label}.`);
    } catch (error) { if (error.code !== 'ER_NO_SUCH_TABLE') throw error; }
  }
  return reasons;
}

async function setProductArchived(db, { productId, archive, actor = null, reason = '' }) {
  await db.beginTransaction();
  try {
    const [[product]] = await db.query('SELECT id, status, stock_quantity, is_parent, sku, bling_id FROM products WHERE id = ? FOR UPDATE', [productId]);
    if (!product) fail(404, 'Produto não encontrado.');
    const from = String(product.status || '');
    let to;
    if (archive) {
      if (from === 'archived') fail(409, 'Este produto já está arquivado.');
      const blockers = await archiveBlockers(db, product);
      if (blockers.length) fail(409, `Não dá para arquivar: ${blockers.join(' ')}`, { blockers });
      to = 'archived';
    } else {
      if (from !== 'archived') fail(409, 'Só um produto arquivado pode ser desarquivado.');
      to = 'inactive';
    }
    await db.query('UPDATE products SET status = ? WHERE id = ? AND status = ?', [to, productId, from]);
    await db.query(`INSERT INTO product_status_log (id, product_id, from_status, to_status, reason, actor_user_id, actor_name)
      VALUES (?, ?, ?, ?, ?, ?, ?)`, [crypto.randomUUID(), productId, from, to, String(reason || '').trim().slice(0, 500) || null, actor?.userId || null, actor?.name || null]);
    await db.commit();
    return { id: productId, status: to, previous_status: from };
  } catch (error) {
    await db.rollback().catch(() => {});
    throw error;
  }
}

function registerProductArchiveRoutes(app, { pool, getBearerAuthContext }) {
  let ready = null;
  const schema = () => (ready ||= ensureProductArchiveSchema(pool).catch(error => { ready = null; throw error; }));
  const admin = async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const auth = await getBearerAuthContext(req);
    if (!auth?.isAdmin || !auth.userId) return reply.code(401).send({ error: 'Sessão de administrador necessária.' });
    let name = null;
    if (auth.customerId) { try { const [rows] = await pool.query('SELECT name FROM customers WHERE id = ? LIMIT 1', [auth.customerId]); name = rows?.[0]?.name || null; } catch { /* informativo */ } }
    req.productArchiveActor = { userId: auth.userId, name };
  };
  const send = (reply, error) => { if (!error.statusCode) throw error; return reply.code(error.statusCode).send({ error: error.message, blockers: error.blockers || [] }); };

  app.get('/admin/products/:id/archive', { preHandler: admin }, async (req, reply) => {
    await schema();
    const [[product]] = await pool.query('SELECT id, status, stock_quantity, is_parent, sku, bling_id FROM products WHERE id = ? LIMIT 1', [String(req.params.id)]);
    if (!product) return reply.code(404).send({ error: 'Produto não encontrado.' });
    const blockers = product.status === 'archived' ? [] : await archiveBlockers(pool, product);
    const [history] = await pool.query('SELECT from_status, to_status, reason, actor_name, created_at FROM product_status_log WHERE product_id = ? ORDER BY created_at DESC LIMIT 20', [product.id]);
    return { status: product.status, archived: product.status === 'archived', can_archive: product.status !== 'archived' && !blockers.length, blockers, history };
  });
  for (const [path, archive] of [['/admin/products/:id/archive', true], ['/admin/products/:id/unarchive', false]]) {
    app.post(path, { preHandler: admin }, async (req, reply) => {
      await schema();
      const db = await pool.getConnection();
      try { return await setProductArchived(db, { productId: String(req.params.id), archive, actor: req.productArchiveActor, reason: req.body?.reason }); }
      catch (error) { return send(reply, error); }
      finally { db.release?.(); }
    });
  }
}

module.exports = { LINK_TABLES, ensureProductArchiveSchema, archiveBlockers, setProductArchived, registerProductArchiveRoutes };
