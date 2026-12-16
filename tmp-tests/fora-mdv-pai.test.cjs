'use strict';
// fora-mdv-pai-v1 (dono 16/12/2026: "nesse produto não aparece o pai para trazer para o Bling e seguir, só aparece uma variação" — LEY-180PRE).
process.env.MDV_TESTE = '1';
const test = require('node:test');
const assert = require('node:assert');
const { createEntradaConferencia } = require('../services/entradaConferenciaServer.cjs');
test('variação ativa no Bling fora do MdV: a lista mostra o pai (SKU, nome e nº de variações), uma linha por família', async () => {
  const pool = { query: async (sql) => (/bling_stock_webhook_inbox/.test(sql) ? [[{ id: '11111111' }, { id: '22222222' }, { id: '33333333' }]] : [[]]) };
  const dados = {
    'produtos/11111111': { id: 11111111, codigo: 'LEY-180PRE', nome: 'Mouse LEY-180 Cor:Preto', situacao: 'A', variacao: { produtoPai: { id: 99999999 } } },
    'produtos/22222222': { id: 22222222, codigo: 'LEY-180BRA', nome: 'Mouse LEY-180 Cor:Branco', situacao: 'A', variacao: { produtoPai: { id: 99999999 } } },
    'produtos/99999999': { id: 99999999, codigo: 'LEY-180', nome: 'Mouse Sem Fio RGB LEY-180', situacao: 'A', formato: 'V', variacoes: [{ id: 11111111 }, { id: 22222222 }] },
    'produtos/33333333': { id: 33333333, codigo: 'CA38', nome: 'Fonte CA38', situacao: 'A' },
  };
  const get = async (u) => (dados[u] ? { status: 200, json: { data: dados[u] } } : { status: 404, json: {} });
  const api = createEntradaConferencia({ pool, bling: { get, put() {} }, manualCost: {}, logger: { error() {} }, pausaMs: 0 });
  const r = await api.foraDoMdv();
  assert.deepStrictEqual(r.itens.map((x) => x.sku), ['LEY-180', 'CA38']);
  assert.strictEqual(r.itens[0].variacoes, 2);
});
