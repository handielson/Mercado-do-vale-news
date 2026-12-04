// budget-cheapest-v1: teste focado com a ENTRADA REAL da execução 79341 (03/12 20:43, "Tem célula até 750 reais" + "a lista atualizada"):
// antes "Não consegui confirmar uma opção agora; um atendente vai conferir"; depois aviso da faixa + os 3 mais em conta em estoque.
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo antes do patch) e MDV_N8N_EXEC_ATE750 (runData reduzido, JSON).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-budget-cheapest.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_ATE750: execFile } = process.env;
const skip = !(snapshot && execFile) && 'sem snapshot/execução real';
const load = () => { const before = JSON.parse(fs.readFileSync(snapshot, 'utf8')); return { before, after: m.patchWorkflow(before) }; };

test('execução real 79341: antes lista vazia → atendente; depois "Até R$ 750 não temos…" + 3 mais baratos com Pix e cartão', { skip }, () => {
  const { before, after } = load();
  const rd = JSON.parse(fs.readFileSync(execFile, 'utf8')).runData;
  const real = rd[m.CONTEXTO][0].data.main[0][0].json;
  const old = runNode(before, m.CONTEXTO, rd)[0];
  assert.equal(old.salesAvailabilityStatus, real.salesAvailabilityStatus, 'reproduz');
  assert.equal(old.requiresSpecialistHandoff, true);
  const now = runNode(after, m.CONTEXTO, rd)[0];
  assert.equal(now.requiresSpecialistHandoff, false);
  const out = String(now.deterministicCatalogOutput);
  assert.match(out, /^Até R\$ 750 não temos celular disponível no momento 😕\[\[BR\]\]As opções mais em conta que temos são:/);
  const prices = (out.match(/💰 R\$\s([\d.]+,\d{2}) à vista/g) || []).map((s) => Number(s.replace(/[^\d,]/g, '').replace(',', '.')));
  assert.equal(prices.length, 3);
  assert.deepEqual([...prices].sort((a, b) => a - b), prices, 'do mais barato');
  assert.ok(prices.every((p) => p > 750));
});

test('só o Contexto Produtos muda; connections iguais; idempotente', { skip }, () => {
  const { before, after } = load();
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.CONTEXTO]);
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
