'use strict';
// agent-reajuste-v1 (08/12/2026, pedido aprovado pelo dono): rotas do monitor para o reajuste de preços do Paulo (painel do CCE).
// GET /agent/monitor/reajuste/anuncios, POST /agent/monitor/reajuste/preco (validar | aplicar, com as travas da API),
// GET /agent/monitor/reajuste/vendas-negativas e /historico. Usa o insumosEnvioVps (custo de envio) — sobe depois do insumos-envio-v1.
// Uso: node deploy-vps-server-only.cjs --agent-reajuste-only   (ou --agent-reajuste-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'agent-reajuste-v1';
const ANCHOR = 'insumosEnvioVps.start();';
const NEEDS = ['async function getShopeeCatalogCredentialsVps', 'async function shopeeCatalogGetVps', 'async function shopeeCatalogPostVps',
  'function encodeShopeeCatalogParamsVps', 'async function callTikTokShopOpenApiVps', 'async function loadTikTokShopOAuthSettingsVps', 'botMonitorApiVps'];
const MODULES = ['services/pausaPrejuizo.cjs', 'services/agentRepricing.cjs', 'services/pendenciasCadastro.cjs']; // pausa-prejuizo-v1

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do insumos (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => `${ANCHOR}
// ${MARK}: reajuste de preços dos anúncios com prejuízo (Paulo do Preço, painel do CCE). Chave do monitor; travas na própria API.
require('./services/agentRepricing.cjs').createAgentRepricing({
  pool, logger: console, insumos: insumosEnvioVps,
  ml: { request: async (resource, options = {}) => { const { mlRequest } = require('./services/mercadoLivreServer.cjs'); const r = await mlRequest(pool, resource, { ...options, signal: AbortSignal.timeout(20000) }); return r.status === 204 ? null : r.json(); } },
  shopee: {
    get: async (connectionId, apiPath, params = {}) => { const creds = await getShopeeCatalogCredentialsVps(connectionId === 'primary' ? undefined : connectionId); return (await shopeeCatalogGetVps(apiPath, creds, encodeShopeeCatalogParamsVps(params)))?.data || null; },
    post: async (connectionId, apiPath, body = {}) => { const creds = await getShopeeCatalogCredentialsVps(connectionId === 'primary' ? undefined : connectionId); return (await shopeeCatalogPostVps(apiPath, creds, body))?.data || null; },
  },
  tiktok: { call: async (opts) => (await callTikTokShopOpenApiVps(await loadTikTokShopOAuthSettingsVps(), opts))?.payload || null },
}).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'agent-reajuste' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
