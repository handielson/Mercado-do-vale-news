'use strict';
// insumos-envio-v1 (08/12/2026, pedido do dono): insumos e custo de envio por pedido, padrão da categoria, estoque de insumos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createInsumosEnvio, regraEfetiva, custoPedido, gasolinaPorPacote, custoEm, resumoRegra, itensSaidos } = require('../services/insumosEnvio.cjs');

const INS = [
  { id: 1, nome: 'Etiqueta', tipo: 'etiqueta', custo_cents: 30, sempre: 1, ativo: 1, ordem: 1 },
  { id: 2, nome: 'Caixa P', tipo: 'caixa', custo_cents: 80, sempre: 0, ativo: 1, ordem: 10 },
  { id: 3, nome: 'Caixa M', tipo: 'caixa', custo_cents: 120, sempre: 0, ativo: 1, ordem: 11 },
  { id: 6, nome: 'Plástico bolha', tipo: 'protecao', custo_cents: 10, sempre: 0, ativo: 1, ordem: 20 },
  { id: 7, nome: 'Fita adesiva', tipo: 'protecao', custo_cents: 5, sempre: 0, ativo: 1, ordem: 21 },
  { id: 8, nome: 'Caixa velha', tipo: 'caixa', custo_cents: 999, sempre: 0, ativo: 0, ordem: 99 },
];
const CFG = { gasolina_viagem_cents: 3000, pacotes_por_viagem: 20 };

test('regra efetiva: produto > família > modelo > categoria > nada, com a origem', () => {
  const p = { id: 'p1', parent_id: 'f1', model_id: 'm1', category_id: 'c1' };
  const rg = [
    { escopo: 'categoria', escopo_id: 'c1', caixa_id: 2, extras: '{"ids":[6]}' },
    { escopo: 'modelo', escopo_id: 'm1', caixa_id: 3, extras: null },
  ];
  assert.equal(regraEfetiva(p, rg).origem, 'do modelo');
  assert.equal(regraEfetiva({ ...p, model_id: null }, rg).origem, 'padrão da categoria');
  assert.deepEqual(regraEfetiva({ ...p, model_id: null }, rg).extras, [6]);
  rg.push({ escopo: 'familia', escopo_id: 'f1', caixa_id: 2, extras: { ids: [7] } });
  assert.equal(regraEfetiva(p, rg).origem, 'da família');
  rg.push({ escopo: 'produto', escopo_id: 'p1', caixa_id: null, extras: '{"ids":[]}' });
  const r = regraEfetiva(p, rg);
  assert.equal(r.origem, 'próprio do produto'); assert.equal(r.caixaId, null);
  assert.equal(regraEfetiva({ id: 'x' }, rg).origem, 'nenhuma');
});

test('custo do PEDIDO: etiqueta uma vez, a maior caixa, extras uma vez, gasolina por pacote', () => {
  assert.equal(gasolinaPorPacote(CFG), 150);
  assert.equal(gasolinaPorPacote({ gasolina_viagem_cents: 1000, pacotes_por_viagem: 0 }), 1000);
  const c = custoPedido([{ caixaId: 2, extras: [6] }, { caixaId: 3, extras: [6, 7] }], INS, CFG);
  assert.deepEqual(c.linhas.map((l) => l.nome), ['Etiqueta', 'Caixa M', 'Plástico bolha', 'Fita adesiva', 'Gasolina (por pacote)']);
  assert.equal(c.cents, 30 + 120 + 10 + 5 + 150);
  // sem regra: só a etiqueta (+ gasolina); insumo arquivado não conta
  assert.equal(custoPedido([{ caixaId: null, extras: [] }], INS, {}).cents, 30);
  assert.equal(custoPedido([{ caixaId: 8, extras: [] }], INS, {}).cents, 30);
});

test('histórico: venda antiga usa o custo da época', () => {
  const h = [{ custo_cents: 50, desde: '2026-11-01T00:00:00Z' }, { custo_cents: 80, desde: '2026-12-05T00:00:00Z' }];
  assert.equal(custoEm(h, 80, '2026-11-20T00:00:00Z'), 50);
  assert.equal(custoEm(h, 80, '2026-12-08T00:00:00Z'), 80);
  assert.equal(custoEm(h, 80, '2026-10-01T00:00:00Z'), 80, 'antes do histórico: valor atual');
});

