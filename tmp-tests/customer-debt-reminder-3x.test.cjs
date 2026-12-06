'use strict';
// debt-reminder-3x-v1 (06/12/2026): lembrete de parcela 3 dias antes, no dia e 3 dias depois do vencimento,
// só entre 08h e 19h de Recife, com o texto novo aprovado pelo dono e o link Pix do checkout do Mercado Pago.
// O envio de verdade continua desligado (dryRun: true no cron) — ligar é um passo separado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../services/customerDebtReminderCore.cjs');
const {
  processCustomerDebtReminders, reminderScheduleForDueDate, tipoDoLembrete, buildDebtReminderTemplateVariables,
  renderDebtReminderText, DEFAULT_CUSTOMER_DEBT_REMINDER_TEMPLATE, createDebtPixLinkProvider, setDebtPixLinkProvider,
  planReminderBackfill, skipLateReminders, dentroDoHorarioDeEnvio, createOrGetDebtsFromSale,
} = core;
const deploy = require('../scripts/deploy-debt-reminders-3x.cjs');

// 06/12/2026 às 10h de Recife (13h UTC)
const AGORA = Date.parse('2026-12-06T13:00:00Z');
const as = (hhmm) => Date.parse(`2026-12-06T${hhmm}:00-03:00`);

function mockDb({ debts = [], reminders = [], customers = [], intents = [] } = {}) {
  const D = new Map(debts.map((d) => [d.id, { ...d }]));
  const R = new Map(reminders.map((r) => [r.id, { ...r }]));
  const C = new Map(customers.map((c) => [c.id, { ...c }]));
  const writes = [];
  const pool = {
    writes,
    async query(sql, params = []) {
      if (/^\s*(UPDATE|INSERT|DELETE)/i.test(sql)) writes.push({ sql, params });
      if (sql.includes('FROM customer_debt_reminders r') && sql.includes('JOIN customer_debts d')) {
        const rows = [];
        for (const r of R.values()) {
          const d = D.get(r.debt_id);
          if (d && ['pending', 'failed'].includes(r.status) && (r.attempts || 0) < 3) {
            rows.push({ ...r, customer_id: d.customer_id, sale_id: d.sale_id, valor_total: d.valor_total, saldo_devedor: d.saldo_devedor,
              data_vencimento: d.data_vencimento, debt_status: d.status, installment_number: d.installment_number, installment_count: d.installment_count });
          }
        }
        return [rows];
      }
      if (sql.includes("status = 'processing'") && /^\s*UPDATE/.test(sql)) {
        const r = R.get(params[0]);
        if (r && ['pending', 'failed'].includes(r.status)) { r.status = 'processing'; r.attempts = (r.attempts || 0) + 1; return [{ affectedRows: 1 }]; }
        return [{ affectedRows: 0 }];
      }
      if (/^\s*UPDATE customer_debt_reminders/.test(sql) && sql.includes('NOW() - INTERVAL 10 MINUTE')) return [{ affectedRows: 0 }];
      if (/^\s*UPDATE customer_debt_reminders/.test(sql)) {
        const r = R.get(params[params.length - 1]);
        const st = (sql.match(/status = '(\w+)'/) || [])[1];
        if (r && st) { r.status = st; if (st === 'sent') r.provider_message_id = params[0]; else r.last_error = params[0] ?? r.last_error; }
        return [{ affectedRows: r ? 1 : 0 }];
      }
      if (sql.includes('FROM customer_debt_payment_intents')) {
        const [debtId, valor, minExpira] = params;
        const ok = intents.filter((i) => i.debt_id === debtId && i.metodo === 'pix' && i.status === 'created' && i.checkout_url
          && Number(i.valor_liquido) === Number(valor) && i.expires_at > minExpira);
        return [ok.slice(0, 1)];
      }
      return [{ affectedRows: 1 }];
    },
    async getConnection() {
      return {
        async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
        async query(sql, params = []) {
          if (sql.includes('FROM customer_debts WHERE id = ? FOR UPDATE')) return [[D.get(params[0]) ? { ...D.get(params[0]) } : undefined]];
          if (sql.includes('FROM customers WHERE id = ?')) return [[C.get(params[0]) ? { ...C.get(params[0]) } : undefined]];
          if (sql.includes('FROM customer_debts WHERE sale_id = ?')) return [[...D.values()].filter((d) => d.sale_id === params[0])];
          return pool.query(sql, params);
        },
      };
    },
  };
  return { pool, D, R };
}

