'use strict';
// shopee-token-keeper-v1 (03/12/2026): renovação com trava, vencimentos, avisos 30/7/1 sem repetição e chat da Shopee em 410.
// Nada aqui fala com a Shopee: rawRefresh/getShopInfo/notify são falsos e o banco é um MySQL de mentira em memória.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const keeperLib = require('../services/shopeeTokenKeeper.cjs');
const { emendadas } = require('../services/agentText.cjs');

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T0 = Date.parse('2026-12-03T12:00:00Z');
const root = path.join(__dirname, '..');

/** MySQL de mentira: só as consultas que o guardião usa. */
function fakePool({ shops = { primary: true, glaucia: true }, lockBusy = false } = {}) {
  const status = new Map();
  const alerts = new Set();
  const locks = new Set();
  const db = {
    access: { primary: 'at-mv-0', glaucia: 'at-g-0' },
    refresh: { primary: 'rt-mv-0', glaucia: 'rt-g-0' },
  };
  const log = [];
  async function query(sql, params = []) {
    const s = String(sql).replace(/\s+/g, ' ').trim();
    log.push(s);
    if (s.startsWith('CREATE TABLE')) return [[]];
    if (s.startsWith('SELECT * FROM shopee_token_status WHERE shop_key')) return [status.has(params[0]) ? [{ ...status.get(params[0]) }] : []];
    if (s.startsWith('SELECT * FROM shopee_token_status ORDER BY')) return [[...status.values()].map((r) => ({ ...r }))];
    if (s.startsWith('INSERT INTO shopee_token_status')) {
      const cols = s.match(/\(shop_key, ([^)]*)\)/)[1].split(', ');
      const [key, ...vals] = params;
      const row = status.get(key) || { shop_key: key };
      cols.forEach((c, i) => { row[c] = vals[i]; });
      if ('last_refresh_ok' in row && row.last_refresh_ok != null) row.last_refresh_ok = Number(row.last_refresh_ok);
      status.set(key, row);
      return [{}];
    }
    if (s.startsWith('INSERT IGNORE INTO shopee_token_status')) { if (!status.has(params[0])) status.set(params[0], { shop_key: params[0], label: params[1], partner_key_expires_ms: params[2] }); return [{}]; }
    if (s.startsWith('SELECT 1 FROM shopee_token_alerts')) return [alerts.has(params[0]) ? [{ 1: 1 }] : []];
    if (s.startsWith('INSERT IGNORE INTO shopee_token_alerts')) { alerts.add(params[0]); return [{}]; }
    if (s.startsWith('SELECT ref FROM shopee_token_alerts WHERE ref LIKE')) { const p = params[0].replace('%', ''); return [[...alerts].filter((r) => r.startsWith(p)).map((ref) => ({ ref }))]; }
    if (s.startsWith('DELETE FROM shopee_token_alerts WHERE ref LIKE')) { const p = params[0].replace('%', ''); for (const r of [...alerts]) if (r.startsWith(p)) alerts.delete(r); return [{}]; }
    if (s.startsWith('SELECT display_name FROM shopee_shop_connections')) return [[{ display_name: 'Shopee - Gláucia Míria' }]];
    if (s.startsWith('SELECT shopee_shop_id FROM company_settings')) return [shops.primary ? [{ shopee_shop_id: '1' }] : []];
    if (s.startsWith('SELECT id, display_name FROM shopee_shop_connections')) return [shops.glaucia ? [{ id: 'glaucia', display_name: 'Shopee - Gláucia Míria' }] : []];
    throw new Error(`SQL não previsto no teste: ${s.slice(0, 80)}`);
  }
  async function getConnection() {
    return {
      async query(sql, params) {
        if (/GET_LOCK/.test(sql)) {
          if (lockBusy || locks.has(params[0])) return [[{ acquired: 0 }]];
          locks.add(params[0]); return [[{ acquired: 1 }]];
        }
        if (/RELEASE_LOCK/.test(sql)) { locks.delete(params[0]); return [[{}]]; }
        return query(sql, params);
      },
      release() {},
    };
  }
  return { query, getConnection, status, alerts, db, log, locks };
}

