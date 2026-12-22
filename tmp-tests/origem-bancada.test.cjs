'use strict';
// origem-bancada-v1 (22/12/2026, dono: na coluna Origem, "origem Bancada" no lugar de Celular).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { patch, NOVO, ANTIGO } = require('../scripts/deploy-origem-bancada.cjs');
const origem = (row) => new Function('row', `return ({ ${NOVO}\n }).source_device`)(row);
test('origem: Bancada nova, Bancada antiga, celular e computador', () => {
  assert.equal(origem({ created_by: 'bancada', reason: 'x' }), 'bench');
  assert.equal(origem({ created_by: 'android', reason: 'Distribuição pela Bancada' }), 'bench');
  assert.equal(origem({ created_by: 'android', reason: 'Movimentação pelo aplicativo Android' }), 'mobile');
  assert.equal(origem({ created_by: 'web', reason: 'arrumar a bancada' }), 'computer');
  assert.equal(origem({ created_by: null, reason: null }), 'computer');
});
test('o patch troca a linha uma vez só e os arquivos do git já estão iguais', () => {
  const p = patch(`a\n${ANTIGO}\nb`); assert.ok(p.includes(NOVO)); assert.equal(patch(p), p); assert.throws(() => patch('nada'));
  for (const f of ['vps_server.js', 'vps_server.cjs']) assert.ok(fs.readFileSync(f, 'utf8').includes(NOVO), f);
  assert.match(fs.readFileSync('pages/admin/inventory/StockLocationsPage.tsx', 'utf8'), /source === 'bench'/);
  assert.match(fs.readFileSync('android/admin-estoque/app/src/main/java/br/com/mercadodovale/adminestoque/data/VpsApiClient.kt', 'utf8'), /"bancada" else "android"/);
});
