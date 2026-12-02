// family-line-list-v1 + used-offer-guard-v1: teste focado com as ENTRADAS REAIS das execuções 79167 (áudio "modelo do chão" → handoff) e
// 79172 ("Vou vender um agora" → "não compra usados"), cliente revendedor de 02/12/2026.
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo de produção antes do patch), MDV_N8N_EXEC_FAMILY (execution_data 79167) e MDV_N8N_EXEC_RESALE (79172).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const parse = require('./n8n-flatted-parse.cjs');
const { runNode, out } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-family-line-resale.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_FAMILY: execFamily, MDV_N8N_EXEC_RESALE: execResale } = process.env;
const skip = !(snapshot && execFamily && execResale) && 'sem snapshot/execuções reais';
const load = () => { const before = JSON.parse(fs.readFileSync(snapshot, 'utf8')); return { before, after: m.patchWorkflow(before) }; };

test('execução real 79167: antes busca "modelo do chão" por texto (→ handoff); depois vai para a lista de celulares', { skip }, () => {
  const { before, after } = load();
  const rd = parse(fs.readFileSync(execFamily, 'utf8')).resultData.runData;
  const real = out(rd, m.PREP)[0].json;
  const old = runNode(before, m.PREP, rd)[0];
  assert.equal(old.productSearchTerm, real.productSearchTerm, 'reproduz a busca real');
  assert.equal(old.productCategoryId, '');
  assert.equal(out(rd, 'Vendas - Contexto Produtos')[0].json.salesAvailabilityStatus, 'search_inconclusive');
  const now = runNode(after, m.PREP, rd)[0];
  assert.equal(now.productCategoryId, '8b7c4852-c195-4527-8fd7-c3cc2debda42');
  assert.equal(now.productSearchKind, 'categoria');
  assert.equal(now.familyLineRequestV1, 'todos');
});

test('execução real 79167 com a rajada bloqueada (79169) "Manda os modelos redimi note / E valores": antes busca "redimi" por texto; depois linha Redmi Note', { skip }, () => {
  const { before, after } = load();
  const rd = parse(fs.readFileSync(execFamily, 'utf8')).resultData.runData;
  const src = rd[m.PREP][0].source[0];
  const input = { ...rd[src.previousNode][src.previousNodeRun || 0].data.main[src.previousNodeOutput || 0][0].json, conversation: 'Manda os modelos redimi note\nE valores', salesSearchQuery: 'redimi note' };
  const old = runNode(before, m.PREP, rd, { json: input })[0];
  assert.equal(old.productCategoryId, '');
  assert.equal(old.requestedDeviceBrand, '');
  const now = runNode(after, m.PREP, rd, { json: input })[0];
  assert.deepEqual([now.requestedDeviceBrand, now.requestedDeviceFamily, now.specificDeviceModelRequest, now.productSearchKind, now.familyLineRequestV1],
    ['xiaomi', 'redmi note', false, 'categoria', 'Redmi Note']);
});

test('execução real 79172: antes "não compra celulares usados" (igual ao enviado); depois pergunta curta de venda', { skip }, () => {
  const { before, after } = load();
  const rd = parse(fs.readFileSync(execResale, 'utf8')).resultData.runData;
  const real = out(rd, m.SPLIT).map((i) => i.json.message);
  assert.deepEqual(runNode(before, m.SPLIT, rd).map((i) => i.message), real, 'reproduz a resposta real');
  assert.match(real.join(' '), /não compra celulares usados/);
  const now = runNode(after, m.SPLIT, rd).map((i) => i.message).join(' | ');
  assert.doesNotMatch(now, /usad|entrada ou troca/i);
  assert.match(now, /modelos disponíveis com os valores à vista/);
});

test('só os 3 nós mudam; connections iguais; idempotente', { skip }, () => {
  const { before, after } = load();
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name).sort(), [...m.NODES].sort());
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
