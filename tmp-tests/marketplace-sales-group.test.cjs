// marketplace-sales-group-v1
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMarketplaceSalesGroup, saleMessage, printMessage, DIVISOR, sendWithDivisor } = require('../services/marketplaceSalesGroup.cjs');
// divisor-separado-v1: o divisor vem numa mensagem só dele; aqui guardamos só os avisos (o divisor é conferido no teste próprio).
const semDivisorSozinho = (sent, t) => { if (t !== DIVISOR) sent.push(t); };

function fakePool(state) {
  return { query: async (sql, args = []) => {
    if (/CREATE TABLE/.test(sql)) return [[]];
    if (/SELECT k, v FROM marketplace_group_config/.test(sql)) return [Object.entries(state.cfg).map(([k, v]) => ({ k, v }))];
    if (/INSERT INTO marketplace_group_config/.test(sql)) { state.cfg[args[0]] = args[1]; return [[]]; }
    if (/SELECT 1 FROM marketplace_group_sent WHERE ref = \? AND ok = 1/.test(sql)) return [(state.announced || new Set()).has(args[0]) ? [{ 1: 1 }] : []];
    if (/SELECT 1 FROM marketplace_group_sent/.test(sql)) return [state.sent.has(args[0]) ? [{ 1: 1 }] : []];
    if (/INSERT IGNORE INTO marketplace_group_sent/.test(sql)) { state.sent.add(args[0]); if (args[2]) (state.announced ||= new Set()).add(args[0]); return [[]]; }
    if (/FROM marketplace_sales_cache WHERE channel = \? AND external_id IN/.test(sql)) return [state.sales.filter((x) => x.channel === args[0] && args.slice(1).includes(x.external_id))];
    if (/FROM marketplace_sales_cache/.test(sql)) return [state.sales];
    if (/FROM mercado_livre_print_jobs/.test(sql)) return [state.ml || []];
    if (/FROM tiktok_shop_print_jobs/.test(sql)) return [[]];
    if (/FROM shopee_shop_connections/.test(sql)) return [[{ id: 'g1', display_name: 'Shopee G' }]];
    if (/FROM products WHERE sku IN/.test(sql)) return [[{ sku: 'CCSAGA03ROS', slug: 'capa-a03', id: 'x' }]];
    throw new Error('sql inesperado: ' + sql);
  } };
}
const sale = (id, status) => ({ channel: 'shopee', connection_id: 'primary', external_id: id, occurred_at: new Date(), status,
  sale_json: JSON.stringify({ external_id: id, customer_name: 'Maria', total_cents: 2990, details: { payment: 'Pix', ship_by_date: 1795500000,
    shipping_address: { city: 'Petrolina', state: 'PE' }, items: [{ name: 'Capa A03', sku: 'CCSAGA03ROS', variation: 'Rosa', quantity: 1, total_cents: 2990 }] } }) });

test('primeira rodada só marca; depois avisa venda nova paga com link; não pago espera', async () => {
  const state = { cfg: { group_jid: '120363412156936763@g.us' }, sent: new Set(), sales: [sale('A1', 'READY_TO_SHIP')] };
  const sent = [];
  const g = createMarketplaceSalesGroup({ pool: fakePool(state), delayMs: 0, evolution: { url: 'https://e', key: 'k', instance: 'i' },
    fetchImpl: async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; } });
  assert.deepEqual(await g.tick(), { sent: 0, baseline: true });
  state.sales.push(sale('B2', 'READY_TO_SHIP'), sale('C3', 'UNPAID'));
  assert.equal((await g.tick()).sent, 1);
  assert.equal(sent[0].number, '120363412156936763@g.us');
  assert.match(sent[0].text, /Venda nova · Shopee MV/);
  assert.match(sent[0].text, /B2/);
  assert.match(sent[0].text, /https:\/\/www\.mercadodovale\.com\.br\/produto\/capa-a03/);
  assert.match(sent[0].text, /Petrolina\/PE/);
  assert.equal((await g.tick()).sent, 0, 'não repete');
  state.sales[2].status = 'READY_TO_SHIP';
  assert.equal((await g.tick()).sent, 1, 'pagou → avisa');
});

