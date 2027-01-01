// stock-auditor-v1 ("Estela do Estoque"): cada regra do auditor, com os casos reais de 02/12/2026 sem dados pessoais.
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../services/stockAuditCore.cjs');
const { summaryMessage } = require('../services/stockAuditServer.cjs');

const PHONE_CAT = '8b7c4852-c195-4527-8fd7-c3cc2debda42';
const NOW = Date.parse('2026-12-02T15:00:00Z');
const id = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const phone = (n, extra = {}) => ({ id: id(n), sku: `CEL${n}`, name: `Celular ${n}`, category_id: PHONE_CAT, track_inventory: 1, is_combo: 0, is_parent: 0, stock_quantity: 0, bling_id: null, status: 'active', ...extra });
const acc = (n, extra = {}) => ({ id: id(n), sku: `ACC${n}`, name: `Capa ${n}`, category_id: 'acessorios', track_inventory: 1, is_combo: 0, is_parent: 0, stock_quantity: 5, bling_id: `9${n}`, status: 'active', ...extra });
const sale = (n, extra = {}) => ({ id: id(n), customer_id: 'cli-1', total: '100.00', profit: 10, payment_method: 'pix', payment_methods: '[{"method":"pix","amount":100}]',
  payment_status: 'paid', finalization_status: 'success', finalization_error_summary: null, finalization_log: null, created_at: '2026-11-20 10:00:00', ...extra });
const base = (over = {}) => ({ now: NOW, products: [], units: [], sales: [], saleItems: [], saleMovements: [], locations: [], walkInCustomerIds: ['balcao'],
  unitActivity: new Map(), blingBalances: null, blingInboxFailed: [], cancelRestores: [], ...over });
const types = (f) => f.map((x) => x.type);

test('(a) venda paga com acessório sem movimento de saída local vira "venda sem baixa"', () => {
  const p = acc(1);
  const f = core.auditStock(base({ products: [p], sales: [sale(10)], saleItems: [{ sale_id: id(10), product_id: p.id, product_sku: p.sku, quantity: 2 }],
    saleMovements: [{ reference_type: 'sale', movement_type: 'sale', reference_id: id(10), product_id: p.id, quantity: 1 }] }));
  const x = f.find((v) => v.type === 'venda_sem_baixa');
  assert.ok(x);
  assert.equal(x.prova.vendido, 2);
  assert.equal(x.prova.baixado_no_local, 1);
  assert.match(x.proposta.texto, /Não refazer a baixa local/);
});

test('(a) needs_review aberta aparece e propõe fechar pela conferência Bling, sem refazer baixa local', () => {
  const p = acc(1);
  const f = core.auditStock(base({ products: [p], sales: [sale(11, { finalization_status: 'needs_review', finalization_error_summary: 'stock_decrement: insufficient_stock_by_location' })],
    saleItems: [{ sale_id: id(11), product_id: p.id, quantity: 1 }] }));
  assert.deepEqual(types(f), ['venda_em_revisao']);
  assert.match(f[0].proposta.texto, /conferência Bling/);
});

test('(a) venda do PDV sem aviso de saída no Bling; o aviso vai para a venda mais próxima (caso 15/06)', () => {
  const p = acc(1);
  const sales = [sale(1, { created_at: '2026-06-15 17:56:01' }), sale(2, { created_at: '2026-06-15 17:56:35' }),
    sale(3, { created_at: '2026-06-15 17:56:58' }), sale(4, { created_at: '2026-06-15 17:58:44' })];
  const saleItems = sales.map((s) => ({ sale_id: s.id, product_id: p.id, quantity: 1 }));
  const saleMovements = sales.map((s) => ({ reference_type: 'sale', movement_type: 'sale', reference_id: s.id, product_id: p.id, quantity: 1 }));
  const blingOutEvents = [{ bling_id: p.bling_id, qty: 1, at: '2026-06-15 17:56:04' }, { bling_id: p.bling_id, qty: 1, at: '2026-06-15 17:56:59' }];
  const f = core.auditStock(base({ products: [p], sales, saleItems, saleMovements, blingOutEvents })).filter((x) => x.type === 'venda_sem_saida_bling');
  assert.deepEqual(f.map((x) => x.sale_id).sort(), [id(2), id(4)]);
  assert.equal(f[0].severidade, 'atencao'); // mais de 60 dias: provável, conferir no Bling
});

