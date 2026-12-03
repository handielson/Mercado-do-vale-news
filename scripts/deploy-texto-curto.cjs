'use strict';
// texto-curto-v1 (03/12/2026): regra do dono para os avisos dos agentes no WhatsApp — "evite redações, use quebras de linhas".
// Clara dos Comandos, Estela do Estoque, Miguel do Mercado, Marta (etiqueta e fila do Bling), celulares → Bling e propostas,
// e os textos fixos que a API manda ao cliente. Junto vai clara-sucesso-v1 (Clara: "✅ Pronto: #N recusada.").
// Uso: node deploy-vps-server-only.cjs --texto-curto-only   (ou --texto-curto-check para só conferir)
// Só troca os módulos; o server.js NÃO muda. services/agentText.cjs é novo e sobe junto (os outros dependem dele).
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'texto-curto-v1';
const ANCHORS = ['clara-comandos-v1', 'stock-auditor-v1', 'marketplace-sales-group-v1', 'stock-proposals-v1', 'marketplace-stock-check-v1'];
const MODULES = [
  'services/agentText.cjs',
  'services/claraComandos.cjs',
  'services/marketplaceStockCheckCore.cjs',
  'services/stockAuditCore.cjs',
  'services/stockProposalsCore.cjs',
  'services/blingStockWebhookQueue.cjs',
  'services/phoneBlingStockSync.cjs',
  'services/marketplaceSalesGroup.cjs',
  // clara-sucesso-v1: Clara com sucesso claro na 1ª linha + avisos do grupo guardados no envio (monitor → Clara)
  'services/claraComandosServer.cjs',
  'services/botMonitorApi.cjs',
  // textos fixos ao CLIENTE (lembrete de 10 min, handoff de preferências, modelo padrão do lembrete de parcela)
  'services/autoresponderCatalogPreferences.cjs',
  'services/customerDebtReminderCore.cjs',
];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  for (const a of ANCHORS) if (!next.includes(a)) throw Error(`${MARK}: falta ${a} no server.js`);
  return next; // nada a mudar no server.js
}

function deploy(ctx) {
  // openAiFinance.deploy põe cada módulo na frente da lista (unshift): agentText fica por último na lista, mas todos
  // sobem antes do restart único, então a ordem não importa.
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'texto-curto' });
}

module.exports = { patch, deploy, MARK, ANCHORS, MODULES };
