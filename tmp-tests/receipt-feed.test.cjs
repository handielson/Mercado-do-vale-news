// receipt-feed-v1
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { registerReceiptFeedRoutes, desde, tiposPedidos } = require('../services/receiptFeedServer.cjs');
const { patch, ANCHOR, MARK } = require('../scripts/deploy-receipt-feed.cjs');

const DEV = '11111111-2222-3333-4444-555555555555';
const SEG = 'a'.repeat(64);
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');

function montar(dados = {}) {
  const consultas = [];
  const pool = { query: async (sql, args) => {
    consultas.push(sql);
    if (/central_print_devices/.test(sql)) return [args[0] === DEV ? [{ id: DEV, secret_hash: sha(SEG) }] : []];
    if (/FROM sales s/.test(sql)) return [dados.vendas || []];
    if (/FROM sale_items/.test(sql)) return [dados.itens || []];
    if (/FROM orders/.test(sql)) return [dados.pedidos || []];
    if (/FROM order_items/.test(sql)) return [dados.itensPedido || []];
    if (/marketplace_sales_cache/.test(sql)) return [dados.mkt || []];
    if (/pdv_cash_events/.test(sql)) return [dados.caixa || []];
    if (/pdv_cash_closings/.test(sql)) return [dados.fechamentos || []];
    if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) throw new Error('não pode gravar');
    return [[]];
  } };
  const rotas = {};
  const app = { get: (p, o, h) => { rotas[p] = { o, h }; } };
  registerReceiptFeedRoutes(app, { pool, agora: () => Date.parse('2026-12-01T15:00:00Z'), computeCashSessionSummary: async () => ({ by_method: { money: 5000 }, sales: [{ total_cents: 5000 }], refunds: [], total_in_cents: 5000 }) });
  const chamar = async (query, token = `${DEV}.${SEG}`) => {
    let codigo = 200; const reply = { header() { return reply; }, code(c) { codigo = c; return reply; }, send(b) { return b; } };
    const req = { headers: { authorization: `Bearer ${token}` }, query };
    const negado = await rotas['/print/receipt-feed'].o.preHandler(req, reply);
    if (negado) return { codigo, corpo: negado };
    return { codigo, corpo: await rotas['/print/receipt-feed'].h(req, reply) };
  };
  return { chamar, consultas };
}

test('sem token de aparelho válido: 401', async () => {
  const { chamar } = montar();
  assert.equal((await chamar({}, 'x.y')).codigo, 401);
  assert.equal((await chamar({}, `${DEV}.${'b'.repeat(64)}`)).codigo, 401);
});

