'use strict';
// insumos-envio-v1 (08/12/2026): insumos e custo de envio no MdV (fonte única), padrão da categoria, estoque de insumos.
// Rotas /admin/insumos* (admin) + GET /agent/monitor/insumos (chave do monitor, para o painel do servidor).
// Uso: node deploy-vps-server-only.cjs --insumos-envio-only   (ou --insumos-envio-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'insumos-envio-v1';
const ANCHOR = "const botMonitorApiVps = require('./services/botMonitorApi.cjs').registerBotMonitorRoutes(fastify, { pool });";
const NEEDS = ['async function requireAdminBearerToken', 'async function getVpsBearerAuthContext', 'marketplaceSalesGroupVps'];
// sale-shipping-supplies-v1: o financeiro da venda usa o custoDaVenda do insumosEnvio (sobem juntos).
const MODULES = ['services/insumosEnvio.cjs', 'services/marketplaceSaleFinancials.cjs'];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do monitor (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => `${ANCHOR}
// ${MARK}: insumos e custo de envio (fonte única para todos os sistemas). Admin + leitura com a chave do monitor.
const insumosEnvioVps = require('./services/insumosEnvio.cjs').createInsumosEnvio({
  pool, logger: console, notify: (text) => marketplaceSalesGroupVps.notice(text),
});
insumosEnvioVps.register(fastify, { requireAdminBearerToken, getAuth: getVpsBearerAuthContext, authorizeMonitor: (h) => botMonitorApiVps.authorize(h) });
insumosEnvioVps.start();`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'insumos-envio' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