test('resumo e itens que saíram da loja', () => {
  assert.equal(resumoRegra({ caixaId: 2, extras: [6] }, INS), 'Etiqueta + Caixa P + Plástico bolha');
  const s = (status, items, extra = {}) => ({ status, sale_json: JSON.stringify({ ...extra, details: { items } }) });
  assert.equal(itensSaidos(s('READY_TO_SHIP', [{ sku: 'A' }])), null, 'ainda não saiu');
  assert.deepEqual([...itensSaidos(s('SHIPPED', [{ sku: 'A', quantity: 2 }, { sku: 'B' }]))], [['A', 2], ['B', 1]]);
  assert.ok(itensSaidos(s('paid', [{ sku: 'A' }], { shipment_status: 'shipped' })), 'ML: shipment_status');
  assert.equal(itensSaidos(s('CANCELLED', [{ sku: 'A' }])), null);
});

// ---------- banco simulado ----------
function mundo() {
  const st = { ins: [], hist: [], cfg: {}, cfgHist: [], regras: [], mov: [], avisos: [], sqls: [], vendas: [],
    prods: [
      { id: 'p1', name: 'Capinha A', sku: 'CAPA', parent_id: null, model_id: null, category_id: 'c1', status: 'active' },
      { id: 'p2', name: 'Capinha B', sku: 'CAPB', parent_id: null, model_id: null, category_id: 'c1', status: 'active' },
      { id: 'p3', name: 'Suporte', sku: 'SUP', parent_id: null, model_id: null, category_id: 'c2', status: 'active' },
    ] };
  let nextId = 1;
  st.pool = { query: async (sql, a = []) => {
    const s = sql.replace(/\s+/g, ' ').trim(); st.sqls.push(s);
    assert.doesNotMatch(s, /SELECT \*/, 'nada de SELECT *');
    if (/^CREATE TABLE/.test(s)) return [{}];
    if (/^SELECT COUNT\(\*\) AS n FROM mdv_insumos$/.test(s)) return [[{ n: st.ins.length }]];
    if (/^INSERT INTO mdv_insumos \(nome, tipo, sempre, ordem\)/.test(s)) { st.ins.push({ id: nextId++, nome: a[0], tipo: a[1], sempre: a[2], ordem: a[3], custo_cents: 0, ativo: 1, estoque: null, estoque_min: null, alerta_em: null }); return [{}]; }
    if (/^INSERT INTO mdv_insumos \(nome, tipo, custo_cents/.test(s)) { const id = nextId++; st.ins.push({ id, nome: a[0], tipo: a[1], custo_cents: a[2], sempre: a[3], ordem: a[4], estoque: a[5], estoque_min: a[6], ativo: 1, alerta_em: null }); return [{ insertId: id }]; }
    if (/^INSERT IGNORE INTO mdv_insumos_config \(k, v\) VALUES \('estoque_desde'/.test(s)) { if (!('estoque_desde' in st.cfg)) st.cfg.estoque_desde = a[0]; return [{}]; }
    if (/^SELECT id, nome, tipo, custo_cents, sempre, ativo, ordem, estoque, estoque_min FROM mdv_insumos/.test(s)) return [st.ins.filter((i) => !/WHERE ativo = 1/.test(s) || i.ativo).sort((x, y) => x.ordem - y.ordem)];
    if (/^SELECT k, v FROM mdv_insumos_config$/.test(s)) return [Object.entries(st.cfg).map(([k, v]) => ({ k, v }))];
    if (/^SELECT escopo, escopo_id, caixa_id, extras FROM mdv_envio_regra$/.test(s)) return [st.regras.map((r) => ({ ...r }))];
    if (/FROM products WHERE id IN/.test(s)) return [st.prods.filter((p) => a[0].includes(p.id))];
    if (/FROM products WHERE sku IN/.test(s)) return [st.prods.filter((p) => a[0].includes(p.sku))];
    if (/FROM categories WHERE id/.test(s)) return [[{ name: a[0] === 'c1' ? 'Capinhas' : 'Suportes' }]];
    if (/^INSERT INTO mdv_insumos_custo/.test(s)) { st.hist.push({ insumo_id: a[0], custo_cents: a[1] }); return [{}]; }
    if (/^SELECT id, tipo, custo_cents, sempre FROM mdv_insumos WHERE id/.test(s)) return [[st.ins.find((i) => i.id === a[0])]];
    if (/^UPDATE mdv_insumos SET (nome|custo_cents|ativo|sempre|ordem|estoque_min|estoque =)/.test(s) && !/COALESCE|estoque - 1/.test(s)) {
      const i = st.ins.find((x) => x.id === a[a.length - 1]);
      const cols = s.match(/SET (.*) WHERE/)[1].split(', ').map((c) => c.split(' = ')[0]);
      cols.forEach((c, k) => { i[c] = a[k]; }); return [{}];
    }
    if (/^INSERT INTO mdv_insumos_config \(k, v\)/.test(s)) { st.cfg[a[0]] = a[1]; return [{}]; }
    if (/^INSERT INTO mdv_insumos_config_hist/.test(s)) { st.cfgHist.push(a); return [{}]; }
    if (/^INSERT INTO mdv_envio_regra/.test(s)) {
      const [escopo, escopoId, caixa, extras] = /VALUES \('categoria'/.test(s) ? ['categoria', a[0], a[1], a[2]] : [a[0], a[1], a[2], a[3]];
      st.regras = st.regras.filter((r) => !(r.escopo === escopo && r.escopo_id === escopoId));
      st.regras.push({ escopo, escopo_id: escopoId, caixa_id: caixa, extras }); return [{}];
    }
    if (/^DELETE FROM mdv_envio_regra WHERE escopo = \? AND escopo_id = \?/.test(s)) { st.regras = st.regras.filter((r) => !(r.escopo === a[0] && r.escopo_id === a[1])); return [{}]; }
    if (/FROM mdv_envio_regra r JOIN products p .* WHERE r.escopo = 'produto' AND p.category_id = \? AND p.status/.test(s)) {
      return [st.regras.filter((r) => r.escopo === 'produto').map((r) => st.prods.find((p) => p.id === r.escopo_id)).filter((p) => p && p.category_id === a[0]).map(({ id, name, sku }) => ({ id, name, sku }))];
    }
    if (/^DELETE r FROM mdv_envio_regra r JOIN products p/.test(s)) {
      const antes = st.regras.length;
      st.regras = st.regras.filter((r) => !(r.escopo === 'produto' && a[1].includes(r.escopo_id) && st.prods.find((p) => p.id === r.escopo_id)?.category_id === a[0]));
      return [{ affectedRows: antes - st.regras.length }];
    }
    if (/^SELECT id FROM mdv_insumos WHERE id = \?/.test(s)) return [[st.ins.find((i) => i.id === a[0])]];
    if (/^INSERT INTO mdv_insumos_mov/.test(s)) { st.mov.push({ insumo_id: a[0], qtd: a[1], motivo: a[2], ref: a[3] }); return [{}]; }
    if (/^UPDATE mdv_insumos SET estoque = COALESCE/.test(s)) { const i = st.ins.find((x) => x.id === a[2]); i.estoque = (i.estoque || 0) + a[0]; if (a[1] > 0) i.alerta_em = null; return [{}]; }
    if (/FROM marketplace_sales_cache m WHERE m.occurred_at >= \?/.test(s)) return [st.vendas];
    if (/^SELECT insumo_id, custo_cents, desde FROM mdv_insumos_custo WHERE desde <= \?/.test(s)) return [st.hist.filter((h) => h.desde && new Date(h.desde) <= a[0])];
    if (/^SELECT k, v, desde FROM mdv_insumos_config_hist WHERE desde <= \?/.test(s)) return [st.cfgHist.filter((h) => h.desde && new Date(h.desde) <= a[0])];
    if (/^SELECT 1 AS x FROM mdv_insumos_mov WHERE motivo = 'envio' AND ref = \?/.test(s)) return [[st.mov.find((m) => m.motivo === 'envio' && m.ref === a[0])]];
    if (/^INSERT IGNORE INTO mdv_insumos_mov \(insumo_id, qtd, motivo, ref\) VALUES \(0, 0/.test(s)) { st.mov.push({ insumo_id: 0, qtd: 0, motivo: 'envio', ref: a[0] }); return [{ affectedRows: 1 }]; }
    if (/^INSERT IGNORE INTO mdv_insumos_mov \(insumo_id, qtd, motivo, ref\) VALUES \(\?, -1/.test(s)) {
      if (st.mov.find((m) => m.insumo_id === a[0] && m.motivo === 'envio' && m.ref === a[1])) return [{ affectedRows: 0 }];
      st.mov.push({ insumo_id: a[0], qtd: -1, motivo: 'envio', ref: a[1] }); return [{ affectedRows: 1 }];
    }
    if (/^UPDATE mdv_insumos SET estoque = estoque - 1/.test(s)) { st.ins.find((x) => x.id === a[0]).estoque -= 1; return [{}]; }
    if (/estoque <= estoque_min AND alerta_em IS NULL/.test(s)) return [st.ins.filter((i) => i.ativo && i.estoque != null && i.estoque_min != null && i.estoque <= i.estoque_min && !i.alerta_em)];
    if (/^UPDATE mdv_insumos SET alerta_em = \?/.test(s)) { st.ins.find((x) => x.id === a[1]).alerta_em = a[0]; return [{}]; }
    throw new Error(`sql não previsto: ${s}`);
  } };
  st.svc = createInsumosEnvio({ pool: st.pool, notify: async (t) => { st.avisos.push(t); }, logger: { warn() {}, error() {} }, now: () => Date.parse('2026-12-08T12:00:00Z'), tickMs: 0 });
  return st;
}
const id = (st, nome) => st.ins.find((i) => i.nome === nome).id;

test('primeira vez: cria os insumos do dono com custo zero (etiqueta sempre)', async () => {
  const st = mundo();
  const p = await st.svc.painel();
  assert.deepEqual(p.insumos.map((i) => i.nome), ['Etiqueta', 'Caixa P', 'Caixa M', 'Caixa G', 'Caixa GG', 'Plástico bolha', 'Fita adesiva']);
  assert.equal(p.insumos[0].sempre, 1);
  assert.equal(p.config.imposto_pct, null, 'imposto não configurado');
  await st.svc.ensure();
  assert.equal(st.ins.length, 7, 'não duplica');
});

test('custo muda = histórico; etiqueta não sai; arquivar = ativo 0', async () => {
  const st = mundo(); await st.svc.ensure();
  await st.svc.salvarInsumo({ custo: '0,35' }, {}, id(st, 'Etiqueta'));
  assert.equal(st.ins[0].custo_cents, 35);
  assert.deepEqual(st.hist.at(-1), { insumo_id: id(st, 'Etiqueta'), custo_cents: 35 });
  await assert.rejects(st.svc.salvarInsumo({ ativo: false }, {}, id(st, 'Etiqueta')), /não sai/);
  await st.svc.salvarInsumo({ ativo: false }, {}, id(st, 'Caixa GG'));
  assert.equal(st.ins.find((i) => i.nome === 'Caixa GG').ativo, 0);
  const n = await st.svc.salvarInsumo({ nome: 'Saco plástico', tipo: 'protecao', custo: 0.1 }, {});
  assert.ok(n.id);
  await assert.rejects(st.svc.salvarInsumo({ nome: 'Etiqueta 2', tipo: 'etiqueta' }, {}), /Já existe/);
  await assert.rejects(st.svc.salvarInsumo({ custo: 'abc' }, {}, 1), /inválido/);
});

test('config: imposto %, gasolina da viagem e pacotes, com histórico', async () => {
  const st = mundo();
  const r = await st.svc.salvarConfig({ imposto_pct: '6,5', gasolina_viagem: '30,00', pacotes_por_viagem: 20 });
  assert.equal(r.config.imposto_pct, 6.5); assert.equal(r.config.gasolina_viagem_cents, 3000); assert.equal(r.config.pacotes_por_viagem, 20);
  assert.equal(st.cfgHist.length, 3);
  await assert.rejects(st.svc.salvarConfig({ imposto_pct: 80 }), /0 a 50/);
});

test('padrão da categoria: marcar ao salvar, outros herdam, trocar não mexe em quem tem envio próprio', async () => {
  const st = mundo(); await st.svc.ensure();
  await st.svc.salvarInsumo({ custo: '0,30' }, {}, id(st, 'Etiqueta'));
  await st.svc.salvarInsumo({ custo: '0,80' }, {}, id(st, 'Caixa P'));
  await st.svc.salvarInsumo({ custo: '0,10' }, {}, id(st, 'Plástico bolha'));
  const r = await st.svc.salvarEnvio({ escopo: 'produto', escopoId: 'p1', caixaId: id(st, 'Caixa P'), extras: [id(st, 'Plástico bolha'), id(st, 'Etiqueta')], padraoCategoria: true });
  assert.equal(r.padraoCategoria, 'c1');
  const e2 = await st.svc.envioDoProduto('p2');
  assert.equal(e2.regra.origem, 'padrão da categoria');
  assert.equal(e2.custo.cents, 30 + 80 + 10);
  assert.equal(e2.padraoCategoria.resumo, 'Etiqueta + Caixa P + Plástico bolha');
  assert.equal(e2.produto.categoria, 'Capinhas');
  assert.equal((await st.svc.envioDoProduto('p1')).regra.origem, 'próprio do produto');
  assert.equal((await st.svc.envioDoProduto('p3')).regra.origem, 'nenhuma');
  // troca o padrão para Caixa M sem bolha: p1 (próprio) fica, aparece na lista; aplicar a todos só com confirmação
  await st.svc.salvarEnvio({ escopo: 'categoria', escopoId: 'c1', caixaId: id(st, 'Caixa M'), extras: [] });
  assert.equal((await st.svc.envioDoProduto('p1')).regra.caixaId, id(st, 'Caixa P'));
  assert.deepEqual((await st.svc.divergentesDaCategoria('c1')).produtos.map((p) => p.id), ['p1']);
  await assert.rejects(st.svc.aplicarPadraoATodos({ categoriaId: 'c1', produtos: ['p1'] }), /Confirme/);
  assert.equal((await st.svc.aplicarPadraoATodos({ categoriaId: 'c1', produtos: ['p1', 'p3'], confirmar: true })).aplicados, 1);
  assert.equal((await st.svc.envioDoProduto('p1')).regra.origem, 'padrão da categoria');
  assert.equal((await st.svc.envioDoProduto('p1')).regra.caixaId, id(st, 'Caixa M'));
  await assert.rejects(st.svc.salvarEnvio({ escopo: 'produto', escopoId: 'p1', caixaId: id(st, 'Plástico bolha') }), /Caixa inválida/);
});

test('leitura do painel: custo por produto + imposto', async () => {
  const st = mundo(); await st.svc.ensure();
  await st.svc.salvarConfig({ imposto_pct: 6, gasolina_viagem: 30, pacotes_por_viagem: 20 });
  await st.svc.salvarInsumo({ custo: '0,30' }, {}, id(st, 'Etiqueta'));
  const r = await st.svc.paraProdutos(['p1', 'p3', '', 'p1']);
  assert.equal(r.config.imposto_pct, 6);
  assert.equal(r.config.gasolina_por_pacote_cents, 150);
  assert.equal(r.envio.p1.custoCents, 180);
  assert.equal(r.envio.p1.origem, 'nenhuma');
  assert.deepEqual(Object.keys(r.envio).sort(), ['p1', 'p3']);
});

test('estoque: pedido que saiu dá baixa uma vez (maior caixa); aviso no mínimo uma vez até a entrada', async () => {
  const st = mundo(); await st.svc.ensure();
  await st.svc.salvarEnvio({ escopo: 'produto', escopoId: 'p1', caixaId: id(st, 'Caixa P'), extras: [] });
  await st.svc.salvarEnvio({ escopo: 'produto', escopoId: 'p3', caixaId: id(st, 'Caixa M'), extras: [] });
  await st.svc.entradaEstoque(id(st, 'Caixa M'), { quantidade: 3 });
  await st.svc.salvarInsumo({ estoque_min: 2 }, {}, id(st, 'Caixa M'));
  await st.svc.entradaEstoque(id(st, 'Etiqueta'), { quantidade: 100 });
  const venda = (ext, status, items) => ({ channel: 'shopee', external_id: ext, status, sale_json: JSON.stringify({ details: { items } }) });
  st.vendas = [venda('A1', 'SHIPPED', [{ sku: 'CAPA', quantity: 2 }, { sku: 'SUP' }]), venda('A2', 'READY_TO_SHIP', [{ sku: 'SUP' }])];
  const r = await st.svc.tick();
  assert.equal(r.pedidos, 1);
  assert.equal(st.ins.find((i) => i.nome === 'Caixa M').estoque, 2, 'uma caixa (a maior) por pedido');
  assert.equal(st.ins.find((i) => i.nome === 'Caixa P').estoque, null, 'sem controle de estoque: não mexe');
  assert.equal(st.ins.find((i) => i.nome === 'Etiqueta').estoque, 99);
  assert.equal(st.avisos.length, 1);
  assert.match(st.avisos[0], /Insumo acabando: Caixa M/);
  await st.svc.tick();
  assert.equal(st.ins.find((i) => i.nome === 'Caixa M').estoque, 2, 'não baixa duas vezes');
  assert.equal(st.avisos.length, 1, 'não repete o aviso');
  await assert.rejects(st.svc.entradaEstoque(id(st, 'Caixa M'), { quantidade: 'x' }), /inválida/);
});
