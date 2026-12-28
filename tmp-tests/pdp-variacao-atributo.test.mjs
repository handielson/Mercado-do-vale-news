// pdp-variacao-atributo-v1: variação que muda por conector, kit, tamanho etc. não some da página do produto.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cartVariationText, labelProductVariants } from '../pages/store/productVariantAttribute.js';

const v = (sku, specs, extra = {}) => ({ id: sku, sku, parent_id: 'pai', name: 'Produto', specs, ...extra });
const labels = (items) => labelProductVariants(items).map((x) => x.label);
const titles = (items) => labelProductVariants(items).map((x) => x.attribute?.title);

const ca39 = [v('CA39-2', { conector: 'Lightning', potencia: '30W' }), v('CA39-3', { conector: 'Tipo-C', potencia: '30W' })];
assert.deepEqual(labels(ca39), ['Lightning', 'Tipo-C']);
assert.deepEqual(titles(ca39), ['Conector', 'Conector']);
assert.deepEqual(labels([v('K2', { kit: '2 peças' }), v('K10', { kit: '10 peças' })]), ['2 peças', '10 peças']);
assert.deepEqual(labels([v('P32', { 'memória': '32GB' }), v('P64', { 'memória': '64GB' })]), ['32GB', '64GB']);
assert.deepEqual(labels([v('M23', { mah: '2300' }), v('M36', { mah: 3600 })]), ['2300 mAh', '3600 mAh']);
assert.deepEqual(labels([v('SM', { aro: 'Não' }), v('CM', { aro: 'Sim' })]), ['Aro: Não', 'Aro: Sim']);
// cor igual e tamanho diferente
assert.deepEqual(labels([v('A', { color: 'Preto', size: '1m' }), v('B', { color: 'Preto', size: '2m' })]), ['Preto · 1m', 'Preto · 2m']);
// sem nenhum atributo conhecido: o SKU separa
assert.deepEqual(labels([v('X-1', {}), v('X-2', {})]), ['X-1', 'X-2']);
// cor continua como antes; o mesmo atributo em todas não entra no rótulo
assert.deepEqual(labels([v('A', { color: 'Preto', conector: 'Tipo-C' }), v('B', { color: 'Azul', conector: 'Tipo-C' })]), ['Preto', 'Azul']);
// celular repetido (mesma cor e memória) segue junto num botão só
const fone = { color: 'Preto', ram: '8GB', storage: '256GB' };
assert.deepEqual(labels([v('R1', { ...fone, chip: 'Nano' }), v('R2', { ...fone, chip: 'Dual' })]), ['Preto - 256GB - RAM 8GB', 'Preto - 256GB - RAM 8GB']);
assert.deepEqual(labels([v('U', {})]), ['Padrão']);

assert.equal(cartVariationText(ca39[1]), 'Conector: Tipo-C');
assert.equal(cartVariationText(v('A', { color: 'Preto', conector: 'Tipo-C' })), '');
assert.equal(cartVariationText({ id: 1, specs: { conector: 'Tipo-C' } }), '', 'produto sem família não muda');

const read = (f) => fs.readFileSync(new URL(`../pages/store/${f}`, import.meta.url), 'utf8');
assert.match(read('PublicProductPage.tsx'), /labelProductVariants\(/);
assert.match(read('PublicProductPage.tsx'), /_variantAttribute/);
assert.match(read('CartPage.tsx'), /cartVariationText\(item\.product\)/);
assert.match(read('CheckoutPage.tsx'), /cartVariationText\(i\.product\)/);
assert.match(read('PublicProductPage.tsx'), /canonicalRouteTarget !== slug && !isVariationLink/, 'o link da variação não perde o final');
console.log('ok pdp-variacao-atributo');
