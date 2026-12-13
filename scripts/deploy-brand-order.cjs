'use strict';
// brand-order-v1 (13/12/2026): ordem única das marcas nas listas para clientes (services/brandOrder.cjs). A lista de preços
// (services/phonePriceListServer.cjs) passa a ler daqui; o n8n lê GET /public/brand-order.
// Uso: node deploy-vps-server-only.cjs --brand-order-only   (ou --brand-order-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'brand-order-v1';
const ANCHOR = '// combos-auto-v1: Cora dos Combos';
const NEEDS = ['async function requireSyncKeyOrAdmin('];
const MODULES = ['services/brandOrder.cjs', 'services/phonePriceListServer.cjs'];
const BLOCO = `// ${MARK}: ordem única das marcas nas listas para clientes (Admin > Marcas; n8n e lista de preços leem daqui).
require('./services/brandOrder.cjs').createBrandOrder({ pool }).register(fastify, { guard: { preHandler: requireSyncKeyOrAdmin } });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da Cora (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'brand-order' }); }
module.exports = { patch, deploy, MARK, MODULES };
