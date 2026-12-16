'use strict';
// entrada-variacao-dados-v1 (dono 16/12/2026, LEY-180: "estoque e outras informações vieram 0"): cada variação vem com o estoque, o EAN,
// o peso e o preço dela no Bling; o preço de compra cai no item do pedido que só tem o SKU do pai ("LEY-180 - Mouse ...").
process.env.MDV_TESTE = '1';
const test = require('node:test');
const assert = require('node:assert');
const { createEntradaConferencia } = require('../services/entradaConferenciaServer.cjs');
test('variações: estoque, EAN, peso, preço e preço de compra pelo SKU do pai no pedido', async () => {
  const lote = { id: 'l1', nome: 'Lote 15/12', frete_cents: 60000, valor_cents: 682000, nfs: '[]', itens: JSON.stringify([{ qtd: 4, sku: '', nome: 'LEY-180 - Mouse Sem Fio com RGB', unitCents: 1400 }]), criado_em: new Date() };
  const pool = { query: async (sql) => {
    if (/FROM products WHERE UPPER\(TRIM\(sku\)\)/.test(sql)) return [[]];
    if (/FROM entrada_lotes/.test(sql)) return [[lote]];
    return [[]];
  } };
  const dados = {
    'produtos?codigos[]=LEY-180&': { data: [{ id: 9, codigo: 'LEY-180' }] },
    'produtos/9': { data: { id: 9, codigo: 'LEY-180', nome: 'Mouse LEY-180', formato: 'V', situacao: 'A', preco: 29.9, variacoes: [{ id: 91, codigo: 'LEY-180PRE', nome: 'Preto' }, { id: 92, codigo: 'LEY-180BRA', nome: 'Branco' }] } },
    'produtos/91': { data: { id: 91, codigo: 'LEY-180PRE', gtin: '7900000000011', pesoBruto: 0.089, preco: 29.9 } },
    'produtos/92': { data: { id: 92, codigo: 'LEY-180BRA', gtin: '', pesoBruto: 0.089, preco: 29.9 } },
    'estoques/saldos?idsProdutos[]=91': { data: [{ saldoFisicoTotal: 2 }] },
    'estoques/saldos?idsProdutos[]=92': { data: [{ saldoFisicoTotal: 2 }] },
  };
  const get = async (u) => { const k = Object.keys(dados).find((x) => u === x || (x.endsWith('&') && u.startsWith(x))); return k ? { status: 200, json: dados[k] } : { status: 200, json: { data: [] } }; };
  const api = createEntradaConferencia({ pool, bling: { get, put() {} }, manualCost: {}, logger: { error() {} }, pausaMs: 0 });
  const r = await api.buscar({ codigo: 'LEY-180' });
  assert.strictEqual(r.existe, 'bling');
  const [pre, bra] = r.produto.variacoes;
  assert.deepStrictEqual([pre.estoqueBling, pre.ean, pre.pesoKg, pre.precoVendaCents, pre.precoSiteCents], [2, '7900000000011', 0.089, 2990, 1400]);
  assert.deepStrictEqual([bra.estoqueBling, bra.ean, bra.precoSiteCents], [2, null, 1400]);
});
