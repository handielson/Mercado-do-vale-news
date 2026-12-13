'use strict';
// visibilidade-familia-v1 (13/12/2026): ocultar o pai oculta as variações (C17 Plus saía na lista de vendas com o pai oculto).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { patch, ANTES, MARK } = require('../scripts/deploy-visibilidade-familia.cjs');

test('a rota do git já tem a cascata (vps_server.js) e o patch é idempotente', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'vps_server.js'), 'utf8');
  assert.ok(src.includes(MARK), 'vps_server.js sem visibilidade-familia-v1');
  assert.match(src, /UPDATE products SET hide_from_catalog=\?, updated_at=CURRENT_TIMESTAMP WHERE parent_id=\?/);
  assert.equal(patch(src), src.replace(/\r\n/g, '\n'));
});
test('o patch troca o trecho antigo pela cascata, uma vez', () => {
  const a = patch(`x\n${ANTES}\ny`);
  assert.match(a, /WHERE parent_id=\?/); assert.equal(patch(a), a);
  assert.throws(() => patch('sem rota'), /trecho/);
});
test('a rota com a cascata grava o pai e as variações', async () => {
  const src = patch(`x\n${ANTES}\ny`);
  const corpo = src.slice(src.indexOf('// visibilidade'), src.lastIndexOf('}') + 1);
  const sqls = [];
  const pool = { async query(sql, p) { sqls.push([sql, p]); return [{ affectedRows: sql.includes('parent_id') ? 2 : 1 }]; } };
  const fn = new Function('pool', 'req', 'reply', `return (async () => {\nconst { hide_from_catalog } = req.body || {};\n${corpo}\n})();`);
  const r = await fn(pool, { params: { id: 'PAI' }, body: { hide_from_catalog: true } }, { code() { return { send: (x) => x }; } });
  assert.deepEqual(sqls.map((x) => x[1]), [[1, 'PAI'], [1, 'PAI']]);
  assert.deepEqual(r, { ok: true, hide_from_catalog: true, variacoes: 2 });
});
