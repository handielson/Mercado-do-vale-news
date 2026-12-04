// image-vision-v1: teste com ENTRADA REAL — entrada do "WhatsApp - Preparar print PayJoy" das execuções 79407 (comprovante de Pix),
// 79372 ("Vocês vendem esse conversor" + foto), 78969 ("Bom dia" + foto do receptor) e 78843 ("Boa tarde" + tela da PayJoy), com a
// resposta real do gpt-6-luna gravada no teste ao vivo (04/12). Exige MDV_N8N_SALES_SNAPSHOT (fluxo antes do patch) e
// MDV_N8N_EXEC_IMAGES (JSON local, fora do repositório: {id:{input, openai}}).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-image-vision.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_IMAGES: execFile } = process.env;
const skip = !(snapshot && execFile) && 'sem snapshot/execução real';
const LEGACY = /^Recebi sua imagem 😊 Ela é o resultado da análise da PayJoy\?/;
const ENV = { OPENAI_API_KEY: 'sk-test', EVOLUTION_SERVER_URL: 'https://evo.test', EVOLUTION_API_KEY: 'evo-test' };
const load = () => { const before = JSON.parse(fs.readFileSync(snapshot, 'utf8')); return { before, after: m.patchWorkflow(before), ex: JSON.parse(fs.readFileSync(execFile, 'utf8')) }; };
async function prep(w, input, { openai, media, store = {}, rows, helpers: useHelpers = true } = {}) {
  const calls = [];
  const helpers = { httpRequest: async (o) => { calls.push(o);
    if (/openai\.com/.test(o.url)) { if (openai instanceof Error) throw openai; return openai; }
    if (/getBase64FromMediaMessage/.test(o.url)) return media || {};
    if (/sendText/.test(o.url)) return { key: { id: 'x' } };
    throw new Error('url inesperada ' + o.url); } };
  const $ = (n) => ({ first: () => { if (n === 'Rajada - Buscar mensagens' && rows) return { json: { rows } }; throw new Error('nó ' + n); } });
  const code = w.nodes.find((n) => n.name === m.PREP).parameters.jsCode;
  const res = await new Function('$', '$json', '$getWorkflowStaticData', 'helpers', '$env', code)($, JSON.parse(JSON.stringify(input)), () => store,
    useHelpers ? helpers : undefined, useHelpers ? ENV : undefined);
  return { out: res[0]?.json, calls };
}

test('antes (79407/79372/78969/78843): toda imagem sem PayJoy recebia a pergunta da PayJoy', { skip }, async () => {
  const { before, ex } = load();
  for (const id of Object.keys(ex)) assert.match((await prep(before, ex[id].input, { openai: ex[id].openai })).out.output, LEGACY, id);
});

test('79407 comprovante de Pix: resposta curta sem confirmar, atendente e aviso no grupo 💬 Atendimento com valor/data/nome', { skip }, async () => {
  const { after, ex } = load();
  const { out, calls } = await prep(after, ex['79407'].input, { openai: ex['79407'].openai });
  assert.equal(out.output, 'Recebi seu comprovante ✅[[BR]]Nossa equipe vai conferir o pagamento e te responde por aqui.');
  assert.doesNotMatch(out.output, /confirmad|aprovad|pagamento (?:foi )?recebido/i);
  assert.equal(out.whatsappImageNeedsContext, true);
  assert.equal(out.salesOrderNeedsHandoff, true);
  assert.equal(out.imageVisionHandoffV1, 'comprovante');
  assert.match(out.salesOrderSummary, /R\$ 167,33/);
  const group = calls.find((c) => /sendText/.test(c.url));
  assert.equal(group.body.number, m.GROUP_JID);
  assert.match(group.body.text, /Comprovante recebido[\s\S]*Valor: R\$ 167,33[\s\S]*Data: [\s\S]*não confirmou/);
  assert.equal(out.imageVisionGroupNotifiedV1, true);
  assert.equal(out.payjoyImageBase64, undefined);
  assert.ok(out.imageVisionV1.usage.prompt_tokens > 0 && out.imageVisionV1.usage.completion_tokens > 0, 'tokens gravados');
});

test('79372 legenda + foto do conversor: legenda e imagem juntas seguem a busca normal', { skip }, async () => {
  const { after, ex } = load();
  const { out } = await prep(after, ex['79372'].input, { openai: ex['79372'].openai });
  assert.equal(out.whatsappImageNeedsContext, false);
  assert.equal(out.output, undefined);
  assert.match(out.conversation, /^Vocês vendem esse conversor\n\(foto enviada: Conversor AV para HDMI/);
});

test('78969 "Bom dia" + foto do receptor: vira a pergunta do produto, saudação mantida', { skip }, async () => {
  const { after, ex } = load();
  const { out } = await prep(after, ex['78969'].input, { openai: ex['78969'].openai });
  assert.equal(out.whatsappImageNeedsContext, false);
  assert.match(out.conversation, /^Bom dia\nVocês têm este produto: .*WS-6933\?$/);
});

test('78843 "Boa tarde" + tela de propaganda: resposta curta, sem atendente e sem inventar', { skip }, async () => {
  const { after, ex } = load();
  const { out } = await prep(after, ex['78843'].input, { openai: ex['78843'].openai });
  assert.equal(out.whatsappImageNeedsContext, true);
  assert.match(out.output, /^Recebi (?:sua imagem|seu print da PayJoy) 😊\[\[BR\]\]/);
  assert.notEqual(out.salesOrderNeedsHandoff, true);
});

test('não quebrar: print com contexto da PayJoy segue o leitor atual sem chamar a visão; erro ou sem chave → pergunta antiga', { skip }, async () => {
  const { after, ex } = load();
  const input = ex['79407'].input;
  const store = { payjoyByJid: { [input.remoteJid]: { status: 'awaiting_result', updatedAt: Date.now() - 60000 } } };
  const pj = await prep(after, input, { openai: ex['79407'].openai, store });
  assert.equal(pj.out.payjoyPrint, true); assert.equal(pj.calls.length, 0); assert.ok(pj.out.payjoyImageBase64);
  const err = await prep(after, input, { openai: new Error('timeout') });
  assert.match(err.out.output, LEGACY); assert.equal(err.out.imageVisionV1.status, 'erro');
  const sync = await prep(after, input, { helpers: false });
  assert.match(sync.out.output, LEGACY);
});
