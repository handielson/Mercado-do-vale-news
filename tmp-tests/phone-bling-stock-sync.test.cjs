'use strict';
// phone-bling-sync-v1: MdV → Bling do saldo de celulares. Rodar: node tmp-tests/phone-bling-stock-sync.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const sync = require(path.join(__dirname, '..', 'services', 'phoneBlingStockSync.cjs'));
const deployScript = require(path.join(__dirname, '..', 'scripts', 'deploy-phone-bling-sync.cjs'));

const PHONE = sync.SMARTPHONES_CATEGORY_ID;
const DEPOSIT = '777';

// Banco em memória com a mesma interface do createMysqlPhoneStore.
function memoryStore({ products, units }) {
  const outbox = new Map();
  const logs = [];
  let clock = 1_000_000;
  const count = (productId, status) => units.filter(u => u.product_id === productId && u.status === status).length;
  const row = p => ({ ...p, available: count(p.id, 'available'), reserved: count(p.id, 'reserved'),
    is_parent: products.some(c => c.parent_id === p.id) ? 1 : 0 });
  const isPhone = p => p && p.category_id === PHONE;
  return {
    outbox, logs, advance(ms) { clock += ms; },
    async ensureSchema() {},
    async isPhoneProduct(id) { return isPhone(products.find(p => p.id === id)); },
    async listPhoneProducts() { return products.filter(isPhone).map(row); },
    async loadProductsForSync(id) {
      const own = products.find(p => p.id === id);
      if (!isPhone(own)) return { notPhone: true, products: [] };
      return { products: own.bling_id ? products.filter(p => isPhone(p) && p.bling_id === own.bling_id).map(row) : [row(own)] };
    },
    async maxUnitUpdatedAt() { return new Date(Math.max(0, ...units.map(u => u.updated_at.getTime()))); },
    async changedUnitsSince(ts) {
      return units.filter(u => u.updated_at.getTime() >= ts.getTime() && isPhone(products.find(p => p.id === u.product_id)))
        .sort((a, b) => a.updated_at - b.updated_at);
    },
    async enqueue(id, reason, delay) {
      const cur = outbox.get(id);
      outbox.set(id, { product_id: id, version: (cur?.version || 0) + 1, reason, status: 'pending', attempts: 0, next: clock + delay * 1000, last_error: null });
    },
    async withLock(fn) { return fn(); },
    async claimNext() {
      const row = [...outbox.values()].filter(r => r.status === 'pending' && r.next <= clock).sort((a, b) => a.next - b.next)[0];
      if (!row) return null;
      row.status = 'processing';
      const claimed = { ...row };
      row.attempts += 1;
      return claimed;
    },
    async complete(r, result) { const cur = outbox.get(r.product_id); if (cur.version === r.version) Object.assign(cur, { status: 'done', last_result: result, last_error: null }); },
    async retry(r, msg, delay, giveUp) { const cur = outbox.get(r.product_id); if (cur.version === r.version) Object.assign(cur, { status: giveUp ? 'failed' : 'pending', last_error: msg, next: clock + delay * 1000 }); },
    async requeueFailed() { let n = 0; for (const r of outbox.values()) if (r.status === 'failed') { Object.assign(r, { status: 'pending', attempts: 0, next: clock }); n++; } return n; },
    async counts() { return []; },
    async log(entry) {
      if (entry.mode !== 'live' && !entry.error) {
        const last = [...logs].reverse().find(l => l.bling_id === entry.bling_id);
        if (last && last.mode === entry.mode && last.bling_before === entry.bling_before && last.target === entry.target) return false;
      }
      logs.push(entry); return true;
    },
    async recentLog() { return logs; },
  };
}

// Bling falso: guarda o saldo por produto no depósito e registra as chamadas.
function fakeBling(saldos, { failPosts = 0 } = {}) {
  const calls = [];
  let failures = failPosts;
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method || 'GET', path: u.pathname, search: u.search, body: init.body ? JSON.parse(init.body) : null });
    const ok = json => ({ ok: true, status: 200, text: async () => JSON.stringify(json) });
    if (u.pathname.endsWith('/depositos')) return ok({ data: [{ id: DEPOSIT, descricao: 'Depósito 01 (Loja)' }] });
    if (u.pathname.endsWith('/estoques/saldos')) {
      const ids = u.searchParams.getAll('idsProdutos[]');
      return ok({ data: ids.filter(id => id in saldos).map(id => ({ produto: { id: Number(id) }, saldoFisicoTotal: saldos[id], depositos: [{ id: Number(DEPOSIT), saldoFisico: saldos[id] }] })) });
    }
    if (u.pathname.endsWith('/estoques') && init.method === 'POST') {
      if (failures > 0) { failures--; return { ok: false, status: 500, text: async () => '{"error":{"description":"instável"}}' }; }
      const body = JSON.parse(init.body);
      assert.equal(body.operacao, 'B');
      saldos[String(body.produto.id)] = body.quantidade;
      return ok({ data: { id: 1 } });
    }
    throw new Error(`chamada inesperada ao Bling: ${init.method || 'GET'} ${u.pathname}`);
  };
  return { calls, fetchImpl, posts: () => calls.filter(c => c.method === 'POST') };
}

