// model-variant-v1: teste focado com as ENTRADAS REAIS das execuções 79214 ("C85 é o pro?" → "Temos sim" com o C85 5G) e 79251 ("Sim" à
// pergunta "Você estava procurando a versão Pro?" → orçamento do C85 5G de novo). Exige MDV_N8N_SALES_SNAPSHOT (fluxo antes do patch),
// MDV_N8N_EXEC_C85PRO (execution_data 79214) e MDV_N8N_EXEC_C85SIM (79251). O Pos Lista reconfere preço na API de produtos (rede).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const parse = require('./n8n-flatted-parse.cjs');
const { runNode } = require('./n8n-run-node.cjs');
const runPosLista = require('./n8n-run-pos-lista.cjs');
const m = require('../scripts/n8n-model-variant.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_C85PRO: execPro, MDV_N8N_EXEC_C85SIM: execSim } = process.env;
const skip = !(snapshot && execPro && execSim) && 'sem snapshot/execuções reais';
const load = () => { const before = JSON.parse(fs.readFileSync(snapshot, 'utf8')); return { before, after: m.patchWorkflow(before) }; };

test('execução real 79214: antes "Temos sim" com o C85 5G; depois "não temos o C85 Pro" + o C85 5G', { skip }, async () => {
  const { before, after } = load();
  const real = parse(fs.readFileSync(execPro, 'utf8')).resultData.runData[m.POS][0].data.main[0][0].json.output;
  const old = (await runPosLista(before, execPro))[0].json.output;
  assert.equal(old, real, 'reproduz');
  assert.match(old, /^Temos sim/);
  const now = (await runPosLista(after, execPro))[0].json.output;
  assert.match(now, /^No momento não temos o C85 Pro em estoque 😕/);
  assert.match(now, /C85 5G — 8GB\/256GB/);
  assert.doesNotMatch(now, /Temos sim/);
});

test('execução real 79251: antes orçamento do C85 5G como se fosse o pedido; depois avisa que o Realme C85 Pro está esgotado antes', { skip }, () => {
  const { before, after } = load();
  const rd = parse(fs.readFileSync(execSim, 'utf8')).resultData.runData;
  const real = rd[m.CONTEXTO][0].data.main[0][0].json.deterministicCatalogOutput;
  const old = runNode(before, m.CONTEXTO, rd)[0].deterministicCatalogOutput;
  assert.equal(old, real, 'reproduz');
  const now = runNode(after, m.CONTEXTO, rd)[0].deterministicCatalogOutput;
  assert.equal(now, 'O Realme C85 Pro está esgotado no momento 😕 O que temos é o C85 5G:[[MSG]]' + real);
});

test('só os 2 nós mudam; connections iguais; idempotente', { skip }, () => {
  const { before, after } = load();
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name).sort(), [...m.NODES].sort());
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
