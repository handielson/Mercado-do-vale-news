'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { patch, MARK } = require('../scripts/deploy-loja-unica.cjs');
for (const file of ['vps_server.js', 'vps_server.cjs']) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
  test(`${file}: empresa diferente no produto não cria outra Loja Principal nem outro Deposito`, async () => {
    const bloco = src.slice(src.indexOf('async function ensureDefaultStockLocation('), src.indexOf('async function seedDefaultStockLocations('));
    const criados = [];
    const db = { query: async (sql, p) => {
      if (/^INSERT/.test(sql.trim())) { criados.push(sql); return [{}]; }
      if (/FROM stock_deposits/.test(sql)) return [/company_id/.test(sql) && p[0] !== 'real' ? [] : [{ id: `dep-${p.at(-1)}` }]];
      if (/FROM stock_locations/.test(sql)) return [[{ id: `loc-${p[1]}` }]];
      return [{}];
    } };
    const { a, b } = new Function('pool', 'crypto', 'getDefaultStockCompanyId', `${bloco}; return { a: ensureDefaultStockLocation, b: ensureIncomingStockLocation };`)(db, require('node:crypto'), async () => 'real');
    for (const empresa of ['real', 'outra', 'default', null]) {
      assert.equal((await a(empresa)).depositId, 'dep-LOJA-PRINCIPAL');
      assert.equal((await b(empresa)).depositId, 'dep-DEPOSITO');
    }
    assert.deepEqual(criados, []);
  });
  test(`${file}: patch aplicado uma vez`, () => { assert.ok(src.includes(MARK)); assert.equal(patch(src), src); });
}