const CLIENTE = { id: 'c1', name: 'Maria Teste', phone: '87999990000' };
const parcela = (over = {}) => ({ id: 'd1', customer_id: 'c1', sale_id: 'abcdef12-0000', valor_total: 11086, saldo_devedor: 11086,
  status: 'pending', installment_number: 2, installment_count: 12, data_vencimento: '2026-12-09', ...over });

test('agenda: 3 dias antes, no dia e 3 dias depois; nada no passado', () => {
  assert.deepEqual(reminderScheduleForDueDate('2027-01-25', '2026-12-06'), [
    { scheduled_date: '2027-01-22', tipo: 'antes' },
    { scheduled_date: '2027-01-25', tipo: 'dia' },
    { scheduled_date: '2027-01-28', tipo: 'depois' },
  ]);
  assert.deepEqual(reminderScheduleForDueDate('2026-12-07', '2026-12-06').map((x) => x.tipo), ['dia', 'depois'], 'o "antes" já passou');
  assert.deepEqual(reminderScheduleForDueDate('2026-12-01', '2026-12-06'), [], 'parcela vencida há 5 dias não ganha lembrete');
  assert.deepEqual(reminderScheduleForDueDate('2027-03-01', '2026-12-06')[0], { scheduled_date: '2027-02-26', tipo: 'antes' }, 'virada de mês');
  assert.equal(tipoDoLembrete('2027-01-22', '2027-01-25'), 'antes');
  assert.equal(tipoDoLembrete('2027-01-25', '2027-01-25'), 'dia');
  assert.equal(tipoDoLembrete('2027-01-28', '2027-01-25'), 'depois');
  assert.equal(tipoDoLembrete('2027-01-25', null), 'dia');
});

test('venda a prazo nova: cada parcela ganha os 3 lembretes', async () => {
  const debts = []; const reminders = [];
  const conn = { async query(sql, p) {
    if (sql.includes('SELECT * FROM customer_debts WHERE sale_id = ?')) return [debts.filter((d) => d.sale_id === p[0])];
    if (sql.includes('INSERT INTO customer_debts')) { debts.push({ id: p[0], sale_id: p[2] }); return [{ affectedRows: 1 }]; }
    if (sql.includes('INSERT INTO customer_debt_reminders')) { reminders.push({ debt_id: p[1], scheduled_date: p[2] }); return [{ affectedRows: 1 }]; }
    return [{ affectedRows: 1 }];
  } };
  const res = await createOrGetDebtsFromSale(conn, { customer_id: 'c1', sale_id: 's1', valor_total: 10000, descricao: 'Venda', today: '2026-12-06',
    installments: [{ installment_number: 1, installment_count: 2, amount: 5000, due_date: '2027-01-25' }, { installment_number: 2, installment_count: 2, amount: 5000, due_date: '2027-02-25' }] });
  assert.equal(res.status, 201);
  assert.equal(reminders.length, 6);
  assert.deepEqual(reminders.filter((r) => r.debt_id === debts[0].id).map((r) => r.scheduled_date), ['2027-01-22', '2027-01-25', '2027-01-28']);
});

