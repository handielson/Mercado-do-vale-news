'use strict';
// agent-shopee-v1 (09/12/2026, dono: "tudo que temos no mercado livre agora vamos fazer para shopee"): rotas da equipe de anúncios
// para a Shopee (contas, candidatos, base, categoria, custos, publicar). Ver services/agentShopeeDraft.cjs.
// Uso: node deploy-vps-server-only.cjs --agent-shopee-only   (ou --agent-shopee-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'agent-shopee-v1';
const ANCHOR = '// kits-auto-v2: kit aprovado pelo dono';
const NEEDS = ['async function getShopeeCatalogCredentialsVps', 'async function shopeeCatalogGetVps', 'async function shopeeCatalogPostVps',
  'function encodeShopeeCatalogParamsVps', 'async function uploadShopeeActionsProductImagesVps', 'async function syncMarketplaceStockAfterLocalMutationVps', 'botMonitorApiVps'];
const MODULES = ['services/agentShopeeDraft.cjs', 'services/agentMarcaProibida.cjs'];
const BLOCO = `// ${MARK}: rotas da equipe de anúncios para a Shopee (as duas contas); publicar exige a aprovação registrada.
require('./services/agentShopeeDraft.cjs').createAgentShopee({ pool, logger: console,
  shopee: async (conta, metodo, caminho, dados) => {
    const creds = await getShopeeCatalogCredentialsVps(conta === 'primary' ? '' : conta);
    const r = metodo === 'GET' ? await shopeeCatalogGetVps(caminho, creds, encodeShopeeCatalogParamsVps(dados || {})) : await shopeeCatalogPostVps(caminho, creds, dados || {});
    return r?.data || {};
  },
  uploadImages: async (produto, conta) => uploadShopeeActionsProductImagesVps(produto, await getShopeeCatalogCredentialsVps(conta === 'primary' ? '' : conta)),
  resync: (ids) => syncMarketplaceStockAfterLocalMutationVps(ids, 'agent_shopee'),
}).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do kits-auto-v2 (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'agent-shopee' }); }
module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
