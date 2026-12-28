// fotos-sem-mistura-v1 (dono, 28/12/2026): a foto de uma variação nunca aparece na outra.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveProductFamilyImages as fotos } from '../services/productFamilyImages.js';

const pai = ['capa.png', 'azul1.png', 'branco1.png'];
const v = (id, specs, images = []) => ({ id, parent_id: 'p', name: 'Fone', images, specs, parent_images: pai });

test('variação sem foto própria mostra só a capa do pai (LE-0239 rosa)', () => {
  const rosa = v('r', { color: 'Rosa' }); const azul = v('a', { color: 'Azul' }, ['azul1.png']);
  assert.deepEqual(fotos(rosa, [azul], true), ['capa.png']);
  assert.deepEqual(fotos({ ...rosa, specs: '{"color":"Rosa"}' }, [azul], true), ['capa.png']);
});
test('sem capa no pai, não pega a foto de outra cor', () => {
  const sem = (x) => ({ ...x, parent_images: [] });
  assert.deepEqual(fotos(sem(v('r', { color: 'Verde' })), [sem(v('b', { color: 'Branco' }, ['branco1.png']))], true), []);
});
test('mesma cor em outra memória continua valendo', () => {
  const g = (id, storage, im) => v(id, { color: 'Azul', storage }, im);
  assert.deepEqual(fotos(g('1', '128GB', []), [g('2', '256GB', ['cel-azul.png'])], true), ['cel-azul.png']);
});
test('cada conector com as fotos dele (CA39)', () => {
  const l = v('l', { conector: 'Lightning' }, ['light.png']); const c = v('c', { conector: 'Tipo-C' }, ['tipoc.png']);
  assert.deepEqual(fotos(l, [c], true), ['light.png']); assert.deepEqual(fotos(c, [l], true), ['tipoc.png']);
  assert.deepEqual(fotos({ ...l, images: [] }, [c], true), ['capa.png'], 'sem cor no cadastro também não pega a da irmã');
});
test('o que não muda: capa da família no catálogo, herança escolhida e produto sem família', () => {
  assert.deepEqual(fotos(v('r', { color: 'Rosa' }), [], false), pai);
  assert.deepEqual(fotos(v('r', { color: 'Rosa' }), [], true, { parentFirst: true }), pai);
  assert.deepEqual(fotos(v('r', { color: 'Rosa', _inherit_parent_images: true }), [], true), pai);
  assert.deepEqual(fotos({ id: 'x', name: 'Cabo', images: ['x.png'], specs: {} }, [], true), ['x.png']);
});
