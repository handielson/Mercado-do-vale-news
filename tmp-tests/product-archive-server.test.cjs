'use strict';
// product-archive-v1: arquivar/desarquivar produto (status 'archived'), com trava e sem sync.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setProductArchived, archiveBlockers, LINK_TABLES } = require('../services/productArchiveServer.cjs');

function fakeDb({ product, units = 0, links = {} } = {}) {
  const s = { product: { id: 'p1', status: 'inactive', stock_quantity: 0, is_parent: 0, sku: 'RA7P4128A', bling_id: '16640762875', ...product }, sql: [], log: [], committed: false };
  return {
    s,
    async beginTransaction() {}, async commit() { s.committed = true; }, async rollback() {}, release() {},
    async query(sql, p = []) {
      s.sql.push(sql);
      if (/^SELECT id, status, stock_quantity, is_parent, sku, bling_id FROM products WHERE id = \? FOR UPDATE/.test(sql)) return [[s.product].filter(x => x.id === p[0])];
      if (/^SELECT COUNT\(\*\) AS n FROM units WHERE product_id = \? AND status = 'available'/.test(sql)) return [[{ n: units }]];
      if (/^SELECT COUNT\(\*\) AS n FROM products WHERE parent_id = \? AND status <> 'archived'/.test(sql)) return [[{ n: s.children || 0 }]];
      const link = sql.match(/^SELECT COUNT\(\*\) AS n FROM `(\w+)` WHERE product_id = \?/);
      if (link) return [[{ n: links[link[1]] || 0 }]];
      if (/^UPDATE products SET status = \? WHERE id = \? AND status = \?$/.test(sql)) { s.product.status = p[0]; return [{ affectedRows: 1 }]; }
      if (/^INSERT INTO product_status_log /.test(sql)) { s.log.push(p); return [{}]; }
      throw new Error('SQL inesperado: ' + sql.slice(0, 80));
    },
  };
}
const actor = { userId: 'admin', name: 'Dono' };

test('arquiva produto inativo sem estoque: só muda o status e registra no histórico', async () => {
  const db = fakeDb();
  const r = await setProductArchived(db, { productId: 'p1', archive: true, actor, reason: 'cadastro repetido' });
  assert.equal(r.status, 'archived'); assert.equal(db.s.product.status, 'archived'); assert.equal(db.s.committed, true);
  const writes = db.s.sql.filter(q => /^(UPDATE|INSERT|DELETE)/.test(q));
  assert.equal(writes.length, 2);                                  // status + histórico, nada mais
  assert.ok(writes.every(q => /^UPDATE products SET status = \?|^INSERT INTO product_status_log/.test(q)));
  assert.ok(!db.s.sql.some(q => /bling|shopee_stock|outbox|tiktok_stock|stock_quantity\s*=/i.test(q) && /^(UPDATE|INSERT)/.test(q)));
  assert.deepEqual(db.s.log[0].slice(1, 4), ['p1', 'inactive', 'archived']);
});

test('arquivar com estoque, aparelho disponível ou anúncio ligado é bloqueado com o motivo', async () => {
  for (const [opts, re] of [[{ product: { stock_quantity: 2 } }, /estoque/i], [{ units: 1 }, /aparelho/i], [{ links: { shopee_products: 1 } }, /Shopee/], [{ links: { mercado_livre_products: 1 } }, /Mercado Livre/]]) {
    const db = fakeDb(opts);
    await assert.rejects(setProductArchived(db, { productId: 'p1', archive: true, actor }), e => e.statusCode === 409 && re.test(e.message));
    assert.equal(db.s.product.status, 'inactive');
    assert.ok(!db.s.sql.some(q => /^UPDATE/.test(q)));
  }
});

test('pai de família só arquiva depois das variações', async () => {
  const db = fakeDb({ product: { is_parent: 1 } }); db.s.children = 2;
  await assert.rejects(setProductArchived(db, { productId: 'p1', archive: true, actor }), e => e.statusCode === 409 && /variações/i.test(e.message));
});

test('desarquivar volta para inativo (nunca ativo direto)', async () => {
  const db = fakeDb({ product: { status: 'archived' } });
  const r = await setProductArchived(db, { productId: 'p1', archive: false, actor });
  assert.equal(r.status, 'inactive'); assert.deepEqual(db.s.log[0].slice(1, 4), ['p1', 'archived', 'inactive']);
  const other = fakeDb({ product: { status: 'active' } });
  await assert.rejects(setProductArchived(other, { productId: 'p1', archive: false, actor }), e => e.statusCode === 409);
});

test('vínculos conferidos nas tabelas de marketplace com product_id', () => {
  assert.deepEqual(LINK_TABLES.map(([t]) => t).sort(), ['mercado_livre_products', 'shopee_products', 'shopee_stock_extra_links', 'tiktok_shop_products']);
  assert.equal(typeof archiveBlockers, 'function');
});