const t0 = new Date('2026-12-02T12:00:00Z');
function scenario(env = {}, opts = {}) {
  const products = [
    { id: 'c71', name: 'C71 Verde', sku: 'C71V', bling_id: '101', category_id: PHONE, status: 'active' },
    { id: 'n14s', name: 'Redmi Note 14S', sku: 'RN14S', bling_id: '102', category_id: PHONE, status: 'active' },
    { id: 'n14s-dup', name: 'Redmi Note 14S (duplicado)', sku: 'RN14S-B', bling_id: '102', category_id: PHONE, status: 'inactive' },
    { id: 'semvinc', name: 'Poco sem vínculo', sku: 'POCO1', bling_id: null, category_id: PHONE, status: 'active' },
    { id: 'pai', name: 'Modelo pai', sku: 'PAI', bling_id: '900', category_id: PHONE, status: 'active' },
    { id: 'filho', name: 'Filho', sku: 'FILHO', bling_id: '103', parent_id: 'pai', category_id: PHONE, status: 'active' },
    { id: 'capa', name: 'Capinha', sku: 'CAPA', bling_id: '500', category_id: 'acessorios', status: 'active' },
  ];
  const units = [
    { id: 'u1', product_id: 'c71', status: 'available', updated_at: t0 },
    { id: 'u2', product_id: 'n14s', status: 'available', updated_at: t0 },
    { id: 'u3', product_id: 'n14s-dup', status: 'reserved', updated_at: t0 },
    { id: 'u4', product_id: 'n14s', status: 'sold', updated_at: t0 },
    { id: 'u5', product_id: 'semvinc', status: 'available', updated_at: t0 },
    { id: 'u6', product_id: 'filho', status: 'hidden', updated_at: t0 },
  ];
  const saldos = { '101': -1, '102': -2, '103': 0, '900': 4, '500': 3, ...(opts.saldos || {}) };
  const store = memoryStore({ products, units });
  const bling = fakeBling(saldos, opts);
  const notices = [];
  const svc = sync.createPhoneBlingStockSync({
    store, fetchImpl: bling.fetchImpl, getBlingAuthHeader: async () => 'Bearer teste',
    env: { MDV_PHONE_BLING_SYNC_DEBOUNCE_SECONDS: '0', ...env }, logger: { warn() {}, error() {}, info() {} },
    notify: text => notices.push(text),
  });
  return { products, units, saldos, store, bling, svc, notices };
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('padrão é simulação: calcula o plano e não grava no Bling', async () => {
  const { svc, bling, store } = scenario();
  assert.equal(svc.config().mode, 'dry-run');
  const report = await svc.reconcile({ enqueueDiffs: true });
  const byBling = Object.fromEntries(report.plans.map(p => [p.bling_id, p]));
  assert.equal(byBling['101'].bling_deposit, -1);
  assert.equal(byBling['101'].target, 1);
  assert.equal(byBling['101'].diff, 2);
  // available + reserved, somando os dois produtos locais com o mesmo bling_id; vendido não conta
  assert.equal(byBling['102'].target, 2);
  assert.equal(byBling['102'].diff, 4);
  // aparelho oculto não conta; produto pai (variações) fica de fora
  assert.equal(byBling['103'].target, 0);
  assert.equal(byBling['900'], undefined);
  assert.ok(report.skipped.some(s => s.id === 'pai'));
  while (await svc.tick());
  assert.equal(bling.posts().length, 0, 'simulação não pode gravar no Bling');
  assert.equal(store.logs.length, 2);
  assert.ok(store.logs.every(l => l.mode === 'dry-run' && !l.applied));
});

test('celular sem bling_id só aparece na lista; nunca cria produto no Bling', async () => {
  const { svc, bling } = scenario({ MDV_PHONE_BLING_SYNC: 'live' });
  const report = await svc.reconcile({ enqueueDiffs: true });
  assert.deepEqual(report.no_bling_id.map(p => p.id), ['semvinc']);
  await svc.enqueue(['semvinc'], 'teste');
  while (await svc.tick());
  assert.ok(!bling.calls.some(c => c.path.includes('/produtos')), 'não pode tocar em /produtos');
  assert.ok(!bling.posts().some(c => c.body?.produto?.id === 0 || Number.isNaN(c.body?.produto?.id)));
});

test('live: grava balanço com observação clara, e rodar de novo não muda nada (idempotente)', async () => {
  const { svc, bling, saldos } = scenario({ MDV_PHONE_BLING_SYNC: 'live' });
  await svc.reconcile({ enqueueDiffs: true });
  while (await svc.tick());
  assert.equal(saldos['101'], 1);
  assert.equal(saldos['102'], 2);
  const posts = bling.posts();
  assert.equal(posts.length, 2);
  assert.ok(posts.every(p => p.body.deposito.id === Number(DEPOSIT)));
  assert.match(posts.find(p => p.body.produto.id === 101).body.observacoes, /^Sincronização MdV \(celulares\) — conferência periódica \| Bling -1 → MdV 1$/);
  // segunda rodada: nada a enviar
  const again = await svc.reconcile({ enqueueDiffs: true });
  assert.equal(again.differences, 0);
  await svc.enqueue(['c71', 'n14s'], 'repetição');
  while (await svc.tick());
  assert.equal(bling.posts().length, 2, 'repetir não pode gerar novo lançamento');
});

test('fila: falha do Bling fica para nova tentativa com espera, depois envia', async () => {
  const { svc, bling, store, saldos } = scenario({ MDV_PHONE_BLING_SYNC: 'live' }, { failPosts: 1 });
  await svc.enqueue(['c71'], 'venda');
  const first = await svc.tick();
  assert.equal(first.state, 'retry');
  const row = store.outbox.get('c71');
  assert.equal(row.status, 'pending');
  assert.match(row.last_error, /HTTP 500/);
  assert.equal(await svc.tick(), null, 'respeita a espera antes de tentar de novo');
  store.advance(60_000);
  const second = await svc.tick();
  assert.equal(second.state, 'applied');
  assert.equal(saldos['101'], 1);
  assert.equal(store.outbox.get('c71').status, 'done');
  assert.equal(bling.posts().length, 2);
});

test('fila: desiste depois do limite e avisa no grupo', async () => {
  const { svc, store, notices } = scenario({ MDV_PHONE_BLING_SYNC: 'live', MDV_PHONE_BLING_SYNC_MAX_ATTEMPTS: '2' }, { failPosts: 99 });
  await svc.enqueue(['c71'], 'venda');
  await svc.tick();
  store.advance(3_600_000);
  const last = await svc.tick();
  assert.equal(last.state, 'failed');
  assert.equal(store.outbox.get('c71').status, 'failed');
  assert.equal(notices.length, 1);
  assert.match(notices[0], /Estoque de celular não foi para o Bling/);
});

test('sem eco: total vindo do Bling não mexe no saldo local do celular', async () => {
  const { svc, store } = scenario();
  const synced = [];
  const guard = await svc.guardExternalStock('c71', { reason: 'bling_stock_sync', syncProductStock: async id => { synced.push(id); return 1; } });
  assert.equal(guard.ok, true);
  assert.equal(guard.skipped, 'mdv_phone_stock_source');
  assert.equal(guard.appliedDelta, 0);
  assert.deepEqual(synced, ['c71'], 'saldo local recalculado pelas units');
  assert.equal(store.outbox.get('c71').status, 'pending', 'Bling volta para o valor do MdV');
  // produto que não é celular segue o fluxo normal (Bling continua mandando)
  assert.equal(await svc.guardExternalStock('capa', { reason: 'bling_stock_sync', syncProductStock: async () => 0 }), null);
});

test('vigia de aparelhos: mudança de status enfileira o produto uma vez', async () => {
  const { svc, store, units } = scenario();
  await svc.pollUnits(); // marca d'água inicial
  assert.equal(store.outbox.size, 0);
  const t1 = new Date(t0.getTime() + 5000);
  Object.assign(units.find(u => u.id === 'u1'), { status: 'sold', updated_at: t1 });
  const r1 = await svc.pollUnits();
  assert.equal(r1.queued, 1);
  assert.match(store.outbox.get('c71').reason, /venda/);
  const version = store.outbox.get('c71').version;
  const r2 = await svc.pollUnits();
  assert.equal(r2.queued, 0, 'a mesma mudança não entra de novo');
  assert.equal(store.outbox.get('c71').version, version);
  units.push({ id: 'u9', product_id: 'capa', status: 'available', updated_at: new Date(t1.getTime() + 1000) });
  assert.equal((await svc.pollUnits()).queued, 0, 'só celular');
});

test('simulação não repete o mesmo registro a cada conferência', async () => {
  const { svc, store } = scenario();
  for (let i = 0; i < 3; i++) { await svc.reconcile({ enqueueDiffs: true }); while (await svc.tick()); }
  assert.equal(store.logs.length, 2);
});

test('conferência desligada (MDV_PHONE_BLING_SYNC_RECONCILE=off): sem conferência automática, vigia e fila seguem', async () => {
  const timers = (env) => {
    const { svc } = scenario(env);
    const realInterval = global.setInterval, realTimeout = global.setTimeout;
    const intervals = [], timeouts = [];
    global.setInterval = (fn, ms) => { intervals.push(ms); return { unref() {} }; };
    global.setTimeout = (fn, ms) => { timeouts.push(ms); return { unref() {} }; };
    return svc.start().finally(() => { global.setInterval = realInterval; global.setTimeout = realTimeout; svc.stop(); })
      .then(() => ({ intervals, timeouts, svc }));
  };
  const off = await timers({ MDV_PHONE_BLING_SYNC: 'live', MDV_PHONE_BLING_SYNC_RECONCILE: 'off' });
  assert.equal(off.svc.config().reconcile, 'off');
  assert.deepEqual(off.intervals.sort((a, b) => a - b), [3000, 15_000], 'só fila (3 s) e vigia (15 s)');
  assert.ok(!off.timeouts.includes(120_000), 'sem conferência 2 min após restart');
  const on = await timers({ MDV_PHONE_BLING_SYNC: 'live' });
  assert.equal(on.svc.config().reconcile, 'on', 'padrão continua ligado');
  assert.ok(on.intervals.includes(60 * 60_000));
  assert.ok(on.timeouts.includes(120_000));
});

test('conferência desligada: Bling/cron não enfileira celular, mas o saldo local continua protegido', async () => {
  const { svc, store } = scenario({ MDV_PHONE_BLING_SYNC: 'live', MDV_PHONE_BLING_SYNC_RECONCILE: 'off' });
  const synced = [];
  const guard = await svc.guardExternalStock('c71', { reason: 'bling_stock_sync', syncProductStock: async id => { synced.push(id); return 1; } });
  assert.equal(guard.skipped, 'mdv_phone_stock_source');
  assert.equal(guard.appliedDelta, 0);
  assert.deepEqual(synced, ['c71']);
  assert.equal(store.outbox.size, 0, 'cron das :05 / webhook não podem enfileirar celular');
  assert.equal(await svc.guardExternalStock('capa', { reason: 'bling_stock_sync', syncProductStock: async () => 0 }), null, 'outros produtos seguem iguais');
});

test('conferência desligada: movimentação e acerto manual continuam enviando', async () => {
  const { svc, store, units, bling, saldos } = scenario({ MDV_PHONE_BLING_SYNC: 'live', MDV_PHONE_BLING_SYNC_RECONCILE: 'off' });
  await svc.pollUnits();
  Object.assign(units.find(u => u.id === 'u1'), { status: 'sold', updated_at: new Date(t0.getTime() + 5000) });
  assert.equal((await svc.pollUnits()).queued, 1, 'vigia pega a venda');
  while (await svc.tick());
  assert.equal(saldos['101'], 0, 'venda foi para o Bling');
  const r = await svc.reconcile({ enqueueDiffs: true });
  assert.ok(r.differences > 0);
  while (await svc.tick());
  assert.equal(saldos['102'], 2, 'POST /reconcile manual ainda acerta');
  assert.ok(bling.posts().length >= 2);
  assert.ok(store.outbox.size >= 2);
});

test('deploy: patch coloca a trava de eco nas duas funções e as rotas, e é idempotente', () => {
  const source = [
    'async function syncProductStock(productId, db = pool, options = {}) {}',
    'async function requireSyncKeyOrAdmin(request, reply) {}',
    "async function resetProductStockLocationsToIncoming(productId, targetQuantity, reason = 'external_stock_reentry', notes = null) {",
    '  return 1;', '}',
    "async function reconcileProductStockLocationsToTotal(productId, targetQuantity, reason = 'external_stock_sync', notes = null) {",
    '  return 2;', '}',
    "fastify.post('/stock-locations/adjustments', { preHandler: requireSyncKey }, async (req) => {", '});',
  ].join('\n');
  const out = deployScript.patch(source);
  assert.equal(out.split('await phoneBlingStockSyncGuardVps(productId, reason)').length - 1, 2);
  assert.match(out, /getPhoneBlingStockSyncVps\(\)\.register\(fastify, \{ preHandler: requireSyncKeyOrAdmin \}\)/);
  assert.match(out, /var phoneBlingStockSyncVps = null;/);
  assert.equal(deployScript.patch(out), out);
  assert.throws(() => deployScript.patch(source.replace('reconcileProductStockLocationsToTotal', 'outraCoisa')), /âncora/);
  new Function(out.replace(/^async function|^function/gm, m => m)); // sintaxe ok
});

(async () => {
  let failed = 0;
  for (const { name, fn } of tests) {
    try { await fn(); console.log(`ok - ${name}`); } catch (error) { failed++; console.log(`FALHOU - ${name}\n  ${error.stack}`); }
  }
  console.log(`${tests.length - failed}/${tests.length}`);
  if (failed) process.exit(1);
})();
