'use strict';
// paridade-canais-v1 (17/12/2026): WhatsApp e Facebook/Instagram com as mesmas regras; só muda o nome da plataforma.
// Regra do dono: "quando alterar um fluxo, que seja alterado nas 2" → trava em scripts/lib/n8n-paridade-canais.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const P = require('../scripts/lib/n8n-paridade-canais.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const wf = () => JSON.parse(fs.readFileSync(snapshot, 'utf8'));
const code = (w, name) => { const n = w.nodes.find(x => x.name === name); assert.ok(n, 'falta o nó ' + name); return n.parameters.jsCode; };
const run = (src, ctx) => new Function('$json', '$input', '$', '$getWorkflowStaticData', '$env', 'helpers', src)(
  ctx.$json, ctx.$input || { all: () => [] }, ctx.$ || (() => { throw Error('sem nó'); }), ctx.sd || (() => ({})), ctx.$env, ctx.helpers);
const de = map => name => { if (!(name in map)) throw Error('nó não executou: ' + name); return { first: () => ({ json: map[name] }) }; };

// ---------- a trava (fluxos de exemplo, sem snapshot) ----------
const mini = (extra = {}) => ({
  nodes: [
    { name: 'Webhook', type: 'n8n-nodes-base.webhook', parameters: {} },
    { name: 'Meta - Webhook Atendimento', type: 'n8n-nodes-base.webhook', parameters: {} },
    { name: 'Dados', type: 'n8n-nodes-base.code', parameters: { jsCode: 'return [];' } },
    { name: 'Meta - Normalizar entrada', type: 'n8n-nodes-base.code', parameters: { jsCode: 'return [];' } },
    { name: 'Regra', type: 'n8n-nodes-base.code', parameters: { jsCode: extra.regra || "return [{json:{output:'Oi'}}];" } },
    ...(extra.nodes || []),
  ],
  connections: { Webhook: { main: [[{ node: 'Dados', type: 'main', index: 0 }]] }, 'Meta - Webhook Atendimento': { main: [[{ node: 'Meta - Normalizar entrada', type: 'main', index: 0 }]] },
    Dados: { main: [[{ node: extra.waVai || 'Regra', type: 'main', index: 0 }]] }, 'Meta - Normalizar entrada': { main: [[{ node: 'Regra', type: 'main', index: 0 }]] }, ...(extra.connections || {}) },
});
test('trava: regra num nó compartilhado passa', () => { assert.deepEqual(P.analisarParidade(mini()).problemas, []); });
test('trava: regra nova só no WhatsApp barra o deploy', () => {
  const w = mini({ waVai: 'Regra só WhatsApp', nodes: [{ name: 'Regra só WhatsApp', type: 'n8n-nodes-base.code', parameters: { jsCode: 'return [];' } }],
    connections: { 'Regra só WhatsApp': { main: [[{ node: 'Regra', type: 'main', index: 0 }]] } } });
  const r = P.analisarParidade(w);
  assert.equal(r.problemas.length, 1); assert.match(r.problemas[0], /Só o WhatsApp passa por "Regra só WhatsApp"/);
  assert.throws(() => P.assertParidadeCanais(w), /Paridade WhatsApp x Meta quebrada/);
});
test('trava: desvio de canal novo (IF com metaAttendance) barra o deploy', () => {
  const w = mini({ nodes: [{ name: 'Meta - Novo desvio?', type: 'n8n-nodes-base.if', parameters: { conditions: { conditions: [{ leftValue: "={{Boolean($('switc Mensagens').first().json.metaAttendance)}}" }] } } }],
    connections: { Regra: { main: [[{ node: 'Meta - Novo desvio?', type: 'main', index: 0 }]] } } });
  assert.ok(P.analisarParidade(w).problemas.some(p => /Desvio de canal novo "Meta - Novo desvio\?"/.test(p)));
});
test('trava: texto "pelo WhatsApp" fixo em nó compartilhado barra; comentário e "número de WhatsApp" não', () => {
  assert.match(P.analisarParidade(mini({ regra: "return [{json:{output:'Mande a foto pelo WhatsApp'}}];" })).problemas.join(), /cita a plataforma fixa/);
  assert.deepEqual(P.analisarParidade(mini({ regra: "// só no WhatsApp a localização é nativa\nreturn [{json:{output:'Qual número de WhatsApp com DDD?', u:'https://x.y//z'}}];" })).problemas, []);
});
test('trava: nome do canal (WhatsApp / Instagram / Messenger)', () => {
  const nome = sw => new Function('$', P.CANAL_NOME_CODE + '\nreturn canalNomeV1;')(de({ 'switc Mensagens': sw }));
  assert.equal(nome({}), 'WhatsApp');
  assert.equal(nome({ metaAttendance: { channel: 'instagram' } }), 'Instagram');
  assert.equal(nome({ metaAttendance: { channel: 'messenger' } }), 'Messenger');
});

