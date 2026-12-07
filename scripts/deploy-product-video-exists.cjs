'use strict';
// product-video-exists-v1 (07/12/2026, pedido do dono): rota GET /check-video-url (HEAD com cache no CDN de vídeos)
// para o site só mostrar o botão "VÍDEO" quando o arquivo existe.
// Uso: node deploy-vps-server-only.cjs --product-video-exists-only   (ou --product-video-exists-check)
// O server.js de produção é diferente do git: patch por âncora (contagem exata), backup e md5 pelo deploy padrão.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'product-video-exists-v1';

const ANCORAS = [
  ['rota pública (sem login)',
    "    pathname === '/check-video' ||\n",
    "    pathname === '/check-video' ||\n    pathname === '/check-video-url' || // " + MARK + "\n", 1],
  ['registro da rota antes do /check-video',
    "fastify.get('/check-video', { config: { rateLimit: { max: 180, timeWindow: '1 minute' } } }, async (req, reply) => {\n",
    "require('./services/videoUrlCheck.cjs').registerVideoUrlCheck(fastify); // " + MARK + ": botão VÍDEO só com arquivo\n"
    + "fastify.get('/check-video', { config: { rateLimit: { max: 180, timeWindow: '1 minute' } } }, async (req, reply) => {\n", 1],
];

function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  for (const [nome, ancora, , esperado] of ANCORAS) {
    const n = next.split(ancora).length - 1;
    if (n !== esperado) throw Error(`${MARK}: âncora ${nome} (${n}, esperado ${esperado})`);
  }
  for (const [, ancora, novo] of ANCORAS) next = next.split(ancora).join(novo);
  return next;
}

const MODULES = ['services/videoUrlCheck.cjs'];

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'product-video-exists' });
}

module.exports = { patch, deploy, MODULES, MARK, ANCORAS };
