// stock-write-off-v1: baixa administrativa de produto comum passa pelo Bling (saída com motivo e responsável) e baixa no MdV.
// stock-write-off-v2: celular/tablet (aparelho com IMEI) baixa só no MdV, com status válido e evento do aparelho; nada vai ao Bling.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createStockWriteOffs, blingNotes, validate, KINDS } = require('../services/stockWriteOffs.cjs');

function fakePool({ product, serialCount = 0, unit = null, failOn = null, balance = { id: 'b1', company_id: 'c1', deposit_id: 'd1', location_id: 'l1', quantity: 5, reserved_quantity: 0 } } = {}) {
  const log = [];
  const q = async (sql, params = []) => {
    log.push([sql.replace(/\s+/g, ' ').trim(), params]);
    if (failOn && failOn.test(sql)) throw new Error('falha simulada no MdV');
    if (/FROM products WHERE id/.test(sql)) return [[product]];
    if (/COUNT\(\*\) AS n FROM units/.test(sql)) return [[{ n: serialCount }]];
    if (/FROM units WHERE id/.test(sql)) return [[unit]];
    if (/UPDATE units/.test(sql)) return [{ affectedRows: 1 }];
    if (/INSERT INTO `unit_events`/.test(sql)) return [{ affectedRows: 1 }];
    if (/FROM product_stock_locations WHERE product_id = \?/.test(sql) && /ORDER BY/.test(sql)) return [[balance]];
    if (/FROM product_stock_locations WHERE id = \? FOR UPDATE/.test(sql)) return [[balance]];
    if (/SUM\(quantity\)/.test(sql)) return [[{ q: balance.quantity - 1 }]];
    return [[]];
  };
  const conn = { query: q, beginTransaction: async () => {}, commit: async () => log.push(['COMMIT']), rollback: async () => log.push(['ROLLBACK']), release() {} };
  return { log, query: q, getConnection: async () => conn };
}
function fakeFetch(calls, { fail = false } = {}) {
  return async (url, opts = {}) => {
    calls.push([url, opts.body ? JSON.parse(opts.body) : null]);
    if (url.includes('/depositos')) return { ok: true, json: async () => ({ data: [{ id: 77, descricao: 'Depósito 01 (Loja)' }] }) };
    if (fail) return { ok: false, status: 400, text: async () => 'erro' };
    return { ok: true, json: async () => ({}) };
  };
}
const base = { product_id: 'p1', quantity: 1, kind: 'avaria', reason: 'Tela quebrada na vitrine', responsible: 'Handielson' };
const product = { id: 'p1', company_id: 'c1', name: 'Fone X', sku: 'FX1', bling_id: '123', is_combo: 0 };

test('tipos incluem avaria e uso na loja', () => { assert.ok(KINDS.avaria && KINDS.uso_loja); });
test('motivo e responsável obrigatórios', () => {
  assert.throws(() => validate({ ...base, reason: '' }), /motivo/);
  assert.throws(() => validate({ ...base, responsible: '' }), /quem/);
  assert.throws(() => validate({ ...base, kind: 'x' }), /tipo/);
});
test('observação do Bling tem tipo, motivo e responsável', () => {
  const n = blingNotes({ kind: 'uso_loja', reason: 'Carregador do balcão', responsible: 'Ana', imei: '' });
  assert.match(n, /Retirada para uso na loja/); assert.match(n, /Motivo: Carregador do balcão/); assert.match(n, /Responsável: Ana/);
});
test('baixa sem IMEI: saída no Bling e depois no MdV', async () => {
  const pool = fakePool({ product }); const calls = [];
  const w = createStockWriteOffs({ pool, getBlingAuthHeader: async () => 'Bearer t', syncProductStock: async () => {}, fetchImpl: fakeFetch(calls), env: {} });
  const r = await w.create(base);
  const mov = calls.find(([u]) => u.endsWith('/estoques'))[1];
  assert.equal(mov.operacao, 'S'); assert.equal(mov.quantidade, 1); assert.equal(mov.deposito.id, 77);
  assert.match(mov.observacoes, /Motivo: Tela quebrada na vitrine/); assert.match(mov.observacoes, /Responsável: Handielson/);
  assert.ok(pool.log.some(([s, p]) => /UPDATE product_stock_locations SET quantity/.test(s) && p[0] === 4));
  assert.ok(pool.log.some(([s]) => /INSERT INTO stock_write_offs/.test(s)));
  assert.equal(r.kind_label, KINDS.avaria);
});
test('Bling recusou: nada muda no MdV', async () => {
  const pool = fakePool({ product }); const calls = [];
  const w = createStockWriteOffs({ pool, getBlingAuthHeader: async () => 'Bearer t', fetchImpl: fakeFetch(calls, { fail: true }), env: {} });
  await assert.rejects(() => w.create(base), /Bling recusou/);
  assert.ok(!pool.log.some(([s]) => /UPDATE product_stock_locations/.test(s)));
});
test('produto sem Bling ou kit é recusado', async () => {
  for (const p of [{ ...product, bling_id: null }, { ...product, is_combo: 1 }]) {
    const w = createStockWriteOffs({ pool: fakePool({ product: p }), getBlingAuthHeader: async () => 'x', fetchImpl: fakeFetch([]), env: {} });
    await assert.rejects(() => w.create(base));
  }
});
const phoneUnit = { id: 'u1', product_id: 'p1', imei_1: '351234567890123', status: 'available', deposit_id: 'd1', location_id: 'l1' };
function phoneSetup({ product: p = product, unit = phoneUnit, failOn = null, blingDown = false } = {}) {
  const pool = fakePool({ product: p, serialCount: 2, unit, failOn }); const calls = []; const notified = []; let synced = 0;
  const w = createStockWriteOffs({ pool,
    getBlingAuthHeader: async () => { if (blingDown) throw new Error('Bling fora do ar'); return 'Bearer t'; },
    syncProductStock: async () => { synced++; }, fetchImpl: fakeFetch(calls, { fail: blingDown }), env: {},
    notifyPhoneStatusChange: async (ids, reason) => notified.push([ids, reason]), logger: { error() {} } });
  return { pool, calls, notified, w, synced: () => synced };
}

