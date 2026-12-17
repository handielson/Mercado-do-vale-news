'use strict';
// novos-primeiro-v1 (dono 16/12/2026, LEY-28K3: "continua sem postar"): o que entrou pela Entrada nos últimos 7 dias, e os kits
// montados com ele, passa na frente das filas da Shopee (avulsos e kits), do TikTok e do ML. Os kits mais novos vêm antes dos antigos.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const SQL = /FROM entrada_conferencias ec WHERE ec\.criado_em > NOW\(\) - INTERVAL 7 DAY\s+UNION SELECT pc\.combo_product_id FROM product_combos pc JOIN entrada_conferencias ec ON ec\.product_id = pc\.child_product_id/;
test('as três filas usam a lista dos novos e ordenam por ela primeiro', () => {
  const sh = fs.readFileSync('services/agentShopeeDraft.cjs', 'utf8');
  const tk = fs.readFileSync('services/agentTikTokDraft.cjs', 'utf8');
  const ml = fs.readFileSync('services/agentMercadoLivreDraft.cjs', 'utf8');
  for (const s of [sh, tk, ml]) assert.match(s, SQL);
  assert.match(sh, /\.sort\(\(a, b\) => \(Number\(novos\.has\(String\(b\.r\.id\)\)\) - Number\(novos\.has\(String\(a\.r\.id\)\)\)\) \|\| \(Number\(b\.peca\)/);
  assert.match(sh, /Number\(novosKit\.has\(String\(b\.id\)\)\) - Number\(novosKit\.has\(String\(a\.id\)\)\)\) \|\| \(Date\.parse\(b\.criado/);
  assert.match(tk, /out\.sort\(\(a, b\) => \(Number\(novos\.has\(b\.productId\)\) - Number\(novos\.has\(a\.productId\)\)\) \|\| \(ordem\[a\.situacao\]/);
  assert.match(ml, /\.sort\(\(a, b\) => \(Number\(novos\.has\(String\(b\.r\.id\)\)\) - Number\(novos\.has\(String\(a\.r\.id\)\)\)\) \|\| \(b\.vendas30d/);
});
