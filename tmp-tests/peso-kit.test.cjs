'use strict';
// peso-kit-pelicula-v1 (dono, 23/12/2026: película = 23 g). O kit conta a embalagem uma vez só.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { pesoBrutoKit, pesoLiquidoKit, ehPelicula } = require('../services/pesoKit.cjs');
const { payloadBling } = require('../services/kitBlingCreate.cjs');
const pel = 'Película 3D para Redmi 14C | Poco C75';

test('3 películas + capa: 205 g (antes 1,036 kg)', () => {
  assert.equal(pesoBrutoKit([{ nome: 'Capa Case de Silicone', peso: 0.136, q: 1 }, { nome: pel, peso: 0.3, q: 3 }]), 0.205);
});
test('só películas: embalagem de uma + 23 g por película extra', () => {
  assert.equal(pesoBrutoKit([{ nome: pel, peso: 0.3, q: 5 }]), 0.192);
  assert.equal(pesoLiquidoKit([{ nome: pel, peso: 0.2, q: 5 }]), 0.115);
});
test('sem película nada muda; tablet e hidrogel usam o peso do cadastro', () => {
  assert.equal(pesoBrutoKit([{ nome: 'Cabo USB', peso: 0.05, q: 10 }]), 0.5);
  assert.ok(ehPelicula('Pelicula 9D para iPhone')); assert.ok(!ehPelicula('Pelicula 3D para Tablet Poco PAD 12.1"'));
  assert.ok(!ehPelicula('Película de Hidrogel 50 Unidades')); assert.ok(!ehPelicula('Capa com película'));
});
test('o kit do Bling usa a mesma conta', () => {
  const p = payloadBling({ id: 1, nome: pel, pesoLiquido: 0.2, pesoBruto: 0.3 }, { n: 5, nome: 'Kit', sku: 'XK5', precoCents: 100, descricaoCurta: '' });
  assert.deepEqual([p.pesoLiquido, p.pesoBruto], [0.115, 0.192]);
});
test('as 3 rotas usam a conta e o deploy leva o arquivo', () => {
  for (const f of ['services/comboAuto.cjs', 'services/kitBlingCreate.cjs', 'services/kitAutoServer.cjs']) assert.match(fs.readFileSync(require.resolve(`../${f}`), 'utf8'), /pesoKit\.cjs/);
  for (const f of ['deploy-kits-auto', 'deploy-combos-auto', 'deploy-combos-familia']) assert.ok(require(`../scripts/${f}.cjs`).MODULES.includes('services/pesoKit.cjs'));
});
