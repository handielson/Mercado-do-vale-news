// state-timeout-catalog-v1: timeout ao gravar o estado não derruba a lista de celulares (cliente +55 87 9186-4929, 19/12).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-state-timeout-catalog.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';

function restaurar(workflow, persisted, prepared) {
  const code = workflow.nodes.find((n) => n.name === m.NODE).parameters.jsCode;
  const $ = () => ({ first: () => ({ json: prepared }) });
  const store = {};
  return new Function('$json', '$', '$getWorkflowStaticData', '$runIndex', code)(persisted, $, () => store, 0);
}
const LISTA = { remoteJid: '558791864929@s.whatsapp.net', conversation: 'Quero receber a lista de celulares atualizada', conversationAction: 'listar_catalogo',
  deterministicCatalogOutput: 'Celulares disponiveis agora', output: 'Celulares disponiveis agora[[BR]]...', n8nBotControl: { blocked: false } };
const TIMEOUT = { error: { message: 'timeout of 30000ms exceeded', name: 'AxiosError' } };

test('timeout da API: a lista de celulares sai; pedido/PayJoy/recusa continuam como antes', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  assert.equal(restaurar(before, TIMEOUT, LISTA).length, 0); // o defeito, reproduzido
  const ok = restaurar(after, TIMEOUT, LISTA);
  assert.equal(ok.length, 1); assert.equal(ok[0].json.catalogDeliveredWithoutStateV1, true); assert.equal(ok[0].json.output, LISTA.output);
  assert.equal(restaurar(after, TIMEOUT, { ...LISTA, orderDraft: { item: 1 } }).length, 0);
  assert.equal(restaurar(after, TIMEOUT, { ...LISTA, payjoyCalculation: { x: 1 } }).length, 0);
  assert.equal(restaurar(after, TIMEOUT, { ...LISTA, humanHandoffPaused: true }).length, 0);
  assert.equal(restaurar(after, TIMEOUT, { ...LISTA, conversationAction: 'responder', deterministicCatalogOutput: '' }).length, 0);
  assert.equal(restaurar(after, {}, LISTA).length, 0); // sem erro de rede (resposta vazia) continua como antes
  assert.equal(m.patchWorkflow(after).nodes.find((n) => n.name === m.NODE).parameters.jsCode, after.nodes.find((n) => n.name === m.NODE).parameters.jsCode);
});
