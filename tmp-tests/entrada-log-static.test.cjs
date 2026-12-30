'use strict';
// entrada-log-v1 + entrada-variacoes-import-v1 (dono 17/12/2026: "coloque o log copiável para identificar o erro";
// LEY-180 entrou no MdV sem as variações LEY-180PRE/BRA → "LEY-180PRE não apareceu no MdV depois da importação").
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'components/entrada/ConferenciaBlingPanel.tsx'), 'utf8');
test('Entrada tem log copiável com os passos e as falhas', () => {
  assert.match(src, /entrada-log-v1/);
  assert.match(src, /Copiar log/);
  assert.match(src, /navigator\.clipboard\.writeText/);
  assert.match(src, /aria-label="Log da entrada"/);
  assert.match(src, /const marcar = [^\n]*logar\(/, 'cada passo vai para o log');
  assert.match(src, /const falha = /);
  assert.doesNotMatch(src, /setErro\(erroTexto\(err\)\)/, 'erro de catch passa pelo log (falha)');
});
test('Importação de produto com variações manda a família do Bling junto', () => {
  assert.match(src, /entrada-variacoes-import-v1/);
  assert.match(src, /searchBlingProducts\(sku\)/);
  assert.match(src, /importBlingProducts\(\[bp\], DEFAULT_ENABLED_FIELDS, catId, \(\) => \{\}, undefined, false, familia, \{ keepExisting: soNovas \}\)/);
});
