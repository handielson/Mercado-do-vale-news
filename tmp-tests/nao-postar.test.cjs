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
const { ehPilhaBateria, listaNaoPostar } = require('../services/naoPostar.cjs');
test('pilha e bateria entram; aparelho, carregador e power bank não', () => {
  for (const n of ['Pilha Mox 3V MO-CR2025', 'Kit 5 Pilha Mox 3V MO-CR2025', 'Kit 5 Jogo de pilha AA alcalina, Flexgold FX-AAK4', 'Par de Bateria LR44/AG13, 1.5V Ultra Alcalina', 'Bateria 9V Alcalina KP-AK9V',
    'Kit com 5 Baterias 12v 27a Flex FX-27A', 'Pilha AA Recarregável com 4 Unidades Mox mAh:5000', 'Bateria Recarregável 9V Mox M09V34 mHa:320', 'Bateria de Lítio, 3V, Knup CR2032']) assert.ok(ehPilhaBateria(n), n);
  for (const n of ['Carregador de Bateria e Pilha Maxday MD801B', 'Bateria Original IT Blue 10000 mAh, 22w, MAX-0561', 'Adaptador de Bateria Dewalt para Makita 18v', 'Caixa de Bateria DCB200 9.0Ah para DeWalt', 'Ativador de Bateria Android',
    'Acendedor de Fogão Bateria Recarregável Plasma', 'Carregador Portátil Power Bank, 5000mAh', 'Kit 5 Aparador de Nariz Recarregável']) assert.ok(!ehPilhaBateria(n), n);
});
test('pilha nova entra sozinha; a liberada pelo dono não volta', async () => {
  const gravou = [];
  const consulta = async (sql, a) => {
    if (/^SELECT product_id, liberado/.test(sql)) return [{ product_id: 'velha', liberado: 0 }, { product_id: 'solta', liberado: 1 }];
    if (/FROM products/.test(sql)) return [{ id: 'nova', sku: 'N', name: 'Pilha AA X' }, { id: 'solta', sku: 'S', name: 'Pilha AAA Y' }, { id: 'carr', sku: 'C', name: 'Carregador de Pilha' }];
    if (/^INSERT/.test(sql)) gravou.push(a[1]);
    return /SHOW COLUMNS/.test(sql) ? [{}] : [];
  };
  assert.deepStrictEqual((await listaNaoPostar(consulta)).map((x) => x.product_id), ['velha', 'nova']);
  assert.deepStrictEqual(gravou, ['N']);
});
