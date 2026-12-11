'use strict';
// aniversario-resposta-v1 (11/12/2026): "obrigado" depois dos parabéns de aniversário tem resposta própria (uma vez) e não vai ao robô.
// Liga o gancho onDirectMessage no relay da Evolution (server.js, vps_server.js e vps_server.cjs) e sobe os 2 módulos.
// Uso: node deploy-vps-server-only.cjs --aniversario-resposta-only   (ou --aniversario-resposta-check)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'aniversario-resposta-v1';
const ANCHOR = '  onGroupEvent: (body) => claraComandosVps.handleWebhook(body) });';
const NOVO = `  onGroupEvent: (body) => claraComandosVps.handleWebhook(body),\n  // ${MARK}: "obrigado" depois dos parabéns de aniversário: resposta própria uma vez, sem ir ao robô\n  onDirectMessage: (body) => require('./services/aniversarioResposta.cjs').padrao({ pool }).tratar(body) });`;
const MODULES = ['services/evolutionWebhookRelay.cjs', 'services/aniversarioResposta.cjs'];

function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  const n = s.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora ${n}x`);
  return s.replace(ANCHOR, () => NOVO);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'aniversario-resposta' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
