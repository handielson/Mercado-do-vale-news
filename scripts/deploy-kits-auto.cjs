'use strict';
// kits-auto-v1 (08/12/2026, pedido do dono): GET /agent/monitor/kits/sugestoes (chave do monitor, só leitura) para a rotina
// de kits do painel do CCE (DESLIGADA por padrão). Usa a api da equipe ML (categoria/custos) e o insumosEnvioVps.
// Uso: node deploy-vps-server-only.cjs --kits-auto-only   (ou --kits-auto-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'kits-auto-v1';
const ANCHOR = "require('./services/agentMercadoLivreDraft.cjs').registerAgentMlDraftRoutes(fastify, { pool, authorize: botMonitorApiVps.authorize });";
const NEEDS = ['insumosEnvioVps', 'botMonitorApiVps'];
const MODULES = ['services/kitAutoCore.cjs', 'services/kitAutoServer.cjs'];

function patch(source) {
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

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
