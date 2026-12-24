'use strict';
// kits-auto-v1 (08/12/2026, pedido do dono): GET /agent/monitor/kits/sugestoes (chave do monitor, só leitura) para a rotina
// de kits do painel do CCE (DESLIGADA por padrão). Usa a api da equipe ML (categoria/custos) e o insumosEnvioVps.
// Uso: node deploy-vps-server-only.cjs --kits-auto-only   (ou --kits-auto-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'kits-auto-v1';
const ANCHOR = "require('./services/agentMercadoLivreDraft.cjs').registerAgentMlDraftRoutes(fastify, { pool, authorize: botMonitorApiVps.authorize });";
const NEEDS = ['insumosEnvioVps', 'botMonitorApiVps'];
const MODULES = ['services/kitAutoCore.cjs', 'services/kitAutoServer.cjs', 'services/kitBlingCreate.cjs', 'services/pesoKit.cjs', 'services/comboAuto.cjs'];
// kits-auto-v2 (08/12 22:22): criação do kit aprovado no Bling (composição) + combo no MdV. Rotas da chave do monitor; interruptor no painel.
const MARK2 = 'kits-auto-v2';
const ANCHOR2 = `require('./services/kitAutoServer.cjs').createKitAuto({ pool, mlDraft: agentMlDraftApiVps, insumos: insumosEnvioVps, logger: console })
  .register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });`;
const NEEDS2 = ['async function getBlingProductDetailAuthHeaderVps', 'async function readBlingProxyResponse'];
const BLOCO2 = `
// ${MARK2}: kit aprovado pelo dono → produto com composição no Bling (formato E) + combo no MdV. Só pelo painel (interruptor lá).
require('./services/kitBlingCreate.cjs').createKitBling({ pool, logger: console, bling: {
  get: async (path) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };
    return readBlingProxyResponse(await fetch(\`https://api.bling.com.br/Api/v3/\${path}\`, { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })); },
  post: async (path, body) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };
    return readBlingProxyResponse(await fetch(\`https://api.bling.com.br/Api/v3/\${path}\`, { method: 'POST', headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) })); },
} }).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });`;

function patchV2(source) {
  const next = String(source);
  if (next.includes(MARK2)) return next;
  const n = next.split(ANCHOR2).length - 1;
  if (n !== 1) throw Error(`${MARK2}: âncora do kits-auto-v1 (${n})`);
  for (const x of NEEDS2) if (!next.includes(x)) throw Error(`${MARK2}: falta ${x} no server.js`);
  return next.replace(ANCHOR2, () => ANCHOR2 + BLOCO2);
}

function patch(source) {
  return patchV2(patchV1(source));
}

function patchV1(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da equipe ML (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => `const agentMlDraftApiVps = ${ANCHOR}
// ${MARK}: sugestões de kit (só leitura) para a rotina de kits do painel do CCE (desligada por padrão no painel).
require('./services/kitAutoServer.cjs').createKitAuto({ pool, mlDraft: agentMlDraftApiVps, insumos: insumosEnvioVps, logger: console })
  .register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'kits-auto' });
}

module.exports = { patch, patchV1, patchV2, deploy, MARK, MARK2, ANCHOR, ANCHOR2, MODULES };
