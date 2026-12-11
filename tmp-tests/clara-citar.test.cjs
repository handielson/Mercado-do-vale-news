// clara-citar-v1 (11/12/2026): responder CITANDO a mensagem da proposta, sem o número.
const test = require('node:test');
const assert = require('node:assert/strict');
const { citandoProposta, interpretar } = require('../services/claraComandos.cjs');

const PROPOSTA = '🔔 *Alice dos Alertas* · Precisa de você (1 aviso)\n\n🔍 *Sabrina da Seleção* · Proposta em análise #629\n🛍️ Shopee: Bateria\n\n✅ *Correção:* ...\n\n🔢 Nº 1230';
const BLOCO = '✅ *Regina das Regras* · Nova proposta #569\nAnúncio ML: Kit 5 Chave Diplex\n\n🔢 *Escolha o atributo que falta:*\n\nTipo de conexão (pode escrever outro valor):\n1. Rosca\n2. Encaixe\n\nResponda esta mensagem com o número (ex.: 1)';
const OPCOES = '🤝 Reunião · Escolha uma opção #640\n1. Trocar o título\n2. Trocar a foto';
const cit = (texto) => ({ texto, origem: 'citado' });
const ler = (t, ctx) => citandoProposta(interpretar(t), t, ctx);

test('aprovar e recusar citando: o número vem da executar (interp sem número continua igual)', () => {
  assert.deepEqual(ler('aprovar', cit(PROPOSTA)), { acao: 'aprovar', proposta: null });
  assert.equal(ler('recusar, ficou caro', cit(PROPOSTA)).acao, 'recusar');
});

test('bloco de atributo: "2", "opção 2", "1 3" e o valor escrito viram a resposta da proposta citada', () => {
  assert.deepEqual(ler('2', cit(BLOCO)), { acao: 'opcao', proposta: 569, alvo: '569 2' });
  assert.deepEqual(ler('opção 2', cit(BLOCO)), { acao: 'opcao', proposta: 569, alvo: '569 2' });
  assert.deepEqual(ler('1 3', cit(BLOCO)), { acao: 'opcao', proposta: 569, alvo: '569 1 3' });
  assert.deepEqual(ler('combinada', cit(BLOCO)), { acao: 'opcao', proposta: 569, alvo: '569 =combinada' });
  assert.deepEqual(ler('569 1', cit(BLOCO)), { acao: 'opcao', proposta: 569, alvo: '569 1' }, 'com o número continua valendo');
});

test('proposta de opções: "opção 2" ou "aprovar opção 2" citando escolhe a opção', () => {
  assert.deepEqual(ler('opção 2', cit(OPCOES)), { acao: 'aprovar', proposta: 640, opcao: 2 });
  assert.deepEqual(ler('aprovar opcao 1', cit(OPCOES)), { acao: 'aprovar', proposta: 640, opcao: 1 });
});

test('sem citar nada muda; citando mensagem sem proposta, nada muda', () => {
  assert.deepEqual(ler('2', { texto: '', origem: 'nenhum' }), interpretar('2'));
  assert.deepEqual(ler('2', cit('mensagem qualquer')), interpretar('2'));
});

const { createClara } = require('../services/claraComandos.cjs');
const G = '120363111@g.us';
function montar() {
  const fila = [], grupo = [];
  const store = { groups: async () => new Map([[G, 'precisa']]), claim: async () => true, finish: async () => {}, findGroupMessage: async () => null,
    lastNotice: async () => ({ text: PROPOSTA, at: 1 }), pendingQuestion: async () => null, clearPending: async () => {}, saveGroupMessage: async () => {}, findProposalNotice: async () => null };
  const clara = createClara({ store, sendGroup: async (g, t) => { grupo.push(t); }, enqueueAgentCommand: async (c) => { fila.push(c); },
    findAdmin: async () => ({ phone: '5587999996812', label: 'Dono' }), mode: () => 'ligada', logger: { warn() {}, error() {}, info() {} } });
  return { clara, fila, grupo };
}
const ev = (texto, citado) => ({ event: 'messages.upsert', data: { key: { remoteJid: G, id: `M${Math.random()}`, fromMe: false, participant: '5587999996812@s.whatsapp.net' },
  message: { extendedTextMessage: { text: texto, ...(citado ? { contextInfo: { stanzaId: 'AV', quotedMessage: { conversation: citado } } } : {}) } } } });

test('fluxo: "aprovar" citando a proposta vai para a fila com o número dela', async () => {
  const m = montar();
  await m.clara.handleWebhook(ev('aprovar', PROPOSTA));
  assert.deepEqual(m.fila, [{ action: 'aprovar', target: '629' }]);
  assert.match(m.grupo[0], /O número veio do aviso que você respondeu/);
});

test('fluxo: "opção 2" citando a reunião escolhe a opção; "2" citando o bloco responde o atributo', async () => {
  const m = montar();
  await m.clara.handleWebhook(ev('opção 2', OPCOES));
  await m.clara.handleWebhook(ev('2', BLOCO));
  assert.deepEqual(m.fila, [{ action: 'aprovar', target: '640 opcao 2' }, { action: 'opcao', target: '569 2' }]);
});

test('fluxo: "aprovar" SEM citar e sem número pergunta (não usa o último aviso do grupo)', async () => {
  const m = montar();
  await m.clara.handleWebhook(ev('aprovar'));
  assert.equal(m.fila.length, 0);
  assert.match(m.grupo[0], /Qual proposta você quer aprovar\?[\s\S]*Segure a mensagem da proposta → Responder → escreva "aprovar"/);
});
