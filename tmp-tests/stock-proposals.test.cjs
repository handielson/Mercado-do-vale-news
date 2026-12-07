// stock-proposals-v1: propostas de correção de estoque (Estela e Miguel) e a rota de aplicar com aprovação.
// Casos fictícios: cada ação da lista fechada, idempotência, ação fora da lista, aplicar sem aprovação, recusa que não volta.
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../services/stockProposalsCore.cjs');
const { createStockProposals, chaveNegocio } = require('../services/stockProposalsServer.cjs');

const id = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const NOW = Date.parse('2026-12-02T15:00:00Z');
const aprov = (over = {}) => ({ aprovacao: { admin: { nome: 'Dono (painel)' }, aprovado_em: new Date(NOW - 60e3).toISOString(), ...over } });

// ── banco falso: só o que as rotas usam ──
function fakeDb(seed = {}) {
  const db = { state: [], log: [], sales: [], products: [], units: [], sale_items: [], inbox: [], cash: [], credits: [], coins: [], webhook: [], moves: [], ...seed };
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  async function query(sqlRaw, p = []) {
    const sql = norm(sqlRaw);
    if (/^CREATE TABLE/.test(sql) || /^SET TRANSACTION/.test(sql)) return [[]];
    if (/^INSERT IGNORE INTO stock_proposal_state/.test(sql)) {
      if (!db.state.some((r) => r.chave === p[0])) db.state.push({ chave: p[0], proposta_id: p[1], assinatura: p[2], agente: p[3], acao: p[4], chave_negocio: p[5], status: 'nova', proposta: p[6], resultado: null, erro: null, updated_at: new Date(NOW) });
      return [{ affectedRows: 1 }];
    }
    if (/^UPDATE stock_proposal_state SET status = 'aplicando'/.test(sql)) {
      const r = db.state.find((x) => x.chave === p[2] && ['nova', 'falhou', 'simulada'].includes(x.status));
      if (r) Object.assign(r, { status: 'aplicando', erro: null, decidido_por: p[0] });
      return [{ affectedRows: r ? 1 : 0 }];
    }
    if (/^UPDATE stock_proposal_state SET status = 'recusada'/.test(sql)) {
      const r = db.state.find((x) => x.chave === p[2] && ['nova', 'falhou', 'simulada'].includes(x.status));
      if (r) Object.assign(r, { status: 'recusada', decidido_por: p[0], erro: p[1] });
      return [{ affectedRows: r ? 1 : 0 }];
    }
    if (/^UPDATE stock_proposal_state SET status = 'falhou'/.test(sql)) { Object.assign(db.state.find((x) => x.chave === p[2]), { status: 'falhou', erro: p[0], resultado: p[1] }); return [{ affectedRows: 1 }]; }
    if (/^UPDATE stock_proposal_state SET status = \?, resultado/.test(sql)) { Object.assign(db.state.find((x) => x.chave === p[2]), { status: p[0], resultado: p[1] }); return [{ affectedRows: 1 }]; }
    if (/^UPDATE stock_proposal_state SET resultado/.test(sql)) { db.state.find((x) => x.chave === p[1]).resultado = p[0]; return [{ affectedRows: 1 }]; }
    if (/^SELECT \* FROM stock_proposal_state WHERE chave = \?/.test(sql)) return [db.state.filter((x) => x.chave === p[0])];
    if (/^SELECT proposta FROM stock_proposal_state WHERE chave/.test(sql)) return [db.state.filter((x) => x.chave === p[0])];
    if (/^SELECT chave, status, erro, resultado, updated_at FROM stock_proposal_state/.test(sql)) return [db.state];
    if (/^SELECT proposta_id FROM stock_proposal_state WHERE chave_negocio = \? AND status = 'aplicada' AND chave <> \?/.test(sql))
      return [db.state.filter((x) => x.chave_negocio === p[0] && x.status === 'aplicada' && x.chave !== p[1])];
    if (/^SELECT proposta_id, updated_at, resultado FROM stock_proposal_state WHERE chave_negocio/.test(sql)) return [db.state.filter((x) => x.chave_negocio === p[0] && x.status === 'aplicada')];
    if (/^INSERT INTO stock_proposal_log/.test(sql)) { db.log.push({ chave: p[0], proposta_id: p[1], agente: p[2], acao: p[3], evento: p[4], quem: p[5], antes: p[7], depois: p[8], resultado: p[9], detalhe: p[10] }); return [{}]; }
    if (/FROM stock_proposal_log/.test(sql)) return [db.log];
    if (/^SELECT id, payment_status FROM sales WHERE id/.test(sql)) return [db.sales.filter((s) => s.id === p[0])];
    if (/^SELECT id, customer_id, total, payment_status, return_status/.test(sql) || /^SELECT id, customer_id, total, payment_status FROM sales/.test(sql)) return [db.sales.filter((s) => s.id === p[0])];
    if (/^SELECT id, created_at FROM sales/.test(sql)) return [db.sales.filter((s) => s.id === p[0])];
    if (/^SELECT id,payment_status,finalization_status,finalization_log FROM sales/.test(sql)) return [db.sales.filter((s) => s.id === p[0])];
    if (/^UPDATE sales SET finalization_status/.test(sql)) { Object.assign(db.sales.find((s) => s.id === p[3]), { finalization_status: p[0], finalization_log: p[2] }); return [{}]; }
    if (/^SELECT id, sku, bling_id, is_combo/.test(sql)) return [db.products.filter((x) => x.id === p[0])];
    if (/^SELECT bling_id FROM products/.test(sql)) return [db.products.filter((x) => x.id === p[0])];
    if (/^SELECT COUNT\(\*\) AS n FROM units WHERE product_id/.test(sql)) return [[{ n: db.units.filter((u) => u.product_id === p[0]).length }]];
    if (/FROM bling_stock_webhook_inbox/.test(sql)) return [[{ n: db.inbox.filter((x) => x.bling_id === p[0]).length }]];
    if (/^SELECT si.product_id, si.quantity, si.serialized_unit_id, si.imei, p.is_combo/.test(sql))
      return [db.sale_items.filter((i) => i.sale_id === p[0]).map((i) => ({ ...i, ...(({ is_combo, bling_id, category_id }) => ({ is_combo, bling_id, category_id }))(db.products.find((x) => x.id === i.product_id) || {}) }))];
    if (/^SELECT si.product_id,si.product_sku,si.quantity,si.serialized_unit_id,p.track_inventory/.test(sql))
      return [db.sale_items.filter((i) => i.sale_id === p[0]).map((i) => ({ ...i, track_inventory: db.products.find((x) => x.id === i.product_id)?.track_inventory ?? 1 }))];
    if (/^SELECT product_id, quantity, serialized_unit_id, imei FROM sale_items/.test(sql)) return [db.sale_items.filter((i) => i.sale_id === p[0])];
    if (/^SELECT product_id,quantity FROM stock_location_movements/.test(sql)) return [db.moves.filter((m) => m.reference_id === p[0])];
    if (/FROM coin_transactions/.test(sql)) return [[{ n: db.coins.filter((c) => c.reference_id === p[0]).length }]];
    if (/FROM pdv_cash_sessions/.test(sql)) return [db.cash.filter((c) => c.status === 'open')];
    if (/^SELECT id, status, sale_id(, product_id, order_id)? FROM units WHERE id/.test(sql)) return [db.units.filter((u) => u.id === p[0])];
    if (/^SELECT id FROM delivery_credits/.test(sql)) return [db.credits.filter((c) => c.sale_id === p[0] && c.status !== 'cancelled')];
    if (/FROM webhook_logs/.test(sql)) return [db.webhook.filter((w) => w.bling_id === p[0])];
    throw new Error(`SQL não previsto no teste: ${sql.slice(0, 120)}`);
  }
  const pool = { query, getConnection: async () => ({ query, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} }) };
  return { db, pool };
}

