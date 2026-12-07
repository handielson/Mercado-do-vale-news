// vitor-verificacao-v1 (07/12/2026): o alerta de venda com problema da Estela passa pelo 🕵️ Vítor (painel do servidor de casa)
// antes do WhatsApp. falso = não vai; real = vai com "✅ Conferido pelo Vítor" + prova; sem conferência / painel fora = vai com o aviso.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createVitorGate, aplicarVeredito } = require('../services/vitorGate.cjs');
const { createStockAuditor, dadosParaVitor } = require('../services/stockAuditServer.cjs');

const NOW = Date.parse('2026-12-07T18:37:00Z');
const PRODUTOS = [
  { id: 'p-kit', sku: 'SFKU3XK2P', name: 'Kit Suporte Flange 2 peças', category_id: 'acessorios', track_inventory: 1, is_combo: 0, bling_id: '16557505064' },
  { id: 'p-peca', sku: 'SFKU3XMVP', name: 'Suporte Flange', category_id: 'acessorios', track_inventory: 1, is_combo: 0, bling_id: '16556134733' },
  { id: 'p-capa', sku: 'CAPA1', name: 'Capa', category_id: 'acessorios', track_inventory: 1, is_combo: 0, bling_id: '901' },
];
function montar({ sku = 'CAPA1', eventos = [], vitor = null, blingGet = async () => ({ data: { formato: 'S' } }) } = {}) {
  const inseridos = []; const enviados = [];
  const venda = { channel: 'shopee', connection_id: 'primary', external_id: '261207A2DD5NHC', occurred_at: '2026-12-07T12:36:34.000Z', status: 'SHIPPED',
    sale_json: JSON.stringify({ total_cents: 4314, details: { items: [{ sku, name: 'Item', quantity: 1 }] }, customer_name: 'NAO-PODE-SAIR', customer_phone: '******76' }) };
  const pool = { query: async (sql, params = []) => {
    if (/^CREATE TABLE/.test(sql.trim())) return [[]];
    if (/FROM stock_audit_config/.test(sql)) return [[{ k: 'group_jid', v: '1203@g.us' }, { k: 'baseline_done', v: '1' }]];
    if (/FROM sales\b/.test(sql)) return [[]];
    if (/FROM orders\b/.test(sql)) return [[]];
    if (/FROM marketplace_sales_cache/.test(sql)) return [[venda]];
    if (/SELECT ref FROM stock_audit_sale_checks/.test(sql)) return [[]];
    if (/FROM products/.test(sql)) return [PRODUTOS];
    if (/FROM units/.test(sql)) return [[]];
    if (/FROM webhook_logs/.test(sql)) return [eventos];
    if (/INSERT IGNORE INTO stock_audit_sale_checks/.test(sql)) { inseridos.push(params); return [{}]; }
    throw new Error(`sql não esperado: ${sql.slice(0, 60)}`);
  } };
  const fetchImpl = async (url, init) => { enviados.push(JSON.parse(init.body).text); return { ok: true, text: async () => '{}' }; };
  const estela = createStockAuditor({ pool, now: () => NOW, fetchImpl, divisorDelayMs: 0, vitor, blingGet, logger: { warn() {} },
    evolution: { url: 'http://evo', key: 'k', instance: 'i' } });
  return { estela, inseridos, enviados };
}
const semEspera = () => { const t = global.setTimeout; global.setTimeout = (fn) => t(fn, 0); return () => { global.setTimeout = t; }; };

