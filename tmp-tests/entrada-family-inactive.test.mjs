// entry-family-active-only-v1 (07/12/2026, pedido do dono): o seletor da família e o "Trocar" da Entrada não mostram
// variação inativa (ex.: POCO0002-02 inativa aparecia como "Preto · inativa"). A variação aberta na tela fica, mesmo inativa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { familyMembers, selectableFamilyMembers } from '../components/entrada/variationFamily.js';

const children = [
  { id: 'a', sku: 'X-01', status: 'active', specs: { ram: '8GB', storage: '256GB', color: 'Verde' } },
  { id: 'b', sku: 'X-02', status: 'inactive', specs: { ram: '8GB', storage: '256GB', color: 'Preto' } },
  { id: 'c', sku: 'X-03', specs: { ram: '8GB', storage: '256GB', color: 'Azul' } },
];

test('seletor da família: só variações ativas', () => {
  assert.deepEqual(selectableFamilyMembers(familyMembers(children)).map(m => m.id), ['a', 'c']);
});

test('a variação aberta na tela continua, mesmo inativa', () => {
  assert.deepEqual(selectableFamilyMembers(familyMembers(children), 'b').map(m => m.id), ['a', 'b', 'c']);
});

test('reativada aparece normal', () => {
  const reativada = children.map(c => (c.id === 'b' ? { ...c, status: 'active' } : c));
  assert.deepEqual(selectableFamilyMembers(familyMembers(reativada)).map(m => m.id), ['a', 'b', 'c']);
});

test('a página da Entrada passa a família pelo filtro', () => {
  const page = readFileSync(new URL('../pages/admin/entrada/CatalogEntryPage.tsx', import.meta.url), 'utf8');
  assert.match(page, /selectableFamilyMembers\(/);
});
