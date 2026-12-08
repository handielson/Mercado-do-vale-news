'use strict';
// brand-warranty-phone-v1: garantia da marca só para celulares e tablets + busca da página Marcas.
// Uso: node --test tmp-tests/brand-warranty.test.cjs
// (BRAND_WARRANTY_REMOTE_DIR=<pasta com server.js/vps_server.js/vps_server.cjs da VPS> também testa o patch nas cópias reais)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const core = require('../services/brandWarranty.cjs');
const deployScript = require('../scripts/deploy-brand-warranty-phone.cjs');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const front = () => import(path.join(root, 'utils', 'brandWarranty.mjs'));

const samsung = { name: 'Samsung', warranty_days: 90, warranty_days_phone: 365 };
const xiaomi = { name: 'Xiaomi', warranty_days: 90, warranty_days_phone: null };

test('celular/tablet usa a garantia de celular; acessório fica na padrão', async () => {
  const f = await front();
  for (const fn of [core.brandWarrantyDays, f.brandWarrantyDays]) {
    assert.equal(fn(samsung, 'Smartphones'), 365);
    assert.equal(fn(samsung, 'Celulares'), 365);
    assert.equal(fn(samsung, 'Tablet'), 365);
    assert.equal(fn(samsung, 'Tablets'), 365);
    assert.equal(fn(samsung, 'Capinhas'), 90);
    assert.equal(fn(samsung, 'Suporte para Celulares'), 90);
    assert.equal(fn(samsung, 'Carregadores'), 90);
    assert.equal(fn(samsung, 'Canetas'), 90);
    assert.equal(fn(samsung, ''), 90);
    assert.equal(fn(samsung, undefined), 90);
    assert.equal(fn(xiaomi, 'Smartphones'), 90, 'sem garantia de celular = usa a padrão');
    assert.equal(fn({ warranty_days: 30, warranty_days_phone: '' }, 'Smartphones'), 30);
    assert.equal(fn(null, 'Smartphones'), null);
  }
});

test('front e servidor têm a mesma regra de categoria (igual a isSmartphoneCategory)', async () => {
  const f = await front();
  const smart = require('../services/smartphonePriceGroupsCore.cjs');
  assert.equal(String(f.PHONE_CATEGORY_RE), String(core.PHONE_CATEGORY_RE));
  for (const name of ['Smartphones', 'smartphone', 'Celulares', 'Celular', 'Tablet', 'Tablets', 'Tablet Kids', 'Capinhas', 'Suporte para Celulares',
    'Películas', 'Canetas', 'Celularx', 'Smartwatch', '', null]) {
    assert.equal(f.isPhoneCategoryName(name), core.isPhoneCategoryName(name), String(name));
    assert.equal(core.isPhoneCategoryName(name), smart.isSmartphoneCategory(name), String(name));
  }
  assert.equal(f.MAX_DAYS, core.MAX_DAYS);
});

test('SQL da garantia da marca: uma expressão só, com a mesma lista de categorias', () => {
  const sql = core.brandWarrantySql('p');
  assert.match(sql, /bw\.warranty_days_phone IS NOT NULL/);
  assert.match(sql, /bwc\.id = p\.category_id/);
  assert.match(sql, /CAST\(bw\.id AS CHAR\) = p\.brand OR bw\.name = p\.brand LIMIT 1/);
  assert.ok(sql.includes(core.PHONE_CATEGORY_SQL_RE));
  const re = new RegExp(core.PHONE_CATEGORY_SQL_RE);
  for (const name of ['smartphones', 'celulares', 'celular', 'tablet', 'tablets', 'tablet kids', 'capinhas', 'suporte para celulares', 'celularx'])
    assert.equal(re.test(name), core.isPhoneCategoryName(name), name);
  assert.match(core.brandWarrantySql('products'), /products\.category_id/);
  assert.throws(() => core.brandWarrantySql('p; DROP'), /alias/);
});

