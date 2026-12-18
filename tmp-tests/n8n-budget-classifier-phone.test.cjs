// budget-classifier-phone-v1: "celulares até R$ 900" do classificador lista celulares, no nó "Vendas - Preparar Busca".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-budget-classifier-phone.cjs');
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

test('conversa do Diego (18/12): "Queria célula / Na faixa 900 / ... / Me manda modelos" lista os celulares até R$ 900', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const antes = nodeFn(before), depois = nodeFn(m.patchWorkflow(before));
  const msg = 'Queria célula\nNa faixa 900\nA mim reais no máximo\nAe\nMe manda modelos';
  const velho = antes(msg, { query: 'celulares até R$ 900' });
  assert.equal(velho.productSearchTerm, 'celulares até R$ 900'); // o defeito, reproduzido
  assert.equal(velho.productCategoryId, '');
  const novo = depois(msg, { query: 'celulares até R$ 900' });
  assert.equal(novo.productSearchTerm, 'smartphones');
  assert.equal(novo.productCategoryId, SMARTPHONES);
  assert.equal(novo.maxPriceCents, 90000);
  assert.equal(novo.salesCheapestFirstV1, true);
  const outro = depois('oi, me mostra aparelho bom até 1.200 pra minha esposa', { query: 'celular até 1200' });
  assert.equal(outro.productCategoryId, SMARTPHONES);
  assert.equal(outro.maxPriceCents, 120000);
});

test('marca, modelo, acessório ou sem teto continuam como antes', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const antes = nodeFn(before), depois = nodeFn(after);
  for (const [msg, extra] of [
    ['quero um samsung até 900', { query: 'samsung até 900' }],
    ['tem redmi 15c até 1000?', { query: 'redmi 15c até 1000' }],
    ['capinha até 50 reais', { query: 'capinha até 50' }],
    ['tem carregador de celular até 60?', { query: 'carregador de celular até 60' }],
    ['tem tablet até 900?', { query: 'tablet até 900' }],
    ['quero ver celulares', { query: 'celulares' }],
    ['celular barato', {}],
    ['quero o 3', { salesFlowAction: 'escolher_item', salesFlowItemNumber: 3, query: 'celular' }],
  ]) {
    const a = antes(msg, extra), b = depois(msg, extra);
    for (const k of ['productSearchTerm', 'productCategoryId', 'maxPriceCents', 'salesCheapestFirstV1']) assert.deepEqual(b[k], a[k], `${msg} → ${k}`);
  }
  assert.deepEqual(m.patchWorkflow(after), after);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.NODE]);
  assert.deepEqual(after.connections, before.connections);
});
