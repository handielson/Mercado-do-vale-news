// photo-video-once-v1: foto de um celular específico manda o vídeo; ficha/foto sem repetir; fechamento claro.
// MDV_N8N_SALES_SNAPSHOT = fluxo ativo; MDV_N8N_EXEC_REGINA = execution_data da execução 78824 (caso Regina, 01/12).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-photo-video-once.cjs');
const runPosLista = require('./n8n-run-pos-lista.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT; const exec = process.env.MDV_N8N_EXEC_REGINA;
const skip = !(snapshot && exec) && 'sem snapshot/execução do n8n';
const load = () => JSON.parse(fs.readFileSync(snapshot, 'utf8'));
const view = (r) => (r[0].json.messages || []).map((x) => [x.type, x.caption || x.text || '']);
const pick = (numbers) => (rd) => { const j = rd['Parse Classificacao'][0].data.main[0][0].json; j.salesFlowItemNumbers = numbers; j.salesFlowItemNumber = numbers[0]; };
// /check-video de mentira: todo SKU tem vídeo.
function fakeVideoHelpers(calls) {
  return { httpRequest: async (o) => {
    if (o.url.includes('/check-video')) { calls.push('check'); const sku = new URL(o.url).searchParams.get('sku'); return { exists: true, url: 'https://videos.mercadodovale.com.br/' + sku + '.mp4' }; }
    const r = await fetch(o.url, { headers: o.headers }); const body = await r.json();
    return o.returnFullResponse ? { statusCode: r.status, headers: {}, body } : body;
  } };
}

test('Regina: 15C em duas versões → ficha uma vez, uma foto de cada cor, o vídeo do 15C (de outra variação, como no site), pergunta se é o 15C', { skip }, async () => {
  const raw = load();
  const before = view(await runPosLista(raw, exec));
  if (!JSON.stringify(raw).includes(m.MARK)) assert.equal(before.filter(([t, c]) => t === 'image' && /^Redmi 15C - 4GB/.test(c)).length + before.filter(([t, c]) => t === 'image' && /^Redmi 15C - 8GB/.test(c)).length, 2, 'antes: ficha repetida');
  const after = view(await runPosLista(m.patchWorkflow(load()), exec));
  assert.deepEqual(after, [
    ['image', 'Ficha técnica • Redmi 15C'],
    ['image', 'Redmi 15C - 4GB/256GB - Azul'],
    ['image', 'Redmi 15C - 8GB/256GB - Laranja'],
    ['video', 'Vídeo do Redmi 15C'],
    ['text', 'Quer seguir com o Redmi 15C ou prefere ver outro da lista? 😊'],
  ]);
});

test('com vídeo cadastrado: um vídeo só, depois das fotos', { skip }, async () => {
  const calls = [];
  const after = view(await runPosLista(m.patchWorkflow(load()), exec, { helpers: fakeVideoHelpers(calls) }));
  assert.deepEqual(after.map(([t]) => t), ['image', 'image', 'image', 'video', 'text']);
  assert.equal(after[3][1], 'Vídeo do Redmi 15C');
});

test('modelos diferentes: sem vídeo e nem consulta de vídeo; fechamento de antes', { skip }, async () => {
  const calls = [];
  const after = view(await runPosLista(m.patchWorkflow(load()), exec, { helpers: fakeVideoHelpers(calls), mutate: pick([2, 23]) }));
  assert.ok(!after.some(([t]) => t === 'video'));
  assert.ok(!calls.includes('check'));
  assert.equal(after.at(-1)[1], 'Se quiser continuar com algum deles, me diga o numero e a cor. 😊');
  assert.ok(after.some(([, c]) => /^Redmi 15C/.test(c)) && after.some(([, c]) => /^C17 Plus/.test(c)));
});

test('um item só (C17 Plus, vídeo real no catálogo): fotos das cores e o vídeo', { skip }, async () => {
  const after = view(await runPosLista(m.patchWorkflow(load()), exec, { mutate: pick([23]) }));
  assert.equal(after.filter(([t]) => t === 'video').length, 1, JSON.stringify(after));
  const iv = after.findIndex(([t]) => t === 'video');
  assert.ok(after.slice(0, iv).some(([t]) => t === 'image'));
});

test('só o nó Pos Lista muda; idempotente; ligações iguais', { skip }, () => {
  const before = load(); const wf = m.patchWorkflow(before);
  assert.equal(JSON.stringify(m.patchWorkflow(wf)), JSON.stringify(wf));
  assert.deepEqual(wf.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.NODE]);
  assert.deepEqual(wf.connections, before.connections);
});