test('cadastro da marca: campo vazio = usa a padrão; sem o campo = não mexe; inválido = 400', () => {
  assert.deepEqual(core.brandPhoneDaysInput({ name: 'x' }), { provided: false, value: null });
  assert.deepEqual(core.brandPhoneDaysInput({ warranty_days_phone: null }), { provided: true, value: null });
  assert.deepEqual(core.brandPhoneDaysInput({ warranty_days_phone: '' }), { provided: true, value: null });
  assert.deepEqual(core.brandPhoneDaysInput({ warranty_days_phone: '365' }), { provided: true, value: 365 });
  for (const bad of [0, -1, 1.5, 'abc', 99999]) {
    assert.throws(() => core.brandPhoneDaysInput({ warranty_days_phone: bad }), e => e.statusCode === 400);
  }
});

test('página Marcas: busca por nome/slug sem acento e coluna com as duas garantias', async () => {
  const f = await front();
  const brands = [{ name: 'Samsung', slug: 'samsung' }, { name: 'Génerica', slug: 'generica' }, { name: 'Hecate (edifier)', slug: 'hecate-edifier' }, { name: 'Tp-link', slug: 'tp-link' }];
  assert.deepEqual(f.filterBrands(brands, 'SAMS').map(b => b.name), ['Samsung']);
  assert.deepEqual(f.filterBrands(brands, 'generica').map(b => b.name), ['Génerica']);
  assert.deepEqual(f.filterBrands(brands, 'GÊNERI').map(b => b.name), ['Génerica']);
  assert.deepEqual(f.filterBrands(brands, 'hecate-ed').map(b => b.name), ['Hecate (edifier)']);
  assert.equal(f.filterBrands(brands, '   ').length, 4);
  assert.equal(f.filterBrands(brands, 'zzz').length, 0);
  assert.equal(f.brandWarrantyLabel({ warranty_days: 90, warranty_days_phone: 365 }), '90 dias · celular 365 dias');
  assert.equal(f.brandWarrantyLabel({ warranty_days: 90, warranty_days_phone: null }), '90 dias');
  const page = read('pages/admin/settings/BrandsPage.tsx');
  assert.match(page, /filterBrands\(brands, search\)/);
  assert.match(page, /brandWarrantyLabel\(brand\)/);
  assert.match(page, /Pesquisar marca/);
  const modal = read('components/settings/BrandModal.tsx');
  assert.match(modal, /Garantia para celulares e tablets \(dias\)/);
  assert.match(modal, /warranty_days_phone: phoneValue/);
});

