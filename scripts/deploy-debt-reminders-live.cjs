'use strict';
// debt-reminders-live-v1 (06/12/2026): o dono autorizou ligar o envio de verdade dos lembretes de parcela.
// Troca SÓ o dryRun do cron-dispatcher (processCustomerDebtReminders dentro de handleCronDispatcherVps) de true para false.
// A rota manual /whatsapp/automation/customer-debts/reminders/run continua simulando por padrão. Nenhum outro cron muda.
// O envio de verdade continua limitado a 08h–19h59 de Recife (customerDebtReminderCore.cjs).
// Antes de ligar: node scripts/debt-reminders-skip-late.cjs (sem --apply conta; com --apply marca os atrasados).
// Uso: node deploy-vps-server-only.cjs --debt-reminders-live-check (só confere) | --debt-reminders-live-only (publica)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'debt-reminders-live-v1';
const ANCHOR_CRON = [
  '      ? await processCustomerDebtReminders({',
  '          pool,',
  '          sendWhatsAppMessage: sendWhatsAppAutomationMessageVps,',
  '          dryRun: true, // Estritamente em dry-run ate autorizacao explicita',
].join('\n');
const NOVO_CRON = [
  '      ? await processCustomerDebtReminders({',
  '          pool,',
  '          sendWhatsAppMessage: sendWhatsAppAutomationMessageVps,',
  `          dryRun: false, // ${MARK}: envio de verdade autorizado pelo dono em 06/12/2026 (só 08h-19h59 de Recife)`,
].join('\n');

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(`// ${MARK}`)) return next;
  const n = next.split(ANCHOR_CRON).length - 1;
  if (n !== 1) throw Error(`debt reminders live anchor drift (${n})`);
  return next.replace(ANCHOR_CRON, () => NOVO_CRON);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: [], backupSlug: 'debt-reminders-live' });
}

module.exports = { patch, deploy, MARK, ANCHOR_CRON, NOVO_CRON };
