'use strict';
// telegram-agentes-v1 (11/12/2026): avisos dos grupos 📥 Precisa de você e 📊 Resultados também no bot do Telegram, com botões.
// Módulo services/telegramAgentes.cjs registrado logo depois da Clara (precisa do botMonitorApiVps e do claraComandosVps).
// Uso: node deploy-vps-server-only.cjs --telegram-agentes-only   (ou --telegram-agentes-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'telegram-agentes-v1';
const ANCHOR = 'claraComandosVps.register(fastify);';
const HOOK = `// ${MARK}: avisos dos agentes no Telegram com botões (aprovar/recusar/opção sem escrever)\nrequire('./services/telegramAgentes.cjs').registerTelegramAgentes(fastify, { pool, requireAdminBearerToken, monitor: botMonitorApiVps, clara: claraComandosVps });`;
const MODULES = ['services/telegramAgentes.cjs', 'services/botMonitorApi.cjs', 'services/marketplaceSalesGroup.cjs', 'services/claraComandosServer.cjs']; // telegram-sem-grupo-v1: + Clara; telegram-pendencias-v1: + numerarMensagem

function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  const n = s.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora ${n}x no server.js`);
  if (!s.includes('async function requireAdminBearerToken(')) throw Error(`${MARK}: requireAdminBearerToken não existe`);
  if (!s.includes('const botMonitorApiVps = ')) throw Error(`${MARK}: botMonitorApiVps não existe`);
  return s.replace(ANCHOR, () => `${ANCHOR}\n${HOOK}`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'telegram-agentes' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
