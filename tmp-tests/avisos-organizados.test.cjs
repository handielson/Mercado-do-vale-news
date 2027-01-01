'use strict';
// avisos-organizados-v1 (05/12/2026): layout aprovado pelo dono para os avisos dos agentes nos grupos.
// - cabeçalho do agente e linha em branco;
// - bloco de dados um por linha (o " · " só no título em negrito, nunca emendando dados);
// - linha em branco entre os blocos e entre um item e outro;
// - link do produto só na venda nova; a prévia do link no WhatsApp NÃO é desligada;
// - divisor-separado-v1 (05/12/2026): o divisor não vai mais no fim; vem logo depois, numa mensagem só dele.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createMarketplaceSalesGroup, saleMessage, printMessage, comAgente, DIVISOR } = require('../services/marketplaceSalesGroup.cjs');
const { emendadas } = require('../services/agentText.cjs');

const MARTA = '🛒 *Marta dos Marketplaces*';
const venda = {
  external_id: '2612054YCHE948', customer_name: 'elisangela_grigio', total_cents: 8519,
  details: { payment: 'Pix', shipping_address: { city: 'Santo André', state: 'São Paulo' }, items: [
    { name: 'Capa compatível com AirTag com Alça Chaveiro CPATC', sku: 'CPATC', quantity: 1, total_cents: 2500 },
    { name: 'Película', variation: 'Fosca', sku: 'PEL1', quantity: 2, total_cents: 6019 }] },
};
const links = { CPATC: 'https://www.mercadodovale.com.br/produto/capa-airtag' };
// Nenhuma linha (fora o título em negrito) emenda dados com " · ".
const semPontoEmendado = (msg) => msg.split('\n').filter((l) => / · /.test(l) && !/^\S+ \*[^*]+\*$/.test(l) && !/^• /.test(l));

test('venda nova: layout aprovado, linha em branco entre itens, link só aqui', () => {
  const msg = saleMessage(venda, { label: 'Shopee - Gláucia Míria', links });
  assert.equal(msg, [
    '🛒 *Venda nova · Shopee - Gláucia Míria*',
    '🧾 Pedido: 2612054YCHE948',
    '👤 elisangela_grigio',
    '📍 Santo André/São Paulo',
    '',
    '📦 *Itens:*',
    '',
    '*1x* Capa compatível com AirTag com Alça Chaveiro CPATC',
    'SKU: CPATC',
    'R$ 25,00'.replace(' ', ' '),
    '🔗 https://www.mercadodovale.com.br/produto/capa-airtag',
    '',
    '*2x* Película (Fosca)',
    'SKU: PEL1',
    'R$ 60,19'.replace(' ', ' '),
    '🔗 sem produto com esse SKU no site',
    '',
    '💰 Total: *R$ 85,19*',
    '💳 Pix',
  ].join('\n'));
  assert.match(saleMessage({ ...venda, details: { ...venda.details, ship_by_date: 1795500000 } }, { label: 'X', links }), /💳 Pix\n⏰ Postar até: /);
});

test('etiqueta impressa: título · loja, pedido, rastreio; itens curtos depois de uma linha em branco, sem link', () => {
  assert.equal(printMessage({ ok: true, label: 'Shopee - Gláucia Míria', order: '2612054YCHE948', tracking: 'AP855878470BR' }),
    '🖨️✅ *Etiqueta impressa · Shopee - Gláucia Míria*\n🧾 Pedido: 2612054YCHE948\n🚚 Rastreio: AP855878470BR');
  const curto = require('../services/marketplaceSalesGroup.cjs').shortSummary(venda);
  const msg = printMessage({ ok: true, label: 'Shopee MV', order: '1', tracking: 'T', summary: curto });
  assert.equal(msg, '🖨️✅ *Etiqueta impressa · Shopee MV*\n🧾 Pedido: 1\n🚚 Rastreio: T\n\n*1x* Capa compatível com AirTag com Alça Chaveiro CPATC\nSKU: CPATC\n\n*2x* Película (Fosca)\nSKU: PEL1');
  assert.doesNotMatch(msg, /🔗|R\$/);
});

