'use strict';
// phone-bling-sync-v1 (02/12/2026): o MdV é a fonte do estoque de celulares e tablets; o Bling só ESPELHA o saldo (para as notas).
//
// Regra do dono: celular entra só pelo MdV, aparelho por aparelho (tabela units). Ninguém dá entrada de celular no Bling à mão.
//
// Como funciona
// - Saldo-alvo no Bling = aparelhos 'available' + 'reserved' de todos os produtos do MdV com aquele bling_id.
//   'reserved' entra porque o aparelho reservado ainda está fisicamente na loja e ainda não saiu por nota; é o mesmo
//   "saldo físico" que o MdV já usa em product_stock_locations (syncSerializedProductStockFromUnits).
//   'sold', 'defective' e 'hidden' (e qualquer outro) não contam.
// - O envio é um BALANÇO (operação 'B') no depósito do Bling que a API já usa (BLING_STOCK_SYNC_DEPOSIT_ID ou
//   BLING_STOCK_SYNC_DEPOSIT_NAME, padrão "Depósito 01 (Loja)" — o mesmo critério de stockWriteOffs.cjs).
//   Balanço grava o valor absoluto: repetir (ou uma nova tentativa depois de um timeout) não muda nada. Antes de gravar,
//   o saldo atual do Bling é lido; diferença zero = nada é enviado.
// - Quando: (1) aparelho mudou de status/entrou (vigia units.updated_at a cada 15 s e enfileira o produto com o motivo),
//   (2) chamada direta enqueue([productId], motivo) e (3) conferência periódica (padrão a cada 60 min) que enfileira as diferenças.
// - Fila phone_bling_stock_sync_outbox (mesmo padrão de tiktok_stock_sync_outbox): uma linha por produto, versão,
//   novas tentativas com espera crescente, desiste depois de maxAttempts e avisa no grupo.
// - Celular sem bling_id: só aparece na lista (preview / auditor). Nunca cria produto no Bling.
// - Sem eco: guardExternalStock() é chamado pelos pontos em que o Bling realinhava o saldo LOCAL (webhook, prices-stock,
//   fallback). Para celular, o saldo local continua vindo das units e o produto entra na fila para o Bling voltar ao MdV.
//
// Chave: MDV_PHONE_BLING_SYNC=live liga o envio real. Qualquer outro valor (ou vazio) = simulação: calcula, registra
// em phone_bling_stock_sync_log e não grava nada no Bling.
// phone-bling-sync-reconcile-off-v1 (07/12/2026, dono): MDV_PHONE_BLING_SYNC_RECONCILE=off = celular só vai ao Bling quando há
// movimentação de estoque (vigia de 15 s + fila). Desliga a conferência de 2 min após o restart e a de hora em hora, e o
// Bling/cron bling-reconcile (guardExternalStock) deixa de enfileirar celular; o saldo local continua protegido.
// POST /api/phone-bling-sync/reconcile (acerto manual) continua funcionando. Outros produtos não passam por aqui.
//
// Gancho para outros módulos: depois de mudar o status de um aparelho, chamar
//   getPhoneBlingStockSyncVps().enqueue([productId], 'motivo curto')   (em server.js)
// Não é obrigatório (o vigia de units pega a mudança em até ~15 s), mas deixa o motivo mais claro no Bling.

const { comAgente } = require('./marketplaceSalesGroup.cjs'); // agentes-identificados-v1
const { linhas } = require('./agentText.cjs'); // texto-curto-v1
const BLING_API = 'https://api.bling.com.br/Api/v3';
const SMARTPHONES_CATEGORY_ID = '8b7c4852-c195-4527-8fd7-c3cc2debda42';
const TABLETS_CATEGORY_ID = 'fd2b4b01-e8d7-4085-848e-18176aa58a66';
const COUNTED_STATUSES = ['available', 'reserved'];
const STATUS_LABEL = { available: 'entrada/disponível', reserved: 'reserva', sold: 'venda', defective: 'defeito', hidden: 'ocultado', written_off: 'baixa' };

const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const toInt = (value, fallback = 0) => { const n = Number(value); return Number.isFinite(n) ? Math.trunc(n) : fallback; };
const clampInt = (value, fallback, min, max) => { const n = Number(value); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback; };

