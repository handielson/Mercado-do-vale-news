// agent-monitor-parcelas-v1 (06/12/2026): GET /agent/monitor/products traz `parcelas` calculadas pela tabela da maquininha
// (mesma regra do PDV: utils/paymentFeeCalculations.ts → getCreditInstallmentOptions), para os agentes do painel do CCE.
// Rodar: node --experimental-strip-types --test tmp-tests/agent-monitor-parcelas.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { getCreditInstallmentOptions } from '../utils/paymentFeeCalculations.ts';

const require = createRequire(import.meta.url);
const { createBotMonitorApi } = require('../services/botMonitorApi.cjs');
const { parcelasDaTabela, opcoesCreditoPdv, normalizarTaxa } = require('../services/agentInstallments.cjs');
const deploy = require('../scripts/deploy-agent-monitor-parcelas.cjs');

const KEY = 'm'.repeat(40);
// Tabela de exemplo no formato cru de GET /payment-fees (colunas do banco, números em texto como o mysql2 devolve).
const presencial = [3.99, 5.09, 5.78, 6.46, 7.14, 7.81, 8.67, 9.33, 9.98, 10.62, 11.26, 11.90];
const TABELA = [
  { method: 'pix', channel: 'presencial', installments: 1, applied_fee_pct: '0.00', operator_fee_pct: '0.00' },
  { method: 'debit', channel: 'presencial', installments: 1, applied_fee_pct: '0.00', operator_fee_pct: '0.00' },
  ...presencial.map((pct, i) => ({ method: 'credit', channel: 'presencial', installments: i + 1, applied_fee_pct: pct.toFixed(2), operator_fee_pct: (pct - 1).toFixed(2) })),
  // crédito online sem taxa: o PDV não usa (perde no desempate), o agente também não
  ...Array.from({ length: 12 }, (_, i) => ({ method: 'credit', channel: 'online_mp', installments: i + 1, applied_fee_pct: '0.00', operator_fee_pct: '0.00' })),
  // acima de 12x o PDV não oferece
  { method: 'credit', channel: 'presencial', installments: 13, applied_fee_pct: '15.00', operator_fee_pct: '13.00' },
];

function poolCom({ produtos, taxas, sqls = [] }) {
  return { sqls, async query(sql, params) {
    sqls.push(sql);
    if (/FROM payment_fees/.test(sql)) { if (taxas instanceof Error) throw taxas; return [taxas]; }
    assert.match(sql, /FROM products/);
    return [produtos];
  } };
}
const C73 = { id: 'c73', name: 'Realme C73 - Roxo / 8GB / 256GB - REAL0001-01', sku: 'REAL0001-01', price_retail: '138900.00', price_promo: null, stock_quantity: 4, cor: 'Roxo', ram: '8GB', armazenamento: '256GB' };