test('(a) fora do período com avisos do Bling gravados (27/08 a 06/10) não acusa', () => {
  const p = acc(1);
  const f = core.auditStock(base({ products: [p], sales: [sale(1, { created_at: '2026-09-10 12:00:00' })], saleItems: [{ sale_id: id(1), product_id: p.id, quantity: 1 }],
    saleMovements: [{ reference_type: 'sale', movement_type: 'sale', reference_id: id(1), product_id: p.id, quantity: 1 }], blingOutEvents: [] }));
  assert.equal(f.filter((x) => x.type === 'venda_sem_saida_bling').length, 0);
});

test('(a) celular vendido sem aparelho ligado (depois do rebuild de 16/06)', () => {
  const p = phone(1);
  const f = core.auditStock(base({ products: [p], sales: [sale(1, { created_at: '2026-08-24 17:35:57' }), sale(2, { created_at: '2026-06-10 12:00:00' })],
    saleItems: [{ sale_id: id(1), product_id: p.id, quantity: 1 }, { sale_id: id(2), product_id: p.id, quantity: 1 }] }));
  assert.deepEqual(f.filter((x) => x.type === 'celular_vendido_sem_aparelho').map((x) => x.sale_id), [id(1)]);
});

test('(b) venda duplicada: mesmo cliente, total e itens; as extras sem pagamento (caso 15/06) e acessório no mesmo segundo (caso 25/08)', () => {
  const p = acc(1);
  const s1 = sale(1, { created_at: '2026-06-15 17:56:01' });
  const s2 = sale(2, { created_at: '2026-06-15 17:56:35', payment_method: null, payment_methods: '[]', profit: 0 });
  const s3 = sale(3, { created_at: '2026-06-15 17:58:44', payment_method: null, payment_methods: '[]', profit: 0 });
  const w1 = sale(4, { customer_id: 'balcao', created_at: '2026-08-25 19:20:41' });
  const w2 = sale(5, { customer_id: 'balcao', created_at: '2026-08-25 19:20:41' });
  const w3 = sale(6, { customer_id: 'balcao', created_at: '2026-08-25 19:40:00' }); // balcão 20 min depois: outra pessoa
  const all = [s1, s2, s3, w1, w2, w3];
  const f = core.auditStock(base({ products: [p], sales: all, saleItems: all.map((s) => ({ sale_id: s.id, product_id: p.id, quantity: 2 })),
    saleMovements: all.map((s) => ({ reference_type: 'sale', movement_type: 'sale', reference_id: s.id, product_id: p.id, quantity: 2 })) }));
  const d = f.filter((x) => x.type === 'venda_duplicada');
  assert.deepEqual(d.map((x) => x.sale_id).sort(), [id(2), id(3), id(5)]);
  assert.equal(d.find((x) => x.sale_id === id(2)).proposta.manter, id(1));
  assert.match(d[0].proposta.texto, /SEM devolver aparelho/);
  assert.match(d[0].proposta.texto, /estorno no caixa/);
});

test('(c) mesmo IMEI em duas vendas pagas (caso 18/07: venda refeita sem cancelar a primeira)', () => {
  const p = phone(1);
  const u = { id: 'u1', product_id: p.id, imei_1: '350000000031411', status: 'sold', created_at: '2026-07-01 10:00:00' };
  const a = sale(1, { created_at: '2026-07-18 15:54:52', total: '2325.60' });
  const b = sale(2, { created_at: '2026-07-18 15:55:54', total: '2325.60' });
  const f = core.auditStock(base({ products: [p], units: [u], sales: [a, b], saleItems: [
    { sale_id: a.id, product_id: p.id, quantity: 1, serialized_unit_id: 'u1', imei: u.imei_1 },
    { sale_id: b.id, product_id: p.id, quantity: 1, serialized_unit_id: 'u1', imei: u.imei_1 }] }));
  const x = f.find((v) => v.type === 'imei_em_duas_vendas');
  assert.ok(x);
  assert.equal(x.prova.vendas.length, 2);
  assert.equal(core.imeiTail(u.imei_1), '031411');
});

