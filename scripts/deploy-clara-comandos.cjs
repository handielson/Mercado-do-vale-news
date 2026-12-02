'use strict';
// clara-comandos-v1: 🗂️ Clara dos Comandos (services/claraComandos.cjs + claraComandosServer.cjs) e o desvio de grupos no
// relay da Evolution (services/evolutionWebhookRelay.cjs). Não mexe no n8n.
// Uso: node deploy-vps-server-only.cjs --clara-only   (ou --clara-check para só conferir)
// Depois, e só depois de conferir, ligar a entrada dos grupos na Evolution: node scripts/configure-evolution-groups-clara.cjs --apply
// Patch no server.js: 1) bloco logo depois do registro do monitor do robô; 2) o relay passa a entregar grupos à Clara.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'clara-comandos-v1';
const ANCHOR = "const botMonitorApiVps = require('./services/botMonitorApi.cjs').registerBotMonitorRoutes(fastify, { pool });";
const RELAY_OLD = 'registerEvolutionWebhookRelay(fastify, { targetUrl: EXPECTED_N8N_BOT_WEBHOOK_URL, instanceName: N8N_BOT_EVOLUTION_INSTANCE_NAME, guard: requireSyncKey });';
const RELAY_NEW = `registerEvolutionWebhookRelay(fastify, { targetUrl: EXPECTED_N8N_BOT_WEBHOOK_URL, instanceName: N8N_BOT_EVOLUTION_INSTANCE_NAME, guard: requireSyncKey,
  // ${MARK}: mensagens dos grupos do MdV vão para a Clara (nunca para o n8n)
  onGroupEvent: (body) => claraComandosVps.handleWebhook(body) });`;
const NEEDS = ['sendN8nBotEvolutionTextMessage', 'findN8nBotAdminByIdentity'];

const BLOCK = `
// ${MARK}: 🗂️ Clara dos Comandos — pedidos dos admins nos grupos do MdV (lista fechada: responder cliente, aprovar/recusar
// proposta, pausar/reativar robô por cliente, anotar pedido). Chamadas internas pelas rotas oficiais (chave só na memória).
const claraComandosVps = require('./services/claraComandosServer.cjs').createClaraServer({
  pool, logger: console, monitor: botMonitorApiVps,
  findAdminByIdentity: (identity) => findN8nBotAdminByIdentity(identity),
  sendText: (identity, text) => sendN8nBotEvolutionTextMessage(identity, text),
  call: async (method, url, body) => {
    const r = await fastify.inject({ method, url, payload: body, headers: { 'x-sync-key': process.env.SYNC_SECRET || '', 'x-mdv-client': 'clara-comandos' } });
    let json = null; try { json = r.json(); } catch {}
    return { status: r.statusCode, json };
  },
});
claraComandosVps.register(fastify);`;

function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const a = next.split(ANCHOR).length - 1;
  if (a !== 1) throw Error(`${MARK}: âncora do monitor do robô (${a})`);
  const b = next.split(RELAY_OLD).length - 1;
  if (b !== 1) throw Error(`${MARK}: registro do relay da Evolution (${b})`);
  if (next.indexOf(ANCHOR) > next.indexOf(RELAY_OLD)) throw Error(`${MARK}: o monitor precisa vir antes do relay`);
  for (const fn of NEEDS) if (!new RegExp(`async function ${fn}\\b`).test(next)) throw Error(`${MARK}: função ${fn} não existe no server.js`);
  if (!next.includes("fastify.post('/n8n-bot/client-control/handoff'") || !next.includes("fastify.post('/n8n-bot/client-control/block'"))
    throw Error(`${MARK}: rotas oficiais de handoff/block não achadas`);
  next = next.replace(ANCHOR, () => ANCHOR + BLOCK);
  return next.replace(RELAY_OLD, () => RELAY_NEW);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch,
    moduleFiles: ['services/claraComandos.cjs', 'services/claraComandosServer.cjs', 'services/evolutionWebhookRelay.cjs'],
    backupSlug: 'clara-comandos' });
}

module.exports = { patch, deploy, MARK, ANCHOR, BLOCK, RELAY_OLD, RELAY_NEW };
