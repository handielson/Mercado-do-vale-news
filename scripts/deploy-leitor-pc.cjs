'use strict';
// leitor-pc-v1 (11/12/2026): o celular vira leitor de código do PC (como um leitor USB). Rotas em services/leitorPcServer.cjs,
// registradas logo depois das rotas de finanças da OpenAI (mesma âncora no server.js, vps_server.js e vps_server.cjs).
// Uso: node deploy-vps-server-only.cjs --leitor-pc-only   (ou --leitor-pc-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'leitor-pc-v1';
const ANCHOR = "require('./services/openAiFinanceServer.cjs').registerOpenAiFinanceRoutes(fastify, { pool, requireAdminBearerToken });";
const HOOK = `// ${MARK}: celular lê o código e o programa Leitor MdV do PC digita (como leitor USB)\nrequire('./services/leitorPcServer.cjs').registerLeitorPcRoutes(fastify, { pool, requireAdminBearerToken });`;
const MODULES = ['services/leitorPcServer.cjs'];

function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  const n = s.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora ${n}x no server.js`);
  return s.replace(ANCHOR, () => `${ANCHOR}\n${HOOK}`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'leitor-pc' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
