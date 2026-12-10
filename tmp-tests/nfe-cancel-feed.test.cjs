'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createNfeCancelFeed } = require('../services/nfeCancelFeed.cjs');
const { patch } = require('../scripts/deploy-nfe-cancel-feed.cjs');

function bling(rotas) {
  const chamadas = [];
  return { chamadas, fetchImpl: async (url) => { const u = String(url).replace('https://api.bling.com.br/Api/v3', ''); chamadas.push(u);
    const k = Object.keys(rotas).find((p) => u.startsWith(p)); return { ok: !!k, status: k ? 200 : 404, json: async () => (k ? rotas[k] : {}) }; } };
}
const AGORA = Date.parse('2026-12-10T14:30:00Z'); // 11:30 em SP

test('nfe-cancel-feed-v1: só NF autorizada de menos de 24 h com o pedido Cancelado no Bling', async () => {
  const b = bling({
    '/nfe?': { data: [
      { id: 1, situacao: 5, dataEmissao: '2026-12-09 23:21:56' },   // pedido cancelado → entra
      { id: 2, situacao: 5, dataEmissao: '2026-12-10 09:00:00' },   // pedido atendido → fica
      { id: 3, situacao: 2, dataEmissao: '2026-12-10 09:00:00' },   // já cancelada → fica
      { id: 4, situacao: 5, dataEmissao: '2026-12-09 10:00:00' } ] }, // mais de 24 h → fica
    '/nfe/1': { data: { id: 1, numero: '000929', situacao: 5, numeroPedidoLoja: '587695563235427615', valorNota: 35.86, contato: { nome: 'Cliente' }, dataEmissao: '2026-12-09 23:21:56' } },
    '/nfe/2': { data: { id: 2, numero: '000930', situacao: 5, numeroPedidoLoja: '261210HMVCABK5' } },
    '/pedidos/vendas?numerosLojas%5B%5D=587695563235427615': { data: [{ id: 99, numero: 11705, situacao: { id: 12 } }] },
    '/pedidos/vendas?numerosLojas%5B%5D=261210HMVCABK5': { data: [{ id: 98, numero: 11706, situacao: { id: 9 } }] },
    '/situacoes/12': { data: { nome: 'Cancelado' } }, '/situacoes/9': { data: { nome: 'Atendido' } },
  });
  const f = createNfeCancelFeed({ getAuthHeader: async () => 'Bearer x', fetchImpl: b.fetchImpl, now: () => AGORA, pausaMs: 0 });
  const r = await f.candidatas({ horas: 24 });
  assert.deepEqual(r.itens.map((x) => x.numero), ['000929']);
  assert.equal(r.itens[0].prazo, '2026-12-11T02:21:56.000Z');
  assert.equal(r.itens[0].pedidoNumero, '11705');
  assert.ok(!b.chamadas.some((c) => c.startsWith('/nfe/3') || c.startsWith('/nfe/4')), 'não lê nota fora do filtro');
});

test('nfe-cancel-feed-v1: situação da nota e patch uma vez', async () => {
  const b = bling({ '/nfe/27670860265': { data: { id: 27670860265, numero: '000929', situacao: 2 } } });
  const f = createNfeCancelFeed({ getAuthHeader: async () => 'Bearer x', fetchImpl: b.fetchImpl });
  assert.deepEqual(await f.nota('27670860265'), { nfeId: '27670860265', numero: '000929', situacao: 2, cancelada: true, numeroPedidoLoja: '' });
  await assert.rejects(() => f.nota('1;rm'), /id inválido/);
  const src = 'const botMonitorApiVps = 1;\nasync function getBlingProductDetailAuthHeaderVps(r) {}\n// combos-auto-v1: Cora dos Combos\n';
  const p = patch(src); assert.match(p, /nfe-cancel-feed-v1[\s\S]*combos-auto-v1/); assert.equal(patch(p), p);
});
