// hold-in-slices-v1: teste focado com as ENTRADAS REAIS das execuções 79220 ("Não teria Samsung?", 03/12 06:38) e 79229
// ("Quero receber a lista…" + "Tem iPhone 11", 07:43): o "Aplicar mensagem atual" esperava mais de 60 s dentro do nó Code e o task
// runner matou a tarefa ("Task execution timed out after 60 seconds") → resposta perdida.
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo antes do patch), MDV_N8N_EXEC_SAMSUNG (79220) e MDV_N8N_EXEC_IPHONE11 (79229), runData reduzido.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-hold-in-slices.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_SAMSUNG: execSamsung, MDV_N8N_EXEC_IPHONE11: execIphone } = process.env;
const skip = !(snapshot && execSamsung && execIphone) && 'sem snapshot/execuções reais';
const load = () => { const before = JSON.parse(fs.readFileSync(snapshot, 'utf8')); return { before, after: m.patchWorkflow(before) }; };
const V = 'Controle Bot - Verificar mensagem atual', L = 'Loop - Enviar mensagens em ordem';
const LIMIT_MS = 60000;
// roda um nó Code com a entrada real da volta 0, relógio na hora real do nó e setTimeout que só anota o tempo pedido
function run(workflow, name, rd, nodesOverride = {}) {
  const items = (n) => (n in nodesOverride ? nodesOverride[n] : (n === L ? rd[L][0].data.main.flatMap((x) => x || []) : (rd[n]?.[0]?.data?.main?.[0] || []))).map((i) => (i.json ? i : { json: i }));
  const $ = (n) => ({ first: () => { const v = items(n)[0]; if (!v) throw new Error('nó não executado: ' + n); return v; }, all: () => items(n), isExecuted: n in nodesOverride || Boolean(rd[n]) });
  const check = items(V)[0].json;
  const realNow = Date.now, realSet = global.setTimeout, t0 = rd[m.APPLY][0].startTime, started = realNow();
  let waited = 0;
  Date.now = () => t0 + (realNow() - started);
  global.setTimeout = (fn, ms) => { waited += ms; fn(); return 0; };
  try {
    const code = workflow.nodes.find((n) => n.name === name).parameters.jsCode;
    const res = new Function('$', '$json', '$getWorkflowStaticData', '$execution', '$input', code)($, check, () => ({}), { id: '1' }, { first: () => ({ json: check }), all: () => [{ json: check }] });
    return { res, waited };
  } finally { Date.now = realNow; global.setTimeout = realSet; }
}
const resolved = async (res) => (res && typeof res.then === 'function' ? await res : res);

test('execução real 79229 ("Tem iPhone 11"): antes a espera passava de 60 s e a saudação repetida derrubava a resposta; depois 2 fatias de até 40 s e a resposta sai', { skip }, async () => {
  const { before, after } = load();
  const data = JSON.parse(fs.readFileSync(execIphone, 'utf8'));
  assert.match(data.error, /timed out after 60 seconds/, 'é a execução que estourou');
  const rd = data.runData;
  const old = run(before, m.APPLY, rd);
  assert.ok(old.waited > LIMIT_MS, 'reproduz: esperava ' + old.waited + ' ms');
  assert.deepEqual(await resolved(old.res), [], 'e mesmo sem estourar, a saudação repetida (já enviada pela outra execução) parava o envio');
  const now = run(after, m.APPLY, rd);
  assert.ok(now.waited > 0 && now.waited <= m.SLICE_MS, '1ª fatia ' + now.waited);
  const out = await resolved(now.res);
  assert.equal(out.length, 1, 'a 1ª peça segue');
  const left = out[0].json.holdLeftMsV1 || 0;
  assert.ok(left > 0 && left <= m.SLICE_MS, 'sobra ' + left);
  const second = run(after, m.RESTORE, rd, { [m.APPLY]: out });
  assert.equal(second.waited, left, '2ª fatia');
  assert.equal((await resolved(second.res)).length, 1);
});

test('execução real 79220 ("Não teria Samsung?"): antes esperava mais de 60 s; depois a cliente já tinha dito "não precisa" → não envia e não espera', { skip }, async () => {
  const { before, after } = load();
  const data = JSON.parse(fs.readFileSync(execSamsung, 'utf8'));
  assert.match(data.error, /timed out after 60 seconds/);
  const rd = data.runData;
  assert.ok(run(before, m.APPLY, rd).waited > LIMIT_MS, 'reproduz');
  const now = run(after, m.APPLY, rd);
  assert.equal(now.waited, 0);
  assert.deepEqual(await resolved(now.res), []);
});

test('só os 2 nós mudam; connections iguais; idempotente', { skip }, () => {
  const { before, after } = load();
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name).sort(), [...m.NODES].sort());
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
