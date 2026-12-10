// #554: a PayJoy tem parcelas quinzenais e a resposta de formas de pagamento precisa dizer isso.
// Caminho real desta pergunta: Pagamento - Politica → Dividir mensagens.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
let wfCache;
const code = (name) => (wfCache ||= JSON.parse(fs.readFileSync(snapshot, 'utf8'))).nodes.find((n) => n.name === name).parameters.jsCode;

const QUINZENAL = '📅 Na PayJoy as parcelas são quinzenais (a cada 15 dias).';
const LINK = 'https://www.payjoy.com/br/teste';
const PERGUNTA = 'Quais são as formas de pagamento e parcelamento?';

function pagamento(conversation, extra = {}) {
  const source = { conversation, remoteJid: '5500000000554@s.whatsapp.net', recentMessages: [], ...extra };
  const $ = () => ({ first: () => ({ json: source }) });
  const store = {};
  return new Function('$', '$json', '$getWorkflowStaticData', code('Pagamento - Politica'))($, { payjoy_analysis_url: LINK }, () => store)[0].json.output;
}

function dividir(conversation, output) {
  const nodes = {
    'switc Mensagens': { conversation, messageId: 'FAKE-554', remoteJid: '5500000000554@s.whatsapp.net', Instancia: 'mdv', clienteNome: 'Cliente' },
    'Controle Bot - Aplicar Controle': { conversation, recentMessages: [] },
    'Resolver Acao de Conversacao': {}, 'Contato - Resolver': {}, 'Contato - Preparar': {},
  };
  const $ = (name) => ({ first: () => { if (!(name in nodes)) throw new Error('sem nó ' + name); return { json: nodes[name] }; } });
  return new Function('$json', '$', code('Dividir mensagens'))({ output, clienteNome: 'Cliente' }, $).map((i) => i.json.message);
}

const conversa = (texto, extra) => dividir(texto, pagamento(texto, extra));
const card = () => {
  const found = conversa(PERGUNTA).filter((m) => /PayJoy/.test(m));
  assert.equal(found.length, 1, 'o card sai numa mensagem só: ' + JSON.stringify(found));
  return found[0];
};

test('#554: formas de pagamento e parcelamento informa cartão e PayJoy quinzenal, antes da oferta do link', { skip }, () => {
  const msg = card();
  for (const item of [/Estas são as formas de pagamento e parcelamento 👇/, /Cartão de crédito/, /12x na maquininha/,
    /Não aceitamos cartão virtual nem pagamento por link/, /PayJoy/, /boleto ou Pix/, /quinzenais \(a cada 15 dias\)/,
    /entrada.*custo total.*análise de crédito/, /Quer que eu envie o link/]) assert.match(msg, item);
  assert.ok(msg.indexOf(QUINZENAL) < msg.indexOf('Quer que eu envie o link'));
});

test('#554 quebras: cada linha na sua própria linha e blocos na mesma mensagem com linha em branco', { skip }, () => {
  const blocos = card().split('\n\n').map((b) => b.split('\n'));
  assert.equal(blocos.length, 3, JSON.stringify(blocos));
  assert.deepEqual(blocos[0], ['Estas são as formas de pagamento e parcelamento 👇']);
  assert.deepEqual(blocos[1].map((l) => [...l][0]), ['💳', '✅', '📋', '🚫']);
  assert.equal(blocos[2].length, 4, JSON.stringify(blocos[2]));
  assert.match(blocos[2][0], /^Via Boleto:/);
  assert.equal(blocos[2][1], QUINZENAL);
  assert.match(blocos[2][2], /^A entrada/);
  assert.match(blocos[2][3], /^Quer que eu envie o link/);
});

test('#554: outras respostas que explicam a PayJoy ou oferecem o link também dizem que é quinzenal', { skip }, () => {
  for (const texto of ['Quais formas de pagamento?', 'vocês aceitam boleto?', 'esses preços são no boleto?', 'tem payjoy?',
    'qual a entrada na payjoy?', 'que documento preciso pra payjoy?', 'quero comprar pela payjoy']) {
    const out = conversa(texto).join('\n');
    assert.equal(out.split(QUINZENAL).length - 1, 1, texto + ' → ' + out);
    assert.doesNotMatch(out, /\|/, texto + ' → ' + out);
  }
});

test('#554 / não quebrar: a mensagem do link continua igual e a pergunta só de cartão não ganha PayJoy', { skip }, () => {
  const claro = conversa('Ss', { payjoyLinkReply: { decision: 'request', confidence: 0.99 }, payjoyLinkContext: { referenciaDisponivel: true } });
  const at = claro.indexOf(LINK);
  assert.ok(at > 0, JSON.stringify(claro));
  assert.match(claro[at - 1], /Claro! 😊\nVocê faz a análise diretamente com a PayJoy e preenche seus dados no site deles, pelo link abaixo: 👇$/);
  const completo = conversa('quero comprar pela payjoy');
  assert.match(completo[completo.indexOf(LINK) - 1], /pelo link abaixo: 👇$/);
  const cartao = conversa('parcela no cartão?').join('\n');
  assert.match(cartao, /12x na maquininha/);
  assert.doesNotMatch(cartao, /PayJoy/);
});
