'use strict';
// agent-taxas-v1: rotas da Tânia das Taxas (tabela "Taxas por canal" com histórico e repasses reais).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentChannelFees, problemasConfig, juntarConfig, canalDaVenda, resumoRepasse } = require('../services/agentChannelFees.cjs');

function poolFalso({ salvo = {}, historico24h = 0, vendas = [] } = {}) {
  const db = { salvo: JSON.parse(JSON.stringify(salvo)), hist: [], sql: [] };
  let relogio = Date.parse('2026-12-09T06:00:00Z');
  db.pool = { async query(sql, params = []) {
    db.sql.push(sql);
    if (/CREATE TABLE/.test(sql)) return [[]];
    if (/SELECT channel, config, updated_at FROM channel_fee_settings$/.test(sql.trim())) return [Object.entries(db.salvo).map(([channel, v]) => ({ channel, config: JSON.stringify(v.config), updated_at: new Date(v.em) }))];
    if (/FROM channel_fee_history ORDER BY/.test(sql)) return [db.hist.slice().reverse()];
    if (/COUNT\(\*\) AS n FROM channel_fee_history/.test(sql)) return [[{ n: historico24h + db.hist.length }]];
    if (/SELECT config, updated_at FROM channel_fee_settings WHERE/.test(sql)) { const v = db.salvo[params[0]]; return [v ? [{ config: JSON.stringify(v.config), updated_at: new Date(v.em) }] : []]; }
    if (/SELECT updated_at FROM channel_fee_settings/.test(sql)) { const v = db.salvo[params[0]]; return [v ? [{ updated_at: new Date(v.em) }] : []]; }
    if (/INSERT INTO channel_fee_settings/.test(sql)) { relogio += 60e3; db.salvo[params[0]] = { config: JSON.parse(params[1]), em: relogio }; return [{}]; }
    if (/INSERT INTO channel_fee_history/.test(sql)) { db.hist.push({ id: db.hist.length + 1, canal: params[0], antes: params[1], depois: params[2], fonte: params[3], motivo: params[4], quem: params[5], em: new Date(relogio) }); return [{}]; }
    if (/FROM marketplace_sales_cache/.test(sql)) return [vendas];
    throw new Error(`SQL inesperado: ${sql}`);
  } };
  return db;
}
const quieto = { info() {}, error() {} };
const SHOPEE_CERTA = { commissionPct: 20, tiers: [{ upToCents: 7999, fixedCents: 450, commissionPct: 20 }, { upToCents: 9999, fixedCents: 1600, commissionPct: 14 }, { upToCents: 19999, fixedCents: 2000, commissionPct: 14 }, { upToCents: null, fixedCents: 2600, commissionPct: 14 }], fixedHalfBelowCents: 900, otherPct: 0 };

test('confere o formato: limites, faixas crescentes, só a última sem teto', () => {
  assert.deepEqual(problemasConfig(SHOPEE_CERTA), []);
  assert.ok(problemasConfig({ commissionPct: 80 }).length);
  assert.ok(problemasConfig({ tiers: [{ upToCents: null, fixedCents: 450 }, { upToCents: 9999, fixedCents: 1600 }] }).length);
  assert.ok(problemasConfig({ tiers: [{ upToCents: 9999, fixedCents: 450 }, { upToCents: 7999, fixedCents: 1600 }] }).length);
  assert.ok(problemasConfig({ tiers: [{ upToCents: 9999, fixedCents: 999999 }] }).length);
  assert.ok(problemasConfig([]).length);
});

test('junta com o salvo: imposto e embalagem do dono continuam; faixas trocadas inteiras', () => {
  const j = juntarConfig({ taxPct: 6, packagingCents: 150, tiers: [{ upToCents: 7999, fixedCents: 400 }] }, SHOPEE_CERTA);
  assert.equal(j.taxPct, 6); assert.equal(j.packagingCents, 150); assert.equal(j.tiers.length, 4); assert.equal(j.tiers[0].fixedCents, 450);
});

test('PUT grava com histórico (antes/depois/fonte/quem) e devolve a hora nova', async () => {
  const db = poolFalso({ salvo: { shopee_g: { config: { commissionPct: 20, taxPct: 0, tiers: [{ upToCents: 7999, fixedCents: 400 }] }, em: Date.parse('2026-11-10T22:11:48Z') } } });
  const api = createAgentChannelFees({ pool: db.pool, logger: quieto });
  const r = await api.gravar('shopee_g', { config: SHOPEE_CERTA, antesAtualizadoEm: '2026-11-10T22:11:48.000Z', fonte: 'Central do Vendedor + repasses', motivo: 'taxa fixa R$ 4,50', quem: 'Tânia das Taxas' });
  assert.equal(r.mudou, true);
  assert.equal(db.salvo.shopee_g.config.tiers[0].fixedCents, 450);
  assert.equal(db.hist.length, 1);
  assert.equal(JSON.parse(db.hist[0].antes).tiers[0].fixedCents, 400);
  assert.equal(db.hist[0].fonte, 'Central do Vendedor + repasses');
  const t = await api.tabela();
  assert.equal(t.canais.shopee_g.salvo, true); assert.equal(t.canais.shopee_m.salvo, false); assert.equal(t.historico.length, 1);
});

