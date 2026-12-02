'use strict';
// stock-proposals-v1: propostas de correção da Estela e do Miguel para a aba Aprovar do painel do servidor de casa, e a rota
// de APLICAR (só com aprovação registrada do dono; lista fechada de ações; idempotente; histórico com antes/depois).
// Uso: node deploy-vps-server-only.cjs --stock-proposals-only   (ou --stock-proposals-check para só conferir)
// Só ACRESCENTA um bloco logo depois do registro das rotas do monitor do robô; nenhuma rota existente muda.
// Precisa da Estela (stock-auditor-v1) no server.js. O Miguel (marketplace-stock-check-v1) é opcional: sem ele, só a Estela.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'stock-proposals-v1';
const ANCHOR = "const botMonitorApiVps = require('./services/botMonitorApi.cjs').registerBotMonitorRoutes(fastify, { pool });";
const NEEDS = ['syncMarketplaceStockAfterLocalMutationVps', 'getPhoneBlingStockSyncVps', 'syncProductStock', 'getDefaultStockCompanyId', 'getBlingProductDetailAuthHeaderVps'];

const BLOCK = `
// ${MARK}: propostas de correção de estoque (Estela e Miguel) para a aba Aprovar do painel do servidor de casa.
// Aplicar só com aprovação registrada (quem e quando) + chave do monitor; cada ação vai pela rota oficial do próprio MdV.
const stockProposalsVps = require('./services/stockProposalsServer.cjs').createStockProposals({
  pool, logger: console, authorize: botMonitorApiVps.authorize,
  isLocked: async () => Boolean((await botMonitorApiVps.trava.estado())?.travado),
  getEstela: () => { try { return stockAuditorVps; } catch { return null; } },
  getMiguel: () => { try { return marketplaceStockCheckVps; } catch { return null; } },
  getPhoneSync: () => getPhoneBlingStockSyncVps(),
  resync: (ids, motivo) => syncMarketplaceStockAfterLocalMutationVps(ids, motivo),
  writeOffs: require('./services/stockWriteOffs.cjs').createStockWriteOffs({
    pool, getBlingAuthHeader: () => getBlingProductDetailAuthHeaderVps({ headers: {} }), syncProductStock,
    syncMarketplaceStock: syncMarketplaceStockAfterLocalMutationVps, getDefaultCompanyId: getDefaultStockCompanyId,
    notifyPhoneStatusChange: (ids, reason) => getPhoneBlingStockSyncVps()?.enqueue?.(ids, reason),
  }),
  // Mesmas rotas que o PDV usa (sem atalho): chamada interna, a chave fica só na memória do processo.
  call: async (method, url, body) => {
    const r = await fastify.inject({ method, url, payload: body, headers: { 'x-sync-key': process.env.SYNC_SECRET || '', 'x-mdv-client': 'agente-propostas' } });
    let json = null; try { json = r.json(); } catch {}
    return { status: r.statusCode, json, text: String(r.body || '').slice(0, 300) };
  },
  notify: {
    estela: (text) => (typeof stockAuditorVps?.notice === 'function' ? stockAuditorVps.notice(text) : null),
    miguel: (text) => marketplaceSalesGroupVps.notice(text, { agente: 'miguel' }),
  },
});
stockProposalsVps.register(fastify);`;

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do monitor do robô (${n})`);
  if (!next.includes('const stockAuditorVps =')) throw Error(`${MARK}: a Estela (stock-auditor-v1) não está no server.js`);
  if (!next.includes('const marketplaceSalesGroupVps =')) throw Error(`${MARK}: grupo de marketplaces não existe no server.js`);
  if (next.indexOf('const stockAuditorVps =') > next.indexOf(ANCHOR)) throw Error(`${MARK}: a Estela precisa vir antes do monitor`);
  for (const fn of NEEDS) if (!new RegExp(`function ${fn}\\b`).test(next)) throw Error(`${MARK}: função ${fn} não existe no server.js`);
  if (!/fastify\.(all|get|post)\('\/api\/bling'/.test(next) || !next.includes("fastify.post('/stock-locations/sale-restores'") || !next.includes("fastify.put('/units/:id'"))
    throw Error(`${MARK}: rota oficial do PDV não achada (api/bling, sale-restores ou units)`);
  return next.replace(ANCHOR, () => ANCHOR + BLOCK);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch,
    moduleFiles: ['services/stockProposalsCore.cjs', 'services/stockProposalsServer.cjs', 'services/stockAuditServer.cjs'],
    backupSlug: 'stock-proposals' });
}

module.exports = { patch, deploy, MARK, ANCHOR, BLOCK };
