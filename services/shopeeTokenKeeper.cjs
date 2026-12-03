'use strict';

// shopee-token-keeper-v1 (03/12/2026): guardião dos tokens da Shopee (loja MV e lojas extras, ex.: Gláucia).
// - Renovação preventiva: a cada 30 min confere; renova quando passou ~3 h da última renovação boa
//   ou quando o access_token vence em menos de 45 min (ele dura 4 h).
// - Trava: uma renovação por loja de cada vez (promessa única em memória + GET_LOCK no MySQL).
//   Quem chega depois reaproveita o token novo em vez de gastar o mesmo refresh_token de novo.
//   A renovação reativa (erro invalid_access_token) passa pela MESMA função.
// - Vencimentos gravados em shopee_token_status (ms desde 1970, sem fuso):
//   access_token (expire_in), refresh_token (+30 d da emissão), autorização da loja (get_shop_info) e o VENCIMENTO da Partner Key
//   (a Shopee não dá pela API: vem do Console, "Live API Partner Key Expire Time"; o dono edita no admin).
//   Valor inicial: 17/03/2027 12:59 (-03:00), conferido no Console em 03/12/2026 (app Mercado do Vale, Partner_id 2031856).
// - Avisos da Marta no grupo dos marketplaces: autorização e Partner Key 30/7/1 dia antes; refresh_token 7/1 dia antes;
//   falha de renovação na hora. Cada aviso sai uma vez só (tabela shopee_token_alerts).
// Nunca grava nem loga token, chave ou segredo: só datas, status e a mensagem de erro (mascarada).

const crypto = require('crypto');

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const REFRESH_EVERY_MS = 3 * HOUR;
const ACCESS_MARGIN_MS = 45 * MIN;
const ACCESS_DEFAULT_MS = 4 * HOUR;
const REFRESH_TOKEN_TTL_MS = 30 * DAY;
const DEFAULT_PARTNER_KEY_EXPIRES_MS = Date.parse('2027-03-17T12:59:00-03:00');
const SHOP_INFO_EVERY_MS = 24 * HOUR;
const RECENT_OK_MS = 10 * MIN;
const PARTNER_ROW = 'partner_key';
const AUTH_DAYS = [30, 7, 1];
const PARTNER_DAYS = [30, 7, 1];
const REFRESH_TOKEN_DAYS = [7, 1];
const CHAT_GONE_MESSAGE = 'Chat da Shopee indisponível pela API desde 2024';

const hashOf = (text) => crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 12);
const keyOf = (creds) => String(creds?.connectionId || '').trim() || 'primary';
const num = (v) => (v == null || v === '' ? null : Number(v));
const iso = (ms) => (ms ? new Date(Number(ms)).toISOString() : null);
const dia = (ms) => new Date(Number(ms)).toLocaleDateString('pt-BR', { timeZone: 'America/Recife' });

/** Mensagem de erro sem nada que pareça token/chave (sequências longas de letras/números). */
function safeError(error) {
  const text = String(error?.message || error || 'erro desconhecido').replace(/\s+/g, ' ').trim();
  return text.replace(/[A-Za-z0-9_\-]{24,}/g, '***').slice(0, 300);
}

/** Datas que a renovação grava: access_token pelo expire_in; refresh_token +30 d da emissão. */
function expiriesFromRefresh(nowMs, expireInSec) {
  const sec = Number(expireInSec);
  return {
    access_token_expires_ms: nowMs + (Number.isFinite(sec) && sec > 0 ? sec * 1000 : ACCESS_DEFAULT_MS),
    refresh_token_issued_ms: nowMs,
    refresh_token_expires_ms: nowMs + REFRESH_TOKEN_TTL_MS,
  };
}

/** get_shop_info devolve auth_time/expire_time em segundos. */
function expiriesFromShopInfo(info = {}) {
  const sec = (v) => (Number(v) > 0 ? Number(v) * 1000 : null);
  return { shop_auth_ms: sec(info.auth_time), shop_expire_ms: sec(info.expire_time) };
}

