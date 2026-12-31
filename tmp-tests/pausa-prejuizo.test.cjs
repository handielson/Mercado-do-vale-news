'use strict';
// pausa-prejuizo-v1 (31/12/2026): só pausa cadastro duvidoso no prejuízo; corrigiu em Pendências, sobe o preço e volta sozinho.
process.env.MDV_TESTE = '1';
const test = require('node:test'); const assert = require('node:assert/strict');
const { createPausaPrejuizo, precoCerto } = require('../services/pausaPrejuizo.cjs');
const { duvidaCadastro, regraTaxas, taxasPorFaixa } = require('../services/agentRepricing.cjs');
const { MODULES } = require('../scripts/deploy-agent-reajuste.cjs');
function mundo({ cor2 = null } = {}) {
  const prods = { p1: { id: 'p1', sku: 'AL-A155', price_cost: 398, price_retail: 1000, dimensions: '{"height_cm":20,"width_cm":14,"depth_cm":7}', status: 'active', is_combo: 0 }, ...(cor2 ? { p2: cor2 } : {}) };
  const an = { status: 'NORMAL', precos: cor2 ? { 11: 10, 12: 10 } : { '': 10 } }; const linhas = []; const m = { prods, an, linhas, pendente: false, naoPostar: false, ordem: [], avisos: [], conf: [] };
  const pool = { async query(sql, a = []) {
    if (/^INSERT INTO mdv_pausa_prejuizo/.test(sql)) { linhas.push({ id: linhas.length + 1, canal: a[0], connection_id: a[1], item_id: a[2], product_ids: a[3], sku: a[4], estado: 'pausado', tentativas: 0 }); return [{}]; }
    if (/FROM mdv_pausa_prejuizo WHERE estado = 'pausado'/.test(sql)) return [linhas.filter((l) => l.estado === 'pausado')];
    if (/SET estado = \?, nota = \?, voltou_em/.test(sql)) { const l = linhas.find((x) => x.id === a[2]); l.estado = a[0]; l.nota = a[1]; return [{}]; }
    if (/SET tentativas = \?/.test(sql)) { const l = linhas.find((x) => x.id === a[3]); l.tentativas = a[0]; l.nota = a[1]; l.estado = a[2]; return [{}]; }
    if (/FROM mdv_pendencias WHERE product_id IN/.test(sql)) return [m.pendente ? [{ x: 1 }] : []];
    if (/FROM mdv_pendencias WHERE campo IN/.test(sql)) return [m.conf];
    if (/FROM marketplace_nao_postar/.test(sql)) return [m.naoPostar ? [{ x: 1 }] : []];
    if (/FROM products WHERE id IN/.test(sql)) return [a[0].map((i) => prods[i]).filter(Boolean)];
    if (/FROM shopee_products/.test(sql)) return [cor2 ? [{ id: 'p1', m: 11 }, { id: 'p2', m: 12 }] : [{ id: 'p1', m: 0 }]];
    return [[]];
  } };
  const pi = (v) => [{ original_price: v, current_price: v }];
  const shopee = { get: async (c, p) => (p.endsWith('base_info') ? { response: { item_list: [{ item_status: an.status, has_model: !!cor2, price_info: pi(an.precos['']) }] } } : { response: { model: Object.entries(an.precos).map(([k, v]) => ({ model_id: Number(k), price_info: pi(v) })) } }),
    post: async (c, p, b) => { an.status = b.item_list[0].unlist ? 'UNLIST' : 'NORMAL'; m.ordem.push(an.status); return { response: { success_list: [{}] } }; } };
  const regra = regraTaxas('shopee_m');
  m.api = createPausaPrejuizo({ pool, shopee, tiktok: {}, ml: {}, duvidaCadastro, vinculado: async () => true, taxasDoCanal: async () => (x) => taxasPorFaixa(regra, x), espera: async () => {}, logger: {},
    insumosDe: async (ids) => ({ impostoPct: 6, envio: Object.fromEntries(ids.map((i) => [i, /"height_cm":20/.test(prods[i].dimensions) ? { custoCents: 714, medidaPadrao: true } : { custoCents: 287 }])) }),
    mudarPreco: async (x) => { if (m.recusa) throw new Error('recusou'); an.precos[x.ref] = x.novo / 100; m.ordem.push(`preço ${x.novo}`); }, avisar: async (g, l) => { m.avisos.push(l.join('\n')); } });
  return m;
}
const PED = { canal: 'shopee_m', itemId: '555', productId: 'p1' };
test('pausa o duvidoso no prejuízo; espera a correção; sobe o preço ANTES de reativar', async () => {
  const m = mundo(); assert.equal((await m.api.pausar({ ...PED, modo: 'validar' })).validado, true); assert.equal(m.an.status, 'NORMAL');
  assert.equal((await m.api.pausar(PED)).pausado, true); assert.equal(m.an.status, 'UNLIST');
  await m.api.retomar(); assert.equal(m.an.status, 'UNLIST', 'sem correção fica pausado');
  m.prods.p1.dimensions = '{"height_cm":2,"width_cm":10,"depth_cm":10}'; m.pendente = true; await m.api.retomar(); assert.equal(m.an.status, 'UNLIST', 'espera a correção chegar ao Bling');
  m.pendente = false; await m.api.retomar(); assert.equal(m.an.status, 'NORMAL'); assert.deepEqual(m.ordem, ['UNLIST', 'preço 1790', 'NORMAL']); assert.equal(m.linhas[0].estado, 'voltou');
});
test('não pausa: cadastro confiável, sem prejuízo, ou outra cor boa no mesmo anúncio', async () => {
  const a = mundo(); a.prods.p1.dimensions = '{"height_cm":2,"width_cm":10,"depth_cm":10}'; await assert.rejects(a.api.pausar(PED), /confiável/);
  const b = mundo(); b.an.precos[''] = 40; await assert.rejects(b.api.pausar(PED), /não dá prejuízo/);
  const c = mundo({ cor2: { id: 'p2', sku: 'COR2', price_cost: 100, price_retail: 1000, dimensions: '{"height_cm":2,"width_cm":10,"depth_cm":10}', status: 'active', is_combo: 0 } }); await assert.rejects(c.api.pausar(PED), /COR2 tem cadastro confiável/);
  assert.deepEqual([...a.ordem, ...b.ordem, ...c.ordem], []);
});
test('"está certo" em Pendências vale: volta com o preço da caixa de verdade', async () => {
  const m = mundo(); await m.api.pausar(PED); m.conf = [{ product_id: 'p1', campo: 'medidas', depois: '20x14x7', reaberto: 0 }]; await m.api.retomar();
  assert.equal(m.an.status, 'NORMAL'); assert.ok(m.an.precos[''] > 17.9);
});
test('na lista "não postar" ou excluído não volta; recusa 6 vezes avisa uma vez e não reativa', async () => {
  const m = mundo(); await m.api.pausar(PED); m.prods.p1.dimensions = '{"height_cm":2,"width_cm":10,"depth_cm":10}'; m.naoPostar = true; await m.api.retomar(); assert.equal(m.linhas[0].estado, 'saiu'); assert.equal(m.an.status, 'UNLIST');
  const n = mundo(); await n.api.pausar(PED); n.prods.p1.dimensions = '{"height_cm":2,"width_cm":10,"depth_cm":10}'; n.recusa = true; for (let i = 0; i < 8; i++) await n.api.retomar();
  assert.equal(n.linhas[0].estado, 'erro'); assert.equal(n.avisos.length, 1); assert.equal(n.an.status, 'UNLIST');
});
test('preço: nunca baixa e nunca passa de +200%', async () => {
  const taxas = async (ps) => ps.map(() => ({ comissao: 0, taxaFixa: 0 })); const it = { custoCents: 100, envioCents: 0, impostoPct: 0 };
  assert.equal(await precoCerto({ ...it, precoCents: 5000 }, taxas), 5000); assert.equal(await precoCerto({ ...it, precoCents: 1000, custoCents: 9000 }, taxas), null);
  assert.ok(MODULES.includes('services/pausaPrejuizo.cjs'));
});
