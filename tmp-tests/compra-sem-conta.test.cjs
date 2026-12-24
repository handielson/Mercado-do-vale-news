'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const { createGuestCheckout, lerPedido } = require('../services/guestCheckout.cjs');
const { createSenhaInicial, ehInicial, precisaTrocar } = require('../services/senhaInicial.cjs');
const { patch } = require('../scripts/deploy-compra-sem-conta.cjs');
const { normalizeVerificationPhone } = require('../services/customerPhoneVerificationServer.cjs');

const P = '11111111-1111-4111-8111-111111111111';
const corpo = (x = {}) => ({ customer_name: 'Maria Silva', customer_phone: '(87) 98815-3595', payment_method: 'pix', delivery_type: 'pickup',
  items: [{ product_id: P, product_name: 'nome do navegador', quantity: 2, unit_price: 5000 }], ...x });

function montar({ abertos = 0, status = 'active', guardOk = true, estoque = true, resposta } = {}) {
  const sql = [], chamadas = [], soltas = [];
  const pool = { query: async (q, a) => {
    sql.push([q.replace(/\s+/g, ' ').trim(), a]);
    if (/COUNT\(\*\) AS n/.test(q)) return [[{ n: abertos }]];
    if (/FROM payment_integrations WHERE/.test(q)) return [[{ company_id: 'loja' }]];
    if (/FROM products/.test(q)) return [[{ id: P, name: 'Cabo USB', status }]];
    if (/FROM orders WHERE id/.test(q)) return [[{ id: a[0], customer_id: 'c1', total: 10000 }]];
    return [[]];
  } };
  const api = createGuestCheckout({ pool, secret: 'x'.repeat(32), normalizePhone: normalizeVerificationPhone,
    getAuth: async (r) => ({ customerId: r.cliente || null, isAdmin: false }),
    chamar: async (url, body) => { chamadas.push([url, body]); return resposta || { statusCode: 200, body: { status: 'pending', gateway_pix_data: { qr_code: 'q' }, order_status: 'awaiting_payment' } }; },
    guard: { isWarrantyLine: (i) => /^garantia estendida/i.test(i.product_name), guardCustomerOrderItems: async () => (guardOk ? { ok: true } : { ok: false, status: 409, body: { error: 'preço' } }) },
    reservar: async () => (estoque ? { reservations: [] } : { error: 'insufficient', status: 400 }),
    reserva: async (_p, o) => { soltas.push(o); return []; }, logger: { warn() {}, error() {} } });
  return { api, sql, chamadas, soltas };
}

test('valida nome, WhatsApp, item e endereço', () => {
  const ler = (x) => lerPedido(corpo(x), normalizeVerificationPhone);
  assert.equal(ler().telefone, '5587988153595');
  assert.throws(() => ler({ customer_name: 'a' }), /nome/);
  assert.throws(() => ler({ customer_name: 'clique www.golpe.com 123' }), /letras/);
  assert.throws(() => ler({ customer_phone: '123' }), /WhatsApp/);
  assert.throws(() => ler({ items: [] }), /carrinho/);
  assert.throws(() => ler({ items: [{ product_id: P, quantity: 1, unit_price: -5 }] }), /item/);
  assert.throws(() => ler({ delivery_type: 'delivery', shipping_address: { cep: '1' } }), /endereço/);
});

