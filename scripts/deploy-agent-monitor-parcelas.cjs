'use strict';
// agent-monitor-parcelas-v1 (06/12/2026): aprovado pelo dono — os agentes do painel do CCE recebem as parcelas no cartão
// calculadas pela tabela da maquininha (GET /agent/monitor/products → parcelas [{n, valorParcela, total}], 1x a 12x),
// com a regra do PDV (utils/paymentFeeCalculations.ts), para responder "quanto fica em 6x no cartão".
// Uso: node deploy-vps-server-only.cjs --agent-parcelas-only   (ou --agent-parcelas-check para só conferir)
// Só troca os módulos; o server.js NÃO muda. Leva junto a parte da API do "agentes ajustar" (bot-monitor-ajustar-v1),
// que está no mesmo botMonitorApi.cjs: publique junto com scripts/deploy-n8n-agent-commands-ajustar.cjs.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'agent-monitor-parcelas-v1';
const ANCHORS = [
  "const botMonitorApiVps = require('./services/botMonitorApi.cjs').registerBotMonitorRoutes(fastify, { pool });", // rotas do monitor
  "fastify.get('/payment-fees', async (req, reply) => {", // a tabela payment_fees que as parcelas leem
];
const MODULES = [
  'services/agentInstallments.cjs', // novo: regra do PDV (porta fiel de getCreditInstallmentOptions)
  'services/botMonitorApi.cjs', // products() com parcelas + "agentes ajustar" (target até 600)
];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  for (const a of ANCHORS) if (next.split(a).length - 1 !== 1) throw Error(`${MARK}: falta ${a.slice(0, 60)} no server.js`);
  return next; // nada a mudar no server.js
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'agent-parcelas' });
}

module.exports = { patch, deploy, MARK, ANCHORS, MODULES };
