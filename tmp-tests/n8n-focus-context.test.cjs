// focus-context-v1: teste focado com as ENTRADAS REAIS da conversa 87 8838-5169 (03/12, "está perdendo o contexto"):
// 79282 (versão global + garantia → "me diga a marca e o modelo"), 79283 ("O moldelo é esse" → pede o modelo de novo), 79284 ("o Cel é
// esse" → orçamento com o 8GB/256GB), 79292 (garantia de novo → resposta descartada como repetida), 79273 (saudação dupla) e 79275
// ("Tarde"/"Boa" → outra saudação). Exige MDV_N8N_SALES_SNAPSHOT (fluxo antes do patch) e MDV_N8N_EXEC_5169_DIR (pasta com
// mdvx-t-<id>.json, runData reduzido). O Pos Lista consulta a API de produtos/marcas (rede).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-focus-context.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_5169_DIR: dir } = process.env;
const skip = !(snapshot && dir) && 'sem snapshot/execuções reais';
const load = () => { const before = JSON.parse(fs.readFileSync(snapshot, 'utf8')); return { before, after: m.patchWorkflow(before) }; };
const exec = (id) => JSON.parse(fs.readFileSync(path.join(dir, 'mdvx-t-' + id + '.json'), 'utf8')).runData;
async function pos(w, rd) {
  const node = w.nodes.find((n) => n.name === m.POS); const out = (n) => rd[n]?.[0]?.data?.main?.[0] || [];
  const input = out(rd[m.POS][0].source[0].previousNode);
  const $ = (n) => ({ first: () => out(n)[0] || { json: {} }, all: () => out(n), item: out(n)[0], isExecuted: Boolean(rd[n]) });
  const st = {}; const ctl = out('Controle Bot - Aplicar Controle')[0]?.json?.n8nBotControl?.conversation_state || {}; const jid = out('Parse Classificacao')[0]?.json?.remoteJid;
  if (ctl.salesPostList && jid) st.salesPostList = { [jid]: JSON.parse(JSON.stringify(ctl.salesPostList)) };
  const helpers = { httpRequest: async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers }); const t = await r.text(); let b = t; try { b = JSON.parse(t); } catch {}
    if (!r.ok && !o.ignoreHttpStatusErrors) throw new Error('HTTP ' + r.status); return o.returnFullResponse ? { statusCode: r.status, body: b } : b; } };
  const AF = Object.getPrototypeOf(async function () {}).constructor; const t0 = rd[m.POS][0].startTime; const real = Date.now, s = real(); Date.now = () => t0 + (real() - s);
  try { return String((await new AF('$input', '$', '$json', '$getWorkflowStaticData', '$runIndex', 'helpers', '$items', '$node', '$workflow', node.parameters.jsCode)(
    { all: () => input, first: () => input[0], item: input[0] }, $, input[0].json, () => st, 0, helpers, () => input, {}, { id: 'x' }))?.[0]?.json?.output || ''); } finally { Date.now = real; }
}
const V = 'Controle Bot - Verificar mensagem atual', L = 'Loop - Enviar mensagens em ordem';
const aplicar = (w, rd, i) => runNode(w, m.APPLY, { ...rd, [L]: [{ data: { main: [rd[L][i].data.main.flatMap((x) => x || [])] } }], [V]: [rd[V][i]],
  [m.APPLY]: [{ ...rd[m.APPLY][i], source: [{ previousNode: V, previousNodeRun: 0 }] }] }, { now: rd[m.APPLY][i].startTime });

test('79282 "Esse modelo é versão global? / Tem um ano de garantia?": antes pedia marca e modelo; depois versão Global pelo cadastro + garantia do X8 Pro', { skip }, async () => {
  const { before, after } = load(); const rd = exec(79282);
  assert.match(await pos(before, rd), /me diga a marca e o modelo/);
  const now = await pos(after, rd);
  assert.match(now, /^Sim, o Poco X8 Pro 5G 12\/512 é versão Global ✅\[\[BR\]\]\[\[BR\]\]O Poco X8 Pro 5G tem \d+ dias de garantia/);
});

test('79283 "O moldelo é esse": antes pedia o modelo de novo; depois responde a garantia do produto em foco', { skip }, async () => {
  const { before, after } = load(); const rd = exec(79283);
  assert.match(await pos(before, rd), /ainda preciso do modelo exato/);
  assert.match(await pos(after, rd), /^O Poco X8 Pro 5G tem \d+ dias de garantia/);
});

test('79284 "o Cel é esse": antes orçamento com 8GB/256GB e 12GB/512GB; depois só o 12GB/512GB que estava em foco', { skip }, () => {
  const { before, after } = load(); const rd = exec(79284);
  const list = (w) => { const p = runNode(w, m.PREP, rd)[0]; const c = runNode(w, 'Vendas - Contexto Produtos', { ...rd, [m.PREP]: [{ data: { main: [[{ json: p }]] } }] })[0];
    return (String(c.deterministicCatalogOutput).match(/📱 \d+GB\/\d+GB/g) || []); };
  assert.deepEqual(list(before), ['📱 8GB/256GB', '📱 12GB/512GB']);
  assert.deepEqual(list(after), ['📱 12GB/512GB']);
});

test('79292 garantia perguntada de novo depois da resposta: antes descartada como repetida (23 min sem resposta); depois sai', { skip }, () => {
  const { before, after } = load(); const rd = exec(79292);
  assert.equal(aplicar(before, rd, 0).length, 0);
  assert.equal(aplicar(after, rd, 0).length, 1);
});

test('79273 saudação repetida sem nada mais para enviar: antes saía (saudação dupla); depois não sai', { skip }, () => {
  const { before, after } = load(); const rd = exec(79273);
  assert.equal(aplicar(before, rd, 0).length, 1);
  assert.equal(aplicar(after, rd, 0).length, 0);
});

test('79275 "Tarde" / "Boa" logo depois da nossa saudação: antes outra saudação; depois nada', { skip }, () => {
  const { before, after } = load(); const rd = exec(79275);
  assert.deepEqual(runNode(before, m.SPLIT, rd).map((i) => i.message), ['Boa tarde, Edineide! 😊 Como posso ajudar?']);
  assert.deepEqual(runNode(after, m.SPLIT, rd), []);
});

test('só os nós previstos mudam; connections iguais; idempotente', { skip }, () => {
  const { before, after } = load();
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name).sort(), [...m.NODES].sort());
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
