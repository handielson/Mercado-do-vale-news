'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { passoSeo } = require('../services/entradaConferenciaServer.cjs');

test('passo de SEO: 85+ ok com a nota; abaixo = a Rafa reescreve (azul); sem nota ou inativo = sem passo', () => {
  assert.strictEqual(passoSeo(null), null);
  assert.strictEqual(passoSeo({ nota: 50, problemas: [] }, false), null);
  const ok = passoSeo({ nota: 92, problemas: ['img-sem-alt'] });
  assert.strictEqual(ok.estado, 'ok'); assert.strictEqual(ok.nota, 92); assert.match(ok.det, /foto sem texto alternativo/);
  const baixa = passoSeo({ nota: 65, problemas: ['titulo-repetido', 'descricao-repetida'] });
  assert.strictEqual(baixa.estado, 'fazendo'); assert.match(baixa.det, /Rafa/); assert.match(baixa.log, /título igual/);
});
test('card mostra o selo SEO com a cor da nota e a rota recebe as notas', () => {
  const card = fs.readFileSync('components/products/ProductCard.tsx', 'utf8');
  assert.strictEqual((card.match(/SEO \{notaSeo\}/g) || []).length, 2);
  assert.match(fs.readFileSync('services/produtoStatus.ts', 'utf8'), /export function corNotaSeo/);
  assert.match(fs.readFileSync('services/entradaConferenciaServer.cjs', 'utf8'), /'\/agent\/monitor\/seo\/notas'/);
});
