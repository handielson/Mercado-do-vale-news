'use strict';
// conversa-escolha-entrega-v1: conversa real de 26/12/2026 (execuções 83683 a 83703), sem dados pessoais.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { patchWorkflow, NODES, MARK, modeloCitado, numeroNaConfirmacao } = require('../scripts/n8n-conversa-escolha-entrega.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
let cache;
const wf = () => (cache ||= patchWorkflow(JSON.parse(fs.readFileSync(snapshot, 'utf8'))));
const code = (name) => wf().nodes.find((n) => n.name === name).parameters.jsCode;
const NOW = Date.now();
const opt = (number, name, memory, cores) => ({ number, name, memory, price: 'R$ 1.149,00', priceCents: 114900, productId: 'p' + number, sku: 'S' + number,
  url: 'https://mercadodovale.com.br/produto/x' + number, card: { total: 'R$ 1.285,73', installment: 'R$ 107,14', installments: 12 },
  colors: cores.map((color) => ({ color, sku: 'S' + number, memory, stock: 2, productId: 'p' + number, price: 'R$ 1.149,00', images: [] })) });
const options = [opt(1, 'A07', '4GB/128GB', ['Verde']), opt(2, 'A07', '8GB/256GB', ['Preto']), opt(3, 'A17', '4GB/128GB', ['Azul', 'Cinza']),
  opt(5, 'Redmi 17 4G', '4GB/128GB', ['Verde']), opt(10, 'Redmi A5', '4GB/128GB', ['Verde']), opt(17, 'Poco C95 Pro', '8GB/256GB', ['Azul', 'Preto'])];

test('"a 17": pergunta quando pode ser o A17 ou o nº 17; com o modelo claro, escolhe', () => {
  const ask = { ask: { model: 3, number: 17 } };
  for (const t of ['quero essa a 17', 'quero a 17', 'a 17']) assert.deepEqual(modeloCitado(t, options, {}), ask, t);
  for (const t of ['a17', 'quero o a17', 'nao um a 17', 'sim o a 17', 'samsung a 17']) assert.deepEqual(modeloCitado(t, options, {}), { pick: 3 }, t);
  assert.deepEqual(modeloCitado('nao a 17', options, { rejects: true, selected: 17 }), { pick: 3 });
  assert.deepEqual(modeloCitado('a 17', options, { asked: ask.ask }), { pick: 3 });
  assert.deepEqual(modeloCitado('o primeiro', options, { asked: ask.ask }), { pick: 3 });
  assert.deepEqual(modeloCitado('o segundo', options, { asked: ask.ask }), { pick: 17 });
  for (const t of ['17', 'numero 17', 'quero o 17', 'n 17', 'a07', 'a 23', 'entrada de 500 e 10 x', 'o primeiro', 'a07 ou a17 e a5', 'a 17 reais']) assert.equal(modeloCitado(t, options, {}), null, t);
});
test('número junto da confirmação do endereço', () => {
  assert.deepEqual(numeroNaConfirmacao('s n 40'), { yes: true, number: '40' });
  assert.deepEqual(numeroNaConfirmacao('sim numero 40 casa'), { yes: true, number: '40, casa' });
  assert.deepEqual(numeroNaConfirmacao('sim 40 b apto 3'), { yes: true, number: '40B, apto 3' });
  assert.deepEqual(numeroNaConfirmacao('n 40'), { yes: false, number: '40' });
  for (const t of ['sim', 'nao 40', '56323280', 'quanto custa', 'sim no pix', '']) assert.equal(numeroNaConfirmacao(t), null, t);
});

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
async function posLista({ text, step, extra = {}, src = {}, meta = false }) {
  const jid = '5587900000000@s.whatsapp.net';
  const stamp = new Date(NOW - 60000).toISOString();
  const state = { flow: 'sales_post_list', step, options: structuredClone(options), createdAt: stamp, updatedAt: stamp, expiresAt: NOW + 3600000, ...structuredClone(extra) };
  const store = { salesPostList: { [jid]: state } };
  const source = { remoteJid: jid, conversation: text, incomingText: text, intencao: 'vendas_produtos', salesFlowAction: 'indefinido', salesFlowItemNumber: 0, salesFlowItemNumbers: [],
    recentMessages: [{ direction: 'outbound', text: 'R$ 1.149,00 à vista no PIX', created_at: stamp }], ...(meta ? { metaAttendance: { channel: 'instagram', eventKey: 'e' } } : {}), ...src };
  const produto = (id) => { const o = options.find((x) => x.productId === id || x.sku === id) || options[2];
    return { id: o.productId, sku: o.sku, name: o.name, status: 'active', price_retail: 114900, stock_quantity: 2, specs: { ram: o.memory.split('/')[0], storage: o.memory.split('/')[1], color: o.colors[0].color } }; };
  const helpers = { httpRequest: async ({ url }) => { const u = new URL(url); const k = u.searchParams.get('sku') || u.pathname.split('/').pop(); return /fees|taxas/.test(url) ? [] : u.pathname === '/products' ? options.map((o) => produto(o.productId)).filter((p) => !u.searchParams.get('sku') || p.sku === k) : produto(k); } };
  const $ = (name) => ({ first: () => ({ json: name === 'Parse Classificacao' ? source : {} }), all: () => [], isExecuted: false });
  const [r] = await new AsyncFunction('$', '$json', '$getWorkflowStaticData', 'helpers', '$execution', 'fetch', code(NODES[0]))($, {}, () => store, helpers, { id: '1' }, undefined);
  return { json: r.json, state: store.salesPostList[jid], out: String(r.json.output || '').replace(/\[\[BR\]\]/g, '\n') };
}
const pedido = { selectedOptionNumber: 17, orderDraft: { productId: 'p17', name: 'Poco C95 Pro', memory: '8GB/256GB', color: 'Preto', quantity: 1 } };
const endereco = { ...pedido, orderDraft: { ...pedido.orderDraft, fulfillment: 'delivery', deliveryAddress: { street: 'Rua Teste', neighborhood: 'Centro', city: 'Petrolina', state: 'PE', cep: '56300000' } } };