test('falso alarme do Vítor não vai ao dono (fica registrado com o motivo)', async () => {
  const volta = semEspera();
  const perguntas = [];
  const vitor = { conferir: async (b) => { perguntas.push(b); return { veredito: 'falso', motivo: 'kit: o Bling deu baixa nas peças (2x SFKU3XMVP às 09:39).' }; } };
  const { estela, inseridos, enviados } = montar({ vitor });
  await estela.tickSales();
  volta();
  assert.equal(perguntas.length, 1);
  assert.equal(perguntas[0].agente, 'estela');
  assert.equal(perguntas[0].tipo, 'estoque-venda');
  assert.equal(perguntas[0].dados.pedido, '261207A2DD5NHC');
  assert.doesNotMatch(JSON.stringify(perguntas[0]), /NAO-PODE-SAIR|\*\*\*\*\*\*76/, 'nada de dado de cliente para o Vítor');
  assert.equal(enviados.length, 0, 'não foi para o WhatsApp');
  assert.equal(inseridos[0][3], 'falso');
  assert.match(inseridos[0][4], /falso alarme/);
  assert.match(inseridos[0][4], /o Bling deu baixa nas peças/);
  assert.equal(inseridos[0][5], 0);
});

test('real vai ao dono com "✅ Conferido pelo Vítor" e a prova', async () => {
  const volta = semEspera();
  const vitor = { conferir: async () => ({ veredito: 'real', motivo: 'saída não veio', linhas: ['🔎 Prova: CAPA1 saída 0 de 1 no Bling (09:36 até 15:36)', '🛠️ Correção: lançar a saída de 1x CAPA1', '❓ Por quê: o saldo do Bling fica 1 a mais'] }) };
  const { estela, enviados, inseridos } = montar({ vitor });
  await estela.tickSales();
  volta();
  assert.equal(enviados.length >= 1, true);
  assert.match(enviados[0], /✅ Conferido pelo Vítor\n🔎 Prova: CAPA1 saída 0 de 1/);
  assert.match(enviados[0], /🛠️ Correção/);
  assert.equal(inseridos[0][3], 'problema');
});

test('sem conferência e painel fora: o alerta sai mesmo assim, com o motivo', async () => {
  for (const [v, re] of [[{ veredito: 'sem_conferencia', motivo: 'tempo esgotado (3 min)' }, /⚠ não deu para conferir: tempo esgotado \(3 min\)/],
    [{ veredito: 'painel_fora', motivo: 'painel fora (ECONNREFUSED)' }, /⚠ não deu para conferir: painel fora \(ECONNREFUSED\) \(aviso direto\)/]]) {
    const volta = semEspera();
    const { estela, enviados } = montar({ vitor: { conferir: async () => v } });
    await estela.tickSales();
    volta();
    assert.equal(enviados.length >= 1, true);
    assert.match(enviados[0], re);
  }
});

test('gate de verdade: painel fora (fetch falha) e tempo esgotado viram "painel_fora", nunca lança', async () => {
  const fora = createVitorGate({ url: 'http://x/api/vitor/conferir', key: 'k', fetchImpl: async () => { throw new Error('connect ECONNREFUSED'); }, logger: { warn() {} } });
  assert.equal((await fora.conferir({ agente: 'estela', tipo: 'estoque-venda', texto: 't' })).veredito, 'painel_fora');
  const lento = createVitorGate({ url: 'http://x', key: 'k', timeoutMs: 20, logger: { warn() {} },
    fetchImpl: (u, init) => new Promise((_, falha) => init.signal.addEventListener('abort', () => falha(Object.assign(new Error('aborted'), { name: 'TimeoutError' })))) });
  const segura = setTimeout(() => {}, 2000); // o AbortSignal.timeout não segura o processo sozinho
  const r = await lento.conferir({ agente: 'estela', tipo: 'estoque-venda', texto: 't' });
  clearTimeout(segura);
  assert.equal(r.veredito, 'painel_fora');
  assert.match(r.motivo, /tempo esgotado/);
  const semChave = createVitorGate({ key: '', fetchImpl: async () => { throw new Error('não devia chamar'); } });
  assert.equal((await semChave.conferir({})).veredito, 'painel_fora');
  let pedido = null;
  const ok = createVitorGate({ url: 'http://x', key: 'segredo', fetchImpl: async (u, init) => { pedido = init; return { ok: true, json: async () => ({ veredito: 'falso', motivo: 'm' }) }; } });
  assert.equal((await ok.conferir({ agente: 'estela', tipo: 'estoque-venda', texto: 't' })).veredito, 'falso');
  assert.equal(pedido.method, 'POST');
  assert.equal(pedido.headers['x-agent-key'], 'segredo');
});