test('texto novo aprovado: as 3 situações só trocam a 2ª linha', () => {
  assert.equal(DEFAULT_CUSTOMER_DEBT_REMINDER_TEMPLATE.content,
    'Oi, {nome} 😊\n\n{aviso}\n\nValor: {valor}\nVencimento: {vencimento}\n\nPara pagar pelo Pix:\n{link_pix}\n\nSe já pagou, pode desconsiderar.');
  const base = { customer: CLIENTE, debt: parcela({ saldo_devedor: 11086 }), linkPix: 'https://pix.exemplo/abc' };
  const txt = (tipo) => renderDebtReminderText(DEFAULT_CUSTOMER_DEBT_REMINDER_TEMPLATE, buildDebtReminderTemplateVariables({ ...base, tipo }));
  const linhas = (t) => t.split('\n');
  assert.equal(linhas(txt('antes'))[2], 'Lembrete da sua parcela 2/12 no Mercado do Vale, que vence em 3 dias.');
  assert.equal(linhas(txt('dia'))[2], 'Hoje vence a sua parcela 2/12 no Mercado do Vale.');
  assert.equal(linhas(txt('depois'))[2], 'A sua parcela 2/12 no Mercado do Vale venceu há 3 dias.');
  const semAviso = (t) => linhas(t).filter((_, i) => i !== 2).join('\n');
  assert.equal(semAviso(txt('antes')), semAviso(txt('dia')));
  assert.equal(semAviso(txt('dia')), semAviso(txt('depois')));
  assert.equal(txt('dia'), 'Oi, Maria 😊\n\nHoje vence a sua parcela 2/12 no Mercado do Vale.\n\nValor: R$\xa0110,86\nVencimento: 09/12/2026\n\nPara pagar pelo Pix:\nhttps://pix.exemplo/abc\n\nSe já pagou, pode desconsiderar.');
  const semLink = buildDebtReminderTemplateVariables({ customer: CLIENTE, debt: parcela(), tipo: 'dia' });
  assert.equal(semLink.link_pix, 'https://mercadodovale.com.br/minha-conta', 'sem Pix, vai o link do portal');
  assert.equal(semLink.valor, 'R$\xa0110,86', 'valor = saldo da parcela');
  assert.ok(semLink.saldo_parcela && semLink.historico_compra !== undefined, 'variáveis antigas continuam para modelo salvo no admin');
});

test('horário: só entre 08h e 19h59 de Recife; fora disso não envia nem mexe na fila', async () => {
  assert.equal(dentroDoHorarioDeEnvio(as('07:59')), false);
  assert.equal(dentroDoHorarioDeEnvio(as('08:00')), true);
  assert.equal(dentroDoHorarioDeEnvio(as('19:30')), true);
  assert.equal(dentroDoHorarioDeEnvio(as('20:00')), false);
  assert.equal(dentroDoHorarioDeEnvio(as('03:00')), false);
  const db = mockDb({ customers: [CLIENTE], debts: [parcela({ data_vencimento: '2026-12-06' })], reminders: [{ id: 'r1', debt_id: 'd1', scheduled_date: '2026-12-06', status: 'pending' }] });
  let envios = 0;
  const res = await processCustomerDebtReminders({ pool: db.pool, dryRun: false, now: () => as('22:00'), sendWhatsAppMessage: async () => { envios += 1; return { status: 'sent' }; } });
  assert.equal(envios, 0);
  assert.equal(res.stats.fora_do_horario, true);
  assert.equal(db.R.get('r1').status, 'pending');
  assert.equal(db.pool.writes.length, 0, 'nenhuma escrita fora do horário');
});

test('dentro do horário: envia o texto da situação certa com o link Pix', async () => {
  const db = mockDb({ customers: [CLIENTE],
    debts: [parcela({ id: 'dA', data_vencimento: '2026-12-09' }), parcela({ id: 'dB', data_vencimento: '2026-12-06' }), parcela({ id: 'dC', data_vencimento: '2026-12-03' })],
    reminders: [{ id: 'rA', debt_id: 'dA', scheduled_date: '2026-12-06', status: 'pending' }, { id: 'rB', debt_id: 'dB', scheduled_date: '2026-12-06', status: 'pending' },
      { id: 'rC', debt_id: 'dC', scheduled_date: '2026-12-06', status: 'pending' }] });
  const enviados = [];
  const res = await processCustomerDebtReminders({ pool: db.pool, dryRun: false, now: () => AGORA,
    getPixLink: async (debt) => `https://pix.exemplo/${debt.id}`,
    sendWhatsAppMessage: async (p) => { enviados.push(p); return { status: 'sent', result: { body: { key: { id: `m-${p.entityId}` } } } }; } });
  assert.equal(res.stats.sent, 3);
  const aviso = Object.fromEntries(enviados.map((p) => [p.entityId, p.variables.aviso]));
  assert.match(aviso.rA, /vence em 3 dias/);
  assert.match(aviso.rB, /^Hoje vence/);
  assert.match(aviso.rC, /venceu há 3 dias/);
  assert.equal(enviados.find((p) => p.entityId === 'rB').variables.link_pix, 'https://pix.exemplo/dB');
  assert.equal(enviados[0].templateKey, 'customer_debt_due_reminder');
});

