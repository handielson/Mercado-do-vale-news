'use strict';
// conferencia-celulares-v1 (08/12/2026): rota só de leitura GET /agent/monitor/estoque/celulares-conferencia
// (lista de conferência de celulares/tablets que a Estela imprime toda segunda 08:00 na Epson L395 do servidor de casa).
// Uso: node deploy-vps-server-only.cjs --conferencia-celulares-only   (ou --conferencia-celulares-check para só conferir)
// Sobe também utils/inventoryCategoryReport.mjs (o "Relatório para conferência" do admin: a rota devolve o MESMO HTML), com backup.
// v2 (08/12): o bloco do server.js não muda (mesma função registerConferenciaCelularesRoutes); só sobem o módulo e o util.
// Só ACRESCENTA duas linhas depois do registro das vendas do dia (agent-sales-today-v1); nenhuma rota existente muda.
const fs = require('node:fs');
const path = require('node:path');
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'conferencia-celulares-v1';
const ANCHOR = "require('./services/agentSalesToday.cjs').registerSalesTodayRoutes(fastify, { pool, authorize: botMonitorApiVps.authorize });";
const UTIL = 'utils/inventoryCategoryReport.mjs';

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora das vendas do dia (${n})`);
  return next.replace(ANCHOR, () => `${ANCHOR}
// ${MARK}: lista de conferência de celulares/tablets (JSON ou PDF A4) para a Estela imprimir; só leitura, IMEI só os 6 últimos.
require('./services/conferenciaCelulares.cjs').registerConferenciaCelularesRoutes(fastify, { pool, authorize: botMonitorApiVps.authorize });`);
}

async function deploy(ctx) {
  const { appDir, exec, read, write, root, checkOnly } = ctx;
  const local = fs.readFileSync(path.join(root, UTIL), 'utf8');
  const remoto = `${appDir}/${UTIL}`;
  const existe = (await exec(`if [ -f ${remoto} ]; then printf yes; fi`)).trim() === 'yes';
  const atual = existe ? await read(remoto) : null;
  if (checkOnly) console.log(JSON.stringify({ checkOnly: true, file: UTIL, changed: atual !== local }));
  else if (atual !== local) {
    if (existe) await exec(`cp -p ${remoto} ${remoto}.antes-${MARK}-${Date.now()}`);
    await write(`${remoto}.next.mjs`, local);
    await exec(`node --check ${remoto}.next.mjs && mv ${remoto}.next.mjs ${remoto}`);
    if (await read(remoto) !== local) throw Error(`${MARK}: ${UTIL} não confere depois de subir`);
    console.log(`${UTIL} atualizado`);
  }
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: ['services/conferenciaCelulares.cjs'], backupSlug: 'conferencia-celulares' });
}

module.exports = { patch, deploy, MARK, ANCHOR, UTIL };
