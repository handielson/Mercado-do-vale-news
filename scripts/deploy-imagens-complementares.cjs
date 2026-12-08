'use strict';
// imagens-complementares-v1 (08/12/2026): imagens que complementam as fotos dos anúncios do ML (Tipo C, V8, Lightning, USB-A e novas).
// Rotas /admin/imagens-complementares* (admin) + GET /agent/monitor/imagens-complementares (chave do monitor, para o painel do CCE).
// Leva junto services/insumosEnvio.cjs (insumos-nome-v1: nome editável, sem vazio e sem repetido).
// Uso: node deploy-vps-server-only.cjs --imagens-complementares-only   (ou --imagens-complementares-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'imagens-complementares-v1';
const ANCHOR = 'insumosEnvioVps.start();';
const NEEDS = ['async function requireAdminBearerToken', 'async function getVpsBearerAuthContext', 'const UPLOADS_DIR', 'botMonitorApiVps'];
const MODULES = ['services/imagensComplementares.cjs', 'services/insumosEnvio.cjs'];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora dos insumos (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => `${ANCHOR}
// ${MARK}: imagens complementares dos anúncios do ML (fonte única). Guardadas em uploads/complementares (mesmo lugar das fotos de produto).
{ let sharpImgCompl = null; try { sharpImgCompl = require('sharp'); } catch { sharpImgCompl = null; }
  require('./services/imagensComplementares.cjs').createImagensComplementares({ pool, sharp: sharpImgCompl, uploadsDir: UPLOADS_DIR, logger: console })
    .register(fastify, { requireAdminBearerToken, getAuth: getVpsBearerAuthContext, authorizeMonitor: (h) => botMonitorApiVps.authorize(h) }); }`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'imagens-complementares' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
