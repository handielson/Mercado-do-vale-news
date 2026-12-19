// burst-question-model-number-v1: "poco 71" acha o Poco C71; "?" no fim da rajada não derruba a resposta (conversa do Natan, 19/12).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-burst-question-model-number.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';

const NOMES = ['Poco C71', 'Poco C95 Pro', 'Redmi 15', 'Redmi A4 5G', 'Realme Note 80S', 'Realme C73', 'Samsung A07', 'Oukitel C17 Plus'];

test('marca + número sem a letra acha o código da marca', () => {
  assert.deepEqual(m.brandNumberCodesV1('O poco 71 tá quanto,?', NOMES), ['c71']);
  assert.deepEqual(m.brandNumberCodesV1('realme 80', NOMES), ['80s']);
  assert.deepEqual(m.brandNumberCodesV1('samsung 07', NOMES), ['a07']);
  assert.deepEqual(m.brandNumberCodesV1('poco 73', NOMES), []); // C73 é Realme, não Poco
  assert.deepEqual(m.brandNumberCodesV1('poco 128gb', NOMES), []); // memória não é modelo
  assert.deepEqual(m.brandNumberCodesV1('quero um de 71 reais', NOMES), []); // sem marca
});

function aplicar(workflow, { burstCount, rows, original }) {
  const code = workflow.nodes.find((n) => n.name === m.APLICAR).parameters.jsCode;
  const checks = [{ json: { rows } }];
  const nodes = {
    'Loop - Enviar mensagens em ordem': [{ json: original }],
    'Dividir mensagens': [{ json: original }],
    'Rajada - Juntar mensagens': [{ json: { burstMergeV1: true, burstCountV1: burstCount } }],
    'switc Mensagens': [{ json: {} }],
  };
  const $ = (name) => { if (!nodes[name]) throw new Error('nó não rodou'); return { all: () => nodes[name], first: () => nodes[name][0], isExecuted: true }; };
  return new Function('$input', '$', `return (async () => { ${code} })()`)({ all: () => checks }, $);
}

const at = (s) => `2026-12-19T18:${s}.000Z`;
const ROWS = [
  { direction: 'inbound', message_text: 'O poco 71 tá quanto,?', wa_message_id: 'A0', created_at: at('50:07') },
  { direction: 'outbound', message_text: 'lista', source_node: 'Controle Bot - Registrar Saida', created_at: at('51:30') },
  { direction: 'inbound', message_text: 'O poco c71', wa_message_id: 'A1', created_at: at('52:24') },
  { direction: 'inbound', message_text: 'Pode me mandar foto,', wa_message_id: 'A2', created_at: at('52:29') },
  { direction: 'inbound', message_text: '?', wa_message_id: 'A3', created_at: at('52:31') },
];
const FOTO = { message: 'Poco C71 - 4GB/128GB - Azul', caption: 'Poco C71 - 4GB/128GB - Azul', messageType: 'image', messageIndex: 1, totalMessages: 5, inboundWaMessageId: 'A3' };

test('rajada que termina em "?" manda as fotos; "?" solto continua sem resposta própria', { skip }, async () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  assert.equal((await aplicar(before, { burstCount: 3, rows: ROWS, original: FOTO })).length, 0); // o defeito, reproduzido
  assert.equal((await aplicar(after, { burstCount: 3, rows: ROWS, original: FOTO })).length, 1);
  assert.equal((await aplicar(after, { burstCount: 1, rows: ROWS, original: FOTO })).length, 0); // "?" sozinho segue como antes
  assert.equal(m.patchWorkflow(after).nodes.find((n) => n.name === m.APLICAR).parameters.jsCode, after.nodes.find((n) => n.name === m.APLICAR).parameters.jsCode);
});

test('Contexto Produtos recebe a busca por marca + número só quando nenhum código foi reconhecido', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const code = m.patchWorkflow(before).nodes.find((n) => n.name === m.CONTEXTO).parameters.jsCode;
  assert.match(code, /if \(!modelTokensV1\.length && requestedDeviceModelQuery\) modelTokensV1\.push\(\.\.\.brandNumberCodesV1\(/);
  assert.ok(code.indexOf('const brandNumberCodesV1') > code.indexOf('const modelTokensV1') && code.indexOf('const brandNumberCodesV1') < code.indexOf('const modelTokenMatchesV1'));
});
