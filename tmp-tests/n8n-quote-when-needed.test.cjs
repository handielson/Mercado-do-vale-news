// quote-when-needed-v1: responder marcando a mensagem do cliente só quando precisa.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-quote-when-needed.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';

// roda o nó "Dividir mensagens" com uma conversa de mentira
function run(workflow, { output, conversation, rows, burst = 1, meta = false, extra = {} }) {
  const code = workflow.nodes.find((n) => n.name === m.NODE).parameters.jsCode;
  const nodes = {
    'switc Mensagens': { conversation, messageId: 'WA-CLIENTE-1', remoteJid: '5587000000000@s.whatsapp.net', Instancia: 'mdv', metaAttendance: meta },
    'Controle Bot - Aplicar Controle': { conversation, recentMessages: rows },
    'Rajada - Juntar mensagens': { burstCountV1: burst },
    'Resolver Acao de Conversacao': {}, 'Contato - Resolver': {}, 'Contato - Preparar': {},
  };
  const $ = (name) => ({ first: () => { if (!(name in nodes)) throw new Error('sem nó ' + name); return { json: nodes[name] }; } });
  return new Function('$json', '$', code)({ output, messageId: 'WA-CLIENTE-1', ...extra }, $).map((i) => i.json);
}
const t = (min) => new Date(Date.now() - min * 60000).toISOString();
const quoted = (items) => items.filter((i) => i.replyToWaMessageId).map((i) => [i.messageIndex, i.replyToWaMessageId, i.replyToText]);

test('Daysa (01/12): escreveu enquanto o robô mandava a lista → a resposta marca a mensagem dela', { skip }, () => {
  const wf = m.patchWorkflow(JSON.parse(fs.readFileSync(snapshot, 'utf8')));
  const rows = [
    { direction: 'inbound', text: '[Imagem recebida]', created_at: t(3.4) },
    { direction: 'outbound', text: 'A PayJoy aprovou R$ 1.600,00', created_at: t(3) },
    { direction: 'outbound', text: 'lista parte 12', created_at: new Date(Date.parse(t(2)) - 4000).toISOString() },
    { direction: 'inbound', text: 'Só faz no cartão', created_at: t(2) },
    { direction: 'outbound', text: 'Esses são os aparelhos dentro do valor aprovado...', created_at: new Date(Date.parse(t(2)) + 6000).toISOString() },
  ];
  const items = run(wf, { output: 'Não precisa de cartão![[MSG]]Com sua aprovação...', conversation: 'Só faz no cartão', rows });
  assert.deepEqual(quoted(items), [[1, 'WA-CLIENTE-1', 'Só faz no cartão']]);
});

test('Gildson (01/12): duas mensagens seguidas (rajada) → marca a mais recente', { skip }, () => {
  const wf = m.patchWorkflow(JSON.parse(fs.readFileSync(snapshot, 'utf8')));
  const rows = [
    { direction: 'outbound', text: 'Boa tarde, Gildson!', created_at: t(5) },
    { direction: 'inbound', text: 'É tudo mas bases dos 1.000', created_at: t(2) },
    { direction: 'inbound', text: 'Queria algo mais em conta abaixo dos 1.000 kkkkk', created_at: t(1.7) },
  ];
  const items = run(wf, { output: 'Separei os abaixo de R$ 1.000:', conversation: 'Queria algo mais em conta abaixo dos 1.000 kkkkk', rows, burst: 2 });
  assert.deepEqual(quoted(items), [[1, 'WA-CLIENTE-1', 'Queria algo mais em conta abaixo dos 1.000 kkkkk']]);
});

test('conversa rápida normal (cliente, robô responde, cliente de novo em menos de 3 min) não marca', { skip }, () => {
  const wf = m.patchWorkflow(JSON.parse(fs.readFileSync(snapshot, 'utf8')));
  const rows = [
    { direction: 'inbound', text: 'oi', created_at: t(2.5) },
    { direction: 'outbound', text: 'Boa tarde! Tudo bem?', created_at: t(2) },
    { direction: 'outbound', text: 'Como posso ajudar?', created_at: new Date(Date.parse(t(2)) + 5000).toISOString() },
    { direction: 'inbound', text: 'tem o redmi 15c?', created_at: t(1) },
  ];
  assert.deepEqual(quoted(run(wf, { output: 'Temos sim!', conversation: 'tem o redmi 15c?', rows })), []);
});

test('conversa normal (uma mensagem, robô quieto) não marca; canal Meta e imagem nunca marcam', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const wf = m.patchWorkflow(before);
  const rows = [{ direction: 'outbound', text: 'Oi!', created_at: t(10) }, { direction: 'inbound', text: 'tem o redmi 15c?', created_at: t(1) }];
  assert.deepEqual(quoted(run(wf, { output: 'Temos sim!', conversation: 'tem o redmi 15c?', rows })), []);
  const rowsMix = [{ direction: 'outbound', text: 'lista 1', created_at: new Date(Date.parse(t(2)) - 5000).toISOString() }, { direction: 'inbound', text: 'Só faz no cartão', created_at: t(2) }, { direction: 'outbound', text: 'lista 2', created_at: new Date(Date.parse(t(2)) + 5000).toISOString() }];
  assert.deepEqual(quoted(run(wf, { output: 'Não!', conversation: 'Só faz no cartão', rows: rowsMix, meta: true })), []);
  assert.deepEqual(quoted(run(wf, { output: 'x', conversation: '[Imagem recebida]', rows: rowsMix })), []);
  // o mesmo caso sem o patch: nada marcado (era o defeito) — só dá para conferir com um snapshot anterior à v1
  if (!JSON.stringify(before).includes(m.MARK)) assert.deepEqual(quoted(run(before, { output: 'Não!', conversation: 'Só faz no cartão', rows: rowsMix })), []);
});

test('marcação definida antes (garantia) continua mandando; só o nó Dividir mensagens muda; idempotente', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const wf = m.patchWorkflow(before);
  const rows = [{ direction: 'inbound', text: 'garantia?', created_at: t(1) }];
  const items = run(wf, { output: 'A garantia é de 1 ano.', conversation: 'garantia?', rows, extra: { replyToWaMessageId: 'WA-OUTRA', replyToText: 'e a garantia?' } });
  assert.deepEqual(quoted(items), [[1, 'WA-OUTRA', 'e a garantia?']]);
  assert.deepEqual(m.patchWorkflow(wf), wf);
  // snapshot anterior à v1: só o nó Dividir mensagens muda; snapshot que já tem a v1 (produção): nada muda
  assert.deepEqual(wf.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), JSON.stringify(before).includes(m.MARK) ? [] : [m.NODE]);
  assert.deepEqual(wf.connections, before.connections);
});
