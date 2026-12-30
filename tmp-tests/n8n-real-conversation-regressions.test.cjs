// Regra do dono (01/12/2026): toda conversa real que deu errado vira teste PERMANENTE do gate comercial.
// Roda contra o candidato exato (MDV_N8N_SALES_SNAPSHOT). Dados em tmp-tests/fixtures/n8n-real-cases.json, sem dados pessoais.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
// payjoy-fora-v1 (14/12/2026): PayJoy fora do ar → casos da PayJoy pulam até reativar (o aviso tem teste próprio).
const skipPayjoyFora = skip || (fs.readFileSync(snapshot, 'utf8').includes('const PAYJOY_FORA_V1 = true') && 'PayJoy fora do ar (payjoy-fora-v1)');
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'n8n-real-cases.json'), 'utf8'));
let wfCache;
const wf = () => (wfCache ||= JSON.parse(fs.readFileSync(snapshot, 'utf8')));
const code = (name) => {
  const node = wf().nodes.find((n) => n.name === name);
  assert.ok(node, 'nó ausente no candidato: ' + name);
  return node.parameters.jsCode;
};
const at = (base, s) => new Date(Date.parse(base) + s * 1000).toISOString();

// ---------- Defeito 1: print da PayJoy perdido na rajada (burst-image-wins-v1) ----------
function juntar(source, rows) {
  const nodes = { 'Controle Bot - Verificar Cliente': source, 'switc Mensagens': {} };
  const $ = (name) => ({ first: () => ({ json: nodes[name] || {} }) });
  return new Function('$', '$json', code('Rajada - Juntar mensagens'))($, { rows }).map((i) => i.json);
}
const pj = cases.payjoyPrintBurst;
const img = (id) => ({ messageId: id, remoteJid: pj.remoteJid, whatsappImageReceived: true, conversation: '[Imagem recebida]' });
const txt = (id, conversation = '') => ({ messageId: id, remoteJid: pj.remoteJid, conversation });

test('defeito 1 (print PayJoy + "Já fiz" em 4 s): a execução da imagem responde e junta o texto; a do texto para', { skip }, () => {
  const [win] = juntar(img(pj.imageId), pj.rows);
  assert.ok(win, 'a execução da imagem não pode parar');
  assert.equal(win.burstConversationV1, '[Imagem recebida]\nJá fiz');
  assert.equal(win.burstCountV1, 2);
  assert.deepEqual(juntar(txt(pj.textId, 'Já fiz'), pj.rows), []);
});

test('defeito 1: a imagem lida segue para o print da PayJoy com os bytes (Aplicar Controle + Preparar print)', { skip }, () => {
  const source = { ...img(pj.imageId), payjoyImageBase64: 'QUJDRA==', payjoyImageMimeType: 'image/jpeg', whatsappOriginalCaption: '' };
  const [burst] = juntar(source, pj.rows);
  const nodes = { 'Controle Bot - Verificar Cliente': source, 'Rajada - Juntar mensagens': burst };
  const $ = (name) => ({ first: () => ({ json: nodes[name] }) });
  const store = {};
  const recentMessages = pj.rows.map((r) => ({ direction: r.direction, text: r.message_text, created_at: new Date(Date.now() - (Date.parse(pj.rows[pj.rows.length - 1].created_at) - Date.parse(r.created_at)) - 20000).toISOString() }));
  const [applied] = new Function('$', '$json', '$getWorkflowStaticData', '$execution', code('Controle Bot - Aplicar Controle'))($, { control: {}, recentMessages }, () => store, { id: '1' });
  assert.equal(applied.json.conversation, '[Imagem recebida]\nJá fiz');
  const [prepared] = new Function('$json', '$getWorkflowStaticData', code('WhatsApp - Preparar print PayJoy'))(applied.json, () => store);
  assert.equal(prepared.json.payjoyPrint, true);
  assert.equal(prepared.json.payjoyImageBase64, 'QUJDRA==');
  assert.notEqual(prepared.json.whatsappImageNeedsContext, true);
});

test('defeito 1 / não quebrar: rajada só de textos continua "a última responde e junta"', { skip }, () => {
  const base = '2026-12-01T17:00:00.000Z';
  const rows = [
    { direction: 'outbound', message_text: 'Como posso ajudar?', created_at: at(base, -60) },
    { direction: 'inbound', message_text: 'Precisa de que', wa_message_id: 'A', created_at: at(base, 0) },
    { direction: 'inbound', message_text: 'Onde fica essa lojo', wa_message_id: 'B', created_at: at(base, 3) },
    { direction: 'inbound', message_text: 'Loja', wa_message_id: 'C', created_at: at(base, 6) },
  ];
  assert.deepEqual(juntar(txt('A'), rows), []);
  assert.deepEqual(juntar(txt('B'), rows), []);
  const [r] = juntar(txt('C'), rows);
  assert.equal(r.burstConversationV1, 'Precisa de que\nOnde fica essa lojo\nLoja');
  assert.equal(r.burstCountV1, 3);
});

test('defeito 1 / não quebrar: imagem sozinha segue; sem PayJoy no histórico a imagem para e o texto junta (como antes)', { skip }, () => {
  const alone = pj.rows.slice(0, -1);
  const [r] = juntar(img(pj.imageId), alone);
  assert.equal(r.burstReasonV1, 'mensagem_unica');
  const semPayjoy = pj.rows.filter((row) => !/payjoy/i.test(row.message_text));
  assert.deepEqual(juntar(img(pj.imageId), semPayjoy), []);
  const [t] = juntar(txt(pj.textId), semPayjoy);
  assert.equal(t.burstConversationV1, '[Imagem recebida]\nJá fiz');
});

test('defeito 1: texto depois da janela de 8 s não repete a imagem; duas imagens seguidas: a última responde', { skip }, () => {
  const late = [...pj.rows.slice(0, -1), { direction: 'inbound', message_text: 'Já fiz', wa_message_id: 'LATE', created_at: at(pj.rows[pj.rows.length - 2].created_at, 12) }];
  const [i] = juntar(img(pj.imageId), late);
  assert.ok(i, 'imagem responde');
  assert.equal(i.burstReasonV1, 'mensagem_unica');
  const [t] = juntar(txt('LATE'), late);
  assert.ok(t, 'texto atrasado responde');
  assert.equal(t.burstConversationV1, '');
  const two = [...pj.rows.slice(0, -1), { direction: 'inbound', message_text: '[Imagem recebida]', wa_message_id: 'IMG2', created_at: at(pj.rows[pj.rows.length - 2].created_at, 2) }, { direction: 'inbound', message_text: 'Já fiz', wa_message_id: 'T3', created_at: at(pj.rows[pj.rows.length - 2].created_at, 5) }];
  assert.deepEqual(juntar(img(pj.imageId), two), []);
  assert.deepEqual(juntar(txt('T3'), two), []);
  const [w] = juntar(img('IMG2'), two);
  assert.equal(w.burstConversationV1, '[Imagem recebida]\nJá fiz');
});

// ---------- Defeito 1b: pedir o print uma vez só (payjoy-print-once-v1) ----------
const rep = cases.payjoyPrintRepeat;
const recentOf = (rows) => rows.map((r) => ({ direction: r.direction, text: r.text, created_at: new Date(Date.now() - r.min * 60000).toISOString() }));
function pagamento(conversation, recent, store = {}) {
  const source = { conversation, remoteJid: rep.remoteJid, recentMessages: recentOf(recent) };
  const nodes = { 'Resolver Acao de Conversacao': source, 'Controle Bot - Aplicar Controle': source };
  const $ = (name) => ({ first: () => { if (!(name in nodes)) throw new Error('sem nó ' + name); return { json: nodes[name] }; } });
  return new Function('$', '$json', '$getWorkflowStaticData', code('Pagamento - Politica'))($, { ...rep.config }, () => store)[0].json;
}
function calcular(vision, recent, store = {}) {
  const source = { remoteJid: rep.remoteJid, recentMessages: recentOf(recent) };
  const $ = (name) => ({ first: () => ({ json: name === 'Controle Bot - Aplicar Controle' ? source : {} }) });
  return new Function('$', '$json', '$getWorkflowStaticData', code('PayJoy - Calcular entrada do print'))($, vision, () => store)[0].json;
}
const printAsk = /\b(?:envie|mande|enviar)\b[^.?!|]{0,40}\b(?:print|foto|imagem)\b|print leg[ií]vel/i;

test('defeito 1b (pediu o print 2x em minutos): com o print já pedido/imagem já mandada, a explicação da PayJoy não pede print de novo', { skip }, () => {
  const out = pagamento(rep.conversation, rep.recent).output;
  assert.match(out, /payjoy\.com/, 'continua mandando o link');
  assert.doesNotMatch(out, printAsk);
  assert.match(out, /me informe por texto o valor aprovado e o percentual de entrada/);
  assert.equal((out.match(/Não consegui ver/g) || []).length, 1);
  // primeira vez (sem pedido antes): o pedido do print continua
  const first = pagamento('quero fazer pela payjoy, me manda o link', rep.recent.filter((r) => !/Imagem|PayJoy/.test(r.text)));
  assert.match(first.output, /Envie um print desse resultado/);
});

test('defeito 1b: imagem ilegível → diz uma vez que não conseguiu ver e pede os valores por texto, sem pedir print', { skip }, () => {
  const fail = { error: 'x' };
  const a = calcular(fail, rep.recent).output;
  assert.match(a, /^Não consegui ver/);
  assert.match(a, /por texto o valor aprovado e o percentual de entrada/);
  assert.doesNotMatch(a, printAsk);
  const b = calcular(fail, [...rep.recent, { direction: 'outbound', text: a, min: 0.1 }]).output;
  assert.doesNotMatch(b, /Não consegui ver/, 'não repete o "não consegui ver"');
  assert.doesNotMatch(b, printAsk);
  const pending = calcular({ status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '{"isPayjoyResult":true,"legible":true,"approvalStatus":"pending","approvedAmount":null,"entryPercent":null}' }] }] }, rep.recent).output;
  assert.doesNotMatch(pending, printAsk);
  const noAmount = calcular({ status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '{"isPayjoyResult":true,"legible":true,"approvalStatus":"approved","approvedAmount":null,"entryPercent":25}' }] }] }, rep.recent).output;
  assert.doesNotMatch(noAmount, printAsk);
  assert.match(noAmount, /por texto/);
});

// ---------- Defeito 2: mensagem marcada errada na rajada (quote-best-message-v1) ----------
const qb = cases.quoteBurst;
function dividir(rows, ownId, { output = qb.output, burst, withRows = true } = {}) {
  const own = rows.find((r) => r.wa_message_id === ownId);
  const inbound = rows.filter((r) => r.direction === 'inbound');
  const conv = burst ?? inbound.map((r) => r.message_text).join('\n');
  const recentMessages = rows.map((r) => ({ direction: r.direction, text: r.message_text, created_at: new Date(Date.now() - (Date.parse(rows[rows.length - 1].created_at) - Date.parse(r.created_at)) - 15000).toISOString() }));
  const nodes = {
    'switc Mensagens': { conversation: own.message_text, messageId: ownId, remoteJid: qb.remoteJid, Instancia: 'mdv' },
    'Controle Bot - Aplicar Controle': { conversation: conv, recentMessages },
    'Rajada - Juntar mensagens': { burstConversationV1: conv, burstCountV1: inbound.length },
    'Resolver Acao de Conversacao': {}, 'Contato - Resolver': {}, 'Contato - Preparar': {},
  };
  if (withRows) nodes['Rajada - Buscar mensagens'] = { rows };
  const $ = (name) => ({ first: () => { if (!(name in nodes)) throw new Error('sem nó ' + name); return { json: nodes[name] }; } });
  return new Function('$json', '$', code('Dividir mensagens'))({ output, messageId: ownId }, $).map((i) => i.json)
    .filter((i) => i.replyToWaMessageId).map((i) => [i.messageIndex, i.replyToWaMessageId, i.replyToText]);
}

test('defeito 2 (Vanusa): rajada "Precisa de que"/"Onde fica essa lojo"/"Loja" marca a primeira pergunta, nunca "Loja"', { skip }, () => {
  assert.deepEqual(dividir(qb.rows, 'FAKE-Q-0003'), [[1, 'FAKE-Q-0001', 'Precisa de que']]);
});

test('defeito 2: rajada sem conteúdo não marca; sem pergunta marca a última com conteúdo; sem id confiável não marca outra', { skip }, () => {
  const base = qb.rows[0];
  const r = (text, id, s) => ({ direction: 'inbound', message_text: text, wa_message_id: id, created_at: new Date(Date.parse(base.created_at) + s * 1000).toISOString() });
  assert.deepEqual(dividir([base, r('Sim', 'S1', 5), r('ok', 'S2', 8), r('👍', 'S3', 9)], 'S3'), []);
  assert.deepEqual(dividir([base, r('[Imagem recebida]', 'I1', 5), r('Já fiz', 'S4', 9)], 'I1', { burst: '[Imagem recebida]\nJá fiz' }), []);
  assert.deepEqual(dividir([base, r('É tudo nas bases dos 1.000', 'G1', 5), r('Queria algo mais em conta abaixo dos 1.000 kkkkk', 'G2', 20)], 'G2'),
    [[1, 'G2', 'Queria algo mais em conta abaixo dos 1.000 kkkkk']]);
  // sem as linhas da rajada (sem id das outras): só marca a própria se tiver conteúdo; "Loja" não
  assert.deepEqual(dividir(qb.rows, 'FAKE-Q-0003', { withRows: false }), []);
});

// ---------- Defeito 3: endereço da loja nunca "vou confirmar" (store-address-always-v1) ----------
const sa = cases.storeAddressMix;
function dividirTexto(output, conversation, { intencao = 'payjoy_duvida', settings = sa.settings } = {}) {
  const nodes = {
    'switc Mensagens': { conversation, messageId: 'FAKE-A-1', remoteJid: '5500000000002@s.whatsapp.net', Instancia: 'mdv' },
    'Controle Bot - Aplicar Controle': { conversation, recentMessages: [] },
    'Vendas - Buscar Configuracoes Loja': settings,
    'Parse Classificacao': { intencao },
    'Resolver Acao de Conversacao': {}, 'Contato - Resolver': {}, 'Contato - Preparar': {},
  };
  const $ = (name) => ({ first: () => { if (!(name in nodes)) throw new Error('sem nó ' + name); return { json: nodes[name] }; } });
  // a saudação automática do primeiro contato (depende da hora) não entra na comparação
  return new Function('$json', '$', code('Dividir mensagens'))({ output, messageId: 'FAKE-A-1' }, $).map((i) => String(i.json.message))
    .filter((m) => !/^(?:Bom dia|Boa tarde|Boa noite)! Tudo bem\? 😊$/.test(m));
}

test('defeito 3 (Vanusa): "Onde fica essa lojo" junto com dúvida da PayJoy → endereço real + link do Maps, sem "vou confirmar"', { skip: skipPayjoyFora }, () => {
  const msgs = dividirTexto(sa.output, sa.conversation);
  const all = msgs.join('\n');
  assert.doesNotMatch(all, /vou confirmar|posso confirmar/i);
  assert.match(all, /celular ativo e de um documento oficial/, 'a resposta da PayJoy continua');
  assert.ok(msgs.includes('📍 Nosso endereço: Rua Exemplo, 10 - Loja A - Centro - Cidade Teste/PE - CEP 56000-000'));
  assert.ok(msgs.some((m) => m.startsWith('📍 Localização da loja: https://www.google.com/maps/search/?api=1&query=RUA%20EXEMPLO')));
  // mesmo sem o classificador (só o texto), e com "endereço" escrito de outro jeito
  assert.ok(dividirTexto('Claro! 😊', 'qual o endereço de vocês?', { intencao: 'outro' }).some((m) => m.startsWith('📍 Nosso endereço:')));
});

test('defeito 3 / não quebrar: sem pergunta da loja, com localização compartilhada, ou resposta que já tem o endereço: nada muda', { skip }, () => {
  assert.deepEqual(dividirTexto('Temos sim! 😊', 'tem o redmi 15c?', { intencao: 'buscar_produto' }), ['Temos sim! 😊']);
  assert.deepEqual(dividirTexto('Recebi sua localização.', '[localização compartilhada]', { intencao: 'consultar_entrega' }), ['Recebi sua localização.']);
  assert.deepEqual(dividirTexto('Entregamos no seu endereço sim.', 'vocês entregam no meu endereço?', { intencao: 'consultar_entrega' }), ['Entregamos no seu endereço sim.']);
  const ready = '📍 Nosso endereço: Rua Exemplo, 10|||📍 Localização da loja: https://www.google.com/maps/search/?api=1&query=x';
  assert.equal(dividirTexto(ready, 'onde fica a loja?', { intencao: 'localizacao_loja' }).length, 2);
  // sem endereço cadastrado: não inventa
  assert.deepEqual(dividirTexto('Claro! 😊', 'onde fica a loja?', { settings: {} }), ['Claro! 😊']);
});

// ---------- Defeito 4: "esses preços são no boleto" (payjoy-boleto-prices-v1) ----------
test('defeito 4: "esses preços são no boleto" → lista é PIX à vista e cartão 12x; boleto só pela PayJoy (análise); oferece o link', { skip }, () => {
  const store = {};
  const r = pagamento(cases.boletoPrices.conversation, [{ direction: 'outbound', text: 'Segue a lista atualizada de celulares disponíveis. 📱', min: 2 }], store);
  assert.doesNotMatch(r.output, /^Sim\b/);
  assert.match(r.output, /preços da lista são à vista no PIX ou no cartão de crédito em até 12x/);
  assert.match(r.output, /No boleto, a compra é só pelo financiamento da PayJoy: a entrada e as parcelas são definidas pela análise de crédito/);
  assert.match(r.output, /Quer que eu envie o link/);
  assert.doesNotMatch(r.output, /payjoy\.com/, 'oferece; o link vai quando o cliente aceitar');
  assert.equal(store.payjoyByJid[rep.remoteJid].status, 'awaiting_link_confirmation');
  // não quebrar: pedido explícito do link continua mandando o link; "aceitam boleto?" continua no ramo de sempre
  assert.match(pagamento('pode mandar o link da payjoy', []).output, /payjoy\.com/);
  assert.match(pagamento('vocês aceitam boleto?', []).output, /^Sim! Temos financiamento de celulares pela PayJoy/);
});