test('feed junta PDV, site pago, marketplace pago e caixa, em ordem, e nunca grava', async () => {
  const { chamar, consultas } = montar({
    vendas: [{ id: 'v1', created_at: new Date('2026-12-01T14:10:00Z'), customer_name: 'Ana', seller_name: 'Beto', total: 10990, subtotal: 11990, discount_total: 1000,
      payment_methods: JSON.stringify([{ method: 'money', amount: 10990, total_with_fee: 10990, cash_received: 20000, change_amount: 9010 }]), session_number: 7 }],
    itens: [{ sale_id: 'v1', product_name: 'Capa', quantity: 1, unit_price: 11990, discount: 1000, total: 10990, imei: null }],
    pedidos: [{ id: 'o1', payment_status: 'paid', created_at: new Date('2026-12-01T13:00:00Z'), updated_at: new Date('2026-12-01T14:20:00Z'), total: 5000, customer_name: 'Caio' },
      { id: 'o2', payment_status: 'pending', updated_at: new Date('2026-12-01T14:21:00Z'), total: 1 }],
    itensPedido: [{ order_id: 'o1', product_name: 'Película', quantity: 2, unit_price: 2500, total: 5000 }],
    mkt: [{ channel: 'shopee', connection_id: 'primary', external_id: 'S1', status: 'READY_TO_SHIP', occurred_at: new Date('2026-12-01T14:00:00Z'), changed_at: new Date('2026-12-01T14:05:00Z'),
      sale_json: JSON.stringify({ customer_name: 'Duda', total_cents: 3990, details: { items: [{ name: 'Fone', quantity: 1, total_cents: 3990, sku: 'F1' }], shipping_address: { city: 'Recife', state: 'PE' } } }) },
      { channel: 'shopee', connection_id: 'primary', external_id: 'S2', status: 'UNPAID', occurred_at: new Date(), sale_json: '{}' }],
    caixa: [{ id: 'e1', event_type: 'opening', session_number: 7, operator_name: 'Beto', opening_amount_cents: 10000, created_at: new Date('2026-12-01T12:00:00Z') },
      { id: 'e2', event_type: 'closing', closing_id: 'c1', session_id: 's7', session_number: 7, operator_name: 'Beto', created_at: new Date('2026-12-01T14:30:00Z') }],
    fechamentos: [{ id: 'c1', expected_cash_cents: 20990, counted_cash_cents: 20900, difference_cents: -90, justification: 'troco', closed_at: new Date('2026-12-01T14:30:00Z') }],
  });
  const { codigo, corpo } = await chamar({ since: '2026-12-01T11:00:00Z' });
  assert.equal(codigo, 200);
  assert.deepEqual(corpo.eventos.map((e) => e.ref), ['caixa:e1', 'marketplace:shopee:primary:S1', 'pdv:v1', 'site:o1', 'caixa:e2']);
  const pdv = corpo.eventos.find((e) => e.tipo === 'pdv');
  assert.equal(pdv.cliente, 'Ana'); assert.equal(pdv.pagamentos[0].troco, 9010); assert.equal(pdv.caixa, 7); assert.equal(pdv.itens[0].desconto, 1000);
  const fech = corpo.eventos.find((e) => e.ref === 'caixa:e2');
  assert.equal(fech.evento, 'fechamento'); assert.equal(fech.diferenca, -90); assert.equal(fech.resumo.vendas, 1);
  assert.equal(corpo.eventos.find((e) => e.tipo === 'marketplace').cidade, 'Recife/PE');
  assert.ok(consultas.every((sql) => /^\s*SELECT/i.test(sql)));
  // janela pelo NOW() do banco: 4 h = 14400 s
  assert.ok(consultas.some((sql) => /NOW\(\) - INTERVAL \? SECOND/.test(sql)));
});

test('tipos pedidos e limite de 3 dias para trás', async () => {
  const { chamar, consultas } = montar();
  await chamar({ tipos: 'caixa' });
  assert.ok(!consultas.some((sql) => /FROM sales s|FROM orders|marketplace_sales_cache/.test(sql)));
  assert.deepEqual(tiposPedidos('pdv,xx'), ['pdv']);
  assert.deepEqual(tiposPedidos(''), ['pdv', 'site', 'marketplace', 'caixa']);
  const agora = Date.parse('2026-12-10T00:00:00Z');
  assert.equal(desde('2020-01-01T00:00:00Z', agora).toISOString(), '2026-12-07T00:00:00.000Z');
  assert.equal(desde('lixo', agora).getTime(), agora);
});

test('deploy só acrescenta o registro da rota depois da central de impressão (uma vez)', () => {
  const fonte = `async function computeCashSessionSummary(db, id) {}\nfoo();\n${ANCHOR}\nbar();\n`;
  const novo = patch(fonte);
  assert.ok(novo.startsWith(fonte.split(ANCHOR)[0] + ANCHOR));
  assert.match(novo, /registerReceiptFeedRoutes\(fastify, \{ pool, computeCashSessionSummary \}\)/);
  assert.equal(patch(novo), novo);
  assert.equal(novo.replace(/\n\/\/ receipt-feed-v1.*\nrequire\('\.\/services\/receiptFeedServer\.cjs'\).*;/, ''), fonte);
  assert.throws(() => patch('nada'), /anchor drift/);
  assert.ok(MARK);
});
