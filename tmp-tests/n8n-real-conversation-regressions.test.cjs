// Regra do dono (01/12/2026): toda conversa real que deu errado vira teste PERMANENTE do gate comercial.
// Roda contra o candidato exato (MDV_N8N_SALES_SNAPSHOT). Dados em tmp-tests/fixtures/n8n-real-cases.json, sem dados pessoais.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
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
