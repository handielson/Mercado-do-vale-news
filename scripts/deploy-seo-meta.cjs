'use strict';
// seo-meta-v1 (10/12/2026): rotas da equipe de SEO do painel (services/seoMeta.cjs): ler produto e gravar meta_title/meta_description.
// Uso: node deploy-vps-server-only.cjs --seo-meta-only   (ou --seo-meta-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'seo-meta-v1';
const ANCHOR = '// combos-auto-v1: Cora dos Combos';
const NEEDS = ['botMonitorApiVps', 'pool'];
const MODULES = ['services/seoMeta.cjs'];
const BLOCO = `// ${MARK}: equipe de SEO do painel (título e descrição do Google; backup do antes em backups/seo-meta-*.json).
require('./services/seoMeta.cjs').createSeoMeta({ pool, backupsDir: __dirname + '/backups' }).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da Cora (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'seo-meta' }); }
module.exports = { patch, deploy, MARK, MODULES };
