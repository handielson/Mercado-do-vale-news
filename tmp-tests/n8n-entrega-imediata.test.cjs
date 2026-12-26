'use strict';
// entrega-imediata-v1: conversa real de 26/12/2026 (execuções 83841 e 83843), sem dados pessoais.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { patchWorkflow, NODES, MARK, entregaQuando, bairroInformado } = require('../scripts/n8n-entrega-imediata.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
let cache;
const wf = () => (cache ||= patchWorkflow(JSON.parse(fs.readFileSync(snapshot, 'utf8'))));
const code = (name) => wf().nodes.find((n) => n.name === name).parameters.jsCode;
const util = { isOpen: true, openTime: '08:00', closeTime: '18:00', hasLunchBreak: true, lunchStart: '12:00', lunchEnd: '14:00' };
const HORAS = { monday: util, tuesday: util, wednesday: util, thursday: util, friday: util, saturday: { ...util, closeTime: '14:00', hasLunchBreak: false }, sunday: { ...util, isOpen: false } };
const recife = (s) => new Date(s + '-03:00');

test('prazo pelo horário da loja', () => {
  const t = (s) => entregaQuando(HORAS, recife(s)).texto;
  assert.equal(t('2026-12-26T12:02:00'), 'imediata');
  assert.equal(t('2026-12-26T14:00:00'), 'sai assim que a loja abrir, segunda às 08:00');
  assert.equal(t('2026-12-27T10:00:00'), 'sai assim que a loja abrir, amanhã (segunda) às 08:00');
  assert.equal(t('2026-12-28T07:00:00'), 'sai assim que a loja abrir, hoje às 08:00');
  assert.equal(t('2026-12-28T12:30:00'), 'sai assim que a loja reabrir, hoje às 14:00');
  assert.equal(t('2026-12-28T17:59:00'), 'imediata');
  assert.equal(entregaQuando(JSON.stringify(HORAS), recife('2026-12-28T18:00:00')).texto, 'sai assim que a loja abrir, amanhã (terça) às 08:00');
  for (const h of [null, {}, 'x', { monday: { isOpen: true } }]) assert.equal(entregaQuando(h, new Date()).texto, 'imediata no horário da loja');
});
test('nome do bairro', () => {
  assert.equal(bairroInformado('Jardim Petrópolis?\nJardim Petrópolis'), 'Jardim Petrópolis');
  assert.equal(bairroInformado('é no bairro josé e maria'), 'José e Maria');
  assert.equal(bairroInformado('Cohab 6'), 'Cohab 6');
  assert.equal(bairroInformado('Areia Branca?'), 'Areia Branca');
  assert.equal(bairroInformado('Centro\nPerto da praça'), 'Centro, Perto da praça');
});

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const JID = '5587900000000@s.whatsapp.net';
function FakeDate(iso) { const at = recife(iso).getTime(); return class extends Date { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } }; }
async function posLista({ text, decision = 'field_value', extra = {}, meta = false, jid = JID, quando = '2026-12-26T12:02:00' }) {
  const D = FakeDate(quando); const now = D.now(); const stamp = new Date(now - 60000).toISOString();
  const state = { flow: 'delivery_address_lookup', step: 'awaiting_delivery_neighborhood', options: [], createdAt: stamp, updatedAt: stamp, expiresAt: now + 3600000,
    orderDraft: { fulfillment: 'delivery', deliveryDdd: '87', deliveryAssumedCity: 'Petrolina', deliveryAssumedState: 'PE' }, ...structuredClone(extra) };
  const store = { salesPostList: { [jid]: state } };
  const source = { remoteJid: jid, conversation: text, incomingText: text, intencao: 'entrega_frete', salesFlowAction: 'indefinido', collectionReply: { decision, confidence: 0.98 },
    recentMessages: [{ direction: 'outbound', text: 'Qual é o bairro da entrega?', created_at: stamp }], ...(meta ? { metaAttendance: { channel: 'messenger', eventKey: 'e' } } : {}) };
  const $ = (name) => ({ first: () => ({ json: name === 'Parse Classificacao' ? source : {} }), all: () => [], isExecuted: false });
  const [r] = await new AsyncFunction('$', '$json', '$getWorkflowStaticData', 'helpers', '$execution', 'fetch', 'Date', code(NODES[0]))($, { business_hours: HORAS }, () => store,
    { httpRequest: async () => [] }, { id: '1' }, undefined, D);
  return { json: r.json, state: store.salesPostList[jid], out: String(r.json.output || '').replace(/\[\[BR\]\]/g, '\n') };
}
for (const meta of [false, true]) {
  const canal = meta ? 'Facebook/Instagram' : 'WhatsApp';
  test(`${canal}: o caso real confirma a entrega e pergunta o aparelho`, { skip }, async () => {
    const r = await posLista({ meta, text: 'Jardim Petrópolis?\nJardim Petrópolis' });
    assert.equal(r.json.salesPostListHandled, true);
    assert.match(r.out, /Para Jardim Petrópolis, em Petrolina-PE, a entrega de smartphone é grátis e imediata\. 🛵\n\nQual aparelho você procura\? 😊$/);
    assert.doesNotMatch(r.out, /equipe|retorno|localiza/i);
    assert.equal(r.state, undefined, 'não fica preso esperando o bairro');
  });
  test(`${canal}: fora do horário diz quando sai`, { skip }, async () => {
    const r = await posLista({ meta, text: 'Areia Branca', quando: '2026-12-26T15:00:00' });
    assert.match(r.out, /Para Areia Branca, em Petrolina-PE, a entrega de smartphone é grátis e sai assim que a loja abrir, segunda às 08:00\. 🛵/);
  });
  test(`${canal}: pergunta de verdade continua com a IA, agora sabendo do prazo`, { skip }, async () => {
    for (const text of ['Vocês entregam no José e Maria?', 'quanto tempo demora?', 'entrega hoje?']) {
      const r = await posLista({ meta, text, decision: 'question' });
      assert.equal(r.json.salesPostListHandled, false, text);
      assert.match(r.json.aiResponseGuidance, /gratis e imediata.*nunca diga que vai confirmar o prazo com a equipe/, text);
    }
  });
  test(`${canal}: com lista na conversa volta para a escolha; com aparelho escolhido segue o pedido`, { skip }, async () => {
    const options = [{ number: 1, name: 'A07', memory: '4GB/128GB', productId: 'p1', colors: [] }, { number: 2, name: 'A17', memory: '4GB/128GB', productId: 'p2', colors: [] }];
    const lista = await posLista({ meta, text: 'Cohab Massangano?', extra: { flow: 'sales_post_list', options } });
    assert.match(lista.out, /Qual modelo da lista você quer\?/);
    assert.equal(lista.state.step, 'awaiting_product_choice');
    const pedido = await posLista({ meta, text: 'Centro?', extra: { flow: 'sales_post_list', options, selectedOptionNumber: 1, orderDraft: { productId: 'p1', name: 'A07', fulfillment: 'delivery' } } });
    assert.equal(pedido.state.step, meta ? 'awaiting_delivery_address_text' : 'awaiting_delivery_location');
    assert.equal(pedido.state.orderDraft.deliveryNeighborhood, 'Centro');
  });
}
test('Juazeiro, só a cidade e outra cidade', { skip }, async () => {
  assert.match((await posLista({ text: 'João Paulo II', jid: '5574900000000@s.whatsapp.net' })).out, /Para João Paulo II, em Juazeiro-BA,/);
  assert.match((await posLista({ text: 'Centro, Juazeiro' })).out, /Para Centro, em Juazeiro-BA,/);
  assert.match((await posLista({ text: 'Eu moro em Petrolina' })).out, /Para Petrolina-PE, a entrega/);
  const fora = await posLista({ text: 'Itaberaba', jid: '5574900000000@s.whatsapp.net' });
  assert.equal(fora.json.salesPostListHandled, false);
  assert.match(fora.json.aiResponseGuidance, /fora de Petrolina-PE e Juazeiro-BA/);
});
function politica(conversation, quando, jid = JID) {
  const D = FakeDate(quando);
  const r = new Function('$json', '$getWorkflowStaticData', 'Date', code(NODES[1]))({ conversation, remoteJid: jid, salesCompanySettingsPayloadV1: { business_hours: HORAS } }, () => ({}), D)[0].json;
  return r.output.replace(/\[\[BR\]\]/g, '\n');
}
test('"Quais são suas opções de entrega?" responde as duas opções e pergunta o bairro', { skip }, () => {
  const aberta = politica('Quais são suas opções de entrega?', '2026-12-26T11:56:00');
  assert.match(aberta, /🛵 \*Entrega:\* grátis para smartphones em toda Petrolina-PE e Juazeiro-BA\. É imediata\.\n🏪 \*Retirada:\* na loja/);
  assert.match(aberta, /Pelo seu DDD 87, vou considerar Petrolina-PE\.\nQual é o bairro da entrega\?$/);
  assert.match(politica('vocês entregam?', '2026-12-27T10:00:00'), /Sai assim que a loja abrir, amanhã \(segunda\) às 08:00\./);
  assert.match(politica('fazem entrega?', '2026-12-26T11:56:00', '551199990000@s.whatsapp.net'), /Me envie os 8 números do CEP/);
});
test('entrega hoje: aberta igual a antes; fechada diz quando o motoboy sai (e o aviso ao dono continua)', { skip }, () => {
  assert.match(politica('vc entrega hj', '2026-12-26T11:56:00'), /^Vamos chamar um motoboy para fazer a sua entrega e já já te confirmo/);
  assert.match(politica('vc entrega hj', '2026-12-26T19:00:00'), /^Vamos chamar um motoboy assim que a loja abrir, segunda às 08:00\. 😊🛵/);
});
test('a IA geral recebe a regra; o patch só muda os nós previstos e não repete', { skip }, () => {
  const antes = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  assert.match(wf().nodes.find((n) => n.name === NODES[2]).parameters.options.systemMessage, /REGRA DE ENTREGA \(entrega-imediata-v1\)/);
  assert.deepEqual(patchWorkflow(wf()), wf());
  const mudou = wf().nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(antes.nodes[i])).map((n) => n.name);
  if (!JSON.stringify(antes).includes(MARK)) assert.deepEqual([...mudou].sort(), [...NODES].sort());
});
