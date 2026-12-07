'use strict';
// vitor-verificacao-v1 + bling-kit-composition-v1 (07/12/2026): a Estela lê a composição do kit no Bling (só GET) e passa os avisos
// de venda com problema pelo 🕵️ Vítor da Verificação (painel do servidor de casa) antes do WhatsApp; rotas de prova só leitura para o Vítor.
// Uso: node deploy-vps-server-only.cjs --vitor-only   (ou --vitor-check)
// O server.js de produção é diferente do git: patch por âncora (as duas precisam existir uma vez só), backup e md5 pelo deploy padrão.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'vitor-verificacao-v1';
const ANCORA_ESTELA = "const stockAuditorVps = require('./services/stockAuditServer.cjs').createStockAuditor({\n  pool, logger: console,\n";
const ANCORA_ROTAS = "require('./services/agentsDailyReport.cjs').registerAgentsReportRoutes(fastify, { pool, authorize: botMonitorApiVps.authorize,\n  getEstela: () => { try { return stockAuditorVps; } catch { return null; } } });";

const BLOCO_ESTELA = `  // ${MARK} + bling-kit-composition-v1: leitura do Bling SÓ por GET (composição do kit, pedido e NF-e; a Estela ainda filtra os caminhos)
  // e o Vítor da Verificação antes do WhatsApp (painel fora = o aviso sai direto).
  blingGet: async (caminho) => {
    const token = await getValidBlingAccessTokenForReconcileVps();
    const r = await fetch(\`https://api.bling.com.br/Api/v3\${caminho}\`, { method: 'GET', headers: { Authorization: \`Bearer \${token}\`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(\`Bling respondeu \${r.status}\`);
    return r.json();
  },
  vitor: require('./services/vitorGate.cjs').createVitorGate({ logger: console }),
`;
const BLOCO_ROTAS = `
// ${MARK}: provas só leitura para o Vítor da Verificação (painel do servidor de casa), mesma chave do monitor.
stockAuditorVps.registerMonitor(fastify, { authorize: botMonitorApiVps.authorize });`;

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  for (const [nome, a] of [['Estela', ANCORA_ESTELA], ['rotas do relatório', ANCORA_ROTAS]]) {
    const n = next.split(a).length - 1;
    if (n !== 1) throw Error(`${MARK}: âncora ${nome} (${n})`);
  }
  if (!/function getValidBlingAccessTokenForReconcileVps\b/.test(next)) throw Error(`${MARK}: função getValidBlingAccessTokenForReconcileVps não existe no server.js`);
  if (next.indexOf(ANCORA_ROTAS) < next.indexOf('const botMonitorApiVps')) throw Error(`${MARK}: rotas antes do botMonitorApiVps`);
  return next.replace(ANCORA_ESTELA, () => ANCORA_ESTELA + BLOCO_ESTELA).replace(ANCORA_ROTAS, () => ANCORA_ROTAS + BLOCO_ROTAS);
}

const MODULES = ['services/stockAuditCore.cjs', 'services/stockAuditServer.cjs', 'services/vitorGate.cjs', 'services/agentText.cjs'];

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch,
    moduleFiles: MODULES,
    backupSlug: 'vitor-verificacao' });
}

module.exports = { patch, deploy, MODULES, MARK, ANCORA_ESTELA, ANCORA_ROTAS };
