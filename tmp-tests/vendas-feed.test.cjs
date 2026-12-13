// vendas-feed-v1: vendas pagas de todos os canais numa rota só (loja, site e marketplaces pelo Bling).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createVendasFeed, canalDoPedido, ehCelular } = require('../services/vendasFeed.cjs');
const { patch, MARK } = require('../scripts/deploy-vendas-feed.cjs');

test('vendas-feed-v1: canal pelo número do pedido e celular pela categoria/ficha', () => {
  assert.equal(canalDoPedido('261212P16MJ7XN'), 'shopee');
  assert.equal(canalDoPedido('2000012345678901'), 'mercado_livre');
  assert.equal(canalDoPedido('587695563235427615'), 'tiktok');
  assert.equal(ehCelular({ categoria: 'Smartphones' }), true);
  assert.equal(ehCelular({ categoria: 'Capinhas', specs: { color: 'Vinho' } }), false);
  assert.equal(ehCelular({ categoria: 'Suporte para Celulares' }), false);
  assert.equal(ehCelular({ categoria: 'Celulares' }), true);
  assert.equal(ehCelular({ categoria: 'Outros', specs: { ram: '4GB', storage: '128GB' } }), true);
});

test('vendas-feed-v1: junta PDV, site e Bling (só com número da loja, sem cancelado), liga o SKU ao produto', async () => {
  const pool = { query: async (sql, p) => {
    if (/FROM sales s JOIN sale_items/.test(sql)) return [[{ id: 's1', created_at: '2026-12-13 10:00:00', product_id: 'p1', product_sku: 'AXXX0001-02', product_name: 'A17 - Preto', quantity: 1 }]];
    if (/FROM orders o JOIN order_items/.test(sql)) return [[]];
    if (/WHERE p\.id IN/.test(sql)) return [[{ id: 'p1', sku: 'AXXX0001-02', name: 'A17 - Preto / 4GB / 128GB', specs: { ram: '4GB', storage: '128GB', color: 'Preto' }, categoria: 'Smartphones', marca: 'Samsung', modelo: 'A17' }]];
    if (/WHERE p\.sku IN/.test(sql)) return [[{ id: 'p2', sku: 'MTG-012', name: 'Mini Suporte Veicular Tomate MTG-012', specs: '{}', categoria: 'Suporte para Celulares', marca: 'Tomate', modelo: null }]];
    return [[]];
  } };
  const chamadas = [];
  const fetchImpl = async (url) => { chamadas.push(url);
    if (/\/pedidos\/vendas\?/.test(url)) return { ok: true, json: async () => ({ data: [{ id: 10, numero: 25890, numeroLoja: '261212P16MJ7XN', data: '2026-12-13', situacao: { id: 9 } }, { id: 11, numeroLoja: '', situacao: { id: 9 } }, { id: 12, numeroLoja: '2000012345678901', situacao: { id: 12 } }] }) };
    if (/\/pedidos\/vendas\/10/.test(url)) return { ok: true, json: async () => ({ data: { situacao: { id: 9 }, itens: [{ codigo: 'MTG-012', descricao: 'Suporte Tomate', quantidade: 2 }] } }) };
    return { ok: false, json: async () => ({}) };
  };
  const f = createVendasFeed({ pool, getAuthHeader: async () => 'Bearer x', fetchImpl, now: () => Date.parse('2026-12-13T15:00:00Z'), pausaMs: 0 });
  const r = await f.feed({ dias: 1 });
  assert.deepEqual(r.erros, []);
  assert.deepEqual(r.vendas.map((v) => [v.id, v.canal]), [['pdv:s1', 'loja'], ['bling:10', 'shopee']]);
  assert.deepEqual(r.vendas[0].itens[0], { sku: 'AXXX0001-02', productId: 'p1', nome: 'A17 - Preto / 4GB / 128GB', qtd: 1, categoria: 'Smartphones', marca: 'Samsung', modelo: 'A17', ram: '4GB', armazenamento: '128GB', cor: 'Preto', celular: true, noMdv: true });
  assert.deepEqual([r.vendas[1].numero, r.vendas[1].numeroBling, r.vendas[1].itens[0].qtd, r.vendas[1].itens[0].celular, r.vendas[1].itens[0].productId], ['261212P16MJ7XN', '25890', 2, false, 'p2']);
  assert.equal(chamadas.filter((u) => /\/pedidos\/vendas\/\d/.test(u)).length, 1, 'só o detalhe do pedido com número da loja e não cancelado');
  await f.feed({ dias: 1 }); assert.equal(chamadas.filter((u) => /\/pedidos\/vendas\/\d/.test(u)).length, 1, 'detalhe em cache');
});

test('vendas-feed-v1: deploy acrescenta o registro uma vez, antes da Cora', () => {
  const src = 'x\nbotMonitorApiVps\nasync function getBlingProductDetailAuthHeaderVps(){}\n// combos-auto-v1: Cora dos Combos\n';
  const a = patch(src); assert.ok(a.includes(MARK)); assert.equal(patch(a), a);
  assert.ok(a.indexOf(MARK) < a.indexOf('combos-auto-v1'));
});
