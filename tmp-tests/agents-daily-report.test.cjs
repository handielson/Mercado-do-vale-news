'use strict';
// agents-daily-report-v1: relatório do dia da Marta/Estela para o painel do servidor de casa (só leitura, mesma chave do monitor).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAgentsDailyReport, registerAgentsReportRoutes, setEstelaReport, lerEnvio, limitesDia } = require('../services/agentsDailyReport.cjs');
const { patch, MARK, ANCHOR } = require('../scripts/deploy-agents-report.cjs');

const DIA = '2026-12-02';
const T = (h) => new Date(Date.parse(`${DIA}T${h}:00-03:00`));
function fakePool(tabelas) {
  const sqls = [];
  return { sqls, query: async (sql, params) => {
    sqls.push({ sql, params });
    if (/^\s*(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER)/i.test(sql)) throw new Error('rota tem que ser só leitura');
    if (/FROM marketplace_group_config/.test(sql)) return [tabelas.config || []];
    if (/FROM shopee_shop_connections/.test(sql)) return [tabelas.shopee || []];
    if (/MAX\(sent_at\)/.test(sql)) return [[{ ultima: T('15:00') }]];
    if (/FROM marketplace_group_sent/.test(sql)) {
      if (tabelas.semTabela) throw Object.assign(new Error("Table 'mdv.marketplace_group_sent' doesn't exist"), { code: 'ER_NO_SUCH_TABLE' });
      return [(tabelas.sent || []).filter((r) => r.sent_at.getTime() >= params[0] * 1000 && r.sent_at.getTime() < params[1] * 1000)];
    }
    if (/FROM bling_stock_webhook_inbox/.test(sql)) return [tabelas.bling || []];
    return [[]];
  } };
}

test('dia de Recife: limites em UTC-3 e dia inválido é 400', () => {
  assert.deepEqual(limitesDia(DIA), { inicioMs: Date.parse('2026-12-02T03:00:00Z'), fimMs: Date.parse('2026-12-03T03:00:00Z') });
  assert.throws(() => limitesDia('02/12/2026'), (e) => e.statusCode === 400);
});

test('lê os envios do grupo: venda avisada, etiqueta ok/falha; o que só foi marcado na primeira rodada não conta', () => {
  assert.equal(lerEnvio({ ref: 'sale:shopee:primary:2412ABC', kind: 'sale', ok: 1, sent_at: T('10:00') }).canal, 'Shopee MV');
  assert.equal(lerEnvio({ ref: 'sale:shopee:primary:2412ABC', kind: 'sale', ok: 0, sent_at: T('10:00') }), null);
  assert.equal(lerEnvio({ ref: 'print:ml:4455:printed', kind: 'print', ok: 1, sent_at: T('10:00') }).tipo, 'etiqueta-ok');
  assert.equal(lerEnvio({ ref: 'print:ml:4455:intervention:abc123', kind: 'print', ok: 1, sent_at: T('10:00') }).tipo, 'etiqueta-falha');
  assert.equal(lerEnvio({ ref: 'print:shopee:7:99887:err:abc', kind: 'print', ok: 0, sent_at: T('10:00') }).tipo, 'etiqueta-falha');
  assert.equal(lerEnvio({ ref: 'print:ml:4455:printed', kind: 'print', ok: 0, sent_at: T('10:00') }), null);
});

test('Marta: vendas por canal, etiquetas e Bling não repassado do dia; Estela null sem registro', async () => {
  setEstelaReport(null);
  const pool = fakePool({
    config: [{ k: 'group_jid', v: '1203630@g.us' }, { k: 'enabled', v: '1' }],
    shopee: [{ id: 7, display_name: 'Shopee G' }],
    sent: [
      { ref: 'sale:shopee:primary:A1', kind: 'sale', ok: 1, sent_at: T('09:00') },
      { ref: 'sale:shopee:7:A2', kind: 'sale', ok: 1, sent_at: T('09:30') },
      { ref: 'sale:mercado_livre:primary:M1', kind: 'sale', ok: 1, sent_at: T('10:00') },
      { ref: 'sale:tiktok:primary:T1', kind: 'sale', ok: 1, sent_at: T('23:59') },
      { ref: 'sale:tiktok:primary:ONTEM', kind: 'sale', ok: 1, sent_at: new Date(Date.parse(`${DIA}T02:00:00Z`)) },
      { ref: 'print:ml:55:printed', kind: 'print', ok: 1, sent_at: T('11:00') },
      { ref: 'print:shopee:primary:A1:printed', kind: 'print', ok: 1, sent_at: T('11:10') },
      { ref: 'print:tiktok:P1:intervention:ff', kind: 'print', ok: 1, sent_at: T('12:00') },
    ],
    bling: [{ payload: JSON.stringify({ data: { produto: { id: 1234 } } }), last_error: 'Produto sem vínculo', updated_at: T('13:00') }],
  });
  const r = await createAgentsDailyReport({ pool, now: () => Date.parse(`${DIA}T18:00:00Z`) }).relatorio({});
  assert.equal(r.dia, DIA);
  assert.deepEqual(r.marta.vendas_por_canal, { 'Shopee MV': 1, 'Shopee G': 1, 'Mercado Livre': 1, 'TikTok Shop': 1 });
  assert.equal(r.marta.vendas_total, 4);
  assert.deepEqual(r.marta.etiquetas, { ok: 2, falha: 1 });
  assert.equal(r.marta.bling_nao_repassado, 1);
  assert.equal(r.marta.ativo, true);
  assert.ok(r.marta.marcos.some((m) => /Etiqueta NÃO impressa · TikTok Shop · P1/.test(m.texto)));
  assert.ok(r.marta.marcos.some((m) => /Bling não repassado · produto 1234/.test(m.texto)));
  assert.equal(r.estela, null);
  assert.ok(pool.sqls.every((q) => /^\s*SELECT/i.test(q.sql)), 'só SELECT');
});