function setup(opts = {}) {
  const pool = fakePool(opts);
  let t = opts.now ?? T0;
  const sent = [];
  const calls = [];
  const getCreds = async (connectionId) => {
    const key = connectionId || 'primary';
    return { connectionId: connectionId || '', partnerId: '1', partnerKey: 'pk', shopId: '9', accessToken: pool.db.access[key], refreshToken: pool.db.refresh[key] };
  };
  let failWith = null;
  const rawRefresh = async (creds) => {
    const key = creds.connectionId || 'primary';
    calls.push({ key, refreshToken: creds.refreshToken });
    await new Promise((r) => setTimeout(r, 15));
    if (failWith) throw new Error(failWith);
    const n = calls.length;
    pool.db.access[key] = `at-${key}-${n}`;
    pool.db.refresh[key] = `rt-${key}-${n}`;
    return { ...creds, accessToken: pool.db.access[key], refreshToken: pool.db.refresh[key], expireIn: 14400 };
  };
  const keeper = keeperLib.createShopeeTokenKeeper({
    pool, rawRefresh, getCreds,
    getShopInfo: opts.getShopInfo ?? (async () => ({ auth_time: Math.floor(Date.parse('2026-07-01T00:00:00Z') / 1000), expire_time: Math.floor(Date.parse('2027-07-01T00:00:00Z') / 1000) })),
    notify: async (text) => { sent.push(text); return true; },
    now: () => t, logger: { info() {}, warn() {} },
  });
  return { keeper, pool, sent, calls, getCreds, setNow: (v) => { t = v; }, fail: (m) => { failWith = m; } };
}

test('trava: renovações ao mesmo tempo da mesma loja usam um refresh_token só uma vez', async () => {
  const { keeper, calls, getCreds, pool } = setup();
  const creds = await getCreds('');
  const results = await Promise.all([
    keeper.refresh(creds, { reason: 'reativa' }),
    keeper.refresh(creds, { reason: 'reativa' }),
    keeper.refresh({ ...creds }, { reason: 'preventiva' }),
  ]);
  assert.equal(calls.length, 1, 'só uma chamada à Shopee');
  assert.equal(calls[0].refreshToken, 'rt-mv-0');
  assert.ok(results.every((r) => r.accessToken === pool.db.access.primary));
  assert.equal(results[0].expireIn, undefined, 'expireIn não vaza para as credenciais');
  assert.equal(pool.locks.size, 0, 'trava do banco liberada');
});

test('trava: reativa com token velho depois de outra renovação reaproveita o novo (não gasta o refresh_token de novo)', async () => {
  const { keeper, calls, getCreds } = setup();
  const old = await getCreds('');
  await keeper.refresh(old, { reason: 'preventiva' });
  const again = await keeper.refresh(old, { reason: 'reativa' });
  assert.equal(calls.length, 1);
  assert.equal(again.accessToken, 'at-primary-1');
});

test('trava: lojas diferentes renovam em paralelo, cada uma com o seu refresh_token', async () => {
  const { keeper, calls, getCreds } = setup();
  await Promise.all([keeper.refresh(await getCreds(''), {}), keeper.refresh(await getCreds('glaucia'), {})]);
  assert.deepEqual(calls.map((c) => c.key).sort(), ['glaucia', 'primary']);
});

test('trava do banco ocupada (outro processo): não chama a Shopee', async () => {
  const { keeper, calls, getCreds } = setup({ lockBusy: true });
  await assert.rejects(keeper.refresh(await getCreds(''), {}), /Outra renovação/);
  assert.equal(calls.length, 0);
});

