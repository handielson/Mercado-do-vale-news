'use strict';
// admin-notificacoes-v1 (10/12/2026): sino de notificações do admin (services/adminNotifications.cjs).
// Uso: node deploy-vps-server-only.cjs --admin-notificacoes-only   (ou --admin-notificacoes-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'admin-notificacoes-v1';
const ANCHOR = '// combos-auto-v1: Cora dos Combos';
const NEEDS = ['const botMonitorApiVps = ', 'async function requireAdminBearerToken('];
const MODULES = ['services/adminNotifications.cjs'];
const BLOCO = `// ${MARK}: avisos dos agentes (📥 Precisa de você / 📊 Resultados) também vão para o sino do admin.
require('./services/adminNotifications.cjs').createAdminNotifications({ pool }).install(fastify, { botMonitorApi: botMonitorApiVps, requireAdmin: requireAdminBearerToken });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da Cora (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'admin-notificacoes' }); }
module.exports = { patch, deploy, MARK, MODULES };
