'use strict';
// kits-auto-v1 (08/12/2026, pedido do dono): kits automáticos (núcleo puro + patch do server.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const k = require('../services/kitAutoCore.cjs');
const insumosPuro = require('../services/insumosEnvio.cjs');
const { patch, MARK, ANCHOR } = require('../scripts/deploy-kits-auto.cjs');

const cfg = k.normConfig({});
const ml = { mlClassico: { pct: 12, fixaAbaixoRazao: 0.499, freteCents: 2000 }, mlPremium: { pct: 17, fixaAbaixoRazao: 0.499, freteCents: 2000 } };

test('Shopee M: taxa = repasse real (5 × R$ 5,99 → R$ 22,47; 79,00 → 24,25; 150 → 48,50; 199 → 57,81)', () => {
  const soma = (p, n = 1) => { const t = k.taxasCanal('shopee_m', p); return (t.comissao + t.fixa) * n; };
  assert.ok(Math.abs(soma(599, 5) - 2247) <= 5);
  assert.equal(soma(7900), 2425);
  assert.equal(soma(15000), 4850);
  assert.equal(soma(19900), 5781);
  assert.ok(Math.abs(soma(1099) - 724) <= 1); // real 7,24 (arredondamento da Shopee)
  const g = k.taxasCanal('shopee_g', 2900); assert.equal(g.comissao + g.fixa, 1030); // CPF: tabela pura
});

test('taxa fixa é por ITEM: o kit paga uma vez (5 × R$ 5,99 avulso dá prejuízo; o kit 10 fecha 20%)', () => {
  const r = k.precificarKits({ canal: 'shopee_m', precoAvulsoCents: 599, custoUnitCents: 270, tamanhos: [5, 10], cfg });
  assert.ok(r.avulso.lucroCents < 0);
  const k10 = r.kits.find((x) => x.n === 10);
  assert.ok(k10 && k10.margemPct >= 20);
  assert.equal(k10.fixaCents, 450);
  assert.ok(r.naoCompensa.some((x) => x.n === 5 && /nem sem desconto/.test(x.motivo)));
});

test('tamanho pelo estoque com folga de 2 kits: 5 fora; 6–9 → 3 (senão 2); 10–19 → 5; 20+ → 5 e 10', () => {
  assert.equal(k.tamanhosDoKit(5, cfg), null);
  assert.deepEqual(k.tamanhosDoKit(6, cfg), { tamanhos: [3, 2], modo: 'primeiro' });
  assert.deepEqual(k.tamanhosDoKit(9, cfg), { tamanhos: [3, 2], modo: 'primeiro' });
  assert.deepEqual(k.tamanhosDoKit(10, cfg), { tamanhos: [5], modo: 'todos' });
  assert.deepEqual(k.tamanhosDoKit(19, cfg), { tamanhos: [5], modo: 'todos' });
  assert.deepEqual(k.tamanhosDoKit(20, cfg), { tamanhos: [5, 10], modo: 'todos' });
});

test('escada: preço por unidade cai quando o kit cresce e respeita a margem mínima', () => {
  const freteBaixo = { mlClassico: { pct: 12, freteCents: 0 } }; // sem frete (a regra do frete tem teste próprio)
  const r = k.precificarKits({ canal: 'ml_classico', precoAvulsoCents: 3900, custoUnitCents: 750, tamanhos: [5, 10], modelo: freteBaixo, cfg });
  assert.equal(r.kits.length, 2);
  const [k5, k10] = r.kits;
  assert.ok(k10.unidade.precoCents < k5.unidade.precoCents);
  assert.ok(k5.unidade.precoCents <= 3900);
  for (const x of r.kits) { assert.ok(x.margemPct >= 20); assert.equal(x.precoCents % 100, 90); }
  assert.equal(k5.descontoEscadaPct, 10); assert.equal(k10.descontoEscadaPct, 15);
});

test('margem manda: desconto da escada que não dá 20% vira o maior desconto que dá (limitadoPelaMargem)', () => {
  const r = k.precificarKits({ canal: 'shopee_m', precoAvulsoCents: 2490, custoUnitCents: 1000, tamanhos: [5], cfg, envioCents: 714 });
  const k5 = r.kits[0];
  assert.ok(k5.limitadoPelaMargem);
  assert.ok(k5.margemPct >= 20);
  const umAbaixo = k.lucroPedido({ canal: 'shopee_m', precoCents: k5.precoCents - 100, n: 5, custoUnitCents: 1000, cfg, envioCents: 714 });
  assert.ok(umAbaixo.margemPct < 20); // R$ 1 a menos já não fecha
});

test('nem sem desconto dá a margem → não compensa (não cria)', () => {
  const r = k.precificarKits({ canal: 'shopee_m', precoAvulsoCents: 150, custoUnitCents: 60, tamanhos: [5, 10], cfg });
  assert.equal(r.kits.length, 0);
  assert.equal(r.naoCompensa.length, 2);
});