test('vencimentos: access_token pelo expire_in, refresh_token +30 d, loja pelo get_shop_info, Partner Key do Console', async () => {
  const e = keeperLib.expiriesFromRefresh(T0, 14400);
  assert.equal(e.access_token_expires_ms, T0 + 4 * HOUR);
  assert.equal(e.refresh_token_expires_ms, T0 + 30 * DAY);
  assert.equal(keeperLib.expiriesFromRefresh(T0, 0).access_token_expires_ms, T0 + 4 * HOUR, 'sem expire_in assume 4 h');
  assert.deepEqual(keeperLib.expiriesFromShopInfo({ auth_time: 100, expire_time: 200 }), { shop_auth_ms: 100_000, shop_expire_ms: 200_000 });
  assert.equal(keeperLib.DEFAULT_PARTNER_KEY_EXPIRES_MS, Date.parse('2027-03-17T15:59:00Z'), 'Console: 17/03/2027 12:59 -03:00');
  assert.equal(keeperLib.parsePartnerKeyExpiry('2027-03-17T12:59'), Date.parse('2027-03-17T15:59:00Z'));
  assert.equal(keeperLib.parsePartnerKeyExpiry('2027-03-17'), Date.parse('2027-03-18T02:59:00Z'));

  const { keeper } = setup();
  await keeper.tick();
  const st = await keeper.publicStatus();
  const mv = st.shops.find((s) => s.key === 'primary');
  assert.equal(mv.label, 'Shopee MV');
  assert.equal(mv.access_token_expires_at, new Date(T0 + 4 * HOUR).toISOString());
  assert.equal(mv.refresh_token_expires_at, new Date(T0 + 30 * DAY).toISOString());
  assert.equal(mv.shop_expire_time, '2027-07-01T00:00:00.000Z');
  assert.equal(mv.last_refresh_ok, true);
  assert.ok(st.shops.find((s) => s.key === 'glaucia'));
  assert.equal(JSON.stringify(st).includes('at-'), false, 'status não expõe token');
  assert.equal(JSON.stringify(st).includes('rt-'), false, 'status não expõe refresh token');

  assert.equal(st.partner_key.shopee_partner_key_expires_at, '2027-03-17T15:59:00.000Z', 'já vem pré-preenchido com o vencimento do Console');
  assert.equal(st.partner_key.days_left, Math.floor((Date.parse('2027-03-17T15:59:00Z') - T0) / DAY));
  const after = await keeper.setPartnerKeyExpiresAt('2027-09-13T10:00');
  assert.equal(after.partner_key.shopee_partner_key_expires_at, '2027-09-13T13:00:00.000Z');
  await assert.rejects(keeper.setPartnerKeyExpiresAt('2099-01-01'), /fora do esperado/);
  await assert.rejects(keeper.setPartnerKeyExpiresAt('xx'), /inválida/);
  await assert.rejects(keeper.setPartnerKeyExpiresAt(''), /Informe/);
});

test('preventiva: a cada ~3 h (não renova de novo antes), e renova quando o access_token está para vencer', async () => {
  const s = setup();
  await s.keeper.tick();
  assert.equal(s.calls.length, 2, 'MV e Gláucia');
  s.setNow(T0 + 2 * HOUR); await s.keeper.tick();
  assert.equal(s.calls.length, 2, 'com 2 h não renova');
  s.setNow(T0 + 3 * HOUR); await s.keeper.tick();
  assert.equal(s.calls.length, 4, 'com 3 h renova as duas');
});

test('avisos: faixas 30/7/1 da autorização e da Partner Key; refresh_token só 7/1', () => {
  const at = (d) => T0 + d * DAY;
  assert.equal(keeperLib.alertStep(at(31), T0, [30, 7, 1]), null);
  assert.equal(keeperLib.alertStep(at(29.5), T0, [30, 7, 1]), 30);
  assert.equal(keeperLib.alertStep(at(6), T0, [30, 7, 1]), 7);
  assert.equal(keeperLib.alertStep(at(0.5), T0, [30, 7, 1]), 1);
  assert.equal(keeperLib.alertStep(at(-1), T0, [30, 7, 1]), 0);
  assert.equal(keeperLib.alertStep(at(20), T0, keeperLib.REFRESH_TOKEN_DAYS), null, 'refresh_token não avisa com 20 dias');
  assert.equal(keeperLib.alertStep(at(5), T0, keeperLib.REFRESH_TOKEN_DAYS), 7);
});