// ---------- o fluxo publicado (snapshot) ----------
const skip = !snapshot && 'sem snapshot do n8n';
const meta = (channel = 'instagram') => {
  const accountId = 'acc1', participantId = 'p1';
  return { channel, surface: 'dm', eventType: 'message', isEcho: false, status: 'captured', accountId, participantId,
    eventKey: crypto.createHash('sha256').update('x').digest('hex'), providerEventId: 'mid.1', text: '', occurredAt: '2026-12-17T20:00:00Z',
    conversationKey: [channel, accountId, participantId, 'dm'].map(encodeURIComponent).join(':') };
};

test('paridade: o fluxo passa na trava (só transporte e desvios com motivo)', { skip }, () => {
  const r = P.assertParidadeCanais(wf());
  assert.deepEqual(r.soMeta.filter(n => !P.TRANSPORTE.meta[n]), []);
});

test('paridade: áudio do Meta entra na mesma transcrição do WhatsApp', { skip }, () => {
  const w = wf();
  assert.deepEqual(w.connections['Meta - Normalizar entrada'].main[0].map(e => e.node), ['Audio - Precisa transcrever?']);
  assert.match(code(w, 'Audio - Resolver transcricao'), /\$\('Audio - Precisa transcrever\?'\)\.first\(\)\.json/);
  const [{ json }] = run(code(w, 'Meta - Normalizar entrada'), { $json: { body: { metaAttendance: meta('messenger'), conversationEventVersion: 5,
    metaAudio: { data: 'AAAAGGZ0eXBtcDQy', mimeType: 'audio/mp4', fileName: 'meta-audio.mp4' } } } });
  assert.equal(json.needsAudioTranscription, true); assert.equal(json.fromMe, false);
  assert.equal(json.messageType, 'audioMessage'); assert.equal(json.audioBase64, 'AAAAGGZ0eXBtcDQy'); assert.equal(json.audioFileName, 'meta-audio.mp4');
  // texto continua como antes
  const [{ json: t }] = run(code(w, 'Meta - Normalizar entrada'), { $json: { body: { metaAttendance: { ...meta(), text: 'Tem Redmi?' }, conversationEventVersion: 5 } } });
  assert.equal(t.messageType, 'conversation'); assert.equal(t.conversation, 'Tem Redmi?'); assert.equal(t.needsAudioTranscription, undefined);
  // sem texto, sem imagem e sem áudio continua recusado
  assert.throws(() => run(code(w, 'Meta - Normalizar entrada'), { $json: { body: { metaAttendance: meta(), conversationEventVersion: 5 } } }), /unsupported_meta_text/);
});

test('paridade: imagem usa um nó só nos 2 canais (visão da IA também no Instagram)', { skip }, async () => {
  const w = wf();
  for (const n of ['Meta - Preparar print PayJoy', 'Meta - Imagem sem contexto?', 'Meta - Preparar contato?']) assert.ok(!w.nodes.some(x => x.name === n), 'sobrou ' + n);
  assert.deepEqual(w.connections['Controle Bot - Bloqueado?'].main[1].map(e => e.node), ['WhatsApp - Preparar print PayJoy']);
  assert.deepEqual(w.connections['WhatsApp - Preparar print PayJoy'].main[0].map(e => e.node), ['WhatsApp - Imagem sem contexto?']);
  const src = code(w, 'WhatsApp - Preparar print PayJoy');
  assert.doesNotMatch(P.semComentarios(src), /no WhatsApp|pelo WhatsApp/);
  const ig = { metaAttendance: { ...meta(), channel: 'instagram' }, channel: 'instagram', remoteJid: 'meta:instagram:acc1:p1:dm', metaImageReceived: true, metaOriginalCaption: '',
    conversation: '[Imagem recebida]', payjoyImageBase64: 'iVBORw0KGgo=', payjoyImageMimeType: 'image/png', recentMessages: [], messageId: 'mid.1' };
  const $ = de({ 'switc Mensagens': ig });
  // com a IA: lê o celular da foto no Instagram, como no WhatsApp; e não tenta baixar pela Evolution
  const chamadas = [];
  const helpers = { httpRequest: async r => { chamadas.push(r.url); return { choices: [{ message: { content: JSON.stringify({ tipo: 'celular', confianca: 0.9, marca: 'Xiaomi', modelo: 'Redmi 15C', memoria: '256GB' }) } }] }; } };
  const [{ json: v }] = await run(src, { $json: ig, $, sd: () => ({}), $env: { OPENAI_API_KEY: 'sk-test', EVOLUTION_SERVER_URL: 'https://evo' }, helpers });
  assert.equal(v.imageVisionV1.tipo, 'celular'); assert.match(v.conversation, /Vocês têm o Xiaomi Redmi 15C 256GB\?/);
  assert.equal(v.whatsappImageNeedsContext, false); assert.deepEqual(chamadas, ['https://api.openai.com/v1/chat/completions']);
  // comprovante no Messenger: aviso ao grupo diz o canal certo, sem telefone inventado
  const ms = { ...ig, metaAttendance: { ...meta('messenger') }, channel: 'messenger' };
  const corpos = [];
  const helpers2 = { httpRequest: async r => { if (/openai/.test(r.url)) return { choices: [{ message: { content: JSON.stringify({ tipo: 'comprovante', confianca: 0.95, valor: 'R$ 100,00' }) } }] }; corpos.push(r.body); return {}; } };
  const [{ json: c }] = await run(src, { $json: ms, $: de({ 'switc Mensagens': ms }), sd: () => ({}), $env: { OPENAI_API_KEY: 'sk-test', EVOLUTION_SERVER_URL: 'https://evo' }, helpers: helpers2 });
  assert.match(c.salesOrderSummary, /pelo Messenger/); assert.match(corpos[0].text, /Comprovante recebido no Messenger/); assert.doesNotMatch(corpos[0].text, /\(\d+\)/);
  // sem a IA: a mesma pergunta do WhatsApp
  const [{ json: s }] = await run(src, { $json: ig, $, sd: () => ({}), $env: {}, helpers: {} });
  assert.equal(s.whatsappImageNeedsContext, true); assert.match(s.output, /Ela é o resultado da análise da PayJoy\?/);
  // PayJoy na legenda → segue como print nos 2 canais
  const [{ json: pj }] = await run(src, { $json: { ...ig, metaOriginalCaption: 'resultado payjoy' }, $, sd: () => ({}), $env: {}, helpers: {} });
  assert.equal(pj.payjoyPrint, true);
});

