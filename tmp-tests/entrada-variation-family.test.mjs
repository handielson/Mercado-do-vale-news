import test from 'node:test';
import assert from 'node:assert/strict';
import { familyMembers, groupByMemory, memorySize, fixedFromMember, lineVariation, lineVariationText } from '../components/entrada/variationFamily.js';
import { createShortcutLine, toItems, addLines, emptyState } from '../components/entrada/entryList.js';

// entry-family-picker-v1: regra pura do seletor da família e da variação de cada linha.
const children = [
  { id: 'a', name: 'X Verde 8/256', sku: 'X-01', model_id: 'm', parent_id: 'P', stock_quantity: '1', price_cost: '90000.00', specs: { ram: '8GB', storage: '256GB', color: 'Verde' } },
  { id: 'b', name: 'X Preto 8/256', sku: 'X-02', model_id: 'm', parent_id: 'P', stock_quantity: null, specs: JSON.stringify({ ram: '8GB', storage: '256GB', color: 'Preto' }) },
  { id: 'c', name: 'X Azul 12/512', sku: 'X-03', model_id: 'm', parent_id: 'P', stock_quantity: 3, status: 'inactive', specs: { ram_fisica: '12GB', ram: '12GB+12GB', storage: '512GB', color: 'Azul' } },
  { id: 'd', name: 'X 4/128 1TB?', sku: 'X-04', model_id: 'm', parent_id: 'P', specs: { ram: '4GB', storage: '1TB', color: 'Rosa' } },
  { id: 'P', name: 'X', is_parent: 1 },
  { id: 'k', name: 'Kit', is_combo: 1, specs: {} },
  { id: 'o', name: 'Oferta', offer_type: 'quantity_kit', specs: {} },
];

test('familyMembers: tira pai, combo e oferta; lê memória (RAM física), cor, estoque, custo e hex', () => {
  const members = familyMembers(children, { colors: [{ name: 'verde', hex_code: '#00AA00' }], colorHex: n => (n === 'Preto' ? '#000000' : undefined) });
  assert.deepEqual(members.map(m => m.id), ['a', 'b', 'c', 'd']);
  const [a, b, c] = members;
  assert.deepEqual(a.specs, { ram: '8GB', storage: '256GB', color: 'Verde' });
  assert.equal(a.stock, 1); assert.equal(a.costCents, 90000); assert.equal(a.colorHex, '#00AA00');
  assert.equal(b.stock, 0); assert.equal(b.costCents, 0); assert.equal(b.colorHex, '#000000');
  assert.equal(c.specs.ram, '12GB'); assert.equal(c.active, false); assert.equal(c.colorHex, null);
});

test('groupByMemory: menor memória primeiro (TB > GB), cores em ordem alfabética', () => {
  const groups = groupByMemory(familyMembers(children));
  assert.deepEqual(groups.map(g => g.label), ['4GB / 1TB', '8GB / 256GB', '12GB / 512GB']);
  assert.deepEqual(groups[1].members.map(m => m.specs.color), ['Preto', 'Verde']);
  assert.equal(memorySize('1TB'), 1024);
  assert.equal(groupByMemory(familyMembers([{ id: 'z', specs: {} }]))[0].label, 'Sem memória informada');
});

test('fixedFromMember: troca na hora só entre celulares do mesmo modelo', () => {
  const [a] = familyMembers(children);
  const current = { id: 'b', name: 'X', isPhone: true, unitTracked: false, parentId: 'P', modelId: 'm' };
  const fixed = fixedFromMember(a, current);
  assert.equal(fixed.id, 'a'); assert.equal(fixed.isPhone, true); assert.equal(fixed.unitTracked, false);
  assert.equal(fixed.parentId, 'P'); assert.equal(fixed.costCents, 90000);
  assert.equal(fixedFromMember(a, { ...current, isPhone: false }), null, 'não celular: carrega pelo caminho normal (unidades)');
  assert.equal(fixedFromMember(a, { ...current, modelId: 'outro' }), null);
});

test('createShortcutLine guarda a variação na linha, fora do item; toItems não leva', () => {
  const line = createShortcutLine({ id: 'a', name: 'X Verde', sku: 'X-01', specs: { ram: '8GB', storage: '256GB', color: 'Verde' }, colorHex: '#0a0' }, { identity: { imei1: '863715061138763', imei2: null, serial: null }, quantity: 1 });
  assert.deepEqual(line.variation, { sku: 'X-01', ram: '8GB', storage: '256GB', color: 'Verde', colorHex: '#0a0' });
  assert.equal(lineVariationText(line.variation), '8GB/256GB · Verde · SKU X-01');
  const [item] = toItems(addLines(emptyState(), [line]));
  assert.equal(item.variation, undefined);
  assert.equal(item.product_id, 'a');
  // Sem nada para mostrar, a linha fica como antes.
  assert.equal('variation' in createShortcutLine({ id: 'p', name: 'Capa' }, { quantity: 1 }), false);
  assert.equal(lineVariation(null), null);
});
