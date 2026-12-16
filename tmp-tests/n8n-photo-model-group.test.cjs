// photo-model-group-v1: MDV_N8N_SALES_SNAPSHOT = fluxo ativo; MDV_N8N_EXEC_ALEXANDRO = execution_data da 81218 (16/12, "Ambas" no Redmi 17).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-photo-model-group.cjs');
const runPosLista = require('./n8n-run-pos-lista.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT; const exec = process.env.MDV_N8N_EXEC_ALEXANDRO;
const skip = !(snapshot && exec) && 'sem snapshot/execução do n8n';
const load = () => JSON.parse(fs.readFileSync(snapshot, 'utf8'));
const saida = (r) => [r[0].json.output || '', ...(r[0].json.messages || []).map((x) => `${x.type}:${x.caption || x.text || ''}`)];

test('Alexandro: Redmi 17 4G e 5G (5 versões) → manda as fotos em vez de pedir 3 números', { skip }, async () => {
  const depois = saida(await runPosLista(m.patchWorkflow(load()), exec));
  assert.ok(!depois.some((x) => /até 3 modelos por vez/.test(x)), depois.join(' || '));
  assert.ok(depois.some((x) => /^image:.*Redmi 17 4G/i.test(x)), depois.join(' || '));
  assert.ok(depois.some((x) => /^image:.*Redmi 17 5G/i.test(x)), depois.join(' || '));
});
test('4 modelos diferentes ainda pedem para escolher 3', { skip }, async () => {
  const pick = (rd) => { const j = rd['Parse Classificacao'][0].data.main[0][0].json; j.salesFlowItemNumbers = [1, 4, 5, 6]; j.salesFlowItemNumber = 1; };
  const r = saida(await runPosLista(m.patchWorkflow(load()), exec, { mutate: pick }));
  assert.ok(r.some((x) => /até 3 modelos por vez/.test(x)), r.join(' || '));
});
test('só o nó Pos Lista muda; idempotente', { skip }, () => {
  const a = load(); const b = m.patchWorkflow(a);
  assert.deepEqual(b.connections, a.connections);
  assert.deepEqual(m.patchWorkflow(b), b);
  assert.deepEqual(b.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(a.nodes[i])).map((n) => n.name), JSON.stringify(a).includes(m.MARK) ? [] : [m.NODE]);
});
