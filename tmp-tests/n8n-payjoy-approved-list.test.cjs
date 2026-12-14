'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { patchWorkflow, MARK, NODES, ROUTER, BYPASS } = require('../scripts/n8n-payjoy-approved-list.cjs');

const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT || process.env.MDV_PAYJOY_WORKFLOW_SNAPSHOT;
assert.ok(snapshot, 'Snapshot ativo exato obrigatório');
const original = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
// payjoy-fora-v1 (14/12/2026): com a PayJoy fora do ar o robô troca a resposta pelo aviso; volta a valer quando reativar.
const payjoyForaV1 = JSON.stringify(original).includes('const PAYJOY_FORA_V1 = true') && 'PayJoy fora do ar (payjoy-fora-v1)';
const workflow = patchWorkflow(original);
const category = '8b7c4852-c195-4527-8fd7-c3cc2debda42';
const jid = 'fixture@s.whatsapp.net';
const fees = Array.from({ length: 12 }, (_, i) => ({ channel: 'presencial', installments: i + 1, applied_fee_pct: 11.9 }));
const lastMessage = 'Esses são os aparelhos dentro do valor aprovado. Se quiser um mais caro, é só dar a diferença na entrada. Qual você prefere? 😊';
const calculation = (amountCents = 140000, percentBp = 3000) => ({ amountCents, percentBp, entryCents: Math.round(amountCents * percentBp / 10000) });
const source = (extra = {}) => ({ remoteJid: jid, conversation: 'Aprovou R$ 1.400,00 com entrada de 30%', messageId: 'synthetic-approval',
  output: 'A PayJoy aprovou R$ 1.400,00. Sua entrada calculada é R$ 420,00.', payjoyCalculation: calculation(), ...extra });
const product = (id, model = 'Redmi 15', price = 120000, color = 'Branco', extra = {}) => ({
  id, sku: id, slug: id, model_id: model, model_name: model, name: model + ' Cor:' + color,
  brand: 'Xiaomi', category_id: category, status: 'active', stock_quantity: 1,
  hide_from_catalog: false, price_retail: price, price_effective: price, promo_active: false,
  specs: { ram: '8GB', storage: '256GB', color }, images: [], ...extra,
});

async function execute(name, { input = {}, all = [input], sources = {}, state = {}, products = [], feeRows = fees } = {}) {
  const node = workflow.nodes.find(n => n.name === name);
  assert.ok(node, 'Nó ausente: ' + name);
  const lookup = key => {
    if (!Object.hasOwn(sources, key)) throw new Error('Upstream fixture ausente: ' + key);
    const rows = [].concat(sources[key]).map(json => ({ json }));
    return { first: () => rows[0], all: () => rows };
  };
  const helpers = { async httpRequest({ url }) {
    const u = new URL(url);
    if (u.pathname === '/payment-fees') return feeRows;
    assert.equal(u.pathname, '/products');
    const ids = u.searchParams.get('in_ids')?.split(',') || [];
    const sku = u.searchParams.get('sku');
    return products.filter(p => (!ids.length || ids.includes(p.id)) && (!sku || p.sku === sku));
  } };
  return new Function('$json', '$input', '$', '$getWorkflowStaticData', 'helpers', '$execution', '$runIndex', node.parameters.jsCode)(
    input, { first: () => ({ json: input }), all: () => all.map(json => ({ json })) }, lookup, () => state, helpers, { id: 'synthetic' }, 0);
}

async function list(products, { input = source(), state = {}, feeRows = fees } = {}) {
  const prepared = (await execute('Vendas - Preparar Busca', { input, state }))[0].json;
  const context = (await execute('Vendas - Contexto Produtos', { state, all: feeRows, sources: {
    'Vendas - Preparar Busca': prepared, 'Vendas - Buscar Produtos': products, 'switc Mensagens': input,
  } }))[0].json;
  const composed = (await execute('Vendas - Catalogo sem IA', { input: context, state }))[0].json;
  const sent = await execute('Dividir mensagens', { input: composed, state, sources: {
    'switc Mensagens': input, 'Resolver Acao de Conversacao': input, 'Contato - Resolver': {}, 'Contato - Preparar': {},
  } });
  return { state, input, prepared, context, composed, sent, text: sent.map(x => x.json.message || x.json.text || '').join('\n') };
}

