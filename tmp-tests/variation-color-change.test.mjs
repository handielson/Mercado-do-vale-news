// variation-color-change-v1: trocar Azul -> Preto numa variação (caso POCO0002-03, 07/12/2026) não pode deixar
// duas "Preto" na família, nem nome/slug/foto da cor antiga. Também confere que API e formulário usam a regra.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { planVariationColorChange, swapVariationColorImages, renameVariationForColor, reslugVariationForColor } = await import(path.join(root, 'services/variationColorChange.mjs'));

const MODEL = 'f3899ce8-65b9-4bdb-b562-71a30b13f87a';
const AZUL = '97980068-aa18-4b34-b20c-c1d91c92ed4f', PRETO = 'ea50a6df-dd01-4245-b1de-8b28313e9d6a', VERDE = '9cf13afc-eb25-4d7b-8f41-024ff35e008d';
const img = (color, n) => `https://api.xiaomipetrolina.com.br/images/model-color/${MODEL}/${color}-foto${n}.jpg`;
const azulImgs = [img(AZUL, 1), img(AZUL, 2)], pretoImgs = [img(PRETO, 1), img(PRETO, 2)];
const colorIds = { azul: AZUL, preto: PRETO, verde: VERDE };
const PARENT = '1a3b9c8f-34f3-42cd-a271-b0cf4ea071ef';
const specs = (color) => ({ color, ram: '8GB', storage: '256GB', version: 'Global', condition: '' });
const before = { id: 'p03', sku: 'POCO0002-03', parent_id: PARENT, model_id: MODEL, is_parent: 0,
  name: 'Poco C95 Pro - Azul / 8GB / 256GB - POCO0002-03', slug: 'poco-c95-pro-azul-8gb-256gb', specs: specs('Azul'), images: azulImgs };
const verde = { id: 'p01', sku: 'POCO0002-01', parent_id: PARENT, status: 'active', specs: specs('Verde') };
const preto02 = { id: 'p02', sku: 'POCO0002-02', parent_id: PARENT, status: 'active', specs: JSON.stringify(specs('Preto')) };
let failures = 0;
const test = (name, fn) => { try { fn(); console.log('ok -', name); } catch (error) { failures += 1; console.log('FALHA -', name, '\n ', error.message); } };

// O que o dono fez: na edição da variação trocou só a cor (o nome ficou sem a cor e a foto ficou a azul).
const incoming = { ...before, name: 'Poco C95 Pro', specs: specs('Preto') };

test('família já tem Preto 8/256 ativo: bloqueia (não deixa duas Preto)', () => {
  const plan = planVariationColorChange({ before, incoming, siblings: [verde, preto02], colorIds, nextColorImages: pretoImgs, modelName: 'Poco C95 Pro' });
  assert.equal(plan.changed, true);
  assert.equal(plan.conflict?.sku, 'POCO0002-02');
  assert.match(plan.error, /POCO0002-02/);
});

test('sem outra Preto ativa: nome, slug e foto passam para Preto', () => {
  const plan = planVariationColorChange({ before, incoming, siblings: [verde, { ...preto02, status: 'inactive' }], colorIds, nextColorImages: pretoImgs, modelName: 'Poco C95 Pro' });
  assert.equal(plan.conflict, null);
  assert.equal(plan.patch.name, 'Poco C95 Pro - Preto / 8GB / 256GB - POCO0002-03');
  assert.equal(plan.patch.slug, 'poco-c95-pro-preto-8gb-256gb');
  assert.deepEqual(plan.patch.images, pretoImgs);
  assert.ok(!plan.patch.images.some((url) => url.includes(AZUL)), 'nenhuma foto azul pode sobrar');
});

test('nome com a cor antiga só troca a cor', () => {
  assert.equal(renameVariationForColor({ name: before.name, previousColor: 'Azul', nextColor: 'Preto', specs: specs('Preto'), sku: 'POCO0002-03' }), 'Poco C95 Pro - Preto / 8GB / 256GB - POCO0002-03');
  assert.equal(renameVariationForColor({ name: 'Redmi Azul Celeste - Azul / 4GB', previousColor: 'Azul', nextColor: 'Verde', specs: {} }).includes('Verde'), true);
  assert.equal(reslugVariationForColor({ slug: 'redmi-15-azul-gelo-8gb', previousColor: 'Azul Gelo', nextColor: 'Preto' }), 'redmi-15-preto-8gb');
});

test('foto própria fica, com aviso e sugestão da foto da cor nova', () => {
  const own = ['https://api.xiaomipetrolina.com.br/images/products/x/img-1.jpg'];
  const media = swapVariationColorImages({ images: own, modelId: MODEL, previousColorId: AZUL, nextColorId: PRETO, nextColorImages: pretoImgs });
  assert.deepEqual(media.images, own);
  assert.match(media.warning, /cor antiga/);
  assert.equal(media.suggestion, pretoImgs[0]);
});

test('sem foto da cor nova no modelo: avisa que a foto ficou da cor antiga', () => {
  const media = swapVariationColorImages({ images: azulImgs, modelId: MODEL, previousColorId: AZUL, nextColorId: PRETO, nextColorImages: [] });
  assert.deepEqual(media.images, azulImgs);
  assert.match(media.warning, /cor antiga/);
});

test('mesma cor (ou pai): nada muda', () => {
  assert.equal(planVariationColorChange({ before, incoming: { ...before }, siblings: [] }).changed, false);
  assert.equal(planVariationColorChange({ before: { ...before, is_parent: 1 }, incoming, siblings: [] }).changed, false);
});

test('API: PUT /products/:id passa pela regra (patch por âncora) e o formulário também', () => {
  const deploy = readFileSync(path.join(root, 'scripts/deploy-variation-color-change.cjs'), 'utf8');
  assert.match(deploy, /variation-color-change-v1/);
  const server = readFileSync(path.join(root, 'services/variationColorChangeServer.cjs'), 'utf8');
  assert.match(server, /planVariationColorChange/);
  const form = readFileSync(path.join(root, 'components/products/ProductForm.tsx'), 'utf8');
  assert.match(form, /variation-color-change-v1/);
  assert.match(form, /planVariationColorChange/);
});

test('página do modelo e lista de produtos não mostram a variação inativa sem aparelho (sem "Preto (0 un.)" duplicado)', () => {
  const page = readFileSync(path.join(root, 'pages/admin/products/ModelProductAggregatorPage.tsx'), 'utf8');
  assert.match(page, /variation-color-change-v1/);
  assert.match(page, /String\(product\.status \|\| ''\) === 'inactive' && !\(allUnitLists\[index\] \|\| \[\]\)\.length/);
  assert.match(page, /products: shownProducts,/);
  const list = readFileSync(path.join(root, 'components/products/ProductList.tsx'), 'utf8');
  assert.match(list, /=== 'inactive' && !\(Number\(product\.stock_quantity\) > 0\)\) continue;/);
});

if (failures) { console.log(`${failures} falha(s)`); process.exit(1); }
console.log('variation-color-change: tudo ok');
