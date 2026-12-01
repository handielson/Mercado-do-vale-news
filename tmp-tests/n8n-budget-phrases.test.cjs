// budget-phrases-v1: teto de preço ("abaixo dos 1.000", "até 1.000") e celular barato com teto, no nó "Vendas - Preparar Busca".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-budget-phrases.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
const SMARTPHONES = '8b7c4852-c195-4527-8fd7-c3cc2debda42';

function nodeFn(workflow) {
  const code = workflow.nodes.find((n) => n.name === m.NODE).parameters.jsCode;
  const fn = new Function('$json', '$getWorkflowStaticData', code);
  return (conversation, extra = {}) => fn({ intencao: 'vendas_produtos', salesRequestKind: 'busca', salesFlowAction: 'nova_busca', conversation,
    classificacaoMensagem: conversation, salesSearchQuery: extra.query || '', salesCategoryId: '', n8nBotControl: { sales_preferences: { active: false } },
    recentMessages: [], ...extra }, () => ({}))[0].json;
}
const listaCelulares = { ativo: true, etapa: 'awaiting_product_choice', categoriaId: SMARTPHONES, opcoes: [{ numero: 1, nome: 'Redmi 15' }] };

test('conversa do Gildson (01/12): com a lista de celulares enviada, "abaixo dos 1.000" lista os celulares do mais barato até R$ 1.000', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const antes = nodeFn(before), depois = nodeFn(after);
  const msg = 'Queria algo mais em conta abaixo dos 1.000 kkkkk';
  const velho = antes(msg, { query: 'celular abaixo de 1000', salesConversationState: listaCelulares });
  assert.equal(velho.productSearchTerm, 'celular abaixo de 1000'); // o defeito, reproduzido
  assert.equal(velho.maxPriceCents, 0);
  const novo = depois(msg, { query: 'celular abaixo de 1000', salesConversationState: listaCelulares });
  assert.equal(novo.productSearchTerm, 'smartphones');
  assert.equal(novo.productCategoryId, SMARTPHONES);
  assert.equal(novo.maxPriceCents, 100000);
  assert.equal(novo.salesCheapestFirstV1, true);
  const base = depois('É tudo mas bases dos 1.000', { salesConversationState: listaCelulares });
  assert.equal(base.maxPriceCents, 110000); // aproximado: até 10% acima
  assert.equal(base.salesCheapestFirstV1, true);
});

test('o valor com ponto é lido inteiro e número com unidade não vira teto', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const antes = nodeFn(before), depois = nodeFn(m.patchWorkflow(before));
  assert.equal(antes('tem celular até 1.000?', { query: 'celular ate 1000' }).maxPriceCents, 100); // o defeito: R$ 1,00
  const r = depois('tem celular até 1.000?', { query: 'celular ate 1000' });
  assert.equal(r.maxPriceCents, 100000); assert.equal(r.productCategoryId, SMARTPHONES); assert.equal(r.salesCheapestFirstV1, true);
  assert.equal(depois('celular no máximo 1.200').maxPriceCents, 120000);
  assert.equal(depois('menos de mil').maxPriceCents, 100000);
  assert.equal(depois('tem algum por uns 800 reais?').maxPriceCents, 88000);
  assert.equal(depois('tem capinha de redmi 15 até 50 reais?').maxPriceCents, 5000);
  assert.equal(depois('até 12x?').maxPriceCents, 0);
  assert.equal(depois('uns 15 dias de garantia?').maxPriceCents, 0);
  assert.equal(depois('celular com 128 gb').maxPriceCents, 0);
  assert.equal(depois('celular até R$ 1.500').maxPriceCents, 150000);
});

test('sem mudança no resto: modelo exato, escolha da lista, só o nó Preparar Busca muda, idempotente', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const antes = nodeFn(before), depois = nodeFn(after);
  for (const [msg, extra] of [['quero um redmi 15c', { query: 'redmi 15c' }], ['celular barato', {}], ['quanto ta o redmi 15c?', { query: 'redmi 15c' }],
    ['quero o 3', { salesFlowAction: 'escolher_item', salesFlowItemNumber: 3, salesConversationState: listaCelulares }]]) {
    const a = antes(msg, extra), b = depois(msg, extra);
    for (const k of ['productSearchTerm', 'productCategoryId', 'maxPriceCents', 'salesCheapestFirstV1']) assert.deepEqual(b[k], a[k], `${msg} → ${k}`);
  }
  assert.deepEqual(m.patchWorkflow(after), after);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.NODE]);
  assert.deepEqual(after.connections, before.connections);
});