for (const meta of [false, true]) {
  const canal = meta ? 'Facebook/Instagram' : 'WhatsApp';
  test(`${canal}: "Quero essa a 17" pergunta qual dos dois`, { skip }, async () => {
    const r = await posLista({ meta, text: 'Quero essa a 17', step: 'awaiting_product_choice', src: { salesFlowAction: 'escolher_item', salesFlowItemNumber: 17, salesFlowItemNumbers: [17] } });
    assert.match(r.out, /A17 4GB\/128GB\* \(nº 3\)[\s\S]*Poco C95 Pro 8GB\/256GB\* \(nº 17\)/);
    assert.deepEqual(r.state.modelNumberAskedV1, { model: 3, number: 17 });
  });
  test(`${canal}: "S" separa o aparelho; "não quero" continua recusa`, { skip }, async () => {
    const s = await posLista({ meta, text: 'S', step: 'awaiting_purchase_confirmation', extra: pedido });
    assert.equal(s.state.step, 'awaiting_fulfillment');
    const n = await posLista({ meta, text: 'não quero', step: 'awaiting_purchase_confirmation', extra: pedido, src: { salesFlowAction: 'escolher_item', salesFlowItemNumber: 3 } });
    assert.match(n.out, /Qual outro modelo/);
  });
  test(`${canal}: "Receber / Em casa" é entrega; "receber na loja" é retirada`, { skip }, async () => {
    for (const text of ['Receber\nEm casa', 'em casa', 'entregar']) assert.match((await posLista({ meta, text, step: 'awaiting_fulfillment', extra: pedido })).state.step, /^awaiting_delivery_/, text);
    assert.equal((await posLista({ meta, text: 'receber na loja', step: 'awaiting_fulfillment', extra: pedido })).state.step, 'awaiting_pickup_time');
    assert.equal((await posLista({ meta, text: 'quando vou receber', step: 'awaiting_fulfillment', extra: pedido })).state.step, 'awaiting_fulfillment');
  });
  test(`${canal}: "S / N 40" guarda o número e não pergunta de novo`, { skip }, async () => {
    const step = 'awaiting_delivery_address_confirmation', src = { collectionReply: { decision: 'other', confidence: 0.99 } };
    const so = await posLista({ meta, text: 'N 40', step, extra: endereco, src });
    assert.match(so.out, /Rua Teste, 40[\s\S]*está correto/);
    assert.equal(so.state.orderDraft.deliveryNumberComplement, '40');
    const s = await posLista({ meta, text: 'S', step, extra: endereco, src });
    assert.equal(s.json.salesPostListHandled, true);
    assert.equal(s.state.orderDraft.deliveryAddressConfirmed, true);
    const nao = await posLista({ meta, text: 'não', step, extra: { ...endereco, orderDraft: { ...endereco.orderDraft, deliveryNumberComplement: '40' } }, src });
    assert.equal(nao.state.orderDraft.deliveryNumberComplement, undefined);
    const r = await posLista({ meta, text: 'S\nN 40', step, extra: endereco, src });
    assert.equal(r.json.salesPostListHandled, true);
    assert.equal(r.state.orderDraft.deliveryNumberComplement, '40');
    assert.equal(r.state.orderDraft.deliveryAddressConfirmed, true);
    assert.doesNotMatch(r.out, /mande o número/);
  });
}

