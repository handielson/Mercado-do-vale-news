'use strict';
// agents-daily-report-v1: rota só de leitura GET /agent/monitor/agents-report (relatório do dia da Marta e da Estela
// para a página de agentes do painel do servidor de casa). Mesma chave do /agent/monitor/snapshot.
// Uso: node deploy-vps-server-only.cjs --agents-report-only   (ou --agents-report-check para só conferir)
// Só ACRESCENTA uma linha logo depois do registro das rotas do monitor do robô; nenhuma rota existente muda.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'agents-daily-report-v1';
const ANCHOR = "const botMonitorApiVps = require('./services/botMonitorApi.cjs').registerBotMonitorRoutes(fastify, { pool });";

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`agents report anchor drift (${n})`);
  return next.replace(ANCHOR, () => `${ANCHOR}
// ${MARK}: relatório do dia da Marta (grupo de vendas dos marketplaces) e da Estela (auditor de estoque), só leitura.
// A Estela (stockAuditorVps, stock-auditor-v1) é lida na hora do pedido; sem ela no server.js, o relatório sai com estela null.
require('./services/agentsDailyReport.cjs').registerAgentsReportRoutes(fastify, { pool, authorize: botMonitorApiVps.authorize,
  getEstela: () => { try { return stockAuditorVps; } catch { return null; } } });`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: ['services/agentsDailyReport.cjs'], backupSlug: 'agents-report' });
}

module.exports = { patch, deploy, MARK, ANCHOR };
