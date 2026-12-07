// product-archive-v1: arquivado some do site, do robô e da lista padrão do admin; aparece no filtro "Arquivado".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const read = file => fs.readFileSync(file, 'utf8');
const load = () => import('../utils/productArchive.mjs');
const rows = [{ id: 'a', status: 'active' }, { id: 'i', status: 'inactive' }, { id: 'x', status: 'archived' }];

test('lista padrão (Todos) esconde arquivado; filtro Arquivado mostra só eles', async () => {
  const { visibleProductsForStatusFilter } = await load();
  assert.deepEqual(visibleProductsForStatusFilter(rows, 'all').map(p => p.id), ['a', 'i']);
  assert.deepEqual(visibleProductsForStatusFilter(rows, 'archived').map(p => p.id), ['x']);
  assert.deepEqual(visibleProductsForStatusFilter(rows, 'inactive').map(p => p.id), ['i']);
});

test('site e robô tratam arquivado como indisponível', async () => {
  const { isUnavailableProductStatus } = await load();
  for (const s of ['inactive', 'Inativo', 'archived']) assert.equal(isUnavailableProductStatus(s), true);
  assert.equal(isUnavailableProductStatus('active'), false);
  const pdp = read('pages/store/PublicProductPage.tsx');
  assert.match(pdp, /isUnavailableProductStatus\(data\.status\)/);
  assert.match(read('utils/catalogMessageGenerator.ts'), /isUnavailableProductStatus\(/);
  // O robô (n8n) e o catálogo público buscam /products?status=active: o servidor só filtra por igualdade.
  const n8nSearch = read('scripts/n8n-focus-context.cjs');
  assert.match(n8nSearch, /products\?status=active/);
});

test('admin: filtro, card da família, lista e badge', () => {
  assert.match(read('components/products/ProductFilters.tsx'), /value=\{ProductStatus\.ARCHIVED\}>Arquivado</);
  assert.match(read('utils/field-standards.ts'), /ARCHIVED = 'archived'/);
  assert.match(read('hooks/adminProductFilters.ts'), /visibleProductsForStatusFilter\(filtered, filters\.status\)/);
  assert.match(read('pages/admin/products/ProductListPage.tsx'), /visibleProductsForStatusFilter\(allProducts, filters\.status === 'archived' \? 'archived' : 'all'\)/);
  assert.match(read('components/products/ProductList.tsx'), /isArchivedProduct\(product\)/);
  assert.match(read('components/products/productCardStatus.js'), /Arquivado/);
  assert.match(read('components/products/ProductCard.tsx'), /currentStatus === ProductStatus\.ARCHIVED/);
});

test('página do produto: Arquivar/Desarquivar com confirmação na própria página', () => {
  const panel = read('components/products/ProductArchivePanel.tsx');
  assert.doesNotMatch(panel, /window\.confirm|\bconfirm\(/);
  assert.match(panel, /Arquivar/); assert.match(panel, /Desarquivar/);
  assert.match(panel, /blockers/);
  assert.match(read('pages/admin/products/ProductDetailPage.tsx'), /<ProductArchivePanel/);
  assert.match(read('services/productArchiveService.ts'), /\/admin\/products\/\$\{encodeURIComponent\(productId\)\}\/(archive|unarchive)/);
});

test('importação do Bling não desarquiva (bling_id pode ser o mesmo de um cadastro ativo)', () => {
  const src = read('services/blingService.ts');
  assert.match(src, /product-archive-v1/);
  assert.match(src, /existing\.status === 'archived'/);
});

test('deploy da API registra as rotas por âncora', () => {
  const { patch, MARK } = require('../scripts/deploy-product-archive.cjs');
  const anchor = "require('./services/saleReturnServer.cjs').registerSaleReturnRoutes(fastify, {\n";
  const out = patch('a\n' + anchor + 'b\n');
  assert.match(out, /productArchiveServer\.cjs'\)\.registerProductArchiveRoutes\(fastify, \{ pool, getBearerAuthContext: getVpsBearerAuthContext \}\)/);
  assert.equal(patch(out), out); assert.equal(MARK, 'product-archive-v1');
  assert.throws(() => patch('sem âncora'));
});
