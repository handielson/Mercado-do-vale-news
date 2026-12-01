// burst-image-wins-v1: teste focado com a ENTRADA REAL das execuções 78851 (imagem) e 78852 ("Já fiz"), 01/12/2026.
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo de produção antes do patch), MDV_N8N_EXEC_PRINT_IMG e MDV_N8N_EXEC_PRINT_TXT (execution_data).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const parse = require('./n8n-flatted-parse.cjs');
const m = require('../scripts/n8n-burst-image-wins.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_PRINT_IMG: execImg, MDV_N8N_EXEC_PRINT_TXT: execTxt } = process.env;
const skip = !(snapshot && execImg && execTxt) && 'sem snapshot/execuções reais';
const out = (rd, name) => rd[name]?.[0]?.data?.main?.[0] || [];

function runNode(workflow, name, rd, json, extraNodes = {}, store = {}) {
  const code = workflow.nodes.find((n) => n.name === name).parameters.jsCode;
  const $ = (node) => ({ first: () => (node in extraNodes ? { json: extraNodes[node] } : out(rd, node)[0] || { json: {} }) });
  return new Function('$', '$json', '$getWorkflowStaticData', '$execution', code)($, json, () => store, { id: '1' }).map((i) => i.json);
}

test('execuções reais 78851/78852: antes do patch a imagem parava; depois a imagem responde e o texto para', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const img = parse(fs.readFileSync(execImg, 'utf8')).resultData.runData;
  const txt = parse(fs.readFileSync(execTxt, 'utf8')).resultData.runData;
  const inImg = out(img, 'Rajada - Buscar mensagens')[0].json;
  const inTxt = out(txt, 'Rajada - Buscar mensagens')[0].json;
  assert.equal(out(img, 'Controle Bot - Verificar Cliente')[0].json.whatsappImageReceived, true);
  assert.deepEqual(runNode(before, m.NODE, img, inImg), [], 'defeito reproduzido: imagem parava');
  assert.equal(runNode(before, m.NODE, txt, inTxt)[0].burstConversationV1, '[Imagem recebida]\nJá fiz');
  const [win] = runNode(after, m.NODE, img, inImg);
  assert.equal(win.burstConversationV1, '[Imagem recebida]\nJá fiz');
  assert.equal(win.burstReasonV1, 'imagem_juntou');
  assert.deepEqual(runNode(after, m.NODE, txt, inTxt), []);
  // a continuação da imagem chega ao print da PayJoy com os bytes (estado real do Buscar Controle da 78852)
  const store = {};
  const control = out(txt, 'Controle Bot - Buscar Controle')[0].json;
  const verifImg = out(img, 'Controle Bot - Verificar Cliente')[0].json;
  const [applied] = runNode(after, 'Controle Bot - Aplicar Controle', img, control, { 'Controle Bot - Verificar Cliente': verifImg, 'Rajada - Juntar mensagens': win }, store);
  const t0 = Date.parse(txt['Controle Bot - Aplicar Controle'][0].startTime ? new Date(txt['Controle Bot - Aplicar Controle'][0].startTime).toISOString() : 0);
  const realNow = Date.now; Date.now = () => t0;
  try {
    const [prep] = runNode(after, 'WhatsApp - Preparar print PayJoy', img, applied, {}, store);
    assert.equal(prep.payjoyPrint, true);
    assert.ok(prep.payjoyImageBase64.length > 1000);
    assert.equal(prep.conversation, '[Imagem recebida]\nJá fiz');
  } finally { Date.now = realNow; }
});

test('só o nó da rajada muda, connections iguais, idempotente', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.NODE]);
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
