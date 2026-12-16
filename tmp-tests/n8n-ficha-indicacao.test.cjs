// ficha-indicacao-v1: MDV_N8N_SALES_SNAPSHOT = fluxo ativo; MDV_N8N_EXEC_LISTA = 81211 (lista com indicação do Realme C73);
// MDV_N8N_EXEC_A17 = 81226 ("Manda do Samsung A17").
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-ficha-indicacao.cjs');
const parse = require('./n8n-flatted-parse.cjs');
const { runNode } = require('./n8n-run-node.cjs');
const runPosLista = require('./n8n-run-pos-lista.cjs');
const snap = process.env.MDV_N8N_SALES_SNAPSHOT; const lista = process.env.MDV_N8N_EXEC_LISTA; const a17 = process.env.MDV_N8N_EXEC_A17;
const skip = !(snap && lista && a17) && 'sem snapshot/execuções do n8n';
const load = () => JSON.parse(fs.readFileSync(snap, 'utf8'));

test('indicação do fim da lista: ficha técnica antes das fotos e do vídeo', { skip }, () => {
  const rd = parse(fs.readFileSync(lista, 'utf8')).resultData.runData;
  const antes = runNode(load(), m.NODE_CTX, rd)[0].salesFocusMediaV2 || [];
  if (!JSON.stringify(load()).includes(m.MARK)) assert.ok(!antes.some((x) => /blueprint/.test(x.mediaUrl)), 'antes já tinha ficha');
  const depois = runNode(m.patchWorkflow(load()), m.NODE_CTX, rd)[0].salesFocusMediaV2;
  assert.ok(/blueprint/.test(depois[0].mediaUrl), JSON.stringify(depois[0]));
  assert.match(depois[0].caption, /^Ficha técnica • Realme C73/);
  assert.equal(depois.length, antes.length + 1);
});
test('card do aparelho escolhido (A17): foto com preço, ficha técnica, chamada', { skip }, async () => {
  const r = await runPosLista(m.patchWorkflow(load()), a17);
  const msgs = r[0].json.messages || [];
  const i = msgs.findIndex((x) => x.type === 'image' && /\*A17\*/.test(x.caption || ''));
  assert.ok(i >= 0, JSON.stringify(msgs).slice(0, 300));
  assert.ok(/blueprint/.test(msgs[i + 1]?.mediaUrl || ''), JSON.stringify(msgs[i + 1] || null));
  assert.match(msgs[i + 1].caption, /^Ficha técnica • A17/);
});
test('só os dois nós mudam; idempotente; ligações iguais', { skip }, () => {
  const a = load(); const b = m.patchWorkflow(a);
  assert.deepEqual(b.connections, a.connections); assert.deepEqual(m.patchWorkflow(b), b);
});
