'use strict';
// conferencia-celulares-v2: a lista da Estela é o MESMO (um por categoria, como no admin) "Relatório para conferência" do admin (utils/inventoryCategoryReport.mjs),
// A4 paisagem, com Serial, IMEI 1, IMEI 2, variação (cor/memórias), quadrado de conferido e "Conferido por / Data". Só leitura.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { montarRelatorios, registerConferenciaCelularesRoutes, CATEGORIAS } = require('../services/conferenciaCelulares.cjs');
const CATS = [{ id: 'celr', name: 'Celulares', parent_id: null }, { id: 'cel', name: 'Smartphones', parent_id: 'celr' }, { id: 'sup', name: 'Suporte para Celulares', parent_id: 'celr' },
  { id: 'tabr', name: 'Tablets', parent_id: null }, { id: 'tab', name: 'Tablet', parent_id: 'tabr' }, { id: 'can', name: 'Canetas', parent_id: 'tabr' }];
const { patch, MARK, ANCHOR } = require('../scripts/deploy-conferencia-celulares.cjs');

const PRODUTOS = [
  { id: 'p1', name: 'Redmi 15', sku: 'R158256P', category_id: 'cel', is_parent: 0, specs: '{"ram":"8GB","storage":"256GB","color":"Preto"}' },
  { id: 'p2', name: 'Redmi Pad 2', sku: 'PADX0001-03', category_id: 'tab', is_parent: 0, specs: { ram: '8GB', storage: '256GB', color: 'Roxo' } },
  { id: 'pai', name: 'Família', category_id: 'cel', is_parent: 1, specs: {} },
  { id: 'sup1', name: 'Suporte', sku: 'SUP', category_id: 'sup', is_parent: 0, specs: {}, stock_quantity: 5 },
  { id: 'can1', name: 'Caneta Stylus', sku: 'CAN', category_id: 'can', is_parent: 0, specs: {}, stock_quantity: 3 },
];
const UNIDADES = [
  { product_id: 'p1', status: 'available', serial: 'SN1', imei_1: '860000000999999', imei_2: '860000000888888' },
  { product_id: 'p1', status: 'sold', serial: 'SN2', imei_1: '860000000222222' },
  { product_id: 'p2', status: 'available', serial: '869999000555555', imei_1: null },
];
const AGORA = Date.parse('2026-12-14T11:00:00Z');

test('um relatório por categoria, cada um idêntico ao do admin (paisagem, IMEI 1/2, serial, variação, conferido)', async () => {
  const { renderInventoryCategoryReport, buildInventoryCategoryRows } = await import(path.join(__dirname, '..', 'utils', 'inventoryCategoryReport.mjs'));
  const r = await montarRelatorios(CATS, PRODUTOS, UNIDADES, AGORA);
  assert.deepEqual(r.relatorios.map((x) => [x.categoria, x.total]), [['Smartphones', 1], ['Tablet', 1]], 'raízes sem produto próprio não saem; suporte e canetas nunca');
  const prods = PRODUTOS.map((p) => ({ ...p, specs: typeof p.specs === 'string' ? JSON.parse(p.specs) : p.specs }));
  const opc = { showPurchaseCost: false, showAverageCost: false, showSalePrice: false };
  assert.equal(r.relatorios[0].html, renderInventoryCategoryReport(buildInventoryCategoryRows(prods, UNIDADES, ['cel']), 'Smartphones', new Date(AGORA), opc), 'idêntico ao do admin (Smartphones)');
  assert.equal(r.relatorios[1].html, renderInventoryCategoryReport(buildInventoryCategoryRows(prods, UNIDADES, ['tab']), 'Tablet', new Date(AGORA), opc), 'Tablet como no admin');
  const html = r.relatorios[0].html;
  assert.match(html, /@page \{ size: A4 landscape;/);
  for (const t of ['Mercado do Vale — Relatório de estoque atual', '<strong>Categoria:</strong> Smartphones', '<th>Produto</th><th>Variação</th><th>SKU</th><th>Qtd.</th>', '<th>Serial</th>', '<th>IMEI 1</th>', '<th>IMEI 2</th>', '<th>Conferido</th>', 'Preto / 256GB / 8GB', '860000000999999', '860000000888888', 'Conferido por:', 'Total disponível:</strong> 1 unidades', 'Marque os itens conferidos.'])
    assert.ok(html.includes(t), `falta ${t}`);
  assert.ok(!html.includes('860000000222222'), 'vendida fica de fora');
  assert.ok(!html.includes('Compra'), 'sem custo/preço (padrão da tela do admin)');
  assert.deepEqual([...CATEGORIAS], ['Smartphones', 'Tablet', 'Celulares', 'Tablets']);
  assert.ok(!r.relatorios.some((x) => /Caneta|Suporte/.test(x.html)));
});

test('rota: chave do monitor; JSON só com números (sem IMEI); HTML com X-Total-Unidades; só SELECT', async () => {
  const rotas = {}; const sqls = [];
  const pool = { query: async (sql) => { sqls.push(sql); if (/FROM categories/.test(sql)) return [CATS];
    if (/FROM products p WHERE/.test(sql)) return [PRODUTOS]; if (/FROM units u/.test(sql)) return [UNIDADES]; throw Error('sql inesperado'); } };
  registerConferenciaCelularesRoutes({ get: (u, h) => { rotas[u] = h; } }, { pool, authorize: (h) => h['x-agent-key'] === 'ok', now: () => AGORA, logger: null });
  const h = rotas['/agent/monitor/estoque/celulares-conferencia'];
  const reply = () => { const r = { headers: {}, code(c) { r.status = c; return r; }, header(k, v) { r.headers[k] = v; return r; }, send(b) { r.body = b; return r; } }; return r; };
  const r401 = reply(); await h({ headers: {}, query: {} }, r401); assert.equal(r401.status, 401);
  const json = await h({ headers: { 'x-agent-key': 'ok' }, query: {} }, reply());
  assert.deepEqual(json, { dia: '2026-12-14', relatorios: [{ categoria: 'Smartphones', linhas: 1, total: 1 }, { categoria: 'Tablet', linhas: 1, total: 1 }] });
  assert.ok(!JSON.stringify(json).includes('8600000'), 'JSON sem IMEI');
  const rh = reply(); await h({ headers: { 'x-agent-key': 'ok' }, query: { formato: 'html', categoria: 'Smartphones' } }, rh);
  assert.match(rh.headers['Content-Type'], /text\/html/); assert.equal(rh.headers['X-Total-Unidades'], '1'); assert.match(rh.body, /Relatório de estoque atual/);
  const r404 = reply(); await h({ headers: { 'x-agent-key': 'ok' }, query: { formato: 'html', categoria: 'Celulares' } }, r404); assert.equal(r404.status, 404);
  assert.ok(sqls.every((s) => /^\s*SELECT/i.test(s) && !/SELECT \*/i.test(s)));
});

test('deploy: acrescenta a rota depois das vendas do dia, uma vez só', () => {
  const out = patch(`x\n${ANCHOR}\ny`);
  assert.ok(out.includes(MARK) && out.includes('registerConferenciaCelularesRoutes'));
  assert.equal(patch(out), out);
  assert.throws(() => patch('sem âncora'));
});