function setup({ findings = [], miguel = null, seed = {}, locked = false, phoneMode = 'live' } = {}) {
  const { db, pool } = fakeDb(seed);
  const calls = [], avisos = [], resyncs = [], baixas = [];
  const estela = { list: async () => findings, run: async () => ({}), config: async () => ({}) };
  const sp = createStockProposals({
    pool, now: () => NOW, logger: { warn() {}, error() {} }, authorize: () => true,
    isLocked: async () => locked,
    getEstela: () => estela, getMiguel: () => (miguel ? { propostas: async () => miguel } : null),
    call: async (method, url, body) => {
      calls.push({ method, url, body });
      if (url.startsWith('/stock-locations/sale-restores')) return { status: 200, json: [{ product_id: id(2), quantity_restored: 1 }] };
      if (url.startsWith('/table-data/sales/')) { const s = db.sales.find((x) => url.includes(x.id)); Object.assign(s, body); return { status: 200, json: s }; }
      if (url.startsWith('/units/')) { const u = db.units.find((x) => url.includes(x.id)); Object.assign(u, body); return { status: 200, json: u }; }
      return { status: 200, json: { ok: true, depositoNome: 'Depósito 01 (Loja)' } };
    },
    getPhoneSync: () => ({ syncProduct: async () => (phoneMode === 'live' ? { state: 'applied', plan: { bling_deposit: 2, target: 1 } } : { state: 'dry_run', plan: { bling_deposit: 2, target: 1 } }) }),
    resync: async (ids) => { resyncs.push(ids); return { ok: true }; },
    writeOffs: { create: async (input) => { baixas.push(input); return { id: 'wo-1', imei: '351234567890123' }; } },
    notify: { estela: async (t) => avisos.push(['estela', t]), miguel: async (t) => avisos.push(['miguel', t]) },
  });
  return { sp, db, calls, avisos, resyncs, baixas };
}

