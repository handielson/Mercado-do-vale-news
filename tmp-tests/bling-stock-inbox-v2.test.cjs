// bling-stock-inbox-v2
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createBlingStockWebhookQueue } = require('../services/blingStockWebhookQueue.cjs');
const { patch } = require('../scripts/deploy-bling-stock-inbox.cjs');

function fakePool(rows) {
  const conn = {
    async query(sql, args = []) {
      if (/GET_LOCK/.test(sql)) return [[{ acquired: 1 }]];
      if (/RELEASE_LOCK/.test(sql)) return [[]];
      if (/WHERE status='processing'/.test(sql)) return [[]];
      if (/WHERE status='pending' AND next_attempt_at/.test(sql)) return [rows.filter((r) => r.status === 'pending').slice(0, 1)];
      if (/SET status='processing'/.test(sql)) { const r = rows.find((x) => x.id === args[0]); r.status = 'processing'; r.attempts += 1; return [[]]; }
      if (/SET status='done'/.test(sql)) { rows.find((x) => x.id === args[args.length - 1]).status = 'done'; return [[]]; }
      if (/SET status=\?,last_error/.test(sql)) { const r = rows.find((x) => x.id === args[3]); r.status = args[0]; r.last_error = args[1]; return [[]]; }
      throw new Error('sql inesperado: ' + sql);
    },
    release() {},
  };
  return {
    async getConnection() { return conn; },
    async query(sql, args = []) {
      if (/CREATE TABLE/.test(sql)) return [[]];
      if (/FROM products WHERE bling_id/.test(sql)) return [(rows.noMdv || []).includes(args[0]) ? [{ id: 'p' }] : []];
      if (/FROM mdv_entrada_cor_auto/.test(sql)) return [(rows.corParada || []).includes(args[0]) ? [{ bling_id: args[0] }] : []];
      if (/WHERE status = 'failed_notified'/.test(sql)) return [rows.filter((r) => r.status === 'failed_notified' && JSON.parse(r.payload).data.produto.id == args[0])];
      if (/SET status='pending',attempts=0.*WHERE id IN/.test(sql)) { rows.filter((r) => args.includes(r.id)).forEach((r) => { r.status = 'pending'; r.attempts = 0; }); return [[]]; }
      if (/WHERE status='failed' ORDER BY/.test(sql)) return [rows.filter((r) => r.status === 'failed')];
      if (/SET status='failed_notified'/.test(sql)) { rows.filter((r) => args.includes(r.id)).forEach((r) => { r.status = 'failed_notified'; }); return [[]]; }
      if (/SET status='pending',attempts=0/.test(sql)) { let n = 0; rows.filter((r) => /failed/.test(r.status)).forEach((r) => { r.status = 'pending'; r.attempts = 0; n += 1; }); return [{ affectedRows: n }]; }
      return conn.query(sql, args);
    },
  };
}
const row = (id, attempts) => ({ id, attempts, status: 'pending', payload: JSON.stringify({ data: { produto: { id: 16697256815 } } }), request_context: '{}' });

test('desiste na tentativa máxima, grava o motivo e avisa uma vez agrupado', async () => {
  const rows = [row('a', 39), row('b', 5)];
  const sent = [];
  const q = createBlingStockWebhookQueue({ pool: fakePool(rows), maxAttempts: 40, logger: { warn() {}, error() {} },
    processEvent: async () => ({ ok: false, error: 'MdV: produto do Bling 16697256815 não está cadastrado no MdV' }), notify: async (t) => sent.push(t) });
  await q.tick();
  assert.equal(rows[0].status, 'failed'); assert.match(rows[0].last_error, /não está cadastrado/);
  await q.tick();
  assert.equal(rows[1].status, 'pending');
  await q.report(); await q.report();
  assert.equal(sent.length, 1); assert.match(sent[0], /Produto do Bling que ainda não está no MdV[\s\S]*produtos\/16697256815[\s\S]*tela Entrada/);
  assert.equal(rows[0].status, 'failed_notified');
  assert.deepEqual(await q.requeue({}), { requeued: 1 });
  assert.equal(rows[0].status, 'pending');
});

// marta-produto-novo-v1 (Nº 6646)
test('produto fora do MdV: já cadastrado volta para a fila; cor nova parada e já avisado ficam calados; só o novo avisa, com nome e link', async () => {
  const f = (id, prod, status = 'failed') => ({ id, attempts: 40, status, last_error: `MdV: produto do Bling ${prod} não está cadastrado no MdV`, payload: JSON.stringify({ data: { produto: { id: prod, codigo: `SKU${prod}` }, saldoFisicoTotal: 6 } }), request_context: '{}' });
  const rows = [f('a', 11111111), f('b', 22222222), f('c', 33333333), f('c0', 33333333, 'failed_notified'), f('d', 44444444), f('e', 44444444), { ...f('x', 55555555), last_error: 'timeout' }];
  rows.noMdv = ['11111111']; rows.corParada = ['22222222']; const sent = []; const precisa = [];
  const q = createBlingStockWebhookQueue({ pool: fakePool(rows), processEvent: async () => ({ ok: true }), logger: {}, notify: async (t) => sent.push(t), notifyPrecisa: async (t) => precisa.push(t), nomeNoBling: async () => 'Capa Transparente' });
  await q.report(); await q.report();
  assert.equal(rows[0].status, 'pending'); assert.ok(rows.slice(1).every((r) => r.status === 'failed_notified'));
  assert.equal(sent.length, 0, 'nada no grupo das vendas'); assert.equal(precisa.length, 2);
  assert.match(precisa[0], /📦 Capa Transparente\nSKU: SKU44444444\nEstoque no Bling: 6\n🔗 .*44444444/); assert.ok(!/11111111|22222222|33333333/.test(precisa[0])); assert.match(precisa[1], /55555555 \(1x\): timeout/);
});

test('patch do servidor: motivo real e limite', { skip: !process.env.MDV_VPS_SNAPSHOT && 'sem cópia do vps_server' }, () => {
  const out = patch(fs.readFileSync(process.env.MDV_VPS_SNAPSHOT, 'utf8'));
  assert.match(out, /error: \(vpsStockResult\.ok && marketplaceStockSync\.ok\) \? undefined : describeBlingStockFailureVps/);
  assert.match(out, /maxAttempts: 40/);
  assert.match(out, /blingStockWebhookQueue\.register\(fastify/);
  const src = out.match(/function describeBlingStockFailureVps[\s\S]*?\n}\n/)[0];
  const fn = new Function(src + 'return describeBlingStockFailureVps;')();
  assert.equal(fn({ ok: false, stockTargets: [] }, { ok: true, shopee: { ok: true } }, 99), 'MdV: produto do Bling 99 não está cadastrado no MdV');
  assert.match(fn({ ok: true }, { ok: false, shopee: { ok: false, errors: [{ connection_id: '9e06ff3a-x', item_id: 5, error: 'error_param', message: 'item deleted' }] }, tiktok: { ok: true }, mercadoLivre: { ok: true } }, 1), /^Shopee: loja 9e06ff3a 5 error_param item deleted$/);
});