function readConfig(env = process.env) {
  const mode = String(env.MDV_PHONE_BLING_SYNC || '').trim().toLowerCase() === 'live' ? 'live' : 'dry-run';
  const categoryIds = String(env.MDV_PHONE_BLING_SYNC_CATEGORY_IDS || '').split(',').map(v => v.trim()).filter(Boolean);
  return {
    mode,
    categoryIds: categoryIds.length ? categoryIds : [SMARTPHONES_CATEGORY_ID, TABLETS_CATEGORY_ID],
    debounceSeconds: clampInt(env.MDV_PHONE_BLING_SYNC_DEBOUNCE_SECONDS, 60, 0, 3600),
    reconcile: String(env.MDV_PHONE_BLING_SYNC_RECONCILE || '').trim().toLowerCase() === 'off' ? 'off' : 'on',
    reconcileEveryMs: clampInt(env.MDV_PHONE_BLING_SYNC_RECONCILE_MINUTES, 60, 5, 1440) * 60_000,
    maxAttempts: clampInt(env.MDV_PHONE_BLING_SYNC_MAX_ATTEMPTS, 30, 1, 200),
    depositId: String(env.BLING_STOCK_SYNC_DEPOSIT_ID || '').trim(),
    depositName: String(env.BLING_STOCK_SYNC_DEPOSIT_NAME || 'Depósito 01 (Loja)'),
  };
}

function blingNotes(reason, before, target) {
  return `Sincronização MdV (celulares) — ${clean(reason, 200) || 'ajuste'} | Bling ${before} → MdV ${target}`.slice(0, 500);
}

// Agrupa os produtos do MdV por bling_id (pode haver mais de um produto local com o mesmo vínculo).
function groupByBlingId(products) {
  const groups = new Map();
  const noBling = [];
  const skipped = [];
  for (const p of products || []) {
    const row = { id: p.id, name: p.name, sku: p.sku, status: p.status, available: toInt(p.available), reserved: toInt(p.reserved) };
    if (Number(p.is_parent)) { skipped.push({ ...row, bling_id: p.bling_id || null, why: 'produto pai (variações)' }); continue; }
    const blingId = clean(p.bling_id, 40);
    if (!blingId) { noBling.push(row); continue; }
    const group = groups.get(blingId) || { blingId, products: [], target: 0 };
    group.products.push(row);
    group.target += row.available + row.reserved;
    groups.set(blingId, group);
  }
  return { groups: [...groups.values()], noBling, skipped };
}

function planGroup(group, saldo) {
  const before = saldo ? toInt(saldo.deposit) : 0;
  const diff = group.target - before;
  return {
    bling_id: group.blingId,
    products: group.products,
    name: group.products[0]?.name || '',
    sku: group.products.map(p => p.sku).filter(Boolean).join(', '),
    target: group.target,
    available: group.products.reduce((s, p) => s + p.available, 0),
    reserved: group.products.reduce((s, p) => s + p.reserved, 0),
    bling_found: Boolean(saldo?.found),
    bling_deposit: before,
    bling_total: saldo ? toInt(saldo.total) : 0,
    diff,
    action: diff === 0 ? 'nada' : `balanço ${before} → ${group.target} (${diff > 0 ? 'entrada' : 'saída'} de ${Math.abs(diff)})`,
  };
}

function parseSaldos(json, depositId) {
  const map = new Map();
  for (const item of Array.isArray(json?.data) ? json.data : []) {
    const id = String(item?.produto?.id ?? '');
    if (!id) continue;
    const deps = Array.isArray(item.depositos) ? item.depositos : null;
    const dep = deps ? deps.find(d => String(d?.id) === String(depositId)) : null;
    const total = item.saldoFisicoTotal !== undefined ? toInt(item.saldoFisicoTotal) : (deps || []).reduce((s, d) => s + toInt(d?.saldoFisico), 0);
    map.set(id, { found: true, deposit: deps ? toInt(dep?.saldoFisico) : total, total });
  }
  return map;
}