test('paridade: textos citam o canal da conversa, não "pelo WhatsApp" fixo', { skip }, () => {
  const w = wf();
  const pos = code(w, 'Vendas - Verificar Pos Lista');
  assert.doesNotMatch(P.semComentarios(pos), /pelo WhatsApp/);
  assert.match(pos, /não consigo mandar todas as fotos de uma vez pelo ' \+ canalNomeV1/);
  assert.match(JSON.stringify(w.nodes.find(n => n.name === 'Agente Geral - Atendimento').parameters), /essa analise por mensagem\./);
  assert.match(JSON.stringify(w.nodes.find(n => n.name === 'Especialista - Vendas').parameters), /Separe as mensagens com exatamente \[\[MSG\]\]/);
});

test('paridade: lista de celulares no Meta pede o mesmo lembrete de 10 min do WhatsApp', { skip }, () => {
  const w = wf();
  const sw = { metaAttendance: { eventKey: 'k', conversationKey: 'c' } };
  const $ = de({ 'switc Mensagens': sw, 'Controle Bot - Buscar Controle': { metaAttendanceOk: true }, 'Estado Conversa - Persistir': { metaAttendanceOk: true }, 'Estado Conversa - Preparar': {} });
  const itens = (ok) => ({ all: () => [{ json: { message: 'Lista', messageIndex: 1, totalMessages: 2 } },
    { json: { message: 'Qual te interessa?', messageIndex: 2, totalMessages: 2, phoneCatalogFollowupEligible: ok, phoneCatalogFollowupToken: ok ? 't:1:5' : '' } }] });
  const [{ json: com }] = run(code(w, 'Meta - Agregar resposta'), { $json: {}, $input: itens(true), $ });
  assert.deepEqual(com.followups, [{ kind: 'phone_catalog' }]); assert.equal(com.messages.length, 2);
  const [{ json: sem }] = run(code(w, 'Meta - Agregar resposta'), { $json: {}, $input: itens(false), $ });
  assert.deepEqual(sem.followups, []);
});

test('paridade: print recusado por conflito de estado tem a mesma proteção nos 2 canais', { skip }, () => {
  assert.match(code(wf(), 'Estado Conversa - Restaurar'), /prepared\.whatsappImageReceived===true\|\|prepared\.metaImageReceived===true/);
});

test('trava no deploy: todo deploy do bot grava pelo casSql e ele recusa fluxo com os canais diferentes', { skip }, () => {
  const { casSql, WORKFLOW_ID } = require('../scripts/deploy-n8n-meta-attendance.cjs');
  const w = wf();
  const snap = x => ({ workflow: { ...x, id: WORKFLOW_ID, active: true, versionId: 'v1', activeVersionId: 'v1' }, entity: { nodes: x.nodes, connections: x.connections } });
  assert.match(casSql(snap(w), w, w), /BEGIN;/);
  // alguém põe uma regra nova só no caminho do WhatsApp → o deploy para
  const quebrado = structuredClone(w);
  quebrado.nodes.push({ name: 'Regra nova só WhatsApp', type: 'n8n-nodes-base.code', parameters: { jsCode: 'return $input.all();' } });
  const saida = quebrado.connections['Rajada - Aguardar 10s'].main[0];
  quebrado.connections['Rajada - Aguardar 10s'].main[0] = [{ node: 'Regra nova só WhatsApp', type: 'main', index: 0 }];
  quebrado.connections['Regra nova só WhatsApp'] = { main: [saida] };
  assert.throws(() => casSql(snap(w), w, quebrado), /Só o WhatsApp passa por "Regra nova só WhatsApp"/);
  // voltar o que estava no ar (rollback) não é bloqueado
  assert.match(casSql(snap(w), w, quebrado, { rollback: true }), /BEGIN;/);
});
