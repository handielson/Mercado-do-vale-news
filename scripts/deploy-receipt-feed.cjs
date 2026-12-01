'use strict';
// receipt-feed-v1: rota só de leitura GET /print/receipt-feed para a impressora complementar do CCE (ZJ-9200).
// Uso: node deploy-vps-server-only.cjs --receipt-feed-only   (ou --receipt-feed-check)
// Só ACRESCENTA o registro da rota logo depois da central de impressão; nenhuma rota existente muda.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'receipt-feed-v1';
const ANCHOR = "require('./services/centralPrintingServer.cjs').registerCentralPrintingRoutes(fastify, { pool, getBearerAuthContext: getVpsBearerAuthContext });";

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`receipt feed anchor drift (${n})`);
  if (!/^async function computeCashSessionSummary\(/m.test(next)) throw Error('computeCashSessionSummary não encontrada');
  return next.replace(ANCHOR, () => `${ANCHOR}
// ${MARK}: vendas (PDV, site, marketplaces) e abertura/fechamento de caixa, só leitura, para a ZJ-9200 do CCE imprimir uma via extra.
require('./services/receiptFeedServer.cjs').registerReceiptFeedRoutes(fastify, { pool, computeCashSessionSummary });`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: ['services/receiptFeedServer.cjs'], backupSlug: 'receipt-feed' });
}

module.exports = { patch, deploy, MARK, ANCHOR };