test('patch puro, idempotente, credenciais preservadas e rotas de aprovação antes da persistência', () => {
  const copy = structuredClone(original);
  assert.deepEqual(patchWorkflow(workflow), workflow);
  assert.deepEqual(original, copy);
  for (const old of original.nodes) {
    const current = workflow.nodes.find(n => n.id === old.id);
    assert.ok(current, old.name);
    assert.deepEqual(current.credentials, old.credentials, old.name);
    if (![...NODES, ROUTER, BYPASS, 'Resolver Acao de Conversacao'].includes(old.name)) assert.deepEqual(current, old, old.name);
  }
  assert.equal(MARK, 'payjoy-approved-list-v1');
  assert.equal(workflow.connections['PayJoy - Calcular entrada do print'].main[0][0].node, ROUTER);
  assert.equal(workflow.connections['PayJoy - Precisa especialista?'].main[1][0].node, ROUTER);
  assert.equal(workflow.connections[ROUTER].main[0][0].node, 'Vendas - Preparar Busca');
  assert.equal(workflow.connections[ROUTER].main[1][0].node, 'Estado Conversa - Preparar');
  const bypass = workflow.connections['Vendas - Preparar Busca'].main[0][0].node;
  assert.equal(workflow.connections[bypass].main[0][0].node, 'Vendas - Buscar Produtos');
  assert.equal(workflow.connections[bypass].main[1][0].node, 'Vendas - Persistir Preferencias');
  const partial = structuredClone(workflow);
  const partialNode = partial.nodes.find(n => n.name === 'Vendas - Preparar Busca');
  partialNode.parameters.jsCode = partialNode.parameters.jsCode.split(MARK).join('fixture-marker-removed');
  assert.throws(() => patchWorkflow(partial), /parcialmente|Marcador/);
});

test('1400 a 30% mantém entrada 420, lista a configuração elegível e separa a pergunta final', { skip: payjoyForaV1 }, async () => {
  const r = await list([product('redmi-white'), product('redmi-black', 'Redmi 15', 120000, 'Preto')]);
  assert.equal(r.prepared.payjoyApprovedListV1, true);
  assert.equal(r.prepared.productCategoryId, category);
  assert.equal(r.prepared.productSearchKind, 'categoria');
  assert.equal(r.prepared.payjoyCalculation.entryCents, 42000);
  assert.match(r.composed.output, /^A PayJoy aprovou R\$ 1\.400,00\. Sua entrada calculada é R\$ 420,00\./);
  assert.match(r.composed.output, /Com a sua aprovação de R\$\s1\.400,00 \(entrada de R\$\s420,00\), estes aparelhos cabem no valor:/);
  assert.match(r.composed.output, /Redmi 15/);
  assert.match(r.composed.output, /8\s*GB\s*\/\s*256\s*GB/i);
  assert.match(r.composed.output, /PIX/);
  assert.match(r.composed.output, /12x/);
  assert.match(r.composed.output, /Branco.*Preto|Preto.*Branco/);
  assert.ok(r.composed.output.endsWith(lastMessage));
  const messages = r.sent.map(x => x.json.message || x.json.text || '');
  // short-lines-v1 (03/12): o Dividir põe uma frase por linha; o texto é o mesmo.
  assert.equal(messages[messages.length - 1].replace(/\n/g, ' '), lastMessage);
  assert.equal(r.state.salesPostList[jid].step, 'awaiting_product_choice');
  assert.equal(r.state.salesPostList[jid].options.length, 1);
});

