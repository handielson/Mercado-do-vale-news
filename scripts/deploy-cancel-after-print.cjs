'use strict';
// cancel-after-print-v1 (07/12/2026, pedido do dono): pedido de marketplace cancelado DEPOIS da etiqueta impressa →
// aviso impresso (feed para o servidor de casa), Marta no grupo de vendas e, se o estoque não voltar sozinho, proposta da Estela.
// Uso: node deploy-vps-server-only.cjs --cancel-after-print-only   (ou --cancel-after-print-check para só conferir)
// Só ACRESCENTA um bloco logo depois do registro das propostas de estoque (precisa do grupo de vendas e das propostas antes).
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'cancel-after-print-v1';
const ANCHOR = 'stockProposalsVps.register(fastify);';
const MODULES = ['services/marketplaceCancelAfterPrint.cjs', 'services/stockProposalsServer.cjs', 'services/stockProposalsCore.cjs'];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`cancel-after-print âncora (${n})`);
  if (!next.includes('const marketplaceSalesGroupVps = ')) throw Error('cancel-after-print: falta o grupo de vendas (marketplace-sales-group) antes');
  if (!next.includes('const stockProposalsVps = ')) throw Error('cancel-after-print: falta stock-proposals antes');
  return next.replace(ANCHOR, () => `${ANCHOR}
// ${MARK}: pedido de marketplace cancelado depois da etiqueta impressa → aviso nas impressoras (feed do servidor de casa),
// Marta no grupo de vendas (uma vez por pedido) e, se o estoque não voltar sozinho, proposta da Estela na aba Aprovar.
const cancelAfterPrintVps = require('./services/marketplaceCancelAfterPrint.cjs').createCancelAfterPrint({
  pool, logger: console, notify: (text) => marketplaceSalesGroupVps.notice(text, { agente: 'marta' }),
});
cancelAfterPrintVps.register(fastify, { requireSyncKey });
stockProposalsVps.addFonte('cancelamentos', cancelAfterPrintVps);
cancelAfterPrintVps.start();`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'cancel-after-print' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