test('avisos 30/7/1 saem uma vez cada (sem repetir), uma ideia por linha', async () => {
  const exp = T0 + 29.5 * DAY;
  const s = setup({ getShopInfo: async () => ({ auth_time: 1, expire_time: Math.floor(exp / 1000) }) });
  await s.keeper.tick();
  const auth30 = s.sent.filter((m) => /autorização da loja vence em 30 dias/.test(m));
  assert.equal(auth30.length, 2, 'MV e Gláucia, 30 dias');
  assert.ok(auth30.some((m) => m.includes('Shopee MV')) && auth30.some((m) => m.includes('Gláucia')));
  s.setNow(T0 + HOUR); await s.keeper.tick();
  assert.equal(s.sent.filter((m) => /vence em 30 dias/.test(m)).length, 2, 'não repete o de 30 dias');
  s.setNow(exp - 6 * DAY); await s.keeper.tick(); await s.keeper.tick();
  assert.equal(s.sent.filter((m) => /vence em 7 dias/.test(m)).length, 2, '7 dias uma vez por loja');
  s.setNow(exp - 0.5 * DAY); await s.keeper.tick(); await s.keeper.tick();
  assert.equal(s.sent.filter((m) => /vence amanhã/.test(m)).length, 2, '1 dia uma vez por loja');

  await s.keeper.setPartnerKeyExpiresAt(new Date((exp - 0.5 * DAY) + 5 * DAY).toISOString());
  await s.keeper.sendDueAlerts(); await s.keeper.sendDueAlerts();
  assert.equal(s.sent.filter((m) => /Partner Key vence em 7 dias/.test(m)).length, 1, 'Partner Key 7 dias uma vez');

  for (const m of s.sent) assert.deepEqual(emendadas(m), [], `uma ideia por linha:\n${m}`);
});

test('falha de renovação avisa na hora, não repete a mesma falha e avisa de novo depois que voltou e caiu outra vez', async () => {
  const s = setup();
  s.fail('error_param: refresh_token invalid. Reautorize a loja');
  const creds = await s.getCreds('');
  await assert.rejects(s.keeper.refresh(creds, {}));
  await assert.rejects(s.keeper.refresh(creds, {}));
  assert.equal(s.sent.filter((m) => /renovação do token falhou/.test(m)).length, 1, 'mesma falha avisa uma vez');
  const st = await s.keeper.publicStatus();
  assert.equal(st.shops[0].last_refresh_ok, false);
  assert.match(st.shops[0].last_refresh_error, /refresh_token invalid/);
  s.fail(null);
  await s.keeper.refresh(await s.getCreds(''), {});
  assert.equal(s.sent.filter((m) => /voltou a funcionar/.test(m)).length, 1);
  s.fail('error_param: refresh_token invalid. Reautorize a loja');
  await assert.rejects(s.keeper.refresh(await s.getCreds(''), {}));
  assert.equal(s.sent.filter((m) => /renovação do token falhou/.test(m)).length, 2, 'nova queda avisa de novo');
  for (const m of s.sent) assert.deepEqual(emendadas(m), [], `uma ideia por linha:\n${m}`);
});

test('erro nunca leva token/chave para o banco nem para o aviso', () => {
  const masked = keeperLib.safeError(new Error('invalid refresh_token 4f6b2a9c8d7e6f5a4b3c2d1e0f9a8b7c'));
  assert.equal(masked.includes('4f6b2a9c8d7e6f5a4b3c2d1e0f9a8b7c'), false);
});

test('chat da Shopee: as 3 rotas antigas respondem 410 com mensagem clara', async () => {
  const routes = [];
  const fastify = { get: (p, o, h) => routes.push(['GET', p, o, h]), post: (p, o, h) => routes.push(['POST', p, o, h]) };
  const guard = () => {};
  keeperLib.registerShopeeChatGone(fastify, { requireAdminBearerToken: guard });
  assert.deepEqual(routes.map((r) => `${r[0]} ${r[1]}`), [
    'GET /admin/shopee/chat/conversations',
    'GET /admin/shopee/chat/conversations/:conversationId/messages',
    'POST /admin/shopee/chat/conversations/:conversationId/messages',
  ]);
  for (const [, , opts, handler] of routes) {
    assert.equal(opts.preHandler, guard, 'continua exigindo admin');
    const reply = { statusCode: 200, headers: {}, body: null, code(c) { this.statusCode = c; return this; }, header(k, v) { this.headers[k] = v; return this; }, send(b) { this.body = b; return this; } };
    await handler({}, reply);
    assert.equal(reply.statusCode, 410);
    assert.equal(reply.body.error, 'Chat da Shopee indisponível pela API desde 2024');
  }
});