/** Aceita "AAAA-MM-DD", "AAAA-MM-DDTHH:MM" (hora de Recife) ou ISO com fuso. */
function parsePartnerKeyExpiry(value) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return Date.parse(`${v}T23:59:00-03:00`);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(v)) return Date.parse(`${v}${v.length === 16 ? ':00' : ''}-03:00`);
  return Date.parse(v);
}

/** Faixa do aviso: 0 = venceu; senão o menor limite (em dias) já alcançado; null = ainda longe. */
function alertStep(expiresMs, nowMs, steps) {
  if (!expiresMs) return null;
  const left = (Number(expiresMs) - nowMs) / DAY;
  if (left <= 0) return 0;
  const hit = [...steps].sort((a, b) => a - b).find((d) => left <= d);
  return hit ?? null;
}

const quando = (step) => (step === 0 ? 'venceu' : step === 1 ? 'vence amanhã' : `vence em ${step} dias`);

function expiryText({ kind, label, step, expiresMs }) {
  const head = step === 0 ? '🚨' : '⚠️';
  if (kind === 'auth') return [
    `${head} *${label}: autorização da loja ${quando(step)}*`,
    `📅 Data: ${dia(expiresMs)}`,
    '🛠️ O que fazer: admin → Configurações Shopee → Reconectar a loja.',
    '❓ Por quê: sem autorização param pedidos, etiquetas e estoque dessa loja.',
  ].join('\n');
  if (kind === 'partner') return [
    `${head} *Shopee: Partner Key ${quando(step)}*`,
    `📅 Vence em: ${dia(expiresMs)}`,
    '🛠️ O que fazer: gerar a chave nova no Console da Shopee (Open Platform).',
    '🛠️ Depois: trocar a chave e o vencimento em Configurações Shopee.',
    '❓ Por quê: com a chave vencida as duas lojas param de falar com a Shopee.',
  ].join('\n');
  return [
    `${head} *${label}: refresh token ${quando(step)}*`,
    `📅 Data: ${dia(expiresMs)}`,
    '❓ Por quê: a renovação automática não está conseguindo renovar.',
    '🛠️ O que fazer: admin → Configurações Shopee → Reconectar a loja.',
  ].join('\n');
}

function failureText({ label, error }) {
  return [
    `🚨 *${label}: renovação do token falhou*`,
    ...require('./agentText.cjs').linhas('❓ Motivo: ', error),
    '🔁 Tento de novo sozinha a cada 30 min.',
    '🛠️ Se continuar: admin → Configurações Shopee → Reconectar a loja.',
  ].join('\n');
}

function recoveryText({ label }) {
  return [`✅ *${label}: renovação do token voltou a funcionar*`, '🔁 Nada a fazer.'].join('\n');
}

/** Avisos de vencimento que valem agora (sem olhar se já saíram). */
function dueExpiryAlerts(statusRows, nowMs) {
  const out = [];
  for (const row of statusRows || []) {
    if (row.shop_key === PARTNER_ROW) {
      const expiresMs = num(row.partner_key_expires_ms);
      const step = alertStep(expiresMs, nowMs, PARTNER_DAYS);
      if (step != null) out.push({ ref: `exp:partner:${step}:${expiresMs}`, text: expiryText({ kind: 'partner', step, expiresMs }) });
      continue;
    }
    const label = row.label || 'Shopee';
    const authMs = num(row.shop_expire_ms);
    const authStep = alertStep(authMs, nowMs, AUTH_DAYS);
    if (authStep != null) out.push({ ref: `exp:auth:${row.shop_key}:${authStep}:${authMs}`, text: expiryText({ kind: 'auth', label, step: authStep, expiresMs: authMs }) });
    const rtMs = num(row.refresh_token_expires_ms);
    const rtStep = alertStep(rtMs, nowMs, REFRESH_TOKEN_DAYS);
    if (rtStep != null) out.push({ ref: `exp:rt:${row.shop_key}:${rtStep}:${rtMs}`, text: expiryText({ kind: 'rt', label, step: rtStep, expiresMs: rtMs }) });
  }
  return out;
}