test('Pix: total e nome vêm do servidor, sem cliente vinculado', async () => {
  const m = montar();
  const r = await m.api.criar(corpo({ total: 1, customer_id: 'outro' }));
  const ins = m.sql.find(([q]) => q.startsWith('INSERT INTO orders'));
  assert.match(ins[0], /VALUES \(\?, \?, NULL,/);
  assert.ok(ins[1].includes(10000)); assert.ok(!ins[1].includes('outro'));
  assert.equal(m.sql.find(([q]) => q.startsWith('INSERT INTO order_items'))[1][3], 'Cabo USB');
  assert.equal(ins[0].split('VALUES')[1].match(/\?/g).length, ins[1].length);
  assert.match(m.chamadas[0][0], /\/pix$/);
  assert.equal(r.gateway_pix_data.qr_code, 'q');
  assert.equal(r.order_token, m.api.assinar(r.order_id));
});

test('preço errado, sem estoque, inativo ou muitos abertos: não cobra', async () => {
  for (const o of [{ guardOk: false }, { estoque: false }]) {
    const m = montar(o);
    await assert.rejects(m.api.criar(corpo()), (e) => e.statusCode === 409);
    assert.equal(m.chamadas.length, 0);
    assert.equal(m.soltas.length, 1);
    assert.ok(m.sql.some(([q]) => q.startsWith('DELETE FROM orders')));
  }
  await assert.rejects(montar({ status: 'inactive' }).api.criar(corpo()), /venda/);
  await assert.rejects(montar({ abertos: 3 }).api.criar(corpo()), (e) => e.statusCode === 429);
});

test('cartão: recusado cancela; resultado incerto mantém o pedido para conferência', async () => {
  const cartao = corpo({ payment_method: 'credit_card', card: { token: 't', payment_method_id: 'visa' } });
  const a = montar({ resposta: { statusCode: 200, body: { status: 'rejected', status_detail: 'x' } } });
  assert.deepEqual(await a.api.criar(cartao), { rejected: true, status_detail: 'x' });
  assert.ok(a.sql.some(([q]) => /status = 'cancelled'/.test(q)));
  const b = montar({ resposta: { statusCode: 500, body: {} } });
  await assert.rejects(b.api.criar(cartao), /antes de tentar/);
  assert.equal(b.soltas.length, 0);
});

test('pedido só aparece para quem tem a chave ou é o dono', async () => {
  const m = montar();
  const ver = (body, cliente) => m.api.ver({ body, cliente });
  await assert.rejects(ver({ id: P, token: 'z' }), (e) => e.statusCode === 404);
  await assert.rejects(ver({ id: P }, 'c2'), (e) => e.statusCode === 404);
  assert.equal((await ver({ id: P, token: m.api.assinar(P) })).id, P);
  assert.equal((await ver({ id: P }, 'c1')).id, P);
});

const conta = { id: 'c1', name: 'Ana Lima', phone: '87988153595', cpf_cnpj: '12345678909', customer_type: 'CUSTOMER' };
function senha({ agora = 0, dia = 0, ok = true } = {}) {
  const env = [], sql = [];
  return { env, sql, s: createSenhaInicial({ pool: { query: async (q) => { sql.push(q); return [[{ agora, dia }]]; } }, ensureTable: async () => {},
    hashToken: (t) => 'h' + t, publicUrl: () => 'https://loja', normalizePhone: normalizeVerificationPhone,
    sendWhatsApp: async (p, t) => { env.push([p, t]); return { ok }; }, sendEmail: async () => ({ sent: true }), logger: { warn() {} } }) };
}

test('primeiro acesso: reconhece a senha inicial, menos no admin', () => {
  assert.equal(ehInicial('123456', '123.456.789-09'), true);
  assert.equal(ehInicial('654321', conta.cpf_cnpj), false);
  assert.equal(ehInicial('123456', ''), false);
  assert.equal(precisaTrocar('123456', conta), true);
  assert.equal(precisaTrocar('123456', { ...conta, customer_type: 'ADMIN' }), false);
});

test('primeiro acesso: link só no WhatsApp do cadastro, sem repetir e sem vazar na resposta', async () => {
  const a = senha(); const r = await a.s.pedirTroca(conta);
  assert.equal(a.env[0][0], '5587988153595');
  assert.match(a.env[0][1], /https:\/\/loja\/redefinir-senha\?token=/);
  assert.equal(r.code, 'password_change_required');
  assert.ok(!/token|988153595/.test(JSON.stringify(r)));
  const b = senha({ agora: 1, dia: 1 }); assert.equal((await b.s.pedirTroca(conta)).sent, true); assert.equal(b.env.length, 0);
  const c = senha({ dia: 5 }); assert.equal((await c.s.pedirTroca(conta)).sent, false); assert.equal(c.env.length, 0);
  assert.equal((await senha({ ok: false }).s.pedirTroca(conta)).sent, false);
  assert.match((await senha().s.pedirTroca({ ...conta, phone: '' })).message, /loja/);
});

test('servidor: rotas, proxy e login ligados uma vez só', () => {
  for (const f of ['vps_server.js', 'vps_server.cjs']) {
    const s = patch(fs.readFileSync(path.join(root, f), 'utf8'));
    assert.equal(patch(s), s);
    assert.ok(s.indexOf('senhaInicialVps.precisaTrocar') < s.indexOf('return authResponseForCustomer(row);'));
    assert.equal(s.split('senhaInicialVps.ehInicial').length - 1, 3);
    assert.match(s, /pathname === '\/guest\/checkout' \|\|/);
  }
});
