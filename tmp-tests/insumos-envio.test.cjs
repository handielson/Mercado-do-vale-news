'use strict';
// insumos-envio-v1 (08/12/2026, pedido do dono): insumos e custo de envio por pedido, padrão da categoria, estoque de insumos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createInsumosEnvio, regraEfetiva, custoPedido, gasolinaPorPacote, custoEm, resumoRegra, itensSaidos, caixaAutomatica, cabe, medidasProduto, lerMedidas, nomeComMedidas } = require('../services/insumosEnvio.cjs');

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
    if (/^ALTER TABLE mdv_insumos ADD COLUMN (comp|larg|alt)_cm DECIMAL\(6,1\) NULL$/.test(s)) return [{}]; // insumos-medidas-v1
    if (/^SELECT COUNT\(\*\) AS n FROM mdv_insumos$/.test(s)) return [[{ n: st.ins.length }]];
    if (/^INSERT INTO mdv_insumos \(nome, tipo, sempre, ordem\)/.test(s)) { st.ins.push({ id: nextId++, nome: a[0], tipo: a[1], sempre: a[2], ordem: a[3], custo_cents: 0, ativo: 1, estoque: null, estoque_min: null, alerta_em: null }); return [{}]; }
    if (/^INSERT INTO mdv_insumos \(nome, tipo, custo_cents/.test(s)) { const id = nextId++; st.ins.push({ id, nome: a[0], tipo: a[1], custo_cents: a[2], sempre: a[3], ordem: a[4], estoque: a[5], estoque_min: a[6], ativo: 1, alerta_em: null }); return [{ insertId: id }]; }
    if (/^INSERT IGNORE INTO mdv_insumos_config \(k, v\) VALUES \('estoque_desde'/.test(s)) { if (!('estoque_desde' in st.cfg)) st.cfg.estoque_desde = a[0]; return [{}]; }
    if (/^SELECT id, nome, tipo, custo_cents, sempre, ativo, ordem, estoque, estoque_min, comp_cm, larg_cm, alt_cm FROM mdv_insumos/.test(s)) return [st.ins.filter((i) => !/WHERE ativo = 1/.test(s) || i.ativo).sort((x, y) => x.ordem - y.ordem)];
    if (/^SELECT id, nome FROM mdv_insumos$/.test(s)) return [st.ins.map(({ id, nome }) => ({ id, nome }))]; // insumos-nome-v1
    if (/^SELECT k, v FROM mdv_insumos_config$/.test(s)) return [Object.entries(st.cfg).map(([k, v]) => ({ k, v }))];
    if (/^SELECT escopo, escopo_id, caixa_id, extras FROM mdv_envio_regra$/.test(s)) return [st.regras.map((r) => ({ ...r }))];
    if (/FROM products WHERE id IN/.test(s)) return [st.prods.filter((p) => a[0].includes(p.id))];
    if (/FROM products WHERE sku IN/.test(s)) return [st.prods.filter((p) => a[0].includes(p.sku))];
    if (/FROM categories WHERE id/.test(s)) return [[{ name: a[0] === 'c1' ? 'Capinhas' : 'Suportes' }]];
    if (/^INSERT INTO mdv_insumos_custo/.test(s)) { st.hist.push({ insumo_id: a[0], custo_cents: a[1] }); return [{}]; }
    if (/^SELECT id, tipo, custo_cents, sempre FROM mdv_insumos WHERE id/.test(s)) return [[st.ins.find((i) => i.id === a[0])]];
    if (/^UPDATE mdv_insumos SET (nome|custo_cents|ativo|sempre|ordem|estoque_min|estoque =|comp_cm)/.test(s) && !/COALESCE|estoque - 1/.test(s)) {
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

// insumos-nome-v1 (08/12/2026, pedido do dono): o nome do insumo se edita na linha; os produtos guardam o ID,
// então o nome novo aparece sozinho no Envio do produto, no painel (rota do monitor) e no Financeiro da venda.
test('nome editável: vazio não salva, repetido avisa, e o nome novo aparece em todo lugar pelo id', async () => {
  const st = mundo(); await st.svc.ensure();
  const caixaP = id(st, 'Caixa P'); const bolha = id(st, 'Plástico bolha');
  await st.svc.salvarInsumo({ custo: '1,00' }, {}, caixaP);
  await st.svc.salvarEnvio({ escopo: 'produto', escopoId: 'p1', caixaId: caixaP, extras: [bolha] });
  // a regra do produto guarda só ids (nenhum nome copiado)
  assert.deepEqual(Object.keys(st.regras[0]).sort(), ['caixa_id', 'escopo', 'escopo_id', 'extras']);
  assert.doesNotMatch(JSON.stringify(st.regras), /Caixa P|bolha/);

  await assert.rejects(st.svc.salvarInsumo({ nome: '   ', custo: '1,00' }, {}, caixaP), /não pode ficar vazio/);
  await assert.rejects(st.svc.salvarInsumo({ nome: 'caixa m' }, {}, caixaP), /Já existe o insumo "Caixa M"/);
  await assert.rejects(st.svc.salvarInsumo({ nome: 'Plastico Bolha', tipo: 'protecao' }, {}), /Já existe o insumo "Plástico bolha"/, 'criar repetido (sem acento) também avisa');
  await st.svc.salvarInsumo({ nome: 'Caixa P', custo: '1,00' }, {}, caixaP); // o próprio nome não conta como repetido

  await st.svc.salvarInsumo({ nome: 'Caixa Pequena 10x10', custo: '1,00', estoque_min: '' }, {}, caixaP);
  await st.svc.salvarInsumo({ nome: 'Bolha (rolo novo)' }, {}, bolha);
  assert.equal(st.ins.find((i) => i.id === caixaP).nome, 'Caixa Pequena 10x10');
  assert.equal(st.ins.find((i) => i.id === caixaP).custo_cents, 100, 'renomear não mexe no custo');

  const e = await st.svc.envioDoProduto('p1');
  assert.deepEqual(e.custo.linhas.map((l) => l.nome), ['Etiqueta', 'Caixa Pequena 10x10', 'Bolha (rolo novo)']);
  const pn = await st.svc.paraProdutos(['p1']);
  assert.equal(pn.envio.p1.resumo, 'Etiqueta + Caixa Pequena 10x10 + Bolha (rolo novo)');
  const v = await st.svc.custoDaVenda({ productIds: ['p1'], receitaCents: 5000 });
  assert.deepEqual(v.linhas.map((l) => l.nome), ['Etiqueta', 'Caixa Pequena 10x10', 'Bolha (rolo novo)']);
});

// insumos-medidas-v1 (08/12/2026, pedido do dono): medidas nas caixas/envelopes e caixa automática pelo tamanho do produto.
const EMB = [
  { id: 2, nome: 'Caixa P', tipo: 'caixa', custo_cents: 80, sempre: 0, ativo: 1, ordem: 10, comp_cm: 16, larg_cm: 11, alt_cm: 6 },
  { id: 3, nome: 'Caixa M', tipo: 'caixa', custo_cents: 120, sempre: 0, ativo: 1, ordem: 11, comp_cm: 20, larg_cm: 15, alt_cm: 8 },
  { id: 4, nome: 'Caixa G', tipo: 'caixa', custo_cents: 200, sempre: 0, ativo: 1, ordem: 12, comp_cm: 30, larg_cm: 22, alt_cm: 12 },
  { id: 9, nome: 'Envelope bolha', tipo: 'envelope', custo_cents: 40, sempre: 0, ativo: 1, ordem: 9, comp_cm: 25, larg_cm: 18, alt_cm: 2 },
  { id: 10, nome: 'Caixa sem medida', tipo: 'caixa', custo_cents: 1, sempre: 0, ativo: 1, ordem: 13 },
  { id: 11, nome: 'Caixa arquivada', tipo: 'caixa', custo_cents: 1, sempre: 0, ativo: 0, ordem: 14, comp_cm: 50, larg_cm: 50, alt_cm: 50 },
];
const dims = (h, w, d) => ({ height_cm: h, width_cm: w, depth_cm: d });

test('caixa automática: o produto gira, fica a de menor volume, envelope aceita o fino', () => {
  // 15 × 10 × 5 (em qualquer ordem) cabe na P (16×11×6) só com folga 0,5: 15+1 ≤ 16, 10+1 ≤ 11, 5+1 ≤ 6
  assert.equal(caixaAutomatica({ dimensions: dims(5, 15, 10) }, EMB, 0.5).caixa.nome, 'Caixa P', 'gira as medidas');
  assert.equal(caixaAutomatica({ dimensions: JSON.stringify(dims(10, 5, 15)) }, EMB, 0.5).caixa.nome, 'Caixa P', 'dimensions em texto JSON');
  // com folga 1 cm já não cabe na P: vai para a M
  assert.equal(caixaAutomatica({ dimensions: dims(5, 15, 10) }, EMB, 1).caixa.nome, 'Caixa M');
  // capinha 20 × 14 × 2: envelope (25×18×2, volume 900) é menor que a M (2400) e a espessura 2 entra sem folga
  assert.equal(caixaAutomatica({ dimensions: dims(20, 14, 2) }, EMB, 0.5).caixa.nome, 'Envelope bolha');
  // envelope-2-medidas-v1: o envelope é plano e estica: 20 × 14 × 3 cabe (20+3 ≤ 24, 14+3 ≤ 17, 3 ≤ 4)
  assert.equal(caixaAutomatica({ dimensions: dims(20, 14, 3) }, EMB, 0.5).caixa.nome, 'Envelope bolha');
  // 4,5 cm de espessura passa do limite (4): Caixa M (20+1 > 20 → não) → Caixa G
  assert.equal(caixaAutomatica({ dimensions: dims(20, 14, 4.5) }, EMB, 0.5).caixa.nome, 'Caixa G');
  assert.equal(cabe(medidasProduto(dims(19, 14, 7)), EMB[1], 0.5), true, '19×14×7 cabe na M 20×15×8 com 0,5 por lado');
});

test('regra do dono: altura 20 numa caixa de altura 10 e largura 20 CABE deitado (maior com maior, nunca altura com altura)', () => {
  const caixa = { id: 20, nome: 'Caixa baixa', tipo: 'caixa', custo_cents: 100, sempre: 0, ativo: 1, ordem: 10, comp_cm: 25, larg_cm: 20, alt_cm: 10 };
  const prod = { dimensions: dims(20, 9, 4) }; // em pé: 20 de altura > 10 da caixa; deitado: 20 → 25, 9 → 20, 4 → 10
  const a = caixaAutomatica(prod, [caixa], 0.5);
  assert.equal(a.caixa?.nome, 'Caixa baixa'); assert.equal(a.deitado, true);
  assert.equal(cabe(medidasProduto(prod.dimensions), caixa, 0), true);
  assert.equal(caixaAutomatica({ dimensions: dims(8, 20, 4) }, [caixa], 0.5).deitado, false, 'em pé já cabe: não avisa');
  assert.equal(caixaAutomatica({ dimensions: dims(20, 21, 4) }, [caixa], 0.5).motivo, 'nenhuma caixa cabe', 'girar não faz caber 21 + 1 em 20');
});

test('caixa automática: sem medida, nada cabe, sem caixa com medidas; arquivada e sem medida ficam fora', () => {
  assert.deepEqual(caixaAutomatica({ dimensions: null }, EMB).motivo, 'sem medida');
  assert.deepEqual(caixaAutomatica({ dimensions: dims(10, 0, 5) }, EMB).motivo, 'sem medida');
  assert.equal(caixaAutomatica({ dimensions: dims(45, 40, 40) }, EMB).motivo, 'nenhuma caixa cabe', 'a arquivada de 50 cm não conta');
  assert.equal(caixaAutomatica({ dimensions: dims(5, 5, 5) }, [EMB[4]]).motivo, 'nenhuma caixa com medidas');
});

test('precedência: produto > família > modelo > automática > padrão da categoria > nada', () => {
  const prod = { id: 'p1', parent_id: 'f1', model_id: 'm1', category_id: 'c1', dimensions: dims(5, 15, 10) };
  const opts = { insumos: EMB, folgaCm: 0.5 };
  const rg = [{ escopo: 'categoria', escopo_id: 'c1', caixa_id: 4, extras: '{"ids":[6]}' }];
  const a = regraEfetiva(prod, rg, opts);
  assert.equal(a.origem, 'automática pelo tamanho'); assert.equal(a.caixaId, 2); assert.deepEqual(a.extras, [6], 'extras do padrão da categoria seguem');
  assert.equal(a.auto.caixa, 'Caixa P 16×11×6');
  assert.equal(regraEfetiva({ ...prod, dimensions: null }, rg, opts).origem, 'padrão da categoria');
  assert.equal(regraEfetiva({ ...prod, dimensions: null }, rg, opts).semAuto, 'sem medida');
  assert.equal(regraEfetiva({ ...prod, dimensions: dims(60, 60, 60) }, [], opts).origem, 'nenhuma');
  assert.equal(regraEfetiva({ ...prod, dimensions: dims(60, 60, 60) }, [], opts).semAuto, 'nenhuma caixa cabe');
  rg.push({ escopo: 'modelo', escopo_id: 'm1', caixa_id: 3, extras: null });
  assert.equal(regraEfetiva(prod, rg, opts).origem, 'do modelo', 'regra manual vence a automática');
  rg.push({ escopo: 'produto', escopo_id: 'p1', caixa_id: 4, extras: null });
  assert.equal(regraEfetiva(prod, rg, opts).caixaId, 4);
  assert.equal(regraEfetiva(prod, [], {}).origem, 'nenhuma', 'sem opts: comportamento antigo');
});

test('pedido com vários itens: a MAIOR embalagem (por volume) entre os itens', () => {
  const c = custoPedido([{ caixaId: 9, extras: [] }, { caixaId: 2, extras: [] }], [{ id: 1, nome: 'Etiqueta', tipo: 'etiqueta', custo_cents: 30, sempre: 1, ativo: 1, ordem: 1 }, ...EMB], {});
  assert.deepEqual(c.linhas.map((l) => l.nome), ['Etiqueta', 'Caixa P'], 'Caixa P 16×11×6 (1056 cm³) é maior que o envelope 25×18×2 (900 cm³)');
  const g = custoPedido([{ caixaId: 4, extras: [] }, { caixaId: 3, extras: [] }, { caixaId: 9, extras: [] }], EMB, {});
  assert.deepEqual(g.linhas.map((l) => l.nome), ['Caixa G']);
});

test('medidas: só caixa/envelope, os três de 0,1 a 300, vazio limpa; folga na config; bloco Envio mostra a automática', async () => {
  assert.equal(lerMedidas({}), undefined); assert.equal(lerMedidas({ comp_cm: '', larg_cm: '', alt_cm: '' }), null);
  assert.deepEqual(lerMedidas({ comp_cm: '20', larg_cm: '15,5', alt_cm: 8 }), [20, 15.5, 8]);
  assert.throws(() => lerMedidas({ comp_cm: 20, larg_cm: '', alt_cm: 8 }), /os três/);
  const st = mundo(); await st.svc.ensure();
  await st.svc.salvarInsumo({ comp_cm: 20, larg_cm: 15, alt_cm: 8 }, {}, id(st, 'Caixa M'));
  assert.deepEqual([st.ins.find((i) => i.nome === 'Caixa M').comp_cm, st.ins.find((i) => i.nome === 'Caixa M').alt_cm], [20, 8]);
  await assert.rejects(st.svc.salvarInsumo({ comp_cm: 1, larg_cm: 1, alt_cm: 1 }, {}, id(st, 'Plástico bolha')), /só em caixa ou envelope/);
  const env = await st.svc.salvarInsumo({ nome: 'Envelope bolha', tipo: 'envelope', custo: '0,40', comp_cm: 25, larg_cm: 18, alt_cm: 2 }, {});
  assert.equal(st.ins.find((i) => i.id === env.id).tipo, 'envelope');
  assert.equal(st.ins.find((i) => i.id === env.id).alt_cm, null, 'envelope: altura salva NULL');
  const r = await st.svc.salvarConfig({ folga_cm: '0,5' });
  assert.equal(r.config.folga_cm, 0.5);
  await assert.rejects(st.svc.salvarConfig({ folga_cm: 9 }), /0 a 5/);
  // produto 19 × 14 × 7: Caixa M; capinha fina vai no envelope; sem medida avisa
  st.prods[0].dimensions = dims(19, 14, 7); st.prods[1].dimensions = dims(20, 14, 2);
  const e = await st.svc.envioDoProduto('p1');
  assert.equal(e.regra.origem, 'automática pelo tamanho'); assert.equal(e.automatica.caixa, 'Caixa M 20×15×8'); assert.equal(e.automatica.medidasTexto, '14 × 19 × 7 cm');
  assert.equal((await st.svc.envioDoProduto('p2')).automatica.caixa, 'Envelope bolha 25×18', 'envelope: só C × L');
  const s3 = await st.svc.envioDoProduto('p3');
  assert.equal(s3.automatica.motivo, 'sem medida'); assert.equal(s3.regra.semAuto, 'sem medida');
  // trocar à mão vira regra do produto e vence a automática
  await st.svc.salvarEnvio({ escopo: 'produto', escopoId: 'p1', caixaId: id(st, 'Caixa G'), extras: [] });
  assert.equal((await st.svc.envioDoProduto('p1')).regra.origem, 'próprio do produto');
  // envelope é embalagem: entra como caixa, não como extra
  await assert.rejects(st.svc.salvarEnvio({ escopo: 'produto', escopoId: 'p2', caixaId: id(st, 'Plástico bolha') }), /Caixa inválida/);
  await st.svc.salvarEnvio({ escopo: 'produto', escopoId: 'p2', caixaId: env.id, extras: [env.id] });
  assert.equal(JSON.parse(st.regras.find((x) => x.escopo_id === 'p2').extras).ids.length, 0);
  // painel (rota do monitor) usa a automática
  const pn = await st.svc.paraProdutos(['p3']);
  assert.equal(pn.envio.p3.semAuto, 'sem medida');
});


// envelope-2-medidas-v1 (08/12/2026, pedido do dono: "para envelope não tem as 3 medidas"): envelope só C × L; estica com a espessura.
const ENV = (extra = {}) => ({ id: 30, nome: 'Envelope 20x28', tipo: 'envelope', custo_cents: 35, sempre: 0, ativo: 1, ordem: 9, comp_cm: 20, larg_cm: 28, alt_cm: null, ...extra });
const PP = { id: 31, nome: 'Caixa PP', tipo: 'caixa', custo_cents: 70, sempre: 0, ativo: 1, ordem: 10, comp_cm: 16, larg_cm: 11, alt_cm: 8 };

test('envelope 2 medidas: capinha 16×8×1,5 cabe no envelope 20×28', () => {
  const a = caixaAutomatica({ dimensions: dims(16, 8, 1.5) }, [ENV()], 0.5);
  assert.equal(a.caixa?.nome, 'Envelope 20x28'); assert.equal(a.deitado, false);
  assert.equal(nomeComMedidas(ENV()), 'Envelope 20x28 20×28');
  assert.equal(regraEfetiva({ id: 'x', dimensions: dims(16, 8, 1.5) }, [], { insumos: [ENV()], folgaCm: 0.5 }).auto.caixa, 'Envelope 20x28 20×28');
  // alt_cm antigo no envelope é ignorado
  assert.equal(cabe(medidasProduto(dims(16, 8, 1.5)), ENV({ alt_cm: 0.2 }), 0.5), true);
});

test('envelope 2 medidas: 30×20×10 não cabe (espessura), nem num envelope enorme; limite configurável', () => {
  const grande = ENV({ comp_cm: 80, larg_cm: 80 });
  assert.equal(cabe(medidasProduto(dims(30, 20, 10)), grande, 0.5), false, '10 > 4 cm');
  assert.equal(cabe(medidasProduto(dims(30, 20, 10)), grande, 0.5, 12), true, 'com limite 12 cabe');
  assert.equal(caixaAutomatica({ dimensions: dims(30, 20, 10) }, [ENV(), grande], 0.5).motivo, 'nenhuma caixa cabe');
  assert.equal(cabe(medidasProduto(dims(16, 8, 4)), ENV(), 0.5), true, '4 cm (igual ao limite) cabe');
  // soma estoura: 20 + 2 > 20 − 1 no lado curto, mas girado 20 + 2 ≤ 27 e 18 + 2 ≤ 19? não → não cabe
  assert.equal(cabe(medidasProduto(dims(20, 18, 2)), ENV(), 0.5), false);
});

test('envelope 2 medidas: envelope girado (C↔L)', () => {
  // 24 × 10 × 1 num envelope C 15 × L 30: normal 24+1 ≤ 14? não; girado 24+1 ≤ 29 e 10+1 ≤ 14 → cabe
  const e = ENV({ comp_cm: 15, larg_cm: 30 });
  assert.equal(cabe(medidasProduto(dims(24, 10, 1)), e, 0.5), true);
  assert.equal(cabe(medidasProduto(dims(24, 10, 1)), ENV({ comp_cm: 30, larg_cm: 15 }), 0.5), true, 'mesmo resultado nas duas ordens');
  assert.equal(cabe(medidasProduto(dims(24, 14, 1)), e, 0.5), false, '14+1 > 14 nos dois sentidos');
});

test('envelope 2 medidas: escolha pelo menor custo entre envelope e Caixa PP; empate = menor área', () => {
  const p = { dimensions: dims(14, 8, 1.5) }; // cabe nos dois
  assert.equal(caixaAutomatica(p, [PP, ENV({ custo_cents: 35 })], 0.5).caixa.nome, 'Envelope 20x28', 'envelope mais barato');
  assert.equal(caixaAutomatica(p, [PP, ENV({ custo_cents: 90 })], 0.5).caixa.nome, 'Caixa PP', 'caixa mais barata');
  assert.equal(caixaAutomatica(p, [ENV({ custo_cents: 70 }), PP], 0.5).caixa.nome, 'Caixa PP', 'empate: área 16×11 < 20×28');
  // 2 envelopes reais: P1 30×20 (R$ 0,12) e M1 36×26 (R$ 0,22)
  const P1 = ENV({ id: 40, nome: 'Envelope P1', custo_cents: 12, comp_cm: 30, larg_cm: 20 });
  const M1 = ENV({ id: 41, nome: 'Envelope M1', custo_cents: 22, comp_cm: 36, larg_cm: 26 });
  assert.equal(caixaAutomatica({ dimensions: dims(16, 8, 1.5) }, [PP, P1, M1], 0.5).caixa.nome, 'Envelope P1');
  assert.equal(caixaAutomatica({ dimensions: dims(28, 18, 2) }, [PP, P1, M1], 0.5).caixa.nome, 'Envelope M1', '28+2 > 29 no P1; 30 ≤ 35 e 20 ≤ 25 no M1');
  // pedido com caixa + envelope: a caixa (o envelope vai dentro); dois envelopes: o de maior área
  assert.deepEqual(custoPedido([{ caixaId: 40 }, { caixaId: 31 }], [PP, P1, M1], {}).linhas.map((l) => l.nome), ['Caixa PP']);
  assert.deepEqual(custoPedido([{ caixaId: 40 }, { caixaId: 41 }], [PP, P1, M1], {}).linhas.map((l) => l.nome), ['Envelope M1']);
});

test('envelope 2 medidas: API salva alt NULL, aceita sem altura; caixa continua exigindo as 3; espessura máxima na config', async () => {
  assert.deepEqual(lerMedidas({ comp_cm: '20', larg_cm: '28', alt_cm: '' }, 'envelope'), [20, 28, null]);
  assert.deepEqual(lerMedidas({ comp_cm: 20, larg_cm: 28 }, 'envelope'), [20, 28, null]);
  assert.deepEqual(lerMedidas({ comp_cm: 20, larg_cm: 28, alt_cm: 3 }, 'envelope'), [20, 28, null], 'altura do envelope é descartada');
  assert.equal(lerMedidas({ comp_cm: '', larg_cm: '' }, 'envelope'), null);
  assert.throws(() => lerMedidas({ comp_cm: 20, larg_cm: '' }, 'envelope'), /os dois/);
  assert.throws(() => lerMedidas({ comp_cm: 20, larg_cm: 28, alt_cm: '' }, 'caixa'), /os três/);
  const st = mundo(); await st.svc.ensure();
  const e = await st.svc.salvarInsumo({ nome: 'Envelope teste', tipo: 'envelope', custo: '0,35', comp_cm: 20, larg_cm: 28 }, {});
  const row = st.ins.find((i) => i.id === e.id);
  assert.deepEqual([row.comp_cm, row.larg_cm, row.alt_cm], [20, 28, null]);
  await st.svc.salvarInsumo({ comp_cm: 22, larg_cm: 30, alt_cm: 5 }, {}, e.id);
  assert.deepEqual([row.comp_cm, row.larg_cm, row.alt_cm], [22, 30, null], 'editar envelope também zera a altura');
  await assert.rejects(st.svc.salvarInsumo({ comp_cm: 20, larg_cm: 15 }, {}, id(st, 'Caixa M')), /os três/);
  assert.equal((await st.svc.config()).envelope_esp_max_cm, 4, 'padrão 4 cm');
  assert.equal((await st.svc.salvarConfig({ envelope_esp_max_cm: '2,5' })).config.envelope_esp_max_cm, 2.5);
  await assert.rejects(st.svc.salvarConfig({ envelope_esp_max_cm: 0 }), /0,1 a 30/);
  // bloco Envio do produto: origem automática com o envelope
  st.prods[0].dimensions = dims(16, 8, 1.5);
  const env = await st.svc.envioDoProduto('p1');
  assert.equal(env.regra.origem, 'automática pelo tamanho'); assert.equal(env.automatica.caixa, 'Envelope teste 22×30');
  st.prods[0].dimensions = dims(16, 8, 3); // 3 > 2,5 configurado
  assert.notEqual((await st.svc.envioDoProduto('p1')).automatica.caixa, 'Envelope teste 22×30');
});
