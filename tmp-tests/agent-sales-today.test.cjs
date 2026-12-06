'use strict';
// agent-sales-today-v1: vendas do dia por canal para o quadro da Sala do Dono (escritório dos agentes, painel do CCE).
// Só leitura, mesma chave do agents-report, sem nenhum dado de cliente.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createSalesToday, registerSalesTodayRoutes, vendaValidaMarketplace, vendaValidaLoja, vendaValidaSite, valorPdvCentavos, recebimentoDeParcelaConta, METODOS_PARCELA_SEM_DINHEIRO } = require('../services/agentSalesToday.cjs');
const { patch, MARK, ANCHOR } = require('../scripts/deploy-agent-sales-today.cjs');

const DIA = '2026-12-06';
// Linhas como o MySQL devolve (datas em UTC). Dia em Recife = 03:00Z até 03:00Z do dia seguinte.
const VENDAS = [
  { total: '2990.00', payment_methods: '[{"method":"money","amount":2990,"total_with_fee":2990}]', payment_status: 'paid', created_at: '2026-12-06 12:00:00', customer_name: 'Fulano', customer_phone: '81999990000' },
  { total: '101400.00', payment_methods: '[{"method":"credit","amount":101400,"total_with_fee":110861}]', payment_status: 'paid', created_at: '2026-12-06 13:00:00' },
  { total: '4000.00', payment_methods: '[{"method":"money","amount":4000,"total_with_fee":4000}]', payment_status: 'cancelled', created_at: '2026-12-06 14:00:00' },
  { total: '1500.00', payment_methods: '[]', payment_status: 'pending', created_at: '2026-12-06 15:00:00' }, // não pago: não conta
  { total: '1221.20', payment_methods: '[]', payment_status: 'partial', created_at: '2026-12-06 15:30:00' }, // parcial: não conta
  { total: '157027.00', payment_methods: '[{"method":"debit","amount":24000,"total_with_fee":24000},{"method":"a_prazo","amount":118880,"total_with_fee":133027}]', payment_status: 'paid', created_at: '2026-12-06 16:30:00' }, // a prazo marcada paga: conta
  { total: '9999.00', payment_methods: '[]', payment_status: 'paid', created_at: '2026-12-06 02:59:59' }, // dia anterior em Recife
  { total: '0.00', payment_methods: '[]', payment_status: 'paid', created_at: '2026-12-06 17:00:00' }, // valor 0: decisão do dono, não conta
];
const PEDIDOS = [
  { total: '990.00', status: 'preparing', payment_status: 'paid', created_at: '2026-12-06 16:00:00', customer_name: 'Ciclana', customer_phone: '81988887777' },
  { total: '1000.00', status: 'delivered', payment_status: 'pending', created_at: '2026-12-06 16:05:00' }, // entregue mas não pago: não conta
  { total: '1000.00', status: 'confirmed', payment_status: 'failed', created_at: '2026-12-06 16:06:00' },
  { total: '1490.00', status: 'cancelled', payment_status: 'pending', created_at: '2026-12-06 16:10:00' },
  { total: '1490.00', status: 'delivered', payment_status: 'refunded', created_at: '2026-12-06 16:20:00' },
];
// customer_debt_payments + customer_debts.sale_id (pagamentos de parcela da venda a prazo; data_pagamento é DATE)
const PARCELAS = [
  { valor_pago: 11086, data_pagamento: '2026-12-06', metodo_pagamento: 'pix', sale_id: 's1' },
  { valor_pago: 5000, data_pagamento: '2026-12-06', metodo_pagamento: 'dinheiro', sale_id: 's2' },
  { valor_pago: 7000, data_pagamento: '2026-12-06', metodo_pagamento: 'pix', sale_id: null }, // dívida avulsa: não é venda
  { valor_pago: 9000, data_pagamento: '2026-12-06', metodo_pagamento: 'baixa_manual', sale_id: 's3' }, // baixa administrativa: não é dinheiro
  { valor_pago: 4000, data_pagamento: '2026-12-06', metodo_pagamento: 'Ajuste', sale_id: 's3' },
  { valor_pago: 3000, data_pagamento: '2026-12-05', metodo_pagamento: 'pix', sale_id: 's1' },
];
const MARKETPLACE = [
  { channel: 'shopee', connection_id: 'primary', status: 'PROCESSED', total_cents: '3707', occurred_at: '2026-12-06 09:37:08.000' },
  { channel: 'shopee', connection_id: 'primary', status: 'CANCELLED', total_cents: '5000', occurred_at: '2026-12-06 10:00:00.000' },
  { channel: 'shopee', connection_id: '9e06ff3a', status: 'SHIPPED', total_cents: '8519', occurred_at: '2026-12-06 11:59:05.000' },
  { channel: 'shopee', connection_id: '9e06ff3a', status: 'TO_RETURN', total_cents: '1000', occurred_at: '2026-12-06 12:00:00.000' },
  { channel: 'mercado_livre', connection_id: '', status: 'paid', total_cents: '3900', occurred_at: '2026-12-06 11:27:51.000' },
  { channel: 'shopee', connection_id: 'primary', status: 'UNPAID', total_cents: '3717', occurred_at: '2026-12-06 09:35:22.000' }, // não pago: não conta
  { channel: 'mercado_livre', connection_id: '', status: 'payment_required', total_cents: '2000', occurred_at: '2026-12-06 12:00:00.000' },
  { channel: 'mercado_livre', connection_id: '', status: 'payment_in_process', total_cents: '2000', occurred_at: '2026-12-06 12:01:00.000' },
  { channel: 'tiktok', connection_id: '', status: 'UNPAID', total_cents: '2000', occurred_at: '2026-12-06 12:02:00.000' },
  { channel: 'mercado_livre', connection_id: '', status: 'cancelled', total_cents: '4990', occurred_at: '2026-12-06 08:12:41.000' },
  { channel: 'tiktok', connection_id: '', status: 'AWAITING_COLLECTION', total_cents: '13984', occurred_at: '2026-12-06 20:21:07.000' },
  { channel: 'tiktok', connection_id: '', status: 'DELIVERED', total_cents: '1', occurred_at: '2026-12-07 03:00:00.000' }, // dia seguinte
];

