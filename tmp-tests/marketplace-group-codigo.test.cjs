// codigo-no-aviso-v1 (dono, 08/12/2026): "coloque o código que estamos colocando em cada etiqueta" no aviso do grupo.
{ const _p = require('node:path').join(require('node:os').tmpdir(), `codigos-aviso-${process.pid}.json`);
  if (!process.env.MDV_CODIGOS_SEPARACAO) { process.env.MDV_CODIGOS_SEPARACAO = _p; process.on('exit', () => require('node:fs').rmSync(_p, { force: true })); } }
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const { printMessage, limpaCodigo, createMarketplaceSalesGroup, DIVISOR } = require('../services/marketplaceSalesGroup.cjs');
const { criarAvisoCodigo, codigoSeparacao } = require('../scripts/codigo-separacao.cjs');
const { executeMercadoLivreJob } = require('../scripts/mercado-livre-print-agent.cjs');
const { executeTikTokPrintJob } = require('../scripts/tiktok-shop-print-agent.cjs');

test('printMessage: com código, linha logo depois do Pedido (impressa e NÃO impressa)', () => {
  const ok = printMessage({ ok: true, label: 'Shopee MV', order: '261209DW0HVX0Y', codigo: 'SM X0Y', tracking: 'AP874459073BR' });
  assert.match(ok, /🧾 Pedido: 261209DW0HVX0Y\n🏷️ Código: SM X0Y\n🚚 Rastreio: AP874459073BR/);
  const erro = printMessage({ ok: false, label: 'Mercado Livre', order: 'O1', codigo: 'ml 69808', stage: 'Impressão', reason: 'x' });
  assert.match(erro, /NÃO impressa · Mercado Livre\*\n🧾 Pedido: O1\n🏷️ Código: ML 69808/);
});

test('printMessage: sem código (evento antigo) fica como antes; código estranho é ignorado', () => {
  const antes = printMessage({ ok: true, label: 'Shopee MV', order: 'A1', tracking: 'BR1' });
  assert.equal(antes, '🖨️✅ *Etiqueta impressa · Shopee MV*\n🧾 Pedido: A1\n🚚 Rastreio: BR1');
  assert.equal(printMessage({ ok: true, label: 'Shopee MV', order: 'A1', tracking: 'BR1', codigo: '<script>' }), antes);
  assert.equal(limpaCodigo(' tk  1569 '), 'TK 1569'); assert.equal(limpaCodigo('X'), ''); assert.equal(limpaCodigo(null), '');
});

function pool(state) {
  return { query: async (sql, args = []) => {
    if (/CREATE TABLE/.test(sql)) return [[]];
    if (/SELECT k, v FROM marketplace_group_config/.test(sql)) return [Object.entries(state.cfg).map(([k, v]) => ({ k, v }))];
    if (/SELECT 1 FROM marketplace_group_sent/.test(sql)) return [state.sent.has(args[0]) ? [{ 1: 1 }] : []];
    if (/INSERT IGNORE INTO marketplace_group_sent/.test(sql)) { state.sent.add(args[0]); return [[]]; }
    if (/INSERT INTO marketplace_group_codigo/.test(sql)) { state.cod[args[0]] = args[1]; return [[]]; }
    if (/DELETE FROM marketplace_group_codigo/.test(sql)) return [[]];
    if (/SELECT codigo FROM marketplace_group_codigo/.test(sql)) { const r = args.find((a) => state.cod[a]); return [r ? [{ codigo: state.cod[r] }] : []]; }
    if (/FROM marketplace_sales_cache/.test(sql)) return [[]];
    if (/FROM mercado_livre_print_jobs/.test(sql)) return [state.ml || []];
    if (/FROM tiktok_shop_print_jobs/.test(sql)) return [state.tt || []];
    if (/FROM shopee_shop_connections/.test(sql)) return [[]];
    throw new Error('sql inesperado: ' + sql);
  } };
}
const grupo = (state, sent) => createMarketplaceSalesGroup({ pool: pool(state), delayMs: 0, logger: { warn() {} },
  evolution: { url: 'https://e', key: 'k', instance: 'i' },
  fetchImpl: async (u, o) => { const t = JSON.parse(o.body).text; if (t !== DIVISOR) sent.push(t); return { ok: true }; } });