const accessory = { id: id(2), sku: 'CAPA1', bling_id: '16000000002', is_combo: 0, track_inventory: 1, category_id: 'acessorios' };
const semSaida = { id: 'f'.repeat(40), type: 'venda_sem_saida_bling', titulo: 'Venda sem saída no Bling', severidade: 'erro', sale_id: id(10), product_id: id(2), sku: 'CAPA1',
  diz: 'Venda paga com 1x CAPA1; o Bling avisou saída de 0 em até 30 min.', prova: { venda: '00000010', vendido: 1, saida_no_bling: 0, bling_id: '16000000002' },
  proposta: { acao: 'reconciliar_venda', texto: 'Lançar a saída no Bling' }, first_seen: '2026-12-02 10:00:00' };

async function primeira(sp, agente = null) { const l = await sp.listar({ novo: '1' }); return l.propostas.find((p) => !agente || p.agente === agente); }

test('formato: achado da Estela vira proposta com ação da lista e a observação exata do Bling', () => {
  const p = core.deEstela(semSaida);
  assert.equal(p.formato, 1);
  assert.equal(p.id, `estela:${semSaida.id}`);
  assert.equal(p.acao.tipo, 'lancar_saida_bling');
  assert.equal(p.acao.parametros.observacao, 'Venda #00000010 — PDV Mercado do Vale (lançamento corretivo)');
  assert.equal(p.desfazer.possivel, true);
  assert.equal(p.risco.nivel, 'medio');
  assert.equal(p.dinheiro, false);
  assert.match(p.assinatura, /^[0-9a-f]{16}$/);
  assert.equal(core.deEstela(semSaida).assinatura, p.assinatura, 'id e assinatura estáveis');
});

test('ação fora da lista (ou de outro agente) vira só aviso, sem botão', () => {
  const fora = core.normalizar({ id: 'estela:abc123456', agente: 'estela', tipo: 'x', resumo: 'r', acao: { tipo: 'apagar_produto', parametros: {} } });
  assert.equal(fora.acao, null);
  assert.match(fora.aviso, /fora da lista/);
  const outro = core.normalizar({ id: 'estela:abc123456', agente: 'estela', tipo: 'x', resumo: 'r', acao: { tipo: 'reenviar_estoque_anuncio', parametros: { product_ids: [id(2)] } } });
  assert.equal(outro.acao, null);
  const parado = core.deEstela({ id: 'a'.repeat(40), type: 'aparelho_parado', titulo: 'Aparelho parado', diz: 'parado', proposta: { acao: 'contagem', texto: 'Achar na contagem' } });
  assert.equal(parado.acao, null);
  assert.equal(parado.aviso, 'Achar na contagem');
});