test('aplicarVeredito: desligado = igual a antes', () => {
  assert.deepEqual(aplicarVeredito('aviso', { veredito: 'desligado' }), { enviar: true, status: 'problema', texto: 'aviso' });
});

test('venda ok (sem problema) não passa pelo Vítor e sai como antes', async () => {
  const volta = semEspera();
  let chamou = false;
  const { estela, enviados } = montar({ vitor: { conferir: async () => { chamou = true; return { veredito: 'falso' }; } },
    eventos: [{ event_id: 'e1', bling_id: '901', qty: 1, at: '2026-12-07T12:40:00.000Z' }] });
  await estela.tickSales();
  volta();
  assert.equal(chamou, false);
  assert.match(enviados[0], /Venda conferida/);
});

test('dadosParaVitor leva só pedido, itens e a conferência (sem cliente)', () => {
  const d = dadosParaVitor({ ref: 'mk:x', canal: 'marketplace', ref_label: 'P1', quando: '2026-12-07T12:00:00Z', cliente_id: 'C', itens: [{ sku: 'A', nome: 'n', quantidade: 2, imei: '1234' }] },
    { problemas: ['p'], propostas: ['q'], kits: [] });
  assert.deepEqual(Object.keys(d).sort(), ['canal', 'itens', 'kits', 'pedido', 'problemas', 'propostas', 'quando', 'ref']);
  assert.deepEqual(d.itens, [{ sku: 'A', nome: 'n', quantidade: 2 }]);
});

// ── Provas só leitura para o Vítor (rota /agent/monitor/verificacao/estoque-venda) ──
test('provas da venda (caso real SFKU3XK2P): kit com a peça, saída do Bling, pedido e NF-e — só GET no Bling e só SELECT no banco', async () => {
  const sqls = []; const caminhos = [];
  const venda = { channel: 'shopee', connection_id: 'primary', external_id: '261207A2DD5NHC', occurred_at: '2026-12-07T12:36:34.000Z', status: 'SHIPPED',
    sale_json: JSON.stringify({ total_cents: 4314, details: { items: [{ sku: 'SFKU3XK2P', name: 'Kit 2 Peças', quantity: 1 }] }, customer_name: 'NAO-PODE-SAIR' }) };
  const pool = { query: async (sql) => { sqls.push(sql);
    if (/^CREATE TABLE/.test(sql.trim())) return [[]];
    if (/FROM sales\b|FROM orders\b|FROM units/.test(sql)) return [[]];
    if (/FROM marketplace_sales_cache/.test(sql)) return [[venda]];
    if (/FROM products/.test(sql)) return [PRODUTOS];
    if (/FROM webhook_logs/.test(sql) && / AS op,/.test(sql)) return [[
      { event_id: 'a', bling_id: '16556134733', op: 'S', qty: 2, saldo: 35, at: '2026-12-07T12:39:33.000Z' },
      { event_id: 'b', bling_id: '16556134733', op: null, qty: null, saldo: 35, at: '2026-12-07T12:39:40.000Z' }]];
    if (/FROM webhook_logs/.test(sql)) return [[]];
    throw new Error(`sql não esperado: ${sql.slice(0, 60)}`);
  } };
  const blingGet = async (p) => { caminhos.push(p);
    if (p === '/produtos/16557505064') return { data: { formato: 'E', estrutura: { componentes: [{ produto: { id: 16556134733 }, quantidade: 2 }] } } };
    if (p === '/pedidos/vendas?numerosLojas[]=261207A2DD5NHC') return { data: [{ id: 27636709972, numero: 11693, data: '2026-12-07' }] };
    if (p === '/pedidos/vendas/27636709972') return { data: { notaFiscal: { id: 27636711565 } } };
    if (p === '/nfe/27636711565') return { data: { numero: '000919', serie: 1, dataEmissao: '2026-12-07 09:39:16', situacao: 5 } };
    throw new Error(`caminho não esperado ${p}`); };
  const estela = createStockAuditor({ pool, blingGet, now: () => NOW, logger: { warn() {} } });
  const pr = await estela.provasVenda('mk:shopee:primary:261207A2DD5NHC');
  assert.equal(pr.pedido, '261207A2DD5NHC');
  assert.equal(pr.itens[0].kit, true);
  assert.equal(pr.itens[0].is_combo, 0);
  assert.deepEqual(pr.itens[0].necessidades, [{ bling_id: '16556134733', sku: 'SFKU3XMVP', precisa: 2, por_kit: 2 }]);
  assert.deepEqual(pr.saidas, [{ bling_id: '16556134733', qty: 2, at: '2026-12-07T12:39:33.000Z' }]);
  assert.equal(pr.saldos['16556134733'].saldo, 35);
  assert.deepEqual(pr.pedido_bling, { achado: true, numero: 11693, data: '2026-12-07', nfe: { numero: '000919', serie: 1, emissao: '2026-12-07 09:39:16', situacao: 5 } });
  assert.doesNotMatch(JSON.stringify(pr), /NAO-PODE-SAIR/);
  for (const q of sqls) assert.match(q.trim(), /^(SELECT|CREATE TABLE IF NOT EXISTS)/i, 'só leitura');
  for (const p of caminhos) assert.match(p, /^\/(produtos|pedidos\/vendas|nfe)/);
});

