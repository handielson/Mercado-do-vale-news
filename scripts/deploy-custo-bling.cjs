'use strict';
// custo-bling-v1 (12/12/2026): rota do custo (MdV ou Bling) para o anúncio parado sem custo seguir sozinho (services/pesoBlingPlantao.cjs).
// Uso: node deploy-vps-server-only.cjs --custo-bling-only   (ou --custo-bling-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'custo-bling-v1';
const ANCHOR = "require('./services/pesoBlingPlantao.cjs').registerPesoPlantao({ pool, getToken: () => getValidBlingAccessTokenForReconcileVps(), monitor: botMonitorApiVps });";
const HOOK = `// ${MARK}: anúncio parado sem custo → o painel pergunta o custo (MdV; vazio no MdV e preenchido no Bling = copia para o MdV)\nrequire('./services/pesoBlingPlantao.cjs').registerCustoBling(fastify, { pool, getToken: () => getValidBlingAccessTokenForReconcileVps(), authorize: botMonitorApiVps.authorize });`;
const MODULES = ['services/pesoBlingPlantao.cjs'];

function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  const n = s.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora ${n}x no server.js`);
  return s.replace(ANCHOR, () => `${ANCHOR}\n${HOOK}`);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'custo-bling' }); }
module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