test('evento da Shopee com código → aviso com 🏷️ Código; sem código → sem a linha', async () => {
  const state = { cfg: { group_jid: '1203@g.us', baseline_done: '1' }, sent: new Set(), cod: {} };
  const sent = [];
  const g = grupo(state, sent);
  await g.printEvent({ order: '261209DW0HVX0Y', ok: true, connection: 'primary', tracking: 'AP874459073BR', codigo: 'SM X0Y' });
  assert.match(sent[0], /🧾 Pedido: 261209DW0HVX0Y\n🏷️ Código: SM X0Y\n🚚 Rastreio: AP874459073BR/);
  await g.printEvent({ order: 'B2', ok: true, connection: 'primary' });
  assert.doesNotMatch(sent[1], /Código/);
});

test('fila ML/TikTok: código guardado pelo agente aparece no aviso (impressa e NÃO impressa)', async () => {
  const state = { cfg: { group_jid: '1203@g.us', baseline_done: '1' }, sent: new Set(), cod: {},
    ml: [{ shipment_id: 'S1', order_id: 'O1', status: 'printed', tracking_number: 'BR1' }, { shipment_id: 'S2', order_id: 'O2', status: 'printed' }],
    tt: [{ package_id: 'P1', order_id: 'T1', status: 'intervention', last_error: 'Falhou' }] };
  const sent = [];
  const g = grupo(state, sent);
  assert.equal(await g.saveCodigo('mercado-livre', ['O1', 'S1'], 'ML 69808'), true);
  assert.equal(await g.saveCodigo('tiktok', ['P1'], 'TK 1569'), true);
  assert.equal(await g.saveCodigo('tiktok', ['P9'], 'inválido'), false);
  await g.tick();
  assert.match(sent.find((t) => /O1/.test(t)), /🧾 Pedido: O1\n🏷️ Código: ML 69808\n🚚 Rastreio: BR1/);
  assert.doesNotMatch(sent.find((t) => /O2/.test(t)), /Código/, 'sem código: como antes');
  assert.match(sent.find((t) => /TikTok/.test(t)), /NÃO impressa · TikTok Shop\*\n🧾 Pedido: T1\n🏷️ Código: TK 1569/);
});

test('rota /api/marketplace-group/codigo guarda sem mandar nada no grupo', async () => {
  const state = { cfg: { group_jid: '1203@g.us', baseline_done: '1' }, sent: new Set(), cod: {} };
  const sent = []; const routes = {};
  const g = grupo(state, sent);
  g.register({ post: (r, o, h) => { routes[r] = h; }, get() {} }, { requireSyncKey() {}, requireAdminBearerToken() {} });
  const reply = { code(c) { this.c = c; return this; }, send(b) { return { c: this.c, b }; } };
  assert.deepEqual(await routes['/api/marketplace-group/codigo']({ body: { channel: 'tiktok', order: 'T1', ids: ['P1'], codigo: 'TK 1569' } }, reply), { ok: true });
  assert.equal(state.cod['tiktok:P1'], 'TK 1569'); assert.equal(state.cod['tiktok:T1'], 'TK 1569');
  assert.equal((await routes['/api/marketplace-group/codigo']({ body: { channel: 'tiktok', order: 'T1', codigo: '' } }, reply)).c, 400);
  assert.equal(sent.length, 0);
});

