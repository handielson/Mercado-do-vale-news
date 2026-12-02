'use strict';
// agentes-identificados-v1 (02/12/2026): toda mensagem de agente nos grupos do WhatsApp começa com o nome de quem manda
// (🛒 Marta dos Marketplaces, 📦 Estela do Estoque, 🔎 Miguel do Mercado, 📱 Sincronização de celulares).
// Uso: node deploy-vps-server-only.cjs --agentes-identificados-only   (ou --agentes-identificados-check para só conferir)
// Só troca os módulos; o server.js NÃO muda (a ligação (text) => marketplaceSalesGroupVps.notice(text) continua igual:
// o cabeçalho é posto dentro do envio). A âncora só confere que a Marta e a Estela já estão ligadas no server.js.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'agentes-identificados-v1';
const ANCHORS = ['marketplace-sales-group-v1', 'stock-auditor-v1'];
const MODULES = [
  'services/marketplaceSalesGroup.cjs',
  'services/stockAuditServer.cjs',
  'services/blingStockWebhookQueue.cjs',
  'services/marketplaceStockCheckCore.cjs',
  'services/phoneBlingStockSync.cjs',
];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  for (const a of ANCHORS) if (!next.includes(a)) throw Error(`agentes identificados: falta ${a} no server.js`);
  return next; // nada a mudar no server.js
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'agentes-identificados' });
}

module.exports = { patch, deploy, MARK, ANCHORS, MODULES };
