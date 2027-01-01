'use strict';
// custo-medio-auto-v1 (01/01/2027): entrada lançada no Bling atualiza o custo médio do MdV; o que não é compra não conta; dúvida vai para Pendências.
process.env.MDV_TESTE = '1';
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs');
const { comprasDe, media, suspeito, createCustoMedioAuto } = require('../services/custoMedioAuto.cjs');
const H = 3600e3; const T0 = Date.parse('2027-01-02T12:00:00Z');
const ent = (em, entrada, compra, x = {}) => ({ em, entrada, compra, obs: '', origem: '', ...x });
function mundo({ custo = 500, estoque = 20, loja = 1490 } = {}) {
  const m = { t: T0, tela: [], eventos: [], linhas: [], visto: new Map(), pend: [], avisos: [], custos: [], conf: [], digitado: [], leituras: 0, taxa: 0 };
  m.p = { id: 'p1', sku: 'S1', name: 'Capa', bling_id: '900', price_cost: custo, price_retail: loja, stock_quantity: estoque, created_at: new Date(T0 - 90 * 24 * H), is_parent: 0, is_combo: 0, unidades: 0, categoria: 'Capas' };
  const pool = { async query(sql, a = []) {
    if (/^INSERT IGNORE INTO mdv_custo_medio_visto/.test(sql)) { if (!m.visto.has('inicio')) m.visto.set('inicio', { bling_id: 'inicio', ate_ms: a[0], tentativas: 0 }); return [{}]; }
    if (/^INSERT INTO mdv_custo_medio_visto/.test(sql)) { m.visto.set(a[0], { bling_id: a[0], ate_ms: a[1], tentativas: a[2] }); return [{}]; }
    if (/WHERE bling_id = 'inicio'/.test(sql)) return [[m.visto.get('inicio')]];
    if (/FROM mdv_custo_medio_visto/.test(sql)) return [[...m.visto.values()]];
    if (/FROM bling_stock_webhook_inbox/.test(sql)) return [m.eventos.filter((e) => e.received_at > a[0])];
    if (/SELECT DISTINCT bling_id FROM mdv_custo_medio/.test(sql)) return [m.linhas.filter((l) => l.estado === 'sem_preco' && l.lanc_ms < a[0])];
    if (/^SELECT \* FROM mdv_custo_medio/.test(sql)) return [m.linhas.map((l) => ({ ...l }))];
    if (/^INSERT INTO mdv_custo_medio \(/.test(sql)) { const k = { product_id: a[0], bling_id: a[1], sku: a[2], lanc_ms: a[3], quantidade: a[4], compra_cents: a[5], custo_novo: a[6], antes: a[7], custo_antes: a[8], custo_depois: a[9], estado: a[10], nota: a[11] }; const i = m.linhas.findIndex((l) => l.lanc_ms === k.lanc_ms && l.quantidade === k.quantidade); if (i < 0) m.linhas.push({ id: m.linhas.length + 1, ...k }); else Object.assign(m.linhas[i], k); return [{}]; }
    if (/^UPDATE mdv_custo_medio SET estado = 'apagado'/.test(sql)) { m.linhas.find((l) => l.id === a[0]).estado = 'apagado'; return [{}]; }
    if (/FROM products p LEFT JOIN/.test(sql)) return [[{ ...m.p }]];
    if (/FROM entrada_conferencias/.test(sql)) return [m.conf.filter((c) => c >= a[2])];
    if (/FROM mdv_pendencias WHERE/.test(sql)) return [m.digitado.filter((c) => c >= a[1])];
    if (/^INSERT INTO mdv_pendencias_avisos/.test(sql)) { m.pend.push(a[1]); return [{}]; }
    if (/SELECT id FROM mdv_custo_medio WHERE product_id/.test(sql)) return [m.linhas.filter((l) => l.estado === 'aplicado' && l.quantidade === a[1])];
    return [[]];
  } };
  m.api = createCustoMedioAuto({ pool, now: () => m.t, logger: {}, taxaFreteDe: async () => m.taxa, avisar: async (g, l) => { m.avisos.push([g, l.join('\n')]); }, lerLancamentos: async () => { m.leituras++; if (m.falha) throw new Error('caiu'); return m.tela; },
    manualCost: { updateCost: async (id, b) => { assert.equal(b.expected_cost_cents, m.p.price_cost); m.p.price_cost = b.cost_cents; m.custos.push(b.cost_cents); } } });
  m.evento = (operacao, quantidade, saldo) => m.eventos.push({ received_at: new Date(m.t), payload: { event: 'stock.created', date: new Date(m.t).toISOString(), data: { operacao, quantidade, saldoFisicoTotal: saldo, produto: { id: 900 } } } });
  m.passa = (ms) => { m.t += ms; };
  return m;
}
const comeca = async (x) => { const m = mundo(x); await m.api.rodada(); m.passa(H); return m; };

test('puro: o que conta como compra, média e trava', () => {
  const l = comprasDe([ent(3, 10, 6), ent(1, 5, null), ent(2, 1, 59, { obs: 'Estorno de lançamento em Venda 11809', origem: '11809' }), ent(4, 3, 0), { em: 5, compra: 2.77, saldo: 15, saldoAntes: 0 }, { em: 6, compra: 5, saldo: 2, saldoAntes: 9 }, { em: 7, compra: 0, saldo: 9, saldoAntes: 2 }]);
  assert.deepEqual(l, [{ em: 3, quantidade: 10, compraCents: 600, antes: null }, { em: 4, quantidade: 3, compraCents: null, antes: null }, { em: 5, quantidade: 15, compraCents: 277, antes: 0 }]);
  assert.equal(media({ antes: 10, custoAntes: 500, quantidade: 10, custoNovo: 600 }), 550); assert.equal(media({ antes: 0, custoAntes: 500, quantidade: 3, custoNovo: 600 }), 600);
  assert.ok(suspeito({ custoNovo: 1400, custoAntes: 500, precoLoja: 1490 })); assert.ok(suspeito({ custoNovo: 100, custoAntes: 500, precoLoja: 1490 })); assert.equal(suspeito({ custoNovo: 600, custoAntes: 500, precoLoja: 1490 }), '');
});
test('10 a 5,00 + 10 a 5,45 (6,00 com os 10%) = 5,50; espera 15 min; não conta duas vezes; avisa em Resultados', async () => {
  const m = await comeca({ estoque: 18 }); m.evento('E', 10, 20); m.tela = [ent(m.t, 10, 5.45), ent(m.t - 900 * H, 10, 4)];
  await m.api.rodada(); assert.equal(m.custos.length, 0, 'ainda lançando'); m.passa(16 * 60e3); await m.api.rodada(); assert.deepEqual(m.custos, [550]);
  m.evento('E', 1, 21); m.passa(16 * 60e3); await m.api.rodada(); assert.deepEqual(m.custos, [550]); assert.match(m.avisos[0][1], /Entrou: 10 a R\$ 5,45\nCusto: R\$ 5,00 → R\$ 5,50/); assert.equal(m.avisos[0][0], 'resultados');
  assert.equal(await m.api.jaContou('p1', 10), true); assert.equal(await m.api.jaContou('p1', 7), false);
});
test('sem preço: espera; preço posto depois entra com o estoque de antes da entrada; 24 h sem preço vai para Pendências uma vez', async () => {
  const m = await comeca(); m.evento('E', 10, 20); const em = m.t; m.tela = [ent(em, 10, 0)]; m.passa(16 * 60e3); await m.api.rodada(); assert.equal(m.linhas[0].estado, 'sem_preco'); assert.equal(m.pend.length, 0);
  m.passa(3 * H); m.evento('E', 10, 20); m.tela = [ent(em, 10, 5.45)]; m.passa(16 * 60e3); await m.api.rodada(); assert.deepEqual(m.custos, [550]);
  const n = await comeca(); n.evento('E', 4, 20); n.tela = [ent(n.t, 4, 0)]; n.passa(16 * 60e3); await n.api.rodada(); n.passa(25 * H); await n.api.rodada(); await n.api.rodada(); assert.equal(n.pend.length, 1); assert.match(n.pend[0], /entrada de 4 em .* sem preço de compra/); assert.equal(n.custos.length, 0); const l = n.leituras; await n.api.rodada(); assert.equal(n.leituras, l);
});
test('preço corrigido refaz; lançamento apagado desfaz; se o custo mudou por fora, não mexe', async () => {
  const m = await comeca(); m.evento('E', 10, 20); const em = m.t; m.tela = [ent(em, 10, 5.45)]; m.passa(16 * 60e3); await m.api.rodada();
  m.evento('E', 10, 20); m.tela = [ent(em, 10, 7.27)]; m.passa(16 * 60e3); await m.api.rodada(); assert.deepEqual(m.custos, [550, 650]);
  m.evento('E', 1, 11); m.tela = [ent(em - H, null, null)]; m.passa(16 * 60e3); await m.api.rodada(); assert.deepEqual(m.custos, [550, 650, 500]);
  const n = await comeca(); n.evento('E', 10, 20); const e2 = n.t; n.tela = [ent(e2, 10, 5.45)]; n.passa(16 * 60e3); await n.api.rodada(); n.p.price_cost = 700; n.evento('E', 10, 20); n.tela = [ent(e2, 10, 7.27)]; n.passa(16 * 60e3); await n.api.rodada(); assert.deepEqual(n.custos, [550]); assert.equal(n.pend.length, 1);
});
test('já cuidado na Entrada ou em Pendências, kit, família e celular ficam fora; lançamento de antes de ligar não conta', async () => {
  for (const f of [(m) => m.conf.push(new Date(m.t + 60e3)), (m) => m.digitado.push(new Date(m.t + 60e3)), (m) => { m.p.created_at = new Date(m.t + 60e3); }, (m) => { m.p.is_combo = 1; }, (m) => { m.p.unidades = 2; }, (m) => { m.p.categoria = 'Smartphones'; }, (m) => { m.velho = true; }]) {
    const m = await comeca(); f(m); m.evento('E', 10, 20); m.tela = [ent(m.velho ? T0 - H : m.t, 10, 5.45)]; m.passa(16 * 60e3); await m.api.rodada(); assert.equal(m.custos.length, 0, String(f));
  }
});
test('suspeito vai para Pendências sem gravar; frete do lote entra; leitura que falha tenta 6 vezes e avisa uma', async () => {
  const m = await comeca(); m.evento('E', 10, 20); m.tela = [ent(m.t, 10, 14)]; m.passa(16 * 60e3); await m.api.rodada(); assert.equal(m.custos.length, 0); assert.equal(m.pend.length, 1); assert.equal(m.avisos[0][0], 'precisa');
  const f = await comeca({ custo: 0, estoque: 10 }); f.taxa = 0.1; f.evento('E', 10, 10); f.tela = [ent(f.t, 10, 5)]; f.passa(16 * 60e3); await f.api.rodada(); assert.deepEqual(f.custos, [600]);
  const n = await comeca(); n.falha = true; n.evento('E', 10, 20); n.passa(16 * 60e3); for (let i = 0; i < 9; i++) await n.api.rodada(); assert.equal(n.leituras, 6); assert.equal(n.avisos.length, 1); assert.equal(n.pend.length, 1);
});
test('ligado na Entrada e no deploy; a Reposição não conta a mesma entrada de novo', () => {
  const s = fs.readFileSync(require.resolve('../services/entradaConferenciaServer.cjs'), 'utf8'); assert.match(s, /custoMedio\.start\(\)/); assert.match(s, /custoMedio\.jaContou\(v\.produto\.id/);
  assert.ok(require('../scripts/deploy-entrada-conferencia.cjs').MODULES.includes('services/custoMedioAuto.cjs'));
});
test('duas entradas iguais no mesmo minuto: cada uma com o estoque de antes dela', async () => {
  const m = await comeca({ custo: 500, estoque: 4 }); const a = m.t; m.evento('E', 1, 3); m.passa(20e3); m.evento('E', 1, 4); m.tela = [ent(a, 1, 10), ent(a + 20e3, 1, 10)]; m.passa(16 * 60e3); await m.api.rodada();
  assert.deepEqual(m.linhas.map((l) => l.antes), [2, 3]); assert.deepEqual(m.custos, [700, 800]);
});
