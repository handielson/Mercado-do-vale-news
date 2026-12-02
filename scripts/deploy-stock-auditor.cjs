'use strict';
// stock-auditor-v1: "Estela do Estoque" — Auditor de Estoque (só enxerga e propõe) + grupo próprio no WhatsApp.
// Uso: node deploy-vps-server-only.cjs --stock-auditor-only   (ou --stock-auditor-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'stock-auditor-v1';
const ANCHOR = 'marketplaceSalesGroupVps.start();';

const BLOCK = `
// ${MARK}: "Estela do Estoque" — cruza vendas, saídas, aparelhos e o Bling; mostra e propõe (fase 1: não corrige sozinha).
const stockAuditorVps = require('./services/stockAuditServer.cjs').createStockAuditor({
  pool, logger: console,
  // Saldo do Bling por produto, com a mesma leitura e a mesma soma da reconciliação (só leitura).
  getBlingBalances: async (ids) => {
    const token = await getValidBlingAccessTokenForReconcileVps();
    const stocks = await fetchAllBlingStocksForReconcileVps(token, ids);
    const map = new Map();
    for (const stock of stocks) {
      const id = getRemoteStockProductIdVps(stock);
      if (!id) continue;
      const entry = getRemoteStockEntryValueVps(stock);
      map.set(String(id), entry.mode === 'total' ? entry.value : (map.get(String(id)) || 0) + entry.value);
    }
    return map;
  },
});
stockAuditorVps.register(fastify, { requireAdminBearerToken });
stockAuditorVps.start();`;

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do grupo de marketplaces (${n})`);
  for (const fn of ['getValidBlingAccessTokenForReconcileVps', 'fetchAllBlingStocksForReconcileVps', 'getRemoteStockProductIdVps', 'getRemoteStockEntryValueVps', 'requireAdminBearerToken']) {
    if (!new RegExp(`function ${fn}\\b`).test(next)) throw Error(`${MARK}: função ${fn} não existe no server.js`);
  }
  return next.replace(ANCHOR, () => ANCHOR + BLOCK);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch,
    moduleFiles: ['services/stockAuditCore.cjs', 'services/stockAuditData.cjs', 'services/stockAuditServer.cjs', 'services/marketplaceSalesGroup.cjs'],
    backupSlug: 'stock-auditor' });
}

module.exports = { patch, deploy, MARK, ANCHOR };