test('etiqueta NÃO impressa: pedido / etapa e motivo / o que fazer em blocos, uma frase por linha', () => {
  const msg = printMessage({ ok: false, label: 'Mercado Livre', order: 'O1', stage: 'Impressão', reason: 'NCM inválido. Corrija a nota', instructions: 'Abra a venda. Imprima de novo' });
  assert.equal(msg, [
    '⚠️❌ *Etiqueta NÃO impressa · Mercado Livre*', '🧾 Pedido: O1', '',
    '📍 Etapa: Impressão', '❓ Motivo: NCM inválido.', '   Corrija a nota', '',
    '🛠️ O que fazer: Abra a venda.', '   Imprima de novo'].join('\n'));
  assert.deepEqual(emendadas(msg), []);
});

function grupo(state, sent) {
  const pool = { query: async (sql, args = []) => {
    if (/CREATE TABLE/.test(sql)) return [[]];
    if (/SELECT k, v FROM marketplace_group_config/.test(sql)) return [Object.entries(state.cfg).map(([k, v]) => ({ k, v }))];
    if (/INSERT INTO marketplace_group_config/.test(sql)) { state.cfg[args[0]] = args[1]; return [[]]; }
    if (/SELECT 1 FROM marketplace_group_sent WHERE ref = \? AND ok = 1/.test(sql)) return [state.ok.has(args[0]) ? [{ 1: 1 }] : []];
    if (/SELECT 1 FROM marketplace_group_sent/.test(sql)) return [state.sent.has(args[0]) ? [{ 1: 1 }] : []];
    if (/INSERT IGNORE INTO marketplace_group_sent/.test(sql)) { state.sent.add(args[0]); if (args[2]) state.ok.add(args[0]); return [[]]; }
    if (/FROM marketplace_sales_cache WHERE channel = \? AND external_id IN/.test(sql)) return [state.sales.filter((x) => args.slice(1).includes(x.external_id))];
    if (/FROM marketplace_sales_cache/.test(sql)) return [state.sales];
    if (/FROM (mercado_livre|tiktok_shop)_print_jobs/.test(sql)) return [[]];
    if (/FROM shopee_shop_connections/.test(sql)) return [[{ id: 'g1', display_name: 'Shopee - Gláucia Míria' }]];
    if (/FROM products WHERE sku IN/.test(sql)) return [[{ sku: 'CPATC', slug: 'capa-airtag', id: 'x' }]];
    throw new Error('sql inesperado: ' + sql);
  } };
  return createMarketplaceSalesGroup({ pool, delayMs: 0, evolution: { url: 'https://e', key: 'k', instance: 'i' },
    fetchImpl: async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; } });
}

test('no grupo: cabeçalho + linha em branco, link só na venda, prévia do link não desligada, divisor separado', async () => {
  const row = { channel: 'shopee', connection_id: 'g1', external_id: venda.external_id, occurred_at: new Date(), status: 'READY_TO_SHIP', sale_json: JSON.stringify(venda) };
  const state = { cfg: { group_jid: '1203@g.us', baseline_done: '1' }, sent: new Set(), ok: new Set(), sales: [row] };
  const sent = [];
  const g = grupo(state, sent);
  await g.tick();
  await g.printEvent({ order: venda.external_id, ok: true, connection: 'g1', tracking: 'AP855878470BR' });
  assert.equal(sent.length, 4);
  assert.deepEqual(sent.map((b) => b.number), Array(4).fill('1203@g.us'));
  assert.equal(sent[1].text, DIVISOR); assert.equal(sent[3].text, DIVISOR);
  const [v, e] = [sent[0].text, sent[2].text];
  assert.ok(v.startsWith(`${MARTA}\n\n🛒 *Venda nova · Shopee - Gláucia Míria*\n`), v);
  assert.ok(e.startsWith(`${MARTA}\n\n🖨️✅ *Etiqueta impressa · Shopee - Gláucia Míria*\n🧾 Pedido: 2612054YCHE948\n🚚 Rastreio: AP855878470BR\n\n*1x* Capa`), e);
  assert.match(v, /🔗 https:\/\/www\.mercadodovale\.com\.br\/produto\/capa-airtag/);
  assert.doesNotMatch(e, /🔗|mercadodovale\.com\.br\/produto/, 'etiqueta nunca repete o link');
  for (const t of [v, e]) { assert.ok(!t.includes(DIVISOR), t); assert.doesNotMatch(t, /\n{3,}/); assert.deepEqual(semPontoEmendado(t), [], t); }
  for (const b of sent) assert.ok(!('linkPreview' in b) || b.linkPreview !== false, 'prévia do link continua ligada');
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../services/marketplaceSalesGroup.cjs'), 'utf8'), /linkPreview\s*:\s*false/);
});