test('kit maior com preço por unidade igual ou maior que o menor sai, com o motivo', () => {
  // ML: kit 10 passa de R$ 79 e paga frete; com frete alto não consegue ficar mais barato por unidade que o kit 5
  const caro = { mlClassico: { pct: 12, freteCents: 9000 } };
  const r = k.precificarKits({ canal: 'ml_classico', precoAvulsoCents: 1500, custoUnitCents: 500, tamanhos: [5, 10], modelo: caro, cfg });
  assert.ok(r.kits.length <= 2);
  for (let i = 1; i < r.kits.length; i++) assert.ok(r.kits[i].unidade.precoCents < r.kits[i - 1].unidade.precoCents);
});

test('kits-auto-v2: no ML, kit ≥ R$ 79 que dá menos por unidade que a avulsa (frete) não vira proposta', () => {
  const r = k.precificarKits({ canal: 'ml_classico', precoAvulsoCents: 3900, custoUnitCents: 750, tamanhos: [5, 10], modelo: ml, cfg });
  assert.equal(r.kits.length, 0);
  assert.ok(r.naoCompensa.every((x) => /não compensa no ML \(frete\)/.test(x.motivo) && x.freteML));
  // abaixo de R$ 79 (sem frete) segue; e na Shopee a regra não vale
  const barato = k.precificarKits({ canal: 'ml_classico', precoAvulsoCents: 1490, custoUnitCents: 300, tamanhos: [5], modelo: ml, cfg });
  assert.equal(barato.kits.length, 1); assert.ok(barato.kits[0].precoCents < 7900);
  const sh = k.precificarKits({ canal: 'shopee_m', precoAvulsoCents: 3900, custoUnitCents: 750, tamanhos: [5, 10], cfg });
  assert.equal(sh.kits.length, 2);
});

test('ML sem comissão real da categoria não calcula (nada inventado)', () => {
  assert.equal(k.taxasCanal('ml_classico', 5000, {}), null);
  const r = k.precificarKits({ canal: 'ml_classico', precoAvulsoCents: 5000, custoUnitCents: 1000, tamanhos: [5], cfg });
  assert.equal(r.kits.length, 0);
});

test('ML: taxa fixa só abaixo de R$ 12,50; frete do vendedor a partir de R$ 79', () => {
  assert.deepEqual(k.taxasCanal('ml_classico', 990, ml), { comissao: 119, fixa: 494, frete: 0, freteEstimado: false });
  assert.equal(k.taxasCanal('ml_classico', 5000, ml).fixa, 0);
  assert.equal(k.taxasCanal('ml_classico', 7900, ml).frete, 2000);
  const est = k.taxasCanal('ml_classico', 9000, { mlClassico: { pct: 12 }, freteMlPadraoCents: 2200 });
  assert.equal(est.frete, 2200); assert.equal(est.freteEstimado, true);
});

test('caixa do kit pelo volume das N unidades (empilhando), a mais barata onde cabe (envelope plano até a espessura)', () => {
  const ins = [
    { id: 2, nome: 'Caixa PP', tipo: 'caixa', custo_cents: 70, sempre: 0, ativo: 1, comp_cm: 16, larg_cm: 11, alt_cm: 8 },
    { id: 4, nome: 'Caixa G1', tipo: 'caixa', custo_cents: 439, sempre: 0, ativo: 1, comp_cm: 32, larg_cm: 30, alt_cm: 10 },
    { id: 3, nome: 'Caixa M', tipo: 'caixa', custo_cents: 0, sempre: 0, ativo: 1 },
  ];
  assert.equal(k.caixaDoKit([10, 6, 2], 1, ins, 0.5, insumosPuro).caixa.nome, 'Caixa PP');
  assert.equal(k.caixaDoKit([10, 6, 2], 3, ins, 0.5, insumosPuro).caixa.nome, 'Caixa PP'); // 3 × 2 cm = 6 cm de altura
  assert.equal(k.caixaDoKit([10, 6, 2], 10, ins, 0.5, insumosPuro).caixa.nome, 'Caixa G1');
  assert.equal(k.caixaDoKit([40, 6, 2], 2, ins, 0.5, insumosPuro).motivo, 'nenhuma caixa cabe o kit');
  assert.equal(k.caixaDoKit(null, 2, ins, 0.5, insumosPuro).motivo, 'sem medida');
  const comEnvelope = [...ins, { id: 9, nome: 'Envelope', tipo: 'envelope', custo_cents: 30, sempre: 0, ativo: 1, comp_cm: 30, larg_cm: 20 }];
  assert.equal(k.caixaDoKit([10, 6, 1], 2, comEnvelope, 0.5, insumosPuro, 4).caixa.nome, 'Envelope'); // 2 × 1 cm = 2 cm, cabe no envelope
  assert.equal(k.caixaDoKit([10, 6, 2], 10, comEnvelope, 0.5, insumosPuro, 4).caixa.nome, 'Caixa G1'); // 10 unidades não cabem no envelope (espessura até 4 cm)
});

