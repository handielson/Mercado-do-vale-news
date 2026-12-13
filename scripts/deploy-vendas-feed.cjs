'use strict';
// vendas-feed-v1 (13/12/2026): vendas pagas de todos os canais numa rota só, para o "Repor vendas" da cotação (services/vendasFeed.cjs).
// Uso: node deploy-vps-server-only.cjs --vendas-feed-only   (ou --vendas-feed-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'vendas-feed-v1';
const ANCHOR = '// combos-auto-v1: Cora dos Combos';
const NEEDS = ['botMonitorApiVps', 'async function getBlingProductDetailAuthHeaderVps('];
const MODULES = ['services/vendasFeed.cjs'];
const BLOCO = `// ${MARK}: vendas pagas de todos os canais (loja, site e marketplaces pelo Bling) para o Repor vendas da cotação.
require('./services/vendasFeed.cjs').createVendasFeed({ pool, getAuthHeader: () => getBlingProductDetailAuthHeaderVps({ headers: {} }) }).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da Cora (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'vendas-feed' }); }
module.exports = { patch, deploy, MARK, MODULES };