test('Miguel: formato inicial dele (acao.tipo + parametros, risco em texto) é convertido', () => {
  const p = core.normalizar({ id: 'miguel:0123456789abcdef', agente: 'miguel', tipo: 'anuncio_acima', severidade: 'erro', produto: { id: id(3), sku: 'X' }, resumo: 'Anúncio com 5, certo 2',
    prova: { publicado: 5, real: 2 }, acao: { tipo: 'reenviar_estoque_anuncio', texto: 'Reenviar', parametros: { product_ids: [id(3)], caminho: 'POST /api/marketplace-stock/resync', valor_certo: 2 } },
    desfazivel: false, risco: 'baixo: só reduz o anúncio ao estoque certo' });
  assert.equal(p.acao.tipo, 'reenviar_estoque_anuncio');
  assert.deepEqual(p.acao.parametros, { product_ids: [id(3)] });
  assert.equal(p.risco.nivel, 'baixo');
  assert.match(p.risco.texto, /só reduz/);
});

test('aplicar sem aprovação registrada (ou vencida) é recusado e nada é chamado', async () => {
  const { sp, calls } = setup({ findings: [semSaida], seed: { sales: [{ id: id(10), payment_status: 'paid' }], products: [accessory] } });
  const p = await primeira(sp);
  await assert.rejects(sp.aplicar({ id: p.id, assinatura: p.assinatura }), (e) => e.statusCode === 403);
  await assert.rejects(sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov({ aprovado_em: new Date(NOW - 3600e3).toISOString() }) }), (e) => e.statusCode === 403);
  await assert.rejects(sp.aplicar({ id: p.id, assinatura: p.assinatura, aprovacao: { aprovado_em: new Date(NOW).toISOString() } }), (e) => e.statusCode === 403);
  assert.equal(calls.length, 0);
});

test('aviso (sem ação) não aplica; emergência ligada não aplica', async () => {
  const parado = { id: 'b'.repeat(40), type: 'aparelho_parado', titulo: 'Aparelho parado', diz: 'parado', proposta: { acao: 'contagem', texto: 'Contar' } };
  const { sp } = setup({ findings: [parado] });
  const l = await sp.listar({});
  assert.equal(l.propostas.length, 0);
  assert.equal(l.avisos.length, 1);
  await assert.rejects(sp.aplicar({ id: l.avisos[0].id, assinatura: l.avisos[0].assinatura, ...aprov() }), (e) => e.statusCode === 400);
  const t = setup({ findings: [semSaida], locked: true });
  await assert.rejects(t.sp.aplicar({ id: `estela:${semSaida.id}`, assinatura: 'x', ...aprov() }), (e) => e.statusCode === 423);
});

test('lancar_saida_bling: usa a rota do PDV com a observação certa, é idempotente e grava histórico + aviso no grupo', async () => {
  const { sp, db, calls, avisos } = setup({ findings: [semSaida], seed: { sales: [{ id: id(10), payment_status: 'paid' }], products: [accessory] } });
  const p = await primeira(sp);
  const r = await sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/bling?resource=stock-sync');
  assert.deepEqual(calls[0].body, { blingId: '16000000002', quantity: 1, notes: 'Venda #00000010 — PDV Mercado do Vale (lançamento corretivo)', operation: 'S' });
  const again = await sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(again.repetida, true);
  assert.equal(calls.length, 1, 'aplicar duas vezes não repete');
  assert.equal(db.log.length, 1);
  assert.equal(db.log[0].resultado, 'aplicada');
  assert.ok(db.log[0].depois);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0][1], /^📦 \*Estela do Estoque\*/);
  const { comAgente } = require('../services/marketplaceSalesGroup.cjs');
  assert.equal(comAgente('estela', avisos[0][1]), avisos[0][1], 'o cabeçalho do grupo não duplica');
  // depois de aplicada, ela não aparece mais na lista
  assert.equal((await sp.listar({ novo: '1' })).propostas.length, 0);
  assert.equal(chaveNegocio(p), `lancar_saida_bling:${id(10)}:${id(2)}`);
});

test('lancar_saida_bling: com aviso do Bling ainda na fila, não lança (falhou, avisa e pode tentar de novo)', async () => {
  const { sp, calls, avisos } = setup({ findings: [semSaida], seed: { sales: [{ id: id(10), payment_status: 'paid' }], products: [accessory], inbox: [{ bling_id: '16000000002' }] } });
  const p = await primeira(sp);
  const r = await sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(r.ok, false);
  assert.match(r.erro, /fila/);
  assert.equal(calls.length, 0);
  assert.match(avisos[0][1], /Correção falhou/);
  const l = await sp.listar({ novo: '1' });
  assert.equal(l.propostas[0].ultima_tentativa.status, 'falhou');
});