test('(c) aparelho "sold" sem venda; venda a prazo (pending) conta como venda; venda cancelada deixa como erro', () => {
  const p = phone(1);
  const units = [
    { id: 'u1', product_id: p.id, imei_1: '111', status: 'sold', sale_id: null, created_at: '2026-06-16 10:00:00' },
    { id: 'u2', product_id: p.id, imei_1: '222', status: 'sold', sale_id: id(2), created_at: '2026-06-16 10:00:00' },
    { id: 'u3', product_id: p.id, imei_1: '333', status: 'sold', sale_id: id(3), created_at: '2026-06-16 10:00:00' },
  ];
  const f = core.auditStock(base({ products: [p], units, sales: [sale(2, { payment_status: 'pending' }), sale(3, { payment_status: 'cancelled' })],
    saleItems: [{ sale_id: id(2), product_id: p.id, quantity: 1, serialized_unit_id: 'u2' }, { sale_id: id(3), product_id: p.id, quantity: 1, serialized_unit_id: 'u3' }] }));
  const x = f.filter((v) => v.type === 'aparelho_vendido_sem_venda');
  assert.deepEqual(x.map((v) => v.unit_id).sort(), ['u1', 'u3']);
  assert.equal(x.find((v) => v.unit_id === 'u3').severidade, 'erro');
});

test('(c) aparelho disponível ligado a venda paga', () => {
  const p = phone(1, { stock_quantity: 1 });
  const f = core.auditStock(base({ products: [p], units: [{ id: 'u1', product_id: p.id, imei_1: '444', status: 'available', created_at: '2026-11-25 10:00:00' }],
    sales: [sale(1)], saleItems: [{ sale_id: id(1), product_id: p.id, quantity: 1, serialized_unit_id: 'u1' }] }));
  assert.ok(f.find((v) => v.type === 'aparelho_disponivel_com_venda'));
});

test('(c) aparelho parado: entrada antiga e sem movimentação (Redmi 15C de 17/08 e 04/09); a implantação de local não conta', () => {
  const p = phone(1, { stock_quantity: 2 });
  const units = [
    { id: 'u1', product_id: p.id, imei_1: '555', status: 'available', created_at: '2026-08-17 12:00:00', location_name: 'Entrada / Conferencia' },
    { id: 'u2', product_id: p.id, imei_1: '666', status: 'available', created_at: '2026-11-20 12:00:00' },
  ];
  const f = core.auditStock(base({ products: [p], units }));
  const x = f.filter((v) => v.type === 'aparelho_parado');
  assert.deepEqual(x.map((v) => v.unit_id), ['u1']);
  assert.equal(x[0].prova.local, 'Entrada / Conferencia');
});

test('(c) estoque do celular diferente do número de aparelhos disponíveis', () => {
  const p = phone(1, { stock_quantity: 2 });
  const f = core.auditStock(base({ products: [p], units: [{ id: 'u1', product_id: p.id, status: 'sold', created_at: '2026-11-01 00:00:00' }] }));
  const x = f.find((v) => v.type === 'estoque_celular_diferente');
  assert.equal(x.prova.aparelhos_disponiveis, 0);
  assert.equal(x.proposta.acao, 'recalcular_celular');
});

test('(d) acessório: MdV ≠ Bling propõe trazer o saldo do Bling (o Bling manda); saldo negativo; locais ≠ total', () => {
  const a = acc(1, { stock_quantity: 4 });
  const b = acc(2, { stock_quantity: -1, bling_id: null });
  const f = core.auditStock(base({ products: [a, b], blingBalances: new Map([[a.bling_id, 5]]),
    locations: [{ product_id: a.id, quantity: 4, reserved_quantity: 0 }, { product_id: b.id, quantity: 1, reserved_quantity: 0 }] }));
  const d = f.find((v) => v.type === 'local_diferente_bling');
  assert.equal(d.proposta.para, 5);
  assert.equal(d.proposta.acao, 'reconciliar_sku');
  assert.ok(f.find((v) => v.type === 'saldo_local_impossivel' && v.product_id === b.id));
  assert.ok(f.find((v) => v.type === 'locais_diferente_total' && v.product_id === b.id));
});

