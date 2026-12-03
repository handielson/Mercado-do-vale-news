// soldout-wording-v1 + short-lines-v1: teste focado com ENTRADAS REAIS.
// 79214 ("C85 é o pro?", Pos Lista; reconfere preço e consulta o catálogo na API de produtos — rede), 79251 ("Sim" → busca "Realme C85 Pro")
// e 79178 (texto fixo da PayJoy em parágrafo). Exige MDV_N8N_SALES_SNAPSHOT (fluxo antes do patch), MDV_N8N_EXEC_C85PRO,
// MDV_N8N_EXEC_C85SIM (execution_data) e MDV_N8N_EXEC_PAYJOY_TEXTO (runData reduzido, JSON).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const parse = require('./n8n-flatted-parse.cjs');
const { runNode } = require('./n8n-run-node.cjs');
const runPosLista = require('./n8n-run-pos-lista.cjs');
const m = require('../scripts/n8n-soldout-short-lines.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_C85PRO: execPro, MDV_N8N_EXEC_C85SIM: execSim, MDV_N8N_EXEC_PAYJOY_TEXTO: execPayjoy } = process.env;
const skip = !(snapshot && execPro && execSim && execPayjoy) && 'sem snapshot/execuções reais';
const load = () => { const before = JSON.parse(fs.readFileSync(snapshot, 'utf8')); return { before, after: m.patchWorkflow(before) }; };
const twoSentencesInLine = (text) => String(text).split('\n').filter((line) => !/^\s*(?:📱|💰|💳|🎨|🏷️|⭐|📅|📲|✨|━|📍)/u.test(line))
  .filter((line) => /[.!?…]["”)]?(?:\s*\p{Extended_Pictographic})*\s+\p{Lu}/u.test(line));

test('execução real 79214: antes "não temos o C85 Pro em estoque"; depois "O C85 Pro está esgotado no momento" (o Pró existe com estoque 0), só o nome', { skip }, async () => {
  const { before, after } = load();
  assert.match((await runPosLista(before, execPro))[0].json.output, /^No momento não temos o C85 Pro em estoque 😕/);
  const now = (await runPosLista(after, execPro))[0].json.output;
  assert.equal(now.split('[[BR]]')[0], 'O C85 Pro está esgotado no momento 😕');
  assert.match(now, /O que temos é:\[\[BR\]\]\[\[BR\]\]📱 C85 5G — 8GB\/256GB/);
});

test('execução real 79251: aviso "O Realme C85 Pro está esgotado" continua só com o nome (sem memória/preço do Pro)', { skip }, () => {
  const { after } = load();
  const rd = parse(fs.readFileSync(execSim, 'utf8')).resultData.runData;
  const out = runNode(after, 'Vendas - Contexto Produtos', rd)[0].deterministicCatalogOutput;
  assert.equal(out.split('[[MSG]]')[0], 'O Realme C85 Pro está esgotado no momento 😕 O que temos é o C85 5G:');
});

test('execução real 79178: antes o texto da PayJoy saía com frases emendadas; depois uma frase por linha, link inteiro', { skip }, () => {
  const { before, after } = load();
  const rd = JSON.parse(fs.readFileSync(execPayjoy, 'utf8')).runData;
  const old = runNode(before, 'Dividir mensagens', rd).map((i) => i.message);
  assert.ok(old.some((t) => twoSentencesInLine(t).length > 0), 'reproduz o parágrafo');
  const now = runNode(after, 'Dividir mensagens', rd).map((i) => i.message);
  assert.equal(now.length, old.length, 'mesmas mensagens');
  for (const t of now) assert.deepEqual(twoSentencesInLine(t), [], t);
  assert.ok(now.join('\n').includes('https://app.payjoy.com/br/d2c?utm_source=payjoysite'), 'link inteiro');
});

test('execução real 79251 / não quebrar: orçamento + ficha técnica saem iguais no Dividir', { skip }, () => {
  const { before, after } = load();
  const rd = parse(fs.readFileSync(execSim, 'utf8')).resultData.runData;
  assert.deepEqual(runNode(after, 'Dividir mensagens', rd).map((i) => i.message), runNode(before, 'Dividir mensagens', rd).map((i) => i.message));
});

test('só os nós previstos mudam; connections iguais; idempotente', { skip }, () => {
  const { before, after } = load();
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name).sort(), [...m.NODES].sort());
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
