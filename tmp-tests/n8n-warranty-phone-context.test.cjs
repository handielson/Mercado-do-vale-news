'use strict';
// warranty-phone-context-v1 (08/12/2026): garantia da marca com duas garantias → uma só, pelo contexto; sem contexto pergunta.
// Roda contra o fluxo real (MDV_N8N_SALES_SNAPSHOT, já com o warranty-phone-brand-v1); marca de teste só em memória.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { patchWorkflow, patchCode, MARK } = require('../scripts/n8n-warranty-phone-context.cjs');

const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
let wfCache, afterCache;
const before = () => (wfCache ||= JSON.parse(fs.readFileSync(snapshot, 'utf8')));
const NODE = 'Vendas - Verificar Pos Lista';
const codeOf = (wf) => wf.nodes.find((n) => n.name === NODE).parameters.jsCode;
const after = () => (afterCache ||= codeOf(patchWorkflow(before())));

const JID = '5500000000011@s.whatsapp.net';
const CATS = [{ id: 'cat-smart', name: 'Smartphones' }, { id: 'cat-tab', name: 'Tablet' }, { id: 'cat-capa', name: 'Capinhas' }, { id: 'cat-carr', name: 'Carregadores' }];
const SAMSUNG = { id: 'b-samsung', name: 'Samsung', warranty_days: 90, warranty_days_phone: 365 };
const XIAOMI = { id: 'b-xiaomi', name: 'Xiaomi', warranty_days: 90, warranty_days_phone: null };
const row = (id, name, category_id, brand = 'Samsung') => ({ id, name, brand, status: 'active', stock_quantity: 1, warranty_type: 'brand', category_id, specs: {} });
const CATALOG = [row('p-a07', 'Galaxy A07', 'cat-smart'), row('p-capa', 'Capa Galaxy A07', 'cat-capa'), row('p-carr', 'Carregador Samsung 25W', 'cat-carr')];
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const out = (text, min) => ({ direction: 'outbound', text, created_at: ago(min) });
const inb = (text, min) => ({ direction: 'inbound', text, created_at: ago(min) });