test('link Pix que falha vira o link do portal, sem travar o envio', async () => {
  const db = mockDb({ customers: [CLIENTE], debts: [parcela({ data_vencimento: '2026-12-06' })], reminders: [{ id: 'r1', debt_id: 'd1', scheduled_date: '2026-12-06', status: 'pending' }] });
  let link = null;
  await processCustomerDebtReminders({ pool: db.pool, dryRun: false, now: () => AGORA, getPixLink: async () => { throw new Error('MP fora'); },
    sendWhatsAppMessage: async (p) => { link = p.variables.link_pix; return { status: 'sent' }; } });
  assert.equal(link, 'https://mercadodovale.com.br/minha-conta');
});

test('lembrete esquecido (mais de 1 dia depois da data) não sai: fica skipped "lembrete_atrasado"', async () => {
  const db = mockDb({ customers: [CLIENTE], debts: [parcela({ data_vencimento: '2026-12-01' })], reminders: [{ id: 'r1', debt_id: 'd1', scheduled_date: '2026-12-01', status: 'pending' }] });
  let envios = 0;
  const res = await processCustomerDebtReminders({ pool: db.pool, dryRun: false, now: () => AGORA, sendWhatsAppMessage: async () => { envios += 1; return { status: 'sent' }; } });
  assert.equal(envios, 0);
  assert.equal(db.R.get('r1').status, 'skipped');
  assert.equal(db.R.get('r1').last_error, 'lembrete_atrasado');
  assert.equal(res.stats.skipped, 1);
  // de ontem (cron das 19h falhou) ainda sai hoje
  const db2 = mockDb({ customers: [CLIENTE], debts: [parcela({ data_vencimento: '2026-12-05' })], reminders: [{ id: 'r2', debt_id: 'd1', scheduled_date: '2026-12-05', status: 'pending' }] });
  const r2 = await processCustomerDebtReminders({ pool: db2.pool, dryRun: false, now: () => AGORA, sendWhatsAppMessage: async () => ({ status: 'sent' }) });
  assert.equal(r2.stats.sent, 1);
});

test('dryRun (como fica no cron): não envia, não grava, não gera link Pix, a qualquer hora', async () => {
  const db = mockDb({ customers: [CLIENTE], debts: [parcela({ data_vencimento: '2026-12-06' })], reminders: [{ id: 'r1', debt_id: 'd1', scheduled_date: '2026-12-06', status: 'pending' }] });
  let pix = 0; let envios = 0;
  const res = await processCustomerDebtReminders({ pool: db.pool, dryRun: true, now: () => as('23:00'), getPixLink: async () => { pix += 1; return 'x'; },
    sendWhatsAppMessage: async () => { envios += 1; return { status: 'sent' }; } });
  assert.equal(pix, 0); assert.equal(envios, 0);
  assert.equal(res.stats.sent, 1);
  assert.equal(db.pool.writes.filter((w) => !w.sql.includes('INTERVAL 10 MINUTE')).length, 0);
});