test('entrada antes da lista omite a pergunta antecipada em WhatsApp e Meta', async () => {
  const approval = 'A PayJoy aprovou R$ 1.400,00 com entrada de 30%. 😊|||Calculando sobre o valor aprovado: R$ 1.400,00 × 30% = R$ 420,00.|||Você precisa ter R$ 420,00 para a entrada.';
  for (const identity of [{ remoteJid: jid }, { remoteJid: 'meta-fixture', channel: 'meta' }]) {
    for (const rows of [[product('fits')], []]) {
      const r = await list(rows, { input: source({ ...identity, output: approval + ' Qual aparelho você quer escolher dentro do valor aprovado?' }) });
      assert.equal(r.prepared.payjoyApprovalOutputV1, approval);
      assert.ok(r.composed.output.startsWith(approval + '[[MSG]]'));
      assert.doesNotMatch(r.text, /Qual aparelho você quer escolher dentro do valor aprovado/);
      if (rows.length) assert.ok(r.composed.output.endsWith(lastMessage));
      else assert.match(r.composed.output, /Quer que eu envie a lista completa/);
    }
  }
});

test('fronteira usa total inteiro da maquininha, sem subtrair entrada nem comparar parcela', async () => {
  const excluded = product('boundary', 'Redmi 15', 134900);
  assert.equal(Math.round(134900 * 1.119), 150953);
  const r = await list([excluded, product('fits', 'Modelo cabe', 120000)]);
  assert.equal(r.state.salesPostList[jid].options.length, 1);
  assert.equal(r.state.salesPostList[jid].options[0].name, 'Modelo cabe');
  assert.doesNotMatch(r.composed.output, /Redmi 15/);
  const exact = await list([excluded], { input: source({ payjoyCalculation: calculation(150953) }) });
  assert.equal(exact.state.salesPostList[jid].options[0].name, 'Redmi 15');
  const below = await list([excluded], { input: source({ payjoyCalculation: calculation(150952) }) });
  assert.ok(!below.state.salesPostList[jid]?.options?.length);
});

test('maior preço por configuração é aplicado antes de elegibilidade, sem vazar a cor barata', async () => {
  const r = await list([product('cheap-color'), product('expensive-color', 'Redmi 15', 134900, 'Preto')]);
  assert.ok(!r.state.salesPostList[jid]?.options?.length);
  assert.doesNotMatch(r.composed.output, /1\. Redmi 15/);
});

test('preço efetivo e ordenação global decrescente prevalecem sobre ordem por marca', async () => {
  const r = await list([product('xiaomi-cheap', 'Redmi 15', 100000),
    product('motorola-expensive', 'Moto G', 125000, 'Preto', { brand: 'Motorola' }),
    product('promo', 'Realme promo', 160000, 'Azul', { brand: 'Realme', price_effective: 120000, promo_active: true })]);
  const options = r.state.salesPostList[jid].options;
  assert.deepEqual(options.map(o => o.name), ['Moto G', 'Realme promo', 'Redmi 15']);
  assert.deepEqual(options.map(o => o.number), [1, 2, 3]);
  assert.deepEqual(options.map(o => o.priceCents), [125000, 120000, 100000]);
  assert.ok(r.composed.output.indexOf('Moto G') < r.composed.output.indexOf('Realme promo'));
  assert.ok(r.composed.output.indexOf('Realme promo') < r.composed.output.indexOf('Redmi 15'));
});

test('nenhum elegível oferece lista completa, sem lista vazia nem seleção antiga', async () => {
  const state = { salesPostList: { [jid]: { step: 'awaiting_product_choice', options: [{ number: 1, name: 'Antigo' }] } } };
  const r = await list([product('too-expensive', 'Modelo caro', 200000)], { state });
  assert.match(r.composed.output, /nenhum|não.*aparelho|nao.*aparelho/i);
  assert.match(r.composed.output, /diferença na entrada/);
  assert.match(r.composed.output, /lista completa/i);
  assert.ok(!state.salesPostList[jid]?.options?.length);
  assert.doesNotMatch(r.composed.output, /Antigo|1\. Modelo caro/);
});

