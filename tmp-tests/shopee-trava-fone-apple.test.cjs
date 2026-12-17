'use strict';
// shopee-trava-fone-apple-v1 (dono 17/12/2026, "Faça os 2"): a Shopee removeu o kit FOIPBRAK3 ("[110] suspeita de irregularidades");
// fone com Lightning/iPhone/Apple não vai mais para a Shopee. shopee-ocultar-peca-kit-v1: peça de kit não exclui → oculta.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { travaShopee } = require('../services/agentShopeeDraft.cjs');
test('trava: fone Lightning/iPhone sim; cabo Lightning e fone P2 comum não', () => {
  assert.ok(travaShopee({ name: 'Kit 3 Fone de Ouvido para iPhone i7/8/XS/XR', sku: 'FOIPBRAK3' }));
  assert.ok(travaShopee({ name: 'Fone de Ouvido com Conector Lightning', sku: 'X' }));
  assert.ok(travaShopee({ name: 'Fones Bluetooth estilo Apple', sku: 'Y' }));
  assert.strictEqual(travaShopee({ name: 'Cabo Lightning 1m para iPhone', sku: 'CB' }), '');
  assert.strictEqual(travaShopee({ name: 'Fone de Ouvido P2 com Microfone', sku: 'F2' }), '');
});
test('a trava vale para avulso, kit, família e publicar; excluir peça de kit oculta o anúncio', () => {
  const s = fs.readFileSync('services/agentShopeeDraft.cjs', 'utf8');
  assert.match(s, /!motivoExclusao\(r, ctx\) && !travaShopee\(r\)\)/);
  assert.match(s, /\|\| travaShopee\(row\)\) continue; \/\/ shopee-trava-fone-apple-v1/);
  assert.match(s, /!travaShopee\(r\) && !travaShopee\(pai\)/);
  assert.match(s, /Produto travado na Shopee/);
  assert.match(s, /\/api\/v2\/product\/unlist_item', \{ item_list: \[\{ item_id: s\.itemId, unlist: true \}\] \}/);
});