test('deploy: patch troca a renovação pela do guardião, liga o callback e tira o chat (idempotente)', () => {
  const { patch, MARK } = require('../scripts/deploy-shopee-tokens.cjs');
  const src = [
    "const pool = mysql.createPool({});",
    "async function getShopeeCatalogCredentialsVps(connectionId = '') { return {}; }",
    "async function shopeeCatalogGetVps(apiPath, creds, extraParams = '') { return {}; }",
    "async function loadMobileShopeeConversationsVps(pageSize = 50) {\n  return shopeeCatalogGetVps('/api/v2/sellerchat/get_conversation_list');\n}\n",
    "async function recordMobilePdvSaleVps(saleId) { return null; }",
    "async function refreshShopeeCatalogTokenVps(creds) {\n  if (!creds.refreshToken) throw new Error('Shopee refresh token ausente.');\n  const tokenData = {};\n  return {\n    ...creds,\n    accessToken: String(tokenData.access_token),\n    refreshToken: String(tokenData.refresh_token || creds.refreshToken),\n  };\n}\n",
    "async function cb(reply, connection, tokenData) {\n      return reply.type('text/html; charset=utf-8').code(200).send(`\n        <html><head><title>Shopee Autorizada</title></head>`);\n}",
    "fastify.get('/admin/shopee/chat/conversations', { preHandler: requireAdminBearerToken }, async (request, reply) => {\n  return 1;\n});",
    "fastify.get('/admin/shopee/chat/conversations/:conversationId/messages', { preHandler: requireAdminBearerToken }, async () => 1);",
    "fastify.post('/admin/shopee/chat/conversations/:conversationId/messages', { preHandler: requireAdminBearerToken }, async () => 1);",
    "fastify.get('/api/tiktok-shop/settings', {}, () => {});",
    "const marketplaceSalesGroupVps = require('./services/marketplaceSalesGroup.cjs').createMarketplaceSalesGroup({ pool });",
  ].join('\n');
  const out = patch(src);
  assert.equal(patch(out), out, 'idempotente');
  assert.ok(out.includes(MARK));
  assert.match(out, /async function refreshShopeeCatalogTokenRawVps\(creds\)/);
  assert.match(out, /async function refreshShopeeCatalogTokenVps\(creds\) \{\n  return shopeeTokenKeeperVps\.refresh\(creds, \{ reason: 'reativa' \}\);/);
  assert.match(out, /expireIn: Number\(tokenData\.expire_in\) \|\| 0/);
  assert.match(out, /notice\(text, \{ agente: 'marta' \}\)/);
  assert.match(out, /recordAuthorization\(connection \? connection\.id : '', tokenData\.expire_in\)/);
  assert.match(out, /registerShopeeChatGone\(fastify/);
  assert.match(out, /shopeeTokenKeeperVps\.start\(\)/);
  assert.equal(/sellerchat|loadMobileShopeeConversationsVps/.test(out), false, 'chat removido');
  assert.equal((out.match(/\/admin\/shopee\/chat\//g) || []).length, 0, 'rotas antigas do chat saem do server (ficam só no módulo 410)');
  assert.throws(() => patch(src.replace("fastify.post('/admin/shopee/chat", "fastify.put('/admin/shopee/chat")), /rotas do chat/);
});

test('app Android e admin web: sem chat da Shopee; admin mostra os vencimentos', () => {
  const main = fs.readFileSync(path.join(root, 'android/admin-estoque/app/src/main/java/br/com/mercadodovale/adminestoque/MainActivity.kt'), 'utf8');
  assert.equal(main.includes('/admin/shopee/chat/'), false, 'app não chama mais o chat');
  assert.equal(/showShopeeConversations\(\)\s*\}\)/.test(main), false, 'sem botão de conversas');
  assert.match(main, /Avaliações dos produtos/);
  const page = fs.readFileSync(path.join(root, 'pages/admin/settings/ShopeePage.tsx'), 'utf8');
  assert.match(page, /<ShopeeTokenStatusCard \/>/);
  const card = fs.readFileSync(path.join(root, 'pages/admin/settings/components/ShopeeTokenStatusCard.tsx'), 'utf8');
  for (const needle of ['/admin/shopee/token-status', '/admin/shopee/token-status/partner-key', 'shopee_partner_key_expires_at', '2027-03-17T12:59', 'refresh_token_expires_at', 'access_token_expires_at', 'shop_expire_time']) assert.ok(card.includes(needle), needle);
  const deploy = fs.readFileSync(path.join(root, 'deploy-vps-server-only.cjs'), 'utf8');
  assert.match(deploy, /--shopee-tokens-only/);
});