test('etiqueta ML impressa e com erro', async () => {
  const state = { cfg: { group_jid: '1203@g.us', baseline_done: '1' }, sent: new Set(), sales: [],
    ml: [{ shipment_id: 'S1', order_id: 'O1', status: 'intervention', last_error: 'NCM inválido na nota', tracking_number: null }] };
  const sent = [];
  const g = createMarketplaceSalesGroup({ pool: fakePool(state), delayMs: 0, evolution: { url: 'https://e', key: 'k', instance: 'i' }, fetchImpl: async (u, o) => { semDivisorSozinho(sent, JSON.parse(o.body).text); return { ok: true }; } });
  await g.tick();
  assert.match(sent[0], /Etiqueta NÃO impressa · Mercado Livre\*/); assert.match(sent[0], /Motivo: NCM inválido/);
  state.ml[0] = { ...state.ml[0], status: 'printed', last_error: null, tracking_number: 'BR123' };
  await g.tick();
  assert.match(sent[1], /🖨️✅ \*Etiqueta impressa · Mercado Livre\*/); assert.match(sent[1], /BR123/);
});

test('evento da Shopee (Lenovo): sem repetir', async () => {
  const state = { cfg: { group_jid: '1203@g.us', baseline_done: '1' }, sent: new Set(), sales: [] };
  const sent = [];
  const g = createMarketplaceSalesGroup({ pool: fakePool(state), delayMs: 0, evolution: { url: 'https://e', key: 'k', instance: 'i' }, fetchImpl: async (u, o) => { semDivisorSozinho(sent, JSON.parse(o.body).text); return { ok: true }; } });
  await g.printEvent({ order: '2511AB', ok: false, stage: 'Nota fiscal', reason: 'NCM 85177099 inválido', instructions: 'Corrija o NCM no Bling', connection: 'g1' });
  await g.printEvent({ order: '2511AB', ok: false, stage: 'Nota fiscal', reason: 'NCM 85177099 inválido', connection: 'g1' });
  assert.equal(sent.length, 1); assert.match(sent[0], /Shopee G/); assert.match(sent[0], /O que fazer: Corrija o NCM/);
});

test('rastreio da Shopee no aviso de etiqueta impressa', async () => {
  const state = { cfg: { group_jid: '1203@g.us', baseline_done: '1' }, sent: new Set(), sales: [] };
  const sent = [];
  const g = createMarketplaceSalesGroup({ pool: fakePool(state), delayMs: 0, evolution: { url: 'https://e', key: 'k', instance: 'i' }, fetchImpl: async (u, o) => { semDivisorSozinho(sent, JSON.parse(o.body).text); return { ok: true }; } });
  await g.printEvent({ order: '2611X', ok: true, connection: 'primary', tracking: ' BR2611X9 ' });
  assert.match(sent[0], /Etiqueta impressa · Shopee MV\*/); assert.match(sent[0], /🚚 Rastreio: BR2611X9$/m);
});

test('aviso de etiqueta traz o resumo do pedido (cliente, itens, SKU) SEM link (etiqueta-sem-link-v1)', async () => {
  const state = { cfg: { group_jid: '1203@g.us', baseline_done: '1' }, sent: new Set(), sales: [],
    ml: [{ shipment_id: 'S9', order_id: 'O9', pack_id: null, status: 'printed', last_error: null, tracking_number: 'BR9' }] };
  state.sales.push({ ...sale('O9', 'paid'), channel: 'mercado_livre', occurred_at: new Date(Date.now() - 5 * 86400e3) });
  const sent = [];
  const g = createMarketplaceSalesGroup({ pool: fakePool(state), delayMs: 0, evolution: { url: 'https://e', key: 'k', instance: 'i' }, fetchImpl: async (u, o) => { semDivisorSozinho(sent, JSON.parse(o.body).text); return { ok: true }; } });
  await g.tick();
  const msg = sent.find((x) => /Etiqueta impressa/.test(x));
  assert.match(msg, /👤 Maria\n📍 Petrolina\/PE/); assert.match(msg, /\*1x\* Capa A03 \(Rosa\)\nSKU: CCSAGA03ROS/);
  assert.doesNotMatch(msg, /🔗|mercadodovale\.com\.br\/produto/); assert.match(msg, /Total: \*R\$\s?29,90\*/);
});

