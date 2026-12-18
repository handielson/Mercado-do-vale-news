// ean-bling-v1 (18/12/2026): "Conferir EAN no Bling" na etiqueta; o dono troca o EAN do MdV pelo do Bling.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../services/eanBling.cjs');

test('lista de EANs: o novo vira o principal e o antigo continua (PDV lê a etiqueta já colada)', () => {
  assert.deepEqual(m.alternativosDepois(['7900016816783'], '7900016816783', '7898202112057'), ['7898202112057', '7900016816783']);
  assert.deepEqual(m.alternativosDepois('["111","7898202112057"]', '111', '7898202112057'), ['7898202112057', '111']);
  assert.equal(m.gtinValido('7898202112057'), true);
  assert.equal(m.gtinValido('7898202112058'), false);
});

function criar(prod, gtin) {
  const updates = [];
  const pool = { query: async (sql, args) => { if (/^SELECT/.test(sql)) return [[prod]]; updates.push(args); return [{}]; } };
  const api = m.createEanBling({ pool, logger: { info() {} }, bling: { get: async () => ({ ok: true, status: 200, json: { data: { gtin } } }) } });
  return { api, updates };
}
test('só confere sem aplicar; aplicar troca o EAN e guarda o antigo; inválido ou igual não troca', async () => {
  const prod = { id: 'p1', sku: 'LE-0239AZU', ean: '7900016816783', alternative_eans: '["7900016816783"]', bling_id: '15919437304' };
  let { api, updates } = criar(prod, '7898202112057');
  const prev = await api.conferir({ productId: 'p1' });
  assert.deepEqual([prev.mdv, prev.bling, prev.blingValido, prev.igual], ['7900016816783', '7898202112057', true, false]);
  assert.equal(updates.length, 0);
  const r = await api.conferir({ productId: 'p1', aplicar: true }, 'dono');
  assert.equal(r.aplicado, true);
  assert.deepEqual(updates[0], ['7898202112057', JSON.stringify(['7898202112057', '7900016816783']), 'p1']);
  ({ api, updates } = criar(prod, '7898202112058'));
  await assert.rejects(api.conferir({ productId: 'p1', aplicar: true }), /não é válido/);
  ({ api, updates } = criar(prod, '7900016816783'));
  assert.equal((await api.conferir({ productId: 'p1', aplicar: true })).aplicado, false);
  assert.equal(updates.length, 0);
});

test('deploy injeta a rota e a tela de etiqueta tem o botão', () => {
  assert.ok(require('../scripts/deploy-ean-bling.cjs').patch('// combos-auto-v1: Cora dos Combos\nasync function getBlingProductDetailAuthHeaderVps( async function readBlingProxyResponse( requireAdminBearerToken').includes('ean-bling-v1'));
  const tela = fs.readFileSync('components/products/LabelPrintModal.tsx', 'utf8');
  assert.ok(tela.includes('ean-bling-v1') && tela.includes('/admin/produtos/ean-bling') && tela.includes('Conferir EAN no Bling'));
});
