'use strict';
// Cache persistente das vendas de marketplace (Shopee, TikTok Shop, Mercado Livre).
// A tela de vendas le daqui (MySQL, milissegundos) e uma sincronizacao em segundo
// plano busca nas APIs somente a janela recente; a varredura profunda e rara.

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULTS = Object.freeze({
  recentWindowMs: 3 * DAY_MS,
  recentLimit: 150,
  deepWindowMs: 60 * DAY_MS,
  deepLimit: 1000,
  deepEveryMs: 6 * 60 * 60 * 1000,
  fullWindowMs: 366 * DAY_MS,
  fullLimit: 3000,
  minSyncIntervalMs: 60 * 1000,
  readLimit: 5000,
});

function toMysqlDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 23).replace('T', ' ');
}

function fromMysqlDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const text = String(value);
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function sourceKey(source) {
  return `${source.channel}:${source.connectionId || ''}`;
}

function normalizeSale(raw) {
  const externalId = String(raw?.external_id || '').trim();
  const occurredAt = toMysqlDate(raw?.occurred_at);
  if (!externalId || !occurredAt) return null;
  return { externalId: externalId.slice(0, 120), occurredAt, status: String(raw?.status || '').slice(0, 60), json: JSON.stringify(raw) };
}

function createMarketplaceSalesStore({ pool, listSources, logger = console, now = () => Date.now(), options = {} }) {
  if (!pool || typeof pool.query !== 'function') throw new Error('pool obrigatorio');
  if (typeof listSources !== 'function') throw new Error('listSources obrigatorio');
  const cfg = { ...DEFAULTS, ...options };
  const inflight = new Map();
  let tablesReady = null;
  let lastSyncAllAt = 0;
  let syncAllPromise = null;

  function ensureTables() {
    if (!tablesReady) {
      tablesReady = (async () => {
        await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_sales_cache (
          channel VARCHAR(32) NOT NULL,
          connection_id VARCHAR(64) NOT NULL DEFAULT '',
          external_id VARCHAR(120) NOT NULL,
          occurred_at DATETIME(3) NOT NULL,
          status VARCHAR(60) NOT NULL DEFAULT '',
          sale_json LONGTEXT NOT NULL,
          changed_at DATETIME(3) NOT NULL,
          seen_at DATETIME(3) NOT NULL,
          PRIMARY KEY (channel, connection_id, external_id),
          KEY idx_marketplace_sales_cache_occurred (occurred_at),
          KEY idx_marketplace_sales_cache_changed (changed_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
        await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_sales_sync_state (
          source_key VARCHAR(100) NOT NULL PRIMARY KEY,
          last_success_at DATETIME(3) NULL,
          last_deep_at DATETIME(3) NULL,
          last_full_at DATETIME(3) NULL,
          last_error TEXT NULL,
          last_error_at DATETIME(3) NULL,
          updated_at DATETIME(3) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      })().catch((error) => { tablesReady = null; throw error; });
    }
    return tablesReady;
  }

  async function readState(key) {
    const [rows] = await pool.query('SELECT * FROM marketplace_sales_sync_state WHERE source_key = ? LIMIT 1', [key]);
    return rows?.[0] || null;
  }

  async function upsertSales(source, sales, stamp) {
    const rows = sales.map(normalizeSale).filter(Boolean);
    let changed = 0;
    for (let index = 0; index < rows.length; index += 100) {
      const chunk = rows.slice(index, index + 100);
      const values = chunk.map((row) => [source.channel, source.connectionId || '', row.externalId, row.occurredAt, row.status, row.json, stamp, stamp]);
      const [result] = await pool.query(
        `INSERT INTO marketplace_sales_cache (channel, connection_id, external_id, occurred_at, status, sale_json, changed_at, seen_at)
         VALUES ?
         ON DUPLICATE KEY UPDATE
           changed_at = IF(sale_json <> VALUES(sale_json) OR status <> VALUES(status) OR occurred_at <> VALUES(occurred_at), VALUES(changed_at), changed_at),
           occurred_at = VALUES(occurred_at),
           status = VALUES(status),
           sale_json = VALUES(sale_json),
           seen_at = VALUES(seen_at)`,
        [values],
      );
      changed += Number(result?.affectedRows || 0);
    }
    return { received: rows.length, affected: changed };
  }

  function pickMode(state, current) {
    const full = fromMysqlDate(state?.last_full_at);
    if (!full) return 'full';
    const deep = fromMysqlDate(state?.last_deep_at);
    if (!deep || current - deep.getTime() >= cfg.deepEveryMs) return 'deep';
    return 'recent';
  }

  async function syncSource(source, { mode: forcedMode } = {}) {
    const key = sourceKey(source);
    if (inflight.has(key)) return inflight.get(key);
    const run = (async () => {
      await ensureTables();
      const current = now();
      const state = await readState(key);
      const mode = forcedMode || pickMode(state, current);
      const windowMs = mode === 'full' ? cfg.fullWindowMs : mode === 'deep' ? cfg.deepWindowMs : cfg.recentWindowMs;
      const limit = mode === 'full' ? cfg.fullLimit : mode === 'deep' ? cfg.deepLimit : cfg.recentLimit;
      const startIso = new Date(current - windowMs).toISOString();
      try {
        const sales = await source.load({ limit, startDate: startIso, endDate: '' });
        const stamp = toMysqlDate(now());
        const stats = await upsertSales(source, Array.isArray(sales) ? sales : [], stamp);
        await pool.query(
          `INSERT INTO marketplace_sales_sync_state (source_key, last_success_at, last_deep_at, last_full_at, last_error, last_error_at, updated_at)
           VALUES (?, ?, ?, ?, NULL, NULL, ?)
           ON DUPLICATE KEY UPDATE
             last_success_at = VALUES(last_success_at),
             last_deep_at = COALESCE(VALUES(last_deep_at), last_deep_at),
             last_full_at = COALESCE(VALUES(last_full_at), last_full_at),
             last_error = NULL, last_error_at = NULL,
             updated_at = VALUES(updated_at)`,
          [key, stamp, mode === 'recent' ? null : stamp, mode === 'full' ? stamp : null, stamp],
        );
        return { key, mode, ok: true, ...stats };
      } catch (error) {
        const stamp = toMysqlDate(now());
        const message = String(error?.message || error).slice(0, 500);
        await pool.query(
          `INSERT INTO marketplace_sales_sync_state (source_key, last_error, last_error_at, updated_at)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE last_error = VALUES(last_error), last_error_at = VALUES(last_error_at), updated_at = VALUES(updated_at)`,
          [key, message, stamp, stamp],
        ).catch(() => {});
        logger.warn?.(`[marketplace-sales] sync ${key} (${mode}) falhou: ${message}`);
        return { key, mode, ok: false, error: message };
      }
    })().finally(() => inflight.delete(key));
    inflight.set(key, run);
    return run;
  }

  async function syncAll() {
    if (syncAllPromise) return syncAllPromise;
    lastSyncAllAt = now();
    syncAllPromise = (async () => {
      const sources = await listSources();
      const results = await Promise.allSettled(sources.map((source) => syncSource(source)));
      return results.map((result) => (result.status === 'fulfilled' ? result.value : { ok: false, error: String(result.reason?.message || result.reason) }));
    })().finally(() => { syncAllPromise = null; });
    return syncAllPromise;
  }

  function syncInBackgroundIfStale() {
    if (syncAllPromise || now() - lastSyncAllAt < cfg.minSyncIntervalMs) return false;
    void syncAll().catch((error) => logger.warn?.(`[marketplace-sales] sync geral falhou: ${error?.message || error}`));
    return true;
  }

  async function attachPackingCodes(sales) {
    const refs = new Map();
    for (const sale of sales) {
      const channel = { mercado_livre: 'mercado-livre', shopee: 'shopee', tiktok: 'tiktok' }[sale.source_channel];
      if (!channel || !sale.external_id) continue;
      refs.set(sale, channel + ':' + sale.external_id);
    }
    const keys = [...new Set(refs.values())];
    const codes = new Map();
    for (let i = 0; i < keys.length; i += 500) {
      const batch = keys.slice(i, i + 500);
      const [rows] = await pool.query(
        'SELECT ref, codigo FROM marketplace_group_codigo WHERE ref IN (' + batch.map(() => '?').join(',') + ')', batch);
      for (const row of rows) codes.set(row.ref, row.codigo);
    }
    for (const [sale, ref] of refs) {
      const prefix = sale.source_channel === 'shopee'
        ? (!sale.connection_id || sale.connection_id === 'primary' ? 'SM' : 'SG')
        : sale.source_channel === 'tiktok' ? 'TK' : 'ML';
      const code = codes.get(ref);
      if (typeof code === 'string' && code.startsWith(prefix + ' ')) sale.packing_code = code;
    }
  }

  async function packingLabels(sales) {
    const candidates = sales.filter(s => /^(INVOICE_PENDING|PAID|CONFIRMED|READY_TO_SHIP|AWAITING_SHIPMENT|TO_SHIP|PROCESSING|PACKING|PROCESSED|LABEL_CREATED|SHIPPING_LABEL_CREATED|SHIPPING_DOCUMENT_CREATED|AWAITING_COLLECTION|AWAITING_PICKUP|PICKUP_PENDING|READY_FOR_PICKUP|READY_FOR_COLLECTION|READY_TO_SEND)$/i.test(s.status));
    const shopee = candidates.filter(s => s.source_channel === 'shopee');
    const index = new Map(shopee.map(s => ['print:shopee:' + s.connection_id + ':' + s.external_id, s]));
    if (index.size) {
      const [events] = await pool.query("SELECT ref,ok,UNIX_TIMESTAMP(sent_at) AS printed_epoch FROM marketplace_group_sent WHERE kind='print' AND ref LIKE 'print:shopee:%' AND sent_at >= NOW() - INTERVAL 31 DAY ORDER BY sent_at ASC");
      for (const sale of shopee) sale.label_state = 'unknown';
      for (const e of events) {
        const sale = index.get(e.ref.split(':').slice(0,4).join(':'));
        if (!sale) continue;
        if (e.ref.endsWith(':printed') && Number(e.ok)) {
          sale.label_state = 'printed';
          if (Number(e.printed_epoch) > 0) sale.label_printed_at = new Date(Number(e.printed_epoch) * 1000).toISOString();
        }
        else if (e.ref.includes(':err:') && sale.label_state !== 'printed') sale.label_state = 'error';
      }
    }
    for (const channel of ['mercado_livre','tiktok']) {
      const ml = channel === 'mercado_livre';
      const group = candidates.filter(s => s.source_channel === channel);
      if (!group.length) continue;
      const ids = [...new Set(group.map(s => String(ml ? s.details?.shipment_id || '' : s.external_id)).filter(Boolean))];
      const byId = new Map();
      if (ids.length) {
        const key = ml ? 'shipment_id' : 'order_id';
        const table = ml ? 'mercado_livre_print_jobs' : 'tiktok_shop_print_jobs';
        const [jobs] = await pool.query(`SELECT ${key} AS ref, label_printed_at,UNIX_TIMESTAMP(label_printed_at) AS printed_epoch,status,last_error FROM ${table} WHERE ${key} IN (?)`, [ids]);
        for (const job of jobs) {
          const id = String(job.ref);
          if (!byId.has(id)) byId.set(id, []);
          byId.get(id).push(job);
        }
      }
      for (const sale of group) {
        const jobs = byId.get(String(ml ? sale.details?.shipment_id : sale.external_id)) || [];
        const missing = jobs.filter(j => !j.label_printed_at);
        const failed = missing.find(j => j.status === 'intervention' || j.last_error);
        if (failed) {
          sale.label_state = 'error';
          const msg = String(failed.last_error || '');
          sale.label_reason = /offline|desconect|conexão/i.test(msg) ? 'Impressora sem conexão'
            : /papel|paper/i.test(msg) ? 'Verificar papel'
            : /nota fiscal|invoice|fiscal/i.test(msg) ? 'Verificar nota fiscal'
            : /timeout|timed out/i.test(msg) ? 'Tempo de espera esgotado' : 'Verificar fila de impressão';
        } else if (jobs.length && !missing.length) {
          sale.label_state = 'printed';
          const epochs = jobs.map(j => Number(j.printed_epoch));
          if (epochs.every(n => n > 0)) sale.label_printed_at = new Date(Math.max(...epochs) * 1000).toISOString();
        }
        else if (missing.length < jobs.length) sale.label_state = 'partial';
        else sale.label_state = 'pending';
        if (ml && missing.some(j => j.status === 'awaiting_dce')) sale.invoice_pending = true;
      }
    }
    // bancada-nota-pendente-v1: sem a nota não sai etiqueta; o motivo vai escrito, em vez de parecer erro de impressora.
    const tiktok = candidates.filter(s => s.source_channel === 'tiktok' && /^AWAITING_SHIPMENT$/i.test(s.status) && s.external_id);
    if (tiktok.length) {
      const [jobs] = await pool.query("SELECT order_id FROM tiktok_shop_fulfillment_jobs WHERE status IN ('pending','intervention') AND invoice_uploaded_at IS NULL AND order_id IN (?)", [tiktok.map(s => String(s.external_id))]);
      const waiting = new Set(jobs.map(j => String(j.order_id)));
      for (const sale of tiktok) if (waiting.has(String(sale.external_id))) sale.invoice_pending = true;
    }
    for (const sale of sales) {
      if (!sale.invoice_pending) continue;
      if (!candidates.includes(sale) || sale.label_state === 'printed') { delete sale.invoice_pending; continue; }
      sale.label_state = 'error';
      sale.label_reason = 'Pendente de nota fiscal';
    }
  }

  async function cacheTikTok(sale) {
    if (sale?.channel !== 'tiktok' || !normalizeSale(sale)) return;
    await ensureTables();
    return upsertSales({channel:'tiktok'},[sale],toMysqlDate(now()));
  }

  async function listSales({ packingLive = false, packingCodes = false, startDate = '', endDate = '', changedSince = '', limit = cfg.readLimit } = {}) {
    await ensureTables();
    const where = [];
    const params = [];
    const start = startDate ? toMysqlDate(startDate) : null;
    const end = endDate ? toMysqlDate(endDate) : null;
    const since = changedSince ? toMysqlDate(changedSince) : null;
    if (start) { where.push('occurred_at >= ?'); params.push(start); }
    if (end) { where.push('occurred_at <= ?'); params.push(end); }
    if (since) { where.push('changed_at > ?'); params.push(since); }
    const safeLimit = Math.max(1, Math.min(cfg.readLimit, Number(limit) || cfg.readLimit));
    const serverTime = toMysqlDate(now());
    const [rows] = await pool.query(
      `SELECT channel, connection_id, sale_json FROM marketplace_sales_cache
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY occurred_at DESC LIMIT ${safeLimit}`,
      params,
    );
    const sales = [];
    for (const row of rows || []) {
      try {
        sales.push({ ...JSON.parse(row.sale_json), source_channel: row.channel, connection_id: row.connection_id || undefined });
      } catch { /* linha corrompida nao derruba a lista */ }
    }
    const sources = await listSources().catch(() => []);
    const status = [];
    for (const source of sources) {
      const state = await readState(sourceKey(source)).catch(() => null);
      status.push({
        channel: source.channel,
        connection_id: source.connectionId || undefined,
        label: source.label,
        last_success_at: fromMysqlDate(state?.last_success_at)?.toISOString() || null,
        initial_sync_done: Boolean(state?.last_full_at),
        last_error: state?.last_error || null,
        last_error_at: fromMysqlDate(state?.last_error_at)?.toISOString() || null,
      });
    }
    if (packingLive) {
      try { await packingLabels(sales); }
      catch (e) { logger.warn?.('Consulta de etiquetas indisponível',e.code); }
    }
    if (packingCodes) {
      try { await attachPackingCodes(sales); }
      catch (e) { logger.warn?.('Códigos de separação indisponíveis', e.code); }
    }
    return { sales, server_time: fromMysqlDate(serverTime).toISOString(), sources: status, syncing: Boolean(syncAllPromise) };
  }

  return { cacheTikTok, ensureTables, syncSource, syncAll, syncInBackgroundIfStale, listSales, sourceKey };
}

module.exports = { createMarketplaceSalesStore, toMysqlDate, fromMysqlDate, DEFAULTS };