const dentro = (r, campo, [ini, fim]) => r[campo] >= ini && r[campo] < fim;
function fakePool({ semMarketplace = false } = {}) {
  const sqls = [];
  return { sqls, query: async (sql, params) => {
    sqls.push({ sql, params });
    if (/^\s*(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|REPLACE)/i.test(sql)) throw new Error('rota tem que ser só leitura');
    if (/\b(customer_id|customer_name|name|phone|email|cpf_cnpj)\b|sale_json\s*(,|FROM)/i.test(sql.replace(/JSON_EXTRACT\(sale_json[^)]*\)/g, ''))) throw new Error('consulta não pode ler dado de cliente');
    if (/FROM customer_debt_payments/.test(sql)) return [PARCELAS.filter((r) => r.data_pagamento === params[0])];
    if (/FROM sales/.test(sql)) return [VENDAS.filter((r) => dentro(r, 'created_at', params))];
    if (/FROM orders/.test(sql)) return [PEDIDOS.filter((r) => dentro(r, 'created_at', params))];
    if (/FROM marketplace_sales_cache/.test(sql)) {
      if (semMarketplace) throw Object.assign(new Error("Table 'x.marketplace_sales_cache' doesn't exist"), { code: 'ER_NO_SUCH_TABLE' });
      return [MARKETPLACE.filter((r) => dentro(r, 'occurred_at', params))];
    }
    return [[]];
  } };
}

