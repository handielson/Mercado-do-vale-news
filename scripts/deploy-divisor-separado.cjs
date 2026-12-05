'use strict';
// divisor-separado-v1 (05/12/2026): pedido do dono — "o divisor de mensagem está vindo junto com a última mensagem, quero que venha separado".
// O aviso dos agentes nos grupos sai sem o divisor e o divisor vai numa mensagem só dele, ~1 s depois (só se o aviso foi).
// Função única: sendWithDivisor (marketplaceSalesGroup) usada pela Marta, Estela, Miguel, celulares e pelos avisos do monitor (Clara guarda o aviso).
// Uso: node deploy-vps-server-only.cjs --divisor-separado-only   (ou --divisor-separado-check para só conferir)
// Só troca os módulos; o server.js NÃO muda (todos os envios aos grupos já passam por estes módulos).
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'divisor-separado-v1';
const ANCHORS = ['marketplace-sales-group-v1', 'stock-auditor-v1', 'marketplace-stock-check-v1', 'clara-comandos-v1', "require('./services/botMonitorApi.cjs')"];
const MODULES = [
  'services/marketplaceSalesGroup.cjs', // sendWithDivisor (função única) + envio da Marta / notice (Miguel, celulares, Bling)
  'services/marketplaceStockCheckCore.cjs', // Miguel: texto sem divisor no fim
  'services/stockAuditServer.cjs', // Estela: envio pelo sendWithDivisor
  'services/botMonitorApi.cjs', // avisos do monitor nos grupos (atendimento/sistema) + registro para a Clara
];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  for (const a of ANCHORS) if (!next.includes(a)) throw Error(`${MARK}: falta ${a} no server.js`);
  return next; // nada a mudar no server.js
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'divisor-separado' });
}

module.exports = { patch, deploy, MARK, ANCHORS, MODULES };
