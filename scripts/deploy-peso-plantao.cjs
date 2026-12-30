'use strict';
// peso-plantao-v1 (11/12/2026): ⚖️ plantão do peso (services/pesoBlingPlantao.cjs), registrado logo depois do Telegram dos agentes.
// Uso: node deploy-vps-server-only.cjs --peso-plantao-only   (ou --peso-plantao-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'peso-plantao-v1';
const ANCHOR = "require('./services/telegramAgentes.cjs').registerTelegramAgentes(fastify, { pool, requireAdminBearerToken, monitor: botMonitorApiVps, clara: claraComandosVps });";
const HOOK = `// ${MARK}: peso que o dono põe no Bling vai sozinho para o MdV (e o líquido vazio igual ao bruto)\nrequire('./services/pesoBlingPlantao.cjs').registerPesoPlantao({ pool, getToken: () => getValidBlingAccessTokenForReconcileVps(), monitor: botMonitorApiVps });`;
const MODULES = ['services/kitPesoAuto.cjs', 'services/pesoBlingPlantao.cjs'];

function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  const n = s.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora ${n}x no server.js`);
  if (!s.includes('async function getValidBlingAccessTokenForReconcileVps(')) throw Error(`${MARK}: getValidBlingAccessTokenForReconcileVps não existe`);
  return s.replace(ANCHOR, () => `${ANCHOR}\n${HOOK}`);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'peso-plantao' }); }
module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
