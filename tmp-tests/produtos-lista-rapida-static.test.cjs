'use strict';
// produtos-lista-paralela-v1 + shopee-lista-cache-v1 (dono 17/12/2026: "veja porque essa pagina demora tanto para abrir" — /admin/products ~10 s).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
test('lista de produtos: 1ª página e depois de 3 em 3 em paralelo, na ordem', () => {
  const s = fs.readFileSync('services/products.ts', 'utf8');
  assert.match(s, /produtos-lista-paralela-v1/);
  assert.match(s, /await Promise\.all\(offsets\.map\(\(o\) => fetchPageWithRetry\(o\)\)\)/);
});
test('Shopee: leitura compartilhada por 30 s e limpa em toda gravação', () => {
  const s = fs.readFileSync('services/shopeeProducts.ts', 'utf8');
  assert.match(s, /Date\.now\(\) - listaCache\.em < 30_000/);
  const escritas = (s.match(/await vpsClient\.(patch|post|delete)\(/g) || []).length;
  assert.strictEqual((s.match(/limparListaCache\(\); await vpsClient\.(patch|post|delete)\(/g) || []).length, escritas);
});
