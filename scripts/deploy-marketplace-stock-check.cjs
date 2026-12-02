'use strict';
// marketplace-stock-check-v1: "Miguel do Mercado" — confere o estoque publicado nos anúncios (Shopee MV, Shopee G,
// Mercado Livre, TikTok Shop) contra o estoque certo (mesma conta do envio) e o saldo do Bling. Fase 1: só lê e propõe.
// Uso: node deploy-vps-server-only.cjs --miguel-only   (ou --miguel-check para só conferir o que mudaria)
// Só ACRESCENTA um bloco logo depois de "stockAuditorVps.start();" (Estela). Nenhuma linha existente muda.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'marketplace-stock-check-v1';
const ANCHOR = 'stockAuditorVps.start();';
const NEEDS = ['getShopeeStockTargetsForProductIds', 'getShopeeCatalogCredentialsVps', 'shopeeCatalogGetVps', 'encodeShopeeCatalogParamsVps',
  'loadTikTokShopOAuthSettingsVps', 'loadTikTokShopRemoteProductVps', 'getValidBlingAccessTokenForReconcileVps', 'fetchAllBlingStocksForReconcileVps',
  'getRemoteStockProductIdVps', 'getRemoteStockEntryValueVps', 'requireAdminBearerToken'];

const BLOCK = `
// ${MARK}: "Miguel do Mercado" — confere o estoque dos anúncios (só leitura das APIs; fase 1: só mostra e propõe).
const marketplaceStockCheckVps = require('./services/marketplaceStockCheckServer.cjs').createMarketplaceStockChecker({
  pool, logger: console,
  // O número certo é a MESMA conta do envio de estoque aos três canais.
  loadTargets: (ids) => getShopeeStockTargetsForProductIds(ids),
  readers: {
    shopee: async (path, conn, params) => {
      const creds = await getShopeeCatalogCredentialsVps(conn === 'primary' ? '' : conn);
      const r = await shopeeCatalogGetVps(path, creds, encodeShopeeCatalogParamsVps(params));
      if (r?.data?.error) throw new Error(\`Shopee \${path}: \${r.data.message || r.data.error}\`);
      return r?.data || {};
    },
    ml: async (path) => (await require('./services/mercadoLivreServer.cjs').mlRequest(pool, path)).json(),
    tiktok: async (remoteId) => (await loadTikTokShopRemoteProductVps(await loadTikTokShopOAuthSettingsVps(), remoteId, false)).product,
  },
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
  // Grupo dos marketplaces (o mesmo da Marta), pela infraestrutura do marketplaceSalesGroup.cjs (divisor no fim).
  notify: (text) => marketplaceSalesGroupVps.notice(text),
});
marketplaceStockCheckVps.register(fastify, { requireAdminBearerToken });
marketplaceStockCheckVps.start();
require('./services/agentsDailyReport.cjs').setMiguel(marketplaceStockCheckVps);`;

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da Estela (${n})`);
  if (!next.includes('marketplaceSalesGroupVps')) throw Error(`${MARK}: grupo de marketplaces não existe no server.js`);
  for (const fn of NEEDS) {
    if (!new RegExp(`function ${fn}\\b`).test(next)) throw Error(`${MARK}: função ${fn} não existe no server.js`);
  }
  return next.replace(ANCHOR, () => ANCHOR + BLOCK);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch,
    moduleFiles: ['services/marketplaceStockCheckCore.cjs', 'services/marketplaceStockCheckServer.cjs', 'services/agentsDailyReport.cjs'],
    backupSlug: 'miguel-stock-check' });
}

module.exports = { patch, deploy, MARK, ANCHOR, BLOCK };