// ---------- v1.2.934: "memória boa" → só as maiores memórias em estoque (sales-top-memory-v1) ----------
const { priceCatalogFixture } = require('./n8n-sales-price-catalog-fixture.cjs');
const tm = cases.topMemory;
const tmProducts = tm.products.map(([id, model, ram, storage, price]) => ({ id, model_id: model, model_name: model, name: model + ' Preto', brand: 'Xiaomi',
  status: 'active', stock_quantity: 1, price_retail: price, specs: { ram, storage, color: 'Preto' }, slug: id, images: [] }));
function contexto(conversation, extra = {}) {
  const jid = '5500000000003@s.whatsapp.net';
  const base = { conversation, productSearchOriginalText: conversation, productCategoryId: 'smartphones', productSearchKind: 'categoria', productSearchTerm: 'smartphones', remoteJid: jid, ...extra };
  const sources = { 'Vendas - Preparar Busca': base, 'Vendas - Buscar Produtos': JSON.parse(JSON.stringify(tmProducts)), 'switc Mensagens': base };
  const lookup = (name) => { if (!(name in sources)) throw new Error('sem nó ' + name); const v = Array.isArray(sources[name]) ? sources[name] : [sources[name]];
    return { first: () => ({ json: v[0] }), all: () => v.map((json) => ({ json })), item: { json: v[0] } }; };
  const state = {}; const fees = [{ channel: 'presencial', installments: 12, applied_fee_pct: 11.9 }];
  const r = new Function('$json', '$input', '$', '$getWorkflowStaticData', '$execution', '$runIndex', 'helpers', code('Vendas - Contexto Produtos'))(
    {}, { all: () => fees.map((json) => ({ json })), first: () => ({ json: fees[0] }) }, lookup, () => state, { id: '900002' }, 0, priceCatalogFixture(state, tmProducts))[0].json;
  const out = String(r.deterministicCatalogOutput || r.output || '');
  return (out.match(/📱 \d+GB\/\d+GB/g) || []).map((s) => s.slice(3)).sort();
}

test('v1.2.934 (memória boa, execução 78846): lista só as versões com a maior RAM ou o maior armazenamento em estoque', { skip }, () => {
  assert.deepEqual(contexto(tm.conversation), ['12GB/256GB', '12GB/512GB', '8GB/512GB']);
  for (const phrase of ['quero um celular com mais memória', 'tem celular que cabe muita coisa?', 'celular com bastante armazenamento', 'qual o de memória maior?'])
    assert.deepEqual(contexto(phrase), ['12GB/256GB', '12GB/512GB', '8GB/512GB'], phrase);
});

test('v1.2.934 / não quebrar: lista normal inteira; teto de preço vale antes (maiores até R$ 1.000); memória dita pelo cliente não vira "maiores"', { skip }, () => {
  assert.equal(contexto('quais celulares disponíveis?').length, 7);
  assert.deepEqual(contexto('celular de memória boa abaixo de 1.000', { maxPriceCents: 100000 }), ['8GB/256GB', '8GB/512GB']);
  assert.equal(contexto('celular 8gb de memória boa', { phoneMemoryFilterRequest: true, requestedRamGb: [8], requestedStorageGb: [] }).join(','), '8GB/256GB,8GB/256GB,8GB/512GB');
  assert.equal(contexto('redmi 15 com memória boa', { specificDeviceModelRequest: true }).length, 7);
});

// ---------- v1.2.935: print da PayJoy COM legenda na rajada (burst-image-caption-v1) ----------
const captionRows = (rows) => rows.map((r) => r.wa_message_id === pj.imageId
  ? { ...r, message_text: 'olha aí o resultado', message_type: 'imageMessage' } : { ...r, message_type: r.direction === 'inbound' ? 'conversation' : 'text' });
const imgCap = (id) => ({ ...img(id), conversation: 'olha aí o resultado', whatsappOriginalCaption: 'olha aí o resultado' });

test('v1.2.935: imagem COM legenda + "Já fiz" no contexto da PayJoy → a imagem responde com a legenda no texto juntado e chega ao print', { skip }, () => {
  const rows = captionRows(pj.rows);
  const [win] = juntar(imgCap(pj.imageId), rows);
  assert.ok(win, 'a execução da imagem com legenda não pode parar');
  assert.equal(win.burstConversationV1, 'olha aí o resultado\nJá fiz');
  assert.deepEqual(juntar(txt(pj.textId, 'Já fiz'), rows), []);
  const source = { ...imgCap(pj.imageId), payjoyImageBase64: 'QUJDRA==', payjoyImageMimeType: 'image/jpeg' };
  const nodes = { 'Controle Bot - Verificar Cliente': source, 'Rajada - Juntar mensagens': win };
  const $ = (name) => ({ first: () => ({ json: nodes[name] }) });
  const store = {};
  const recentMessages = rows.map((r) => ({ direction: r.direction, text: r.message_text, created_at: new Date(Date.now() - (Date.parse(rows[rows.length - 1].created_at) - Date.parse(r.created_at)) - 20000).toISOString() }));
  const [applied] = new Function('$', '$json', '$getWorkflowStaticData', '$execution', code('Controle Bot - Aplicar Controle'))($, { control: {}, recentMessages }, () => store, { id: '1' });
  const [prepared] = new Function('$json', '$getWorkflowStaticData', code('WhatsApp - Preparar print PayJoy'))(applied.json, () => store);
  assert.equal(prepared.json.payjoyPrint, true);
  assert.equal(prepared.json.payjoyImageBase64, 'QUJDRA==');
});

test('v1.2.935: o histórico grava a imagem como imageMessage (texto continua a legenda); texto e Meta não mudam', { skip }, () => {
  const node = wf().nodes.find((n) => n.name === 'Controle Bot - Registrar Entrada');
  const expr = node.parameters.bodyParameters.parameters.find((p) => p.name === 'messageType').value.replace(/^=\{\{/, '').replace(/\}\}$/, '');
  const evalType = (json) => new Function('$', 'return (' + expr + ');')(() => ({ first: () => ({ json }) }));
  assert.equal(evalType({ whatsappImageReceived: true, messageType: 'conversation' }), 'imageMessage');
  assert.equal(evalType({ messageType: 'conversation' }), 'conversation');
  assert.equal(evalType({ messageType: 'audioMessage' }), 'audioMessage');
  assert.equal(evalType({}), 'text');
  const message = node.parameters.bodyParameters.parameters.find((p) => p.name === 'message').value;
  assert.match(message, /json\.conversation/, 'o texto gravado continua sendo a legenda / [Imagem recebida]');
});

test('v1.2.935 / não quebrar: imagem com legenda SEM PayJoy no histórico → regra antiga (a última mensagem responde e junta)', { skip }, () => {
  const rows = captionRows(pj.rows).filter((row) => !/payjoy/i.test(row.message_text));
  assert.deepEqual(juntar(imgCap(pj.imageId), rows), []);
  const [t] = juntar(txt(pj.textId, 'Já fiz'), rows);
  assert.equal(t.burstConversationV1, 'olha aí o resultado\nJá fiz');
  // imagem com legenda sozinha (PayJoy no histórico) segue normal
  const [alone] = juntar(imgCap(pj.imageId), captionRows(pj.rows).slice(0, -1));
  assert.equal(alone.burstReasonV1, 'mensagem_unica');
});

