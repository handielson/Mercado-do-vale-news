import assert from 'node:assert/strict';
import {
  blingUpdateRow,
  buildBlingImportSelection,
  expandBlingSearchFamilies,
  expandBlingSelectionIds,
  inheritFromFamily,
  mergeBlingUpdate,
  ownVariationImages,
  toggleBlingSelectionGroup,
} from '../services/blingVariationImport.ts';

const products = [
  { id: 10, formato: 'V', nome: 'Pai', codigo: 'PAI', stock_quantity: 0 },
  { id: 11, nome: 'Vermelho', codigo: 'VERM', stock_quantity: 2, variacao: { produtoPai: { id: 10 } } },
  { id: 12, nome: 'Azul', codigo: 'AZUL', stock_quantity: 0, variacao: { produtoPai: { id: 10 } } },
  { id: 20, formato: 'S', nome: 'Simples', codigo: 'SIMPLES', stock_quantity: 1 },
];

const parentOnly = buildBlingImportSelection([products[0]], products);
assert.deepEqual(parentOnly.products.map((product) => product.id), [10, 11, 12]);

const fullGroup = buildBlingImportSelection([products[1]], products);
assert.deepEqual(fullGroup.products.map((product) => product.id), [10, 11, 12]);

const missingParent = buildBlingImportSelection(
  [{ id: 11, variacao: { produtoPai: { id: 99 } } }],
  [{ id: 11, variacao: { produtoPai: { id: 99 } } }],
);
assert.deepEqual(missingParent.missingParentIds, [99]);

assert.deepEqual([...expandBlingSelectionIds([11], products)], [10, 11, 12]);
assert.deepEqual([...expandBlingSelectionIds([10], products)], [10, 11, 12]);
assert.deepEqual([...toggleBlingSelectionGroup([], 10, products)], [10, 11, 12]);
assert.deepEqual([...toggleBlingSelectionGroup([], 11, products)], [10, 11, 12]);
assert.deepEqual([...toggleBlingSelectionGroup([10, 11, 12], 11, products)], []);
assert.deepEqual([...toggleBlingSelectionGroup([10, 11, 12], 10, products)], []);

const searchedFamily = await expandBlingSearchFamilies([products[0]], async id => {
  assert.equal(id, 10);
  return { id: 10, variacoes: [products[1], products[2]] };
});
assert.deepEqual(searchedFamily.map(p => p.id), [10, 11, 12]);
assert.deepEqual([...expandBlingSelectionIds([11], searchedFamily)], [10, 11, 12]);
const deduped = await expandBlingSearchFamilies([products[0], products[1]], async () => ({ data: { variacoes: [products[1], products[2]] } }));
assert.equal(deduped.length, 3);
await assert.rejects(expandBlingSearchFamilies([products[0]], async () => ({})), /variações/);
await assert.rejects(expandBlingSearchFamilies([products[0]], async () => { throw new Error('429'); }), /429/);
assert.deepEqual(await expandBlingSearchFamilies([products[3]], async () => { throw new Error('Não deve consultar produto simples'); }), [products[3]]);

console.log('bling variation import tests passed');

// cores-novas-v1 (30/12/2026, CSRC855G): importar cor nova não pode apagar foto, ficha do ML e dados do pai que já existe
const noMdv = { images: ['https://x/pai1.png', 'https://x/pai2.png'], specs: { mercado_livre: { attributes: [1] }, color: 'Azul' }, meta_title: 'Capa' };
const merged = mergeBlingUpdate(noMdv, { name: 'Capa', images: ['https://bling/1.jpg?x=1'], image_url: 'https://bling/1.jpg', specs: { bling_id: 1 }, meta_title: '', description: null });
assert.equal('images' in merged, false); assert.equal('image_url' in merged, false); assert.equal('meta_title' in merged, false); assert.equal('description' in merged, false);
assert.deepEqual(merged.specs, { mercado_livre: { attributes: [1] }, color: 'Azul', bling_id: 1 });
assert.deepEqual(mergeBlingUpdate({ images: [] }, { images: ['https://bling/1.jpg'] }).images, ['https://bling/1.jpg']);
assert.deepEqual(ownVariationImages(['https://b/pai.jpg?s=2', 'https://b/cor.jpg'], ['https://b/pai.jpg?s=1']), ['https://b/cor.jpg']);
const herdada = inheritFromFamily({ model_id: null, specs: { color: 'Roxo' } }, { model_id: 'm1', brand_id: 'b1', specs: noMdv.specs });
assert.equal(herdada.model_id, 'm1'); assert.equal(herdada.brand_id, 'b1'); assert.equal(herdada.specs.color, 'Roxo'); assert.deepEqual(herdada.specs.mercado_livre, { attributes: [1] });
const linha = blingUpdateRow({ ...noMdv, id: 'p', name: 'Capa', price_cost: 487, video_url: 'v', offer_type: 'quantity_kit', shopee_strategy: 'separate_item' }, merged);
assert.equal(linha.id, 'p'); assert.equal(linha.offer_type, 'quantity_kit'); assert.equal(linha.shopee_strategy, 'separate_item');
for (const k of ['images', 'price_cost', 'video_url', 'meta_title']) assert.equal(k in linha, false, `${k} não vai no lote: o banco mantém`);
import fs from 'node:fs';
const servico = fs.readFileSync(new URL('../services/blingService.ts', import.meta.url), 'utf8');
const importar = servico.slice(servico.indexOf('export async function importBlingProducts('), servico.indexOf('syncProducts(vpsRows)'));
assert.ok(importar.length > 1000); assert.equal(/vpsApiService\.updateProduct\(/.test(importar), false, 'o PUT troca a linha inteira: a importação não pode usar');
