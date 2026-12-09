'use strict';
// warranty-phone-brand-v1 (08/12/2026): o robô usa brands.warranty_days_phone para celular/tablet (categoria do produto).
// Roda contra o fluxo real (MDV_N8N_SALES_SNAPSHOT = workflow antes do patch); marca de teste só em memória, nada no banco.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { patchWorkflow, patchCode, MARK } = require('../scripts/n8n-warranty-phone-brand.cjs');
const { isPhoneCategoryName, brandWarrantyDays } = require('../services/brandWarranty.cjs');

const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
let wfCache;
const before = () => (wfCache ||= JSON.parse(fs.readFileSync(snapshot, 'utf8')));
const NODE = 'Vendas - Verificar Pos Lista';
const codeOf = (wf) => wf.nodes.find((n) => n.name === NODE).parameters.jsCode;

const CATS = [
  { id: 'cat-smart', name: 'Smartphones' }, { id: 'cat-cel', name: 'Celulares' }, { id: 'cat-tab', name: 'Tablet' },
  { id: 'cat-capa', name: 'Capinhas' }, { id: 'cat-sup', name: 'Suporte para Celulares' }];
const SAMSUNG_TESTE = { id: 'b-samsung', name: 'Samsung', warranty_days: 90, warranty_days_phone: 365 };
const row = (id, name, category_id, brand = 'Samsung') => ({ id, name, brand, status: 'active', stock_quantity: 1, warranty_type: 'brand', category_id, specs: {} });
const CATALOG = [row('p-a07', 'Galaxy A07', 'cat-smart'), row('p-tab', 'Galaxy Tab A9', 'cat-tab'), row('p-capa', 'Capa Galaxy A07', 'cat-capa'),
  row('p-sup', 'Suporte Veicular Samsung', 'cat-sup'), row('p-poco', 'Poco X8 Pro', 'cat-smart', 'Xiaomi')];

