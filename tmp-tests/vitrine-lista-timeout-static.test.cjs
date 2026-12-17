'use strict';
// vitrine-lista-timeout-v1 (dono 17/12/2026: "caiu as pesquisas e não encontra mais nada filtrando") +
// entrada-bling-429-v1 (LEY-1564 parou na Entrada com erro 500 na busca das variações no Bling).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
test('a lista de produtos da vitrine espera até 15 s; o resto continua com 3,5 s', () => {
  const s = fs.readFileSync('services/vpsApiService.ts', 'utf8');
  assert.match(s, /PUBLIC_STOREFRONT_TIMEOUT_MS = 3500/);
  assert.match(s, /PUBLIC_PRODUCT_LIST_TIMEOUT_MS = 15000/);
  assert.match(s, /\/\^\\\/products\(\\\?\|\$\)\/\.test\(path\)\) return PUBLIC_PRODUCT_LIST_TIMEOUT_MS/);
});
test('sem resposta da VPS o catálogo mostra erro, não a loja vazia', () => {
  const s = fs.readFileSync('services/catalogService.ts', 'utf8');
  assert.match(s, /throw new Error\('O catálogo demorou a responder\. Tente novamente\.'\)/);
});
test('busca no Bling espera o limite (429) e a Entrada tenta 3x a família', () => {
  assert.match(fs.readFileSync('services/blingService.ts', 'utf8'), /await fetchWith429Retry\(`\/api\/bling\?resource=products&page=/);
  const p = fs.readFileSync('components/entrada/ConferenciaBlingPanel.tsx', 'utf8');
  assert.match(p, /entrada-bling-429-v1/); assert.match(p, /if \(tentativa >= 3\) throw/);
});