test('lancar_saida_bling: celular nunca recebe saída pelo Bling', async () => {
  const { sp, calls } = setup({ findings: [semSaida], seed: { sales: [{ id: id(10), payment_status: 'paid' }], products: [accessory], units: [{ id: id(90), product_id: id(2) }] } });
  const p = await primeira(sp);
  const r = await sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(r.ok, false);
  assert.match(r.erro, /Celular/);
  assert.equal(calls.length, 0);
});

const dupFinding = { id: 'c'.repeat(40), type: 'venda_duplicada', titulo: 'Venda duplicada', severidade: 'erro', sale_id: id(21), diz: 'repete',
  prova: { fica: '00000020', duplicada: '00000021' }, proposta: { acao: 'cancelar_duplicada', manter: id(20), cancelar: id(21), texto: 'Cancelar' } };
const dupSeed = () => ({
  sales: [{ id: id(20), customer_id: 'c1', total: '1500.00', payment_status: 'paid' }, { id: id(21), customer_id: 'c1', total: '1500.00', payment_status: 'paid', return_status: null }],
  products: [accessory, { id: id(5), sku: 'CEL5', bling_id: '16000000005', is_combo: 0, category_id: '8b7c4852-c195-4527-8fd7-c3cc2debda42' }],
  sale_items: [
    { sale_id: id(20), product_id: id(5), quantity: 1, serialized_unit_id: id(50), imei: '351111111111111' }, { sale_id: id(20), product_id: id(2), quantity: 1, serialized_unit_id: null, imei: null },
    { sale_id: id(21), product_id: id(5), quantity: 1, serialized_unit_id: id(50), imei: '351111111111111' }, { sale_id: id(21), product_id: id(2), quantity: 1, serialized_unit_id: null, imei: null }],
  units: [{ id: id(50), product_id: id(5), status: 'sold', sale_id: id(21) }],
  cash: [{ id: 'caixa-1', status: 'open', operator_name: 'Loja' }],
  credits: [{ id: 'cred-1', sale_id: id(21), status: 'pending' }],
});

test('cancelar_venda_duplicada: pede confirmação a mais (dinheiro) e não devolve o aparelho que continua vendido', async () => {
  const { sp, db, calls } = setup({ findings: [dupFinding], seed: dupSeed() });
  const p = await primeira(sp);
  assert.equal(p.dinheiro, true);
  assert.equal(p.confirmar_com, '#00000021');
  await assert.rejects(sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() }), (e) => e.statusCode === 428);
  assert.equal(calls.length, 0);
  const r = await sp.aplicar({ id: p.id, assinatura: p.assinatura, confirmacao_dinheiro: '#00000021', ...aprov() });
  assert.equal(r.ok, true, r.erro);
  const urls = calls.map((c) => `${c.method} ${c.url.split('?')[0]}`);
  assert.deepEqual(urls, [`PATCH /table-data/sales/${id(21)}`, 'POST /stock-locations/sale-restores', `PUT /units/${id(50)}`, 'POST /api/bling', 'PATCH /table-data/delivery_credits/cred-1']);
  assert.deepEqual(calls[0].body, { payment_status: 'cancelled', refund_cash_session_id: 'caixa-1' });
  assert.deepEqual(calls[2].body, { sale_id: id(20) }, 'aparelho continua vendido, agora ligado à venda que fica');
  assert.equal(db.units[0].status, 'sold');
  assert.deepEqual(calls[3].body, { blingId: '16000000002', quantity: 1, notes: calls[3].body.notes, operation: 'E' }, 'só o acessório volta ao Bling');
  const again = await sp.aplicar({ id: p.id, assinatura: p.assinatura, confirmacao_dinheiro: '#00000021', ...aprov() });
  assert.equal(again.repetida, true);
  assert.equal(calls.length, 5);
});

