// multi-ask-complement-v1: "C85 5g / Foto / Garantia" responde a garantia E manda foto e preço (Tiago, 23/12).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-multi-ask-complement.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
const IMG = 'https://api.xiaomipetrolina.com.br/images/';
const row = (id, name, color, stock, price, storage = '256GB', extra = {}) => ({ id, sku: id, model_name: name, name, brand: 'Realme', warranty_type: 'brand', price_retail: String(price),
  stock_quantity: String(stock), is_parent: 0, specs: { ram: '8GB', storage, color }, images: [IMG + id + '.jpg'], blueprint_image_url: IMG + 'ficha.jpg', ...extra });
const CATALOG = [row('c85r', 'C85 5G', 'Roxo', 0, 182900), row('c85v', 'C85 5G', 'Verde', 1, 182900), row('x', 'C100x', 'Azul', 2, 169900), row('p', 'C85 Pró', 'Preto', 0, 200000)];
const FEES = Array.from({ length: 12 }, (_, i) => ({ channel: 'presencial', installments: i + 1, applied_fee_pct: String(i) }));
const http = async ({ url }) => (url.includes('/payment-fees') ? FEES : url.includes('/brands') ? [{ name: 'Realme', warranty_days: 365 }]
  : url.includes('/check-video') ? { exists: false } : CATALOG);

async function dividir(conversation, json, { recentes = [], httpRequest = http, comHelpers = true } = {}) {
  const workflow = m.patchWorkflow(JSON.parse(fs.readFileSync(snapshot, 'utf8')));
  const code = workflow.nodes.find((n) => n.name === m.SPLIT).parameters.jsCode;
  const control = { conversation, recentMessages: [...recentes, ['outbound', 'ok', 5]].map(([direction, text, min]) => ({ direction, text, created_at: new Date(Date.now() - min * 60000).toISOString() })) };
  const nodes = { 'Controle Bot - Aplicar Controle': control, 'switc Mensagens': { conversation, remoteJid: 'x@s.whatsapp.net' } };
  const $ = (n) => { if (!nodes[n]) throw new Error('nó não rodou'); return { first: () => ({ json: nodes[n] }) }; };
  const out = await new Function('$', '$json', 'helpers', code)($, { remoteJid: 'x@s.whatsapp.net', ...json }, comHelpers ? { httpRequest } : undefined);
  return out.map((i) => i.json);
}
const GARANTIA = { output: 'O C85 5G tem 1 ano de garantia pelo fabricante. 😊' };

test('conversa do Tiago: garantia + preço + foto só da cor em estoque + ficha', { skip }, async () => {
  const out = await dividir('Boa tarde\nC85 5g\nFoto\nGarantia quanto tempo', GARANTIA);
  assert.match(out[0].message, /1 ano de garantia/);
  assert.match(out[1].message, /C85 5G[\s\S]*R\$\s1\.829,00 à vista no PIX[\s\S]*12x de[\s\S]*Cor: Verde/);
  const fotos = out.filter((i) => i.messageType === 'image');
  assert.deepEqual(fotos.map((i) => i.caption), ['C85 5G 8GB/256GB · Verde', 'Ficha técnica • C85 5G']);
  assert.ok(out.every((i, k) => i.messageIndex === k + 1 && i.totalMessages === out.length));
});

test('foto + 10x no cartão: a tabela saiu, a foto vai junto; garantia + 10x: completa a garantia', { skip }, async () => {
  const tabela = { output: 'C85 5G - 8GB/256GB:[[BR]]' + Array.from({ length: 12 }, (_, i) => (i + 1) + 'x de R$ 200,00').join('[[BR]]') };
  const a = await dividir('c85 5g\nfoto\n10x no cartão', tabela);
  assert.equal(a.filter((i) => i.messageType === 'image').length, 2);
  assert.equal(a.length, 3); // sem repetir preço
  const b = await dividir('c85 5g em 10x no cartão\ne a garantia?', tabela);
  assert.match(b[1].message, /1 ano de garantia pelo fabricante/);
});

test('garantia respondida + parcelas pedidas: a tabela vai junto', { skip }, async () => {
  const out = await dividir('garantia de quanto tempo\nfica quanto em 10x', GARANTIA, { recentes: [['inbound', 'C85 5g', 6]] });
  assert.match(out.at(-1).message, /10x de R\$\s199,36/);
});

test('não acrescenta nada: um pedido só, acessório, PayJoy, dúvida, esgotado, resposta com pergunta ou falha de rede', { skip }, async () => {
  const igual = async (conv, json = GARANTIA, opt) => assert.equal((await dividir(conv, json, opt)).length, 1, conv);
  await igual('C85 5g garantia');
  await igual('capinha do C85 5g foto e garantia');
  await igual('C85 5g no boleto foto e garantia');
  await igual('C85 5G ou C100x\nfoto\ngarantia');
  await igual('c85 pró\nfoto\ngarantia', { output: 'O C85 Pró tem 1 ano de garantia.' });
  await igual('C85 5g\nfoto\ngarantia', { output: 'Qual cor você quer ver? A garantia é de 1 ano.' });
  await igual('C85 5g\nfoto\ngarantia', GARANTIA, { httpRequest: async () => { throw new Error('rede'); } });
  await igual('C85 5g\nfoto\ngarantia', GARANTIA, { comHelpers: false });
});
