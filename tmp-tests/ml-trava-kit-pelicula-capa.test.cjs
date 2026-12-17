'use strict';
// ml-trava-kit-pelicula-capa-v1 (dono 17/12/2026, "3 ok"): kit película + capa parado só no ML até a correção do Modelo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { travaSoMl } = require('../services/agentMercadoLivreDraft.cjs');
test('kit película + capa fica fora do ML; outros produtos seguem; dá para liberar', () => {
  assert.match(travaSoMl({ name: 'Kit 3 Películas + Capa Compatível Com Redmi Note 7 Dourado', is_combo: 1 }), /parado no ML/);
  assert.strictEqual(travaSoMl({ name: 'Capa Silicone Redmi Note 13', is_combo: 0 }), '');
  assert.strictEqual(travaSoMl({ name: 'Kit 3 Películas 3D Redmi Note 13', is_combo: 1 }), '');
  process.env.ML_LIBERA_KIT_PELICULA_CAPA = '1';
  assert.strictEqual(travaSoMl({ name: 'Kit 3 Películas + Capa Redmi 9A', is_combo: 1 }), '');
  delete process.env.ML_LIBERA_KIT_PELICULA_CAPA;
});
test('a trava vale nos candidatos, no rascunho e na publicação do ML (não nos kits nem na Shopee)', () => {
  const d = fs.readFileSync('services/agentMercadoLivreDraft.cjs', 'utf8'); const p = fs.readFileSync('services/agentMercadoLivrePublish.cjs', 'utf8');
  assert.match(d, /!motivoExclusao\(r, ctx\) && !travaSoMl\(r\)/);
  assert.match(d, /motivoExclusao\(row, await contexto\(\)\) \|\| travaSoMl\(row\)/);
  assert.match(p, /naoPostar \}\) \|\| travaSoMl\(produto\)/);
  assert.doesNotMatch(fs.readFileSync('services/agentShopeeDraft.cjs', 'utf8'), /travaSoMl/);
});
