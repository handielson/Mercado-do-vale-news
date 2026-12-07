'use strict';
// entry-family-sku-v1 (v1.2.1007): Entrada usa o padrão de SKU da família (services/familySkuPattern.mjs).
// Uso: node deploy-vps-server-only.cjs --entry-family-sku-only   (ou --entry-family-sku-check)
// Só sobe os módulos; server.js fica igual (o catalogEntryServer.cjs já é registrado). Backup/md5/readback/restart
// com aviso ao Davi pelo deploy padrão (deploy-openai-finance.cjs).
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'entry-family-sku-v1';
const MODULES = ['services/familySkuPattern.mjs', 'services/catalogEntryServer.cjs'];
const patch = source => String(source);

async function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'entry-family-sku' });
}

module.exports = { patch, deploy, MODULES, MARK };
