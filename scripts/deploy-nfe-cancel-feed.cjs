'use strict';
// nfe-cancel-feed-v1 (10/12/2026): leitura das NF-e cujo pedido foi cancelado, para o agente de cancelamento do painel (services/nfeCancelFeed.cjs).
// Uso: node deploy-vps-server-only.cjs --nfe-cancel-feed-only   (ou --nfe-cancel-feed-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'nfe-cancel-feed-v1';
const ANCHOR = '// combos-auto-v1: Cora dos Combos';
const NEEDS = ['botMonitorApiVps', 'async function getBlingProductDetailAuthHeaderVps('];
const MODULES = ['services/nfeCancelFeed.cjs'];
const BLOCO = `// ${MARK}: NF-e autorizada com pedido cancelado no Bling (o painel cancela pelo site do Bling).
require('./services/nfeCancelFeed.cjs').createNfeCancelFeed({ getAuthHeader: () => getBlingProductDetailAuthHeaderVps({ headers: {} }) }).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da Cora (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'nfe-cancel-feed' }); }
module.exports = { patch, deploy, MARK, MODULES };
