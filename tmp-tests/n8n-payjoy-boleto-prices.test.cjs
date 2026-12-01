// payjoy-boleto-prices-v1: teste focado com a ENTRADA REAL da execução 78849 (01/12 ~14:26, "esses preços são no boleto").
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo de produção antes do patch) e MDV_N8N_EXEC_BOLETO (execution_data 78849).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const parse = require('./n8n-flatted-parse.cjs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-payjoy-boleto-prices.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_BOLETO: exec } = process.env;
const skip = !(snapshot && exec) && 'sem snapshot/execução real';

test('execução real 78849: antes "Sim! Temos financiamento…" + link; depois preços da lista = PIX/cartão 12x, boleto só PayJoy, oferece o link', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const rd = parse(fs.readFileSync(exec, 'utf8')).resultData.runData;
  const run = (wf) => { const store = {}; runNode(wf, 'Controle Bot - Aplicar Controle', rd, { store }); const [r] = runNode(wf, m.NODE, rd, { store }); return { r, store }; };
  const old = run(before);
  assert.match(old.r.output, /^Sim! Temos financiamento de celulares pela PayJoy/);
  const now = run(after);
  assert.equal(now.r.output, 'Os preços da lista são à vista no PIX ou no cartão de crédito em até 12x, como aparece em cada aparelho. 😊|||No boleto, a compra é só pelo financiamento da PayJoy: a entrada e as parcelas são definidas pela análise de crédito da PayJoy.|||Quer que eu envie o link para você fazer a análise?');
  const jid = rd['Parse Classificacao'][0].data.main[0][0].json.remoteJid;
  assert.equal(now.store.payjoyByJid[jid].status, 'awaiting_link_confirmation');
  assert.equal(now.r.payjoyNeedsHandoff, false);
});

test('só Pagamento - Politica muda; connections iguais; idempotente', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.NODE]);
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