test('venda cancelada: título · loja / pedido; itens; o que foi feito — com linha em branco entre os blocos', async () => {
  const { createMarketplaceCancelStock } = require('../services/marketplaceCancelStock.cjs');
  const st = { moves: [], cfg: { baseline_done: '1' }, sales: [
    { channel: 'mercado_livre', connection_id: '', external_id: 'A', status: 'cancelled', sale_json: JSON.stringify(venda) },
    { channel: 'mercado_livre', connection_id: '', external_id: 'C', status: 'cancelled', sale_json: JSON.stringify(venda) }] };
  const pool = { query: async (sql, a = []) => {
    if (/CREATE TABLE/.test(sql)) return [{}];
    if (/SELECT v FROM marketplace_cancel_config/.test(sql)) return [[{ v: '1' }]];
    if (/FROM marketplace_sales_cache c/.test(sql)) return [st.sales.filter((s) => !st.moves.includes(s.external_id))];
    if (/INSERT IGNORE INTO marketplace_cancel_moves/.test(sql)) { st.moves.push(a[1]); return [{}]; }
    if (/FROM mercado_livre_print_jobs/.test(sql)) return [[a[0] === 'C' ? { shipment_status: 'shipped' } : null]];
    throw new Error('sql ' + sql);
  } };
  const pedidos = { A: { id: 2, numero: 11613, situacao: { id: 9 } }, C: { id: 4, numero: 11701, situacao: { id: 9 } } };
  const fetchImpl = async (url) => {
    const n = decodeURIComponent(String(url).split('=')[1] || '');
    return { ok: true, status: 200, text: async () => JSON.stringify(/situacoes/.test(url) ? {} : { data: pedidos[n] ? [pedidos[n]] : [] }) };
  };
  const notes = [];
  const c = createMarketplaceCancelStock({ pool, fetchImpl, getAuthHeader: async () => 'Bearer x', notify: async (t) => notes.push(t), logger: {}, gapMs: 0 });
  await c.tick();
  assert.equal(notes.find((n) => /✅/.test(n)), ['↩️✅ *Venda cancelada · Mercado Livre*', '🧾 Pedido: A', '',
    '*1x* Capa compatível com AirTag com Alça Chaveiro CPATC', 'SKU: CPATC', '', '*2x* Película (Fosca)', 'SKU: PEL1', '',
    '📦 Cancelei o pedido 11613 no Bling: estoque devolvido.'].join('\n'));
  const enviada = notes.find((n) => /depois de enviada/.test(n));
  assert.match(enviada, /^↩️⚠️ \*Venda cancelada depois de enviada · Mercado Livre\*\n🧾 Pedido: C\n\n\*1x\*/);
  assert.match(enviada, /SKU: PEL1\n\n📦 Não mexi no estoque/);
});

