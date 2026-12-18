'use strict';
// ml-anuncio-apagado-v1 (17/12/2026, aviso Nº 2853, dono: "Faça"): anúncio apagado pelo ML perde o vínculo em vez de travar
// o estoque do Bling 40x (services/mercadoLivreServer.cjs, syncMercadoLivreStockFromBlingTargets).
// Uso: node deploy-vps-server-only.cjs --ml-anuncio-apagado-only   (ou --ml-anuncio-apagado-check)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MODULES = ['services/mercadoLivreServer.cjs'];
const patch = source => source; // server.js não muda

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'ml-anuncio-apagado' });
}

module.exports = { deploy, MODULES };
