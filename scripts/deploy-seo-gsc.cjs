'use strict';
// seo-gsc-v1 (10/12/2026): rota do Search Console para o painel (services/seoSearchConsole.cjs), chave do monitor.
// Uso: node deploy-vps-server-only.cjs --seo-gsc-only   (ou --seo-gsc-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'seo-gsc-v1';
const ANCHOR = '// combos-auto-v1: Cora dos Combos';
const NEEDS = ['botMonitorApiVps'];
const MODULES = ['services/seoSearchConsole.cjs'];
const BLOCO = `// ${MARK}: Search Console do MdV para o painel (Ramon do Ranking), conta de serviço só leitura.
require('./services/seoSearchConsole.cjs').createSeoGsc({}).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da Cora (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'seo-gsc' }); }
module.exports = { patch, deploy, MARK, MODULES };
