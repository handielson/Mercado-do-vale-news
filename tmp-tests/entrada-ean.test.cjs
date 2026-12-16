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

test('entrada-bling-ativo-v1: ativo no Bling e fora do MdV conclui (guarda a observação); já no MdV vai para a reposição', async () => {
  const puts = [];
  const mk = (noMdv) => createEntradaConferencia({ pool: { query: async (sql) => {
    if (/WHERE bling_id = \? OR UPPER/.test(sql)) return [noMdv ? [{ sku: 'LEY-181F' }] : []];
    return [[]]; } },
    bling: { get: async (u) => (u.startsWith('produtos/') ? { status: 200, json: { data: { id: 5, codigo: 'LEY-181F', situacao: 'A', formato: 'S', observacoes: 'nota 99' } } } : { status: 200, json: { data: [] } }),
      put: async (u, b) => { puts.push(b); return { status: 200, json: {} }; } }, manualCost: {}, logger: { error() {}, info() {} }, pausaMs: 0 });
  const r = await mk(false).concluir({ blingId: 5, precoSiteCents: 1000, precoVendaCents: 2490, pesoKg: 0.06, ean: '6920250723082' });
  assert.equal(r.ok, true); assert.equal(puts[0].situacao, 'A'); assert.match(puts[0].observacoes, /^nota 99\nConferido na Entrada/);
  await assert.rejects(mk(true).concluir({ blingId: 5, precoSiteCents: 1000, precoVendaCents: 2490, pesoKg: 0.06, ean: '6920250723082' }), /já está no MdV \(LEY-181F\): use a reposição/);
  assert.match(fs.readFileSync('components/entrada/ConferenciaBlingPanel.tsx', 'utf8'), /const ativoForaMdv = busca\?\.existe === 'bling' && !!p && p\.situacao === 'A'/);
});

test('entrada-bling-ativo-v1: lista os ativos no Bling que tiveram estoque mexido e não estão no MdV (família = 1 linha)', async () => {
  const pool = { query: async (sql) => {
    if (/FROM bling_stock_webhook_inbox/.test(sql)) return [[{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }, { id: '5' }]];
    if (/SELECT bling_id FROM products WHERE bling_id IN/.test(sql)) return [[{ bling_id: '5' }]];
    return [[]]; } };
  const det = { 1: { id: 1, codigo: 'LEY-181F', nome: 'Mouse', situacao: 'A' }, 2: { id: 2, codigo: 'PRE1', nome: 'Pré', situacao: 'I' },
    3: { id: 3, codigo: 'CA-1', nome: 'Cabo 1', situacao: 'A', variacao: { produtoPai: { id: 30 } } }, 4: { id: 4, codigo: 'CA-2', nome: 'Cabo 2', situacao: 'A', variacao: { produtoPai: { id: 30 } } } };
  const api = createEntradaConferencia({ pool, bling: { get: async (u) => ({ status: 200, json: { data: det[u.split('/')[1]] } }), put() {} }, manualCost: {}, logger: { error() {} }, pausaMs: 0 });
  const r = await api.foraDoMdv();
  assert.deepEqual(r.itens.map((x) => x.sku), ['LEY-181F', 'CA-1']);
  assert.match(fs.readFileSync('components/entrada/ConferenciaBlingPanel.tsx', 'utf8'), /ativo\(s\) no Bling fora do MdV/);
});

test('entrada-precos-v1: os dois preços com nome claro e a tela pede o preço de compra antes de concluir', () => {
  const s = fs.readFileSync('components/entrada/ConferenciaBlingPanel.tsx', 'utf8');
  assert.match(s, />Preço de compra<input inputMode="decimal" value=\{l\.precoSite\}/); // rótulo curto: o longo quebrava o layout
  assert.match(s, />Preço de venda<input inputMode="decimal" value=\{l\.precoVenda\}/);
  assert.match(s, /Informe o preço de compra de \$\{l\.sku\}/);
});

test('entrada-precos-v1: sem o produto no lote, o preço de compra vem do Bling (nunca o preço de custo, que já tem os 10%)', async () => {
  const { api } = montar({ bling: {
    'produtos?codigos[]=LEY-181F': { data: [{ id: 7, codigo: 'LEY-181F' }] },
    'produtos/fornecedores?idProduto=7': { data: [{ padrao: false, precoCompra: 0, precoCusto: 11 }, { padrao: true, precoCompra: 9.5, precoCusto: 10.45 }] },
    'produtos/7': { data: { id: 7, codigo: 'LEY-181F', nome: 'Mouse', situacao: 'A', formato: 'S', preco: 24.9, fornecedor: { precoCompra: 0, precoCusto: 10.45 } } },
    'estoques': { data: [{ saldoFisicoTotal: 5 }] }, 'categorias': { data: {} } } });
  const r = await api.buscar({ codigo: 'LEY-181F' });
  assert.equal(r.produto.precoSiteCents, 950); assert.equal(r.produto.precoVendaCents, 2490);
});

test('entrada-precos-v2: sem NF no Bling, acha o preço de compra no pedido gravado de algum lote', async () => {
  const lote = { id: 'L1', nome: 'Lote 15/12', frete_cents: 60000, valor_cents: 682000, nfs: '[]', criado_em: new Date(),
    itens: JSON.stringify([{ qtd: 5, sku: '2.1.245.4A', nome: 'LEY-181F Mouse Sem Fio 2.4GHZ Conexão Fácil com Dongle Lehmox', unitCents: 903 }]) };
  const pool = { query: async (sql) => /FROM entrada_lotes/.test(sql) ? [[lote]] : [[]] };
  const det = { 7: { id: 7, codigo: 'LEY-181F', nome: 'Mouse', situacao: 'A', formato: 'S', preco: 24.9, observacoes: '' } };
  const api = createEntradaConferencia({ pool, bling: { get: async (u) => (u.startsWith('produtos?codigos') ? { status: 200, json: { data: [{ id: 7, codigo: 'LEY-181F' }] } }
    : u.startsWith('produtos/7') ? { status: 200, json: { data: det[7] } } : { status: 200, json: { data: [] } }), put() {} }, manualCost: {}, logger: { error() {} }, pausaMs: 0 });
  const r = await api.buscar({ codigo: 'LEY-181F' });
  assert.equal(r.lote?.id, 'L1'); assert.equal(r.produto.precoSiteCents, 903);
  assert.match(fs.readFileSync('components/entrada/ConferenciaBlingPanel.tsx', 'utf8'), /precoSiteNoLote\(l, x\.sku\)/);
});

test('entrada-inativo-v1: inativo no Bling fora do MdV abre a conferência mesmo sem a marca de pré-cadastro', () => {
  assert.match(fs.readFileSync('components/entrada/ConferenciaBlingPanel.tsx', 'utf8'), /const ehPre = busca\?\.existe === 'bling' && p && \(p\.situacao === 'I' \|\| ativoForaMdv\);/);
});
