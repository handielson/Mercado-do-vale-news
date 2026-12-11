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
  const dados = { 1: { id: 1, pesoBruto: 0.157, pesoLiquido: 0, estoque: { x: 1 }, nome: 'Controle' }, 2: { id: 2, pesoBruto: 0 }, 3: { id: 3, pesoBruto: 0.2, pesoLiquido: 0.2 } };
  const fetchImpl = async (url, op) => { const id = url.split('/').pop(); if (op.method === 'PUT') { puts.push(JSON.parse(op.body)); return { ok: true, status: 200 }; } return { ok: true, status: 200, json: async () => ({ data: dados[id] }) }; };
  const p = createPesoPlantao({ pool, getToken: async () => 't', fetchImpl, pausaMs: 0, alert: async (b) => avisos.push(b), logger: { warn() {} } });
  const r = await p.rodada();
  assert.deepEqual(upd, [[0.157, '1'], [0.2, '3']]);
  assert.equal(puts.length, 1); assert.equal(puts[0].pesoLiquido, 0.157); assert.equal(puts[0].estoque, undefined, 'não manda o estoque');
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
