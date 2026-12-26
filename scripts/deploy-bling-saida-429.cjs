'use strict';
// bling-saida-429-v1 (26/12/2026): nova tentativa no 429 da baixa de estoque do PDV no Bling (resource=stock-sync).
// Uso: node deploy-vps-server-only.cjs --bling-saida-429-only   (ou --bling-saida-429-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'bling-saida-429-v1';
const CALL = "require('./services/blingStockRetry.cjs').fetchBling429(";
const TROCAS = [
  ["const depositResponse = await fetch('https://api.bling.com.br/Api/v3/depositos?pagina=1&limite=100', {", `const depositResponse = await ${CALL}'https://api.bling.com.br/Api/v3/depositos?pagina=1&limite=100', {`],
  ["      const stockResponse = await fetch('https://api.bling.com.br/Api/v3/estoques', {", `      // ${MARK}: 429 não lança nada no Bling, então pode tentar de novo\n      const stockResponse = await ${CALL}'https://api.bling.com.br/Api/v3/estoques', {`],
];
const MODULES = ['services/blingStockRetry.cjs'];

function patch(source) {
  let s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  for (const [de, para] of TROCAS) {
    const n = s.split(de).length - 1;
    if (n !== 1) throw Error(`${MARK}: âncora ${n}x no server.js`);
    s = s.replace(de, () => para);
  }
  return s;
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'bling-saida-429' });
}

module.exports = { patch, deploy, MARK, MODULES };
