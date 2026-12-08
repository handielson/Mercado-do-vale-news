'use strict';
// conferencia-celulares-v1: lista de conferência de celulares/tablets da Estela (segunda 08:00, Epson L395 do CCE).
// Mesma fonte do relatório do admin (buildInventoryCategoryRows); só unidades disponíveis; IMEI só com os 6 últimos.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { montarLista, gerarPdf, modeloExibicao, registerConferenciaCelularesRoutes, CATEGORIAS } = require('../services/conferenciaCelulares.cjs');
const { patch, MARK, ANCHOR } = require('../scripts/deploy-conferencia-celulares.cjs');

const CAT_CEL = 'cat-smart', CAT_TAB = 'cat-tab';
const PRODUTOS = [
  { id: 'p1', name: 'Redmi 15', category_id: CAT_CEL, is_parent: 0, specs: '{"ram":"8GB","storage":"256GB","color":"Preto"}', model_name_raw: 'Redmi 15', brand_name: 'Xiaomi' },
  { id: 'p2', name: 'Redmi 15', category_id: CAT_CEL, is_parent: 0, specs: { ram: '4GB', storage: '128GB', color: 'Roxo' }, model_name_raw: 'Redmi 15', brand_name: 'Xiaomi' },
  { id: 'p3', name: 'Note 80 - Preto / 8GB / 256GB - X', category_id: CAT_CEL, is_parent: 0, specs: { ram: '8GB', storage: '256GB', color: 'Preto' }, model_name_raw: 'Note 80', brand_name: null, brand: 'Realme' },
  { id: 'p4', name: 'Redmi Pad 2', category_id: CAT_TAB, is_parent: 0, specs: { ram: '8GB', storage: '256GB', color: 'Roxo' }, model_name_raw: 'Redmi Pad 2', brand_name: 'Xiaomi' },
  { id: 'p5', name: 'Sem unidade', category_id: CAT_CEL, is_parent: 0, specs: { ram: '8GB', storage: '256GB', color: 'Azul' }, stock_quantity: 3, model_name_raw: 'Fantasma' },
  { id: 'p6', name: 'Redmi 15', category_id: CAT_CEL, is_parent: 0, specs: { ram: '8GB', storage: '256GB', color: 'Azul' }, model_name_raw: 'Redmi 15', brand_name: 'Xiaomi' },
];
const UNIDADES = [
  { product_id: 'p1', status: 'available', imei_1: '860000000999999' },
  { product_id: 'p1', status: 'available', imei_1: '860000000111111' },
  { product_id: 'p1', status: 'sold', imei_1: '860000000222222' },
  { product_id: 'p2', status: 'available', imei_1: '', imei: '860000000333333' },
  { product_id: 'p3', status: 'available', imei_1: '860000000444444' },
  { product_id: 'p4', status: 'available', imei_1: null, serial: '869999000555555' },
  { product_id: 'p6', status: 'available', imei_1: '860000000666666' },
];
const AGORA = Date.parse('2026-12-14T11:00:00Z'); // segunda 08:00 em Recife

test('lista: só unidades disponíveis, agrupada por modelo, ordem modelo > memória > cor > IMEI, IMEI com 6 dígitos', async () => {
  const l = await montarLista(PRODUTOS, UNIDADES, [CAT_CEL, CAT_TAB], AGORA);
  assert.equal(l.dia, '2026-12-14'); assert.equal(l.data, '14/12/2026'); assert.equal(l.hora, '08:00');
  assert.equal(l.total, 6, 'vendida e produto sem unidade (só stock_quantity) ficam de fora');
  assert.deepEqual(l.grupos.map((g) => [g.modelo, g.total]), [['Realme Note 80', 1], ['Redmi 15', 4], ['Redmi Pad 2', 1]]);
  const r15 = l.grupos[1].itens.map((i) => `${i.memoria} ${i.cor} ${i.imei}`);
  assert.deepEqual(r15, ['4GB/128GB Roxo 333333', '8GB/256GB Azul 666666', '8GB/256GB Preto 111111', '8GB/256GB Preto 999999']);
  assert.equal(l.grupos[2].itens[0].imei, '555555', 'tablet sem imei_1 usa o serial');
  assert.ok(!JSON.stringify(l).includes('860000000'), 'IMEI inteiro nunca sai');
});

