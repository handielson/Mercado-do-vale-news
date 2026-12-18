'use strict';
// catalog-bot-list-v1 (18/12/2026): "Enviar ao cliente pelo bot" do site pede a lista ao robô (services/catalogBotList.cjs).
// Uso: node deploy-vps-server-only.cjs --catalog-bot-list-only   (ou --catalog-bot-list-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'catalog-bot-list-v1';
const ANCHOR = '// combos-auto-v1: Cora dos Combos';
const NEEDS = ['function normalizeN8nBotClientIdentity(', 'requireAdminBearerToken'];
const MODULES = ['services/catalogBotList.cjs'];
const BLOCO = `// ${MARK}: "Enviar ao cliente pelo bot" (Compartilhar Categoria) pede a lista ao robô do n8n (mesmo "📱 Orçamento" do WhatsApp).
require('./services/catalogBotList.cjs').createCatalogBotList({ pool, identidade: normalizeN8nBotClientIdentity }).register(fastify, { guard: { preHandler: requireAdminBearerToken } });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da Cora (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'catalog-bot-list' }); }
module.exports = { patch, deploy, MARK, MODULES };
