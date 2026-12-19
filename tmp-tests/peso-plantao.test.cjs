// peso-plantao-v1: peso que o dono põe no Bling vai sozinho para o MdV (e o líquido vazio igual ao bruto).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPesoPlantao } = require('../services/pesoBlingPlantao.cjs');

test('com peso bruto no Bling: grava no MdV, completa o líquido e avisa no Resultados', async () => {
  const upd = []; const puts = []; const avisos = [];
  const pool = { async query(sql, p = []) {
    if (/^SELECT bling_id/.test(sql)) return [[{ bling_id: '1', sku: 'FBG-1', nome: 'Controle' }, { bling_id: '2', sku: 'DN8', nome: 'Display' }, { bling_id: '3', sku: 'X', nome: 'Com líquido' }]];
    if (/^UPDATE products SET weight_kg/.test(sql)) { upd.push(p); return [{}]; }
    throw new Error(sql);
  } };
  const dados = { 1: { id: 1, pesoBruto: 0.157, pesoLiquido: 0, estoque: { x: 1 }, nome: 'Controle', midia: { imagens: { externas: [{ link: 'https://cdn.example/controle.jpg' }] } } }, 2: { id: 2, pesoBruto: 0 }, 3: { id: 3, pesoBruto: 0.2, pesoLiquido: 0.2 } };
  const fetchImpl = async (url, op) => { const id = url.split('/').pop(); if (op.method === 'PUT') { puts.push(JSON.parse(op.body)); return { ok: true, status: 200 }; } return { ok: true, status: 200, json: async () => ({ data: dados[id] }) }; };
  const p = createPesoPlantao({ pool, getToken: async () => 't', fetchImpl, pausaMs: 0, alert: async (b) => avisos.push(b), logger: { warn() {} } });
  const r = await p.rodada();
  assert.deepEqual(upd, [[0.157, '1'], [0.2, '3']]);
  assert.equal(puts.length, 1); assert.equal(puts[0].pesoLiquido, 0.157); assert.equal(puts[0].estoque, undefined, 'não manda o estoque');
  assert.deepEqual(puts[0].midia.imagens, { imagensURL: [{ link: 'https://cdn.example/controle.jpg' }] });
  assert.deepEqual(r.feitos.map((f) => f.sku), ['FBG-1', 'X']);
  assert.equal(avisos[0].grupo, 'resultados'); assert.match(avisos[0].text, /FBG-1: 0,157 kg \(e o líquido no Bling\)/);
});

test('nada sem peso: não chama o Bling nem avisa', async () => {
  let chamou = false;
  const p = createPesoPlantao({ pool: { query: async () => [[]] }, getToken: async () => { chamou = true; return 't'; }, alert: async () => { chamou = true; } });
  assert.deepEqual(await p.rodada(), { vistos: 0, feitos: [] });
  assert.equal(chamou, false);
});

test('deploy: 1 linha depois do Telegram; rodar de novo não duplica', () => {
  const { patch, ANCHOR, MARK } = require('../scripts/deploy-peso-plantao.cjs');
  const src = `async function getValidBlingAccessTokenForReconcileVps() {}\n${ANCHOR}\nfim\n`;
  const p1 = patch(src);
  assert.match(p1, new RegExp(`${MARK}[\\s\\S]*registerPesoPlantao\\(`));
  assert.equal(patch(p1), p1);
});

test('custo-bling-v1: custo do MdV volta direto; vazio no MdV e com custo no Bling → grava no MdV; sem custo nenhum → link do Bling', async () => {
  const { createCustoBling } = require('../services/pesoBlingPlantao.cjs');
  const db = { p1: { id: 'p1', sku: 'A', name: 'Kit A', price_cost: '1500.00', bling_id: '11' }, p2: { id: 'p2', sku: 'B', name: 'Kit B', price_cost: '0.00', bling_id: '22' }, p3: { id: 'p3', sku: 'C', name: 'C', price_cost: null, bling_id: '33' } };
  const updates = [];
  const pool = { query: async (sql, p) => { if (/^SELECT/.test(sql)) return [[db[p[0]]].filter(Boolean)]; updates.push(p); db[p[1]].price_cost = String(p[0]); return [{}]; } };
  const fetchImpl = async (url) => ({ ok: true, status: 200, json: async () => ({ data: { fornecedor: { precoCusto: url.endsWith('/22') ? 12.34 : 0 } } }) });
  const c = createCustoBling({ pool, getToken: async () => 't', fetchImpl, logger: { warn() {} } });
  assert.deepEqual(await c.custo({ productId: 'p1' }), { productId: 'p1', sku: 'A', nome: 'Kit A', blingId: '11', linkBling: 'https://app.bling.com.br/produtos/11', custo: 15, de: 'mdv' });
  const b = await c.custo({ productId: 'p2' });
  assert.equal(b.custo, 12.34); assert.equal(b.de, 'bling'); assert.deepEqual(updates, [[1234, 'p2']]);
  const n = await c.custo({ productId: 'p3' });
  assert.equal(n.custo, 0); assert.equal(n.linkBling, 'https://app.bling.com.br/produtos/33');
  const n2 = await c.custo({ productId: 'p3' });
  assert.equal(n2.lidoBling, true, 'não lê o Bling de novo antes de 10 min');
});