const at = (s) => new Date(NOW - 60000 + s * 1000).toISOString();
const row = (direction, s, text, id) => ({ direction, message_text: text, created_at: at(s), wa_message_id: id });
const juntar = (id, rows) => new Function('$', '$json', code(NODES[1]))((name) => ({ first: () => ({ json: name === 'Controle Bot - Verificar Cliente' ? { messageId: id } : {} }) }), { rows }).map((i) => i.json);
test('"Azul" + "Essa": só a execução do "Azul" responde, em qualquer intervalo', { skip }, () => {
  for (const s of [2, 9, 11, 20]) {
    const rows = [row('outbound', -5, 'Qual cor você prefere?', 'O'), row('inbound', 0, 'Azul', 'A'), row('inbound', s, 'Essa', 'B')];
    assert.equal(juntar('A', rows)[0].burstReasonV1, 'mensagem_unica');
    assert.deepEqual(juntar('B', rows), []);
  }
  const depois = [row('inbound', 0, 'Azul', 'A'), row('outbound', 3, 'card', 'O'), row('inbound', 9, 'Essa', 'B')];
  assert.equal(juntar('B', depois).length, 1, 'com resposta no meio, "essa" é atendida');
  const oi = [row('inbound', 0, 'Bom dia', 'A'), row('inbound', 4, 'Essa', 'B')];
  assert.deepEqual(juntar('A', oi), []);
  assert.equal(juntar('B', oi)[0].burstConversationV1, 'Bom dia\nEssa');
  const normal = [row('inbound', 0, 'S', 'A'), row('inbound', 2, 'N 40', 'B')];
  assert.deepEqual(juntar('A', normal), []);
  assert.equal(juntar('B', normal)[0].burstConversationV1, 'S\nN 40');
});
test('"Essa" depois da escolha não corta o resto do envio; outro pedido corta', { skip }, () => {
  const envia = (novo) => { const item = { inboundWaMessageId: 'A', messageIndex: 2, totalMessages: 3, message: 'Ficha técnica do aparelho escolhido', conversation: 'Azul' };
    const rows = [row('inbound', 0, 'Azul', 'A'), row('inbound', 11, novo, 'B'), row('outbound', 14, 'card', 'O')];
    const $ = (name) => ({ all: () => [{ json: item }], first: () => ({ json: {} }), isExecuted: false });
    return new Function('$', '$input', code(NODES[2]))($, { all: () => [{ json: { rows } }] }); };
  assert.equal(envia('Essa').length, 1);
  assert.equal(envia('quero falar com atendente agora').length, 0);
});
test('aplica uma vez só, nos nós certos, sem mexer nas ligações', { skip }, () => {
  const antes = JSON.parse(fs.readFileSync(snapshot, 'utf8')), depois = patchWorkflow(antes);
  assert.deepEqual(depois.connections, antes.connections);
  assert.deepEqual(patchWorkflow(depois), depois);
  for (const n of NODES) assert.ok(depois.nodes.find((x) => x.name === n).parameters.jsCode.includes(MARK));
  assert.throws(() => patchWorkflow({ nodes: [], connections: {} }), /nó/);
});
