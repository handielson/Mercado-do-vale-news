// installment-focus-quote-v1: "cartão em 10", "10x" e "10x cartão de crédito" mandam a tabela do aparelho da conversa (Tiago, 23/12).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../scripts/n8n-installment-focus-quote.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const short = (t, recent = [], step = '') => m.shortInstallmentV1(norm(t), recent.map(norm), step);

test('lê o número de parcelas sem o x', () => {
  assert.equal(short('No cartão em 10 como fica'), 10);
  assert.equal(short('10 vezes no cartão'), 10);
  assert.equal(short('[Imagem recebida]\n10x', ['No cartão em 10 como fica']), 10);
  assert.equal(short('10x'), 0); // sem cartão na conversa
  assert.equal(short('2x', ['cartão'], 'awaiting_quantity'), 0);
  assert.equal(short('10x', ['cartão'], 'awaiting_card_installment'), 0); // escolha da parcela segue o fluxo de hoje
  assert.equal(short('cartão de memória em 10 dias'), 0);
  assert.equal(short('boleto em 10x'), 0);
  assert.equal(short('aceita cartão?'), 0);
});

test('acha o último aparelho citado', () => {
  const names = ['C85 5G', 'C85 Pró', 'C85', 'Poco C85', 'Redmi 15', 'Redmi 15C', 'A07'];
  const last = (...texts) => m.lastPhoneNameV1(texts.map(norm), names, norm);
  assert.deepEqual(last('10x', 'O C85 5G tem 1 ano de garantia'), { name: 'C85 5G' });
  assert.deepEqual(last('10x', 'redmi 15c'), { name: 'Redmi 15C' });
  assert.deepEqual(last('a07 em 10x'), { name: 'A07' });
  assert.deepEqual(last('10x', '1. Redmi 15 2. A07'), { ambiguous: true });
  assert.equal(last('10x', 'boa tarde'), null);
});

const row = (id, name, color, stock, price, ram = '8GB', storage = '256GB') => ({ id, model_id: 'm-' + name, model_name: name, name, brand: 'Realme', sku: id.toUpperCase(), status: 'active',
  price_retail: String(price), stock_quantity: String(stock), is_parent: 0, specs: { ram, storage, color }, images: [], slug: id });
const CATALOG = [row('c85-roxo', 'C85 5G', 'Roxo', 0, 182900), row('c85-verde', 'C85 5G', 'Verde', 2, 182900), row('c85pro', 'C85 Pró', 'Roxo', 0, 210000),
  row('r15', 'Redmi 15', 'Preto', 3, 139900), row('a07-4', 'A07', 'Verde', 1, 90000, '4GB', '128GB'), row('a07-8', 'A07', 'Preto', 1, 110000)];
const FEES = Array.from({ length: 12 }, (_, i) => ({ channel: 'presencial', installments: i + 1, applied_fee_pct: String(i + 1) }));

async function conversa(workflow, mensagem, recentes, extra = {}) {
  const code = (name) => workflow.nodes.find((n) => n.name === name).parameters.jsCode;
  const at = (min) => new Date(Date.now() - min * 60000).toISOString();
  const source = { remoteJid: '5587000000000@s.whatsapp.net', conversation: mensagem, incomingText: mensagem, messageId: 'X1', intencao: 'formas_pagamento',
    recentMessages: recentes.map(([direction, text, min]) => ({ direction, text, role: direction === 'inbound' ? 'Cliente' : 'Loja', created_at: at(min) })), ...extra };
  const staticData = { salesPostList: {} };
  const helpers = { httpRequest: async ({ url }) => {
    if (url.includes('/payment-fees')) return FEES;
    const ids = decodeURIComponent((url.match(/in_ids=([^&]*)/) || [])[1] || '').split(',').filter(Boolean);
    return ids.length ? CATALOG.filter((r) => ids.includes(r.id)) : CATALOG;
  } };
  const nodes = { 'Parse Classificacao': source, 'switc Mensagens': extra.metaAttendance ? { metaAttendance: extra.metaAttendance } : {} };
  const run = async (name, json, input) => new Function('$json', '$', '$input', '$getWorkflowStaticData', 'helpers', code(name))(json,
    (n) => { if (!nodes[n]) throw new Error('nó não rodou'); return { first: () => ({ json: nodes[n] }), all: () => [{ json: nodes[n] }] }; },
    { all: () => input.map((x) => ({ json: x })), first: () => ({ json: input[0] }) }, () => staticData, helpers);
  const pos = (await run(m.POS, {}, [{}]))[0].json;
  if (!pos.needsPaymentOptionsLookup) return { pos, out: String(pos.output || ''), staticData };
  nodes[m.POS] = pos;
  return { pos, out: String((await run('Vendas - Resolver Parcelamento', {}, FEES))[0].json.output || ''), staticData };
}
const TIAGO = [['inbound', 'C85 5g', 8], ['inbound', 'Foto', 8], ['inbound', 'Garantia quanto tempo', 8], ['outbound', 'O C85 5G tem 1 ano de garantia pelo fabricante. 😊', 7]];

test('conversa do Tiago: as 3 perguntas mandam a tabela do C85 5G', { skip }, async () => {
  const workflow = m.patchWorkflow(JSON.parse(fs.readFileSync(snapshot, 'utf8')));
  for (const [texto, extra] of [['No cartão em 10 como fica', []], ['[Imagem recebida]\n10x', [['inbound', 'No cartão em 10 como fica', 5]]], ['10x cartão de crédito', []]]) {
    const { out, staticData } = await conversa(workflow, texto, [...TIAGO, ...extra]);
    assert.match(out, /C85 5G - 8GB\/256GB - Verde/, texto);
    assert.match(out, /10x de R\$\s201,19 \(R\$\s2\.011,90\)/, texto);
    assert.match(out, /12x de/, texto);
    assert.equal(Object.values(staticData.salesPostList)[0].options[0].name, 'C85 5G');
  }
});

test('mesma regra no Facebook/Instagram', { skip }, async () => {
  const workflow = m.patchWorkflow(JSON.parse(fs.readFileSync(snapshot, 'utf8')));
  const { out } = await conversa(workflow, '10x cartão de crédito', TIAGO, { remoteJid: 'meta:abc', metaAttendance: { channel: 'instagram' } });
  assert.match(out, /10x de/);
});

test('sem aparelho ou em dúvida pergunta; com 2 memórias pergunta a memória; PayJoy fica de fora', { skip }, async () => {
  const workflow = m.patchWorkflow(JSON.parse(fs.readFileSync(snapshot, 'utf8')));
  assert.match((await conversa(workflow, '10x no cartão fica quanto', [['inbound', 'boa tarde', 3]])).out, /Qual modelo você quer ver em 10x\?/);
  assert.match((await conversa(workflow, '10x no cartão fica quanto', [['outbound', '1. Redmi 15 2. A07', 3]])).out, /Qual modelo/);
  assert.match((await conversa(workflow, 'a07 em 10x no cartão', [])).out, /Qual memória/);
  assert.equal((await conversa(workflow, 'c85 pró em 10x no cartão', [])).pos.needsPaymentOptionsLookup || false, false); // esgotado: não cota outro
  assert.equal((await conversa(workflow, 'vocês parcelam em 10x no cartão?', [])).pos.salesPostListHandled, false);
  assert.doesNotMatch((await conversa(workflow, 'no boleto em 10x fica quanto', TIAGO)).out, /10x de/);
});