test('aprovação incompleta não prepara GET nem lista e preserva pergunta de confirmação', async () => {
  const router = workflow.nodes.find(n => n.name === ROUTER);
  const expression = router.parameters.conditions.conditions[0].leftValue;
  const route = input => new Function('$json', 'return ' + expression.slice(3, -2))(input);
  for (const c of [{ amountCents: 140000, percentBp: null, entryCents: null }, { amountCents: null, percentBp: 3000, entryCents: null }]) {
    const input = source({ payjoyCalculation: c, output: 'Me confirma o dado que falta?' });
    assert.equal(route(input), false);
    const result = (await execute('Vendas - Preparar Busca', { input }))[0].json;
    assert.notEqual(result.payjoyApprovedListV1, true);
  }
  assert.equal(route(source()), true);
  assert.equal(route(source({ output: 'Não consegui ler o print.' })), false, 'cálculo antigo não reabre a lista em falha de OCR');
  assert.equal(route(source({ payjoyCalculation: { ...calculation(), entryCents: 1 } })), false);
});

test('0% é aprovação completa e taxa 12x inválida ou ausente nunca vira financiamento sem juros', async () => {
  const zero = await list([product('zero-entry')], { input: source({ payjoyCalculation: calculation(140000, 0) }) });
  assert.equal(zero.prepared.payjoyApprovedListV1, true);
  assert.match(zero.composed.output, /entrada de R\$\s0,00/);
  assert.equal(zero.state.salesPostList[jid].options.length, 1);
  for (const feeRows of [[], ...[null, '', 'invalid', -1].map(applied_fee_pct => [{ channel: 'presencial', installments: 12, applied_fee_pct }])]) {
    const r = await list([product('without-valid-fee')], { feeRows });
    assert.ok(!r.state.salesPostList[jid]?.options?.length);
    assert.match(r.composed.output, /confirmar.*12x|tabela.*12x/i);
    assert.doesNotMatch(r.composed.output, /1\. Redmi 15/);
  }
});

test('taxa 12x usa mesma menor taxa presencial do parcelamento e ignora tarifas de outros canais', async () => {
  const feeRows = [
    { channel: 'online', installments: 12, applied_fee_pct: 0 },
    { channel: 'presencial', installments: 6, applied_fee_pct: 0 },
    { channel: 'presencial', installments: 12, applied_fee_pct: 20 },
    { channel: 'presencial', installments: 12, applied_fee_pct: 11.9 },
  ];
  const r = await list([product('right-fee', 'Redmi 15', 125000)], { feeRows });
  assert.equal(r.state.salesPostList[jid].options[0].card.totalCents, 139875);
});

test('Meta usa a mesma lista e mantém identidade opaca e estado de escolha', async () => {
  const remoteJid = 'meta:instagram:fixture-account:fixture-participant:dm';
  const metaAttendance = { eventKey: 'a'.repeat(64), conversationKey: 'instagram:fixture-account:fixture-participant:dm', channel: 'instagram' };
  const r = await list([product('meta-product')], { input: source({ remoteJid, metaAttendance }) });
  assert.deepEqual(r.composed.metaAttendance, metaAttendance);
  assert.equal(r.composed.remoteJid, remoteJid);
  assert.equal(r.state.salesPostList[remoteJid].options[0].name, 'Redmi 15');
  assert.ok(r.composed.output.endsWith(lastMessage));
});

test('aprovação fresca sem contexto expõe cálculo e aciona lista na mesma resposta', async () => {
  for (const conversation of ['Fui aprovado na PayJoy em R$ 1.400,00 com entrada de 30%.',
    'A PayJoy aprovou R$ 1.400,00 com entrada de 30%.']) {
    const state = {};
    const freshSource = source({ conversation, output: undefined, payjoyCalculation: undefined });
    const payment = (await execute('Pagamento - Politica', { state,
      input: { store_address: 'Rua de Teste, 100', payjoy_analysis_url: 'https://app.payjoy.com/br/d2c?fixture=1' },
      sources: { 'Resolver Acao de Conversacao': freshSource },
    }))[0].json;
    assert.equal(payment.payjoyCalculation?.amountCents, 140000, conversation);
    assert.equal(payment.payjoyCalculation?.percentBp, 3000, conversation);
    assert.equal(payment.payjoyCalculation?.entryCents, 42000, conversation);
    assert.match(payment.output, /A PayJoy aprovou R\$\s1\.400,00/);
    const r = await list([product('fresh-product')], { state, input: payment });
    assert.equal(r.prepared.payjoyApprovedListV1, true);
    assert.ok(r.composed.output.startsWith(payment.output.replace(' Qual aparelho você quer escolher dentro do valor aprovado?', '')), 'preserva cálculo e entrada antes da lista, sem pergunta antecipada');
    assert.equal(r.state.salesPostList[jid].options[0].name, 'Redmi 15');
    assert.ok(r.composed.output.endsWith(lastMessage));
  }
});