test('(f) celular com bling_id: Bling ≠ aparelhos do MdV propõe ajustar o BLING (o MdV manda)', () => {
  const p = phone(1, { bling_id: '777', stock_quantity: 4 });
  const units = [1, 2, 3, 4].map((n) => ({ id: `u${n}`, product_id: p.id, status: 'available', created_at: '2026-11-25 00:00:00' }));
  const f = core.auditStock(base({ products: [p], units, blingBalances: new Map([['777', 0]]) }));
  const x = f.find((v) => v.type === 'celular_bling_diferente');
  assert.equal(x.proposta.acao, 'ajustar_bling_celular');
  assert.equal(x.proposta.de, 0);
  assert.equal(x.proposta.para, 4);
  assert.equal(f.filter((v) => v.type === 'local_diferente_bling').length, 0);
});

test('(e) cancelamento que devolveu ao estoque fica como "conferir" (caso 10/11, IMEI final 251140)', () => {
  const p = phone(1);
  const f = core.auditStock(base({ products: [p], cancelRestores: [
    { origem: 'Venda PDV cancelada (aparelho)', ref: 'x', sale_id: id(1), unit_id: 'u1', imei: '350000000251140', product_id: p.id, quantidade: 1, quando: '2026-11-10 17:45:19' },
    { origem: 'Venda PDV cancelada', ref: 'y', product_id: p.id, quantidade: 1, quando: '2026-06-01 00:00:00' }] }));
  const x = f.filter((v) => v.type === 'cancelamento_conferir');
  assert.equal(x.length, 1);
  assert.equal(x[0].severidade, 'conferir');
  assert.match(x[0].diz, /251140/);
});

test('aviso do Bling parado vira divergência com proposta de reenfileirar', () => {
  const f = core.auditStock(base({ blingInboxFailed: [{ bling_id: '123', count: 17, last_error: 'Shopee recusou', last_received_at: '2026-12-01 21:25:43' }] }));
  assert.equal(f[0].type, 'aviso_bling_parado');
  assert.equal(f[0].proposta.acao, 'reenfileirar_bling');
});

test('chaves estáveis: a mesma divergência gera a mesma chave entre rodadas', () => {
  const p = phone(1, { stock_quantity: 2 });
  const a = core.auditStock(base({ products: [p] }));
  const b = core.auditStock(base({ products: [p] }));
  assert.deepEqual(a.map((x) => x.key), b.map((x) => x.key));
});

// ── Mensagem por venda ──
function ctxFor({ products, units = [], events = [] }) {
  return { products: new Map(products.map((p) => [p.id, p])), productsBySku: new Map(products.map((p) => [p.sku.toUpperCase(), p])),
    unitsById: new Map(units.map((u) => [u.id, u])), serialProductIds: new Set(products.filter((p) => p.category_id === PHONE_CAT).map((p) => p.id)),
    take: core.createBlingOutMatcher(events), now: NOW };
}

