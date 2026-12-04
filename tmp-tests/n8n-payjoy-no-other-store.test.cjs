// payjoy-no-other-store-v1: teste focado no nó "Pagamento - Politica" do fluxo de produção (MDV_N8N_SALES_SNAPSHOT, antes do patch).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-payjoy-no-other-store.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
const node = (w) => w.nodes.find((n) => n.name === m.PAGAMENTO).parameters.jsCode;

test('produção: as 3 respostas do link da PayJoy perdem "Se a página mostrar outra loja..." e o resto do texto fica', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  assert.equal(node(before).split(m.OLD).length - 1, 3, 'antes: frase nos 3 caminhos');
  const after = m.patchWorkflow(before);
  assert.doesNotMatch(node(after), /outra loja|fale comigo antes de prosseguir/i);
  assert.equal(node(after).split('Envie um print desse resultado ou me informe o valor aprovado e o percentual de entrada.||Com essas informações, calculo quanto você precisa ter de entrada sobre o valor aprovado pela PayJoy.').length - 1, 3);
  assert.deepEqual(m.patchWorkflow(after), after, 'idempotente');
  for (const [i, n] of before.nodes.entries()) if (n.name !== m.PAGAMENTO) assert.deepEqual(after.nodes[i], n, n.name);
});
