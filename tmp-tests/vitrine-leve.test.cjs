'use strict';
// vitrine-leve-v1 + bling-busca-429-v1 + celulares-primeiro-v1 (dono 17/12/2026: "faça a melhoria e coloque os celulares para serem a primeira opção").
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { patch, MARK, ANCHOR } = require('../scripts/deploy-vitrine-leve.cjs');
const { registerProductReadPrivacy } = require('../services/productReadPrivacy.cjs');
async function rodar(url, payload) {
  let hook; const fastify = { addHook: (n, f) => { hook = f; } };
  registerProductReadPrivacy(fastify, { getAuth: async () => null });
  const [path, q = ''] = url.split('?');
  const request = { method: 'GET', url, headers: {}, query: Object.fromEntries(new URLSearchParams(q)) };
  return hook(request, { header() {} }, payload);
}
test('lista da loja com ?vitrine=1 sai sem catalog_description; sem o parâmetro continua igual', async () => {
  const item = () => ({ id: 'p1', name: 'X', description: '<p>d</p>', parent_description: '<p>pai</p>' });
  const leve = await rodar('/products?compact=true&vitrine=1', [item()]);
  assert.ok(!('catalog_description' in leve[0])); assert.ok(!('parent_description' in leve[0])); assert.strictEqual(leve[0].description, '<p>d</p>');
  const normal = await rodar('/products?compact=true', [item()]);
  assert.ok('catalog_description' in normal[0]);
  const um = await rodar('/products/p1?vitrine=1', item());
  assert.ok('catalog_description' in um, 'produto aberto continua com a descrição da loja');
});
test('busca do Bling: 429 antes da busca solta, só uma vez e só onde tem a âncora', () => {
  const src = `a\n${ANCHOR}\nb`;
  const out = patch(src);
  assert.match(out, new RegExp(MARK)); assert.match(out, /reply\.code\(429\)/);
  assert.ok(out.indexOf(MARK) < out.indexOf(ANCHOR));
  assert.strictEqual(patch(out), out);
  assert.strictEqual(patch('sem ancora'), 'sem ancora');
});
test('a loja pede ?vitrine=1 e Celulares vem logo depois de TODOS', () => {
  assert.match(fs.readFileSync('services/vpsApiService.ts', 'utf8'), /qs\.set\('vitrine', +'1'\)/);
  assert.strictEqual((fs.readFileSync('services/catalogService.ts', 'utf8').match(/vitrine: true/g) || []).length, 2);
  const nav = fs.readFileSync('components/catalog/CategoryNav.tsx', 'utf8');
  assert.match(nav, /celulares-primeiro-v1/); assert.match(nav, /\.sort\(\(a, b\) => Number\(ehCelulares\(b\.name\)\) - Number\(ehCelulares\(a\.name\)\)\)/);
});
