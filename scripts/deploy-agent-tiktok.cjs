'use strict';
// agent-tiktok-v1 (16/12/2026, dono: "Faça a equipe toda do TikTok ... siga exatamente o que já temos nas outras plataformas"):
// rotas da equipe de anúncios para o TikTok Shop (candidatos, base, categoria, publicar, acompanhar). Ver services/agentTikTokDraft.cjs.
// Uso: node deploy-vps-server-only.cjs --agent-tiktok-only   (ou --agent-tiktok-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'agent-tiktok-v1';
const ANCHOR = '// kits-auto-v2: kit aprovado pelo dono';
const NEEDS = ['async function callTikTokShopOpenApiVps', 'async function loadTikTokShopOAuthSettingsVps', 'async function loadTikTokShopWarehousesVps',
  'function buildTikTokShopListingPayloadVps', 'async function applyTikTokShopAutomaticAttributesVps', 'async function syncMarketplaceStockAfterLocalMutationVps', 'botMonitorApiVps',
  "'/api/tiktok-shop/products/drafts'"];
const MODULES = ['services/agentTikTokDraft.cjs'];
// tiktok-video-v1 (16/12/2026, dono: "vamos colocar o video sim no tiktok"): o agente recebe o upload de vídeo do server.js
const MARK2 = 'tiktok-video-v1';
const LINHA_TIKTOK = '  tiktok: async (o) => (await callTikTokShopOpenApiVps(await loadTikTokShopOAuthSettingsVps(), o)).payload,\n';
const LINHA_VIDEO = `  subirVideo: async (url) => uploadTikTokDraftVideoVps(await loadTikTokShopOAuthSettingsVps(), url), // ${MARK2}\n`;
const BLOCO = `// ${MARK}: rotas da equipe de anúncios para o TikTok Shop; publicar exige a aprovação registrada.
require('./services/agentTikTokDraft.cjs').createAgentTikTok({ pool, logger: console,
  tiktok: async (o) => (await callTikTokShopOpenApiVps(await loadTikTokShopOAuthSettingsVps(), o)).payload,
  subirVideo: async (url) => uploadTikTokDraftVideoVps(await loadTikTokShopOAuthSettingsVps(), url), // tiktok-video-v1
  armazens: async () => (await loadTikTokShopWarehousesVps(await loadTikTokShopOAuthSettingsVps())).warehouses || [],
  listagem: (remoto, cat) => buildTikTokShopListingPayloadVps(remoto, cat),
  comAtributos: async (payload, lista) => applyTikTokShopAutomaticAttributesVps(await loadTikTokShopOAuthSettingsVps(), payload, lista),
  resync: (ids) => syncMarketplaceStockAfterLocalMutationVps(ids, 'agent_tiktok'),
}).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) {
    if (next.includes(MARK2)) return next;
    if (!next.includes('async function uploadTikTokDraftVideoVps')) throw Error(`${MARK2}: falta uploadTikTokDraftVideoVps no server.js`);
    const i = next.indexOf(MARK); const j = next.indexOf(LINHA_TIKTOK, i);
    if (j < 0 || j - i > 600) throw Error(`${MARK2}: linha do tiktok do bloco não achada`);
    return next.slice(0, j + LINHA_TIKTOK.length) + LINHA_VIDEO + next.slice(j + LINHA_TIKTOK.length);
  }
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do kits-auto-v2 (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'agent-tiktok' }); }
module.exports = { patch, deploy, MARK, MARK2, ANCHOR, MODULES };