test('leitura do Bling fora da lista é recusada antes de chamar', async () => {
  let chamou = false;
  const estela = createStockAuditor({ pool: { query: async () => [[]] }, blingGet: async () => { chamou = true; return {}; }, now: () => NOW });
  const { BLING_LEITURAS } = require('../services/stockAuditServer.cjs');
  for (const ruim of ['/produtos/1/estoque', '/estoques', '/pedidos/vendas/1/lancar-estoque', '/nfe/1/enviar', '/produtos/1?x=1']) assert.doesNotMatch(ruim, BLING_LEITURAS);
  assert.equal(await estela.composicaoBling('abc'), null);
  assert.equal(chamou, false);
});

test('deploy do Vítor: patch por âncora no server.js de produção, idempotente, GET explícito e recusa âncora ausente', () => {
  const { patch, MARK, ANCORA_ESTELA, ANCORA_ROTAS } = require('../scripts/deploy-vitor-verificacao.cjs');
  const src = ['async function getValidBlingAccessTokenForReconcileVps() {}', ANCORA_ESTELA + '  getBlingBalances: async () => new Map(),\n});',
    'const botMonitorApiVps = {};', ANCORA_ROTAS, 'fastify.listen();'].join('\n');
  const out = patch(src);
  assert.ok(out.includes(MARK));
  assert.match(out, /blingGet: async \(caminho\) =>/);
  assert.match(out, /method: 'GET'/);
  assert.doesNotMatch(out.slice(out.indexOf('blingGet')), /method: '(POST|PUT|PATCH|DELETE)'/);
  assert.match(out, /vitor: require\('\.\/services\/vitorGate\.cjs'\)\.createVitorGate/);
  assert.ok(out.indexOf('stockAuditorVps.registerMonitor') > out.indexOf('registerAgentsReportRoutes'));
  assert.equal(patch(out), out);
  assert.throws(() => patch('nada'), /âncora Estela/);
  assert.throws(() => patch(src.replace(ANCORA_ROTAS, '')), /âncora rotas/);
  assert.throws(() => patch(src.replace('async function getValidBlingAccessTokenForReconcileVps() {}', '')), /função/);
});
