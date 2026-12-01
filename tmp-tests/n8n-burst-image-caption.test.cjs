// burst-image-caption-v1: teste focado com as ENTRADAS REAIS das execuções 78851 (imagem) e 78852 ("Já fiz"), 01/12/2026,
// com a imagem trocada por uma imagem COM legenda (como o histórico passa a gravar: legenda + message_type "imageMessage").
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo de produção antes do patch), MDV_N8N_EXEC_PRINT_IMG e MDV_N8N_EXEC_PRINT_TXT.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const parse = require('./n8n-flatted-parse.cjs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-burst-image-caption.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_PRINT_IMG: execImg, MDV_N8N_EXEC_PRINT_TXT: execTxt } = process.env;
const skip = !(snapshot && execImg && execTxt) && 'sem snapshot/execuções reais';
const CAPTION = 'olha o resultado da payjoy';

function withCaption(rd, imageId) {
  const rows = rd['Rajada - Buscar mensagens'][0].data.main[0][0].json.rows.map((r) => (r.wa_message_id === imageId
    ? { ...r, message_text: CAPTION, message_type: 'imageMessage' } : r));
  return { rows };
}

test('execuções reais 78851/78852 com legenda: antes a imagem com legenda parava; depois responde e junta a legenda + "Já fiz"', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const img = parse(fs.readFileSync(execImg, 'utf8')).resultData.runData;
  const txt = parse(fs.readFileSync(execTxt, 'utf8')).resultData.runData;
  const verif = { ...img['Controle Bot - Verificar Cliente'][0].data.main[0][0].json, conversation: CAPTION, whatsappOriginalCaption: CAPTION };
  const imageId = verif.messageId;
  const nodes = { 'Controle Bot - Verificar Cliente': verif };
  assert.deepEqual(runNode(before, m.MERGE, img, { json: withCaption(img, imageId), nodes }), [], 'defeito reproduzido');
  const [win] = runNode(after, m.MERGE, img, { json: withCaption(img, imageId), nodes });
  assert.equal(win.burstConversationV1, CAPTION + '\nJá fiz');
  assert.deepEqual(runNode(after, m.MERGE, txt, { json: withCaption(txt, imageId) }), []);
  // sem legenda continua igual à v1.2.929
  assert.equal(runNode(after, m.MERGE, img)[0].burstConversationV1, '[Imagem recebida]\nJá fiz');
});

test('só Registrar Entrada (messageType) e Rajada - Juntar mensagens mudam; connections iguais; idempotente', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name).sort(), [...m.NODES].sort());
  const log = (wf) => JSON.stringify(wf.nodes.find((n) => n.name === m.LOG).parameters.bodyParameters.parameters.filter((p) => p.name !== 'messageType'));
  assert.equal(log(after), log(before), 'só o messageType do Registrar Entrada muda');
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