test('1x, 6x e 12x batem com a regra do PDV (R$ 1.389,00)', () => {
  const p = parcelasDaTabela(138900, TABELA);
  assert.equal(p.length, 12, 'de 1x até 12x (máximo do PDV)');
  assert.deepEqual(p.map((x) => x.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(p[0], { n: 1, valorParcela: 1444.42, total: 1444.42 }, '1x no crédito usa 3,99%');
  assert.deepEqual(p[5], { n: 6, valorParcela: 249.58, total: 1497.48 });
  assert.deepEqual(p[11], { n: 12, valorParcela: 129.52, total: 1554.29 }, 'igual ao bot: 12x de R$ 129,52');
});

test('a porta CJS é idêntica ao getCreditInstallmentOptions do PDV (vários preços)', () => {
  const pdvFees = TABELA.map(normalizarTaxa);
  for (const cents of [1, 99, 1490, 89900, 138900, 266000, 999999]) {
    assert.deepEqual(opcoesCreditoPdv(cents, TABELA), getCreditInstallmentOptions(cents, pdvFees), `preço ${cents}`);
    assert.deepEqual(parcelasDaTabela(cents, TABELA), getCreditInstallmentOptions(cents, pdvFees)
      .map((o) => ({ n: o.installments, valorParcela: o.monthlyPayment / 100, total: o.totalWithFee / 100 })));
  }
});

test('valores em reais com 2 casas', () => {
  for (const x of parcelasDaTabela(99999, TABELA)) {
    assert.equal(Math.round(x.valorParcela * 100) / 100, x.valorParcela);
    assert.equal(Math.round(x.total * 100) / 100, x.total);
  }
});

test('rota de produtos: cada produto ganha parcelas pelo preço que o cliente paga (promoção ativa)', async () => {
  const promo = { ...C73, id: 'p2', sku: 'PR', price_promo: '100000', promo_start: '2026-01-01', promo_end: '2026-12-31' };
  const api = createBotMonitorApi({ pool: poolCom({ produtos: [C73, promo], taxas: TABELA }), key: KEY, fetchImpl: null, now: () => Date.parse('2026-12-06') });
  const r = await api.products({ q: 'c73' });
  assert.deepEqual(r.products[0].parcelas[11], { n: 12, valorParcela: 129.52, total: 1554.29 });
  assert.deepEqual(r.products[0].parcelas[5], { n: 6, valorParcela: 249.58, total: 1497.48 });
  assert.deepEqual(r.products[1].parcelas[11], { n: 12, valorParcela: 93.25, total: 1119 }, 'promoção: 100000 × 1,119 / 12');
});

test('sem tabela (vazia, sem crédito ou erro ao ler), o campo é omitido', async () => {
  for (const taxas of [[], TABELA.filter((t) => t.method !== 'credit'), new Error('sem tabela')]) {
    const api = createBotMonitorApi({ pool: poolCom({ produtos: [C73], taxas }), key: KEY, fetchImpl: null });
    const r = await api.products({ q: 'c73' });
    assert.equal(r.products.length, 1, 'produto continua vindo');
    assert.ok(!('parcelas' in r.products[0]), 'campo omitido');
  }
  assert.equal(parcelasDaTabela(138900, []), null);
  assert.equal(parcelasDaTabela(0, TABELA), null, 'sem preço, sem parcelas');
});

test('sem produto não lê a tabela; a tabela é lida uma vez por pedido', async () => {
  const sqls = [];
  const api = createBotMonitorApi({ pool: poolCom({ produtos: [], taxas: TABELA, sqls }), key: KEY, fetchImpl: null });
  await api.products({ q: 'nada' });
  assert.ok(!sqls.some((s) => /payment_fees/.test(s)));
  const sqls2 = [];
  const api2 = createBotMonitorApi({ pool: poolCom({ produtos: [C73], taxas: TABELA, sqls: sqls2 }), key: KEY, fetchImpl: null });
  await api2.products({ q: 'c73|realme' });
  assert.equal(sqls2.filter((s) => /payment_fees/.test(s)).length, 1);
});

test('a resposta continua sem dado de cliente', async () => {
  const sqls = [];
  const api = createBotMonitorApi({ pool: poolCom({ produtos: [{ ...C73, imei: '359999999999999', customer_phone: '5587999990001' }], taxas: TABELA, sqls }), key: KEY, fetchImpl: null });
  const r = await api.products({ q: 'c73' });
  assert.deepEqual(Object.keys(r.products[0]).sort(), ['name', 'parcelas', 'price', 'promo_price', 'sku', 'stock', 'term', 'variant']);
  for (const p of r.products[0].parcelas) assert.deepEqual(Object.keys(p), ['n', 'valorParcela', 'total']);
  const txt = JSON.stringify(r);
  assert.ok(!/imei|serial|phone|telefone|cpf|customer|cliente|remote_jid|@s\.whatsapp/i.test(txt));
  assert.ok(!/3599999|5587999/.test(txt));
  assert.ok(!sqls.some((s) => /\b(customers|sales|orders|n8n_bot_messages)\b/i.test(s)), 'não lê tabelas de cliente');
});

test('deploy por âncora: só módulos, confere as âncoras no server.js e lista os dois módulos', () => {
  assert.deepEqual(deploy.MODULES, ['services/agentInstallments.cjs', 'services/botMonitorApi.cjs']);
  const ok = "x\nconst botMonitorApiVps = require('./services/botMonitorApi.cjs').registerBotMonitorRoutes(fastify, { pool });\nfastify.get('/payment-fees', async (req, reply) => {\n";
  assert.equal(deploy.patch(ok), ok, 'server.js não muda');
  assert.throws(() => deploy.patch('sem nada'), /falta/);
});