test('celular exige o aparelho (IMEI)', async () => {
  const { w } = phoneSetup();
  await assert.rejects(() => w.create(base), /aparelho/);
});

test('celular SEM bling_id (cadastro novo) dá baixa só no MdV, com status válido e evento do aparelho', async () => {
  const { pool, calls, notified, w, synced } = phoneSetup({ product: { ...product, bling_id: null } });
  const r = await w.create({ ...base, unit_id: 'u1' });
  assert.ok(pool.log.some(([s]) => /UPDATE units SET status = 'written_off'/.test(s)));
  const ev = pool.log.find(([s]) => /INSERT INTO `unit_events`/.test(s))[1];
  assert.equal(ev[1], 'u1'); assert.equal(ev[3], 'written_off'); assert.equal(ev[5], 'Handielson');
  assert.equal(ev[10], 'available'); assert.equal(ev[11], 'written_off'); assert.equal(ev[12], 'stock_write_off');
  assert.match(ev[14], /Tela quebrada na vitrine/); assert.match(ev[14], /Handielson/);
  const row = pool.log.find(([s]) => /INSERT INTO stock_write_offs/.test(s))[1];
  assert.equal(row[13], null, 'sem bling_id');
  assert.ok(pool.log.some(([s]) => s === 'COMMIT'));
  assert.equal(calls.length, 0, 'nada vai ao Bling');
  assert.equal(synced(), 1);
  assert.deepEqual(notified, [[['p1'], 'baixa administrativa']]);
  assert.equal(r.source, 'mdv'); assert.equal(r.bling, 'not_sent'); assert.equal(r.imei, '351234567890123');
});

test('celular COM bling_id também não manda nada ao Bling (a sincronização de celulares espelha)', async () => {
  const { pool, calls, w } = phoneSetup();
  await w.create({ ...base, unit_id: 'u1' });
  assert.equal(calls.length, 0);
  assert.equal(pool.log.find(([s]) => /INSERT INTO stock_write_offs/.test(s))[1][13], '123');
});

test('celular: Bling fora do ar não impede a baixa no MdV', async () => {
  const { pool, calls, w } = phoneSetup({ blingDown: true });
  await w.create({ ...base, unit_id: 'u1' });
  assert.ok(pool.log.some(([s]) => s === 'COMMIT'));
  assert.equal(calls.length, 0);
});

test('celular: falha ao gravar no MdV desfaz tudo e não toca no Bling', async () => {
  const { pool, calls, w } = phoneSetup({ failOn: /INSERT INTO stock_write_offs/ });
  await assert.rejects(() => w.create({ ...base, unit_id: 'u1' }), /falha simulada/);
  assert.ok(pool.log.some(([s]) => s === 'ROLLBACK'));
  assert.ok(!pool.log.some(([s]) => s === 'COMMIT'));
  assert.equal(calls.length, 0);
});

test('celular vendido ou reservado não pode ser baixado', async () => {
  for (const status of ['sold', 'reserved', 'written_off']) {
    const { w } = phoneSetup({ unit: { ...phoneUnit, status } });
    await assert.rejects(() => w.create({ ...base, unit_id: 'u1' }), (e) => e.statusCode === 409);
  }
});

