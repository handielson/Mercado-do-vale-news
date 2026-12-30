// clique-meio-v1 (30/12/2026): botão do meio no card abre o produto em outra aba e não liga a rolagem do navegador.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
const src = ts.transpileModule(fs.readFileSync('utils/middleClick.ts', 'utf8'), { compilerOptions: { module: 'ESNext', target: 'ES2022' } }).outputText;
const { middleClickProps } = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);
const ev = (button) => { const e = { button, travou: false, parou: false, preventDefault() { e.travou = true; }, stopPropagation() { e.parou = true; } }; return e; };

test('meio: trava a rolagem e abre uma vez só', () => {
  const abertos = []; const p = middleClickProps(() => '/produto/1', (u) => abertos.push(u));
  const d = ev(1); p.onMouseDown(d); assert.equal(d.travou, true);
  const c = ev(1); p.onAuxClick(c); assert.deepEqual(abertos, ['/produto/1']); assert.equal(c.parou, true, 'o card de fora não abre de novo');
});
test('esquerdo e direito continuam iguais', () => {
  const abertos = []; const p = middleClickProps(() => '/x', (u) => abertos.push(u));
  for (const b of [0, 2]) { const d = ev(b); p.onMouseDown(d); p.onAuxClick(d); assert.equal(d.travou, false); }
  assert.deepEqual(abertos, []);
});
test('os cards da loja usam o clique do meio (grade, lista e lápis do admin)', () => {
  const m = fs.readFileSync('components/catalog/ModernProductCard.tsx', 'utf8');
  assert.equal(m.split('{...openCardInNewTab}').length - 1, 2); assert.equal(m.split('{...openEditInNewTab}').length - 1, 2);
  assert.equal(fs.readFileSync('components/catalog/ProductCard.tsx', 'utf8').split('{...openCardInNewTab}').length - 1, 2);
});
