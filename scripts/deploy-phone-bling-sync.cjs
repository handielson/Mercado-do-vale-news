'use strict';
// phone-bling-sync-v1: MdV → Bling do saldo de celulares/tablets (services/phoneBlingStockSync.cjs) + trava de eco do webhook.
// Uso: node deploy-vps-server-only.cjs --phone-bling-sync-only   (ou --phone-bling-sync-check)
// O que muda no server.js:
//  1. reconcileProductStockLocationsToTotal / resetProductStockLocationsToIncoming: para celular, o total vindo de fora
//     (webhook do Bling, prices-stock, fallback) não mexe no saldo local; o saldo é recalculado pelas units.
//  2. rotas /api/phone-bling-sync/* e o worker (fila + vigia de units + conferência a cada hora).
// O envio real só acontece com MDV_PHONE_BLING_SYNC=live no .env da API (padrão: simulação).
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'phone-bling-sync-v1';
const RESET_SIG = "async function resetProductStockLocationsToIncoming(productId, targetQuantity, reason = 'external_stock_reentry', notes = null) {";
const RECONCILE_SIG = "async function reconcileProductStockLocationsToTotal(productId, targetQuantity, reason = 'external_stock_sync', notes = null) {";
const ROUTES_ANCHOR = "fastify.post('/stock-locations/adjustments', { preHandler: requireSyncKey }, async (req) => {";
const GUARD = `
  // ${MARK}: celular/tablet tem o saldo pelos aparelhos (units); total vindo de fora não mexe no MdV.
  const phoneStockGuard = await phoneBlingStockSyncGuardVps(productId, reason);
  if (phoneStockGuard) return phoneStockGuard;`;
const HELPERS = `// ${MARK}: o MdV é a fonte do estoque de celular; o Bling só espelha (services/phoneBlingStockSync.cjs).
// Gancho para outros módulos: getPhoneBlingStockSyncVps().enqueue([productId], 'motivo') depois de mudar o status de um aparelho.
var phoneBlingStockSyncVps = null;
function getPhoneBlingStockSyncVps() {
  if (!phoneBlingStockSyncVps) {
    phoneBlingStockSyncVps = require('./services/phoneBlingStockSync.cjs').createPhoneBlingStockSync({
      pool,
      getBlingAuthHeader: () => getBlingProductDetailAuthHeaderVps({ headers: {} }),
      notify: (text) => marketplaceSalesGroupVps.notice(text),
    });
  }
  return phoneBlingStockSyncVps;
}
async function phoneBlingStockSyncGuardVps(productId, reason) {
  return getPhoneBlingStockSyncVps().guardExternalStock(productId, { reason, syncProductStock });
}

`;
const ROUTES = `// ${MARK}: rotas /api/phone-bling-sync/* (status, preview, reconcile, requeue, log) e worker.
getPhoneBlingStockSyncVps().register(fastify, { preHandler: requireSyncKeyOrAdmin });
getPhoneBlingStockSyncVps().start().catch((error) => console.error('[phone-bling-sync] não iniciou:', error.message));

`;

function once(source, needle, label) {
  const n = source.split(needle).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora ${label} (${n})`);
}

function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  once(next, RESET_SIG, 'resetProductStockLocationsToIncoming');
  once(next, RECONCILE_SIG, 'reconcileProductStockLocationsToTotal');
  once(next, ROUTES_ANCHOR, 'rotas de estoque');
  if (!/^async function syncProductStock\(/m.test(next)) throw Error(`${MARK}: syncProductStock não encontrada`);
  if (!/function requireSyncKeyOrAdmin\(|requireSyncKeyOrAdmin\s*=/.test(next)) throw Error(`${MARK}: requireSyncKeyOrAdmin não encontrada`);
  next = next.replace(RESET_SIG, () => HELPERS + RESET_SIG + GUARD);
  next = next.replace(RECONCILE_SIG, () => RECONCILE_SIG + GUARD);
  next = next.replace(ROUTES_ANCHOR, () => ROUTES + ROUTES_ANCHOR);
  return next;
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: ['services/phoneBlingStockSync.cjs'], backupSlug: 'phone-bling-sync' });
}

module.exports = { patch, deploy, MARK };