test('todos os lugares que calculam a garantia pela marca usam a regra central', () => {
  for (const file of ['services/mercadoLivrePublication.cjs', 'services/agentMercadoLivreDraft.cjs', 'services/agentMercadoLivreDescricao.cjs']) {
    const s = read(file);
    assert.ok(!/SELECT b\.warranty_days FROM brands/.test(s), `${file} ainda lê brands.warranty_days direto`);
    assert.match(s, /brandWarrantySql\('(p|products)'\)/, file);
  }
  for (const file of ['pages/pdv/PDVPage.tsx', 'pages/customers/CustomerDetailsPage.tsx', 'components/admin/sales/SaleDetailsModal.tsx'])
    assert.match(read(file), /resolveSaleItemWarrantyDays\(/, file);
  for (const file of ['pages/store/CartPage.tsx', 'components/catalog/ProductDetailsModal.tsx'])
    assert.match(read(file), /brandWarrantyDaysForProduct\(/, file);
  assert.match(read('pages/store/PublicProductPage.tsx'), /resolveProductWarrantyDays\(/);
  assert.match(read('components/products/ProductForm.tsx'), /brandWarrantyDaysFor\(warrantyBrand, categoryConfig\?\.__category_name\)/);
  assert.match(read('services/productWarranty.ts'), /from '\.\.\/utils\/brandWarranty\.mjs'/);
  assert.match(read('services/brands.ts'), /warranty_days_phone: phoneDays\(row\.warranty_days_phone\)/);
});

const FIXTURE = [
  'async function a(){ const [r] = await pool.query(',
  '    `SELECT id,',
  ...Array.from({ length: 5 }, () => `       ${deployScript.OLD_SUBQUERY},`),
  '       1 FROM products`); }',
  "fastify.get('/brands', async () => { const [rows] = await pool.query(",
  '    `SELECT id, name, slug, logo_url, warranty_days, active FROM brands ORDER BY name`',
  '  ); return rows; });',
  "fastify.post('/brands', async (req, reply) => {",
  '  const b = req.body;',
  '  await pool.query(',
  '    `INSERT INTO brands (id, name, slug, active, warranty_days, logo_url, company_id)',
  '     VALUES (?, ?, ?, ?, ?, ?, ?)',
  '     ON DUPLICATE KEY UPDATE',
  '       name=VALUES(name), slug=VALUES(slug), active=VALUES(active),',
  '       warranty_days=VALUES(warranty_days), logo_url=VALUES(logo_url)`,',
  '    [b.id, b.name, b.slug || null, b.active ? 1 : 1, b.warranty_days || 90, b.logo_url || null, b.company_id || null]',
  '  ); });',
  "fastify.put('/brands/:id', async (req, reply) => {",
  '  const b = req.body;',
  '  await pool.query(',
  '    `UPDATE brands SET name=?, slug=?, active=?, warranty_days=?, logo_url=? WHERE id=?`,',
  '    [b.name, b.slug || null, b.active ? 1 : 1, b.warranty_days || 90, b.logo_url || null, req.params.id]',
  '  ); });',
].join('\n');

test('deploy: patch do server.js troca as 5 consultas e as rotas /brands, e é idempotente', () => {
  const out = deployScript.patch(FIXTURE);
  assert.equal(out.split(deployScript.OLD_SUBQUERY).length - 1, 0);
  assert.equal(out.split(deployScript.NEW_SUBQUERY).length - 1, 5);
  assert.match(out, /warranty_days, warranty_days_phone, active FROM brands/);
  assert.match(out, /warranty_days_phone=IF\(\?, VALUES\(warranty_days_phone\), warranty_days_phone\)/);
  assert.match(out, /warranty_days_phone=IF\(\?, \?, warranty_days_phone\)/);
  assert.equal(deployScript.patch(out), out);
  // placeholders x parâmetros
  const post = out.slice(out.indexOf("fastify.post('/brands'"), out.indexOf("fastify.put('/brands/:id'"));
  const put = out.slice(out.indexOf("fastify.put('/brands/:id'"));
  for (const [name, block, start, total] of [['POST', post, '[b.id', 9], ['PUT', put, '[b.name', 8]]) {
    const sql = block.match(/`(INSERT|UPDATE)[\s\S]*?`/)[0];
    const params = block.slice(block.indexOf(start), block.indexOf(']', block.indexOf(start)) + 1);
    assert.equal((sql.match(/\?/g) || []).length, total, `${name}: placeholders`);
    assert.equal(params.split(',').length, total, `${name}: parâmetros`);
  }
  assert.throws(() => deployScript.patch(FIXTURE.replace(deployScript.OLD_SUBQUERY, 'x')), /esperado 5/);
  assert.deepEqual(deployScript.MODULES, ['services/brandWarranty.cjs', 'services/mercadoLivrePublication.cjs', 'services/agentMercadoLivreDraft.cjs', 'services/agentMercadoLivreDescricao.cjs']);
});

const remoteDir = process.env.BRAND_WARRANTY_REMOTE_DIR;
test('deploy: patch nas cópias reais da VPS', { skip: !remoteDir }, () => {
  for (const file of ['server.js', 'vps_server.js', 'vps_server.cjs']) {
    const out = deployScript.patch(fs.readFileSync(path.join(remoteDir, file), 'utf8'));
    assert.equal(out.split(deployScript.NEW_SUBQUERY).length - 1, 5, file);
    assert.ok(out.includes(deployScript.MARK), file);
  }
});