test('provedor do link Pix: reusa checkout aberto do mesmo valor; senão cria; sandbox ou erro = sem link', async () => {
  const db = mockDb({ intents: [{ debt_id: 'd1', metodo: 'pix', status: 'created', checkout_url: 'https://mp/aberto', valor_liquido: 11086, expires_at: '2026-12-07 10:00:00' }] });
  let criados = 0;
  const prov = createDebtPixLinkProvider({ pool: db.pool, now: () => AGORA, createIntent: async () => { criados += 1; return { checkout_url: 'https://mp/novo', is_sandbox: false }; } });
  assert.equal(await prov(parcela()), 'https://mp/aberto');
  assert.equal(criados, 0);
  assert.equal(await prov(parcela({ saldo_devedor: 5000 })), 'https://mp/novo', 'valor diferente (parcial): cria outro');
  assert.equal(criados, 1);
  const vencendo = mockDb({ intents: [{ debt_id: 'd1', metodo: 'pix', status: 'created', checkout_url: 'https://mp/velho', valor_liquido: 11086, expires_at: '2026-12-06 15:00:00' }] });
  const p2 = createDebtPixLinkProvider({ pool: vencendo.pool, now: () => AGORA, createIntent: async () => ({ checkout_url: 'https://mp/novo2' }) });
  assert.equal(await p2(parcela()), 'https://mp/novo2', 'checkout que vence em menos de 6 h não serve');
  const sandbox = createDebtPixLinkProvider({ pool: mockDb().pool, now: () => AGORA, createIntent: async () => ({ checkout_url: 'https://sandbox/x', is_sandbox: true }) });
  assert.equal(await sandbox(parcela()), null);
  const erro = createDebtPixLinkProvider({ pool: mockDb().pool, now: () => AGORA, createIntent: async () => { throw new Error('x'); } });
  assert.equal(await erro(parcela()), null);
  assert.equal(await prov(parcela({ saldo_devedor: 0 })), null, 'sem saldo, sem link');
});

test('provedor registrado no servidor é usado quando a chamada não passa getPixLink', async () => {
  const db = mockDb({ customers: [CLIENTE], debts: [parcela({ data_vencimento: '2026-12-06' })], reminders: [{ id: 'r1', debt_id: 'd1', scheduled_date: '2026-12-06', status: 'pending' }] });
  setDebtPixLinkProvider(async () => 'https://mp/registrado');
  let link = null;
  await processCustomerDebtReminders({ pool: db.pool, dryRun: false, now: () => AGORA, sendWhatsAppMessage: async (p) => { link = p.variables.link_pix; return { status: 'sent' }; } });
  setDebtPixLinkProvider(null);
  assert.equal(link, 'https://mp/registrado');
});

test('completar lembretes das parcelas futuras: idempotente, sem vencidas e sem parcelas que não tinham lembrete', async () => {
  const debts = [
    { id: 'fut', data_vencimento: '2027-01-25', status: 'pending' },          // tem só o do dia → ganha antes e depois
    { id: 'perto', data_vencimento: '2026-12-08', status: 'pending' },        // antes já passou → ganha só depois
    { id: 'venc', data_vencimento: '2026-11-20', status: 'pending' },         // vencida: nada
    { id: 'semlemb', data_vencimento: '2027-02-10', status: 'pending' },      // nunca teve lembrete: nada (decisão pendente)
    { id: 'paga', data_vencimento: '2027-01-10', status: 'paid' },            // paga: nada
  ];
  const reminders = [{ debt_id: 'fut', scheduled_date: '2027-01-25' }, { debt_id: 'perto', scheduled_date: '2026-12-08' },
    { debt_id: 'venc', scheduled_date: '2026-11-20' }, { debt_id: 'paga', scheduled_date: '2027-01-10' }];
  const pool = { async query(sql, p) {
    if (/FROM customer_debts d/.test(sql)) {
      const [hoje] = p;
      return [debts.filter((d) => ['pending', 'partial'].includes(d.status) && d.data_vencimento >= hoje && reminders.some((r) => r.debt_id === d.id))
        .map((d) => ({ ...d, agendados: reminders.filter((r) => r.debt_id === d.id).map((r) => r.scheduled_date).join(',') }))];
    }
    if (/^\s*INSERT INTO customer_debt_reminders/.test(sql)) { reminders.push({ debt_id: p[1], scheduled_date: p[2] }); return [{ affectedRows: 1 }]; }
    throw new Error(`inesperado: ${sql}`);
  } };
  const plano = await planReminderBackfill(pool, { today: '2026-12-06' });
  assert.deepEqual(plano.novos.map((n) => `${n.debt_id}:${n.scheduled_date}`).sort(), ['fut:2027-01-22', 'fut:2027-01-28', 'perto:2026-12-11']);
  assert.equal(reminders.length, 4, 'sem --apply não grava');
  const aplicado = await planReminderBackfill(pool, { today: '2026-12-06', apply: true });
  assert.equal(aplicado.inseridos, 3);
  const deNovo = await planReminderBackfill(pool, { today: '2026-12-06', apply: true });
  assert.equal(deNovo.inseridos, 0, 'rodar de novo não duplica');
});

