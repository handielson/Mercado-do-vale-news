// finish-then-answer-v1: teste focado com as ENTRADAS REAIS das execuções 79183 (não temos iPhone 15 + lista + indicação; o vídeo da
// indicação foi cortado pela pergunta nova) e 79184 ("É o iPhone só me interessa, o de 256 gigas, tá por quanto?": montou a mesma
// lista, a 1ª peça foi descartada como repetida e a pergunta ficou sem resposta), cliente de 02/12/2026 ~17h27.
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo antes do patch), MDV_N8N_EXEC_LISTA_IPHONE e MDV_N8N_EXEC_IPHONE (runData reduzido, JSON).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-finish-then-answer.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_LISTA_IPHONE: execList, MDV_N8N_EXEC_IPHONE: execAsk } = process.env;
const skip = !(snapshot && execList && execAsk) && 'sem snapshot/execuções reais';
const load = () => { const before = JSON.parse(fs.readFileSync(snapshot, 'utf8')); return { before, after: m.patchWorkflow(before) }; };
const runOf = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).runData;
const V = 'Controle Bot - Verificar mensagem atual', L = 'Loop - Enviar mensagens em ordem';
function aplicar(workflow, rd, i) {
  // Loop = saída "loop" (main[1]) do Split in Batches da volta i
  const one = { ...rd, [L]: [{ data: { main: [rd[L][i].data.main.flatMap((x) => x || [])] } }], [V]: [rd[V][i]],
    [m.APPLY]: [{ ...rd[m.APPLY][i], source: [{ previousNode: V, previousNodeRun: 0 }] }] };
  return runNode(workflow, m.APPLY, one, { now: rd[m.APPLY][i].startTime });
}

test('execução real 79183: antes o vídeo da indicação foi cortado pela pergunta nova; depois o envio termina com o vídeo', { skip }, () => {
  const { before, after } = load();
  const rd = runOf(execList);
  const last = rd[m.APPLY].length - 1;
  const item = rd[L][last].data.main.flatMap((x) => x || [])[0].json;
  assert.equal(item.mediaKind, 'video');
  assert.equal(aplicar(before, rd, last).length, (rd[m.APPLY][last].data.main[0] || []).length, 'reproduz');
  assert.equal(aplicar(before, rd, last).length, 0);
  assert.equal(aplicar(after, rd, last).length, 1);
});

test('execução real 79184: antes a mesma lista "não encontrei" de novo (descartada como repetida); depois resposta curta sobre o iPhone 15 256GB', { skip }, () => {
  const { before, after } = load();
  const rd = runOf(execAsk);
  const real = rd[m.CONTEXTO][0].data.main[0][0].json.deterministicCatalogOutput;
  assert.equal(runNode(before, m.CONTEXTO, rd)[0].deterministicCatalogOutput, real, 'reproduz');
  assert.match(real, /^Nao encontrei esse modelo/);
  assert.equal(aplicar(before, rd, 0).length, 0, 'a 1ª peça repetida foi descartada (e o envio parou)');
  const now = runNode(after, m.CONTEXTO, rd)[0].deterministicCatalogOutput;
  assert.equal(now, 'No momento não temos o iPhone 15 256GB em estoque 😕[[BR]]Os celulares disponíveis hoje são os da lista que te mandei acima. Quer que eu te indique algum deles? 😊');
  // a 1ª vez (79183) continua mandando a lista
  const first = runOf(execList);
  assert.equal(runNode(after, m.CONTEXTO, first)[0].deterministicCatalogOutput, first[m.CONTEXTO][0].data.main[0][0].json.deterministicCatalogOutput);
});

test('só os 2 nós mudam; connections iguais; idempotente', { skip }, () => {
  const { before, after } = load();
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name).sort(), [...m.NODES].sort());
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
