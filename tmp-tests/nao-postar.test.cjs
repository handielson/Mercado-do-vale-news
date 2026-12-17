'use strict';
// nao-postar-v1 (dono 17/12/2026, #1014/#1017/#1020/#1024/#1027 do KP-BT9V: "não vamos postar, quero que coloque na lista que não vai
// postar nos marketplaces"): lista do dono lida por ML, Shopee, TikTok e kits; entrar leva junto os kits do produto.
process.env.MDV_TESTE = '1';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { motivoExclusao } = require('../services/agentMercadoLivreDraft.cjs');
const { createEntradaConferencia } = require('../services/entradaConferenciaServer.cjs');
test('motivoExclusao: produto (ou cor de um pai) na lista fica fora', () => {
  const naoPostar = new Set(['p1', 'pai9']);
  assert.match(motivoExclusao({ id: 'p1', name: 'Bateria 9V', category_id: 'x' }, { naoPostar }), /lista do dono/);
  assert.match(motivoExclusao({ id: 'c2', parent_id: 'pai9', name: 'Capa', category_id: 'x' }, { naoPostar }), /lista do dono/);
  assert.strictEqual(motivoExclusao({ id: 'p3', name: 'Cabo', category_id: 'x' }, { naoPostar }), '');
});
test('entrar na lista leva os kits do produto', async () => {
  const ins = [];
  const pool = { query: async (sql, args) => {
    if (/^INSERT INTO marketplace_nao_postar/.test(sql)) { ins.push(args); return [{ affectedRows: 1 }]; }
    if (/FROM products WHERE id = \? OR UPPER/.test(sql)) return [[{ id: 'p1', sku: 'KP-BT9V' }]];
    if (/FROM product_combos pc JOIN products k/.test(sql)) return [[{ id: 'k2', sku: 'KP-BT9VK2' }]];
    return [[]];
  } };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, pausaMs: 0 });
  const r = await api.naoPostarAdd({ sku: 'KP-BT9V', motivo: 'dono não quer', por: 'dono' });
  assert.deepStrictEqual(r.kits, ['KP-BT9VK2']);
  assert.deepStrictEqual(ins.map((a) => a[1]), ['KP-BT9V', 'KP-BT9VK2']);
  assert.match(ins[1][2], /^kit de KP-BT9V/);
});
test('todas as equipes leem a lista', () => {
  for (const f of ['agentMercadoLivreDraft', 'agentShopeeDraft', 'agentTikTokDraft', 'kitAutoServer', 'kitBlingCreate', 'agentMercadoLivrePublish'])
    assert.match(fs.readFileSync(`services/${f}.cjs`, 'utf8'), /marketplace_nao_postar/, f);
});
