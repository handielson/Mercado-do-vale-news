'use strict';
// ean-bling-v1 (18/12/2026): "Conferir EAN no Bling" na etiqueta (services/eanBling.cjs).
// Uso: node deploy-vps-server-only.cjs --ean-bling-only   (ou --ean-bling-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'ean-bling-v1';
const ANCHOR = '// combos-auto-v1: Cora dos Combos';
const NEEDS = ['async function getBlingProductDetailAuthHeaderVps(', 'async function readBlingProxyResponse(', 'requireAdminBearerToken'];
const MODULES = ['services/eanBling.cjs'];
const BLOCO = `// ${MARK}: "Conferir EAN no Bling" na tela de etiqueta; o dono troca o EAN do MdV pelo do Bling (o antigo vira alternativo).
require('./services/eanBling.cjs').createEanBling({ pool, logger: console, bling: {
  get: async (path) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };
    return readBlingProxyResponse(await fetch(\`https://api.bling.com.br/Api/v3/\${path}\`, { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })); },
} }).register(fastify, { guard: { preHandler: requireAdminBearerToken } });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da Cora (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'ean-bling' }); }
module.exports = { patch, deploy, MARK, MODULES };