test('v5: venda já avisada no grupo → etiqueta só com os itens, sem repetir cliente/link/total', async () => {
  const state = { cfg: { group_jid: '1203@g.us', baseline_done: '1' }, sent: new Set(), sales: [sale('2611A', 'READY_TO_SHIP')] };
  const sent = [];
  const g = createMarketplaceSalesGroup({ pool: fakePool(state), delayMs: 0, evolution: { url: 'https://e', key: 'k', instance: 'i' }, fetchImpl: async (u, o) => { semDivisorSozinho(sent, JSON.parse(o.body).text); return { ok: true }; } });
  await g.tick();
  assert.match(sent[0], /Venda nova/);
  await g.printEvent({ order: '2611A', ok: true, connection: 'primary', tracking: 'AP1BR' });
  const msg = sent[1];
  assert.match(msg, /Etiqueta impressa/); assert.match(msg, /🚚 Rastreio: AP1BR/); assert.match(msg, /🚚 Rastreio: AP1BR\n\n\*1x\* Capa A03 \(Rosa\)\nSKU: CCSAGA03ROS/);
  assert.doesNotMatch(msg, /Maria|🔗|Total/);
});

// divisor-separado-v1 (05/12/2026): pedido do dono — "o divisor de mensagem está vindo junto com a última mensagem, quero que venha separado".
// Antes (marketplace-sales-group-divisor, 29/11) o divisor era a última linha do aviso; agora é uma mensagem só dele, logo depois.
const EVO = { url: 'https://e', key: 'k', instance: 'i' };
const JID = '120363412156936763@g.us';
function grupoCru(fetchImpl, extra = {}) {
  const state = { cfg: { group_jid: JID }, sent: new Set(), sales: [] };
  return createMarketplaceSalesGroup({ pool: fakePool(state), delayMs: 0, evolution: EVO, fetchImpl, ...extra });
}

test('divisor separado: 2 envios — o aviso sem divisor e depois o divisor sozinho, no mesmo grupo', async () => {
  const calls = [];
  const g = grupoCru(async (u, o) => { calls.push(JSON.parse(o.body)); return { ok: true }; });
  assert.equal(await g.notice('🔗 *Anúncios ligados ao estoque*\n• *Shopee*: 2 ligados'), true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], { number: JID, text: '🛒 *Marta dos Marketplaces*\n\n🔗 *Anúncios ligados ao estoque*\n• *Shopee*: 2 ligados' });
  assert.deepEqual(calls[1], { number: JID, text: DIVISOR });
  assert.ok(!calls[0].text.includes(DIVISOR), 'o aviso não leva mais o divisor no fim');
});

test('divisor separado: texto que já vinha com divisor no fim → divisor sai do texto e vai uma vez só, separado', async () => {
  const calls = [];
  const g = grupoCru(async (u, o) => { calls.push(JSON.parse(o.body).text); return { ok: true }; });
  await g.notice(`Aviso antigo\n${DIVISOR}\n`);
  assert.deepEqual(calls, ['🛒 *Marta dos Marketplaces*\n\nAviso antigo', DIVISOR]);
});

test('divisor separado: aviso que falhou não manda divisor (e o erro continua sendo do aviso)', async () => {
  const calls = [];
  const g = grupoCru(async (u, o) => { calls.push(JSON.parse(o.body).text); return { ok: false, status: 500 }; });
  await assert.rejects(() => g.notice('x'), /Evolution respondeu 500/);
  assert.equal(calls.length, 1, 'sem divisor quando o aviso não foi');
});