test('escolha pelo número ou nome retoma fotos por cor e rascunho sem perder a lista PayJoy', async () => {
  for (const conversation of ['1', 'Redmi 15']) {
    const rows = [product('white'), product('black', 'Redmi 15', 120000, 'Preto')];
    const state = { payjoyByJid: { [jid]: { status: 'approved', approvedAmountCents: 140000, entryPercentBp: 3000,
      updatedAt: Date.now(), expiresAt: Date.now() + 86400000 } } };
    await list(rows, { state });
    // A named choice carries the same semantic option number supplied by the
    // normal classifier; a bare number additionally has the deterministic path.
    const choice = { remoteJid: jid, conversation, salesFlowAction: 'escolher_item',
      salesFlowItemNumber: 1, salesFlowColor: '' };
    const post = (await execute('Vendas - Verificar Pos Lista', { state, products: rows, sources: { 'Parse Classificacao': choice } }))[0].json;
    assert.equal(post.salesPostListHandled, true, conversation + ': ' + JSON.stringify(post));
    assert.equal(state.salesPostList[jid].selectedOptionNumber, 1);
    assert.equal(state.salesPostList[jid].step, 'awaiting_color');
    assert.match(post.output, /Qual cor/);
    const color = { remoteJid: jid, conversation: 'branco', salesFlowAction: 'informar_cor', salesFlowColor: 'Branco' };
    const selected = (await execute('Vendas - Verificar Pos Lista', { state, products: rows, sources: { 'Parse Classificacao': color } }))[0].json;
    assert.equal(selected.orderDraft.productId, 'white');
    assert.equal(selected.orderDraft.unitPriceCents, 120000);
  }
});

test('nova aprovação concreta durante escolha de cor cede ao pagamento mesmo com classificação de item incorreta', async () => {
  const rows = [product('report-white'), product('report-black', 'Redmi 15', 120000, 'Preto')];
  const state = { payjoyByJid: { [jid]: { status: 'approved', approvedAmountCents: 140000, entryPercentBp: 3000,
    updatedAt: Date.now(), expiresAt: Date.now() + 86400000 } } };
  await list(rows, { state });
  const choose = { remoteJid: jid, conversation: '1', salesFlowAction: 'escolher_item', salesFlowItemNumber: 1 };
  await execute('Vendas - Verificar Pos Lista', { state, products: rows, sources: { 'Parse Classificacao': choose } });
  assert.equal(state.salesPostList[jid].step, 'awaiting_color');
  const pendingChoice = structuredClone(state.salesPostList[jid]);
  const reported = { remoteJid: jid, conversation: 'Fui aprovado na PayJoy em R$ 1.400,00 com entrada de 30%.',
    salesFlowAction: 'escolher_item', salesFlowItemNumber: 1 };
  const yielded = (await execute('Vendas - Verificar Pos Lista', { state, products: rows, sources: { 'Parse Classificacao': reported } }))[0].json;
  assert.equal(yielded.salesPostListHandled, false);
  assert.equal(yielded.metaPayjoyYield, true);
  assert.deepEqual(state.salesPostList[jid], pendingChoice, 'não muda a seleção antes de validar o novo cálculo');
  const resolved = (await execute('Resolver Acao de Conversacao', { input: yielded, state, sources: { 'switc Mensagens': reported, 'Parse Classificacao': reported } }))[0].json;
  assert.equal(resolved.paymentQuestion, true);
  const payment = (await execute('Pagamento - Politica', { state,
    input: { store_address: 'Rua de Teste, 100' }, sources: { 'Resolver Acao de Conversacao': resolved },
  }))[0].json;
  assert.equal(payment.payjoyCalculation?.amountCents, 140000);
  assert.equal(payment.payjoyCalculation?.entryCents, 42000);
  const repeated = await list(rows, { state, input: payment });
  assert.equal(repeated.state.salesPostList[jid].step, 'awaiting_product_choice');
  assert.equal(repeated.state.salesPostList[jid].options.length, 1);
  assert.ok(repeated.composed.output.endsWith(lastMessage));
});

