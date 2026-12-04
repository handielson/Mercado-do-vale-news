// model-alias-v1: teste com ENTRADA REAL — catálogo e entrada do "Vendas - Preparar Busca" da execução 79341 (03/12, catálogo completo
// de celulares), trocando só a mensagem do cliente. Exige MDV_N8N_SALES_SNAPSHOT (fluxo antes do patch) e MDV_N8N_EXEC_CATALOGO
// (runData reduzido, JSON).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-model-alias.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_CATALOGO: execFile } = process.env;
const skip = !(snapshot && execFile) && 'sem snapshot/execução real';
const load = () => { const before = JSON.parse(fs.readFileSync(snapshot, 'utf8')); return { before, after: m.patchWorkflow(before) }; };
function run(w, rd, conversation, salesSearchQuery, { c17Stock } = {}) {
  const src = rd[m.PREP][0].source[0];
  const input = { ...rd[src.previousNode][src.previousNodeRun || 0].data.main[src.previousNodeOutput || 0][0].json, conversation, classificacaoMensagem: conversation,
    salesSearchQuery, salesRequestKind: 'busca', salesCategoryName: '', salesCategoryId: '', salesFilters: {}, n8nBotControl: {} };
  const p = runNode(w, m.PREP, rd, { json: input })[0];
  let prods = rd['Vendas - Buscar Produtos'][0].data.main[0];
  if (c17Stock !== undefined) prods = prods.map((i) => (/C17 Plus/.test(i.json.name) ? { json: { ...i.json, stock_quantity: c17Stock } } : i));
  const asNode = (json) => [{ data: { main: [[{ json }]] } }];
  const c = runNode(w, m.CONTEXTO, { ...rd, [m.PREP]: asNode(p), 'Vendas - Restaurar Preferencias': asNode(p),
    'Vendas - Buscar Produtos': [{ ...rd['Vendas - Buscar Produtos'][0], data: { main: [prods] } }] })[0];
  return { p, c, out: String(c.deterministicCatalogOutput) };
}

test('catálogo real: "A17 Pró Max", "a17 promax hotwav", "hotwav", "a 17 pm" → aviso + orçamento do Oukitel C17 Plus', { skip }, () => {
  const { after } = load(); const rd = JSON.parse(fs.readFileSync(execFile, 'utf8')).runData;
  for (const [t, q] of [['Tem o A17 Pró Max?', 'A17 Pro Max'], ['quanto ta o a17 promax hotwav', 'a17 promax'], ['tem hotwav?', 'hotwav'], ['tem o a 17 pm?', 'a 17 pm']]) {
    const { c, out } = run(after, rd, t, q, { c17Stock: 2 });
    assert.equal(c.requiresSpecialistHandoff, false, t);
    assert.match(out, /^O A17 Pro Max da Hotwav nós não trabalhamos 😊\[\[BR\]\]O equivalente que temos é o Oukitel C17 Plus:\[\[MSG\]\]📱 Orçamento/, t);
    assert.match(out, /C17 Plus\[\[BR\]\]\s*📱 6GB\/256GB\[\[BR\]\]\s*💰 R\$\s1\.300,00 à vista no PIX/, t);
  }
});

test('catálogo real: C17 Plus esgotado → avisa que o equivalente está esgotado e mostra o que temos, sem cor/memória/preço dele', { skip }, () => {
  const { after } = load(); const rd = JSON.parse(fs.readFileSync(execFile, 'utf8')).runData;
  const { out } = run(after, rd, 'Tem o A17 Pró Max?', 'A17 Pro Max', { c17Stock: 0 });
  assert.match(out, /^O A17 Pro Max da Hotwav nós não trabalhamos 😊\[\[BR\]\]O equivalente seria o Oukitel C17 Plus, que está esgotado no momento 😕\[\[BR\]\]Vou te mostrar o que temos hoje em estoque:\[\[MSG\]\]/);
  assert.doesNotMatch(out, /C17 Plus\[\[BR\]\]|1\.300,00/);
});

test('catálogo real / não quebrar: "Galaxy A17", "Redmi A7 Pró", "Redmi A5" não viram C17 Plus; "tem o c17 plus?" agora acha o C17 Plus (antes "não encontrei")', { skip }, () => {
  const { before, after } = load(); const rd = JSON.parse(fs.readFileSync(execFile, 'utf8')).runData;
  for (const [t, q] of [['tem galaxy a17?', 'galaxy a17'], ['tem redmi a7 pró?', 'redmi a7 pro'], ['quero o redmi a5', 'redmi a5']]) {
    const { p, out } = run(after, rd, t, q);
    assert.equal(p.modelAliasNoticeV1, undefined, t);
    assert.doesNotMatch(out, /Hotwav|equivalente/, t);
  }
  assert.match(run(before, rd, 'tem o c17 plus?', 'c17 plus', { c17Stock: 2 }).out, /^Nao encontrei esse modelo/);
  assert.match(run(after, rd, 'tem o c17 plus?', 'c17 plus', { c17Stock: 2 }).out, /^📱 Orçamento[\s\S]*C17 Plus/);
});

test('tabela editável no topo do Preparar Busca; só os 2 nós mudam; connections iguais; idempotente', { skip }, () => {
  const { before, after } = load();
  assert.match(after.nodes.find((n) => n.name === m.PREP).parameters.jsCode, /^\/\/ model-alias-v1: TABELA EDITÁVEL[\s\S]{0,700}const MODEL_ALIASES_V1 = \[\n  \{ pedidos: \['a17 pro max', 'hotwav'\], nosso: 'C17 Plus', marca: 'Oukitel'/);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name).sort(), [...m.NODES].sort());
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