test('cancelar_venda_duplicada: com dois caixas abertos não mexe em nada', async () => {
  const seed = dupSeed(); seed.cash.push({ id: 'caixa-2', status: 'open' });
  const { sp, calls } = setup({ findings: [dupFinding], seed });
  const p = await primeira(sp);
  const r = await sp.aplicar({ id: p.id, assinatura: p.assinatura, confirmacao_dinheiro: '#00000021', ...aprov() });
  assert.equal(r.ok, false);
  assert.equal(calls.length, 0);
});

const celFinding = { id: 'd'.repeat(40), type: 'celular_bling_diferente', titulo: 'Celular', severidade: 'atencao', product_id: id(5), diz: 'Bling diz 2, o MdV tem 1',
  prova: { bling: 2, mdv_aparelhos_disponiveis: 1, bling_id: '16000000005' }, proposta: { acao: 'ajustar_bling_celular', bling_id: '16000000005', de: 2, para: 1, texto: 'Ajustar' } };

test('ajustar_bling_celular: em simulação não conta como aplicada; ligada aplica uma vez', async () => {
  const sim = setup({ findings: [celFinding], phoneMode: 'dry-run' });
  const p = await primeira(sim.sp);
  const r = await sim.sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(r.status, 'simulada');
  assert.equal(r.ok, false);
  assert.equal(sim.avisos.length, 0);
  assert.equal((await sim.sp.listar({ novo: '1' })).propostas[0].ultima_tentativa.status, 'simulada');
  const live = setup({ findings: [celFinding] });
  const q = await primeira(live.sp);
  const ok = await live.sp.aplicar({ id: q.id, assinatura: q.assinatura, ...aprov() });
  assert.equal(ok.status, 'aplicada');
  assert.deepEqual([ok.antes, ok.depois], [{ bling: 2 }, { mdv: 1 }]);
  assert.equal((await live.sp.aplicar({ id: q.id, assinatura: q.assinatura, ...aprov() })).repetida, true);
});

test('reenviar_estoque_anuncio (Miguel): usa o envio normal e avisa no grupo dos marketplaces', async () => {
  const miguel = [{ id: 'miguel:0123456789abcdef', agente: 'miguel', tipo: 'anuncio_acima', severidade: 'erro', produto: { id: id(3) }, resumo: 'Anúncio acima',
    acao: { tipo: 'reenviar_estoque_anuncio', texto: 'Reenviar', parametros: { product_ids: [id(3)] } }, risco: 'baixo' }];
  const { sp, resyncs, avisos } = setup({ miguel });
  const p = await primeira(sp, 'miguel');
  const r = await sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(r.ok, true);
  assert.deepEqual(resyncs, [[id(3)]]);
  await sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(resyncs.length, 1);
  assert.match(avisos[0][1], /^🔎 \*Miguel do Mercado\*\n/);
});

test('baixa_aparelho: pela baixa administrativa oficial (só MdV), com o responsável que aprovou', async () => {
  const f = { id: 'e'.repeat(40), type: 'aparelho_parado', titulo: 'Aparelho parado', product_id: id(5), unit_id: id(51), diz: 'Não achado na contagem',
    proposta: { acao: 'baixa_aparelho', kind: 'perda', reason: 'Não achado na contagem de 02/12', texto: 'Dar baixa' } };
  const { sp, baixas } = setup({ findings: [f] });
  const p = await primeira(sp);
  assert.equal(p.acao.tipo, 'baixa_aparelho');
  const r = await sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(r.ok, true);
  assert.deepEqual(baixas, [{ kind: 'perda', reason: 'Não achado na contagem de 02/12', responsible: 'Dono (painel)', product_id: id(5), unit_id: id(51) }]);
});

