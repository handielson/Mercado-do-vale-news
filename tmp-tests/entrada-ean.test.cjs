'use strict';
// entrada-ean-v1 (dono, 16/12/2026: "coloca para buscar pelo ean"): a conferência acha o produto pelo EAN no MdV (também o alternativo) e no Bling.
process.env.MDV_TESTE = '1';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { createEntradaConferencia } = require('../services/entradaConferenciaServer.cjs');

function montar({ mdv = [], bling = {} } = {}) {
  const sqls = [];
  const pool = { query: async (sql, args) => { sqls.push({ sql, args }); if (/FROM products WHERE UPPER\(TRIM\(sku\)\)/.test(sql)) return [mdv]; return [[]]; } };
  const get = async (u) => { for (const [k, v] of Object.entries(bling)) if (u.startsWith(k)) return { status: 200, json: v }; return { status: 200, json: { data: [] } }; };
  const api = createEntradaConferencia({ pool, bling: { get, put() {} }, manualCost: {}, logger: { error() {} }, pausaMs: 0 });
  return { api, sqls };
}
test('MdV: procura pelo SKU, EAN e EAN alternativo', async () => {
  const { api, sqls } = montar({ mdv: [{ id: 'p1', sku: 'LEY-28', name: 'Mouse', stock_quantity: 3, price_cost: 1000, ean: '7890000000001' }] });
  const r = await api.buscar({ codigo: '6920250723082' });
  assert.equal(r.existe, 'mdv');
  assert.match(sqls[0].sql, /JSON_CONTAINS\(alternative_eans, JSON_QUOTE\(\?\)\)/);
});
test('Bling: acha pelo GTIN (produto ou variação) só quando o detalhe tem o EAN', async () => {
  const { api } = montar({ bling: {
    'produtos?codigos[]': { data: [] },
    'produtos?gtins[]=6920250723082': { data: [{ id: 9 }] },
    'produtos/9': { data: { id: 9, codigo: 'FONE1', nome: 'Fone', formato: 'V', variacoes: [{ id: 91, codigo: 'FONE1-P', gtin: '6920250723082' }, { id: 92, codigo: 'FONE1-B', gtin: '' }] } },
    'estoques': { data: [] }, 'categorias': { data: {} } } });
  const r = await api.buscar({ codigo: '6920250723082' });
  assert.equal(r.existe, 'bling'); assert.equal(r.produto.sku, 'FONE1'); assert.equal(r.produto.variacaoEan, 'FONE1-P');
});
test('Bling ignorou o filtro (lista cheia) ou ninguém tem o EAN = nenhum, com aviso de EAN', async () => {
  const cheia = { data: Array.from({ length: 20 }, (_, i) => ({ id: i + 1 })) };
  const { api } = montar({ bling: { 'produtos?codigos[]': { data: [] }, 'produtos?gtins[]': cheia, 'produtos?gtin=': cheia } });
  const r = await api.buscar({ codigo: '6920250723082' });
  assert.deepEqual(r, { existe: 'nenhum', ean: true });
});
test('a tela avisa EAN não achado e já preenche o EAN bipado', () => {
  const s = fs.readFileSync('components/entrada/ConferenciaBlingPanel.tsx', 'utf8');
  assert.match(s, /Esse EAN ainda não está em nenhum cadastro/); assert.match(s, /setEanBipado\(c\)/);
});
