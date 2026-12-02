// one-conversation-at-a-time-v1: teste focado com as ENTRADAS REAIS das execuções 79177 (lista em 13 partes) e 79178 ("Ah nao é no
// boleto nao neh", chegou no meio da lista), cliente de 02/12/2026 ~16h15. As duas execuções enviaram ao mesmo tempo e as respostas se
// misturaram. Exige MDV_N8N_SALES_SNAPSHOT (fluxo antes do patch), MDV_N8N_EXEC_LIST e MDV_N8N_EXEC_BOLETO (runData reduzido, JSON).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-one-conversation-at-a-time.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_LIST: execList, MDV_N8N_EXEC_BOLETO: execBoleto } = process.env;
const skip = !(snapshot && execList && execBoleto) && 'sem snapshot/execuções reais';
const load = () => { const before = JSON.parse(fs.readFileSync(snapshot, 'utf8')); return { before, after: m.patchWorkflow(before) }; };
const runOf = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).runData;
const V = 'Controle Bot - Verificar mensagem atual', L = 'Loop - Enviar mensagens em ordem';
// roda "Aplicar mensagem atual" como na volta i do envio (entrada = Verificar da volta i, item = Loop da volta i)
function aplicar(workflow, rd, i, { rows, now, raw = false } = {}) {
  const check = JSON.parse(JSON.stringify(rd[V][i].data.main[0][0].json));
  if (rows) check.rows = rows;
  // Loop = saída "loop" (main[1]) do Split in Batches da volta i
  const one = { ...rd, [L]: [{ data: { main: [rd[L][i].data.main.flatMap((x) => x || [])] } }], [V]: [{ ...rd[V][i], data: { main: [[{ json: check }]] } }],
    [m.APPLY]: [{ ...rd[m.APPLY][i], source: [{ previousNode: V, previousNodeRun: 0 }] }] };
  if (!raw) return runNode(workflow, m.APPLY, one, { now: now || rd[m.APPLY][i].startTime });
  // resultado cru (o runNode troca Promise por []): mesma entrada do runNode
  const items = (name) => (one[name]?.[0]?.data?.main?.[0] || []);
  const $ = (name) => ({ first: () => { const v = items(name)[0]; if (!v) throw new Error('nó não executado: ' + name); return v; }, all: () => items(name), isExecuted: Boolean(one[name]) });
  const realNow = Date.now; const t0 = now; const started = realNow(); Date.now = () => t0 + (realNow() - started);
  try {
    const node = workflow.nodes.find((n) => n.name === m.APPLY);
    return new Function('$', '$json', '$getWorkflowStaticData', '$execution', '$input', node.parameters.jsCode)(
      $, check, () => ({}), { id: '1' }, { first: () => ({ json: check }), all: () => [{ json: check }] });
  } finally { Date.now = realNow; }
}
const sentText = (rd, i) => { const it = rd[L][i].data.main.flatMap((x) => x || [])[0].json; return String(it.message || it.caption || ''); };

test('execução real 79177: antes indicação, foto e vídeo saíram depois da pergunta nova; depois só as partes da lista terminam', { skip }, () => {
  const { before, after } = load();
  const rd = runOf(execList);
  const runs = rd[m.APPLY].length;
  const sentBefore = [], sentAfter = [];
  for (let i = 0; i < runs; i += 1) {
    const real = (rd[m.APPLY][i].data.main[0] || []).length;
    const old = aplicar(before, rd, i);
    assert.equal(Array.isArray(old) ? old.length : -1, real, 'reproduz a volta ' + i);
    if (old.length) sentBefore.push(sentText(rd, i).slice(0, 14));
    const now = aplicar(after, rd, i);
    assert.ok(Array.isArray(now), 'sem espera na execução que já estava enviando');
    if (now.length) sentAfter.push(sentText(rd, i).slice(0, 14));
  }
  assert.ok(sentBefore.some((t) => t.startsWith('⭐')) && sentBefore.some((t) => t.startsWith('Realme C73')), sentBefore.join(' | '));
  assert.ok(!sentAfter.some((t) => t.startsWith('⭐') || t.startsWith('Realme C73')), sentAfter.join(' | '));
  assert.equal(sentAfter.filter((t) => t.startsWith('🏷️')).length, 8, 'todas as partes da lista continuam');
});

test('execução real 79178: com a lista ainda saindo (marcador [resto 4 lista 1] há 8 s), a 1ª resposta espera a última parte da lista (~10 s); sem marcador não espera', { skip }, () => {
  const { before, after } = load();
  const rd = runOf(execBoleto);
  const rows = JSON.parse(JSON.stringify(rd[V][0].data.main[0][0].json.rows));
  const now = Date.parse(rows.filter((r) => r.direction === 'outbound').pop().created_at) + 8000;
  const lastOut = [...rows].reverse().find((r) => r.direction === 'outbound');
  assert.ok(Array.isArray(aplicar(before, rd, 0, { now })), 'antes: responde na hora');
  assert.ok(Array.isArray(aplicar(after, rd, 0, { now })), 'sem marcador (envio antigo): não espera');
  lastOut.source_node = 'Controle Bot - Registrar Saida [resto 4 lista 1]';
  const realSet = global.setTimeout; let waited = 0;
  global.setTimeout = (fn, ms) => { waited = ms; fn(); return 0; };
  try {
    const res = aplicar(after, rd, 0, { rows, now, raw: true });
    assert.ok(res && typeof res.then === 'function', 'espera o outro envio');
    // pergunta nova de verdade: a outra execução só termina a lista (1 parte) → 1 × 14 s + 4 s − 8 s
    assert.ok(waited >= 10000 - 50 && waited <= 10000 + 2000, 'espera ' + waited);
    // continuação da compra ("e as fotos?"): a outra execução manda tudo o que falta (4) → 4 × 14 s + 4 s − 8 s
    const own = rows.find((r) => r.direction === 'inbound' && String(r.wa_message_id) === String(rd[L][0].data.main.flatMap((x) => x || [])[0].json.inboundWaMessageId));
    own.message_text = 'e as fotos?';
    aplicar(after, rd, 0, { rows, now, raw: true });
    assert.ok(waited >= 52000 - 50 && waited <= 52000 + 2000, 'espera ' + waited);
    // envio parado há mais de 45 s: não espera
    assert.ok(Array.isArray(aplicar(after, rd, 0, { rows, now: now + 40000, raw: true })));
  } finally { global.setTimeout = realSet; }
});

test('só os 2 nós mudam; connections iguais; idempotente; Registrar Saida mantém o começo do source_node', { skip }, () => {
  const { before, after } = load();
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name).sort(), [...m.NODES].sort());
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
  assert.match(m.SOURCE_EXPR, /^=\{\{'Controle Bot - Registrar Saida' \+/);
});