function createShopeeTokenKeeper({
  pool,
  rawRefresh,
  getCreds,
  getShopInfo = null,
  notify = null,
  now = () => Date.now(),
  logger = console,
  lockTimeoutSec = 25,
  useDbLock = true,
}) {
  if (!pool || typeof rawRefresh !== 'function' || typeof getCreds !== 'function') throw new Error('shopeeTokenKeeper: pool, rawRefresh e getCreds são obrigatórios.');
  const inflight = new Map();
  let ready = null;
  let ticking = false;

  function ensure() {
    if (!ready) ready = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS shopee_token_status (
        shop_key VARCHAR(64) PRIMARY KEY,
        label VARCHAR(120) NULL,
        access_token_expires_ms BIGINT NULL,
        refresh_token_issued_ms BIGINT NULL,
        refresh_token_expires_ms BIGINT NULL,
        shop_auth_ms BIGINT NULL,
        shop_expire_ms BIGINT NULL,
        shop_info_checked_ms BIGINT NULL,
        partner_key_expires_ms BIGINT NULL,
        last_refresh_ms BIGINT NULL,
        last_refresh_ok_ms BIGINT NULL,
        last_refresh_ok TINYINT NULL,
        last_refresh_reason VARCHAR(20) NULL,
        last_refresh_error VARCHAR(400) NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) DEFAULT CHARSET=utf8mb4`);
      // Vencimento conferido no Console (03/12/2026); só entra se ainda não houver linha (o dono pode trocar no admin).
      await pool.query('INSERT IGNORE INTO shopee_token_status (shop_key, label, partner_key_expires_ms) VALUES (?, ?, ?)', [PARTNER_ROW, 'Partner Key', DEFAULT_PARTNER_KEY_EXPIRES_MS]);
      await pool.query(`CREATE TABLE IF NOT EXISTS shopee_token_alerts (
        ref VARCHAR(190) PRIMARY KEY,
        sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) DEFAULT CHARSET=utf8mb4`);
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }

  async function loadStatus(key) {
    await ensure();
    const [rows] = await pool.query('SELECT * FROM shopee_token_status WHERE shop_key = ? LIMIT 1', [key]);
    return rows?.[0] || null;
  }
  async function allStatus() {
    await ensure();
    const [rows] = await pool.query('SELECT * FROM shopee_token_status ORDER BY shop_key');
    return rows || [];
  }
  const COLS = new Set(['label', 'access_token_expires_ms', 'refresh_token_issued_ms', 'refresh_token_expires_ms', 'shop_auth_ms', 'shop_expire_ms',
    'shop_info_checked_ms', 'partner_key_expires_ms', 'last_refresh_ms', 'last_refresh_ok_ms', 'last_refresh_ok', 'last_refresh_reason', 'last_refresh_error']);
  async function saveStatus(key, patch) {
    await ensure();
    const cols = Object.keys(patch).filter((c) => COLS.has(c));
    if (!cols.length) return;
    const values = cols.map((c) => patch[c]);
    await pool.query(
      `INSERT INTO shopee_token_status (shop_key, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})
       ON DUPLICATE KEY UPDATE ${cols.map((c) => `${c} = VALUES(${c})`).join(', ')}`,
      [key, ...values],
    );
  }

  async function wasAlerted(ref) { await ensure(); const [r] = await pool.query('SELECT 1 FROM shopee_token_alerts WHERE ref = ? LIMIT 1', [ref]); return r.length > 0; }
  async function markAlerted(ref) { await pool.query('INSERT IGNORE INTO shopee_token_alerts (ref) VALUES (?)', [String(ref).slice(0, 190)]); }
  /** Manda o aviso uma vez só. Só marca como enviado se o grupo aceitou. */
  async function alertOnce(ref, text) {
    if (typeof notify !== 'function') return false;
    if (await wasAlerted(ref)) return false;
    let sent = false;
    try { sent = (await notify(text)) !== false; }
    catch (e) { logger.warn?.(`[shopee-token] aviso não enviado (${ref.split(':').slice(0, 3).join(':')}): ${safeError(e)}`); return false; }
    if (sent) await markAlerted(ref);
    return sent;
  }

  async function labelFor(key) {
    if (key === 'primary') return 'Shopee MV';
    try {
      const [rows] = await pool.query('SELECT display_name FROM shopee_shop_connections WHERE id = ? LIMIT 1', [key]);
      return String(rows?.[0]?.display_name || 'Shopee');
    } catch { return 'Shopee'; }
  }

  async function withDbLock(key, fn) {
    if (!useDbLock || typeof pool.getConnection !== 'function') return fn();
    const conn = await pool.getConnection();
    const name = `mdv_shopee_refresh_${key}`.slice(0, 64);
    try {
      const [rows] = await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [name, lockTimeoutSec]);
      if (Number(rows?.[0]?.acquired) !== 1) throw new Error('Outra renovação da Shopee está em andamento; tente de novo em instantes.');
      try { return await fn(); }
      finally { await conn.query('SELECT RELEASE_LOCK(?)', [name]).catch(() => {}); }
    } finally { conn.release?.(); }
  }

  async function doRefresh(creds, reason) {
    const key = keyOf(creds);
    return withDbLock(key, async () => {
      // Dentro da trava: lê o token atual do banco. Se outra rotina acabou de renovar, reaproveita (não gasta o refresh_token de novo).
      const fresh = await getCreds(creds?.connectionId || '');
      const status = await loadStatus(key);
      const t = now();
      if (reason === 'reativa' && creds?.accessToken && fresh.accessToken && fresh.accessToken !== creds.accessToken) return fresh;
      if (reason === 'preventiva' && Number(status?.last_refresh_ok) === 1 && t - num(status.last_refresh_ok_ms) < RECENT_OK_MS) return fresh;
      const label = status?.label || await labelFor(key);
      try {
        const result = await rawRefresh(fresh);
        await saveStatus(key, { label, ...expiriesFromRefresh(t, result?.expireIn), last_refresh_ms: t, last_refresh_ok_ms: t, last_refresh_ok: 1, last_refresh_reason: reason, last_refresh_error: null });
        // Voltou a funcionar: libera o próximo aviso de falha e avisa uma vez.
        const [fails] = await pool.query('SELECT ref FROM shopee_token_alerts WHERE ref LIKE ?', [`fail:${key}:%`]);
        if (fails?.length) await alertOnce(`ok:${key}:${t}`, recoveryText({ label }));
        await pool.query('DELETE FROM shopee_token_alerts WHERE ref LIKE ?', [`fail:${key}:%`]);
        logger.info?.(`[shopee-token] ${label}: renovado (${reason})`);
        const { expireIn, ...rest } = result || {};
        return rest;
      } catch (error) {
        const msg = safeError(error);
        await saveStatus(key, { label, last_refresh_ms: t, last_refresh_ok: 0, last_refresh_reason: reason, last_refresh_error: msg }).catch(() => {});
        logger.warn?.(`[shopee-token] ${label}: renovação falhou (${reason}): ${msg}`);
        await alertOnce(`fail:${key}:${hashOf(msg)}`, failureText({ label, error: msg }));
        throw error;
      }
    });
  }

  /** Renovação única por loja: chamadas ao mesmo tempo esperam a mesma promessa. */
  function refresh(creds, { reason = 'reativa' } = {}) {
    const key = keyOf(creds);
    if (inflight.has(key)) return inflight.get(key);
    const p = doRefresh(creds, reason).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }

  /** Nova autorização (callback OAuth): datas recomeçam. */
  async function recordAuthorization(connectionId, expireInSec) {
    const key = String(connectionId || '').trim() || 'primary';
    const t = now();
    await saveStatus(key, { label: await labelFor(key), ...expiriesFromRefresh(t, expireInSec), last_refresh_ms: t, last_refresh_ok_ms: t, last_refresh_ok: 1, last_refresh_reason: 'autorizacao', last_refresh_error: null, shop_info_checked_ms: null });
    await pool.query('DELETE FROM shopee_token_alerts WHERE ref LIKE ?', [`fail:${key}:%`]);
  }

  async function listShops() {
    const shops = [];
    try {
      const [rows] = await pool.query('SELECT shopee_shop_id FROM company_settings WHERE shopee_shop_id IS NOT NULL AND shopee_refresh_token IS NOT NULL LIMIT 1');
      if (rows?.length) shops.push({ key: 'primary', connectionId: '', label: 'Shopee MV' });
    } catch (e) { logger.warn?.(`[shopee-token] lojas: ${safeError(e)}`); }
    try {
      const [rows] = await pool.query(`SELECT id, display_name FROM shopee_shop_connections
        WHERE active = 1 AND authorization_status = 'connected' AND shopee_shop_id IS NOT NULL AND shopee_refresh_token IS NOT NULL ORDER BY created_at`);
      for (const r of rows || []) shops.push({ key: String(r.id), connectionId: String(r.id), label: String(r.display_name || 'Shopee') });
    } catch (e) { logger.warn?.(`[shopee-token] lojas extras: ${safeError(e)}`); }
    return shops;
  }

  function needsRefresh(status, t) {
    if (!status || Number(status.last_refresh_ok) !== 1) return true;
    if (t - num(status.last_refresh_ok_ms) >= REFRESH_EVERY_MS) return true;
    const access = num(status.access_token_expires_ms);
    return !access || access - t < ACCESS_MARGIN_MS;
  }

  async function sendDueAlerts() {
    let sent = 0;
    for (const a of dueExpiryAlerts(await allStatus(), now())) if (await alertOnce(a.ref, a.text)) sent += 1;
    return sent;
  }

  async function tick() {
    if (ticking) return { skipped: 'rodando' };
    ticking = true;
    const report = { refreshed: [], failed: [], shopInfo: [] };
    try {
      await ensure();
      for (const shop of await listShops()) {
        let status = await loadStatus(shop.key);
        if (!status?.label || status.label !== shop.label) { await saveStatus(shop.key, { label: shop.label }); status = { ...(status || {}), label: shop.label }; }
        let creds = null;
        if (needsRefresh(status, now())) {
          try { creds = await refresh(await getCreds(shop.connectionId), { reason: 'preventiva' }); report.refreshed.push(shop.key); }
          catch { report.failed.push(shop.key); }
        }
        if (typeof getShopInfo === 'function' && now() - (num(status?.shop_info_checked_ms) || 0) >= SHOP_INFO_EVERY_MS) {
          try {
            const info = await getShopInfo(creds || await getCreds(shop.connectionId));
            await saveStatus(shop.key, { ...expiriesFromShopInfo(info), shop_info_checked_ms: now() });
            report.shopInfo.push(shop.key);
          } catch (e) { logger.warn?.(`[shopee-token] ${shop.label}: get_shop_info falhou: ${safeError(e)}`); }
        }
      }
      report.alerts = await sendDueAlerts();
      return report;
    } finally { ticking = false; }
  }

  async function setPartnerKeyExpiresAt(value) {
    const ms = parsePartnerKeyExpiry(value);
    if (ms === null) throw Object.assign(new Error('Informe o vencimento da Partner Key.'), { statusCode: 400 });
    if (!Number.isFinite(ms)) throw Object.assign(new Error('Data inválida. Use AAAA-MM-DD HH:MM.'), { statusCode: 400 });
    if (ms < now() - 365 * DAY || ms > now() + 2 * 365 * DAY) throw Object.assign(new Error('Data fora do esperado (a chave dura 180 dias).'), { statusCode: 400 });
    await saveStatus(PARTNER_ROW, { label: 'Partner Key', partner_key_expires_ms: ms });
    return publicStatus();
  }

  async function publicStatus() {
    const rows = await allStatus();
    const t = now();
    const partner = rows.find((r) => r.shop_key === PARTNER_ROW);
    const pexp = num(partner?.partner_key_expires_ms);
    const days = (ms) => (ms ? Math.floor((ms - t) / DAY) : null);
    return {
      shops: rows.filter((r) => r.shop_key !== PARTNER_ROW).map((r) => ({
        key: r.shop_key,
        label: r.label || 'Shopee',
        access_token_expires_at: iso(r.access_token_expires_ms),
        refresh_token_expires_at: iso(r.refresh_token_expires_ms),
        refresh_token_days_left: days(num(r.refresh_token_expires_ms)),
        shop_auth_time: iso(r.shop_auth_ms),
        shop_expire_time: iso(r.shop_expire_ms),
        shop_expire_days_left: days(num(r.shop_expire_ms)),
        last_refresh_at: iso(r.last_refresh_ms),
        last_refresh_ok: r.last_refresh_ok == null ? null : Number(r.last_refresh_ok) === 1,
        last_refresh_reason: r.last_refresh_reason || null,
        last_refresh_error: r.last_refresh_error || null,
      })),
      partner_key: {
        shopee_partner_key_expires_at: iso(pexp),
        days_left: days(pexp),
      },
    };
  }

  function register(fastify, { requireAdminBearerToken }) {
    fastify.get('/admin/shopee/token-status', { preHandler: requireAdminBearerToken }, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      try { return await publicStatus(); }
      catch (e) { return reply.code(500).send({ error: safeError(e) }); }
    });
    fastify.post('/admin/shopee/token-status/partner-key', { preHandler: requireAdminBearerToken }, async (request, reply) => {
      try { return await setPartnerKeyExpiresAt(request.body?.shopee_partner_key_expires_at ?? request.body?.expires_at); }
      catch (e) { return reply.code(e.statusCode || 500).send({ error: safeError(e) }); }
    });
  }

  function start({ everyMs = 30 * MIN, firstMs = 3 * MIN } = {}) {
    const run = () => tick().catch((e) => logger.warn?.(`[shopee-token] ${safeError(e)}`));
    setTimeout(run, firstMs).unref?.();
    setInterval(run, everyMs).unref?.();
  }

  return { refresh, tick, start, register, publicStatus, setPartnerKeyExpiresAt, recordAuthorization, sendDueAlerts, listShops };
}

/** Chat da Shopee (sellerchat) fechado para apps de terceiros desde 18/11/2024: as rotas antigas respondem 410. */
function registerShopeeChatGone(fastify, { requireAdminBearerToken }) {
  const gone = async (request, reply) => reply.code(410).header('Cache-Control', 'no-store').send({ error: CHAT_GONE_MESSAGE, code: 'shopee_chat_unavailable' });
  fastify.get('/admin/shopee/chat/conversations', { preHandler: requireAdminBearerToken }, gone);
  fastify.get('/admin/shopee/chat/conversations/:conversationId/messages', { preHandler: requireAdminBearerToken }, gone);
  fastify.post('/admin/shopee/chat/conversations/:conversationId/messages', { preHandler: requireAdminBearerToken }, gone);
}

module.exports = {
  createShopeeTokenKeeper, registerShopeeChatGone, CHAT_GONE_MESSAGE,
  expiriesFromRefresh, expiriesFromShopInfo, parsePartnerKeyExpiry, alertStep, dueExpiryAlerts, expiryText, failureText, recoveryText, safeError,
  REFRESH_EVERY_MS, REFRESH_TOKEN_TTL_MS, DEFAULT_PARTNER_KEY_EXPIRES_MS, AUTH_DAYS, PARTNER_DAYS, REFRESH_TOKEN_DAYS, PARTNER_ROW,
};
