'use strict';
// avisos-organizados-v1 (05/12/2026): layout aprovado pelo dono para os avisos dos agentes nos grupos do WhatsApp
// (cabeçalho do agente + linha em branco, um dado por linha, linha em branco entre blocos e entre itens, link só na venda nova).
// Junto vai etiqueta-sem-link-v1 (o aviso de etiqueta nunca repete o link do produto).
// Uso: node deploy-vps-server-only.cjs --avisos-organizados-only   (ou --avisos-organizados-check para só conferir)
// Só troca os módulos; o server.js NÃO muda.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'avisos-organizados-v1';
const ANCHORS = ['marketplace-sales-group-v1', 'stock-auditor-v1', 'marketplace-stock-check-v1', 'stock-proposals-v1', 'marketplace-cancel-stock-v1', 'shopee-g-stock-v1'];
const MODULES = [
  'services/marketplaceSalesGroup.cjs', // Marta: venda nova, etiqueta (impressa / NÃO impressa) e o cabeçalho de todos os agentes (comAgente)
  'services/marketplaceCancelStock.cjs', // Marta: venda cancelada / cancelada depois de enviada
  'services/shopeeIndividualStock.cjs', // Marta: estoque da Shopee PF NÃO baixado/devolvido
  'services/marketplaceAutoLink.cjs', // Marta: anúncios ligados ao estoque
  'services/stockAuditCore.cjs', // Estela: venda conferida / com problema
  'services/stockAuditServer.cjs', // Estela: resumos
  'services/stockProposalsCore.cjs', // Estela/Miguel: correção aplicada / falhou
  'services/marketplaceStockCheckCore.cjs', // Miguel: primeira rodada, novidades, resumo do dia, correção automática
];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  for (const a of ANCHORS) if (!next.includes(a)) throw Error(`${MARK}: falta ${a} no server.js`);
  return next; // nada a mudar no server.js
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'avisos-organizados' });
}

module.exports = { patch, deploy, MARK, ANCHORS, MODULES };
