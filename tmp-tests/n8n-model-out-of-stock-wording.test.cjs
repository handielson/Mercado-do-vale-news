// model-waiting-stock-v1 + sold-out-list-no-restock-v1: frase do dono para modelo fora da lista já enviada,
// em lista com quebras de linha e sem prometer reposição (o robô não tem dado de reposição).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-model-out-of-stock-wording.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
test('o prompt do Especialista - Vendas usa "Esse modelo está esgotado no momento" em lista, sem reposição', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const prompt = after.nodes.find((n) => n.name === m.NODE).parameters.options.systemMessage;
  assert.ok(prompt.includes(m.V3_QUOTE));
  assert.equal(m.V3_TEMPLATE.split('[[BR]]').join('\n'),
    'Esse modelo está esgotado no momento, Nome 😕\n\nSe quiser, me diga o que é mais importante para você:\n💰 Preço\n📸 Câmera\n💾 Armazenamento\n\nAí eu te indico uma opção entre os modelos da lista 😊');
  assert.doesNotMatch(m.V3_TEMPLATE, /chegar|chegada|caminho|reposi|repor|aguardando|em breve/i);
  assert.ok(!prompt.includes('esperando chegar, Nome'));
  assert.ok(!prompt.includes(m.OLD));
  const general = after.nodes.find((n) => n.name === m.GENERAL_NODE).parameters.options.systemMessage;
  assert.ok(general.includes(m.NO_RESTOCK_MARK));
  assert.deepEqual(m.patchWorkflow(after), after);
  const changed = after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name).sort();
  assert.ok(changed.length === 0 || JSON.stringify(changed) === JSON.stringify([...m.NODES].sort()), changed.join(','));
  assert.deepEqual(after.connections, before.connections);
});