// ---------- v1.2.936: lista + memória + modelo citado → entram todos com a memória pedida (memory-list-all-brands-v1) ----------
const mlb = cases.memoryListAllBrands;
function contextoCom(products, conversation, extra = {}) {
  const items = products.map(([id, model, brand, ram, storage, price]) => ({ id, model_id: model, model_name: model, name: model + ' Preto', brand,
    status: 'active', stock_quantity: 1, price_retail: price, specs: { ram, storage, color: 'Preto' }, slug: id, images: [] }));
  const jid = '5500000000004@s.whatsapp.net';
  const base = { conversation, productSearchOriginalText: conversation, productCategoryId: 'smartphones', productSearchKind: 'busca', productSearchTerm: 'smartphones', remoteJid: jid, ...extra };
  const sources = { 'Vendas - Preparar Busca': base, 'Vendas - Buscar Produtos': JSON.parse(JSON.stringify(items)), 'switc Mensagens': base };
  const lookup = (name) => { if (!(name in sources)) throw new Error('sem nó ' + name); const v = Array.isArray(sources[name]) ? sources[name] : [sources[name]];
    return { first: () => ({ json: v[0] }), all: () => v.map((json) => ({ json })), item: { json: v[0] } }; };
  const state = {}; const fees = [{ channel: 'presencial', installments: 12, applied_fee_pct: 11.9 }];
  const r = new Function('$json', '$input', '$', '$getWorkflowStaticData', '$execution', '$runIndex', 'helpers', code('Vendas - Contexto Produtos'))(
    {}, { all: () => fees.map((json) => ({ json })), first: () => ({ json: fees[0] }) }, lookup, () => state, { id: '900003' }, 0, priceCatalogFixture(state, items))[0].json;
  return (String(r.deterministicCatalogOutput || r.output || '').match(/\d+\. [^\[]+\[\[BR\]\]\s*📱 \d+GB\/\d+GB/g) || []).map((s) => s.replace(/^\d+\. /, '').replace(/\[\[BR\]\]\s*📱 /, ' '));
}
const mlbExtra = { specificDeviceModelRequest: true, requestedDeviceModelQuery: mlb.modelQuery, requestedDeviceModelLabel: mlb.modelQuery, requestedDeviceBrand: 'xiaomi',
  phoneMemoryFilterRequest: true, requestedRamGb: [12], requestedStorageGb: [512], memoryFilterLabel: '12GB de RAM e 512GB de armazenamento' };

test('v1.2.936 ("o bot não enviou o realme com 512gb"): pediu a lista + 12/512 + Poco X8 Pro → entra também o Realme 14 5G 12/512', { skip }, () => {
  const list = contextoCom(mlb.products, mlb.conversation, mlbExtra);
  assert.ok(list.includes('14 5G 12GB/512GB'), 'o Realme 14 5G 12/512 tem de estar na lista: ' + list.join(' ; '));
  assert.ok(list.includes('Poco X8 Pro 5G 12GB/512GB'));
  assert.ok(list.indexOf('Poco X8 Pro 5G 12GB/512GB') < list.indexOf('14 5G 12GB/512GB'), 'o modelo citado vem antes');
  assert.ok(!list.includes('Realme C73 8GB/256GB') && !list.includes('Redmi 15 8GB/256GB'), 'outras memórias de outros modelos não entram');
});

test('v1.2.936 / não quebrar: só o modelo + memória (sem pedir a lista) continua só o modelo', { skip }, () => {
  const list = contextoCom(mlb.products, 'Poco X8 Pró 512, 12 ram', { ...mlbExtra, requestedDeviceModelQuery: 'poco x8 pro', requestedDeviceModelLabel: 'Poco X8 Pro' });
  assert.ok(list.length > 0);
  assert.ok(!list.includes('14 5G 12GB/512GB'), list.join(' ; '));
});

// ---------- v1.2.945: linha/família lista a linha toda; "redimi" = redmi; "todos os modelos" continua na família (family-line-list-v1) ----------
const fl = cases.familyLineList;
function buscaContexto(conversation, { salesSearchQuery = '', salesRequestKind = 'busca', recentMessages = [] } = {}) {
  const jid = '5500000000005@s.whatsapp.net';
  const items = fl.products.map(([id, model, brand, ram, storage, price]) => ({ id, model_id: model, model_name: model, name: model + ' Preto', brand,
    status: 'active', stock_quantity: 1, price_retail: price, specs: { ram, storage, color: 'Preto' }, slug: id, images: [] }));
  const input = { conversation, classificacaoMensagem: conversation, remoteJid: jid, intencao: 'vendas_produtos', salesSearchQuery, salesRequestKind,
    salesConversationState: { ativo: false }, recentMessages };
  const store = {};
  const prepared = new Function('$', '$json', '$getWorkflowStaticData', '$execution', '$input', code('Vendas - Preparar Busca'))(
    () => ({ first: () => ({ json: {} }) }), input, () => store, { id: '900005' }, { first: () => ({ json: input }), all: () => [{ json: input }] })[0].json;
  // busca por texto (sem categoria): a API não acha "redimi note" / "modelo do chão" → item vazio, como na execução real
  const products = prepared.productCategoryId ? items : [{}];
  const sources = { 'Vendas - Preparar Busca': prepared, 'Vendas - Buscar Produtos': JSON.parse(JSON.stringify(products)), 'switc Mensagens': input };
  const lookup = (name) => { if (!(name in sources)) throw new Error('sem nó ' + name); const v = Array.isArray(sources[name]) ? sources[name] : [sources[name]];
    return { first: () => ({ json: v[0] }), all: () => v.map((json) => ({ json })), item: { json: v[0] } }; };
  const fees = [{ channel: 'presencial', installments: 12, applied_fee_pct: 11.9 }];
  const r = new Function('$json', '$input', '$', '$getWorkflowStaticData', '$execution', '$runIndex', 'helpers', code('Vendas - Contexto Produtos'))(
    {}, { all: () => fees.map((json) => ({ json })), first: () => ({ json: fees[0] }) }, lookup, () => store, { id: '900005' }, 0, priceCatalogFixture(store, items))[0].json;
  const out = String(r.deterministicCatalogOutput || '');
  return { r, out, list: (out.match(/\d+\. [^\[]+\[\[BR\]\]\s*📱 \d+GB\/\d+GB/g) || []).map((s) => s.replace(/^\d+\. /, '').replace(/\[\[BR\]\]\s*📱 /, ' ')) };
}
const redmiNoteAll = ['Redmi Note 15 4G 6GB/128GB', 'Redmi Note 17 4GB/128GB', 'Redmi Note 17 6GB/128GB', 'Redmi Note 17 8GB/256GB'];
const minsAgo = (m) => new Date(Date.now() - m * 60000).toISOString();

test('v1.2.945 (79169): "Manda os modelos redimi note / E valores" → todos os Redmi Note em estoque com valor à vista, sem atendente', { skip }, () => {
  for (const salesSearchQuery of ['redimi note', 'modelos redimi note', '']) {
    const { r, out, list } = buscaContexto(fl.familyBurst, { salesSearchQuery });
    assert.deepEqual(list, redmiNoteAll, 'busca "' + salesSearchQuery + '": ' + list.join(' ; '));
    assert.equal(r.requiresSpecialistHandoff, false);
    assert.match(out, /à vista no PIX/);
    assert.doesNotMatch(out, /n[aã]o encontrei|n[aã]o consegui confirmar/i);
  }
  const { list } = buscaContexto('manda os redmi note', { salesSearchQuery: 'redmi note' });
  assert.deepEqual(list, redmiNoteAll, 'grafia certa também lista a linha toda');
});

// marca-do-cadastro-v1 (30/12/2026, dono: "tem que fazer pela marca"): Redmi = marca Xiaomi inteira + o filtro.
test('v1.2.945: "manda os redimi 256gb" → toda a marca Xiaomi com 256GB, sem Realme', { skip }, () => {
  const { r, list } = buscaContexto('Manda os redimi 256gb', { salesSearchQuery: 'redimi 256gb' });
  assert.equal(r.requiresSpecialistHandoff, false);
  assert.deepEqual([...list].sort(), ['Poco X8 Pro 5G 8GB/256GB', 'Redmi 15C 4GB/256GB', 'Redmi 17 4G 6GB/256GB', 'Redmi Note 17 8GB/256GB']);
});

test('v1.2.945 (79170): "Mandar todos modelos" logo depois de pedir Redmi Note continua no Redmi Note; sem família antes → lista completa', { skip }, () => {
  const recentMessages = [{ direction: 'inbound', text: 'Manda os modelos redimi note', created_at: minsAgo(9) }, { direction: 'inbound', text: 'E valores', created_at: minsAgo(9) },
    { direction: 'inbound', text: fl.allModels, created_at: minsAgo(0.2) }];
  for (const salesSearchQuery of ['', 'todos modelos']) {
    const { r, list } = buscaContexto(fl.allModels, { salesSearchQuery, salesRequestKind: 'categoria', recentMessages });
    assert.deepEqual(list, redmiNoteAll, 'busca "' + salesSearchQuery + '"');
    assert.equal(r.requiresSpecialistHandoff, false);
  }
  const alone = buscaContexto(fl.allModels, { salesRequestKind: 'categoria' });
  assert.equal(alone.list.length, fl.products.length, alone.list.join(' ; '));
  const old = buscaContexto(fl.allModels, { recentMessages: recentMessages.map((m, i) => (i < 2 ? { ...m, created_at: minsAgo(45) } : m)) });
  assert.equal(old.list.length, fl.products.length, 'pedido de família de 45 min atrás não prende a lista');
});

test('v1.2.945 (79167): "manda o modelo aí do chão… e os valores aí" (termo que não existe) → lista de celulares, sem "não consegui confirmar"', { skip }, () => {
  const { r, list } = buscaContexto(fl.audioBurst, { salesSearchQuery: fl.audioSearch });
  assert.equal(r.requiresSpecialistHandoff, false);
  assert.notEqual(r.salesAvailabilityStatus, 'search_inconclusive');
  assert.equal(list.length, fl.products.length);
});

test('v1.2.945 / não quebrar: modelo com número continua só o modelo; acessório não vira lista de celular', { skip }, () => {
  assert.deepEqual(buscaContexto('quanto ta o redmi note 15?', { salesSearchQuery: 'redmi note 15' }).list, ['Redmi Note 15 4G 6GB/128GB']);
  assert.deepEqual(buscaContexto('quanto ta o redimi note 17 8gb 256gb?', { salesSearchQuery: 'redimi note 17 8gb 256gb' }).list, ['Redmi Note 17 8GB/256GB']);
  assert.deepEqual(buscaContexto('poco x8 pro', { salesSearchQuery: 'poco x8 pro' }).list, ['Poco X8 Pro 5G 8GB/256GB']);
  const capa = buscaContexto('tem capinha e os valores dos modelos?', { salesSearchQuery: 'capinha' });
  assert.equal(capa.r.familyLineRequestV1, undefined);
});

// ---------- v1.2.945: "Vou vender um agora" não é oferta de usado (used-offer-guard-v1) ----------
const rs = cases.resaleNotUsedOffer;
function dividirUsado(conversation, output = rs.output) {
  const recentMessages = [...rs.history.map((text, i) => ({ direction: 'inbound', text, created_at: minsAgo(12 - i) })),
    { direction: 'outbound', text: 'Boa tarde, ' + rs.name + '! Tudo bem? 😊', created_at: minsAgo(11) }, { direction: 'inbound', text: conversation, created_at: minsAgo(0.2) }];
  const nodes = {
    'switc Mensagens': { conversation, messageId: 'FAKE-U-1', remoteJid: '5500000000006@s.whatsapp.net', Instancia: 'mdv', clienteNome: rs.name },
    'Controle Bot - Aplicar Controle': { conversation, recentMessages },
    'Resolver Acao de Conversacao': {}, 'Contato - Resolver': {}, 'Contato - Preparar': {},
  };
  const $ = (name) => ({ first: () => { if (!(name in nodes)) throw new Error('sem nó ' + name); return { json: nodes[name] }; } });
  return new Function('$json', '$', code('Dividir mensagens'))({ output, messageId: 'FAKE-U-1', clienteNome: rs.name }, $).map((i) => i.json.message).join(' | ');
}

test('v1.2.945 (79172): "Vou vender um agora" depois de pedir modelos → sem "não compramos usados"; segue a venda com pergunta curta', { skip }, () => {
  const out = dividirUsado(rs.conversation);
  assert.doesNotMatch(out, /usad|entrada ou troca|n[aã]o compra/i, out);
  assert.match(out, /modelos dispon[ií]veis com os valores/);
  assert.doesNotMatch(dividirUsado('vou revender, tenho cliente'), /usad/i);
  // resposta com outra informação útil: só a frase da política sai
  const mixed = dividirUsado(rs.conversation, 'Entendi, ' + rs.name + '! O Mercado do Vale não compra celulares usados. O Redmi Note 17 8GB/256GB sai por R$ 1.659,00 à vista no PIX.');
  assert.doesNotMatch(mixed, /usad/i);
  assert.match(mixed, /Redmi Note 17 8GB\/256GB sai por R\$ 1\.659,00/);
});

test('v1.2.945 / não quebrar: oferta clara de aparelho do cliente (vender o meu, troca, entrada, usado) continua recebendo a política', { skip }, () => {
  for (const offer of rs.realOffers) assert.match(dividirUsado(offer), /n[aã]o compra celulares usados/, offer);
  const agent = wf().nodes.find((n) => n.name === 'Agente Geral - Atendimento').parameters.options.systemMessage;
  assert.match(agent, /used-offer-guard-v1: .*Vou vender um agora/);
});

// ---------- v1.2.945: uma conversa por vez — lista em andamento + pergunta nova não se intercalam (one-conversation-at-a-time-v1) ----------
const oc = cases.oneConversationAtATime;
const ocPlan = () => oc.plan.map(([messageType, message, mediaKind], i) => ({ messageType, message, caption: message, mediaKind: mediaKind || 'image',
  messageIndex: i + 1, totalMessages: oc.plan.length, remoteJid: oc.remoteJid, inboundWaMessageId: oc.listId, catalogDeliveryCandidateV1: true }));
function aplicarAtual(item, rows, plan = ocPlan()) {
  const nodes = { 'Loop - Enviar mensagens em ordem': [item], 'Dividir mensagens': plan, 'switc Mensagens': [{ remoteJid: oc.remoteJid }] };
  const $ = (name) => ({ first: () => { if (!nodes[name]) throw new Error('sem nó ' + name); return { json: nodes[name][0] }; },
    all: () => (nodes[name] || []).map((json) => ({ json })), isExecuted: Boolean(nodes[name]) });
  const check = { rows };
  return new Function('$', '$json', '$getWorkflowStaticData', '$execution', '$input', code('Controle Bot - Aplicar mensagem atual'))(
    $, check, () => ({}), { id: '1' }, { first: () => ({ json: check }), all: () => [{ json: check }] });
}
const ocRows = (newText, { lastSource = 'Controle Bot - Registrar Saida', lastAgoS = 8 } = {}) => [
  { direction: 'inbound', wa_message_id: oc.listId, message_text: oc.listRequest, source_node: 'Controle Bot - Registrar Entrada', created_at: minsAgo(3) },
  { direction: 'outbound', wa_message_id: null, message_text: oc.plan[2][1], source_node: 'Controle Bot - Registrar Saida', created_at: minsAgo(1) },
  { direction: 'inbound', wa_message_id: oc.questionId, message_text: newText, source_node: 'Controle Bot - Registrar Entrada', created_at: minsAgo(0.5) },
  { direction: 'outbound', wa_message_id: null, message_text: oc.plan[3][1], source_node: lastSource, created_at: new Date(Date.now() - lastAgoS * 1000).toISOString() },
];

test('v1.2.945 (79177 + finish-then-answer-v1/79183): pergunta nova no meio da lista → o envio em andamento termina inteiro (lista, indicação, foto e vídeo); "cancela" interrompe', { skip }, () => {
  const sent = (newText) => ocPlan().slice(4).filter((item) => aplicarAtual(item, ocRows(newText)).length).map((item) => item.message.slice(0, 12));
  for (const t of [oc.question, 'É o iPhone só me interessa, o de 256 gigas, tá por quanto?', '?', 'Por favor', 'cadê', 'e as fotos?']) assert.equal(sent(t).length, 4, t);
  assert.deepEqual(sent('cancela, não quero mais'), []);
});

test('v1.2.945 (79178): a resposta da pergunta espera o envio da lista acabar (marcador do Registrar Saida); sem envio em andamento responde na hora', { skip }, () => {
  const mine = { messageType: 'text', message: 'Sim! Temos financiamento pela PayJoy.', messageIndex: 1, totalMessages: 2, remoteJid: oc.remoteJid, inboundWaMessageId: oc.questionId };
  const plan = [mine, { ...mine, messageIndex: 2 }];
  const realSet = global.setTimeout; let waited = 0;
  global.setTimeout = (fn, ms) => { waited = ms; fn(); return 0; };
  try {
    const held = aplicarAtual(mine, ocRows(oc.question, { lastSource: 'Controle Bot - Registrar Saida [resto 4 lista 1]' }), plan);
    assert.ok(held && typeof held.then === 'function', 'espera');
    // a outra execução termina tudo o que falta (4 peças): 4 × 14 s + 4 s − 8 s ≈ 52 s, em 2 fatias (hold-in-slices-v1: até 40 s por nó Code)
    assert.equal(waited, 40000, '1ª fatia');
    let heldItems; held.then((v) => { heldItems = v; });
    return Promise.resolve().then(() => {
      assert.ok(heldItems[0].json.holdLeftMsV1 > 10000 && heldItems[0].json.holdLeftMsV1 <= 13000, 'sobra ' + heldItems[0].json.holdLeftMsV1);
      waited = 0;
      ocRest(heldItems);
      assert.equal(waited, heldItems[0].json.holdLeftMsV1, '2ª fatia no Restaurar Saida');
      ocAfterHold();
    }).finally(() => { global.setTimeout = realSet; });
    function ocAfterHold() {
    waited = 0;
    waited = 0;
    assert.ok(Array.isArray(aplicarAtual(mine, ocRows(oc.question), plan)), 'saída sem marcador: não espera');
    assert.ok(Array.isArray(aplicarAtual(mine, ocRows(oc.question, { lastSource: 'Controle Bot - Registrar Saida [resto 4 lista 1]', lastAgoS: 60 }), plan)), 'envio parado: não espera');
    assert.ok(Array.isArray(aplicarAtual({ ...mine, messageIndex: 2 }, ocRows(oc.question, { lastSource: 'Controle Bot - Registrar Saida [resto 4 lista 1]' }), plan)), 'só a 1ª mensagem espera');
    assert.equal(waited, 0);
    }
  } catch (error) { global.setTimeout = realSet; throw error; }
});

// ---------- v1.2.949: espera em fatias < 60 s do task runner; saudação repetida não derruba a resposta; "não precisa" para a lista (hold-in-slices-v1) ----------
function ocRest(items) {
  const nodes = { 'Loop - Enviar mensagens em ordem': items.map((i) => i.json), 'Controle Bot - Aplicar mensagem atual': items.map((i) => i.json) };
  const $ = (name) => ({ first: () => ({ json: nodes[name][0] }), all: () => nodes[name].map((json) => ({ json })) });
  return new Function('$', '$json', code('Controle Bot - Restaurar Saida'))($, {});
}

test('v1.2.949 (79229/79220): nenhuma espera passa de 40 s por nó Code (o task runner mata em 60 s), mesmo com muita coisa faltando', { skip }, () => {
  const mine = { messageType: 'text', message: 'No momento não temos o iPhone 11.', messageIndex: 1, totalMessages: 2, remoteJid: oc.remoteJid, inboundWaMessageId: oc.questionId };
  const realSet = global.setTimeout; const waits = [];
  global.setTimeout = (fn, ms) => { waits.push(ms); fn(); return 0; };
  try {
    let items;
    aplicarAtual(mine, ocRows('Tem iPhone 11', { lastSource: 'Controle Bot - Registrar Saida [resto 12 lista 9]', lastAgoS: 2 }), [mine, { ...mine, messageIndex: 2 }]).then((v) => { items = v; });
    return Promise.resolve().then(() => {
      ocRest(items);
      assert.deepEqual(waits, [40000, 40000], 'duas fatias de 40 s (máximo 80 s), depois responde');
      assert.ok(waits.every((ms) => ms < 60000));
    }).finally(() => { global.setTimeout = realSet; });
  } catch (error) { global.setTimeout = realSet; throw error; }
});

test('v1.2.949: Restaurar Saida sem espera pendente devolve na hora (caminho normal)', { skip }, () => {
  const items = [{ json: { message: 'oi', messageIndex: 1 } }];
  const out = ocRest(items);
  assert.ok(Array.isArray(out));
  assert.equal(out.length, 1);
});

test('v1.2.949 (79229): saudação da 1ª peça já enviada pela outra execução não derruba a resposta (o laço de envio pararia)', { skip }, () => {
  const greet = 'Bom dia, Fulana! Tudo bem? 😊'; // 25+ letras: entra no recent-dup-v2
  const rows = [...ocRows('Tem iPhone 11'), { direction: 'outbound', wa_message_id: null, message_text: greet, source_node: 'Controle Bot - Registrar Saida', created_at: minsAgo(0.5) }];
  rows.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const first = { messageType: 'text', message: greet, messageIndex: 1, totalMessages: 3, remoteJid: oc.remoteJid, inboundWaMessageId: oc.questionId };
  // focus-context-v1: a saudação repetida só passa se ainda há peça para sair (a 2ª peça, a resposta, ainda não saiu)
  const out = aplicarAtual(first, rows.map((r) => ({ ...r, source_node: 'Controle Bot - Registrar Saida' })), [first, { ...first, message: 'No momento não temos o iPhone 11 em estoque 😕', messageIndex: 2 }]);
  assert.equal((Array.isArray(out) ? out : []).length, 1);
  // texto longo repetido no meio continua sendo descartado (burst-dedupe-v1)
  const middle = { ...first, message: oc.plan[3][1], messageIndex: 2 };
  const rows2 = [...rows, { direction: 'outbound', wa_message_id: null, message_text: oc.plan[3][1].replace(/\[\[BR\]\]/g, '\n'), source_node: 'Controle Bot - Registrar Saida', created_at: minsAgo(0.2) }];
  assert.deepEqual(aplicarAtual(middle, rows2, [first, middle]), []);
});

test('v1.2.949 (03/12 06:43): "Ah sim, não precisa, obrigada!" no meio da lista para o envio; "não precisa de entrada?" não para', { skip }, () => {
  const sent = (newText) => ocPlan().slice(4).filter((item) => aplicarAtual(item, ocRows(newText)).length).length;
  assert.equal(sent('Ah sim, não precisa, obrigada!'), 0);
  assert.equal(sent('pode parar'), 0);
  assert.equal(sent('não precisa de entrada?'), 4);
});

test('v1.2.945: Registrar Saida grava quanto falta do envio ("[resto N lista L]") sem mudar o começo do source_node', { skip }, () => {
  const node = wf().nodes.find((n) => n.name === 'Controle Bot - Registrar Saida');
  const expr = node.parameters.bodyParameters.parameters.find((p) => p.name === 'sourceNode').value.replace(/^=\{\{/, '').replace(/\}\}$/, '');
  const plan = ocPlan();
  const run = (json, executed = true) => new Function('$', '$json', 'return (' + expr + ');')(() => ({ isExecuted: executed, all: () => plan.map((j) => ({ json: j })) }), json);
  assert.equal(run({ messageIndex: 2 }), 'Controle Bot - Registrar Saida [resto 6 lista 3]');
  assert.equal(run({ messageIndex: 5 }), 'Controle Bot - Registrar Saida [resto 3 lista 0]');
  assert.equal(run({ messageIndex: 8 }), 'Controle Bot - Registrar Saida');
  assert.equal(run({}, false), 'Controle Bot - Registrar Saida');
  assert.doesNotMatch(run({ messageIndex: 2 }), /handoff|admin|manual|atendente|human/i, 'não vira "equipe" no monitor');
});

// ---------- v1.2.945: modelo que não temos pedido de novo → "não temos", sem a lista de novo (finish-then-answer-v1, 79184) ----------
test('v1.2.945 (79184): "É o iPhone só me interessa, o de 256 gigas" logo depois da lista "não encontrei" → resposta curta, sem lista', { skip }, () => {
  const ask = 'É o iPhone só me interessa, o de 256 gigas, tá por quanto?';
  const first = buscaContexto('Boa tarde, é iPhone 15 normal, lacrado. Você tem? Tá por quanto? O 256 gigas.', { salesSearchQuery: 'iphone 15 256gb' });
  assert.match(first.out, /^Nao encontrei esse modelo no estoque atual/, '1ª vez: não temos + lista');
  const recentMessages = [{ direction: 'outbound', text: 'Nao encontrei esse modelo no estoque atual. Vou te encaminhar o que temos hoje em estoque:', created_at: minsAgo(3) },
    { direction: 'inbound', text: ask, created_at: minsAgo(0.3) }];
  const again = buscaContexto(ask, { salesSearchQuery: 'iphone 15 256gb', recentMessages });
  assert.equal(again.out, 'No momento não temos o iPhone 15 em estoque 😕[[BR]]Os celulares disponíveis hoje são os da lista que te mandei acima. Quer que eu te indique algum deles? 😊');
  const old = buscaContexto(ask, { salesSearchQuery: 'iphone 15 256gb', recentMessages: recentMessages.map((r) => ({ ...r, created_at: minsAgo(45) })) });
  assert.match(old.out, /^Nao encontrei esse modelo/, 'lista de 45 min atrás: manda de novo');
});

// ---------- v1.2.951: variante pedida (Pro/Plus/Max…) não vira o modelo comum (model-variant-v1) ----------
const mv = cases.modelVariant;
const mvItems = (stockOverride = {}) => mv.products.map(([id, model, brand, ram, storage, price, stock]) => ({ id, model_id: model, model_name: model, name: model + ' Roxo', brand,
  status: 'active', stock_quantity: id in stockOverride ? stockOverride[id] : stock, price_retail: price, specs: { ram, storage, color: 'Roxo' }, slug: id, images: [] }));
const mvJid = '5500000000008@s.whatsapp.net';
// API de produtos do teste: in_ids = reconferência de preço (fixture padrão); search = busca do catálogo (soldout-wording-v1)
const mvHelpers = (store, items, catalog) => { const base = priceCatalogFixture(store, items); return { async httpRequest(o) {
  const url = new URL(o.url); const q = url.searchParams.get('search');
  if (q !== null) { if (!catalog) throw new Error('sem catálogo no teste'); return catalog.filter((r) => r.name.toLowerCase().includes(q.toLowerCase())); }
  return base.httpRequest(o); } }; };
function mvContexto(items, base, store = {}) {
  const sources = { 'Vendas - Preparar Busca': base, 'Vendas - Buscar Produtos': JSON.parse(JSON.stringify(items)), 'switc Mensagens': base };
  const lookup = (name) => { if (!(name in sources)) throw new Error('sem nó ' + name); const v = Array.isArray(sources[name]) ? sources[name] : [sources[name]];
    return { first: () => ({ json: v[0] }), all: () => v.map((json) => ({ json })), item: { json: v[0] } }; };
  const fees = [{ channel: 'presencial', installments: 12, applied_fee_pct: 11.9 }];
  return new Function('$json', '$input', '$', '$getWorkflowStaticData', '$execution', '$runIndex', 'helpers', code('Vendas - Contexto Produtos'))(
    {}, { all: () => fees.map((json) => ({ json })), first: () => ({ json: fees[0] }) }, lookup, () => store, { id: '900008' }, 0, priceCatalogFixture(store, items))[0].json;
}
async function mvPergunta(conversation, salesSearchQuery, { catalog = null } = {}) {
  const items = mvItems(); const store = {};
  mvContexto(items, { conversation: 'quero ver a lista de celulares', productSearchOriginalText: 'lista de celulares', productCategoryId: '8b7c4852-c195-4527-8fd7-c3cc2debda42',
    productSearchKind: 'categoria', productSearchTerm: 'smartphones', remoteJid: mvJid, conversationAction: 'listar_catalogo' }, store);
  const parsed = { remoteJid: mvJid, conversation, intencao: 'vendas_produtos', salesFlowAction: 'pergunta_sobre_item', salesSearchQuery, salesRequestKind: 'busca' };
  const $ = () => ({ first: () => ({ json: parsed }), all: () => [{ json: parsed }], item: { json: parsed }, isExecuted: true });
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const out = await new AsyncFunction('$input', '$', '$json', '$getWorkflowStaticData', '$runIndex', 'helpers', '$items', '$node', '$workflow', code('Vendas - Verificar Pos Lista'))(
    { all: () => [{ json: parsed }], first: () => ({ json: parsed }), item: { json: parsed } }, $, parsed, () => store, 0, mvHelpers(store, items, catalog), () => [{ json: parsed }], {}, { id: 'x' });
  return String(out?.[0]?.json?.output || '');
}

test('v1.2.951 (79214): "C85 é o pro?" com só o C85 5G na lista → diz que não temos o C85 Pro e mostra o C85 5G, sem "Temos sim"', { skip }, async () => {
  const out = await mvPergunta(mv.question, mv.questionSearch);
  assert.doesNotMatch(out, /Temos sim/);
  assert.match(out, /^No momento não temos o C85 Pro 😕\[\[BR\]\]O que temos é:/, 'sem catálogo para conferir: "não temos"');
  assert.match(out, /C85 5G — 8GB\/256GB\[\[BR\]\]💰 R\$\s1\.829,00 à vista no PIX/);
  // não quebrar: sem variante (ou "pro" = "para o") continua "Temos sim"
  for (const q of ['tem o C85?', 'C85 é bom pro jogo?']) assert.match(await mvPergunta(q, mv.questionSearch), /^Temos sim/, q);
});

test('v1.2.951 (79251): busca "Realme C85 Pro" (o "Sim" para a versão Pro) → avisa que o Pro está esgotado antes do orçamento do C85 5G; com o Pro em estoque, só o Pro', { skip }, () => {
  const base = { conversation: 'Sim', productSearchOriginalText: 'Sim', productCategoryId: '8b7c4852-c195-4527-8fd7-c3cc2debda42', productSearchKind: 'busca', productSearchTerm: 'smartphones',
    remoteJid: mvJid, requestedDeviceBrand: 'realme', specificDeviceModelRequest: true, requestedDeviceModelQuery: mv.proSearch, requestedDeviceModelLabel: mv.proSearch };
  const out = String(mvContexto(mvItems(), base).deterministicCatalogOutput);
  assert.match(out, /^O Realme C85 Pro está esgotado no momento 😕 O que temos é o C85 5G:\[\[MSG\]\]/);
  assert.match(out, /1\. C85 5G/);
  const inStock = String(mvContexto(mvItems({ 'fx-c85p-8-256': 1 }), base).deterministicCatalogOutput);
  assert.doesNotMatch(inStock, /esgotado|não temos/);
  assert.match(inStock, /C85 Pr[oó]/);
  assert.doesNotMatch(inStock, /C85 5G/);
  // sem variante pedida: igual antes, sem aviso
  const plain = String(mvContexto(mvItems(), { ...base, requestedDeviceModelQuery: 'realme c85', requestedDeviceModelLabel: 'realme c85' }).deterministicCatalogOutput);
  assert.doesNotMatch(plain, /esgotado|não temos/);
});

// ---------- v1.2.952: esgotado em todas as variações → só "está esgotado", sem cor/memória/preço dele (soldout-wording-v1) ----------
const mvCatalog = (proStock) => [{ name: 'C85 5G', stock_quantity: 2 }, ...(proStock === null ? [] : [{ name: 'C85 Pró', stock_quantity: proStock }]),
  { name: 'Capa de Silicone para Realme C85 Pró', stock_quantity: 3 }];
test('v1.2.952 (79214 + regra 03/12 13:04): "C85 é o pro?" com o Pró só com estoque 0 → "O C85 Pro está esgotado no momento", sem preço/memória/cor dele', { skip }, async () => {
  const out = await mvPergunta(mv.question, mv.questionSearch, { catalog: mvCatalog(0) });
  assert.match(out, /^O C85 Pro está esgotado no momento 😕\[\[BR\]\]O que temos é:/);
  assert.equal(out.split('[[BR]]')[0], 'O C85 Pro está esgotado no momento 😕', 'só o nome do esgotado, sem memória/cor/preço');
  assert.doesNotMatch(out, /1\.999|Pr[oó] — /, 'nada do esgotado além do nome');
  assert.match(await mvPergunta(mv.question, mv.questionSearch, { catalog: mvCatalog(null) }), /^No momento não temos o C85 Pro 😕/, 'nem existe: "não temos"');
  assert.match(await mvPergunta(mv.question, mv.questionSearch, { catalog: mvCatalog(1) }), /^Na lista que te mandei não tem o C85 Pro\. O que tem nela é:/, 'tem estoque mas não estava na lista: não diz que acabou');
});

test('v1.2.952: modelo esgotado pedido de novo (resposta curta) → "O iPhone 15 está esgotado no momento", sem a memória; sem cadastro → "não temos o iPhone 15"', { skip }, () => {
  const ask = 'É o iPhone só me interessa, o de 256 gigas, tá por quanto?';
  const recentMessages = [{ direction: 'outbound', text: 'Nao encontrei esse modelo no estoque atual. Vou te encaminhar o que temos hoje em estoque:', created_at: minsAgo(3) }];
  const base = { conversation: ask, productSearchOriginalText: ask, productCategoryId: '8b7c4852-c195-4527-8fd7-c3cc2debda42', productSearchKind: 'busca', productSearchTerm: 'smartphones',
    remoteJid: mvJid, requestedDeviceBrand: 'iphone', specificDeviceModelRequest: true, requestedDeviceModelQuery: 'iphone 15 256gb', requestedDeviceModelLabel: 'iphone 15 256gb',
    requestedStorageGb: [256], recentMessages };
  const iphone = { id: 'fx-ip15-256', model_id: 'iPhone 15', model_name: 'iPhone 15', name: 'iPhone 15 Preto', brand: 'Apple', status: 'active', stock_quantity: 0, price_retail: 499900,
    specs: { ram: '6GB', storage: '256GB', color: 'Preto' }, slug: 'fx-ip15-256', images: [] };
  const sold = String(mvContexto([...mvItems(), iphone], base).deterministicCatalogOutput);
  assert.equal(sold, 'O iPhone 15 está esgotado no momento 😕[[BR]]Os celulares disponíveis hoje são os da lista que te mandei acima. Quer que eu te indique algum deles? 😊');
  assert.doesNotMatch(sold, /256|4\.999|Preto/);
  assert.match(String(mvContexto(mvItems(), base).deterministicCatalogOutput), /^No momento não temos o iPhone 15 em estoque 😕/);
});

// ---------- v1.2.952: uma ideia por linha em toda resposta (short-lines-v1) ----------
const twoSentencesInLine = (text) => String(text).split('\n').filter((line) => !/^\s*(?:📱|💰|💳|🎨|🏷️|⭐|📅|📲|✨|━|📍)/u.test(line))
  .filter((line) => /[.!?…]["”)]?(?:\s*\p{Extended_Pictographic})*\s+\p{Lu}/u.test(line));
test('v1.2.952 (79178): resposta em parágrafo (texto fixo da PayJoy ou da IA) sai com uma frase por linha', { skip: skipPayjoyFora }, () => {
  const payjoy = 'Sim! Temos financiamento de celulares pela PayJoy, com parcelas pagas por boleto ou Pix. 😊 A aprovação e as condições dependem da análise de crédito da PayJoy. Você faz a análise diretamente com a PayJoy pelo link abaixo: 👇';
  const out = dividirUsado('tem boleto?', payjoy);
  assert.deepEqual(twoSentencesInLine(out), [], 'parágrafo com 2+ frases numa linha: ' + out);
  assert.match(out, /A aprovação e as condições dependem da análise de crédito da PayJoy\.\nVocê faz a análise/);
  // reprova de propósito: o mesmo texto sem o passo do Dividir tem frases emendadas
  assert.ok(twoSentencesInLine(payjoy).length > 0);
});

test('v1.2.952 / não quebrar: orçamento, números, links, abreviações e saudação curta ficam iguais', { skip }, () => {
  const quote = '📱 C85 5G — 8GB/256GB[[BR]]💰 R$ 1.829,00 à vista no PIX[[BR]]💳 Cartão: 12x de R$ 170,55 (R$ 2.046,65)[[BR]]🎨 Cores: Roxo e Verde';
  assert.match(dividirUsado('quanto custa?', quote), /📱 C85 5G — 8GB\/256GB\n💰 R\$ 1\.829,00 à vista no PIX\n💳 Cartão: 12x de R\$ 170,55 \(R\$ 2\.046,65\)\n🎨 Cores: Roxo e Verde/);
  const addr = 'Fica na Av. Brasil, 5, perto do Sr. João, com bateria de 6.000 mAh no estoque e acesso pelo site https://exemplo.com/a.b?c=D.';
  assert.ok(dividirUsado('onde?', addr).includes(addr), 'abreviação, número e link não quebram');
  assert.match(dividirUsado('pode ser no cartão?', 'Pode sim, Ana! Na maquininha. 😊'), /Pode sim, Ana! Na maquininha\. 😊/, 'linha curta não quebra');
});

test('v1.2.952: prompt do Agente Geral e do Especialista de Vendas pede uma ideia por linha com [[BR]]', { skip }, () => {
  for (const name of ['Agente Geral - Atendimento', 'Especialista - Vendas'])
    assert.match(wf().nodes.find((n) => n.name === name).parameters.options.systemMessage, /short-lines-v1.*Uma ideia por linha.*\[\[BR\]\]/s, name);
});

// ---------- v1.2.953: produto em foco, versão global/Anatel, pergunta repetida e saudação dupla (focus-context-v1, conversa 87 8838-5169) ----------
const fcJid = '5500000000009@s.whatsapp.net';
const fcRow = (extra = {}) => ({ id: 'fx-px8p-12-512', name: 'Poco X8 Pro 5G', brand: 'Xiaomi', status: 'active', stock_quantity: 1, warranty_type: 'brand',
  category_id: 'cat-smart', specs: { ram: '12GB', storage: '512GB', version: 'Global' }, ...extra });
const fcCatalog = (row) => [row, { ...row, id: 'fx-px8p-8-256', stock_quantity: 1, specs: { ...row.specs, ram: '8GB', storage: '256GB' } }];
const fcHistory = () => [
  { direction: 'outbound', text: '📱 Celulares com 12GB de RAM e 512GB de armazenamento\n📅 Data: 03/12/2026\n1. Poco X8 Pro 5G\n   📱 12GB/512GB\n      💰 R$ 2.860,00 à vista no PIX', created_at: minsAgo(6) },
  { direction: 'outbound', text: 'Ficha técnica • Poco X8 Pro 5G', created_at: minsAgo(5.5) }];
async function fcPos(conversation, { catalog = fcCatalog(fcRow()), recentMessages = fcHistory() } = {}) {
  const parsed = { remoteJid: fcJid, conversation, intencao: 'vendas_produtos', salesFlowAction: 'pergunta_sobre_item', salesSearchQuery: '', salesRequestKind: 'busca',
    recentMessages: [...recentMessages, { direction: 'inbound', text: conversation, created_at: minsAgo(0.2) }] };
  const $ = () => ({ first: () => ({ json: parsed }), all: () => [{ json: parsed }], item: { json: parsed }, isExecuted: true });
  const reply = (body, statusCode = 200) => ({ statusCode, body });
  const helpers = { async httpRequest(o) {
    const url = new URL(o.url); let body;
    if (url.pathname === '/products' && url.searchParams.get('search') !== null) body = catalog.filter((r) => r.name.toLowerCase().includes(url.searchParams.get('search').toLowerCase()));
    else if (url.pathname.startsWith('/products/')) { body = catalog.find((r) => r.id === decodeURIComponent(url.pathname.slice(10))); if (!body) return o.returnFullResponse ? reply(null, 404) : null; }
    else if (url.pathname === '/brands') body = [{ id: 'b-xiaomi', name: 'Xiaomi', warranty_days: 90 }];
    else if (url.pathname === '/categories') body = [];
    else throw new Error('URL inesperada no teste: ' + o.url);
    return o.returnFullResponse ? reply(body) : body; } };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const out = await new AsyncFunction('$input', '$', '$json', '$getWorkflowStaticData', '$runIndex', 'helpers', '$items', '$node', '$workflow', 'fetch', code('Vendas - Verificar Pos Lista'))(
    { all: () => [{ json: parsed }], first: () => ({ json: parsed }), item: { json: parsed } }, $, parsed, () => ({}), 0, helpers, () => [{ json: parsed }], {}, { id: 'x' }, undefined);
  return String(out?.[0]?.json?.output || '').replace(/^(?:Bom dia|Boa tarde|Boa noite)[^\[]*\[\[MSG\]\]/, '');
}

test('v1.2.953 (79282/79283): "Esse modelo é versão global? / Tem um ano de garantia?" → versão pelo cadastro + garantia do produto em foco, sem pedir marca e modelo', { skip }, async () => {
  const out = await fcPos('Esse modelo é versão global ou não ??\nTem um ano de garantia??');
  assert.equal(out, 'Sim, o Poco X8 Pro 5G 12/512 é versão Global ✅[[BR]][[BR]]O Poco X8 Pro 5G tem 90 dias de garantia pela loja. 😊');
  assert.match(await fcPos('O moldelo é esse, qual a garantia?'), /^O Poco X8 Pro 5G tem 90 dias de garantia pela loja/);
  assert.doesNotMatch(out, /marca e o modelo/);
});

test('v1.2.953 (regra do dono 14:27): "é homologado pela Anatel?" → sim, todos os nossos celulares; versão sem cadastro → confirma com a equipe; sem produto → pergunta qual', { skip }, async () => {
  assert.equal(await fcPos('É homologado pela Anatel?'), 'Sim, todos os nossos celulares são homologados pela Anatel ✅');
  assert.equal(await fcPos('A versão desse celular é global??\nHomologados pela Anatel'), 'Sim, o Poco X8 Pro 5G 12/512 é versão Global ✅[[BR]]Sim, todos os nossos celulares são homologados pela Anatel ✅');
  const noVersion = fcRow({ specs: { ram: '12GB', storage: '512GB' } });
  assert.match(await fcPos('é versão global?', { catalog: fcCatalog(noVersion) }), /^Vou confirmar a versão do Poco X8 Pro 5G 12\/512 com a equipe/);
  assert.match(await fcPos('é versão global?', { recentMessages: [] }), /^De qual aparelho você está falando\?/);
});

test('v1.2.953 (79284): "Amigo o cel é esse" sem memória → herda a memória do produto em foco (só a versão enviada)', { skip }, () => {
  const recentMessages = [{ direction: 'outbound', text: '📱 Celulares com 8GB de RAM e 256GB de armazenamento\n1. Redmi Note 17\n   📱 8GB/256GB', created_at: minsAgo(6) },
    { direction: 'outbound', text: 'Ficha técnica • Redmi Note 17', created_at: minsAgo(5) }];
  assert.deepEqual(buscaContexto('Amigo o cel é esse a marca e o modelo', { salesSearchQuery: 'Redmi Note 17', recentMessages }).list, ['Redmi Note 17 8GB/256GB']);
  assert.equal(buscaContexto('quanto ta o redmi note 17?', { salesSearchQuery: 'Redmi Note 17', recentMessages }).list.length, 3, 'sem "esse": todas as versões, como antes');
});

test('v1.2.953 (79292): pergunta repetida depois da nossa resposta igual → responde de novo; resposta igual que outra execução deu depois da pergunta → não repete', { skip }, () => {
  const answer = 'O Poco X8 Pro 5G tem 90 dias de garantia pela loja. 😊';
  const mine = { messageType: 'text', message: answer, messageIndex: 1, totalMessages: 1, remoteJid: oc.remoteJid, inboundWaMessageId: oc.questionId };
  const row = (direction, text, m, id) => ({ direction, wa_message_id: id || null, message_text: text, source_node: 'Controle Bot - Registrar Saida', created_at: minsAgo(m) });
  const again = [row('inbound', 'Quero saber quanto tempo de garantia', 3, 'FAKE-G-1'), row('outbound', answer, 2.5), row('inbound', 'Só isso que quero saber, por favor', 1, oc.questionId)];
  assert.equal(aplicarAtual(mine, again, [mine]).length, 1);
  const sameBurst = [row('inbound', 'Quero saber quanto tempo de garantia', 1, oc.questionId), row('outbound', answer, 0.5)];
  assert.equal(aplicarAtual(mine, sameBurst, [mine]).length, 0);
});

test('v1.2.953 (79273): saudação repetida da 1ª peça com o resto já entregue → não sai (sem saudação dupla)', { skip }, () => {
  const greet = 'Boa tarde, Fulana! Tudo bem? 😊';
  const part = oc.plan[2][1];
  const first = { messageType: 'text', message: greet, messageIndex: 1, totalMessages: 2, remoteJid: oc.remoteJid, inboundWaMessageId: oc.questionId };
  const second = { ...first, message: part, messageIndex: 2 };
  const row = (direction, text, m, id) => ({ direction, wa_message_id: id || null, message_text: text, source_node: 'Controle Bot - Registrar Saida', created_at: minsAgo(m) });
  const rows = [row('inbound', 'A versão desse celular é global??', 2, oc.questionId), row('outbound', greet, 1.5), row('outbound', part.replace(/\[\[BR\]\]/g, '\n'), 1)];
  assert.equal(aplicarAtual(first, rows, [first, second]).length, 0);
});

test('v1.2.953 (79275): "Tarde" / "Boa" logo depois da nossa saudação → não ganha outra saudação', { skip }, () => {
  assert.equal(dividirUsado('Tarde\nBoa', 'Boa tarde, Ana! 😊 Como posso ajudar?'), '');
  assert.equal(dividirUsado('boa tarde', 'Boa tarde, Ana! 😊 Como posso ajudar?'), '');
});

// ---------- v1.2.954: teto de preço sem nada disponível na faixa → os mais em conta, nunca atendente (budget-cheapest-v1, 79341) ----------
const bcItem = (id, model, price, stock) => ({ id, model_id: model, model_name: model, name: model + ' Preto', brand: /poco|redmi/i.test(model) ? 'Xiaomi' : 'Realme',
  status: 'active', stock_quantity: stock, price_retail: price, specs: { ram: '4GB', storage: '128GB', color: 'Preto' }, slug: id, images: [] });
const bcBase = (maxPriceCents) => ({ conversation: 'Quero receber a lista atualizada de celulares.\nBoa noite\nTem célula até 750 reais', productSearchOriginalText: 'Tem célula até 750 reais',
  productCategoryId: '8b7c4852-c195-4527-8fd7-c3cc2debda42', productSearchKind: 'categoria', productSearchTerm: 'smartphones', remoteJid: mvJid, maxPriceCents,
  salesFilters: { maxPriceCents } });
const bcList = (out) => (String(out).match(/\d+\. [^\[]+\[\[BR\]\]\s*📱 \d+GB\/\d+GB\[\[BR\]\]\s*💰 R\$\s[\d.,]+/g) || []).map((s) => s.replace(/\[\[BR\]\]\s*/g, ' '));

test('v1.2.954 (79341): "Tem célula até 750 reais" com cadastros até R$ 750 só sem estoque → avisa e mostra os 3 mais em conta, sem atendente', { skip }, () => {
  const items = [bcItem('fx-old-700', 'Celular Antigo', 70000, 0), bcItem('fx-c71', 'Poco C71', 90100, 2), bcItem('fx-a4', 'Redmi A4 5G', 101400, 1),
    bcItem('fx-c81', 'Poco C81 Pro', 96000, 1), bcItem('fx-c73', 'Realme C73', 138900, 3)];
  const r = mvContexto(items, bcBase(75000));
  assert.equal(r.requiresSpecialistHandoff, false);
  assert.notEqual(r.salesAvailabilityStatus, 'search_inconclusive');
  const out = String(r.deterministicCatalogOutput);
  assert.match(out, /^Até R\$ 750 não temos celular disponível no momento 😕\[\[BR\]\]As opções mais em conta que temos são:\[\[MSG\]\]/);
  const list = bcList(out);
  assert.equal(list.length, 3, list.join(' ; '));
  assert.match(list[0], /Poco C71 .*R\$\s901,00/);
  assert.match(list[1], /Poco C81 Pro .*R\$\s960,00/);
  assert.match(list[2], /Redmi A4 5G .*R\$\s1\.014,00/);
  assert.doesNotMatch(out, /Celular Antigo|Realme C73/);
  assert.match(out, /💳 Cartão: 12x/);
});

test('v1.2.954 / não quebrar: com celular disponível na faixa, lista só os da faixa e sem aviso', { skip }, () => {
  const items = [bcItem('fx-old-700', 'Celular Antigo', 70000, 1), bcItem('fx-c71', 'Poco C71', 90100, 2), bcItem('fx-c73', 'Realme C73', 138900, 3)];
  const out = String(mvContexto(items, bcBase(75000)).deterministicCatalogOutput);
  assert.doesNotMatch(out, /não temos celular disponível/);
  assert.deepEqual(bcList(out).map((s) => s.replace(/^\d+\. /, '').split(' ')[0] + ' ' + s.replace(/^\d+\. /, '').split(' ')[1]), ['Celular Antigo']);
});

// ---------- v1.2.960: "A17 Pro Max" (Hotwav) → o equivalente nosso, Oukitel C17 Plus (model-alias-v1, regra do dono 04/12) ----------
function maBusca(conversation, salesSearchQuery, c17Stock = 2) {
  const items = [['fx-c17p', 'C17 Plus', 'Oukitel', '6GB', '256GB', 130000, c17Stock], ['fx-a5', 'Redmi A5', 'Xiaomi', '4GB', '128GB', 116000, 2], ['fx-c73', 'Realme C73', 'Realme', '8GB', '256GB', 138900, 3]]
    .map(([id, model, brand, ram, storage, price, stock]) => ({ id, model_id: model, model_name: model, name: model, brand, category_id: '8b7c4852-c195-4527-8fd7-c3cc2debda42',
      status: 'active', stock_quantity: stock, price_retail: price, specs: { ram, storage, color: 'Preto' }, slug: id, images: [] }));
  const input = { conversation, classificacaoMensagem: conversation, remoteJid: mvJid, intencao: 'vendas_produtos', salesSearchQuery, salesRequestKind: 'busca', salesConversationState: { ativo: false } };
  const prepared = new Function('$', '$json', '$getWorkflowStaticData', '$execution', '$input', code('Vendas - Preparar Busca'))(
    () => ({ first: () => ({ json: {} }) }), input, () => ({}), { id: '1' }, { first: () => ({ json: input }), all: () => [{ json: input }] })[0].json;
  return { prepared, out: String(mvContexto(items, prepared).deterministicCatalogOutput) };
}
test('v1.2.960: "Tem o A17 Pró Max?", "a17 promax", "hotwav", "a 17 pm" → aviso em linhas curtas + orçamento do C17 Plus', { skip }, () => {
  for (const [t, q] of [['Tem o A17 Pró Max?', 'A17 Pro Max'], ['quanto ta o a17 promax', 'a17 promax'], ['vcs tem hotwav a17?', 'hotwav a17'], ['tem o a 17 pm?', '']]) {
    const { out } = maBusca(t, q);
    assert.match(out, /^O A17 Pro Max da Hotwav nós não trabalhamos 😊\[\[BR\]\]O equivalente que temos é o Oukitel C17 Plus:\[\[MSG\]\]/, t);
    assert.match(out, /1\. C17 Plus/, t);
  }
});
test('v1.2.960: C17 Plus esgotado → "o equivalente seria o Oukitel C17 Plus, que está esgotado" + o que temos, sem preço dele', { skip }, () => {
  const { out } = maBusca('Tem o A17 Pró Max?', 'A17 Pro Max', 0);
  assert.match(out, /^O A17 Pro Max da Hotwav nós não trabalhamos 😊\[\[BR\]\]O equivalente seria o Oukitel C17 Plus, que está esgotado no momento 😕/);
  assert.doesNotMatch(out, /1\.300,00/);
});
test('v1.2.960 / não quebrar: "Galaxy A17", "Redmi A7 Pró", "Redmi A5" não viram C17 Plus', { skip }, () => {
  for (const [t, q] of [['tem galaxy a17?', 'galaxy a17'], ['tem redmi a7 pró?', 'redmi a7 pro'], ['quero o redmi a5', 'redmi a5']]) {
    const { prepared, out } = maBusca(t, q);
    assert.equal(prepared.modelAliasNoticeV1, undefined, t);
    assert.doesNotMatch(out, /Hotwav/, t);
  }
});

// ---------- v1.2.961: link novo da PayJoy (pedido do dono 04/12 11:26) — vem da configuração e sai inteiro, numa linha só ----------
const PAYJOY_LINK_20261204 = 'https://www.payjoy.com/br/pfsh-valueprop?utm_source=admin_br&utm_medium=admin_link&utm_campaign=admin_br_admin_link&utm_content=27813';
test('v1.2.961: pedido do link da PayJoy → o texto sai com o link novo completo, sem quebrar a URL (linhas curtas)', { skip: skipPayjoyFora }, () => {
  assert.equal(rep.config.payjoy_analysis_url, PAYJOY_LINK_20261204, 'fixture com o link atual');
  const out = pagamento('quero fazer pela payjoy, me manda o link', rep.recent.filter((r) => !/Imagem|PayJoy/.test(r.text))).output;
  assert.ok(out.includes(PAYJOY_LINK_20261204), out);
  assert.doesNotMatch(out, /app\.payjoy\.com\/br\/d2c/);
  const sent = dividirUsado('quero fazer pela payjoy, me manda o link', out);
  assert.ok(sent.split(/\n| \| /).some((line) => line.trim() === PAYJOY_LINK_20261204), 'o link inteiro numa linha: ' + sent);
});

// ---------- v1.2.963: texto da PayJoy sem "Se a página mostrar outra loja..." (pedido do dono 04/12 17:08, payjoy-no-other-store-v1) ----------
test('v1.2.963: link da PayJoy → sem "outra loja"; pedido do print e o cálculo em linhas separadas', { skip: skipPayjoyFora }, () => {
  assert.doesNotMatch(code('Pagamento - Politica'), /outra loja|fale comigo antes de prosseguir/i, 'a frase não pode sobrar em nenhum caminho do nó');
  const out = pagamento('quero fazer pela payjoy, me manda o link', rep.recent.filter((r) => !/Imagem|PayJoy/.test(r.text))).output;
  assert.doesNotMatch(out, /outra loja/i, out);
  const lines = dividirUsado('quero fazer pela payjoy, me manda o link', out).split(/\n| \| /).map((l) => l.trim());
  assert.ok(lines.includes('Envie um print desse resultado ou me informe o valor aprovado e o percentual de entrada.'), lines.join(' / '));
  assert.ok(lines.includes('Com essas informações, calculo quanto você precisa ter de entrada sobre o valor aprovado pela PayJoy.'), lines.join(' / '));
});

// ---------- v1.2.964: link da PayJoy numa mensagem só dele (pedido do dono 04/12 17:39, caso 87 8809-7315, payjoy-link-own-message-v1) ----------
test('v1.2.964: "Ss" depois da oferta do link → 1ª mensagem "Claro! 😊 / ...pelo link abaixo: 👇", 2ª mensagem só o link inteiro', { skip: skipPayjoyFora }, () => {
  const out = pagamento('quero fazer pela payjoy, me manda o link', rep.recent.filter((r) => !/Imagem|PayJoy/.test(r.text))).output;
  const msgs = dividirUsado('quero fazer pela payjoy, me manda o link', out).split(' | ').map((m) => m.trim());
  const at = msgs.indexOf(PAYJOY_LINK_20261204);
  assert.ok(at > 0, 'o link sozinho numa mensagem: ' + msgs.join(' ## '));
  assert.match(msgs[at - 1], /\nVocê faz a análise diretamente com a PayJoy e preenche seus dados no site deles, pelo link abaixo: 👇$/);
  assert.equal(msgs.filter((m) => m.includes('payjoy.com')).length, 1, 'o link sai uma vez só');
  // caso real: "Ss" confirmando o envio do link (pedido explícito do link)
  const src = { conversation: 'Ss', remoteJid: rep.remoteJid, recentMessages: [], payjoyLinkReply: { decision: 'request', confidence: 0.99 }, payjoyLinkContext: { referenciaDisponivel: true } };
  const $ = (name) => ({ first: () => ({ json: name === 'Resolver Acao de Conversacao' || name === 'Controle Bot - Aplicar Controle' ? src : {} }) });
  const claro = new Function('$', '$json', '$getWorkflowStaticData', code('Pagamento - Politica'))($, { ...rep.config }, () => ({}))[0].json.output;
  const cm = dividirUsado('Ss', claro).split(' | ').map((m) => m.trim());
  assert.equal(cm[0], 'Claro! 😊\nVocê faz a análise diretamente com a PayJoy e preenche seus dados no site deles, pelo link abaixo: 👇', cm.join(' ## '));
  assert.equal(cm[1], PAYJOY_LINK_20261204, cm.join(' ## '));
  // os 3 caminhos do nó (pedido do link, aceite depois da lista, cartão) mandam o link depois de "|||"
  assert.equal((code('Pagamento - Politica').match(/officialLink \+ '\|\|\|/g) || []).length, 3);
  assert.doesNotMatch(code('Pagamento - Politica'), /👇\|\|' \+ officialLink/);
});

// ---------- v1.2.962: o robô analisa TODAS as imagens (pedido do dono 04/12 15:05, image-vision-v1) ----------
// Antes: imagem sem contexto da PayJoy → sempre "Recebi sua imagem 😊 Ela é o resultado da análise da PayJoy?..." (79407, 79372, 78969, 78843).
const iv = cases.imageVision;
const IV_LEGACY = /^Recebi sua imagem 😊 Ela é o resultado da análise da PayJoy\?/;
const IV_ENV = { OPENAI_API_KEY: 'sk-test', EVOLUTION_SERVER_URL: 'https://evo.test', EVOLUTION_API_KEY: 'evo-test' };
const ivInput = (c, extra = {}) => ({ remoteJid: iv.remoteJid, pushName: 'Cliente', messageId: 'IMG-' + c.exec, fromMe: false, whatsappImageReceived: true,
  conversation: c.conversation, whatsappOriginalCaption: c.caption, payjoyPrint: false, payjoyImageBase64: 'QUJDRA==', payjoyImageMimeType: 'image/jpeg',
  n8nBotBlocked: false, n8nBotResetApplied: false, humanHandoffPaused: false, recentMessages: [], ...extra });
async function ivPrep(input, { vision, openaiError, store = {}, rows, media, noHelpers } = {}) {
  const calls = [];
  const helpers = { httpRequest: async (o) => { calls.push(o);
    if (/openai\.com/.test(o.url)) { if (openaiError) throw new Error(openaiError); return { choices: [{ message: { content: JSON.stringify(vision) } }], usage: { prompt_tokens: 499, completion_tokens: 100 } }; }
    if (/getBase64FromMediaMessage/.test(o.url)) return media || {};
    if (/sendText/.test(o.url)) return { key: { id: 'g' } };
    throw new Error('url inesperada ' + o.url); } };
  const $ = (n) => ({ first: () => { if (n === 'Rajada - Buscar mensagens' && rows) return { json: { rows } }; throw new Error('nó ' + n); } });
  const res = await new Function('$', '$json', '$getWorkflowStaticData', 'helpers', '$env', code('WhatsApp - Preparar print PayJoy'))($, input, () => store,
    noHelpers ? undefined : helpers, noHelpers ? undefined : IV_ENV);
  return { out: res[0] && res[0].json, calls };
}
function ivRetomar(source, adminNotification) {
  const $ = (n) => ({ first: () => ({ json: n === 'Atendente - Horario' ? source : {} }) });
  return new Function('$', '$json', code('Handoff - Retomar resposta solicitada'))($, { adminNotification })[0].json;
}

test('v1.2.962 (79407): comprovante de Pix → "Recebi seu comprovante ✅" em linhas curtas, atendente e aviso no grupo; nunca confirma o pagamento', { skip }, async () => {
  const { out, calls } = await ivPrep(ivInput(iv.comprovante), { vision: iv.comprovante.vision });
  assert.equal(out.output, 'Recebi seu comprovante ✅[[BR]]Nossa equipe vai conferir o pagamento e te responde por aqui.');
  assert.doesNotMatch(out.output, /confirmad|aprovad|pagamento (?:foi )?recebido|já está pago/i);
  assert.equal(out.salesOrderNeedsHandoff, true);
  assert.match(out.salesOrderSummary, /NÃO confirmou[\s\S]*R\$ 167,33/);
  const group = calls.filter((c) => /sendText/.test(c.url));
  assert.equal(group.length, 1);
  assert.match(group[0].body.number, /@g\.us$/);
  assert.match(group[0].body.text, /Cliente: Cliente \(5587900000077\)[\s\S]*Valor: R\$ 167,33[\s\S]*Data: 4 de dezembro[\s\S]*Pagador: Cliente Teste/);
  for (const notified of [{ notified: true }, {}]) assert.equal(ivRetomar(out, notified).output, out.output, 'Retomar mantém a frase do comprovante');
  assert.equal(ivRetomar(out, {}).humanHandoffPaused, true);
});

test('v1.2.962 (79372/78969): legenda + foto e "Bom dia" + foto → produto identificado segue a busca normal', { skip }, async () => {
  const a = (await ivPrep(ivInput(iv.produtoLegenda), { vision: iv.produtoLegenda.vision })).out;
  assert.equal(a.whatsappImageNeedsContext, false); assert.equal(a.output, undefined);
  assert.equal(a.conversation, 'Vocês vendem esse conversor\n(foto enviada: Conversor AV para HDMI AV2HDMI Mini)');
  const b = (await ivPrep(ivInput(iv.produtoSemLegenda), { vision: iv.produtoSemLegenda.vision })).out;
  assert.equal(b.conversation, 'Bom dia\nVocês têm este produto: Localizador de satélite Satlink WS-6933?');
  const c = (await ivPrep(ivInput(iv.celularAnuncio), { vision: iv.celularAnuncio.vision })).out;
  assert.equal(c.conversation, 'Vocês têm o Redmi 15C 8GB/256GB?'); assert.equal(c.whatsappImageNeedsContext, false);
});

test('v1.2.962: defeito → atendente com frase curta; cobrança Pix/propaganda → resposta curta, sem atendente e sem inventar', { skip }, async () => {
  const d = (await ivPrep(ivInput(iv.defeito), { vision: iv.defeito.vision })).out;
  assert.equal(d.salesOrderNeedsHandoff, true); assert.equal(d.imageVisionHandoffV1, 'defeito');
  assert.match(d.output, /^Sinto muito pelo problema 😕\[\[BR\]\]Vou passar para um atendente/);
  assert.equal(ivRetomar(d, {}).output, d.output);
  for (const c of [iv.cobrancaPix, iv.propaganda]) {
    const { out, calls } = await ivPrep(ivInput(c), { vision: c.vision });
    assert.equal(out.output, 'Recebi sua imagem 😊[[BR]]Como posso te ajudar?'); assert.notEqual(out.salesOrderNeedsHandoff, true);
    assert.equal(calls.filter((x) => /sendText/.test(x.url)).length, 0);
  }
  const unsure = (await ivPrep(ivInput(iv.cobrancaPix), { vision: { tipo: 'incerto', confianca: 0.3 } })).out;
  assert.equal(unsure.output, 'Recebi sua imagem 😊[[BR]]Me conta o que você precisa com ela?');
  const lowComprovante = (await ivPrep(ivInput(iv.comprovante), { vision: { ...iv.comprovante.vision, confianca: 0.5 } })).out;
  assert.notEqual(lowComprovante.salesOrderNeedsHandoff, true, 'comprovante incerto não vira aviso');
});

test('v1.2.962: imagem que entrou na rajada do texto (a execução da imagem parou) também é lida, pela mensagem dela', { skip }, async () => {
  const base = '2026-12-04T15:00:00.000Z';
  const rows = [
    { direction: 'outbound', message_text: 'Como posso ajudar?', created_at: at(base, -60) },
    { direction: 'inbound', message_text: '[Imagem recebida]', message_type: 'imageMessage', wa_message_id: 'IMG1', created_at: at(base, 0) },
    { direction: 'inbound', message_text: 'Quanto custa esse?', wa_message_id: 'T1', created_at: at(base, 4) },
  ];
  const source = { remoteJid: iv.remoteJid, messageId: 'T1', conversation: '[Imagem recebida]\nQuanto custa esse?', burstCountV1: 2, fromMe: false };
  const { out, calls } = await ivPrep(source, { vision: iv.celularAnuncio.vision, rows, media: { base64: 'QUJDRA==', mimetype: 'image/jpeg' } });
  assert.equal(calls[0].body.message.key.id, 'IMG1');
  assert.equal(out.conversation, '(foto enviada: Redmi 15C 8GB/256GB)\nQuanto custa esse?');
  assert.equal(out.whatsappImageNeedsContext, false);
  const plain = await ivPrep({ ...source, conversation: 'Quanto custa?', burstCountV1: 1 }, { vision: iv.celularAnuncio.vision, rows });
  assert.equal(plain.calls.length, 0); assert.equal(plain.out.conversation, 'Quanto custa?');
});

test('v1.2.962 / não quebrar: print da PayJoy com contexto vai para o leitor sem visão; erro ou sem chave → pergunta antiga; pausa continua parando', { skip }, async () => {
  const store = { payjoyByJid: { [iv.remoteJid]: { status: 'awaiting_result', updatedAt: Date.now() - 60000 } } };
  const pj = await ivPrep(ivInput(iv.comprovante), { vision: iv.comprovante.vision, store });
  assert.equal(pj.out.payjoyPrint, true); assert.equal(pj.calls.length, 0); assert.equal(pj.out.payjoyImageBase64, 'QUJDRA==');
  const cap = await ivPrep(ivInput({ ...iv.comprovante, caption: 'resultado da payjoy' }), { vision: iv.comprovante.vision });
  assert.equal(cap.out.payjoyPrint, true); assert.equal(cap.calls.length, 0);
  assert.match((await ivPrep(ivInput(iv.comprovante), { openaiError: 'timeout' })).out.output, IV_LEGACY);
  assert.match((await ivPrep(ivInput(iv.comprovante), { noHelpers: true })).out.output, IV_LEGACY);
  assert.equal((await ivPrep(ivInput(iv.comprovante, { humanHandoffPaused: true }), { vision: iv.comprovante.vision })).out, undefined);
  const res = await ivPrep(ivInput(iv.comprovante, { vision: undefined }), { vision: { tipo: 'payjoy_resultado', confianca: 0.99 } });
  assert.equal(res.out.payjoyPrint, true); assert.equal(res.out.whatsappImageNeedsContext, false); assert.equal(res.out.output, undefined);
});

// ---------- v1.2.983: modelo esgotado em lista e sem prometer reposição (pedido do dono 07/12, caso Vangela; sold-out-list-no-restock-v1) ----------
// Antes: "Esse modelo acabou e estamos esperando chegar, Vangela 😕 Se quiser, me diga ... — como preço 💰, câmera 📸 ou armazenamento 💾 — ..."
// numa linha só, e prometendo reposição sem dado (propostas #120, #167, #188, #201).
const soldOutTemplateV1 = () => {
  const prompt = wf().nodes.find((n) => n.name === 'Especialista - Vendas').parameters.options.systemMessage;
  const line = prompt.split('\n').find((l) => l.startsWith('- requested_model_not_confirmed_after_catalog'));
  assert.ok(line, 'linha requested_model_not_confirmed_after_catalog ausente');
  const quote = line.match(/"(Esse modelo [^"]+)"/);
  assert.ok(quote, 'modelo da frase ausente: ' + line);
  return { line, template: quote[1] };
};
test('v1.2.983 (Vangela): modelo esgotado sai em lista — quebras de linha e as 3 opções uma por linha com emoji', { skip }, () => {
  const { template } = soldOutTemplateV1();
  const out = template.replace('Nome', 'Vangela');
  const msgs = dividirUsado('Tem o iPhone 13?', out).split(' | ');
  assert.equal(msgs.length, 1, 'uma mensagem só: ' + msgs.join(' || '));
  assert.equal(msgs[0], 'Esse modelo está esgotado no momento, Vangela 😕\n\nSe quiser, me diga o que é mais importante para você:\n💰 Preço\n📸 Câmera\n💾 Armazenamento\n\nAí eu te indico uma opção entre os modelos da lista 😊');
  const lines = msgs[0].split('\n');
  assert.deepEqual(lines.filter((l) => /^(?:💰|📸|💾) /u.test(l)), ['💰 Preço', '📸 Câmera', '💾 Armazenamento']);
});
test('v1.2.983: texto de esgotado não promete reposição (sem "esperando chegar", "vai chegar", "a caminho", "reposição")', { skip }, () => {
  const { line, template } = soldOutTemplateV1();
  const promise = /esperando chegar|vai chegar|a caminho|reposi[cç][aã]o|aguardando reposi|em breve|chegando/i;
  assert.doesNotMatch(template, promise, template);
  assert.match(line, /Nunca diga que o modelo vai chegar/);
  for (const name of ['Especialista - Vendas', 'Agente Geral - Atendimento']) {
    const prompt = wf().nodes.find((n) => n.name === name).parameters.options.systemMessage;
    assert.doesNotMatch(prompt, /acabou e estamos esperando chegar/i, name);
    assert.match(prompt, /sold-out-list-no-restock-v1/, name + ' sem a regra de não prometer reposição');
  }
  for (const n of wf().nodes.filter((x) => x.type === 'n8n-nodes-base.code')) {
    assert.doesNotMatch(String(n.parameters.jsCode || ''), /esperando chegar|aguardando reposi|estamos aguardando/i, n.name);
  }
});

// ---------- v1.2.985: "Sim" para a oferta de UM aparelho → card em lista + foto + vídeo; mesma mensagem 2x não responde 2x ----------
// Caso final 1939 (07/12, execuções 79700/79701; offer-accept-card-v1 + inbound-replay-guard-v1): a Vera ofereceu o Redmi 15 8/256
// e perguntou "Quer que eu te conte mais sobre ele?". A cliente disse "Sim"; a mesma mensagem chegou 2x e as 2 execuções responderam
// com "... 8 GB de RAM e 256 GB de armazenamento" em texto corrido, sem card, foto nem vídeo.
const oa = cases.offerAcceptCard;
const oaVerificar = (receivedAt, extra = {}) => {
  const source = { remoteJid: oa.remoteJid, messageId: oa.messageId, conversation: 'Sim', messageEdited: false,
    conversationEventVersion: Date.parse(oa.messageSentAt) * 1000 + 700, ...extra };
  const [out] = new Function('$json', code('Controle Bot - Verificar Cliente'))(source).map((i) => i.json);
  assert.ok(out.inboundReceivedAtV1, 'Verificar Cliente sem a hora de chegada (inbound-replay-guard-v1)');
  return { ...out, inboundReceivedAtV1: receivedAt };
};
const oaRows = (extraRows = []) => [
  { direction: 'outbound', message_text: oa.offer, source_node: oa.offerSource, created_at: '2026-12-07T15:09:31.000Z' },
  ...oa.executions.map((e) => ({ direction: 'inbound', message_text: 'Sim', message_type: 'conversation', wa_message_id: oa.messageId, created_at: e.rowAt })),
  ...extraRows,
];
test('v1.2.985 (1939): a mesma mensagem entregue 2x → só a 1ª execução responde; a 2ª para na rajada', { skip }, () => {
  const rows = oaRows();
  assert.equal(juntar(oaVerificar(oa.executions[0].receivedAt), rows).length, 1, 'a 1ª execução tem de seguir');
  assert.deepEqual(juntar(oaVerificar(oa.executions[1].receivedAt), rows), [], 'a 2ª execução (reentrega) não pode responder de novo');
});
test('v1.2.985 / não quebrar: reenvio do deploy (messageTimestamp novo), mensagem editada e mensagem única seguem respondendo', { skip }, () => {
  const replayAt = '2026-12-07T15:40:00.000Z';
  const replayRows = [...oaRows(), { direction: 'inbound', message_text: 'Sim', message_type: 'conversation', wa_message_id: oa.messageId, created_at: '2026-12-07T15:40:02.000Z' }];
  assert.equal(juntar(oaVerificar('2026-12-07T15:40:01.500Z', { conversationEventVersion: Date.parse(replayAt) * 1000 + 3 }), replayRows).length, 1, 'reenvio do deploy');
  assert.equal(juntar(oaVerificar(oa.executions[1].receivedAt, { messageEdited: true }), oaRows()).length, 1, 'edição');
  assert.equal(juntar(oaVerificar(oa.executions[0].receivedAt), oaRows().slice(0, 2)).length, 1, 'mensagem única');
});

function oaFluxo({ conversation = 'Sim', offer = oa.offer, prepared = {}, aiOutput = oa.aiOutputs[0], products = oa.products } = {}) {
  const recentMessages = [
    { direction: 'outbound', text: oa.previousList, created_at: minsAgo(60 * 20) },
    { direction: 'outbound', text: offer, source_node: oa.offerSource, created_at: minsAgo(1.5) },
    { direction: 'inbound', text: conversation, created_at: minsAgo(0.2) },
  ];
  const base = { conversation, classificacaoMensagem: conversation, remoteJid: oa.remoteJid, messageId: oa.messageId, recentMessages,
    ...oa.prepared, productSearchOriginalText: conversation, ...prepared };
  const items = JSON.parse(JSON.stringify(products));
  const sources = { 'Vendas - Preparar Busca': base, 'Vendas - Buscar Produtos': items, 'switc Mensagens': base };
  const lookup = (name) => { if (!(name in sources)) throw new Error('sem nó ' + name); const v = Array.isArray(sources[name]) ? sources[name] : [sources[name]];
    return { first: () => ({ json: v[0] }), all: () => v.map((json) => ({ json })), item: { json: v[0] } }; };
  const store = {}; const fees = [{ channel: 'presencial', installments: 12, applied_fee_pct: 11.9 }];
  const ctx = new Function('$json', '$input', '$', '$getWorkflowStaticData', '$execution', '$runIndex', 'helpers', code('Vendas - Contexto Produtos'))(
    {}, { all: () => fees.map((json) => ({ json })), first: () => ({ json: fees[0] }) }, lookup, () => store, { id: '979700' }, 0, priceCatalogFixture(store, items))[0].json;
  const composed = new Function('$json', '$', code('Vendas - Compor Resposta IA'))({ output: aiOutput },
    (name) => ({ first: () => ({ json: name === 'Vendas - Contexto Produtos' ? ctx : {} }) }))[0].json;
  const nodes = {
    'switc Mensagens': { conversation, messageId: oa.messageId, remoteJid: oa.remoteJid, Instancia: 'mdv', clienteNome: 'Cliente' },
    'Controle Bot - Aplicar Controle': { conversation, recentMessages },
    'Resolver Acao de Conversacao': {}, 'Contato - Resolver': {}, 'Contato - Preparar': {},
  };
  const $ = (name) => ({ first: () => { if (!(name in nodes)) throw new Error('sem nó ' + name); return { json: nodes[name] }; } });
  const sent = new Function('$json', '$', code('Dividir mensagens'))({ ...composed, messageId: oa.messageId, clienteNome: 'Cliente' }, $).map((i) => i.json);
  return { ctx, sent, store };
}
const oaRedmi15 = () => oa.products.filter((p) => p.model_name === 'Redmi 15' && Number(p.stock_quantity) > 0);
test('v1.2.985 (1939): "Sim" para a oferta do Redmi 15 8/256 → card em lista com emoji, foto de cada cor e o vídeo dele, sem frase repetida', { skip }, () => {
  for (const aiOutput of oa.aiOutputs) {
    const { ctx, sent } = oaFluxo({ aiOutput });
    assert.equal(ctx.salesAvailabilityStatus, 'confirmed_products_available', 'a rede "4g" herdada não pode derrubar o Redmi 15 (rede 4G no cadastro)');
    const texts = sent.filter((m) => m.messageType === 'text').map((m) => m.message);
    const all = texts.join('\n');
    assert.doesNotMatch(all, /8 GB de RAM e 256 GB de armazenamento/, 'frase da IA repetida: ' + all);
    const card = texts[0].split('\n');
    assert.equal(card[0], '📱 *Redmi 15*');
    for (const [emoji, re] of [['💰', /^💰 R\$\s1\.349,00 à vista no PIX$/], ['💳', /^💳 Cartão: 12x de R\$\s125,79 \(R\$\s1\.509,53\)$/], ['🎨', /^🎨 Cores: /],
      ['💾', /^💾 Memória: 8GB RAM \+ 256GB$/], ['📸', /^📸 Câmera: 50MP/], ['🔋', /^🔋 Bateria: 7\.000 mAh$/], ['🖥️', /^🖥️ Tela: 6,9" .*144Hz$/]]) {
      assert.ok(card.some((line) => re.test(line)), 'card sem a linha ' + emoji + ': ' + texts[0]);
    }
    assert.ok(card.every((line) => line === '' || /^\p{Extended_Pictographic}/u.test(line)), 'card em lista, uma ideia por linha: ' + texts[0]);
    const images = sent.filter((m) => m.messageType === 'image' && m.mediaKind === 'image');
    const videos = sent.filter((m) => m.messageType === 'image' && m.mediaKind === 'video');
    const ownImages = new Set(oaRedmi15().flatMap((p) => p.images));
    assert.ok(images.length >= 2 && images.every((m) => ownImages.has(m.mediaUrl) && /^Redmi 15 · /.test(m.caption)), 'fotos do Redmi 15: ' + JSON.stringify(images.map((m) => m.caption)));
    assert.equal(videos.length, 1);
    assert.ok(oaRedmi15().some((p) => p.video_url === videos[0].mediaUrl), 'vídeo do próprio Redmi 15: ' + videos[0].mediaUrl);
    const order = sent.map((m) => m.messageType === 'text' ? 't' : m.mediaKind[0]).join('');
    assert.match(order, /^t+i+vt$/, 'card, fotos, vídeo e a pergunta final: ' + order);
    assert.match(sent[sent.length - 1].message, /cor que você prefere/);
  }
});
test('v1.2.985 / não quebrar: sem oferta de 1 aparelho antes, ou com pergunta de outra coisa, não vira card; lista nunca leva vídeo', { skip }, () => {
  const semOferta = oaFluxo({ offer: oa.previousList + ' Qual modelo voce quer ver em mais detalhes?' }).ctx;
  assert.equal(semOferta.salesOfferCardV1, undefined, 'a última mensagem não ofereceu o Redmi 15');
  const outraPergunta = oaFluxo({ conversation: 'Qual a garantia dele?' }).ctx;
  assert.equal(outraPergunta.salesOfferCardV1, undefined, 'pergunta não é aceite da oferta');
  const lista = oaFluxo({ prepared: { specificDeviceModelRequest: false, requestedDeviceModelQuery: '', requestedDeviceModelLabel: '', salesSearchQuery: '',
    productSearchKind: 'categoria', requestedNetwork: '', requestedDeviceFamily: '', requestedDeviceBrand: '' } });
  assert.equal(lista.ctx.salesOfferCardV1, undefined);
  assert.equal(lista.sent.filter((m) => m.mediaKind === 'video' && m.messageType === 'image').length, 0, 'lista do catálogo sem vídeo');
});

// ---------- v1.2.987: card do aparelho com 1 cor só não pergunta a cor (regra do dono 07/12; card-single-color-v1) ----------
// "só pergunta a cor se tiver mais de 1 opção; se não tiver, já envia a cor disponível". 1 cor → "🎨 Cor disponível: X", foto
// dessa cor e o passo de depois da escolha da cor (o mesmo do Verificar Pos Lista: "Posso separar o seu? É só responder *SIM* 👇").
const oaSoPreto = () => oa.products.map((p) => p.model_name === 'Redmi 15' && !/Preto/.test(String(p.specs?.color)) ? { ...p, stock_quantity: 0 } : p);
test('v1.2.987: oferta aceita com 1 cor em estoque → "Cor disponível", foto só dela, chamada para separar e pedido pronto; com 3 cores pergunta a cor', { skip }, () => {
  const um = oaFluxo({ products: oaSoPreto() });
  const card = um.sent[0].message.split('\n');
  assert.ok(card.includes('🎨 Cor disponível: Preto'), 'card com 1 cor: ' + um.sent[0].message);
  assert.ok(!card.some((l) => /^🎨 Cores:/.test(l)));
  const fotos = um.sent.filter((m) => m.messageType === 'image' && m.mediaKind === 'image');
  assert.deepEqual(fotos.map((m) => m.caption), ['Redmi 15 · Preto']);
  assert.equal(um.sent.filter((m) => m.mediaKind === 'video' && m.messageType === 'image').length, 1, 'vídeo do aparelho continua');
  const fim = um.sent[um.sent.length - 1].message;
  assert.doesNotMatch(um.sent.map((m) => m.message).join('\n'), /cor que você prefere|Qual cor/i, 'não pergunta a cor com 1 opção');
  assert.match(fim, /Posso separar o seu\? É só responder \*SIM\* 👇$/, 'mesmo passo de depois da escolha da cor: ' + fim);
  const estado = um.store.salesPostList[oa.remoteJid];
  assert.equal(estado.step, 'awaiting_purchase_confirmation');
  assert.equal(estado.selectedColor, 'Preto');
  assert.equal(estado.orderDraft.color, 'Preto');
  assert.equal(estado.orderDraft.quantity, 1);
  assert.ok(oaRedmi15().some((p) => p.id === estado.orderDraft.productId && /Preto/.test(p.specs.color)));
  const tres = oaFluxo();
  assert.ok(tres.sent[0].message.split('\n').includes('🎨 Cores: Preto, Roxo, Titânio'));
  assert.equal(tres.sent.filter((m) => m.messageType === 'image' && m.mediaKind === 'image').length, 3);
  assert.match(tres.sent[tres.sent.length - 1].message, /Me diz a cor que você prefere/);
  assert.equal(tres.store.salesPostList[oa.remoteJid].step, 'awaiting_product_choice', 'com 3 cores espera a escolha');
});
test('v1.2.987: card do aparelho em foco (⭐ Nossa indicação) com 1 cor → "Cor disponível"; com 3 cores continua "Cores"', { skip }, () => {
  const lista = { specificDeviceModelRequest: false, requestedDeviceModelQuery: '', requestedDeviceModelLabel: '', salesSearchQuery: '',
    productSearchKind: 'categoria', requestedNetwork: '', requestedDeviceFamily: '', requestedDeviceBrand: '' };
  const foco = (model) => oaFluxo({ conversation: 'Quais celulares vocês têm?', prepared: lista,
    products: oa.products.map((p) => ({ ...p, bot_focus: p.model_name === model && Number(p.stock_quantity) > 0 })) });
  const indicacao = (r) => r.sent.map((m) => m.message).find((t) => String(t).includes('⭐ *Nossa indicação:*')) || '';
  const um = indicacao(foco('Redmi Note 15 4G'));
  assert.match(um, /Redmi Note 15 4G/);
  assert.ok(um.split('\n').includes('🎨 Cor disponível: Verde'), um);
  const tres = indicacao(foco('Redmi 15'));
  assert.ok(tres.split('\n').some((l) => /^🎨 Cores: /.test(l)), tres);
});

// ---------- v1.2.990: "O melhor que vc tem" / "o mais completo" → indica UM aparelho, não a lista (proposta #208; sales-recommendation-top-v1) ----------
// Caso final 9159 (07/12, execução 79706): "Boa tarde" / "Celular xaiomi" / "O melhor que vc tem" → o robô mandou a lista geral dos Xiaomi
// terminando em "Qual modelo voce quer ver em mais detalhes? 😊", sem indicar nenhum; o cliente teve de perguntar "Qual é o mais completo?".
// Regra aprovada: pedido de recomendação → UM aparelho em estoque (maior preço à vista; empate RAM, armazenamento), card do aparelho
// em foco (lista com emoji, preço e 12x do catálogo atual, foto das cores e o vídeo só dele) e a regra da cor (1 cor → "Cor disponível").
const rt = cases.recommendationTop;
const rtJid = '5500000000011@s.whatsapp.net';
const rtCatalogReady = () => {
  const node = wf().nodes.find((n) => n.name === 'Vendas - Catalogo pronto?');
  const expr = String(node.parameters.conditions.conditions[0].leftValue).replace(/^=\{\{/, '').replace(/\}\}$/, '');
  return new Function('$json', 'return (' + expr + ');');
};
function rtFluxo(conversation, { classifier = { intencao: 'vendas_produtos', salesSearchQuery: '', salesRequestKind: 'busca' }, products = rt.products,
  store = {}, messageId = 'RT-1', recentMessages = [] } = {}) {
  const input = { conversation, classificacaoMensagem: conversation, remoteJid: rtJid, messageId, salesConversationState: { ativo: false }, recentMessages, ...classifier };
  const prepared = new Function('$', '$json', '$getWorkflowStaticData', '$execution', '$input', code('Vendas - Preparar Busca'))(
    () => ({ first: () => ({ json: {} }) }), input, () => store, { id: '979706' }, { first: () => ({ json: input }), all: () => [{ json: input }] })[0].json;
  // a API busca a categoria inteira; busca por texto que não acha nada volta item vazio (como na execução real)
  const items = prepared.productCategoryId ? JSON.parse(JSON.stringify(products)).filter((p) => p.category_id === prepared.productCategoryId) : [{}];
  const sources = { 'Vendas - Preparar Busca': prepared, 'Vendas - Buscar Produtos': items, 'switc Mensagens': input };
  const lookup = (name) => { if (!(name in sources)) throw new Error('sem nó ' + name); const v = Array.isArray(sources[name]) ? sources[name] : [sources[name]];
    return { first: () => ({ json: v[0] }), all: () => v.map((json) => ({ json })), item: { json: v[0] } }; };
  const fees = [{ channel: 'presencial', installments: 12, applied_fee_pct: 11.9 }];
  const ctx = new Function('$json', '$input', '$', '$getWorkflowStaticData', '$execution', '$runIndex', 'helpers', code('Vendas - Contexto Produtos'))(
    {}, { all: () => fees.map((json) => ({ json })), first: () => ({ json: fees[0] }) }, lookup, () => store, { id: '979706' }, 0, priceCatalogFixture(store, items))[0].json;
  const ready = rtCatalogReady()(ctx);
  const composed = ready
    ? new Function('$json', code('Vendas - Catalogo sem IA'))(ctx)[0].json
    : new Function('$json', '$', code('Vendas - Compor Resposta IA'))({ output: 'Temos ótimas opções! 😊' },
      (name) => ({ first: () => ({ json: name === 'Vendas - Contexto Produtos' ? ctx : {} }) }))[0].json;
  const nodes = {
    'switc Mensagens': { conversation, messageId, remoteJid: rtJid, Instancia: 'mdv', clienteNome: 'Cliente' },
    'Controle Bot - Aplicar Controle': { conversation, recentMessages },
    'Resolver Acao de Conversacao': {}, 'Contato - Resolver': {}, 'Contato - Preparar': {},
  };
  const $ = (name) => ({ first: () => { if (!(name in nodes)) throw new Error('sem nó ' + name); return { json: nodes[name] }; } });
  const sent = new Function('$json', '$', code('Dividir mensagens'))({ ...composed, messageId, clienteNome: 'Cliente' }, $).map((i) => i.json);
  const texts = sent.filter((m) => m.messageType === 'text').map((m) => m.message);
  return { prepared, ctx, ready, sent, texts, store };
}
// v1.2.995 (#209): o card aprovado pelo dono (sem a saudação, que depende da hora, e sem o fechamento, que vem depois das mídias)
const RT_CARD_X8PRO = [
  ['O mais completo que temos hoje é o Poco X8 Pro 5G 👇'],
  ['📱 Poco X8 Pro 5G — 8GB/256GB', '📸 Câmera 50 MP / Selfie 20 MP', '🔋 Bateria 6500 mAh, carregamento 100W HyperCharge', '🖥️ Tela 6,59" AMOLED 120Hz',
    '⚙️ Chip Dimensity 8500-Ultra · 5G · NFC · IP68'],
  ['🎨 Cores: Preto ou Amarelo', '💰 R$ 2.660,00 à vista no PIX', '💳 12x de R$ 248,05'],
];
// v1.2.996 (#209): fechamento aprovado pelo dono, depois das mídias, quando há 2+ cores
const RT_FECHO_209 = 'Qual cor você prefere?\nEu separo o seu 😊';
const rtCard = (r) => (r.texts.find((t) => /^O mais completo que temos hoje é o /m.test(t)) || '').replace(/\u00a0/g, ' '); // R$ sai com espaço fixo
const rtX8Pro = () => rt.products.filter((p) => p.model_name === 'Poco X8 Pro 5G' && Number(p.stock_quantity) > 0);
const rtAssertCard = (r, label) => {
  const all = r.texts.join('\n');
  assert.doesNotMatch(all, /Segue a lista atualizada|Qual modelo voce quer ver em mais detalhes/, label + ': mandou a lista geral em vez de indicar: ' + all.slice(0, 300));
  // v1.2.995 (#209, decisão do dono): card numa mensagem só, com a ficha do cadastro e uma linha em branco entre os blocos
  assert.deepEqual(rtCard(r).split('\n\n').map((b) => b.split('\n')), RT_CARD_X8PRO, label + ': ' + rtCard(r));
  const fotos = r.sent.filter((m) => m.messageType === 'image' && m.mediaKind === 'image');
  const videos = r.sent.filter((m) => m.messageType === 'image' && m.mediaKind === 'video');
  assert.deepEqual(fotos.map((m) => m.caption).sort(), ['Poco X8 Pro 5G · Amarelo', 'Poco X8 Pro 5G · Preto'], label + ': fotos das cores em estoque');
  assert.equal(videos.length, 1, label + ': um vídeo');
  assert.ok(rtX8Pro().some((p) => p.video_url === videos[0].mediaUrl), label + ': o vídeo tem de ser do próprio Poco X8 Pro: ' + videos[0].mediaUrl);
  const order = r.sent.map((m) => m.messageType === 'text' ? 't' : m.mediaKind[0]).join('');
  assert.match(order, /^t+i+vt$/, label + ': card, fotos, vídeo e a pergunta da cor: ' + order);
  assert.equal(r.sent[r.sent.length - 1].message, RT_FECHO_209, label + ': fechamento aprovado pelo dono na #209 (v1.2.996)');
  const estado = r.store.salesPostList[rtJid];
  assert.equal(estado.step, 'awaiting_product_choice', label);
  assert.equal(estado.options.length, 1, label + ': a escolha fica no aparelho indicado');
};

test('v1.2.990 (#208, 79706): "Boa tarde / Celular xaiomi / O melhor que vc tem" → indica o Poco X8 Pro em card, foto e vídeo; sem a lista geral', { skip }, () => {
  const r = rtFluxo(rt.burst.join('\n'), { classifier: rt.classifier });
  rtAssertCard(r, 'conversa real');
});

test('v1.2.990: "o melhor que vc tem", "qual o mais completo", "o mais top", "o top", "o mais caro" (sem marca) → a mesma indicação', { skip }, () => {
  for (const phrase of ['o melhor que vc tem', 'qual o mais completo', 'o mais top', 'Qual o top de vocês?', 'Qual é o mais completo?', 'qual o mais caro?']) {
    for (const classifier of [{ intencao: 'vendas_produtos', salesSearchQuery: '', salesRequestKind: '' },
      { intencao: 'vendas_produtos', salesSearchQuery: phrase.replace(/[?]/g, ''), salesRequestKind: 'busca' }]) {
      rtAssertCard(rtFluxo(phrase, { classifier }), phrase + ' / ' + JSON.stringify(classifier.salesSearchQuery));
    }
  }
});

test('v1.2.990 (#208): "Qual é o mais completo?" logo depois da lista já entregue → indica o aparelho (não fica sem resposta nem repete a lista)', { skip }, () => {
  const store = {};
  const lista = rtFluxo('Me manda a lista de celulares', { classifier: { intencao: 'vendas_produtos', salesSearchQuery: '', salesRequestKind: 'categoria', salesCategoryId: rt.products[0].category_id }, store, messageId: 'RT-LISTA' });
  assert.match(lista.texts.join('\n'), /Segue a lista atualizada/);
  store.catalogDeliveryAcceptedV1 = { [rtJid]: { 'RT-LISTA': Date.now() - 60000 } };
  rtAssertCard(rtFluxo(rt.followup, { store, messageId: 'RT-2' }), 'depois da lista');
});

test('v1.2.990: indicação com 1 cor em estoque → "Cor disponível", sem perguntar a cor, chamada para separar e pedido pronto', { skip }, () => {
  const products = rt.products.map((p) => p.model_name === 'Poco X8 Pro 5G' && p.specs?.color === 'Amarelo' ? { ...p, stock_quantity: '0' } : p);
  const r = rtFluxo(rt.burst.join('\n'), { classifier: rt.classifier, products });
  const card = rtCard(r).split('\n');
  assert.ok(card.includes('🎨 Cor disponível: Preto'), rtCard(r));
  assert.doesNotMatch(r.texts.join('\n'), /cor que você prefere|Qual cor|🎨 Cores:/);
  assert.deepEqual(r.sent.filter((m) => m.messageType === 'image' && m.mediaKind === 'image').map((m) => m.caption), ['Poco X8 Pro 5G · Preto']);
  assert.match(r.sent[r.sent.length - 1].message, /Posso separar o seu\? É só responder \*SIM\* 👇$/);
  const estado = r.store.salesPostList[rtJid];
  assert.equal(estado.step, 'awaiting_purchase_confirmation');
  assert.equal(estado.orderDraft.color, 'Preto');
  assert.ok(rtX8Pro().some((p) => p.id === estado.orderDraft.productId && p.specs.color === 'Preto'));
});

test('v1.2.990: preço e estoque do catálogo na hora — X8 Pro esgotado → o próximo do topo; preço novo sai no card', { skip }, () => {
  const semPro = rt.products.map((p) => p.model_name === 'Poco X8 Pro 5G' ? { ...p, stock_quantity: '0' } : p);
  const blocos = rtCard(rtFluxo(rt.burst.join('\n'), { classifier: rt.classifier, products: semPro })).split('\n\n').map((b) => b.split('\n'));
  assert.deepEqual(blocos[0], ['O mais completo que temos hoje é o Poco X8 5G 👇']);
  assert.equal(blocos[1][0], '📱 Poco X8 5G — 12GB/256GB');
  assert.ok(blocos[1].slice(1).every((l) => /^(?:📸|🔋|🖥️|⚙️) /u.test(l)) && blocos[1].length > 1, 'a ficha do próprio X8 5G: ' + blocos[1].join(' | '));
  assert.match(blocos[2][0], /^🎨 Cores: (?=.*Branco)(?=.*Laranja)(?=.*Preto).* ou /);
  assert.equal(blocos[2][1], '💰 R$ 2.264,00 à vista no PIX');
  const caro = rt.products.map((p) => p.model_name === 'Poco X8 Pro 5G' ? { ...p, price_retail: '279900.00', price_effective: 279900 } : p);
  assert.ok(rtCard(rtFluxo('qual o mais completo', { products: caro })).split('\n').includes('💰 R$ 2.799,00 à vista no PIX'));
});

test('v1.2.990 / não quebrar: "Me manda a lista", "quero ver todos", "quais celulares vocês têm?" e "o mais barato" não viram indicação', { skip }, () => {
  const cat = rt.products[0].category_id;
  for (const phrase of ['Me manda a lista', 'quero ver todos', 'quais celulares vocês têm?']) {
    const r = rtFluxo(phrase, { classifier: { intencao: 'vendas_produtos', salesSearchQuery: '', salesRequestKind: 'categoria', salesCategoryId: cat } });
    const all = r.texts.join('\n');
    assert.match(all, /Segue a lista atualizada de celulares/, phrase);
    assert.match(r.texts[r.texts.length - 1], /^(?:Qual modelo voce quer ver em mais detalhes\? 😊|⭐ \*Nossa indicação:\*)/, phrase); // a lista fecha com a pergunta ou com o ⭐ (bot_focus)
    assert.doesNotMatch(all, /O mais completo que temos/, phrase);
    assert.equal(r.prepared.salesRecommendationV1, undefined, phrase);
  }
  for (const phrase of ['qual o mais barato?', 'qual o melhor preço?', 'qual tem a melhor câmera?', 'não quero o mais caro']) {
    assert.equal(rtFluxo(phrase).prepared.salesRecommendationV1, undefined, phrase);
  }
});

// ---------- v1.2.995: indicação com a ficha do cadastro, numa mensagem só (proposta #209; sales-recommendation-specs-v1) ----------
// Caso final 9159 (07/12, 13:43): "Qual é o mais completo?" / "Gb, câmera, bateria" / "No geral" → o robô indicou o Poco X8 Pro só com
// memória, cor e preço. Regra aprovada pelo dono: o card traz a ficha do cadastro (câmera, selfie, bateria, carregamento, tela,
// chip · 5G · NFC · IP; só o que existir) e sai numa mensagem só, com uma linha em branco entre os blocos ([[BR]][[BR]]).
const RT_209 = ['Qual é o mais completo?', 'Gb, câmera, bateria', 'No geral'];
const rtRecent = (texts, ateSeg = 20) => texts.map((text, i) => ({ direction: 'inbound', text, message_text: text,
  created_at: new Date(Date.now() - (ateSeg + (texts.length - i) * 2) * 1000).toISOString() }));
const rt209Classifier = { intencao: 'vendas_produtos', salesSearchQuery: '', salesRequestKind: '' };

test('v1.2.995 (#209, 9159): "Qual é o mais completo?" / "Gb, câmera, bateria" / "No geral" → card com a ficha do cadastro (rajada e cada mensagem sozinha)', { skip }, () => {
  rtAssertCard(rtFluxo(RT_209.join('\n'), { classifier: rt209Classifier }), 'rajada real #209');
  rtAssertCard(rtFluxo(RT_209.join('\n'), { classifier: { intencao: 'vendas_produtos', salesSearchQuery: 'camera bateria', salesRequestKind: 'busca' } }), 'rajada real #209 / busca');
  rtAssertCard(rtFluxo('Gb, câmera, bateria', { classifier: rt209Classifier, recentMessages: rtRecent(['Qual é o mais completo?']) }), '"Gb, câmera, bateria" logo depois do pedido');
  rtAssertCard(rtFluxo('No geral', { classifier: rt209Classifier, recentMessages: rtRecent(['Qual é o mais completo?', 'Gb, câmera, bateria']) }), '"No geral" logo depois');
});

test('v1.2.995 (#209): quebras — o card sai numa mensagem só, cada linha na sua linha e uma linha em branco ([[BR]][[BR]]) entre os blocos', { skip }, () => {
  const r = rtFluxo(RT_209.join('\n'), { classifier: rt209Classifier });
  const comCard = r.texts.filter((t) => /📱 |📸 |💰 /u.test(t));
  assert.equal(comCard.length, 1, 'card numa mensagem só: ' + JSON.stringify(r.texts));
  const card = rtCard(r);
  assert.equal(comCard[0].replace(/\u00a0/g, ' '), card);
  assert.doesNotMatch(card, /\n\n\n|\[\[BR\]\]|\[\[MSG\]\]|\|\|/, 'sem marcador sobrando e no máximo 1 linha em branco');
  assert.match(card, /👇\n\n📱 /u);
  assert.match(card, /IP68\n\n🎨 /u);
  for (const l of card.split('\n')) assert.ok((l.match(/📱|📸|🔋|🖥️|⚙️|🎨|💰|💳/gu) || []).length <= 1, 'linha grudada: ' + l);
});

test('v1.2.995: a ficha é só a do cadastro (campo que falta não sai) e o "mais completo" sem ficha pedida também mostra a ficha', { skip }, () => {
  const semBateria = rt.products.map((p) => p.model_name === 'Poco X8 Pro 5G' ? { ...p, specs: { ...p.specs, battery_mah: null, carregamento: '', cam_selfie_mpx: null } } : p);
  const ficha = rtCard(rtFluxo('qual o mais completo', { products: semBateria })).split('\n\n')[1];
  assert.equal(ficha, '📱 Poco X8 Pro 5G — 8GB/256GB\n📸 Câmera 50 MP\n🖥️ Tela 6,59" AMOLED 120Hz\n⚙️ Chip Dimensity 8500-Ultra · 5G · NFC · IP68');
  const semFicha = rt.products.map((p) => p.model_name === 'Poco X8 Pro 5G' ? { ...p, specs: { ram: p.specs.ram, storage: p.specs.storage, color: p.specs.color } } : p);
  const blocos = rtCard(rtFluxo('qual o mais completo', { products: semFicha })).split('\n\n');
  assert.deepEqual(blocos.map((b) => b.split('\n')[0]), ['O mais completo que temos hoje é o Poco X8 Pro 5G 👇', '📱 Poco X8 Pro 5G — 8GB/256GB', '🎨 Cores: Preto ou Amarelo']);
});

test('v1.2.995 / não quebrar: "qual tem a melhor câmera?", "câmera" e "bateria" sem pedido de indicação não viram indicação', { skip }, () => {
  for (const phrase of ['qual tem a melhor câmera?', 'câmera', 'Gb, câmera, bateria', 'No geral', 'bateria boa']) {
    const r = rtFluxo(phrase, { classifier: rt209Classifier });
    assert.equal(r.prepared.salesRecommendationV1, undefined, phrase);
  }
  // pedido antigo (mais de 15 min) não vale
  assert.equal(rtFluxo('Gb, câmera, bateria', { classifier: rt209Classifier, recentMessages: rtRecent(['Qual é o mais completo?'], 20 * 60) }).prepared.salesRecommendationV1, undefined);
});

// ---------- v1.2.996: fechamento do card do "mais completo" = texto aprovado pelo dono na #209 (sales-recommendation-closing-v1) ----------
// 2+ cores: "Qual cor você prefere?" / "Eu separo o seu 😊" (antes "Gostou? 😊 / Me diz a cor que você prefere e eu separo o seu.").
// 1 cor: continua a confirmação ("Posso separar o seu? É só responder *SIM* 👇"). O "Sim" à oferta (offer-accept-card-v1) e o foco externo não mudam.
test('v1.2.996 (#209): o card do "mais completo" fecha com "Qual cor você prefere?" / "Eu separo o seu 😊" (2+ cores), sem o "Gostou?" antigo', { skip }, () => {
  for (const [conversa, opcoes] of [[RT_209.join('\n'), { classifier: rt209Classifier }], ['qual o mais completo', {}], [rt.burst.join('\n'), { classifier: rt.classifier }]]) {
    const r = rtFluxo(conversa, opcoes);
    const ultima = r.sent[r.sent.length - 1];
    assert.equal(ultima.messageType, 'text', conversa);
    assert.equal(ultima.message, RT_FECHO_209, conversa);
    assert.doesNotMatch(r.texts.join('\n'), /Gostou\?|Me diz a cor que você prefere/, conversa);
  }
  const umaCor = rt.products.map((p) => p.model_name === 'Poco X8 Pro 5G' && p.specs?.color === 'Amarelo' ? { ...p, stock_quantity: '0' } : p);
  const r1 = rtFluxo(RT_209.join('\n'), { classifier: rt209Classifier, products: umaCor });
  assert.match(r1.sent[r1.sent.length - 1].message, /Posso separar o seu\? É só responder \*SIM\* 👇$/, '1 cor: confirmação de hoje');
  assert.doesNotMatch(r1.texts.join('\n'), /Qual cor você prefere/);
});

// ---------- v1.2.992: oferta de UM aparelho por fora do fluxo vira o aparelho em foco do robô (pedido do dono 07/12; sales-external-focus-v1 + bot-focus-offer-v1) ----------
// Casos finais 1939 e 9159 (07/12): a Vera ofereceu pelo painel (/agent/monitor/send) e o coordenador mandou o card do aparelho com a
// pergunta da cor, mas o estado do robô continuava na lista antiga (13:35). Resposta curta ("Preto", "sim") usava a lista e errava.
// Agora a API grava o aparelho em conversation_state.salesPostList (services/botFocusOffer.cjs → buildFocusState) e o
// "Vendas - Verificar Pos Lista" responde curto a esse estado: cor → passo de depois da cor; "sim" → pergunta a cor (ou usa a única);
// cor sem estoque → avisa e mostra as cores; pedido novo e explícito ("me manda a lista") troca o foco.
const { buildFocusState } = require('../services/botFocusOffer.cjs');
const efJid = '5500000000012@s.whatsapp.net';
const efX8Pro = () => rt.products.filter((p) => p.model_name === 'Poco X8 Pro 5G' && /^8GB$/.test(p.specs?.ram) && /^256GB$/.test(p.specs?.storage));
const efTaxas = [{ method: 'credit', channel: 'presencial', installments: 12, applied_fee_pct: 11.9, operator_fee_pct: 3 }];
// o que a API grava, hidratado pelo "Controle Bot - Aplicar Controle" (revisão > 0 → staticData.salesPostList[jid])
function efHidratar(store, focusState, recentMessages = []) {
  const source = { remoteJid: efJid, conversation: '', messageTimestamp: Math.floor(Date.now() / 1000) };
  const $ = (name) => ({ first: () => ({ json: name === 'Controle Bot - Verificar Cliente' ? source : {} }) });
  new Function('$', '$json', '$getWorkflowStaticData', '$execution', code('Controle Bot - Aplicar Controle'))($,
    { control: { conversation_state: { salesPostList: focusState }, conversation_state_revision: 7 }, recentMessages }, () => store, { id: '979800' });
  return store;
}
const efFoco = (opts = {}, products = efX8Pro()) => buildFocusState(JSON.parse(JSON.stringify(products)), { taxas: efTaxas, origem: 'agente-send', ...opts });
async function efPos(conversation, store, extra = {}, products = rt.products) {
  const source = { remoteJid: efJid, conversation, intencao: 'vendas_produtos', saudacaoDetectada: false, salesRequestKind: 'busca', recentMessages: [], ...extra };
  const $ = (name) => ({ first: () => ({ json: name === 'Parse Classificacao' ? source : {} }), all: () => [{ json: name === 'Parse Classificacao' ? source : {} }] });
  const out = await new Function('$json', '$', '$getWorkflowStaticData', 'helpers', code('Vendas - Verificar Pos Lista'))({}, $, () => store, priceCatalogFixture(store, products));
  return out[0]?.json || {};
}
const efText = (r) => [String(r.output || ''), ...(r.messages || []).map((m) => m.caption || m.text || '')].join('\n').replace(/ /g, ' ').replace(/\[\[BR\]\]/g, '\n');
const efEscolheuCor = (r, store, color, label) => {
  assert.equal(r.salesPostListHandled, true, label + ': não pode cair na busca/IA');
  assert.doesNotMatch(efText(r), /Não encontrei esse número na lista/, label);
  const estado = store.salesPostList[efJid];
  assert.equal(estado.step, 'awaiting_purchase_confirmation', label);
  assert.equal(estado.selectedColor, color, label);
  assert.equal(estado.orderDraft.color, color, label);
  assert.ok(efX8Pro().some((p) => p.id === estado.orderDraft.productId && p.specs.color === color), label + ': produto da cor escolhida');
  const fim = (r.messages || []).map((m) => m.text || '').filter(Boolean).pop() || '';
  assert.match(fim, /^🔥 Só resta 1 unidade dele aqui na loja!\n/, label + ': escassez: ' + fim);
  assert.match(fim, /Petrolina e Juazeiro|Retire na loja|retire na loja/, label + ': entrega/retirada');
  assert.match(fim, /Posso separar o seu\? É só responder \*SIM\* 👇$/, label + ': ' + fim);
};

test('v1.2.992: estado do foco = o mesmo do card do robô (salesPostList com 1 opção) e é hidratado pelo Aplicar Controle', { skip }, () => {
  const foco = efFoco({ tipo: 'card', aguardando: 'cor', sku: 'PX8P8256P' });
  assert.equal(foco.flow, 'sales_post_list');
  assert.equal(foco.step, 'awaiting_product_choice');
  assert.equal(foco.options.length, 1);
  assert.equal(foco.options[0].name, 'Poco X8 Pro 5G');
  assert.equal(foco.options[0].memory, '8GB/256GB');
  assert.deepEqual(foco.options[0].colors.map((c) => c.color).sort(), ['Amarelo', 'Preto']);
  assert.deepEqual(foco.externalFocusV1.aguardando, 'cor');
  // mesmos campos que o card do robô grava no Contexto Produtos (recomendação do Poco X8 Pro)
  const card = rtFluxo(rt.burst.join('\n'), { classifier: rt.classifier }).store.salesPostList[rtJid];
  for (const key of Object.keys(card)) assert.ok(key in foco, 'campo do estado do card ausente no foco: ' + key);
  for (const key of Object.keys(card.options[0])) assert.ok(key in foco.options[0], 'campo da opção ausente no foco: ' + key);
  for (const key of Object.keys(card.options[0].colors[0])) assert.ok(key in foco.options[0].colors[0], 'campo da cor ausente no foco: ' + key);
  assert.equal(foco.options[0].card.installment.replace(/ /g, ' '), card.options[0].card.installment.replace(/ /g, ' '), '12x igual ao do card do robô');
  const store = efHidratar({ salesPostList: { [efJid]: { flow: 'sales_post_list', step: 'awaiting_product_choice', options: [{ number: 1 }, { number: 2 }] } } }, foco);
  assert.equal(store.salesPostList[efJid].options.length, 1, 'o foco substitui a lista antiga no staticData');
  assert.equal(store.salesPostList[efJid].externalFocusV1.sku, 'PX8P8256P');
});

test('v1.2.992 (9159): oferta pelo painel + "Preto" → escolhe a cor e segue o passo de depois da cor (escassez, entrega e SIM)', { skip }, async () => {
  // histórico real: a lista antiga de horas antes e a oferta da Vera (sem "à vista no PIX") gravada logo antes do foco
  const recentMessages = [
    { direction: 'outbound', text: 'Segue a lista atualizada de celulares disponíveis. 📱', created_at: minsAgo(150) },
    { direction: 'outbound', text: 'Temos o Poco X8 Pro 5G 8GB/256GB por R$ 2.660,00 à vista, nas cores Preto ou Amarelo. Qual cor você prefere?', created_at: minsAgo(0.05) },
  ];
  for (const [say, extra] of [['Preto', { salesFlowAction: 'escolher_cor', salesFlowColor: 'Preto' }], ['Preto', {}], ['o preto', { salesFlowAction: 'indefinido' }], ['Preta', {}]]) {
    const store = efHidratar({}, efFoco({ tipo: 'oferta', aguardando: 'cor' }));
    efEscolheuCor(await efPos(say, store, { ...extra, recentMessages }), store, 'Preto', say + ' ' + JSON.stringify(extra));
  }
});

test('v1.2.992: oferta + "sim" → com a cor pendente pergunta a cor; 1 cor usa a única; aguardando confirmação segue a confirmação', { skip }, async () => {
  for (const say of ['sim', 'Sim', 'quero', 'esse', 'quero esse']) {
    const store = efHidratar({}, efFoco({ tipo: 'oferta', aguardando: 'cor' }));
    const r = await efPos(say, store, say === 'sim' ? { salesFlowAction: 'confirmar' } : {});
    assert.equal(r.salesPostListHandled, true, say + ': tem de perguntar a cor');
    assert.equal(efText(r), 'Qual cor você prefere? 😊\n🎨 Preto e Amarelo', say);
    assert.equal(store.salesPostList[efJid].step, 'awaiting_product_choice', say);
  }
  // card do robô/coordenador sem marcador: a última mensagem perguntou a cor
  const semMarca = efFoco({ tipo: 'card', aguardando: null }); delete semMarca.externalFocusV1;
  const store2 = efHidratar({}, semMarca);
  const r2 = await efPos('sim', store2, { recentMessages: [{ direction: 'outbound', text: '📱 Poco X8 Pro 5G — 8GB/256GB\n💰 R$ 2.660,00 à vista no PIX', created_at: minsAgo(0) },
    { direction: 'outbound', text: 'Gostou? 😊\nMe diz a cor que você prefere e eu separo o seu.', created_at: minsAgo(0) }] });
  assert.match(efText(r2), /^Qual cor você prefere\?/);
  // uma cor só em estoque → usa a única e segue o passo de depois da cor
  const soPreto = efX8Pro().map((p) => p.specs.color === 'Amarelo' ? { ...p, stock_quantity: '0' } : p);
  const store3 = efHidratar({}, efFoco({ tipo: 'oferta', aguardando: 'cor' }, soPreto));
  efEscolheuCor(await efPos('sim', store3, {}, rt.products.map((p) => p.id === soPreto.find((x) => x.specs.color === 'Amarelo').id ? { ...p, stock_quantity: '0' } : p)), store3, 'Preto', 'sim com 1 cor');
  // aguardando confirmação (1 cor) → o "sim" segue a confirmação de hoje
  const store4 = efHidratar({}, efFoco({ tipo: 'oferta', aguardando: 'confirmacao' }, soPreto));
  assert.equal(store4.salesPostList[efJid].step, 'awaiting_purchase_confirmation');
  const r4 = await efPos('Sim', store4, { salesFlowAction: 'confirmar' });
  assert.equal(r4.salesPostListStep, 'awaiting_fulfillment');
  assert.match(efText(r4), /Perfeito, separei o seu Poco X8 Pro 5G 8GB\/256GB Preto!/);
});

test('v1.2.992: oferta + cor que não existe em estoque → avisa e mostra as cores disponíveis', { skip }, async () => {
  for (const [say, extra] of [['Azul', {}], ['azul', { salesFlowAction: 'escolher_cor', salesFlowColor: 'Azul' }], ['tem branco?', {}]]) {
    const store = efHidratar({}, efFoco({ tipo: 'card', aguardando: 'cor' }));
    const r = await efPos(say, store, extra);
    assert.equal(r.salesPostListHandled, true, say);
    const cor = say.match(/azul|branco/i)[0];
    assert.equal(efText(r), 'No momento não temos o Poco X8 Pro 5G na cor ' + cor.charAt(0).toUpperCase() + cor.slice(1).toLowerCase()
      + ' 😕\nCores disponíveis:\n🎨 Preto e Amarelo\nQual você prefere?', say);
    assert.equal(store.salesPostList[efJid].step, 'awaiting_product_choice', say);
  }
});

test('v1.2.992: oferta + "me manda a lista" (ou outro modelo) → pedido novo troca o foco, como hoje', { skip }, async () => {
  for (const [say, extra] of [['me manda a lista', { salesFlowAction: 'nova_busca' }], ['me manda a lista', {}], ['tem o redmi 15?', {}], ['quais celulares vocês têm?', {}]]) {
    const store = efHidratar({}, efFoco({ tipo: 'card', aguardando: 'cor' }));
    const r = await efPos(say, store, extra);
    assert.notEqual(r.externalFocusReplyV1, true, say + ': o foco não pode segurar pedido novo');
    assert.notEqual(r.salesPostListHandled, true, say + ': segue para a busca');
  }
  const store = efHidratar({}, efFoco({ tipo: 'card', aguardando: 'cor' }));
  const lista = rtFluxo('Me manda a lista', { classifier: { intencao: 'vendas_produtos', salesSearchQuery: '', salesRequestKind: 'categoria', salesCategoryId: rt.products[0].category_id }, store });
  assert.match(lista.texts.join('\n'), /Segue a lista atualizada/);
  assert.ok(store.salesPostList[rtJid].options.length > 1, 'a lista nova vira o estado');
});

test('v1.2.992 (9159): lista antiga + oferta nova (card do coordenador) + "Amarelo" → cor do aparelho oferecido, não a lista', { skip }, async () => {
  const store = {};
  rtFluxo('Me manda a lista', { classifier: { intencao: 'vendas_produtos', salesSearchQuery: '', salesRequestKind: 'categoria', salesCategoryId: rt.products[0].category_id }, store });
  const antiga = store.salesPostList[rtJid];
  assert.ok(antiga.options.length > 1);
  store.salesPostList[efJid] = JSON.parse(JSON.stringify(antiga)); // a lista das 13:35
  efHidratar(store, efFoco({ tipo: 'card', aguardando: 'cor', origem: 'agente-send' }));
  efEscolheuCor(await efPos('Amarelo', store, { salesFlowAction: 'escolher_cor', salesFlowColor: 'Amarelo' }), store, 'Amarelo', 'Amarelo');
});
