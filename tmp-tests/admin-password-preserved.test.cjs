'use strict';
// admin-password-preserved-v1: o bootstrap do admin não sobrescreve a senha de um login que já existe.
// Roda a função ensureDefaultAdminAccount de verdade (tirada do vps_server.js já com o patch) com banco falso.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { patch, MARK } = require('../scripts/deploy-admin-password-preserved.cjs');

function loadBootstrap(file) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const start = src.indexOf('async function ensureDefaultAdminAccount() {');
  const end = src.indexOf('\nasync function findCustomerForAuth(', start);
  assert.ok(start > 0 && end > start, 'função do bootstrap encontrada');
  const body = src.slice(start, end);
  assert.ok(body.includes(MARK));
  return (deps) => new Function(...Object.keys(deps), `${body}\nreturn ensureDefaultAdminAccount;`)(...Object.values(deps));
}

function fakeDeps({ hasLogin }) {
  const queries = [];
  const logs = [];
  const pool = { query: async (sql, params) => {
    queries.push(sql.replace(/\s+/g, ' ').trim());
    if (/FROM customer_auth WHERE customer_id/.test(sql)) return [hasLogin ? [{ customer_id: 'c1' }] : []];
    return [[]];
  } };
  return { queries, logs, deps: {
    pool,
    crypto: { randomUUID: () => 'novo' },
    console: { log: (m) => logs.push(m), warn: (m) => logs.push(m) },
    ensureCustomerAuthTable: async () => {},
    getDefaultAdminAuthConfig: () => ({ email: 'admin@x.com', password: 'senha-do-env', name: 'Admin', cpfCnpj: '', companyId: 'co' }),
    findCustomerForAuth: async () => ({ id: 'c1', email: 'admin@x.com', cpf_cnpj: null }),
    hashVpsPassword: async () => ({ salt: 's', hash: 'h' }),
    normalizeAuthEmail: (e) => String(e).toLowerCase(),
    normalizeAuthDocument: (d) => String(d || '').replace(/\D/g, ''),
  } };
}

for (const file of ['vps_server.js', 'vps_server.cjs']) {
  test(`${file}: login existente → não grava em customer_auth e avisa "senha preservada"`, async () => {
    const f = fakeDeps({ hasLogin: true });
    await loadBootstrap(file)(f.deps)();
    assert.equal(f.queries.filter((q) => /INSERT INTO customer_auth|UPDATE customer_auth/.test(q)).length, 0);
    assert.ok(!f.queries.some((q) => /password_hash = VALUES|salt = VALUES/.test(q)));
    assert.ok(f.logs.includes('[auth] Admin login já existe; senha preservada'));
  });
  test(`${file}: sem login → cria uma vez, e o INSERT nunca sobrescreve hash/salt`, async () => {
    const f = fakeDeps({ hasLogin: false });
    await loadBootstrap(file)(f.deps)();
    const inserts = f.queries.filter((q) => /INSERT INTO customer_auth/.test(q));
    assert.equal(inserts.length, 1);
    assert.match(inserts[0], /ON DUPLICATE KEY UPDATE customer_id = customer_id`?$/);
    assert.ok(!/password_hash = VALUES|salt = VALUES/.test(inserts[0]));
  });
}

test('patch é idempotente e falha se o trecho mudar', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'vps_server.js'), 'utf8');
  const once = patch(src);
  assert.equal(patch(once), once);
  assert.throws(() => patch('nada aqui'), /encontrado 0 vezes/);
});
