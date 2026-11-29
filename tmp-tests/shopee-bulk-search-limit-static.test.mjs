import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync('pages/admin/settings/ShopeePage.tsx', 'utf8');

assert.doesNotMatch(
  page,
  /getProducts\(\{\s*limit:\s*500,\s*status:\s*'all'/,
  'Shopee bulk search must not be limited to the first 500 local products',
);

assert.match(
  page,
  // 29/11/2026: em vez de 5.000 de uma vez, pagina de 500 em 500 até 20.000 (fetchAllVpsProducts)
  /async function fetchAllVpsProducts[\s\S]{0,400}const pageSize = 500;[\s\S]{0,80}const maxProducts = 20000;[\s\S]{0,300}offset,/,
  'Shopee product loading should request a broad catalog so bulk search can find products beyond the first page',
);

console.log('shopee bulk search limit static check passed');