test('aviso à sincronização de celulares que falha não desfaz a baixa', async () => {
  const pool = fakePool({ product, serialCount: 1, unit: phoneUnit });
  const w = createStockWriteOffs({ pool, getBlingAuthHeader: async () => 'x', syncProductStock: async () => {}, fetchImpl: fakeFetch([]), env: {},
    notifyPhoneStatusChange: async () => { throw new Error('fila fora'); }, logger: { error() {} } });
  const r = await w.create({ ...base, unit_id: 'u1' });
  assert.equal(r.source, 'mdv');
});

test('units.status ganha written_off no fim do enum, sem mexer nos valores antigos', () => {
  const { statusEnumAlter, hiddenStatusAlter } = require('../services/unitStatusSchema.cjs');
  const prod = { Type: "enum('available','sold','reserved','defective','hidden')", Null: 'YES', Default: 'available', Collation: 'utf8mb4_unicode_ci', Extra: '', Comment: '' };
  assert.equal(statusEnumAlter(prod), "ALTER TABLE units MODIFY COLUMN status enum('available','sold','reserved','defective','hidden','written_off') COLLATE utf8mb4_unicode_ci NULL DEFAULT 'available'");
  assert.equal(statusEnumAlter({ ...prod, Type: "enum('available','sold','reserved','defective','hidden','written_off')" }), null);
  assert.equal(statusEnumAlter({ ...prod, Type: "enum('available','sold','reserved','defective')" }),
    "ALTER TABLE units MODIFY COLUMN status enum('available','sold','reserved','defective','hidden','written_off') COLLATE utf8mb4_unicode_ci NULL DEFAULT 'available'");
  assert.equal(hiddenStatusAlter(prod), null);
});

test('linha do tempo do aparelho mostra a baixa com quem fez e o motivo', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'services/unitTimeline.cjs'), 'utf8');
  assert.match(src, /e\.event_type === 'written_off'/);
  assert.match(src, /title: 'Baixa administrativa'/);
});
test('tela Baixa de estoque está na rota e no menu', () => {
  const fs = require('node:fs'); const path = require('node:path'); const r = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(r('routes/index.tsx'), /path: "\/admin\/estoque\/baixas"/);
  assert.match(r('layouts/AdminLayout.tsx'), /'\/admin\/estoque\/baixas'.*Baixa de estoque/);
  assert.match(r('pages/admin/inventory/StockWriteOffsPage.tsx'), /'\/stock-write-offs'/);
  assert.match(r('scripts/deploy-stock-write-offs.cjs'), /requireSyncKeyOrAdmin/);
});

test('deploy v2: avisa a sincronização só se ela existir, com backup e migração antes dos módulos', () => {
  const v2 = require('../scripts/deploy-stock-write-offs-v2.cjs');
  const v1 = require('../scripts/deploy-stock-write-offs.cjs');
  const source = "x();\nfastify.post('/stock-locations/adjustments', { preHandler: requireSyncKey }, async (req) => {\n";
  const withV1 = v1.patch(source);
  const patched = v2.patch(withV1);
  assert.match(patched, /typeof getPhoneBlingStockSyncVps === 'function'/);
  assert.match(patched, /notifyPhoneStatusChange/);
  assert.equal(v2.patch(patched), patched);
  assert.throws(() => v2.patch(source), /stock-write-off-v1/);
  assert.deepEqual(v2.MODULES.slice().sort(), ['services/saleReturnServer.cjs', 'services/stockWriteOffs.cjs', 'services/unitLocation.cjs', 'services/unitStatusSchema.cjs', 'services/unitTimeline.cjs']);
  const m = v2.migrationScript('/var/www/mdv-api', '/b');
  assert.match(m, /status-schema-before\.json/);
  assert.match(m, /Status dos aparelhos mudou/);
  const deploySrc = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'scripts/deploy-stock-write-offs-v2.cjs'), 'utf8');
  assert.ok(deploySrc.indexOf('mysqldump') < deploySrc.lastIndexOf('migrationScript(appDir, backup)') && deploySrc.lastIndexOf('migrationScript(appDir, backup)') < deploySrc.indexOf('deploy-openai-finance.cjs'), 'backup antes da migração');
  const cli = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'deploy-vps-server-only.cjs'), 'utf8');
  assert.match(cli, /--stock-write-offs-v2-only/); assert.match(cli, /--stock-write-offs-v2-check/);
});

test('devolução: aparelho com IMEI vem marcado e o PDV não manda entrada dele ao Bling', () => {
  const fs = require('node:fs'); const path = require('node:path');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'services/saleReturnServer.cjs'), 'utf8'), /serialized: serializedProducts\.has\(product_id\)/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'services/saleReturnService.ts'), 'utf8'), /row\.quantity > 0 && !row\.serialized/);
});
