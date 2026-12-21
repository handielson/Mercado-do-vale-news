'use strict';
// status-agente-v1 (21/12/2026): Status do WhatsApp postado pelo agente do CCE (services/whatsappStatusAgent.cjs).
// Uso: node deploy-vps-server-only.cjs --status-agente-only   (ou --status-agente-check)
// Liga de verdade só com STORY_WHATSAPP_VIA=agente no .env da API.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'status-agente-v1';
const ANCHOR = '// combos-auto-v1: Cora dos Combos';
const ENVIO_ANTIGO = 'sendWhatsAppStoryMedia: sendWhatsAppStandaloneStoryMediaVps,';
const ENVIO_NOVO = `sendWhatsAppStoryMedia: (args) => require('./services/whatsappStatusAgent.cjs').escolherEnvio(require('./services/whatsappStatusAgent.cjs').statusAgentDe(pool), sendWhatsAppStandaloneStoryMediaVps)(args), // ${MARK}`;
const MODULES = ['services/whatsappStatusAgent.cjs'];
const BLOCO = `// ${MARK}: fila do Status do WhatsApp para o agente do servidor de casa (celular POCO no USB do CCE).
require('./services/whatsappStatusAgent.cjs').statusAgentDe(pool).register(fastify);
`;
function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da Cora (${n})`);
  const e = next.split(ENVIO_ANTIGO).length - 1;
  if (e !== 1) throw Error(`${MARK}: linha do envio do Story (${e})`);
  next = next.replace(ENVIO_ANTIGO, () => ENVIO_NOVO);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'status-agente' }); }
module.exports = { patch, deploy, MARK, MODULES, ENVIO_ANTIGO, ENVIO_NOVO };
