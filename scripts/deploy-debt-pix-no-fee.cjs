'use strict';
// debt-pix-no-fee-v1 (06/12/2026): decisão do dono — "no Pix não será cobrada taxa ao cliente, a loja absorve tudo".
// Na rota /financial/customer-debts/mp-intent, o Pix da parcela passa a ter taxa 0 FIXA (ignora MP_PIX_FEE_PCT);
// o cartão continua com MP_CARD_FEE_PCT. O rateio continua abatendo valor_liquido (o saldo da parcela).
// Também sobe o customerDebtReminderCore.cjs (o lembrete não reaproveita checkout Pix com taxa).
// Uso: node deploy-vps-server-only.cjs --debt-pix-no-fee-check (só confere) | --debt-pix-no-fee-only (publica)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'debt-pix-no-fee-v1';
const ANCHOR_TAXA = "  const taxa = String(metodo) === 'pix' ? MP_PIX_FEE_PCT : MP_CARD_FEE_PCT;";
const NOVA_TAXA = `  // ${MARK}: Pix da parcela sem taxa para o cliente (a loja absorve); cartão continua com a taxa.
  const taxa = String(metodo) === 'pix' ? 0 : MP_CARD_FEE_PCT;`;

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(`// ${MARK}`)) return next;
  const n = next.split(ANCHOR_TAXA).length - 1;
  if (n !== 1) throw Error(`debt pix no fee anchor drift (${n})`);
  return next.replace(ANCHOR_TAXA, () => NOVA_TAXA);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: ['services/customerDebtReminderCore.cjs'], backupSlug: 'debt-pix-no-fee' });
}

module.exports = { patch, deploy, MARK, ANCHOR_TAXA };
