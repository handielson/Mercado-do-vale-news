'use strict';
// tv-loja-v1 (14/12/2026): dados e controle da TV da loja. Módulo novo services/tvLoja.cjs, registrado dentro do
// registerPhonePriceListRoutes (mesmas dependências: pool, admin, cartão 12x e fotos por cor). Não mexe no server.js.
// Uso: node deploy-vps-server-only.cjs --tv-loja-only   (ou --tv-loja-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MODULES = ['services/climaTv.cjs', 'services/tvLoja.cjs', 'services/phonePriceListServer.cjs'];
const semMudanca = (s) => String(s);
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: semMudanca, moduleFiles: MODULES, backupSlug: 'tv-loja' }); }
module.exports = { deploy, MODULES };