test('Estela: o agente dela registra a função e os números saem no campo estela; erro dela não derruba a Marta', async () => {
  setEstelaReport(async ({ dia }) => ({ trabalhou: true, estado: 'trabalhando', frase: `Estela conferiu 12 vendas em ${dia}`, problemas: 1, vendas_conferidas: 12 }));
  const r = await createAgentsDailyReport({ pool: fakePool({ semTabela: true }) }).relatorio({ dia: DIA });
  assert.equal(r.estela.vendas_conferidas, 12);
  assert.equal(r.marta.vendas_total, 0, 'tabela que não existe vira zero');
  setEstelaReport(async () => { throw new Error('banco fora'); });
  const r2 = await createAgentsDailyReport({ pool: fakePool({}) }).relatorio({ dia: DIA });
  assert.equal(r2.estela.estado, 'erro');
  setEstelaReport(null);
});

test('rota: sem a chave do monitor dá 401; dia inválido 400', async () => {
  const rotas = {};
  const fastify = { get: (url, fn) => { rotas[url] = fn; } };
  registerAgentsReportRoutes(fastify, { pool: fakePool({}), authorize: (h) => h['x-agent-key'] === 'certa' });
  const reply = () => { const r = { code: (c) => { r.status = c; return r; }, send: (b) => { r.body = b; return r; }, header: () => r }; return r; };
  const r1 = reply(); await rotas['/agent/monitor/agents-report']({ headers: {}, query: {} }, r1);
  assert.equal(r1.status, 401);
  const r2 = reply(); await rotas['/agent/monitor/agents-report']({ headers: { 'x-agent-key': 'certa' }, query: { dia: 'x' } }, r2);
  assert.equal(r2.status, 400);
  const r3 = reply(); const ok = await rotas['/agent/monitor/agents-report']({ headers: { 'x-agent-key': 'certa' }, query: { dia: DIA } }, r3);
  assert.equal(ok.dia, DIA);
});

test('deploy: âncora única, só acrescenta e é idempotente; o vps_server.js do git tem a âncora', () => {
  const src = `a\n${ANCHOR}\nb\n`;
  const out = patch(src);
  assert.ok(out.includes(MARK));
  assert.ok(out.includes('registerAgentsReportRoutes(fastify, { pool, authorize: botMonitorApiVps.authorize,'));
  assert.ok(out.includes('getEstela: () => { try { return stockAuditorVps; } catch { return null; } }'));
  // a linha gerada compila e, sem a Estela no arquivo, getEstela devolve null (sem derrubar a API)
  let opcoes = null;
  const registerAgentsReportRoutes = (_f, o) => { opcoes = o; };
  const linha = out.split('\n').filter((l) => !l.startsWith('//') && l !== 'a' && l !== 'b' && l !== ANCHOR).join('\n')
    .replace("require('./services/agentsDailyReport.cjs').registerAgentsReportRoutes", 'registerAgentsReportRoutes');
  new Function('registerAgentsReportRoutes', 'fastify', 'pool', 'botMonitorApiVps', linha)(registerAgentsReportRoutes, {}, {}, { authorize: () => true });
  assert.equal(opcoes.getEstela(), null);
  assert.equal(patch(out), out);
  assert.throws(() => patch('sem âncora'), /anchor drift \(0\)/);
  for (const f of ['vps_server.js', 'vps_server.cjs']) {
    const p = path.join(__dirname, '..', f);
    if (fs.existsSync(p)) assert.equal(fs.readFileSync(p, 'utf8').split(ANCHOR).length - 1, 1, f);
  }
});

test('Estela pelo dailyNumbers do auditor (stockAuditorVps): frase, problemas e última rodada; sem auditor fica null', async () => {
  setEstelaReport(null);
  const auditor = { dailyNumbers: async (dia) => ({ agente: 'Estela do Estoque', dia, vendas_conferidas: 14, vendas_ok: 12, vendas_com_problema: 2,
    problemas_por_tipo: { imei_faltando: 1 }, propostas_abertas: 5, propostas_aplicadas: 0, resolvidas_no_dia: 3, ultima_rodada: '2026-12-02T17:30:00.000Z' }) };
  const r = await createAgentsDailyReport({ pool: fakePool({}), now: () => Date.parse(`${DIA}T18:00:00Z`), getEstela: () => auditor }).relatorio({ dia: DIA });
  assert.equal(r.estela.frase, 'Estela conferiu 14 vendas (12 ok, 2 com problema); 3 problemas resolvidos no dia; 5 propostas abertas agora.');
  assert.equal(r.estela.problemas, 2);
  assert.equal(r.estela.trabalhou, true);
  assert.equal(r.estela.ultima, Date.parse('2026-12-02T17:30:00.000Z'));
  assert.deepEqual(r.estela.problemas_por_tipo, { imei_faltando: 1 });
  const sem = await createAgentsDailyReport({ pool: fakePool({}), getEstela: () => null }).relatorio({ dia: DIA });
  assert.equal(sem.estela, null);
  const quebrada = await createAgentsDailyReport({ pool: fakePool({}), getEstela: () => ({ dailyNumbers: async () => { throw new Error('tabela nova não existe'); } }) }).relatorio({ dia: DIA });
  assert.equal(quebrada.estela.estado, 'erro');
});
