'use strict';
// agent-sales-today-v1: rota só de leitura GET /agent/monitor/sales-today (vendas do dia por canal para o quadro
// da Sala do Dono no escritório dos agentes). Mesma chave do /agent/monitor/agents-report.
// Uso: node deploy-vps-server-only.cjs --sales-today-only   (ou --sales-today-check para só conferir)
// Só ACRESCENTA duas linhas logo depois do registro das rotas do monitor do robô (a mesma âncora do agents-report);
// nenhuma rota existente muda.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'agent-sales-today-v1';
const ANCHOR = "const botMonitorApiVps = require('./services/botMonitorApi.cjs').registerBotMonitorRoutes(fastify, { pool });";

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`sales today anchor drift (${n})`);
  return next.replace(ANCHOR, () => `${ANCHOR}
// ${MARK}: vendas do dia por canal (loja, site, Shopee M/G, ML, TikTok) para o escritório dos agentes, só leitura e sem dado de cliente.
require('./services/agentSalesToday.cjs').registerSalesTodayRoutes(fastify, { pool, authorize: botMonitorApiVps.authorize });`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: ['services/agentSalesToday.cjs'], backupSlug: 'sales-today' });
}

module.exports = { patch, deploy, MARK, ANCHOR };
