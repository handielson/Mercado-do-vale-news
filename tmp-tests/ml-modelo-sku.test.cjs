'use strict';
// ml-modelo-sku-v1 (dono 17/12/2026, #975: kit 2 balanças SL0363DK2 travou por falta do Modelo; o Modelo só estava na balança avulsa).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
test('rascunho base do ML sempre manda Modelo: o do cadastro ou o SKU sem espaço', () => {
  const s = fs.readFileSync('services/agentMercadoLivreDraft.cjs', 'utf8');
  assert.match(s, /MODEL: texto\(row\.model_name, 120\) \|\| String\(row\.sku \|\| ''\)\.replace\(\/\\s\+\/g, ''\)\.toUpperCase\(\)\.slice\(0, 60\)/);
});