async function ask(code, conversation, { history = [], state = null } = {}) {
  const parsed = { remoteJid: JID, conversation, intencao: 'vendas_produtos', salesFlowAction: 'pergunta_sobre_item', salesSearchQuery: '', salesRequestKind: 'busca',
    recentMessages: [...history, inb(conversation, 0.2)] };
  const store = { salesPostList: state ? { [JID]: state } : {} };
  const $ = () => ({ first: () => ({ json: parsed }), all: () => [{ json: parsed }], item: { json: parsed }, isExecuted: true });
  const reply = (body, statusCode = 200) => ({ statusCode, body });
  const helpers = { async httpRequest(o) {
    const url = new URL(o.url); let body;
    if (url.pathname === '/products' && url.searchParams.get('search') !== null) {
      const q = url.searchParams.get('search').toLowerCase();
      body = CATALOG.filter((r) => r.name.toLowerCase().includes(q) || q.split(/\s+/).every((w) => (r.brand + ' ' + r.name).toLowerCase().includes(w)));
    } else if (url.pathname === '/products') body = [];
    else if (url.pathname.startsWith('/products/')) { body = CATALOG.find((r) => r.id === decodeURIComponent(url.pathname.slice(10))); if (!body) return o.returnFullResponse ? reply(null, 404) : null; }
    else if (url.pathname === '/brands') body = [SAMSUNG, XIAOMI];
    else if (url.pathname === '/categories') body = CATS;
    else throw new Error('URL inesperada no teste: ' + o.url);
    return o.returnFullResponse ? reply(body) : body; } };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const res = await new AsyncFunction('$input', '$', '$json', '$getWorkflowStaticData', '$runIndex', 'helpers', '$items', '$node', '$workflow', 'fetch', code)(
    { all: () => [{ json: parsed }], first: () => ({ json: parsed }), item: { json: parsed } }, $, parsed, () => store, 0, helpers, () => [{ json: parsed }], {}, { id: 'x' }, undefined);
  return String(res?.[0]?.json?.output || '').replace(/^(?:Bom dia|Boa tarde|Boa noite)[^\[]*\[\[MSG\]\]/, '');
}
const BOTH = /1 ano[\s\S]*90 dias|90 dias[\s\S]*1 ano/;
const ONLY_PHONE = /^Os celulares e tablets Samsung têm 1 ano de garantia pela loja\. 😊$/;
const ONLY_ACC = /^Os acessórios Samsung têm 90 dias de garantia pela loja\. 😊$/;
const ASK1 = 'Para te passar a garantia certa da Samsung: é para celular/tablet ou para acessório (capa, carregador...)? 😊';

test('antes (v1.2.1035): "garantia da Samsung" mandava as duas garantias', { skip }, async () => {
  assert.match(await ask(codeOf(before()), 'Qual a garantia da Samsung?'), BOTH);
});

test('celular no contexto → só a de celular', { skip }, async () => {
  assert.match(await ask(after(), 'Qual a garantia da Samsung?', { history: [inb('Quero ver os celulares Samsung', 5), out('Temos o Galaxy A07 por R$ 899', 4)] }), ONLY_PHONE);
  assert.match(await ask(after(), 'Qual a garantia da Samsung?', { state: { orderDraft: { productId: 'p-a07' }, flow: 'sales_post_list', options: [], updatedAt: ago(3), expiresAt: Date.now() + 3600000 } }), ONLY_PHONE, 'produto do rascunho');
  assert.match(await ask(after(), 'Qual a garantia da Samsung?', { history: [out('Ficha técnica • Galaxy A07', 3)] }), ONLY_PHONE, 'produto em foco (último card)');
  assert.match(await ask(after(), 'Qual a garantia do celular Samsung?'), ONLY_PHONE, 'a própria pergunta diz');
});

test('capa/carregador no contexto → só a padrão', { skip }, async () => {
  assert.match(await ask(after(), 'Qual a garantia da Samsung?', { history: [inb('Tem capa para o A07?', 5), out('Temos a Capa Galaxy A07 por R$ 39', 4)] }), ONLY_ACC);
  assert.match(await ask(after(), 'Qual a garantia da Samsung?', { state: { orderDraft: { productId: 'p-capa' }, flow: 'sales_post_list', options: [], updatedAt: ago(3), expiresAt: Date.now() + 3600000 } }), ONLY_ACC, 'produto do rascunho');
  assert.match(await ask(after(), 'Qual a garantia da capinha Samsung?'), ONLY_ACC);
  assert.match(await ask(after(), 'Garantia do carregador de celular Samsung?'), ONLY_ACC, '"de celular" não vira celular');
});

test('sem contexto → pergunta; resposta "celular" → só celular; "capa" → só padrão', { skip }, async () => {
  const q = await ask(after(), 'Qual a garantia da Samsung?');
  assert.equal(q, ASK1);
  const history = [inb('Qual a garantia da Samsung?', 1), out(q, 0.8)];
  assert.match(await ask(after(), 'celular', { history }), ONLY_PHONE);
  assert.match(await ask(after(), 'É pra um celular', { history }), ONLY_PHONE);
  assert.match(await ask(after(), 'capa', { history }), ONLY_ACC);
  assert.match(await ask(after(), 'Galaxy A07', { history }), ONLY_PHONE, 'modelo citado → categoria do produto');
});

test('resposta ambígua → pergunta de outro jeito (máx. 2), depois atendente; nunca as duas', { skip }, async () => {
  const h1 = [inb('Qual a garantia da Samsung?', 2), out(ASK1, 1.8)];
  const q2 = await ask(after(), 'não sei', { history: h1 });
  assert.match(q2, /^Só para eu acertar a garantia certa da Samsung: o produto é um aparelho/);
  const h2 = [...h1, inb('não sei', 1), out(q2, 0.8)];
  assert.match(await ask(after(), 'celular', { history: h2 }), ONLY_PHONE, 'depois da 2ª pergunta ainda responde');
  const fim = await ask(after(), 'sei lá', { history: h2 });
  assert.match(fim, /atendente/);
  for (const r of [q2, fim]) assert.doesNotMatch(r, /\b(?:90 dias|1 ano)\b/);
});

test('marca com uma garantia só e pergunta por produto: iguais a antes', { skip }, async () => {
  assert.match(await ask(after(), 'Qual a garantia da Xiaomi?'), /^Os produtos Xiaomi com garantia da marca têm 90 dias/);
  assert.match(await ask(after(), 'Qual a garantia do Galaxy A07?'), /^O Galaxy A07 tem 1 ano de garantia pela loja/);
  assert.match(await ask(after(), 'Qual a garantia da Capa Galaxy A07?'), /^O Capa Galaxy A07 tem 90 dias de garantia pela loja/);
});

test('patch: idempotente, só no nó de garantia, exige o v1', { skip }, () => {
  const a = patchWorkflow(before());
  assert.deepEqual(patchWorkflow(a), a);
  assert.deepEqual(a.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before().nodes[i])).map((n) => n.name), [NODE]);
  assert.match(after(), new RegExp(MARK));
  assert.throws(() => patchCode('sem o v1'), /precisa do warranty-phone-brand-v1/);
});
