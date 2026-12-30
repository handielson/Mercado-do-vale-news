'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const { createKitPesoAuto, pesoPelasPecas, longe } = require('../services/kitPesoAuto.cjs');
function cena({ kits, peca = 0.035, estado = {}, shopeePeso = 3, falha = false, tipo = 'fixed' }) {
  const c = { peca, estado, kits, avisos: [], sh: [], tt: [], shopeePeso, falha };
  const pool = { query: async (sql, p = []) => {
    if (/^CREATE/.test(sql)) return [{}];
    if (/FROM mdv_kit_peso/.test(sql)) return [Object.entries(c.estado).map(([kit_id, e]) => ({ kit_id, ...e }))];
    if (/JOIN product_combos/.test(sql)) return [Object.entries(c.kits).map(([id, k]) => ({ id, sku: id, atual: k.w, q: k.q, tipo, peca: 'P', nome: 'Capa X', peso: c.peca }))];
    if (/^UPDATE products/.test(sql)) { c.kits[p[1]].w = p[0]; return [{}]; }
    if (/FROM shopee_products/.test(sql)) return [[{ conta: 'primary', item: 1 }]];
    if (/FROM tiktok_shop_products/.test(sql)) return [[{ id: '9' }]];
    if (/^INSERT INTO mdv_kit_peso/.test(sql)) { c.estado[p[0]] = { assinatura: p[1], anuncios_pendentes: p[3], tentativas: p[4] }; return [{}]; }
    throw new Error(sql);
  } };
  c.m = createKitPesoAuto({ pool, pausaMs: 0, logger: {}, alert: async (b) => c.avisos.push(b),
    shopee: { ler: async () => ({ item_id: 1, weight: c.shopeePeso, item_status: 'NORMAL', sale: 50 }), peso: async (conta, it, kg) => { if (c.falha) throw new Error('fora'); c.sh.push(kg); c.shopeePeso = kg; } },
    tiktok: async (m, r, b) => { if (m === 'GET') return { package_weight: { value: '3' } }; c.tt.push(b.package_weight.value); return {}; } });
  return c;
}
test('soma, peça sem peso e régua', () => {
  assert.equal(pesoPelasPecas([{ id: 'a', nome: 'Capa', peso: '0.0350', q: 10 }]).peso, 0.35);
  assert.equal(pesoPelasPecas([{ id: 'a', nome: 'Película 3D', peso: 0.023, q: 5 }]).peso, 0.115); // sem somar embalagem a mais
  assert.match(pesoPelasPecas([{ id: 'a', peso: 0, q: 1 }]).motivo, /sem peso/);
  assert.equal(longe(3, 0.35), true); assert.equal(longe(0.36, 0.35), false); assert.equal(longe(0, 0.35), true);
});
test('primeira vez: corrige o que está longe (com venda também) e leva para os anúncios; o que está perto fica', async () => {
  const c = cena({ kits: { K10: { w: 3, q: 10 }, K2: { w: 0.08, q: 2 } } });
  const r = await c.m.rodada();
  assert.deepEqual(r.corrigidos, [{ sku: 'K10', de: 3, para: 0.35 }]); assert.equal(c.kits.K2.w, 0.08);
  assert.deepEqual(c.sh, [0.35]); assert.deepEqual(c.tt, ['0.35']);
  assert.match(c.avisos[0].text, /K10: 3 kg → 0,35 kg/);
  assert.equal((await c.m.rodada()).corrigidos.length, 0); assert.equal(c.avisos.length, 1);
});
test('mudou o peso da peça: o kit acompanha; peso digitado no kit fica se a peça não mudou', async () => {
  const c = cena({ kits: { K10: { w: 0.35, q: 10 } }, shopeePeso: 0.35 });
  await c.m.rodada(); c.kits.K10.w = 5; assert.equal((await c.m.rodada()).corrigidos.length, 0); assert.equal(c.kits.K10.w, 5);
  c.peca = 0.04; await c.m.rodada(); assert.equal(c.kits.K10.w, 0.4); assert.deepEqual(c.sh, [0.4]);
});
test('anúncio que falha tenta de novo e avisa só depois de 8 vezes; kit com escolha fica fora', async () => {
  const c = cena({ kits: { K10: { w: 3, q: 10 } }, falha: true });
  for (let i = 0; i < 7; i++) await c.m.rodada();
  assert.equal(c.avisos.filter((a) => a.grupo === 'precisa').length, 0); await c.m.rodada();
  assert.equal(c.avisos.filter((a) => a.grupo === 'precisa').length, 1); await c.m.rodada(); assert.equal(c.avisos.filter((a) => a.grupo === 'precisa').length, 1);
  const e = cena({ kits: { K: { w: 0.058, q: 1 } }, tipo: 'choice_group' }); assert.equal((await e.m.rodada()).vistos, 0);
});
test('o plantão do peso liga a rotina e o deploy leva o arquivo', () => {
  const fs = require('node:fs'); assert.match(fs.readFileSync(require.resolve('../services/pesoBlingPlantao.cjs'), 'utf8'), /kitPesoAuto\.cjs'\)\.createKitPesoAuto\(.*\)\.iniciar\(\)/);
  assert.ok(require('../scripts/deploy-peso-plantao.cjs').MODULES.includes('services/kitPesoAuto.cjs'));
});
