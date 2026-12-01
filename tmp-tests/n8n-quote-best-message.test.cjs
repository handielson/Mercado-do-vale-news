// quote-best-message-v1: teste focado com a ENTRADA REAL da execução 78848 (Vanusa, 01/12 ~14:23, rajada de 3 mensagens).
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo de produção antes do patch) e MDV_N8N_EXEC_VANUSA (execution_data 78848).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const parse = require('./n8n-flatted-parse.cjs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-quote-best-message.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_VANUSA: exec } = process.env;
const skip = !(snapshot && exec) && 'sem snapshot/execução real';
const quoted = (items) => items.filter((i) => i.replyToWaMessageId).map((i) => [i.messageIndex, i.replyToText]);

test('execução real 78848: antes marcava "Loja"; depois marca "Precisa de que" (primeira pergunta) com o id dela', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const rd = parse(fs.readFileSync(exec, 'utf8')).resultData.runData;
  const real = rd[m.NODE][0].data.main[0].map((i) => i.json);
  const old = runNode(before, m.NODE, rd);
  assert.deepEqual(quoted(old), quoted(real), 'reproduz a marcação real');
  assert.deepEqual(quoted(old), [[1, 'Loja']]);
  const now = runNode(after, m.NODE, rd);
  assert.deepEqual(quoted(now), [[1, 'Precisa de que']]);
  const rows = rd['Rajada - Buscar mensagens'][0].data.main[0][0].json.rows;
  assert.equal(now[0].replyToWaMessageId, rows.find((r) => r.message_text === 'Precisa de que').wa_message_id);
  assert.deepEqual(now.map((i) => i.message), old.map((i) => i.message), 'texto da resposta igual');
});

test('só o nó Dividir mensagens muda; connections iguais; idempotente', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.NODE]);
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