test('lembretes atrasados antes de ligar: script marca skipped "atrasado antes de ligar" (só com --apply)', async () => {
  const chamadas = [];
  const pool = { async query(sql, p) { chamadas.push({ sql, p });
    if (/^\s*SELECT COUNT/.test(sql)) return [[{ n: 6 }]];
    if (/^\s*UPDATE customer_debt_reminders/.test(sql)) return [{ affectedRows: 6 }];
    throw new Error('inesperado'); } };
  const seco = await skipLateReminders(pool, { today: '2026-12-06' });
  assert.deepEqual(seco, { atrasados: 6, marcados: 0, apply: false });
  assert.ok(chamadas.every((c) => /^\s*SELECT/.test(c.sql)));
  const feito = await skipLateReminders(pool, { today: '2026-12-06', apply: true });
  assert.equal(feito.marcados, 6);
  const upd = chamadas.find((c) => /^\s*UPDATE/.test(c.sql));
  assert.match(upd.sql, /status = 'skipped'/);
  assert.match(upd.sql, /status IN \('pending', 'failed'\)/);
  assert.match(upd.sql, /scheduled_date < \?/);
  assert.deepEqual(upd.p, ['atrasado antes de ligar', '2026-12-06']);
});

test('deploy: cancela o lembrete na hora no Mercado Pago (2 caminhos) e no saldo de entregas; registra o provedor do Pix; idempotente', () => {
  const src = [
    'x', deploy.ANCHOR_MP_ALLOC, 'y', deploy.ANCHOR_MP_WEBHOOK, 'z', deploy.ANCHOR_ENTREGAS, 'w', deploy.ANCHOR_CRON, 'v',
  ].join('\n');
  const out = deploy.patch(src);
  assert.equal(out.split('cancelPendingRemindersForDebt(connection, debt.id)').length - 1, 1);
  assert.equal(out.split('cancelPendingRemindersForDebt(connection, debtId)').length - 1, 2);
  assert.ok(out.includes("if (novoStatus === 'paid') await cancelPendingRemindersForDebt(connection, debt.id);"));
  assert.ok(out.includes("if (novoSaldo <= 0) await cancelPendingRemindersForDebt(connection, debtId);"));
  assert.ok(out.includes('setDebtPixLinkProvider('));
  assert.ok(out.includes("url: '/financial/customer-debts/mp-intent'"));
  assert.ok(!/dryRun:\s*false/.test(out), 'o deploy não liga o envio');
  assert.equal(deploy.patch(out), out);
  assert.throws(() => deploy.patch('nada'), /anchor drift/);
  for (const f of ['vps_server.js', 'vps_server.cjs']) {
    const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.ok(s.includes(`// ${deploy.MARK}`), `${f} com o patch`);
    assert.equal(s.split(`// ${deploy.MARK}`).length - 1, 4, `${f}: 4 trechos`);
    // debt-reminders-live-v1 (06/12/2026): o dono ligou o envio no cron; a guarda do cron fica em customer-debt-reminders-live.test.cjs.
    assert.match(s, /dryRun: false, \/\/ debt-reminders-live-v1/, `${f}: cron com envio ligado pelo dono`);
  }
});

test('modelo do admin (tela de modelos) tem o mesmo texto padrão novo', () => {
  const ts = fs.readFileSync(path.join(__dirname, '..', 'services', 'whatsappAutomationTemplateService.ts'), 'utf8');
  const bloco = ts.slice(ts.indexOf("template_key: 'customer_debt_due_reminder'"));
  for (const linha of DEFAULT_CUSTOMER_DEBT_REMINDER_TEMPLATE.content.split('\n').filter(Boolean)) {
    assert.ok(bloco.includes(`'${linha}'`), `linha no admin: ${linha}`);
  }
});
