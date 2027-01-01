'use strict';
// entrada-conferencia-v1 (15/12/2026): a Entrada do MdV conclui o pré-cadastro do Bling (ativa com preço, peso e GTIN; custo = site + 10% + frete).
// Rotas em services/entradaConferenciaServer.cjs, registradas logo depois do agente de custo (mesma âncora no server.js, vps_server.js e vps_server.cjs).
// Uso: node deploy-vps-server-only.cjs --entrada-conferencia-only   (ou --entrada-conferencia-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'entrada-conferencia-v1';
const ANCHOR = "require('./services/agentCostApi.cjs').registerAgentCostRoutes(fastify, { pool, manualCost: productManualCostVps });";
const BLING_GET = "get: async (path) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };\n    return readBlingProxyResponse(await fetch(`https://api.bling.com.br/Api/v3/${path}`, { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })); },";
const BLING_PUT = "put: async (path, body) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };\n    return readBlingProxyResponse(await fetch(`https://api.bling.com.br/Api/v3/${path}`, { method: 'PUT', headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) })); },";
const BLING_POST = "post: async (path, body) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };\n    return readBlingProxyResponse(await fetch(`https://api.bling.com.br/Api/v3/${path}`, { method: 'POST', headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) })); },";
const HOOK_V1 = `// ${MARK}: Entrada do MdV conclui o pré-cadastro do Bling (ativa; custo = site + 10% imposto + frete do lote)
require('./services/entradaConferenciaServer.cjs').createEntradaConferencia({ pool, logger: console, manualCost: productManualCostVps, bling: {
  ${BLING_GET}
  ${BLING_PUT}
} }).register(fastify, { requireAdminBearerToken, getAuth: getVpsBearerAuthContext });`;
// entrada-conferencia-v2: o cliente do Bling ganha o POST (criar categoria aprovada)
const MARK2 = 'entrada-conferencia-v2';
const HOOK = `// ${MARK}: Entrada do MdV conclui o pré-cadastro do Bling (ativa; custo = site + 10% imposto + frete do lote) · ${MARK2}: variação, reposição, categoria
require('./services/entradaConferenciaServer.cjs').createEntradaConferencia({ pool, logger: console, manualCost: productManualCostVps, bling: {
  ${BLING_GET}
  ${BLING_PUT}
  ${BLING_POST}
} }).register(fastify, { requireAdminBearerToken, getAuth: getVpsBearerAuthContext });`;
const MODULES = ['services/descricaoAuto.cjs', 'services/entradaConferenciaServer.cjs', 'services/entradaCorAuto.cjs', 'services/blingMidia.cjs', 'services/kitPesoAuto.cjs', 'services/pendenciasCadastro.cjs', 'services/compraTelaBling.cjs', 'services/custoMedioAuto.cjs']; // descricao-auto-v1

function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK2)) return s;
  if (s.includes(MARK)) {
    if (s.split(HOOK_V1).length !== 2) throw Error(`${MARK2}: bloco da v1 não encontrado`);
    return s.replace(HOOK_V1, () => HOOK);
  }
  for (const need of ['getBlingProductDetailAuthHeaderVps', 'readBlingProxyResponse', 'async function getVpsBearerAuthContext(', 'async function requireAdminBearerToken(']) {
    if (!s.includes(need)) throw Error(`${MARK}: ${need} não existe`);
  }
  const n = s.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora ${n}x no server.js`);
  return s.replace(ANCHOR, () => `${ANCHOR}\n${HOOK}`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'entrada-conferencia' });
}

module.exports = { patch, deploy, MARK, MARK2, ANCHOR, HOOK, HOOK_V1, MODULES };