function rota(pool, authorize = (h) => h['x-agent-key'] === 'certa') {
  const rotas = {};
  registerSalesTodayRoutes({ get: (url, fn) => { rotas[url] = fn; } }, { pool, authorize, now: () => Date.parse(`${DIA}T15:00:00Z`) });
  const h = rotas['/agent/monitor/sales-today'];
  assert.equal(typeof h, 'function', 'rota registrada');
  return async (req) => {
    const r = { code: (c) => { r.status = c; return r; }, send: (b) => { r.body = b; return r; }, header: () => r };
    const out = await h({ headers: {}, query: {}, ...req }, r);
    return { status: r.status || 200, body: r.body !== undefined ? r.body : out };
  };
}

test('sem a chave do monitor dá 401; chave errada também', async () => {
  const chamar = rota(fakePool());
  assert.equal((await chamar({})).status, 401);
  assert.equal((await chamar({ headers: { 'x-agent-key': 'errada' } })).status, 401);
});

test('com a chave: totais por canal no dia de Recife; padrão é hoje em Recife', async () => {
  const chamar = rota(fakePool());
  const { status, body } = await chamar({ headers: { 'x-agent-key': 'certa' } });
  assert.equal(status, 200);
  assert.equal(body.dia, DIA);
  const canal = Object.fromEntries(body.canais.map((c) => [c.canal, { qtd: c.qtd, valor: c.valor }]));
  assert.deepEqual(Object.keys(canal), ['loja', 'loja_parcelas', 'site', 'shopee_m', 'shopee_g', 'ml', 'tiktok'], 'todos os canais, na ordem');
  assert.deepEqual(canal.loja, { qtd: 3, valor: 1378.51 }, 'loja: só as pagas (com taxa do cartão); da venda a prazo só a parte à vista; sem pendente, parcial, cancelada, valor 0 e a de ontem');
  assert.deepEqual(canal.loja_parcelas, { qtd: 2, valor: 160.86 }, 'parcelas pagas hoje de venda a prazo; sem avulsa, baixa manual, ajuste e a de ontem');
  assert.deepEqual(canal.site, { qtd: 1, valor: 9.9 });
  assert.deepEqual(canal.shopee_m, { qtd: 1, valor: 37.07 });
  assert.deepEqual(canal.shopee_g, { qtd: 1, valor: 85.19 });
  assert.deepEqual(canal.ml, { qtd: 1, valor: 39 });
  assert.deepEqual(canal.tiktok, { qtd: 1, valor: 139.84 });
  assert.equal(body.total.qtd, 10);
  assert.equal(body.total.valor, 1850.37);
  assert.equal(body.total.valor, Number(body.canais.reduce((s, c) => s + c.valor, 0).toFixed(2)));
});

test('decisão do dono: pedido não pago (pendente de pagamento) e venda do PDV com valor 0 não contam', async () => {
  for (const st of ['UNPAID', 'unpaid', 'PAYMENT_REQUIRED', 'payment_required', 'payment_in_process', 'PENDING_PAYMENT', 'confirmed']) {
    assert.equal(vendaValidaMarketplace(st), false, st);
  }
  const body = await createSalesToday({ pool: fakePool() }).vendas({ dia: DIA });
  const c = Object.fromEntries(body.canais.map((x) => [x.canal, x]));
  assert.equal(c.shopee_m.qtd, 1, 'UNPAID da Shopee fora');
  assert.equal(c.ml.qtd, 1, 'ML aguardando pagamento fora');
  assert.equal(c.tiktok.qtd, 1, 'TikTok UNPAID fora');
  assert.equal(c.loja.qtd, 3, 'venda de valor 0 fora');
  assert.equal(c.loja.valor, 1378.51);
});

test('unidade: loja, site e marketplaces chegam em centavos e saem em reais (R$ 1.014,00 não vira R$ 101.400,00)', async () => {
  const pool = { query: async (sql) => [/FROM sales/.test(sql)
    ? [{ total: '101400.00', payment_methods: '[{"method":"pix","amount":101400,"total_with_fee":101400}]', payment_status: 'paid' }]
    : /FROM orders/.test(sql) ? [{ total: '990.00', status: 'preparing', payment_status: 'paid' }]
    : /FROM customer_debt_payments/.test(sql) ? []
    : [{ channel: 'mercado_livre', connection_id: '', status: 'paid', total_cents: '3900' }]] };
  const body = await createSalesToday({ pool }).vendas({ dia: DIA });
  const c = Object.fromEntries(body.canais.map((x) => [x.canal, x.valor]));
  assert.deepEqual([c.loja, c.site, c.ml], [1014, 9.9, 39]);
  assert.equal(body.total.valor, 1062.9);
});

