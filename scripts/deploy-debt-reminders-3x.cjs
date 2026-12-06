'use strict';
// debt-reminder-3x-v1 (06/12/2026): lembrete de parcela 3 dias antes / no dia / 3 dias depois, só 08h–19h59 de Recife,
// texto novo e link Pix do checkout do Mercado Pago. O ENVIO CONTINUA DESLIGADO (dryRun: true no cron); ligar é outro passo.
// No server.js só ACRESCENTA linhas:
// - cancela os lembretes na hora quando a parcela fica paga pelo Mercado Pago (2 caminhos) e pelo saldo de entregas;
// - registra o gerador do link Pix (reusa a rota /financial/customer-debts/mp-intent pelo fastify.inject).
// Uso: node deploy-vps-server-only.cjs --debt-reminders-check   (só confere)   |   --debt-reminders-only (publica)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'debt-reminder-3x-v1';

const ANCHOR_MP_ALLOC = [
  "  await connection.query('UPDATE customer_debts SET saldo_devedor = ?, status = ? WHERE id = ?', [",
  '    novoSaldo,',
  '    novoStatus,',
  '    debt.id,',
  '  ]);',
].join('\n');
const ANCHOR_MP_WEBHOOK = [
  "    await connection.query('UPDATE customer_debts SET saldo_devedor = ?, status = ? WHERE id = ?', [",
  '      novoSaldo,',
  '      novoStatus,',
  '      debtId,',
  '    ]);',
].join('\n');
const ANCHOR_ENTREGAS = "    await connection.query('UPDATE customer_debts SET saldo_devedor = ?, status = ? WHERE id = ?', [novoSaldo, novoSaldo <= 0 ? 'paid' : 'partial', debtId]);";
const ANCHOR_CRON = "fastify.all('/api/cron-dispatcher', handleCronDispatcherVps);";

const ADD_MP_ALLOC = `\n  // ${MARK}: parcela quitada pelo Mercado Pago cancela os lembretes na hora.\n  if (novoStatus === 'paid') await cancelPendingRemindersForDebt(connection, debt.id);`;
const ADD_MP_WEBHOOK = `\n    // ${MARK}: parcela quitada pelo Mercado Pago cancela os lembretes na hora.\n    if (novoStatus === 'paid') await cancelPendingRemindersForDebt(connection, debtId);`;
const ADD_ENTREGAS = `\n    // ${MARK}: parcela quitada pelo saldo de entregas cancela os lembretes na hora.\n    if (novoSaldo <= 0) await cancelPendingRemindersForDebt(connection, debtId);`;
const ADD_CRON = `
// ${MARK}: link Pix do lembrete de parcela = checkout Pix do Mercado Pago (rota que já existe); sem link, vai o portal.
require('./services/customerDebtReminderCore.cjs').setDebtPixLinkProvider(require('./services/customerDebtReminderCore.cjs').createDebtPixLinkProvider({
  pool,
  createIntent: async ({ debt_id, valor_liquido }) => {
    const res = await fastify.inject({ method: 'POST', url: '/financial/customer-debts/mp-intent',
      headers: { 'x-sync-key': process.env.SYNC_SECRET || '' }, payload: { debt_id, valor_liquido, metodo: 'pix' } });
    return res.statusCode >= 200 && res.statusCode < 300 ? res.json() : null;
  },
}));`;

function trocaUnica(src, anchor, add, nome) {
  const n = src.split(anchor).length - 1;
  if (n !== 1) throw Error(`debt reminders anchor drift (${nome}: ${n})`);
  return src.replace(anchor, () => anchor + add);
}

function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(`// ${MARK}`)) return next;
  next = trocaUnica(next, ANCHOR_MP_ALLOC, ADD_MP_ALLOC, 'mp-alloc');
  next = trocaUnica(next, ANCHOR_MP_WEBHOOK, ADD_MP_WEBHOOK, 'mp-webhook');
  next = trocaUnica(next, ANCHOR_ENTREGAS, ADD_ENTREGAS, 'entregas');
  next = trocaUnica(next, ANCHOR_CRON, ADD_CRON, 'cron');
  return next;
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: ['services/customerDebtReminderCore.cjs'], backupSlug: 'debt-reminders-3x' });
}

module.exports = { patch, deploy, MARK, ANCHOR_MP_ALLOC, ANCHOR_MP_WEBHOOK, ANCHOR_ENTREGAS, ANCHOR_CRON };
