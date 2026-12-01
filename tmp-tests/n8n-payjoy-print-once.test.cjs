// payjoy-print-once-v1: teste focado com a ENTRADA REAL da execução 78849 (01/12 ~14:26, "esses preços são no boleto"):
// a cliente já tinha mandado imagem e o robô já tinha perguntado se era o resultado da PayJoy; mesmo assim pediu o print.
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo de produção antes do patch) e MDV_N8N_EXEC_BOLETO (execution_data 78849).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const parse = require('./n8n-flatted-parse.cjs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-payjoy-print-once.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_BOLETO: exec } = process.env;
const skip = !(snapshot && exec) && 'sem snapshot/execução real';

test('execução real 78849: antes pedia o print de novo; depois manda o link e pede os valores por texto', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const rd = parse(fs.readFileSync(exec, 'utf8')).resultData.runData;
  const run = (wf) => { const store = {}; runNode(wf, 'Controle Bot - Aplicar Controle', rd, { store }); return runNode(wf, m.PAY, rd, { store })[0].output; };
  const old = run(before);
  assert.equal(old, rd[m.PAY][0].data.main[0][0].json.output, 'reproduz a resposta real');
  assert.match(old, /Envie um print desse resultado/);
  const now = run(after);
  assert.doesNotMatch(now, /\bprint\b/i);
  assert.match(now, /payjoy\.com/);
  assert.match(now, /Não consegui ver a imagem que você mandou\. Quando tiver o resultado, me informe por texto o valor aprovado e o percentual de entrada\./);
  assert.equal(now.replace(/Não consegui ver a imagem que você mandou\. Quando tiver o resultado, me informe por texto/, 'Envie um print desse resultado ou me informe'), old, 'só a frase do print muda');
});

test('só Pagamento - Politica e PayJoy - Calcular entrada do print mudam; connections iguais; idempotente', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name).sort(), [...m.NODES].sort());
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