test('aprovação hipotética com valores durante escolha de cor não cede nem simula cálculo', async () => {
  const rows = [product('hypothetical-white'), product('hypothetical-black', 'Redmi 15', 120000, 'Preto')];
  const state = { payjoyByJid: { [jid]: { status: 'approved', approvedAmountCents: 140000, entryPercentBp: 3000,
    updatedAt: Date.now(), expiresAt: Date.now() + 86400000 } } };
  await list(rows, { state });
  await execute('Vendas - Verificar Pos Lista', { state, products: rows, sources: { 'Parse Classificacao': {
    remoteJid: jid, conversation: '1', salesFlowAction: 'escolher_item', salesFlowItemNumber: 1,
  } } });
  for (const conversation of ['Se eu for aprovado na PayJoy em R$ 1.400,00 com entrada de 30%?',
    'Caso a PayJoy aprove R$ 1.400,00 com entrada de 30%, qual cor tem?']) {
    const result = (await execute('Vendas - Verificar Pos Lista', { state, products: rows, sources: { 'Parse Classificacao': {
      remoteJid: jid, conversation, salesFlowAction: 'escolher_item', salesFlowItemNumber: 1,
    } } }))[0].json;
    assert.notEqual(result.metaPayjoyYield, true, conversation);
    assert.equal(result.payjoyCalculation, undefined);
    assert.equal(state.salesPostList[jid].step, 'awaiting_color');
  }
});

function approvedState(remoteJid = jid, overrides = {}) {
  return { payjoyByJid: { [remoteJid]: { status: 'approved', approvedAmountCents: 140000, entryPercentBp: 3000,
    updatedAt: Date.now(), expiresAt: Date.now() + 86400000, ...overrides } } };
}

async function browseApproved(conversation, rows, state, extra = {}) {
  const incoming = { remoteJid: jid, conversation, salesFlowAction: 'escolher_item', salesFlowItemNumber: 1, ...extra };
  const post = (await execute('Vendas - Verificar Pos Lista', { state, products: rows, sources: { 'Parse Classificacao': incoming } }))[0].json;
  const resolved = (await execute('Resolver Acao de Conversacao', { input: post, state,
    sources: { 'switc Mensagens': incoming, 'Parse Classificacao': incoming } }))[0].json;
  const result = await list(rows, { state, input: resolved });
  return { ...result, post, resolved };
}