test('regra do dono: só conta o que foi efetivamente pago (loja e site só com payment_status paid)', async () => {
  assert.equal(vendaValidaLoja({ payment_status: 'paid' }), true);
  for (const st of ['pending', 'partial', 'cancelled', 'refunded', '', null, undefined]) assert.equal(vendaValidaLoja({ payment_status: st }), false, `loja ${st}`);
  assert.equal(vendaValidaSite({ status: 'delivered', payment_status: 'paid' }), true);
  assert.equal(vendaValidaSite({ status: 'cancelled', payment_status: 'paid' }), false, 'pago mas cancelado');
  for (const st of ['pending', 'failed', 'refunded', '', null]) assert.equal(vendaValidaSite({ status: 'delivered', payment_status: st }), false, `site ${st}`);
  const body = await createSalesToday({ pool: fakePool() }).vendas({ dia: DIA });
  assert.deepEqual(body.canais.find((c) => c.canal === 'site'), { canal: 'site', qtd: 1, valor: 9.9 }, 'só o pedido pago');
});

test('venda a prazo: só a parte à vista conta no dia da venda; 100% a prazo não conta', () => {
  assert.equal(valorPdvCentavos({ total: '157027.00', payment_methods: '[{"method":"debit","amount":24000,"total_with_fee":24000},{"method":"a_prazo","amount":118880,"total_with_fee":133027}]' }), 24000);
  assert.equal(valorPdvCentavos({ total: '133027.00', payment_methods: '[{"method":"a_prazo","amount":118880,"total_with_fee":133027}]' }), 0);
  assert.equal(valorPdvCentavos({ total: '1221.20', payment_methods: null, payment_method: 'a_prazo' }), 0, 'venda antiga só com a coluna payment_method');
  assert.equal(valorPdvCentavos({ total: '2500.00', payment_methods: '[]', payment_method: 'money' }), 2500);
});

test('loja_parcelas: baixa manual e ajuste não são dinheiro recebido; a lista é configurável', async () => {
  assert.ok(METODOS_PARCELA_SEM_DINHEIRO.includes('baixa_manual'));
  assert.ok(METODOS_PARCELA_SEM_DINHEIRO.includes('ajuste'));
  assert.equal(recebimentoDeParcelaConta({ sale_id: 's1', metodo_pagamento: 'pix', valor_pago: 100 }), true);
  assert.equal(recebimentoDeParcelaConta({ sale_id: 's1', metodo_pagamento: ' BAIXA_MANUAL ', valor_pago: 100 }), false);
  assert.equal(recebimentoDeParcelaConta({ sale_id: '', metodo_pagamento: 'pix', valor_pago: 100 }), false, 'avulsa');
  assert.equal(recebimentoDeParcelaConta({ sale_id: 's1', metodo_pagamento: 'pix', valor_pago: 0 }), false);
  const outraLista = await createSalesToday({ pool: fakePool(), metodosParcelaSemDinheiro: ['dinheiro'] }).vendas({ dia: DIA });
  assert.deepEqual(outraLista.canais.find((c) => c.canal === 'loja_parcelas'), { canal: 'loja_parcelas', qtd: 3, valor: 240.86 },
    'com outra lista: pix 110,86 + baixa 90,00 + ajuste 40,00 entram; dinheiro sai');
});

