'use strict';
// cores-novas-v1 (30/12/2026): cor nova da Entrada entra sozinha no anúncio da família (Shopee, ML e TikTok). Ver services/coresNovas.cjs.
// Leva junto os módulos que mudaram: Shopee (promoção pausada), candidatos do ML (não anuncia a cor avulsa) e a Entrada (só as cores novas).
// Uso: node deploy-vps-server-only.cjs --cores-novas-only   (ou --cores-novas-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'cores-novas-v1';
const ANCHOR = '// kits-auto-v2: kit aprovado pelo dono';
const NEEDS = ['async function callTikTokShopOpenApiVps', 'async function loadTikTokShopOAuthSettingsVps', 'async function uploadTikTokDraftImagesVps', 'async function syncMarketplaceStockAfterLocalMutationVps', 'botMonitorApiVps', 'agent-shopee-v1'];
const MODULES = ['services/agentShopeeDraft.cjs', 'services/agentMercadoLivreDraft.cjs', 'services/entradaConferenciaServer.cjs', 'services/coresNovas.cjs', 'services/entradaCorAuto.cjs'];
const BLOCO = `// ${MARK}: cor nova de família já anunciada entra no mesmo anúncio (Shopee, Mercado Livre e TikTok), a cada 10 min.
require('./services/coresNovas.cjs').createCoresNovas({ pool, logger: console,
  ml: (path, options) => require('./services/mercadoLivreServer.cjs').mlRequest(pool, path, options),
  tiktok: async (o) => (await callTikTokShopOpenApiVps(await loadTikTokShopOAuthSettingsVps(), o)).payload,
  fotoTikTok: async (url) => (await uploadTikTokDraftImagesVps(await loadTikTokShopOAuthSettingsVps(), [url]))[0].uri,
  resync: (ids) => syncMarketplaceStockAfterLocalMutationVps(ids, 'cores_novas'),
}).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(`// ${MARK}:`)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do kits-auto-v2 (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'cores-novas' }); }
module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
