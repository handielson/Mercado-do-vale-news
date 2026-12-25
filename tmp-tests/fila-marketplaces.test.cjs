'use strict';
// fila-marketplaces-v1 (dono 16/12/2026: "coloque um popup aqui para eu ver como anda essa fila de postagem em tempo real nos marketplaces").
process.env.MDV_TESTE = '1';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { createEntradaConferencia } = require('../services/entradaConferenciaServer.cjs');
test('a API repassa o resumo do painel com a chave do monitor', async () => {
  process.env.MDV_MONITOR_KEY = 'k'; let pedido = null;
  const api = createEntradaConferencia({ pool: { query: async () => [[]] }, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, pausaMs: 0,
    fetchFn: async (u, o) => { pedido = { u, o }; return { ok: true, json: async () => ({ plataformas: [{ id: 'shopee', hoje: 24 }], trabalhando: [] }) }; } });
  const r = await api.filaMarketplaces();
  assert.strictEqual(r.plataformas[0].hoje, 24);
  assert.match(pedido.u, /\/api\/agente\/fila-marketplaces$/); assert.strictEqual(pedido.o.headers['x-agent-key'], 'k');
  delete process.env.MDV_MONITOR_KEY;
});
test('fila-ocultar-v1: manda ao painel os SKUs da lista "não postar" para sumirem da fila', async () => {
  process.env.MDV_MONITOR_KEY = 'k'; let pedido = null;
  const pool = { query: async (sql) => (/FROM marketplace_nao_postar/.test(sql) ? [[{ productId: '1', sku: 'KP-BT9V' }, { productId: '2', sku: 'KP-BT9VK2' }]] : [[]]) };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, pausaMs: 0,
    fetchFn: async (u, o) => { pedido = { u, o }; return { ok: true, json: async () => ({ plataformas: [], trabalhando: [] }) }; } });
  await api.filaMarketplaces();
  assert.match(pedido.u, /\/api\/agente\/fila-marketplaces\?ocultar=KP-BT9V%2CKP-BT9VK2$/);
  delete process.env.MDV_MONITOR_KEY;
});
test('o popup fica embaixo do sino em todas as telas do admin e atualiza a cada 10 s aberto', () => {
  const lay = fs.readFileSync('layouts/AdminLayout.tsx', 'utf8'); const c = fs.readFileSync('components/admin/FilaMarketplaces.tsx', 'utf8');
  assert.match(lay, /<NotificationBell \/>\n\s+<FilaMarketplaces \/>/);
  assert.match(c, /fixed right-3 top-14/); assert.match(c, /const rotulo = \(x: Item\) => \[x\.sku, x\.nome\]/); assert.match(c, /aberto \? 10_000 : 60_000/); assert.match(c, /'\/admin\/marketplaces\/fila'/);
});
test('fila-botoes-v1 e proposta-no-admin-v1: nomes do que está fora e ação da proposta', async () => {
  process.env.MDV_MONITOR_KEY = 'k'; const idas = []; const ins = [];
  const pool = { query: async (sql, a) => {
    if (/FROM products WHERE id IN/.test(sql)) return [[{ id: 'a', sku: 'SKA', name: 'Cabo' }, { id: 'b', sku: 'SKB', name: 'Pilha' }]];
    if (/product_id FROM marketplace_nao_postar WHERE liberado/.test(sql)) return [[{ product_id: 'b' }]];
    if (/FROM products WHERE id = \? OR UPPER/.test(sql)) return [[{ id: 'a', sku: 'SKA' }]];
    if (/^INSERT INTO marketplace_nao_postar/.test(sql)) ins.push(a[1]);
    return [[]];
  } };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, pausaMs: 0,
    fetchFn: async (u, o) => { idas.push([o.method || 'GET', u, o.body ? JSON.parse(o.body) : null]);
      if (/proposta/.test(u)) return { ok: true, json: async () => ({ proposta: { num: 7, status: 'pendente', produto: { id: 'a' } } }) };
      return { ok: true, json: async () => ({ plataformas: [{ id: 'ml', fora: 3, foraLista: [{ productId: 'a', motivo: 'm' }, { productId: 'b', motivo: 'm' }, { productId: 'sumiu', motivo: 'm' }] }] }) }; } });
  const f = await api.filaMarketplaces();
  assert.deepStrictEqual(f.plataformas[0].foraLista.map((x) => x.sku), ['SKA']); assert.strictEqual(f.plataformas[0].fora, 1);
  const r = await api.resolverProposta({ num: 7, acao: 'nao-postar', por: 'dono' });
  assert.match(r.resposta, /SKA não vai mais/); assert.deepStrictEqual(ins, ['SKA']); assert.strictEqual(idas.at(-1)[2].acao, 'nao-anunciar');
  await api.resolverProposta({ num: 7, acao: 'valor', valor: 'Lightning' }); assert.deepStrictEqual(idas.at(-1)[2], { acao: 'valor', valor: 'Lightning', motivo: '', num: 7 });
  await assert.rejects(() => api.resolverProposta({ num: 7, acao: 'apagar' }), /inválida/);
  delete process.env.MDV_MONITOR_KEY;
});
