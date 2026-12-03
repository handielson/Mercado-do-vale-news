'use strict';
// shopee-token-keeper-v1 (03/12/2026): tokens da Shopee sem susto.
// - renovação preventiva (~3 h) das lojas MV e Gláucia com trava (uma renovação por loja de cada vez);
//   a renovação reativa (invalid_access_token) passa pela mesma função/trava;
// - vencimentos gravados (access_token, refresh_token, autorização da loja, Partner Key) e mostrados no admin;
// - avisos da Marta no grupo dos marketplaces (30/7/1 dia; refresh 7/1; falha na hora, sem repetir);
// - chat da Shopee desligado: /admin/shopee/chat/* respondem 410 (API sellerchat fechada desde 18/11/2024).
// Uso: node deploy-vps-server-only.cjs --shopee-tokens-only   (ou --shopee-tokens-check para só conferir)
// Patch por âncoras no server.js/vps_server.js/vps_server.cjs DA VPS (o de produção difere do git) + módulo novo.
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'shopee-token-keeper-v1';
const MODULES = ['services/shopeeTokenKeeper.cjs', 'services/agentText.cjs'];

const RAW_HEAD_OLD = "async function refreshShopeeCatalogTokenVps(creds) {\n  if (!creds.refreshToken) throw new Error('Shopee refresh token ausente.');";
const RAW_HEAD_NEW = "async function refreshShopeeCatalogTokenRawVps(creds) {\n  if (!creds.refreshToken) throw new Error('Shopee refresh token ausente.');";
const RAW_TAIL_OLD = '    refreshToken: String(tokenData.refresh_token || creds.refreshToken),\n  };\n}\n';
const RAW_TAIL_NEW = `    refreshToken: String(tokenData.refresh_token || creds.refreshToken),
    expireIn: Number(tokenData.expire_in) || 0,
  };
}

// ${MARK}: toda renovação (reativa e preventiva) passa pelo guardião, com trava por loja.
async function refreshShopeeCatalogTokenVps(creds) {
  return shopeeTokenKeeperVps.refresh(creds, { reason: 'reativa' });
}

const shopeeTokenKeeperVps = require('./services/shopeeTokenKeeper.cjs').createShopeeTokenKeeper({
  pool,
  logger: console,
  rawRefresh: (creds) => refreshShopeeCatalogTokenRawVps(creds),
  getCreds: (connectionId) => getShopeeCatalogCredentialsVps(connectionId || undefined),
  getShopInfo: async (creds) => {
    const result = await shopeeCatalogGetVps('/api/v2/shop/get_shop_info', creds);
    if (!result.ok || result.data?.error) throw new Error(result.data?.message || result.data?.error || \`HTTP \${result.status}\`);
    return result.data;
  },
  notify: (text) => marketplaceSalesGroupVps.notice(text, { agente: 'marta' }),
});
`;

const CALLBACK_ANCHOR = "      return reply.type('text/html; charset=utf-8').code(200).send(`\n        <html><head><title>Shopee Autorizada</title></head>";
const CALLBACK_HOOK = "      // shopee-token-keeper-v1: autorização nova → datas recomeçam\n      await shopeeTokenKeeperVps.recordAuthorization(connection ? connection.id : '', tokenData.expire_in).catch((e) => console.warn(`[shopee-token] autorização: ${e.message}`));\n";

const CHAT_FN_START = 'async function loadMobileShopeeConversationsVps(';
const CHAT_FN_END = 'async function recordMobilePdvSaleVps(';
const CHAT_FN_NEW = '// shopee-token-keeper-v1: chat da Shopee removido; a API de chat do vendedor está fechada para apps de terceiros desde 18/11/2024.\n\n';
const CHAT_ROUTES_START = "fastify.get('/admin/shopee/chat/conversations', { preHandler: requireAdminBearerToken }, async (request, reply) => {";
const CHAT_ROUTES_END = "fastify.get('/api/tiktok-shop/settings',";
const CHAT_ROUTES_NEW = `// ${MARK}: chat da Shopee responde 410; guardião dos tokens (status no admin + renovação preventiva + avisos).
require('./services/shopeeTokenKeeper.cjs').registerShopeeChatGone(fastify, { requireAdminBearerToken });
shopeeTokenKeeperVps.register(fastify, { requireAdminBearerToken });
shopeeTokenKeeperVps.start();
`;

function once(text, needle, label) {
  const n = text.split(needle).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora ${label} (${n})`);
}

function cutBetween(text, start, end, replacement, label) {
  once(text, start, `${label} início`);
  const a = text.indexOf(start);
  const b = text.indexOf(end, a);
  if (b < 0) throw Error(`${MARK}: âncora ${label} fim`);
  const block = text.slice(a, b);
  if (label === 'rotas do chat' && (block.match(/fastify\.(get|post)\(/g) || []).length !== 3) throw Error(`${MARK}: rotas do chat mudaram`);
  return text.slice(0, a) + replacement + text.slice(b);
}

function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  for (const a of ['const marketplaceSalesGroupVps = ', 'async function getShopeeCatalogCredentialsVps(', 'async function shopeeCatalogGetVps(', 'const pool = ']) once(next, a, a.trim());
  once(next, RAW_HEAD_OLD, 'cabeçalho da renovação');
  // o fim da função de renovação tem de vir logo depois do cabeçalho
  const head = next.indexOf(RAW_HEAD_OLD);
  const tail = next.indexOf(RAW_TAIL_OLD, head);
  once(next, RAW_TAIL_OLD, 'fim da renovação');
  if (tail < 0 || tail - head > 2500) throw Error(`${MARK}: fim da renovação fora do lugar`);
  next = next.replace(RAW_HEAD_OLD, () => RAW_HEAD_NEW).replace(RAW_TAIL_OLD, () => RAW_TAIL_NEW);
  once(next, CALLBACK_ANCHOR, 'callback OAuth');
  next = next.replace(CALLBACK_ANCHOR, () => CALLBACK_HOOK + CALLBACK_ANCHOR);
  next = cutBetween(next, CHAT_FN_START, CHAT_FN_END, CHAT_FN_NEW, 'funções do chat');
  next = cutBetween(next, CHAT_ROUTES_START, CHAT_ROUTES_END, CHAT_ROUTES_NEW, 'rotas do chat');
  if (/sellerchat|MobileShopee(Conversations|Messages|Message)Vps/.test(next)) throw Error(`${MARK}: sobrou chamada do chat`);
  return next;
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'shopee-tokens' });
}

module.exports = { patch, deploy, MARK, MODULES };