test('mais caros após aprovação mostra só total 12x acima do aprovado e soma diferença à entrada fixa', async () => {
  const rows = [product('within', 'Redmi Note 14', 120000), product('exact', 'Redmi 14', 125112),
    product('above', 'Redmi 15', 134900), product('highest', 'Poco Pro', 200000)];
  assert.equal(Math.round(125112 * 1.119), 140000);
  const state = approvedState();
  await list(rows, { state });
  const r = await browseApproved('Me mostra os aparelhos mais caros', rows, state);
  assert.equal(r.post.salesPostListHandled, false);
  assert.equal(r.prepared.payjoyApprovedListV1, true);
  assert.equal(r.prepared.payjoyCatalogModeV1, 'above');
  assert.equal(state.salesPostList[jid].payjoyCatalogModeV1, 'above');
  assert.deepEqual(state.salesPostList[jid].options.map(o => o.name), ['Poco Pro', 'Redmi 15']);
  const redmi = state.salesPostList[jid].options.find(o => o.name === 'Redmi 15');
  assert.equal(redmi.payjoyQuoteV1.totalCents, 150953);
  assert.equal(redmi.payjoyQuoteV1.differenceCents, 10953);
  assert.equal(redmi.payjoyQuoteV1.entryCents, 42000);
  assert.equal(redmi.payjoyQuoteV1.entryWithDifferenceCents, 52953);
  assert.match(r.composed.output, /Estes aparelhos ficam acima da sua aprovação de/);
  assert.match(r.composed.output, /Entrada com a diferença: R\$\s529,53 \(R\$\s420,00 \+ R\$\s109,53\)/);
  assert.doesNotMatch(r.composed.output, /\d+\. Redmi Note 14|\d+\. Redmi 14\b/);
  assert.ok(r.composed.output.indexOf('Poco Pro') < r.composed.output.indexOf('Redmi 15'));
});

test('voltar para dentro do aprovado substitui a lista acima, numera novamente e não persiste preferência de orçamento', async () => {
  const rows = [product('within', 'Redmi Note 14', 120000), product('above', 'Redmi 15', 134900)];
  const state = approvedState();
  await list(rows, { state });
  await browseApproved('Quero ver os mais caros', rows, state);
  const returned = await browseApproved('Quero voltar para os aparelhos dentro do valor aprovado', rows, state);
  assert.equal(returned.prepared.payjoyCatalogModeV1, 'within');
  assert.equal(state.salesPostList[jid].payjoyCatalogModeV1, 'within');
  assert.deepEqual(state.salesPostList[jid].options.map(o => [o.number, o.name]), [[1, 'Redmi Note 14']]);
  assert.doesNotMatch(returned.composed.output, /Entrada com a diferença/);
  const bypass = workflow.connections['Vendas - Preparar Busca'].main[0][0].node;
  assert.equal(workflow.connections[bypass].main[0][0].node, 'Vendas - Buscar Produtos');
});

test('mais caros não é ativado por negativa, pedido humano, acessório ou tablet', async () => {
  const rows = [product('within'), product('above', 'Poco Pro', 200000)];
  for (const conversation of ['Não quero mais caros', 'Não mostre aparelhos mais caros',
    'Quero falar com um atendente sobre os mais caros', 'Me mostra carregadores mais caros', 'Me mostra tablets mais caros']) {
    const state = approvedState();
    await list(rows, { state });
    const result = (await execute('Vendas - Verificar Pos Lista', { state, products: rows, sources: { 'Parse Classificacao': {
      remoteJid: jid, conversation, salesFlowAction: 'escolher_item', salesFlowItemNumber: 1,
    } } }))[0].json;
    assert.notEqual(result.payjoyCatalogModeV1, 'above', conversation);
    assert.notEqual(result.payjoyCatalogRequestV1?.mode, 'above', conversation);
    assert.equal(state.salesPostList[jid].payjoyCatalogModeV1, 'within', conversation);
  }
});

test('aprovação vencida, futura, negada ou incompleta pede confirmação em vez de listar com dados antigos', async () => {
  const rows = [product('within'), product('above', 'Poco Pro', 200000)];
  for (const overrides of [{ updatedAt: Date.now() - 31 * 86400000 }, { updatedAt: Date.now() + 86400000 },
    { expiresAt: Date.now() - 1 }, { status: 'denied' }, { entryPercentBp: null }, { approvedAmountCents: 0 }]) {
    const state = approvedState();
    await list(rows, { state });
    Object.assign(state.payjoyByJid[jid], overrides);
    const r = (await execute('Vendas - Verificar Pos Lista', { state, products: rows, sources: { 'Parse Classificacao': {
      remoteJid: jid, conversation: 'Quero ver os mais caros pela PayJoy', salesFlowAction: 'escolher_item', salesFlowItemNumber: 1,
    } } }))[0].json;
    assert.equal(r.salesPostListHandled, true);
    assert.match(r.output || '', /confirma|aprovado|percentual|aprovação/i);
    assert.notEqual(r.payjoyApprovedListV1, true);
    assert.notEqual(state.salesPostList[jid].payjoyCatalogModeV1, 'above');
  }
});