async function ask(code, conversation, { brands = [SAMSUNG_TESTE, { id: 'b-xiaomi', name: 'Xiaomi', warranty_days: 90, warranty_days_phone: null }], categories = CATS } = {}) {
  const parsed = { remoteJid: '5500000000010@s.whatsapp.net', conversation, intencao: 'vendas_produtos', salesFlowAction: 'pergunta_sobre_item', salesSearchQuery: '', salesRequestKind: 'busca',
    recentMessages: [{ direction: 'inbound', text: conversation, created_at: new Date(Date.now() - 12000).toISOString() }] };
  const $ = () => ({ first: () => ({ json: parsed }), all: () => [{ json: parsed }], item: { json: parsed }, isExecuted: true });
  const reply = (body, statusCode = 200) => ({ statusCode, body });
  const helpers = { async httpRequest(o) {
    const url = new URL(o.url); let body;
    if (url.pathname === '/products' && url.searchParams.get('search') !== null) body = CATALOG.filter((r) => r.name.toLowerCase().includes(url.searchParams.get('search').toLowerCase()));
    else if (url.pathname === '/products') body = [];
    else if (url.pathname.startsWith('/products/')) { body = CATALOG.find((r) => r.id === decodeURIComponent(url.pathname.slice(10))); if (!body) return o.returnFullResponse ? reply(null, 404) : null; }
    else if (url.pathname === '/brands') body = brands;
    else if (url.pathname === '/categories') { if (categories === 'erro') return o.returnFullResponse ? reply(null, 500) : null; body = categories; }
    else throw new Error('URL inesperada no teste: ' + o.url);
    return o.returnFullResponse ? reply(body) : body; } };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const out = await new AsyncFunction('$input', '$', '$json', '$getWorkflowStaticData', '$runIndex', 'helpers', '$items', '$node', '$workflow', 'fetch', code)(
    { all: () => [{ json: parsed }], first: () => ({ json: parsed }), item: { json: parsed } }, $, parsed, () => ({}), 0, helpers, () => [{ json: parsed }], {}, { id: 'x' }, undefined);
  return String(out?.[0]?.json?.output || '').replace(/^(?:Bom dia|Boa tarde|Boa noite)[^\[]*\[\[MSG\]\]/, '');
}

test('antes: celular Samsung com garantia de celular de teste (365) saía com a padrão (90)', { skip }, async () => {
  assert.match(await ask(codeOf(before()), 'Qual a garantia do Galaxy A07?'), /^O Galaxy A07 tem 90 dias de garantia pela loja/);
});

test('depois: celular e tablet usam warranty_days_phone; acessórios da mesma marca seguem a padrão', { skip }, async () => {
  const code = codeOf(patchWorkflow(before()));
  assert.match(code, new RegExp(MARK));
  assert.match(await ask(code, 'Qual a garantia do Galaxy A07?'), /^O Galaxy A07 tem 1 ano de garantia pela loja\. 😊/);
  assert.match(await ask(code, 'Qual a garantia do Galaxy Tab A9?'), /^O Galaxy Tab A9 tem 1 ano de garantia pela loja/);
  assert.match(await ask(code, 'Qual a garantia da Capa Galaxy A07?'), /^O Capa Galaxy A07 tem 90 dias de garantia pela loja/);
  assert.match(await ask(code, 'Qual a garantia do Suporte Veicular Samsung?'), /^O Suporte Veicular Samsung tem 90 dias de garantia pela loja/, '"Suporte para Celulares" não é celular');
  assert.match(await ask(code, 'Qual a garantia do Poco X8 Pro?'), /^O Poco X8 Pro tem 90 dias de garantia pela loja/, 'marca sem valor de celular: padrão');
});

test('depois: mesma regra da API (services/brandWarranty.cjs) para cada categoria', { skip }, async () => {
  const code = codeOf(patchWorkflow(before()));
  for (const [q, catId] of [['Galaxy A07', 'cat-smart'], ['Galaxy Tab A9', 'cat-tab'], ['Capa Galaxy A07', 'cat-capa'], ['Suporte Veicular Samsung', 'cat-sup']]) {
    const days = brandWarrantyDays(SAMSUNG_TESTE, CATS.find((c) => c.id === catId).name);
    assert.match(await ask(code, 'Qual a garantia do ' + q + '?'), new RegExp(' tem ' + (days === 365 ? '1 ano' : days + ' dias') + ' de garantia'), q);
  }
  assert.equal(isPhoneCategoryName('Celulares'), true);
});

test('depois: sem a lista de categorias não chuta prazo; só a marca informa as duas garantias', { skip }, async () => {
  const code = codeOf(patchWorkflow(before()));
  const semCat = await ask(code, 'Qual a garantia do Galaxy A07?', { categories: 'erro' });
  assert.doesNotMatch(semCat, /\b(?:90 dias|1 ano)\b/);
  const marca = await ask(code, 'Qual a garantia da Samsung?');
  assert.match(marca, /^Os celulares e tablets Samsung com garantia da marca têm 1 ano de garantia\.\[\[BR\]\]Os outros produtos Samsung têm 90 dias\./);
  assert.match(await ask(code, 'Qual a garantia da Xiaomi?'), /^Os produtos Xiaomi com garantia da marca têm 90 dias/, 'sem valor de celular: igual a antes');
  const igual = await ask(code, 'Qual a garantia da Samsung?', { brands: [{ ...SAMSUNG_TESTE, warranty_days_phone: 90 }] });
  assert.match(igual, /^Os produtos Samsung com garantia da marca têm 90 dias/, 'valor igual ao padrão: igual a antes');
});

test('patch: idempotente, só no nó de garantia, não altera o original', { skip }, () => {
  const a = patchWorkflow(before());
  assert.deepEqual(patchWorkflow(a), a);
  const changed = a.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before().nodes[i])).map((n) => n.name);
  assert.deepEqual(changed, [NODE]);
  assert.doesNotMatch(codeOf(before()), new RegExp(MARK));
  assert.throws(() => patchCode('sem o trecho'), /encontrado 0x/);
});
