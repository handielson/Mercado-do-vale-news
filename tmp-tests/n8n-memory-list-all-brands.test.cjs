// memory-list-all-brands-v1: teste focado com a ENTRADA REAL da execução 79112 (02/12, "o bot não enviou o realme com 512gb").
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo de produção antes do patch) e MDV_N8N_EXEC_REALME512 (execution_data 79112).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const parse = require('./n8n-flatted-parse.cjs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-memory-list-all-brands.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_REALME512: exec } = process.env;
const skip = !(snapshot && exec) && 'sem snapshot/execução real';
const items = (out) => (String(out || '').match(/\d+\. [^\[]+\[\[BR\]\]\s*📱 \d+GB\/\d+GB/g) || []).map((s) => s.replace(/\[\[BR\]\]\s*📱 /, ' '));

test('execução real 79112: antes só a família Poco X8 (igual à resposta real); depois entra o Realme 14 5G 12/512 no fim, resto igual', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const rd = parse(fs.readFileSync(exec, 'utf8')).resultData.runData;
  const real = rd[m.NODE][0].data.main[0][0].json.deterministicCatalogOutput;
  const old = runNode(before, m.NODE, rd)[0].deterministicCatalogOutput;
  assert.equal(old, real, 'reproduz a lista real');
  assert.ok(!/14 5G/.test(old));
  const now = runNode(after, m.NODE, rd)[0].deterministicCatalogOutput;
  assert.deepEqual(items(now), [...items(old), '4. 14 5G 12GB/512GB']);
  assert.ok(now.startsWith(real.split('[[MSG]]Qual modelo')[0]), 'o começo da lista não muda');
  assert.match(now, /🏷️ \*Realme\*/);
});

test('só Vendas - Contexto Produtos muda; connections iguais; idempotente', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.NODE]);
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