test('PUT recusa: tabela mudou depois da leitura (409), sem fonte, formato errado e laço (6 por dia)', async () => {
  const db = poolFalso({ salvo: { tiktok: { config: { commissionPct: 6 }, em: Date.parse('2026-11-10T22:11:16Z') } } });
  const api = createAgentChannelFees({ pool: db.pool, logger: quieto });
  await assert.rejects(api.gravar('tiktok', { config: { commissionPct: 7 }, antesAtualizadoEm: '2026-11-01T00:00:00Z', fonte: 'x' }), (e) => e.statusCode === 409);
  await assert.rejects(api.gravar('tiktok', { config: { commissionPct: 7 }, antesAtualizadoEm: '2026-11-10T22:11:16Z' }), /fonte/);
  await assert.rejects(api.gravar('tiktok', { config: { commissionPct: 99 }, antesAtualizadoEm: '2026-11-10T22:11:16Z', fonte: 'x' }), /recusada/);
  await assert.rejects(api.gravar('xpto', { config: {} }), /Canal/);
  const r = await api.gravar('shopee_m', { config: { ...SHOPEE_CERTA, otherPct: 5 }, antesAtualizadoEm: null, fonte: 'repasses' });
  assert.equal(r.mudou, true); assert.equal(db.salvo.shopee_m.config.otherPct, 5);
  const db2 = poolFalso({ historico24h: 6 });
  await assert.rejects(createAgentChannelFees({ pool: db2.pool, logger: quieto }).gravar('shopee_m', { config: SHOPEE_CERTA, fonte: 'x' }), (e) => e.statusCode === 429);
});

test('repasses: só números (sem cliente), taxa da tabela separada de frete/afiliados, cache de 6 h', async () => {
  const vendas = [{ channel: 'shopee', connection_id: 'primary', external_id: '261209DF706XPD', status: 'COMPLETED', occurred_at: new Date('2026-12-08T12:00:00Z'), itens: JSON.stringify([{ unit_price_cents: 599, quantity: 5, sku: 'X', name: 'Fulano' }]) }];
  const db = poolFalso({ vendas });
  let chamadas = 0;
  const loadShopee = async (sale, conn) => { chamadas++; assert.equal(conn, 'primary'); return { state: 'final', product_revenue_cents: 2995,
    fee_lines: [{ key: 'commission_fee', amount_cents: -749 }, { key: 'service_fee', amount_cents: -1498 }, { key: 'order_ams_commission_fee', amount_cents: -100 }, { key: 'other_adjustments', amount_cents: -50 }] }; };
  const api = createAgentChannelFees({ pool: db.pool, loadShopee, logger: quieto });
  const r = await api.repasses({ canal: 'shopee_m', limite: '4' });
  assert.equal(r.repasses.length, 1);
  assert.equal(r.repasses[0].taxaTabelaCents, 749 + 1498);
  assert.deepEqual(r.repasses[0].itens, [{ precoUnitCents: 599, quantidade: 5 }]);
  assert.ok(!JSON.stringify(r).includes('Fulano'));
  await api.repasses({ canal: 'shopee_m', limite: '4' });
  assert.equal(chamadas, 1);
  await assert.rejects(api.repasses({ canal: 'mercado_livre' }), /canal/);
});

test('canal da venda e repasse sem valores', () => {
  assert.equal(canalDaVenda('shopee', 'primary'), 'shopee_m');
  assert.equal(canalDaVenda('shopee', '9e06'), 'shopee_g');
  assert.equal(canalDaVenda('tiktok', ''), 'tiktok');
  assert.equal(resumoRepasse('shopee_m', { details: { items: [{ unit_price_cents: 100 }] } }, { state: 'unavailable' }), null);
  const tk = resumoRepasse('tiktok', { details: { items: [{ unit_price_cents: 4000, quantity: 1 }] } }, { state: 'final', revenue_lines: [{ amount_cents: 4000 }],
    fee_lines: [{ key: 'platform_commission_amount', amount_cents: -400 }, { key: 'transaction_fee_amount', amount_cents: -400 }, { key: 'shipping_cost_amount', amount_cents: -900 }, { key: 'affiliate_commission_amount', amount_cents: -200 }, { key: 'platform_discount_amount', amount_cents: -435 }] });
  assert.equal(tk.taxaTabelaCents, 800); assert.equal(tk.receitaCents, 4000);
});

test('deploy: patch põe as rotas depois do insumos, uma vez só, e confere os leitores de repasse', () => {
  const { patch, MARK } = require('../scripts/deploy-agent-taxas.cjs');
  const src = 'x\ninsumosEnvioVps.start();\nconst botMonitorApiVps = 1;\nconst loadShopeeSaleFinancialsVps = 1;\nconst loadTikTokSaleFinancialsVps = 1;\n';
  const a = patch(src);
  assert.ok(a.includes(MARK)); assert.equal(patch(a), a);
  assert.ok(a.indexOf(MARK) > a.indexOf('insumosEnvioVps.start();'));
  assert.throws(() => patch('insumosEnvioVps.start();'), /falta/);
});
