'use strict';
// agent-taxas-v1 (09/12/2026, aprovado pelo dono): rotas do monitor para a Tânia das Taxas (painel do CCE).
// GET /agent/monitor/taxas, PUT /agent/monitor/taxas/:canal (com histórico em channel_fee_history) e GET /agent/monitor/taxas/repasses.
// Os leitores de repasse (loadShopeeSaleFinancialsVps / loadTikTokSaleFinancialsVps) são declarados mais abaixo no server.js:
// a rota só os chama na hora do pedido (closure), nunca no registro.
// Uso: node deploy-vps-server-only.cjs --agent-taxas-only   (ou --agent-taxas-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'agent-taxas-v1';
const ANCHOR = 'insumosEnvioVps.start();';
const NEEDS = ['const loadShopeeSaleFinancialsVps', 'const loadTikTokSaleFinancialsVps', 'botMonitorApiVps'];
const MODULES = ['services/agentChannelFees.cjs'];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do insumos (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => `${ANCHOR}
// ${MARK}: tabela "Taxas por canal" para a Tânia das Taxas (painel do CCE): leitura, gravação com histórico e repasses reais. Chave do monitor.
require('./services/agentChannelFees.cjs').createAgentChannelFees({
  pool, logger: console,
  loadShopee: (sale, connectionId) => loadShopeeSaleFinancialsVps(sale, connectionId),
  loadTiktok: (sale) => loadTikTokSaleFinancialsVps(sale),
}).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'agent-taxas' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