test('venda do PDV tudo certo: local ✅, Bling ✅ e IMEI ✅', () => {
  const a = acc(1); const p = phone(2, { bling_id: '55' });
  const venda = { canal: 'pdv', ref: 'pdv:1', ref_label: '#AAAA0001', quando: '2026-12-02 13:14:02', itens: [
    { product_id: a.id, sku: a.sku, nome: 'Película', quantidade: 1 }, { product_id: p.id, sku: p.sku, nome: 'Redmi', quantidade: 1, serialized_unit_id: 'u1' }] };
  const r = core.checkSaleStock(venda, { ...ctxFor({ products: [a, p], units: [{ id: 'u1', status: 'sold', imei_1: '350000000999999' }],
    events: [{ bling_id: a.bling_id, qty: 1, at: '2026-12-02 13:14:12' }] }), localMoves: [{ product_id: a.id, quantity: 1 }] });
  assert.equal(r.status, 'ok');
  const msg = core.saleCheckMessage(venda, r, { link: 'L' });
  assert.match(msg, /^✅ \*Venda conferida · PDV\*\n🧾 Venda: #AAAA0001\n🕒 /); // avisos-organizados-v1
  assert.match(msg, /\n\n• .*\n   📱 IMEI ✅ final 999999\n   Bling: celular/, 'linha em branco entre os itens e um dado por linha');
  assert.match(msg, /IMEI ✅ final 999999/);
  assert.doesNotMatch(msg, /🔗/);
});

test('venda do PDV sem saída no Bling: espera 30 min; depois manda ⚠️ com a proposta', () => {
  const a = acc(1);
  const venda = { canal: 'pdv', ref: 'pdv:1', quando: '2026-12-02 14:50:00', itens: [{ product_id: a.id, sku: a.sku, quantidade: 1 }] };
  const ctx = { ...ctxFor({ products: [a] }), localMoves: [{ product_id: a.id, quantity: 1 }] };
  assert.equal(core.checkSaleStock(venda, ctx).status, 'pending');
  const r = core.checkSaleStock(venda, { ...ctx, now: NOW + 40 * 60e3 });
  assert.equal(r.status, 'problema');
  const msg = core.saleCheckMessage(venda, r, { link: 'https://x/admin/estoque/auditoria' });
  assert.match(msg, /⚠️ \*Venda com problema no estoque · PDV\*/);
  assert.match(msg, /\n\n🔗 https:/, 'link no bloco dele');
  assert.match(msg, /Lançar no Bling a saída/);
  assert.match(msg, /🔗 https:\/\/x\/admin\/estoque\/auditoria/);
});

test('marketplace: SKU sem produto e celular sem IMEI viram ⚠️; local segue o Bling', () => {
  const a = acc(1); const p = phone(2);
  const venda = { canal: 'marketplace', label: 'Shopee MV', ref: 'mk:1', ref_label: '261202ABC', quando: '2026-12-02 08:00:00', itens: [
    { sku: a.sku, quantidade: 1 }, { sku: 'NAOEXISTE', quantidade: 1 }, { sku: p.sku, quantidade: 1 }] };
  const r = core.checkSaleStock(venda, { ...ctxFor({ products: [a, p], events: [{ bling_id: a.bling_id, qty: 1, at: '2026-12-02 08:20:00' }] }) });
  assert.equal(r.status, 'problema');
  const msg = core.saleCheckMessage(venda, r);
  assert.match(msg, /   local segue o Bling\n   Bling ✅/); // avisos-organizados-v1: um dado por linha
  assert.match(msg, /SKU sem produto/);
  assert.match(msg, /sem aparelho \(IMEI\) ligado/);
});

test('venda repetida é marcada na conferência', () => {
  const a = acc(1);
  const v1 = { canal: 'pdv', cliente_id: 'c', total: 70, itens: [{ product_id: a.id, quantidade: 2 }] };
  const v2 = { ...v1 };
  assert.ok(core.sameSaleSignature(v1, v2));
  assert.ok(!core.sameSaleSignature(v1, { ...v1, total: 71 }));
  const r = core.checkSaleStock({ ...v2, canal: 'pdv', quando: '2026-12-02 10:00:00', duplicada_de: id(1), itens: [{ product_id: a.id, quantidade: 2 }] },
    { ...ctxFor({ products: [a], events: [{ bling_id: a.bling_id, qty: 2, at: '2026-12-02 10:00:05' }] }), localMoves: [{ product_id: a.id, quantity: 2 }] });
  assert.equal(r.status, 'problema');
  assert.match(r.problemas.join(' '), /repetição da venda #00000001/);
});

test('resumo do grupo: números por tipo e link da tela', () => {
  const msg = summaryMessage({ summary: { total: 3, por_tipo: { venda_duplicada: 2, aparelho_parado: 1 } }, novos: 1 });
  assert.match(msg, /Estela do Estoque/);
  assert.match(msg, /Venda duplicada: 2/);
  assert.match(msg, /admin\/estoque\/auditoria/);
});

// ── Deploy: âncora única no server.js de produção, idempotente, e só depois do grupo de marketplaces ──
test('deploy do auditor: patch idempotente, depois do grupo de marketplaces, e recusa âncora ausente', () => {
  const { patch, MARK } = require('../scripts/deploy-stock-auditor.cjs');
  const src = ['async function requireAdminBearerToken(request, reply) {}', 'async function getValidBlingAccessTokenForReconcileVps() {}',
    'async function fetchAllBlingStocksForReconcileVps() {}', 'function getRemoteStockProductIdVps() {}', 'function getRemoteStockEntryValueVps() {}',
    'const marketplaceSalesGroupVps = {};', 'marketplaceSalesGroupVps.start();', 'fastify.listen();'].join('\n');
  const out = patch(src);
  assert.ok(out.includes(MARK));
  assert.ok(out.indexOf('stockAuditorVps.start();') > out.indexOf('marketplaceSalesGroupVps.start();'));
  assert.equal(patch(out), out);
  assert.throws(() => patch('nada aqui'), /âncora/);
  assert.throws(() => patch('marketplaceSalesGroupVps.start();'), /função/);
});

test('o auditor nunca escreve fora das próprias tabelas (fase 1: só enxergar)', () => {
  const fs = require('node:fs');
  for (const file of ['services/stockAuditCore.cjs', 'services/stockAuditData.cjs', 'services/stockAuditServer.cjs']) {
    const text = fs.readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');
    const writes = [...text.matchAll(/\b(INSERT\s+(?:IGNORE\s+)?INTO|UPDATE(?=\s+\w+\s+SET\b)|DELETE\s+FROM|REPLACE\s+INTO|ALTER\s+TABLE)\s+`?(\w+)/gi)].map((m) => m[2]);
    for (const table of writes) assert.match(table, /^stock_audit_/, `${file} escreve em ${table}`);
    assert.doesNotMatch(text, /api\.bling\.com\.br/, `${file} não pode falar direto com o Bling`);
  }
});

test('(f) cópias arquivadas com o mesmo bling_id somam os aparelhos e geram uma divergência só', () => {
  const a = phone(1, { bling_id: '888', sku: 'RA5364D' });
  const b = phone(2, { bling_id: '888', sku: 'RA5364D-ARQ1', status: 'inactive' });
  const units = [{ id: 'u1', product_id: a.id, status: 'available', created_at: '2026-11-25 00:00:00' }];
  const ok = core.auditStock(base({ products: [a, b], units, blingBalances: new Map([['888', 1]]) }));
  assert.equal(ok.filter((v) => v.type === 'celular_bling_diferente').length, 0);
  const bad = core.auditStock(base({ products: [a, b], units, blingBalances: new Map([['888', 3]]) })).filter((v) => v.type === 'celular_bling_diferente');
  assert.equal(bad.length, 1);
  assert.equal(bad[0].sku, 'RA5364D');
  assert.equal(bad[0].proposta.para, 1);
  assert.ok(bad.every((v) => v.severidade));
});

// estela-telegram-v1 (01/01/2027): o grupo saiu do WhatsApp e a primeira venda com problema travou a conferência por 3 dias
test('Estela: avisa pelo caminho do Telegram, venda certa não avisa, e falha no envio não trava as outras', () => {
  const src = require('node:fs').readFileSync(require.resolve('../services/stockAuditServer.cjs'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(src, /agent\/monitor\/alert/); assert.match(src, /async function send\(text, grupo = 'precisa'\)/); assert.match(src, /let enviar = result\.status !== 'ok'/);
  const laco = src.slice(src.indexOf('for (const v of novas) {\n        if (v.canal'), src.indexOf('} finally { salesRunning = false; }')); assert.ok(laco.length > 500); assert.ok(!/\bbreak;/.test(laco)); assert.match(laco, /if \(n < 3\) continue;/);
});
