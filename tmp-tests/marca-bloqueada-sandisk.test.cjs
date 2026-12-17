'use strict';
// marca-bloqueada-sandisk-v1 (dono 17/12/2026): cartões SanDisk não vão para os marketplaces (ML, Shopee, TikTok, kits), como a JBL.
const test = require('node:test');
const assert = require('node:assert');
const { motivoMarca } = require('../services/agentMarcaProibida.cjs');
test('SanDisk no nome ou na marca trava; JBL continua; outras marcas passam', () => {
  assert.match(motivoMarca('Cartão de Memória SanDisk Ultra 64GB Classe 10', 'Genérica'), /bloqueada/);
  assert.match(motivoMarca('Cartão Micro SD 128GB', 'Sandisk'), /bloqueada/);
  assert.match(motivoMarca('Cartão San Disk 32GB', ''), /bloqueada/);
  assert.match(motivoMarca('Caixa de Som JBL Go', ''), /bloqueada/);
  assert.strictEqual(motivoMarca('Cartão de Memória Kingston 64GB', 'Kingston'), '');
});