test('não repete kit que já existe (combo, SKU de kit ou nome "Kit N" parecido) nem faz kit de kit', () => {
  const ctx = { combos: new Map([['p1', [{ quantity: 2, sku: '2CCRG6100', name: '2 Caixas' }]]]),
    porSku: new Map([['CBHDMI15MK5', { sku: 'CBHDMI15MK5', name: 'Kit Cabo Hdmi Kit:5' }]]),
    kitsPorNome: [{ id: 'x', sku: 'AT20ABIK', name: 'Kit 2 Adaptadores Tomada Benjamin 10A 20A Plug Pino Grosso 250v Plugue Bivolt' }] };
  assert.equal(k.kitExistente({ id: 'p1', sku: 'CCRG6100', name: 'Caixa de Cabo' }, 2, ctx).como, 'combo do MdV');
  assert.equal(k.kitExistente({ id: 'p2', sku: 'CBHDMI15M', name: 'Cabo Hdmi 1,50m' }, 5, ctx).como, 'SKU de kit');
  assert.equal(k.kitExistente({ id: 'p3', sku: 'AT20ABI', name: 'Adaptador Tomada Benjamin 10A 20A Plug Pino Grosso 250v Plugue Bivolt' }, 2, ctx).como, 'nome parecido');
  assert.equal(k.kitExistente({ id: 'p3', sku: 'AT20ABI', name: 'Adaptador Tomada Benjamin 10A 20A Plug Pino Grosso 250v Plugue Bivolt' }, 5, ctx), null);
  assert.equal(k.jaEhKit('Kit Cabo Hdmi 1,50m (Sem Embalagem) Kit:2 cabos'), true);
  assert.equal(k.motivoForaKit({ status: 'active', name: 'Kit 2 Adaptadores', stock_quantity: 15, price_retail: '2399.00', price_cost: '500.00' }), 'já é kit (cadastro com estoque próprio)');
});

test('fora: custo >= preço, sem custo, custo suspeito, estoque baixo', () => {
  const base = { status: 'active', name: 'Cabo', stock_quantity: 10, price_retail: '1000.00', price_cost: '300.00' };
  assert.equal(k.motivoForaKit(base), '');
  assert.match(k.motivoForaKit({ ...base, price_cost: '1000.00' }), /custo igual/);
  assert.match(k.motivoForaKit({ ...base, price_cost: null }), /sem custo/);
  assert.match(k.motivoForaKit({ ...base, price_cost: '1.00' }), /suspeito/);
  assert.match(k.motivoForaKit({ ...base, stock_quantity: 5 }), /estoque 5/);
});

test('prioridade: prejuízo primeiro, depois o maior estoque parado', () => {
  const o = k.ordenarPrioridade([{ sku: 'A', prejuizos: 0, valorParadoCents: 9e6 }, { sku: 'B', prejuizos: 2, valorParadoCents: 1 }, { sku: 'C', prejuizos: 0, valorParadoCents: 1e6 }]);
  assert.deepEqual(o.map((x) => x.sku), ['B', 'A', 'C']);
});

test('escada configurável (texto do painel) e título do kit', () => {
  const c = k.normConfig({ escada: '2:4,3:6,5:12,10:20', margemMinima: 25 });
  assert.deepEqual(c.escada, { 2: 4, 3: 6, 5: 12, 10: 20 });
  assert.equal(c.margemMinima, 25);
  assert.equal(k.tituloKit(5, 'Kit Cabo HDMI'), 'Kit 5 Cabo HDMI');
  assert.match(k.notaDescricaoKit(3, 'Fonte 12V'), /Kit com 3 unidades/);
});

test('patch do server.js: guarda a api da equipe ML e registra a rota só-leitura (idempotente)', () => {
  const src = `const insumosEnvioVps = 1; const botMonitorApiVps = 2;\nasync function getBlingProductDetailAuthHeaderVps() {}\nasync function readBlingProxyResponse() {}\n${ANCHOR}\ny\n`;
  const out = patch(src);
  assert.ok(out.includes(MARK));
  assert.ok(out.includes("require('./services/kitAutoServer.cjs').createKitAuto("));
  assert.ok(out.includes('const agentMlDraftApiVps = '));
  assert.ok(out.includes("require('./services/kitBlingCreate.cjs').createKitBling(")); // kits-auto-v2
  assert.equal(patch(out), out);
  assert.throws(() => patch('sem âncora'), /âncora/);
});
