'use strict';
const test = require('node:test'); const assert = require('node:assert');
const { custoDoKit, quantidadeNoNome, createKitCusto } = require('../services/kitCusto.cjs');
const p = (sku, quantidade, custoCents, precoCents = 2999) => ({ sku, quantidade, custoCents, precoCents });
test('multiplica pela quantidade e soma as peças', () => {
  assert.equal(custoDoKit({ nome: 'Kit 5 Suportes carona' }, [p('MV-SCK1P', 5, '500.00')]).custoCents, 2500);
  assert.equal(custoDoKit({ nome: 'Kit 3 Películas + Capa' }, [p('PEL', 3, 350), p('CAPA', 1, 500)]).custoCents, 1550);
});
test('segura peça sem custo, custo de enfeite, custo >= preço e quantidade diferente do nome', () => {
  assert.match(custoDoKit({ nome: 'Kit 2 X' }, [p('A', 2, null)]).motivo, /sem custo/);
  assert.match(custoDoKit({ nome: 'Kit 2 X' }, [p('A', 2, 1)]).motivo, /0,01/);
  assert.match(custoDoKit({ nome: 'Kit 2 X' }, [p('A', 2, 1500, 1500)]).motivo, /igual ou maior/);
  assert.match(custoDoKit({ nome: 'Kit Adaptador Kit:5 peças' }, [p('A', 1, 279)]).motivo, /diz 5/);
  assert.match(custoDoKit({ nome: 'Kit 2 X' }, [p(null, 2, null)]).motivo, /não existe/);
  assert.match(custoDoKit({ nome: 'Kit 2 X' }, []).motivo, /composição/);
});
test('quantidade no nome', () => {
  assert.equal(quantidadeNoNome('Kit 10 Cabos'), 10); assert.equal(quantidadeNoNome('Kit com 5 Baterias 12v'), 5); assert.equal(quantidadeNoNome('Par de nível'), 2);
  assert.equal(quantidadeNoNome('Kit Cabo Hdmi 1,50m Kit:10 cabos'), 10); assert.equal(quantidadeNoNome('4m de Tubo PTFE'), null);
});
test('rodada: grava só o que mudou, pula kit com escolha e não grava o que segurou', async () => {
  const l = (id, custo, q, cp, extra = {}) => ({ id, sku: id, nome: `Kit ${q} X`, custo, quantidade: q, tipo: 'fixed', peca: 'P', custo_peca: cp, preco_peca: 5000, ...extra });
  const pool = { query: async (sql) => [/JOIN product_combos/.test(sql) ? [l('certo', 1000, 2, 500), l('vazio', null, 3, 500), l('seguro', null, 2, null), l('escolha', null, 2, 500, { tipo: 'choice_group' })] : []] };
  const g = []; const manualCost = { updateCost: async (id, b) => { g.push([id, b.cost_cents, b.expected_cost_cents]); } };
  const r = await createKitCusto({ pool, manualCost, logger: {} }).rodada({ bling: false });
  assert.deepEqual(g, [['vazio', 1500, null]]); assert.equal(r.certos, 1); assert.equal(r.vistos, 3); assert.deepEqual(r.segurados.map((x) => x.sku), ['seguro']);
});
test('Bling: guarda a composição; leitura com falha não apaga a que já existe', async () => {
  const sqls = []; const pool = { query: async (sql, pr) => { sqls.push([sql.slice(0, 40), pr]); return [/SELECT id, bling_id/.test(sql) ? [{ id: 'k1', bling_id: '1' }, { id: 'k2', bling_id: '2' }] : []]; } };
  const fetchImpl = async (u) => (u.endsWith('/1') ? { ok: true, status: 200, json: async () => ({ data: { estrutura: { componentes: [{ produto: { id: 9 }, quantidade: 5 }] } } }) } : { ok: false, status: 500 });
  assert.equal(await createKitCusto({ pool, manualCost: {}, getToken: async () => 't', fetchImpl, pausaMs: 0, logger: {} }).lerDoBling(), 1);
  assert.equal(sqls.filter(([s]) => s.startsWith('DELETE')).length, 1); assert.deepEqual(sqls.find(([s]) => s.startsWith('INSERT'))[1].slice(0, 3), ['k1', '9', 5]);
});
test('deploy: uma linha depois da âncora, uma vez só', () => {
  const d = require('../scripts/deploy-kit-custo.cjs'); const { ANCHOR } = require('../scripts/deploy-custo-bling.cjs');
  const out = d.patch(`const productManualCostVps = 1;\n${ANCHOR}\n`); assert.ok(out.includes('kitCusto.cjs')); assert.equal(d.patch(out), out); assert.throws(() => d.patch('x'), /âncora/);
});