test('sem aprovação, pedido explícito PayJoy pede dados e mais caros genérico mantém o caminho normal', async () => {
  const rows = [product('without-state')];
  const explicit = (await execute('Vendas - Verificar Pos Lista', { products: rows, sources: { 'Parse Classificacao': {
    remoteJid: jid, conversation: 'Me mostra aparelhos mais caros pela PayJoy', salesFlowAction: 'nova_busca',
  } } }))[0].json;
  assert.equal(explicit.salesPostListHandled, true);
  assert.match(explicit.output || '', /aprovado|percentual|aprovação|confirma/i);
  const generic = (await execute('Vendas - Verificar Pos Lista', { products: rows, sources: { 'Parse Classificacao': {
    remoteJid: jid, conversation: 'Me mostra aparelhos mais caros', salesFlowAction: 'nova_busca',
  } } }))[0].json;
  assert.notEqual(generic.payjoyApprovedListV1, true);
  assert.notEqual(generic.payjoyCatalogModeV1, 'above');
  assert.doesNotMatch(generic.output || '', /valor aprovado|percentual.*entrada/i);
});

test('Meta navega mais caros e a escolha numérica ou por nome mantém fotos, preço e rascunho normais', async () => {
  for (const conversation of ['1', 'Redmi 15']) {
    const remoteJid = 'meta:instagram:approved-account:approved-participant:dm';
    const metaAttendance = { eventKey: 'c'.repeat(64), conversationKey: 'instagram:approved-account:approved-participant:dm', channel: 'instagram' };
    const state = approvedState(remoteJid);
    const rows = [product('within-meta', 'Redmi Note 14'), product('above-white', 'Redmi 15', 134900),
      product('above-black', 'Redmi 15', 134900, 'Preto')];
    await list(rows, { state, input: source({ remoteJid, metaAttendance }) });
    const above = await browseApproved('Quero ver os mais caros', rows, state, { remoteJid, metaAttendance });
    assert.equal(above.prepared.payjoyCatalogModeV1, 'above');
    assert.deepEqual(above.composed.metaAttendance, metaAttendance);
    const choice = { remoteJid, metaAttendance, conversation, salesFlowAction: 'escolher_item', salesFlowItemNumber: 1 };
    const selected = (await execute('Vendas - Verificar Pos Lista', { state, products: rows, sources: { 'Parse Classificacao': choice } }))[0].json;
    assert.equal(selected.salesPostListHandled, true);
    assert.equal(state.salesPostList[remoteJid].step, 'awaiting_color');
    assert.match(selected.output || '', /Qual cor/);
    const color = { remoteJid, metaAttendance, conversation: 'branco', salesFlowAction: 'informar_cor', salesFlowColor: 'Branco' };
    const draft = (await execute('Vendas - Verificar Pos Lista', { state, products: rows, sources: { 'Parse Classificacao': color } }))[0].json.orderDraft;
    assert.equal(draft.productId, 'above-white');
    assert.equal(draft.unitPriceCents, 134900);
    assert.ok(!draft.downPaymentCents, 'entrada PayJoy informativa não entra no cálculo genérico da maquininha');
  }
});

test('nenhum aparelho acima do aprovado não envia lista vazia nem mantém opções da lista anterior', async () => {
  const rows = [product('all-within', 'Redmi 15', 120000)];
  const state = approvedState();
  await list(rows, { state });
  assert.equal(state.salesPostList[jid].options.length, 1);
  const none = await browseApproved('Me mostra os mais caros', rows, state);
  assert.equal(none.prepared.payjoyCatalogModeV1, 'above');
  assert.equal(none.context.productLookupCount, 0);
  assert.ok(!state.salesPostList[jid]?.options?.length);
  assert.match(none.composed.output, /acima|mais caros/i);
  assert.doesNotMatch(none.composed.output, /\d+\. Redmi 15/);
});