test('Estela, Miguel e propostas: cabeçalho, linha em branco e blocos separados, sem " · " emendando dados', () => {
  const miguel = require('../services/marketplaceStockCheckCore.cjs');
  const tipos = Object.keys(miguel.TYPES);
  const summary = { total: 3, por_tipo: { [tipos[0]]: 3 }, por_canal: { 'Shopee MV': 3 }, conferidos: { total: 120, por_canal: { 'Shopee MV': 80, 'Mercado Livre': 40 } } };
  const news = miguel.newsMessage([{ type: tipos[0], diz: 'Capa X: anúncio acima do estoque', prova: { publicado: 5, real: 1 } }, { type: tipos[0], diz: 'Capa Y: anúncio acima' }]);
  assert.match(news, /^🔎 \*Miguel do Mercado\*\n\n🧭 \*Miguel do Mercado · 2 novidades no estoque dos anúncios\*\n\n🔴 Capa X: anúncio acima do estoque\n   Anúncio 5, certo 1\n\n🔴 Capa Y: anúncio acima\n\n🔗 /);
  const first = miguel.firstMessage(summary);
  assert.match(first, /🔎 Anúncios conferidos: \*120\*\n• Shopee MV: 80\n• Mercado Livre: 40\n\n📋 Problemas achados/);
  const auto = miguel.autoFixMessage({ reenviados: ['1'], baixados: [{ canal_label: 'Shopee MV', sku: 'S1', de: 5, para: 2 }] });
  assert.match(auto, /\*Miguel do Mercado acertou sozinho o estoque de anúncios\*\n\n🔁 Reenviados.*\n\n⬇️ Shopee MV\n   SKU S1: 5 → 2\n\nVocê não precisa fazer nada\.\n\n🔗 /);

  const { summaryMessage } = require('../services/stockAuditServer.cjs');
  assert.match(summaryMessage({ summary: { total: 2, por_tipo: {} }, novos: 1 }), /^🔎 \*Estela do Estoque · resumo do estoque\*\n\n🆕/);
  const core = require('../services/stockAuditCore.cjs');
  const conf = core.saleCheckMessage({ quando: '2026-12-03T12:00:00Z', canal: 'pdv', ref: 'V1', label: 'PDV' },
    { status: 'ok', linhas: ['• Capa', '   local ✅', '   Bling ✅', '• Película', '   local ✅', '   Bling ✅'], problemas: [], propostas: [] });
  assert.match(conf, /^✅ \*Venda conferida · PDV\*\n🧾 Venda: V1\n🕒 .+\n\n• Capa\n   local ✅\n   Bling ✅\n\n• Película\n/);

  const { mensagemResultado } = require('../services/stockProposalsCore.cjs');
  const res = mensagemResultado({ agente: 'estela', resumo: 'Capa X com saldo errado', acao: { texto: 'Baixar 1 no Bling' } },
    { ok: true, resultado: 'feito', aprovacao: { admin: { nome: 'Dono' }, aprovado_em: '2026-12-03T12:00:00Z' } });
  assert.match(res, /^📦 \*Estela do Estoque\*\n\n✅ Correção aplicada\n📝 Capa X com saldo errado\n🛠️ Baixar 1 no Bling\n\n👤 Aprovada por Dono/);
  assert.equal(comAgente('estela', res), res, 'já assinada: não duplica');

  for (const m of [news, first, auto, miguel.dailyMessage(summary, { novos: 1, resolvidos: 1 }), conf, res]) {
    assert.deepEqual(semPontoEmendado(m), [], m);
    assert.doesNotMatch(m, /\n{3,}/, m);
    assert.deepEqual(emendadas(m), [], m);
  }
});

test('deploy: só módulos (server.js igual) e a lista bate com o que mudou', () => {
  const d = require('../scripts/deploy-avisos-organizados.cjs');
  const src = 'a marketplace-sales-group-v1 stock-auditor-v1 marketplace-stock-check-v1 stock-proposals-v1 marketplace-cancel-stock-v1 shopee-g-stock-v1';
  assert.equal(d.patch(src), src, 'server.js não muda');
  assert.throws(() => d.patch('nada'), /falta/);
  assert.deepEqual(d.MODULES.slice().sort(), ['services/marketplaceAutoLink.cjs', 'services/marketplaceCancelStock.cjs', 'services/marketplaceSalesGroup.cjs',
    'services/marketplaceStockCheckCore.cjs', 'services/shopeeIndividualStock.cjs', 'services/stockAuditCore.cjs', 'services/stockAuditServer.cjs', 'services/stockProposalsCore.cjs']);
  for (const m of d.MODULES) assert.match(fs.readFileSync(path.join(__dirname, '..', m), 'utf8'), /avisos-organizados-v1/, `${m} sem a marca`);
});