test('encerrar_revisao_venda: só com evidência do Bling; fecha pela conferência oficial', async () => {
  const log = { finalization_issues: [{ step: 'stock_decrement', message: 'insufficient' }] };
  const seed = { sales: [{ id: id(30), payment_status: 'paid', finalization_status: 'needs_review', finalization_log: JSON.stringify(log), created_at: '2026-11-20 10:00:00' }],
    products: [accessory], sale_items: [{ sale_id: id(30), product_id: id(2), product_sku: 'CAPA1', quantity: 1, serialized_unit_id: null }] };
  const f = { id: '9'.repeat(40), type: 'venda_em_revisao', titulo: 'Venda em revisão', severidade: 'erro', sale_id: id(30), diz: 'needs_review', prova: {}, proposta: { acao: 'reconciliar_venda', texto: '...' } };
  const sem = setup({ findings: [f], seed: JSON.parse(JSON.stringify(seed)) });
  const l = await sem.sp.listar({});
  assert.equal(l.propostas.length, 0, 'sem aviso do Bling: só aviso');
  assert.match(l.avisos[0].aviso, /Sem aviso de saída do Bling/);
  const com = setup({ findings: [f], seed: { ...JSON.parse(JSON.stringify(seed)), webhook: [{ bling_id: '16000000002', event_id: 'e1', qty: 1, at: '2026-11-20 10:01:00' }] } });
  const p = await primeira(com.sp);
  assert.equal(p.acao.tipo, 'encerrar_revisao_venda');
  const r = await com.sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(r.ok, true, r.erro);
  const sale = com.db.sales[0];
  assert.equal(sale.finalization_status, 'success');
  assert.match(JSON.parse(sale.finalization_log).stock_reconciliations[0].actor, /Dono \(painel\)/);
});

test('recusar: a mesma proposta não volta igual; se os números mudam, volta como nova', async () => {
  const t = setup({ findings: [celFinding] });
  const p = await primeira(t.sp);
  await assert.rejects(t.sp.recusar({ id: p.id, assinatura: p.assinatura }), (e) => e.statusCode === 403);
  await t.sp.recusar({ id: p.id, assinatura: p.assinatura, recusado_por: 'Dono (painel)', motivo: 'já conferi' });
  assert.equal((await t.sp.listar({ novo: '1' })).propostas.length, 0);
  await assert.rejects(t.sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() }), (e) => e.statusCode === 409);
  const mudou = { ...celFinding, proposta: { ...celFinding.proposta, de: 3 } };
  const t2 = setup({ findings: [mudou], seed: { state: t.db.state } });
  const n = await primeira(t2.sp);
  assert.equal(n.id, p.id);
  assert.notEqual(n.assinatura, p.assinatura);
});

test('a proposta mudou depois de vista: não aplica a versão velha', async () => {
  const { sp, calls } = setup({ findings: [semSaida], seed: { sales: [{ id: id(10), payment_status: 'paid' }], products: [accessory] } });
  const p = await primeira(sp);
  await assert.rejects(sp.aplicar({ id: p.id, assinatura: '0000000000000000', ...aprov() }), (e) => e.statusCode === 409);
  assert.equal(calls.length, 0);
});

test('deploy: só acrescenta o bloco depois do monitor, uma vez, e exige a Estela antes', () => {
  const { patch, MARK, ANCHOR } = require('../scripts/deploy-stock-proposals.cjs');
  const fns = ['syncMarketplaceStockAfterLocalMutationVps', 'getPhoneBlingStockSyncVps', 'syncProductStock', 'getDefaultStockCompanyId', 'getBlingProductDetailAuthHeaderVps']
    .map((f) => `async function ${f}() {}`).join('\n');
  const routes = "fastify.all('/api/bling', h);\nfastify.post('/stock-locations/sale-restores', h);\nfastify.put('/units/:id', h);";
  const src = `${fns}\n${routes}\nconst marketplaceSalesGroupVps = x;\nconst stockAuditorVps = y;\n${ANCHOR}\nrest();`;
  const out = patch(src);
  assert.equal(out.split(MARK).length - 1, 1);
  assert.equal(patch(out), out);
  assert.ok(out.indexOf('stockProposalsVps.register(fastify)') > out.indexOf(ANCHOR));
  assert.throws(() => patch(src.replace('const stockAuditorVps = y;', '')), /Estela/);
  assert.throws(() => patch(src.replace(ANCHOR, '')), /âncora/);
});

// cancel-after-print-v1 (07/12/2026): pedido de marketplace cancelado depois da etiqueta impressa e o estoque não voltou sozinho.
function fonteCancelamento(prop, { voltou = false } = {}) {
  const f = { marcados: [], propostas: async () => (f.aplicada ? [] : [prop]),
    estoqueDoPedido: async () => ({ estado: voltou ? 'voltou' : 'proposta' }), marcarDevolvido: async (c, p) => { f.marcados.push([c, p]); f.aplicada = true; } };
  return f;
}
const propCancel = (itens) => ({ id: 'estela:cancelamento-mercado_livre-2000020020394436', agente: 'estela', tipo: 'cancelamento_apos_etiqueta', severidade: 'atencao',
  resumo: 'Pedido Mercado Livre 2000020020394436 cancelado depois da etiqueta impressa e o estoque não voltou sozinho. Por quê: o pacote não foi enviado.',
  acao: { tipo: 'devolver_estoque_cancelamento', texto: 'Correção: entrada de 1x CAPA1 no Bling', parametros: { canal: 'mercado_livre', conexao: '', pedido: '2000020020394436', itens } } });