// ── Banco (MySQL) ────────────────────────────────────────────────────────────
function createMysqlPhoneStore(pool, cfg) {
  let ready;
  let categoriesCache = { at: 0, ids: null };
  const ensureSchema = () => {
    if (!ready) ready = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS phone_bling_stock_sync_outbox (
        product_id CHAR(36) NOT NULL PRIMARY KEY,
        version BIGINT UNSIGNED NOT NULL DEFAULT 1,
        reason VARCHAR(255) NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        attempts INT UNSIGNED NOT NULL DEFAULT 0,
        next_attempt_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        last_error VARCHAR(1000) NULL,
        last_result VARCHAR(40) NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX pending_phone_bling (status, next_attempt_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query(`CREATE TABLE IF NOT EXISTS phone_bling_stock_sync_log (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        mode VARCHAR(10) NOT NULL,
        bling_id VARCHAR(40) NOT NULL,
        product_ids VARCHAR(400) NULL,
        reason VARCHAR(255) NULL,
        bling_before INT NULL,
        target INT NOT NULL,
        applied TINYINT NOT NULL DEFAULT 0,
        error VARCHAR(500) NULL,
        INDEX phone_bling_log_bling (bling_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    })().catch(error => { ready = undefined; throw error; });
    return ready;
  };
  async function phoneCategoryIds() {
    if (categoriesCache.ids && Date.now() - categoriesCache.at < 10 * 60_000) return categoriesCache.ids;
    const ids = new Set(cfg.categoryIds);
    for (let depth = 0; depth < 3; depth++) {
      const list = [...ids];
      const [rows] = await pool.query(`SELECT id FROM categories WHERE parent_id IN (${list.map(() => '?').join(',')})`, list);
      const before = ids.size;
      for (const r of rows || []) ids.add(String(r.id));
      if (ids.size === before) break;
    }
    categoriesCache = { at: Date.now(), ids: [...ids] };
    return categoriesCache.ids;
  }
  const productColumns = `p.id, p.name, p.sku, p.bling_id, p.status,
    (SELECT COUNT(*) FROM units u WHERE u.product_id = p.id AND u.status = 'available') AS available,
    (SELECT COUNT(*) FROM units u WHERE u.product_id = p.id AND u.status = 'reserved') AS reserved,
    EXISTS(SELECT 1 FROM products c WHERE c.parent_id = p.id) AS is_parent`;
  return {
    ensureSchema,
    async isPhoneProduct(productId) {
      if (!productId) return false;
      const cats = await phoneCategoryIds();
      const [rows] = await pool.query('SELECT category_id FROM products WHERE id = ? LIMIT 1', [productId]);
      return Boolean(rows?.[0] && cats.includes(String(rows[0].category_id)));
    },
    async listPhoneProducts() {
      const cats = await phoneCategoryIds();
      const [rows] = await pool.query(`SELECT ${productColumns} FROM products p
        WHERE p.category_id IN (${cats.map(() => '?').join(',')}) AND COALESCE(p.is_combo, 0) = 0`, cats);
      return rows || [];
    },
    async loadProductsForSync(productId) {
      const cats = await phoneCategoryIds();
      const [[own]] = await pool.query('SELECT id, bling_id, category_id FROM products WHERE id = ? LIMIT 1', [productId]);
      if (!own || !cats.includes(String(own.category_id))) return { notPhone: true, products: [] };
      const blingId = clean(own.bling_id, 40);
      const [rows] = blingId
        ? await pool.query(`SELECT ${productColumns} FROM products p WHERE p.bling_id = ?
            AND p.category_id IN (${cats.map(() => '?').join(',')}) AND COALESCE(p.is_combo, 0) = 0`, [blingId, ...cats])
        : await pool.query(`SELECT ${productColumns} FROM products p WHERE p.id = ?`, [productId]);
      return { products: rows || [] };
    },
    async maxUnitUpdatedAt() {
      const [[row]] = await pool.query('SELECT COALESCE(MAX(updated_at), NOW()) AS ts FROM units');
      return row.ts;
    },
    async changedUnitsSince(ts) {
      const cats = await phoneCategoryIds();
      const [rows] = await pool.query(`SELECT u.id, u.product_id, u.status, u.updated_at FROM units u
        JOIN products p ON p.id = u.product_id
        WHERE u.updated_at >= ? AND p.category_id IN (${cats.map(() => '?').join(',')})
        ORDER BY u.updated_at, u.id LIMIT 500`, [ts, ...cats]);
      return rows || [];
    },
    async enqueue(productId, reason, delaySeconds) {
      await ensureSchema();
      await pool.query(`INSERT INTO phone_bling_stock_sync_outbox (product_id, reason, status, attempts, next_attempt_at, last_error)
        VALUES (?, ?, 'pending', 0, DATE_ADD(NOW(3), INTERVAL ? SECOND), NULL)
        ON DUPLICATE KEY UPDATE version = version + 1, reason = VALUES(reason), status = 'pending', attempts = 0,
          next_attempt_at = VALUES(next_attempt_at), last_error = NULL, updated_at = NOW(3)`, [productId, clean(reason, 255), delaySeconds]);
    },
    async withLock(fn) {
      await ensureSchema();
      const db = await pool.getConnection();
      let locked = false;
      try {
        const [locks] = await db.query("SELECT GET_LOCK('mdv_phone_bling_stock_sync', 0) AS acquired");
        locked = Number(locks[0]?.acquired) === 1;
        if (!locked) return null;
        return await fn();
      } finally {
        if (locked) await db.query("SELECT RELEASE_LOCK('mdv_phone_bling_stock_sync')").catch(() => {});
        db.release();
      }
    },
    async claimNext() {
      await pool.query(`UPDATE phone_bling_stock_sync_outbox SET status = 'pending'
        WHERE status = 'processing' AND updated_at < DATE_SUB(NOW(3), INTERVAL 10 MINUTE)`);
      const [rows] = await pool.query(`SELECT product_id, version, attempts, reason FROM phone_bling_stock_sync_outbox
        WHERE status = 'pending' AND next_attempt_at <= NOW(3) ORDER BY next_attempt_at, product_id LIMIT 1`);
      const row = rows?.[0];
      if (!row) return null;
      const [r] = await pool.query(`UPDATE phone_bling_stock_sync_outbox SET status = 'processing', attempts = attempts + 1, updated_at = NOW(3)
        WHERE product_id = ? AND version = ? AND status = 'pending'`, [row.product_id, row.version]);
      return r.affectedRows ? row : null;
    },
    async complete(row, result) {
      await pool.query(`UPDATE phone_bling_stock_sync_outbox SET status = 'done', last_error = NULL, last_result = ?, updated_at = NOW(3)
        WHERE product_id = ? AND version = ?`, [clean(result, 40), row.product_id, row.version]);
    },
    async retry(row, message, delaySeconds, giveUp) {
      await pool.query(`UPDATE phone_bling_stock_sync_outbox SET status = ?, last_error = ?,
        next_attempt_at = DATE_ADD(NOW(3), INTERVAL ? SECOND), updated_at = NOW(3)
        WHERE product_id = ? AND version = ?`, [giveUp ? 'failed' : 'pending', clean(message, 1000), delaySeconds, row.product_id, row.version]);
    },
    async requeueFailed() {
      const [r] = await pool.query(`UPDATE phone_bling_stock_sync_outbox SET status = 'pending', attempts = 0, next_attempt_at = NOW(3), updated_at = NOW(3)
        WHERE status = 'failed'`);
      return Number(r?.affectedRows || 0);
    },
    async counts() {
      await ensureSchema();
      const [rows] = await pool.query(`SELECT status, COUNT(*) AS n, MAX(attempts) AS max_attempts FROM phone_bling_stock_sync_outbox GROUP BY status`);
      return rows || [];
    },
    // Na simulação, a mesma diferença não é registrada de novo por 6 h (a conferência roda toda hora).
    async log(entry) {
      await ensureSchema();
      if (entry.mode !== 'live' && !entry.error) {
        const [rows] = await pool.query(`SELECT bling_before, target, mode FROM phone_bling_stock_sync_log WHERE bling_id = ?
          AND created_at > DATE_SUB(NOW(3), INTERVAL 6 HOUR) ORDER BY id DESC LIMIT 1`, [entry.bling_id]);
        const last = rows?.[0];
        if (last && last.mode === entry.mode && Number(last.bling_before) === entry.bling_before && Number(last.target) === entry.target) return false;
      }
      await pool.query(`INSERT INTO phone_bling_stock_sync_log (mode, bling_id, product_ids, reason, bling_before, target, applied, error)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [entry.mode, entry.bling_id, clean(entry.product_ids, 400), clean(entry.reason, 255),
        entry.bling_before, entry.target, entry.applied ? 1 : 0, entry.error ? clean(entry.error, 500) : null]);
      return true;
    },
    async recentLog(limit = 50) {
      await ensureSchema();
      const [rows] = await pool.query(`SELECT * FROM phone_bling_stock_sync_log ORDER BY id DESC LIMIT ${clampInt(limit, 50, 1, 500)}`);
      return rows || [];
    },
  };
}

// ── Sincronização ────────────────────────────────────────────────────────────
function createPhoneBlingStockSync({ pool, getBlingAuthHeader, fetchImpl = globalThis.fetch, env = process.env, logger = console,
  notify = null, store = null } = {}) {
  const cfg = () => readConfig(env);
  const db = store || createMysqlPhoneStore(pool, readConfig(env));
  const state = { lastReconcile: null, lastPoll: null, lastError: null, depositId: null, depositAt: 0 };
  let watermark = null;
  let seenAtWatermark = new Set();
  let running = false;
  let timers = [];

  async function blingFetch(pathname, init = {}) {
    const auth = await getBlingAuthHeader();
    if (!auth) throw Object.assign(new Error('Bling desconectado (sem token).'), { retryable: true });
    const res = await fetchImpl(`${BLING_API}${pathname}`, {
      ...init,
      headers: { Authorization: auth, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15_000) : undefined,
    });
    const text = await res.text().catch(() => '');
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    if (!res.ok) {
      const detail = clean(json?.error?.description || json?.error?.message || text, 300);
      throw Object.assign(new Error(`Bling HTTP ${res.status}${detail ? `: ${detail}` : ''}`), { status: res.status });
    }
    return json;
  }

  async function resolveDeposit() {
    const c = cfg();
    if (c.depositId) return c.depositId;
    if (state.depositId && Date.now() - state.depositAt < 60 * 60_000) return state.depositId;
    const norm = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const wanted = norm(c.depositName);
    const list = (await blingFetch('/depositos?pagina=1&limite=100'))?.data || [];
    const found = list.find(d => norm(d?.descricao || d?.nome) === wanted) || list.find(d => norm(d?.descricao || d?.nome).includes(wanted)) || list[0];
    if (!found?.id) throw new Error('Nenhum depósito encontrado no Bling.');
    state.depositId = String(found.id);
    state.depositAt = Date.now();
    return state.depositId;
  }

  async function readSaldos(blingIds, depositId) {
    const all = new Map();
    const ids = [...new Set(blingIds.map(String))];
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50);
      const json = await blingFetch(`/estoques/saldos?${chunk.map(id => `idsProdutos[]=${encodeURIComponent(id)}`).join('&')}`);
      for (const [k, v] of parseSaldos(json, depositId)) all.set(k, v);
    }
    return all;
  }

  async function postBalance({ blingId, depositId, quantity, notes }) {
    await blingFetch('/estoques', {
      method: 'POST',
      body: JSON.stringify({ produto: { id: Number(blingId) }, deposito: { id: Number(depositId) }, operacao: 'B', quantidade: quantity, observacoes: notes }),
    });
  }

  // Um produto (e os outros com o mesmo bling_id): lê o Bling, compara, e grava o balanço só no modo live.
  async function syncProduct(productId, reason = 'ajuste') {
    const loaded = await db.loadProductsForSync(productId);
    if (loaded.notPhone) return { state: 'not_phone' };
    const { groups, noBling, skipped } = groupByBlingId(loaded.products);
    if (!groups.length) return { state: noBling.length ? 'sem_bling_id' : (skipped.length ? 'produto_pai' : 'sem_produto') };
    const group = groups[0];
    const depositId = await resolveDeposit();
    const saldo = (await readSaldos([group.blingId], depositId)).get(group.blingId);
    const plan = planGroup(group, saldo);
    if (plan.diff === 0) return { state: 'ok', plan };
    const mode = cfg().mode;
    const entry = { mode, bling_id: plan.bling_id, product_ids: plan.products.map(p => p.id).join(','), reason, bling_before: plan.bling_deposit, target: plan.target };
    if (mode !== 'live') {
      await db.log({ ...entry, applied: false });
      return { state: 'dry_run', plan };
    }
    try {
      await postBalance({ blingId: plan.bling_id, depositId, quantity: plan.target, notes: blingNotes(reason, plan.bling_deposit, plan.target) });
    } catch (error) {
      await db.log({ ...entry, applied: false, error: error.message }).catch(() => {});
      throw error;
    }
    await db.log({ ...entry, applied: true });
    return { state: 'applied', plan };
  }

  async function enqueue(productIds, reason = 'aparelho mudou de status', { delaySeconds } = {}) {
    const ids = [...new Set((productIds || []).map(v => String(v || '').trim()).filter(Boolean))];
    const delay = delaySeconds ?? cfg().debounceSeconds;
    for (const id of ids) await db.enqueue(id, clean(reason, 255) || 'aparelho mudou de status', delay);
    return { queued: ids.length };
  }

  async function tick() {
    if (running) return null;
    running = true;
    try {
      return await db.withLock(async () => {
        const row = await db.claimNext();
        if (!row) return null;
        try {
          const result = await syncProduct(row.product_id, row.reason);
          await db.complete(row, result.state);
          return { product_id: row.product_id, ...result };
        } catch (error) {
          const attempt = Number(row.attempts) + 1;
          const max = cfg().maxAttempts;
          const giveUp = attempt >= max;
          const delay = Math.min(1800, 10 * 2 ** Math.min(Number(row.attempts), 8));
          await db.retry(row, error.message, delay, giveUp);
          logger.warn?.(`[phone-bling-sync] ${giveUp ? 'desistiu' : 'nova tentativa depois'}`, { product_id: row.product_id, attempt, error: clean(error.message, 300) });
          if (giveUp && typeof notify === 'function') {
            await Promise.resolve(notify(comAgente('celulares', [`⚠️ *Estoque de celular não foi para o Bling*`, `Produto ${row.product_id} parou depois de ${attempt} tentativas.`, ...linhas('Motivo: ', clean(error.message, 300))].join('\n')))).catch(() => {}); // agentes-identificados-v1
          }
          return { product_id: row.product_id, state: giveUp ? 'failed' : 'retry', error: error.message };
        }
      });
    } catch (error) {
      state.lastError = error.message;
      logger.error?.('[phone-bling-sync] worker falhou:', error.message);
      return null;
    } finally {
      running = false;
    }
  }

  // Vigia de aparelhos: pega toda mudança em units (entrada, venda, cancelamento, baixa, devolução, ocultar).
  async function pollUnits() {
    const ms = v => (v instanceof Date ? v.getTime() : new Date(v).getTime());
    try {
      if (watermark === null) {
        // Começa do agora: o que já estava lá é coberto pela conferência periódica.
        watermark = await db.maxUnitUpdatedAt();
        seenAtWatermark = new Set((await db.changedUnitsSince(watermark)).map(r => `${r.id}:${ms(r.updated_at)}`));
        return { queued: 0 };
      }
      const rows = await db.changedUnitsSince(watermark);
      const wm = ms(watermark);
      const key = r => `${r.id}:${ms(r.updated_at)}`;
      const byProduct = new Map();
      let maxMs = wm;
      let maxRaw = watermark;
      for (const r of rows) {
        if (ms(r.updated_at) === wm && seenAtWatermark.has(key(r))) continue;
        if (!byProduct.has(r.product_id)) byProduct.set(r.product_id, new Set());
        byProduct.get(r.product_id).add(STATUS_LABEL[r.status] || r.status);
        if (ms(r.updated_at) > maxMs) { maxMs = ms(r.updated_at); maxRaw = r.updated_at; }
      }
      const atMax = rows.filter(r => ms(r.updated_at) === maxMs).map(key);
      seenAtWatermark = maxMs === wm ? new Set([...seenAtWatermark, ...atMax]) : new Set(atMax);
      watermark = maxRaw;
      for (const [productId, labels] of byProduct) await enqueue([productId], `aparelho mudou (${[...labels].join(', ')})`);
      state.lastPoll = new Date().toISOString();
      return { queued: byProduct.size };
    } catch (error) {
      state.lastError = error.message;
      logger.warn?.('[phone-bling-sync] vigia de aparelhos falhou:', error.message);
      return { queued: 0, error: error.message };
    }
  }

  // Conferência completa. enqueueDiffs=false é a prévia (só leitura, nada vai para a fila).
  async function reconcile({ enqueueDiffs = true } = {}) {
    const products = await db.listPhoneProducts();
    const { groups, noBling, skipped } = groupByBlingId(products);
    const depositId = groups.length ? await resolveDeposit() : null;
    const saldos = groups.length ? await readSaldos(groups.map(g => g.blingId), depositId) : new Map();
    const plans = groups.map(g => planGroup(g, saldos.get(g.blingId))).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.name.localeCompare(b.name));
    const diffs = plans.filter(p => p.diff !== 0);
    if (enqueueDiffs) for (const p of diffs) await enqueue([p.products[0].id], 'conferência periódica', { delaySeconds: 0 });
    const report = {
      mode: cfg().mode,
      deposit_id: depositId,
      checked_at: new Date().toISOString(),
      groups: plans.length,
      differences: diffs.length,
      plans,
      no_bling_id: noBling.filter(p => p.available + p.reserved > 0 || p.status === 'active'),
      skipped,
    };
    state.lastReconcile = { at: report.checked_at, groups: report.groups, differences: report.differences, enqueued: enqueueDiffs };
    return report;
  }

  // Sem eco: para celular, um total vindo de fora (webhook/prices-stock do Bling) não mexe no saldo local.
  // Devolve null quando não é celular (o chamador segue o fluxo normal).
  async function guardExternalStock(productId, { reason = 'external_stock_sync', syncProductStock } = {}) {
    if (!(await db.isPhoneProduct(productId))) return null;
    const stock = typeof syncProductStock === 'function' ? await syncProductStock(productId) : null;
    if (cfg().reconcile !== 'off') await enqueue([productId], `Bling/externo tentou mudar o saldo (${clean(reason, 60)})`).catch(() => {});
    return { ok: true, skipped: 'mdv_phone_stock_source', appliedDelta: 0, product_id: productId, stock_quantity: stock };
  }

  function register(fastify, { preHandler }) {
    fastify.get('/api/phone-bling-sync/status', { preHandler }, async () => ({
      mode: cfg().mode, config: { ...cfg(), depositId: cfg().depositId || state.depositId || null },
      queue: await db.counts(), state,
    }));
    fastify.get('/api/phone-bling-sync/preview', { preHandler }, async () => reconcile({ enqueueDiffs: false }));
    fastify.post('/api/phone-bling-sync/reconcile', { preHandler }, async () => {
      const r = await reconcile({ enqueueDiffs: true });
      return { mode: r.mode, groups: r.groups, differences: r.differences, enqueued: r.differences };
    });
    fastify.post('/api/phone-bling-sync/requeue', { preHandler }, async () => ({ requeued: await db.requeueFailed() }));
    fastify.get('/api/phone-bling-sync/log', { preHandler }, async (req) => db.recentLog(req.query?.limit));
  }

  async function start() {
    await db.ensureSchema();
    const c = cfg();
    const every = (fn, ms) => { const t = setInterval(() => void fn(), ms); t.unref?.(); timers.push(t); };
    every(tick, 3000);
    every(pollUnits, 15_000);
    if (c.reconcile !== 'off') {
      every(() => reconcile({ enqueueDiffs: true }).catch(e => { state.lastError = e.message; logger.warn?.('[phone-bling-sync] conferência falhou:', e.message); }), c.reconcileEveryMs);
      const first = setTimeout(() => void reconcile({ enqueueDiffs: true }).catch(e => { state.lastError = e.message; }), 120_000);
      first.unref?.(); timers.push(first);
    }
    void pollUnits();
    logger.info?.(`[phone-bling-sync] iniciado em modo ${c.mode}; conferência ${c.reconcile === 'off' ? 'desligada (só movimentação de estoque)' : 'ligada'}`);
  }
  function stop() { for (const t of timers) { clearInterval(t); clearTimeout(t); } timers = []; }

  return { enqueue, tick, pollUnits, reconcile, syncProduct, guardExternalStock, register, start, stop, config: cfg };
}

module.exports = {
  createPhoneBlingStockSync, createMysqlPhoneStore, readConfig, planGroup, groupByBlingId, parseSaldos, blingNotes,
  SMARTPHONES_CATEGORY_ID, TABLETS_CATEGORY_ID, COUNTED_STATUSES,
};
