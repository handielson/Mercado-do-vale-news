// sales-top-memory-v1: teste focado com a ENTRADA REAL da execução 78846 (01/12 ~14:22, "opções de celular ... de memória boa").
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo de produção antes do patch) e MDV_N8N_EXEC_MEMORIA (execution_data 78846).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const parse = require('./n8n-flatted-parse.cjs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-sales-top-memory.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_MEMORIA: exec } = process.env;
const skip = !(snapshot && exec) && 'sem snapshot/execução real';
const mems = (r) => (String(r.deterministicCatalogOutput || r.output || '').match(/📱 \d+GB\/\d+GB/g) || []).map((s) => s.slice(3));

test('execução real 78846: antes a lista inteira (23, com 4/128); depois só a maior RAM ou o maior armazenamento do estoque', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const rd = parse(fs.readFileSync(exec, 'utf8')).resultData.runData;
  const old = mems(runNode(before, m.NODE, rd)[0]);
  assert.equal(old.length, 23);
  assert.ok(old.includes('4GB/128GB'));
  const ram = (s) => Number(s.split('/')[0].replace('GB', '')), sto = (s) => Number(s.split('/')[1].replace('GB', ''));
  const maxRam = Math.max(...old.map(ram)), maxSto = Math.max(...old.map(sto));
  const now = mems(runNode(after, m.NODE, rd)[0]);
  assert.ok(now.length > 0);
  assert.deepEqual(now.filter((s) => ram(s) !== maxRam && sto(s) !== maxSto), []);
  assert.equal(now.length, old.filter((s) => ram(s) === maxRam || sto(s) === maxSto).length);
});

test('só Vendas - Contexto Produtos muda; connections iguais; idempotente', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.NODE]);
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