test('modelo com marca só quando ajuda', () => {
  assert.equal(modeloExibicao({ modelo: 'C17 Plus', marca: 'Oukitel' }), 'Oukitel C17 Plus');
  assert.equal(modeloExibicao({ modelo: 'Redmi 15', marca: 'Xiaomi' }), 'Redmi 15');
  assert.equal(modeloExibicao({ modelo: 'Realme Note 70', marca: 'Realme' }), 'Realme Note 70');
  assert.equal(modeloExibicao({ modelo: '', marca: '', nome: 'C100x - Dourado / 8GB / 256GB - CXXX' }), 'C100x');
  assert.deepEqual([...CATEGORIAS], ['Smartphones', 'Celulares', 'Tablets', 'Tablet']);
});

test('PDF A4 com cabeçalho, total, totais por modelo e assinatura', async () => {
  const l = await montarLista(PRODUTOS, UNIDADES, [CAT_CEL, CAT_TAB], AGORA);
  const { pdf, paginas } = await gerarPdf(l);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal(paginas, 1);
  assert.match(pdf.toString('latin1'), /MediaBox \[0 0 595\.28 841\.89\]/);
  const muitos = { ...l, total: 120, grupos: [{ modelo: 'Poco C81 Pro', total: 120, itens: Array.from({ length: 120 }, (_, i) => ({ modelo: 'Poco C81 Pro', memoria: '4GB/128GB', cor: 'Preto', imei: String(100000 + i) })) }] };
  assert.ok((await gerarPdf(muitos)).paginas >= 3, 'quebra de página');
  const src = fs.readFileSync(path.join(__dirname, '..', 'services', 'conferenciaCelulares.cjs'), 'utf8');
  for (const t of ['Conferência de celulares — ', 'Total: ', 'Total por modelo', 'Total geral', 'Conferido por: ', 'Data: ____/____/________'])
    assert.ok(src.includes(t), `falta "${t}" no PDF`);
});

test('rota: chave do monitor, JSON e PDF; só leitura', async () => {
  const rotas = {};
  const sqls = [];
  const pool = { query: async (sql, p) => { sqls.push(sql); if (/FROM categories/.test(sql)) return [[{ id: CAT_CEL }, { id: CAT_TAB }]];
    if (/FROM products p LEFT JOIN models/.test(sql)) return [PRODUTOS]; if (/FROM units u/.test(sql)) return [UNIDADES]; throw Error('sql inesperado'); } };
  registerConferenciaCelularesRoutes({ get: (u, h) => { rotas[u] = h; } }, { pool, authorize: (h) => h['x-agent-key'] === 'ok', now: () => AGORA, logger: null });
  const h = rotas['/agent/monitor/estoque/celulares-conferencia'];
  const reply = () => { const r = { headers: {}, code(c) { r.status = c; return r; }, header(k, v) { r.headers[k] = v; return r; }, send(b) { r.body = b; return r; } }; return r; };
  const r401 = reply(); await h({ headers: {}, query: {} }, r401); assert.equal(r401.status, 401);
  const json = await h({ headers: { 'x-agent-key': 'ok' }, query: {} }, reply()); assert.equal(json.total, 6);
  const rp = reply(); await h({ headers: { 'x-agent-key': 'ok' }, query: { formato: 'pdf' } }, rp);
  assert.equal(rp.headers['Content-Type'], 'application/pdf'); assert.equal(rp.headers['X-Total-Aparelhos'], '6'); assert.equal(rp.headers['X-Paginas'], '1');
  assert.ok(sqls.every((s) => /^\s*SELECT/i.test(s) && !/SELECT \*/i.test(s)), 'só SELECT, sem SELECT *');
  assert.ok(sqls.some((s) => /u\.status = 'available'/.test(s)));
});

test('deploy: acrescenta a rota depois das vendas do dia, uma vez só', () => {
  const src = `x\n${ANCHOR}\ny`;
  const out = patch(src);
  assert.ok(out.includes(MARK) && out.includes('registerConferenciaCelularesRoutes'));
  assert.equal(patch(out), out);
  assert.throws(() => patch('sem âncora'));
});
