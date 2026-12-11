'use strict';
// leitor-pc-v1 (11/12/2026): o celular vira leitor de código do PC (como um leitor USB). Rotas em services/leitorPcServer.cjs,
// registradas logo depois das rotas de finanças da OpenAI (mesma âncora no server.js, vps_server.js e vps_server.cjs).
// Uso: node deploy-vps-server-only.cjs --leitor-pc-only   (ou --leitor-pc-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'leitor-pc-v1';
const ANCHOR = "require('./services/openAiFinanceServer.cjs').registerOpenAiFinanceRoutes(fastify, { pool, requireAdminBearerToken });";
const OLD_LINE = "require('./services/leitorPcServer.cjs').registerLeitorPcRoutes(fastify, { pool, requireAdminBearerToken });";
// leitor-pc-campos-v1: passa o login (getVpsBearerAuthContext) para a etiqueta ir só para as telas do mesmo admin.
const MARK2 = 'leitor-pc-campos-v1';
const NEW_LINE = `require('./services/leitorPcServer.cjs').registerLeitorPcRoutes(fastify, { pool, requireAdminBearerToken, getAuth: getVpsBearerAuthContext }); // ${MARK2}`;
const HOOK = `// ${MARK}: celular lê o código e o programa Leitor MdV do PC digita (como leitor USB)\n${NEW_LINE}`;
const MODULES = ['services/leitorPcServer.cjs'];

function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK2)) return s;
  if (s.includes(MARK)) {
    if (s.split(OLD_LINE).length !== 2) throw Error(`${MARK2}: linha antiga do leitor-pc não encontrada`);
    return s.replace(OLD_LINE, () => NEW_LINE);
  }
  if (!s.includes('async function getVpsBearerAuthContext(')) throw Error(`${MARK2}: getVpsBearerAuthContext não existe`);
  const n = s.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora ${n}x no server.js`);
  return s.replace(ANCHOR, () => `${ANCHOR}\n${HOOK}`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'leitor-pc' });
}

module.exports = { patch, deploy, MARK, MARK2, ANCHOR, OLD_LINE, NEW_LINE, MODULES };
