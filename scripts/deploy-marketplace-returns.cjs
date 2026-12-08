'use strict';
// marketplace-returns-v1 (08/12/2026): devolução de pedido de marketplace pelo QR da etiqueta (rotas /admin/devolucoes/*, só admin)
// + shopee-g-devolucao-v1: Shopee PF cancelada DEPOIS de sair da loja espera o pacote (entrada só quando o dono confere).
// Uso: node deploy-vps-server-only.cjs --marketplace-returns-only   (ou --marketplace-returns-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'marketplace-returns-v1';
const ANCHOR = 'shopeeGStockVps.start();';
const NEEDS = ['async function requireAdminBearerToken', 'async function getVpsBearerAuthContext', 'marketplaceSalesGroupVps'];
const MODULES = ['services/marketplaceReturns.cjs', 'services/shopeeIndividualStock.cjs'];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do estoque da Shopee PF (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => `${ANCHOR}
// ${MARK}: devolução pelo QR da etiqueta — achar o pedido e destinar cada item (voltar ao estoque / avariado). Só admin.
require('./services/marketplaceReturns.cjs').createMarketplaceReturns({
  pool, logger: console, shopeeG: shopeeGStockVps,
  notify: (text) => marketplaceSalesGroupVps.notice(text),
}).register(fastify, { requireAdminBearerToken, getAuth: getVpsBearerAuthContext });`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'marketplace-returns' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