test('devolver_estoque_cancelamento (acessório): entrada no Bling pela rota oficial, uma vez, e registra a devolução', async () => {
  const { sp, calls, avisos } = setup({ seed: { products: [accessory] } });
  const fonte = fonteCancelamento(propCancel([{ product_id: id(2), quantidade: 1, bling_id: '16000000002' }]));
  sp.addFonte('cancelamentos', fonte);
  const p = (await sp.listar({ novo: '1' })).propostas.find((x) => x.acao.tipo === 'devolver_estoque_cancelamento');
  assert.ok(p, 'a proposta aparece na aba Aprovar');
  assert.equal(chaveNegocio(p), 'devolver_cancelamento:mercado_livre:2000020020394436');
  const r = await sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(r.ok, true, r.erro);
  assert.deepEqual(calls.map((c) => [c.method, c.url, c.body]), [['POST', '/api/bling?resource=stock-sync',
    { blingId: '16000000002', quantity: 1, notes: 'Devolução do pedido Mercado Livre 2000020020394436 cancelado (pacote não enviado)', operation: 'E' }]]);
  assert.deepEqual(fonte.marcados, [['mercado_livre', '2000020020394436']]);
  assert.equal(avisos.length, 1);
  assert.equal((await sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() })).repetida, true);
  assert.equal(calls.length, 1);
});

test('devolver_estoque_cancelamento: se o estoque já voltou sozinho, não lança nada; celular volta a disponível pela rota de aparelhos', async () => {
  const a = setup({ seed: { products: [accessory] } });
  a.sp.addFonte('cancelamentos', fonteCancelamento(propCancel([{ product_id: id(2), quantidade: 1, bling_id: '16000000002' }]), { voltou: true }));
  const p = (await a.sp.listar({ novo: '1' })).propostas[0];
  const r = await a.sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(r.ok, true); assert.equal(a.calls.length, 0); assert.match(r.resultado, /já tinha voltado/);
  const cel = { id: id(3), sku: 'CEL1', bling_id: '16000000003', is_combo: 0, track_inventory: 1, category_id: '8b7c4852-c195-4527-8fd7-c3cc2debda42' };
  const unit = { id: id(30), product_id: id(3), status: 'sold', sale_id: null, order_id: '2000020020394436', imei: '350000000123456' };
  const b = setup({ seed: { products: [cel], units: [unit] } });
  b.sp.addFonte('cancelamentos', fonteCancelamento(propCancel([{ product_id: id(3), quantidade: 1, unit_id: id(30) }])));
  const q = (await b.sp.listar({ novo: '1' })).propostas[0];
  const r2 = await b.sp.aplicar({ id: q.id, assinatura: q.assinatura, ...aprov() });
  assert.equal(r2.ok, true, r2.erro);
  assert.deepEqual(b.calls.map((c) => [c.method, c.url, c.body]), [['PUT', `/units/${id(30)}`, { status: 'available', order_id: null, sale_id: null, reserved_at: null, sold_at: null }]]);
  assert.equal(unit.status, 'available');
});

test('devolver_estoque_cancelamento: acessório com bling_id trocado ou celular pelo Bling é recusado', async () => {
  const { sp, calls } = setup({ seed: { products: [{ ...accessory, bling_id: '999' }] } });
  sp.addFonte('cancelamentos', fonteCancelamento(propCancel([{ product_id: id(2), quantidade: 1, bling_id: '16000000002' }])));
  const p = (await sp.listar({ novo: '1' })).propostas[0];
  const r = await sp.aplicar({ id: p.id, assinatura: p.assinatura, ...aprov() });
  assert.equal(r.ok, false); assert.match(r.erro, /vínculo/); assert.equal(calls.length, 0);
});