test('divisor separado: divisor que falhou não refaz o aviso nem marca erro do aviso', async () => {
  const calls = []; const warns = [];
  const g = grupoCru(async (u, o) => { const t = JSON.parse(o.body).text; calls.push(t); if (t === DIVISOR) throw new Error('caiu'); return { ok: true }; },
    { logger: { warn: (m) => warns.push(m), info() {}, log() {} } });
  assert.equal(await g.notice('aviso'), true);
  assert.deepEqual(calls, ['🛒 *Marta dos Marketplaces*\n\naviso', DIVISOR]);
  assert.match(warns.join('\n'), /divisor não foi/);
});

test('divisor separado: espera ~1 s (configurável) e dois avisos ao mesmo grupo não se misturam', async () => {
  const calls = []; const t0 = Date.now();
  const g = grupoCru(async (u, o) => { calls.push([JSON.parse(o.body).text, Date.now() - t0]); return { ok: true }; }, { divisorDelayMs: 40 });
  await Promise.all([g.notice('um'), g.notice('dois')]);
  assert.deepEqual(calls.map((c) => c[0]), ['🛒 *Marta dos Marketplaces*\n\num', DIVISOR, '🛒 *Marta dos Marketplaces*\n\ndois', DIVISOR]);
  assert.ok(calls[1][1] - calls[0][1] >= 35, 'divisor sai depois do intervalo');
  const { DIVISOR_DELAY_MS } = require('../services/marketplaceSalesGroup.cjs');
  assert.equal(DIVISOR_DELAY_MS, 1000);
  // sendWithDivisor também aceita postText que devolve a resposta (ok:false = não foi), como no monitor/Clara.
  const out = [];
  const r = await sendWithDivisor(async (jid, t) => { out.push(t); return { ok: false }; }, 'x@g.us', 'a', { divisorDelayMs: 0 });
  assert.deepEqual([r.ok, out], [false, ['a']]);
});

test('divisor-separado-v1 deploy: só módulos, confere as âncoras do server.js e sobe os 4 módulos', () => {
  const d = require('../scripts/deploy-divisor-separado.cjs');
  const src = "x marketplace-sales-group-v1 stock-auditor-v1 marketplace-stock-check-v1 clara-comandos-v1 require('./services/botMonitorApi.cjs')";
  assert.equal(d.patch(src), src, 'server.js não muda');
  assert.throws(() => d.patch('nada'), /falta/);
  assert.deepEqual(d.MODULES, ['services/marketplaceSalesGroup.cjs', 'services/marketplaceStockCheckCore.cjs', 'services/stockAuditServer.cjs', 'services/botMonitorApi.cjs']);
  const fs = require('node:fs'); const path = require('node:path');
  const runner = fs.readFileSync(path.join(__dirname, '..', 'deploy-vps-server-only.cjs'), 'utf8');
  assert.match(runner, /--divisor-separado-only/); assert.match(runner, /--divisor-separado-check/);
});

// estoque-vai-ficar-v1 (dono, 09/12/2026): no WhatsApp, "Estoque atual" e "Vai ficar" em cada item.
test('mensagem com estoque atual e vai ficar (atual - quantidade); sem estoque, sem as linhas', () => {
  const { itensLinhas } = require(require('node:path').join(__dirname, '..', 'services', 'marketplaceSalesGroup.cjs'));
  const l = itensLinhas([{ name: 'Tomada', sku: 'FLP2P+TF', quantity: 5 }], { estoque: { 'FLP2P+TF': 7 } });
  assert.ok(l.includes('📦 Estoque atual: 7 un.') && l.includes('➡️ Vai ficar: 2 un.'), l.join(' | '));
  assert.ok(itensLinhas([{ name: 'X', sku: 'A', quantity: 1 }], { estoque: { A: 1 } }).some((x) => /Vai ficar: 0 un\. · ⚠️ última peça/.test(x)));
  assert.ok(!itensLinhas([{ name: 'X', sku: 'A', quantity: 1 }]).some((x) => /Estoque/.test(x)));
});
