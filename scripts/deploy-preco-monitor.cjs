'use strict';
// preco-monitor-v1 (19/12/2026): acompanhamento de preços (services/precoMonitor.cjs).
// Uso: node deploy-vps-server-only.cjs --preco-monitor-only   (ou --preco-monitor-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'preco-monitor-v1';
const ANCHOR = '// combos-auto-v1: Cora dos Combos';
const NEEDS = ['requireAdminBearerToken', 'getVpsBearerAuthContext'];
const MODULES = ['services/precoMonitor.cjs'];
const BLOCO = `// ${MARK}: acompanhamento de preços (Admin > Acompanhamento de preços); quem confere é o agente 💲 do servidor de casa.
require('./services/precoMonitor.cjs').createPrecoMonitor({ pool, logger: console,
  mlRequest: (path) => require('./services/mercadoLivreServer.cjs').mlRequest(pool, path),
}).register(fastify, { requireAdminBearerToken, getAuth: getVpsBearerAuthContext });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da Cora (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'preco-monitor' }); }
module.exports = { patch, deploy, MARK, MODULES };
