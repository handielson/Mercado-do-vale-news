'use strict';
// kit-custo-v1 (27/12/2026): custo do kit = soma das peças, sozinho (services/kitCusto.cjs).
// Uso: node deploy-vps-server-only.cjs --kit-custo-only   (ou --kit-custo-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const { ANCHOR } = require('./deploy-custo-bling.cjs');
const MARK = 'kit-custo-v1';
const HOOK = `// ${MARK}: custo do kit = custo da peça × quantidade, somado; acompanha a peça a cada 15 min
require('./services/kitCusto.cjs').createKitCusto({ pool, manualCost: productManualCostVps, getToken: () => getValidBlingAccessTokenForReconcileVps() }).iniciar();`;
const MODULES = ['services/kitCusto.cjs'];
function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  const n = s.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora ${n}x no server.js`);
  if (!s.includes('const productManualCostVps')) throw Error(`${MARK}: falta productManualCostVps no server.js`);
  return s.replace(ANCHOR, () => `${ANCHOR}\n${HOOK}`);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'kit-custo' }); }
module.exports = { patch, deploy, MARK, MODULES };