test('criarAvisoCodigo: manda canal/pedido/ids/código com a chave e nunca lança erro', async () => {
  const calls = [];
  const avisar = criarAvisoCodigo({ apiUrl: 'https://api.exemplo.com.br/x', syncKey: 'chave-teste', logger: { warn() {} },
    requestFetch: async (u, o) => { calls.push({ u, o }); return { ok: true }; } });
  assert.equal(await avisar({ channel: 'tiktok', order: 'T1', ids: ['P1', null], codigo: 'TK 1569' }), true);
  assert.equal(calls[0].u, 'https://api.exemplo.com.br/api/marketplace-group/codigo');
  assert.equal(calls[0].o.headers['x-sync-key'], 'chave-teste');
  assert.deepEqual(JSON.parse(calls[0].o.body), { channel: 'tiktok', order: 'T1', ids: ['P1'], codigo: 'TK 1569' });
  const quebra = criarAvisoCodigo({ apiUrl: 'https://a.b', syncKey: 'k', logger: { warn() {} }, requestFetch: async () => { throw new Error('rede'); } });
  assert.equal(await quebra({ channel: 'tiktok', order: 'T1', codigo: 'TK 1' }), false);
  assert.equal(await criarAvisoCodigo({ apiUrl: 'http://inseguro', syncKey: 'k' })({ order: 'x', codigo: 'TK 1' }), false);
});

async function pdfVazio() { const d = await PDFDocument.create(); d.addPage([288, 432]); return Buffer.from(await d.save()); }
const settings = { shopee_printer_thermal: 'ZD', shopee_printer_a4: 'Comprovante' };
const prepareSummaryPrinter = async (printer) => ({ printer });

test('agente ML manda o MESMO código da etiqueta/comprovante', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mdv-cod-ml-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pdf = await pdfVazio(); const enviados = [];
  const job = { shipmentId: '48736169808', orderId: '2000001234', payload: { order: { order_items: [{ quantity: 1, item: { title: 'TESTE', seller_sku: 'T' } }] } } };
  await executeMercadoLivreJob({ job, settings, request: async (r, o = {}) => (o.pdf ? pdf : { ok: true }), print: async () => {},
    prepareSummaryPrinter, directory: path.join(root, 'p'), journalDirectory: path.join(root, 'j'), logger: { log() {}, warn() {} },
    reportCodigo: async (ev) => { enviados.push(ev); return true; } });
  assert.equal(enviados.length, 1);
  const esperado = codigoSeparacao({ canal: 'mercado-livre', pedido: '2000001234' });
  assert.equal(esperado, 'ML 69808');
  assert.deepEqual(enviados[0], { channel: 'mercado-livre', order: '2000001234', ids: ['48736169808', '2000001234', undefined], codigo: esperado });
});

test('agente TikTok manda o MESMO código; falha no aviso não atrapalha a impressão', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mdv-cod-tt-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pdf = await pdfVazio(); const enviados = []; const impressos = [];
  const job = { packageId: '1159000011112222', orderId: '5800001', summary: { orderSn: '5800001', trackingNumber: 'TT9988771569', items: [] } };
  await executeTikTokPrintJob({ job, settings, request: async (r, o = {}) => (o.pdf ? pdf : { ok: true }), print: async (f) => impressos.push(f),
    prepareSummaryPrinter, directory: path.join(root, 'p'), journalDirectory: path.join(root, 'j'), logger: { log() {}, warn() {} },
    reportCodigo: async (ev) => { enviados.push(ev); throw new Error('API fora'); } });
  assert.equal(impressos.length, 2, 'etiqueta e comprovante saíram');
  assert.deepEqual(enviados, [{ channel: 'tiktok', order: '5800001', ids: ['1159000011112222', '5800001'], codigo: 'TK 1569' }]);
  assert.equal(codigoSeparacao({ canal: 'tiktok', pedido: '5800001' }), 'TK 1569');
});

test('agente Shopee: aviso leva o código já registrado (sem recalcular)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'shopee-auto-print.cjs'), 'utf8');
  assert.match(src, /codigo: event\.codigo \|\| shopeeCodigoRegistrado\(event\.connection, event\.order\)/);
  assert.match(src, /function shopeeCodigoRegistrado\(connectionId, orderSn\) \{\n\s+try \{ return codigoSeparacao\(\{ canal: shopeeCanal\(\{ id: connectionId \|\| 'primary' \}\), pedido: orderSn \}\)/);
});