test('venda cancelada (e estornada/devolvida) não conta em nenhum canal', async () => {
  assert.equal(vendaValidaMarketplace('CANCELLED'), false);
  assert.equal(vendaValidaMarketplace('IN_CANCEL'), false);
  assert.equal(vendaValidaMarketplace('cancelled'), false);
  assert.equal(vendaValidaMarketplace('TO_RETURN'), false);
  assert.equal(vendaValidaMarketplace('REFUNDED'), false);
  assert.equal(vendaValidaMarketplace('PROCESSED'), true);
  assert.equal(vendaValidaMarketplace('paid'), true);
  assert.equal(vendaValidaMarketplace('INVOICE_PENDING'), true, 'Shopee: já pago, esperando nota');
  assert.equal(valorPdvCentavos({ total: '0.00', payment_methods: '[]' }), 0);
  assert.equal(valorPdvCentavos({ total: '2500.00', payment_methods: 'quebrado' }), 2500);
  const body = await createSalesToday({ pool: fakePool() }).vendas({ dia: DIA });
  const loja = body.canais.find((c) => c.canal === 'loja');
  assert.equal(loja.qtd, 3, 'a de 40,00 cancelada ficou de fora');
  assert.equal(body.canais.find((c) => c.canal === 'site').qtd, 1, 'pedido cancelado e estornado ficam de fora');
});

test('JSON sem nome, telefone ou e-mail; consultas só SELECT e sem colunas de cliente', async () => {
  const pool = fakePool();
  const { body } = await rota(pool)({ headers: { 'x-agent-key': 'certa' }, query: { dia: DIA } });
  const texto = JSON.stringify(body);
  assert.doesNotMatch(texto, /customer|nome|name|phone|telefone|email|Fulano|Ciclana|8199/i);
  assert.ok(pool.sqls.length >= 3);
  assert.ok(pool.sqls.every((q) => /^\s*SELECT/i.test(q.sql)), 'só SELECT');
});

test('dia inválido é 400; dia passado funciona; tabela do marketplace ausente vira zero', async () => {
  const chamar = rota(fakePool());
  assert.equal((await chamar({ headers: { 'x-agent-key': 'certa' }, query: { dia: '06/12/2026' } })).status, 400);
  const ontem = await chamar({ headers: { 'x-agent-key': 'certa' }, query: { dia: '2026-12-05' } });
  assert.equal(ontem.body.dia, '2026-12-05');
  assert.equal(ontem.body.canais.find((c) => c.canal === 'loja').valor, 99.99);
  assert.deepEqual(ontem.body.canais.find((c) => c.canal === 'loja_parcelas'), { canal: 'loja_parcelas', qtd: 1, valor: 30 });
  const sem = await createSalesToday({ pool: fakePool({ semMarketplace: true }) }).vendas({ dia: DIA });
  assert.equal(sem.canais.find((c) => c.canal === 'ml').qtd, 0);
  assert.equal(sem.total.qtd, 6);
});

test('deploy: âncora única (a mesma do agents-report), só acrescenta e é idempotente; os server.js do git têm a rota', () => {
  const src = `a\n${ANCHOR}\nb\n`;
  const out = patch(src);
  assert.ok(out.includes(MARK));
  assert.ok(out.includes("require('./services/agentSalesToday.cjs').registerSalesTodayRoutes(fastify, { pool, authorize: botMonitorApiVps.authorize });"));
  assert.ok(out.indexOf(ANCHOR) < out.indexOf(MARK), 'entra depois da âncora (botMonitorApiVps já existe)');
  assert.equal(patch(out), out);
  assert.equal(patch(out.replace(/\n/g, '\r\n')), out, 'CRLF não duplica');
  assert.throws(() => patch('sem âncora'), /anchor drift \(0\)/);
  for (const f of ['vps_server.js', 'vps_server.cjs']) {
    const p = path.join(__dirname, '..', f);
    if (!fs.existsSync(p)) continue;
    const s = fs.readFileSync(p, 'utf8');
    assert.equal(s.split(ANCHOR).length - 1, 1, `${f}: âncora única`);
    assert.equal(s.split(`// ${MARK}`).length - 1, 1, `${f}: rota registrada uma vez`);
  }
});
