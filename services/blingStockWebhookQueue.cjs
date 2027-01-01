const crypto = require('node:crypto');
const { comAgente } = require('./marketplaceSalesGroup.cjs'); // agentes-identificados-v1
const { linhas } = require('./agentText.cjs'); // texto-curto-v1

// webhook_logs is an audit trail, not a retry queue: its inserts are best effort.
// This inbox must commit before acknowledging delivery to Bling.
// bling-stock-inbox-v2: depois de maxAttempts falhas o aviso para (status failed) e sai um resumo (notify) com o motivo.
/** 📥 Precisa de você (Telegram), pelo caminho dos avisos dos agentes. Fora do servidor (sem chave) = null. */
const avisoPrecisa = process.env.MDV_MONITOR_KEY && !process.env.MDV_TESTE ? async (text) => {
  const r = await fetch(`http://127.0.0.1:${process.env.PORT || 4000}/agent/monitor/alert`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-agent-key': String(process.env.MDV_MONITOR_KEY) }, body: JSON.stringify({ grupo: 'precisa', text }), signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`aviso respondeu ${r.status}`);
} : null;
/** Nome do produto no Bling, com o acesso que a API mantém renovado (só leitura). */
const nomePeloBling = (pool) => async (id) => {
  if (process.env.MDV_TESTE || !process.env.MDV_MONITOR_KEY) return null;
  const [[s]] = await pool.query('SELECT bling_access_token AS t FROM company_settings LIMIT 1'); if (!s?.t) return null;
  const r = await fetch(`https://api.bling.com.br/Api/v3/produtos/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${s.t}` }, signal: AbortSignal.timeout(10000) });
  return r.ok ? String((await r.json())?.data?.nome || '').slice(0, 160) || null : null;
};
function createBlingStockWebhookQueue({ pool, processEvent, logger = console, intervalMs = 2000, maxAttempts = 40, notify = null, reportEveryMs = 30 * 60_000, notifyPrecisa = avisoPrecisa, nomeNoBling = nomePeloBling(pool) }) {
  let reportTimer;
  let running = false;
  let timer;
  let ready;
  function ensureSchema() {
    if (!ready) ready = pool.query(`CREATE TABLE IF NOT EXISTS bling_stock_webhook_inbox (
      id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      payload JSON NOT NULL, request_context JSON NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'pending', attempts INT NOT NULL DEFAULT 0,
      next_attempt_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      received_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      last_error VARCHAR(1000) NULL,
      INDEX pending_events (status, next_attempt_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
      .catch(error => { ready = undefined; throw error; });
    return ready;
  }
  async function enqueue(request) {
    await ensureSchema();
    const payload = request.body;
    const eventId = payload.eventId || payload.idEvento;
    const identity = eventId ? `event:${eventId}` : JSON.stringify(payload);
    const id = crypto.createHash('sha256').update(identity).digest('hex');
    const context = { url: request.url, query: request.query || {}, protocol: request.protocol,
      headers: { host: request.headers?.host } };
    let duplicate = false;
    try {
      await pool.query(`INSERT INTO bling_stock_webhook_inbox (id,payload,request_context)
        VALUES (?,?,?)`, [id, JSON.stringify(payload), JSON.stringify(context)]);
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      duplicate = true;
    }
    return { ok: true, queued: true, duplicate, receipt: id };
  }
  async function tick() {
    if (running) return;
    running = true;
    let db;
    let locked = false;
    try {
      await ensureSchema();
      db = await pool.getConnection();
      const [locks] = await db.query("SELECT GET_LOCK('mdv_bling_stock_webhook',0) AS acquired");
      locked = Number(locks[0]?.acquired) === 1;
      if (!locked) return;
      // A process killed after claiming a receipt must not lose that receipt.
      await db.query(`UPDATE bling_stock_webhook_inbox SET status='pending'
        WHERE status='processing' AND updated_at < DATE_SUB(NOW(3), INTERVAL 10 MINUTE)`);
      const [rows] = await db.query(`SELECT id,payload,request_context,attempts FROM bling_stock_webhook_inbox
        WHERE status='pending' AND next_attempt_at<=NOW(3) ORDER BY received_at,id LIMIT 1`);
      if (!rows.length) return;
      const row = rows[0];
      await db.query(`UPDATE bling_stock_webhook_inbox SET status='processing',attempts=attempts+1,updated_at=NOW(3) WHERE id=?`, [row.id]);
      try {
        const decode = value => typeof value === 'string' ? JSON.parse(value) : value;
        const result = await processEvent({ ...decode(row.request_context), method: 'POST', body: decode(row.payload) });
        if (!result || result.ok !== true) throw new Error(result?.error || result?.reason || result?.message || 'Stock processing failed');
        // shopee-kit-stock-skip-v1: sucesso com observação (ex.: "Shopee: ... pulado: kit (estoque vem do avulso X)") fica registrado; sem ela, NULL.
        const note = result.note ? String(result.note).slice(0, 1000) : null;
        await db.query(`UPDATE bling_stock_webhook_inbox SET status='done',last_error=?,updated_at=NOW(3) WHERE id=?`, [note, row.id]);
      } catch (error) {
        const attempt = Number(row.attempts) + 1;
        const giveUp = attempt >= maxAttempts;
        const delay = Math.min(900, 5 * 2 ** Math.min(Number(row.attempts), 8));
        await db.query(`UPDATE bling_stock_webhook_inbox SET status=?,last_error=?,
          next_attempt_at=DATE_ADD(NOW(3),INTERVAL ? SECOND),updated_at=NOW(3) WHERE id=?`,
        [giveUp ? 'failed' : 'pending', String(error.message).slice(0, 1000), delay, row.id]);
        if (giveUp) logger.warn('[bling-stock-inbox] Gave up after max attempts', { receipt: row.id, attempt, error: String(error.message).slice(0, 300) });
        else logger.warn('[bling-stock-inbox] Processing failed; receipt retained for retry', { receipt: row.id, attempt, error: String(error.message).slice(0, 300) });
      }
    } catch (error) {
      logger.error('[bling-stock-inbox] Worker failed:', error.message);
    } finally {
      if (locked) await db.query("SELECT RELEASE_LOCK('mdv_bling_stock_webhook')").catch(() => {});
      db?.release();
      running = false;
    }
  }
  // marta-produto-novo-v1 (01/01/2027, Nº 6646, dono: "3 sim"): "não está cadastrado" não é erro de estoque, é produto que ainda não entrou no MdV.
  // Já entrou → manda o estoque de novo para a fila, sem aviso. Cor nova parada → a Entrada já avisou com o motivo. Já avisado → não repete.
  // O que sobra sai com SKU, nome, estoque, link do Bling e o que fazer, em 📥 Precisa de você (não no grupo das vendas).
  async function produtosNovos(rows, decode) {
    const out = { resto: [], novos: [], calados: [], refila: [] }; const vistos = new Map();
    for (const row of rows) {
      if (!/não está cadastrado no MdV/i.test(String(row.last_error || ''))) { out.resto.push(row); continue; }
      const data = decode(row.payload)?.data || {}; const blingId = String(data.produto?.id || (String(row.last_error).match(/\d{8,}/) || [])[0] || '');
      if (!blingId) { out.resto.push(row); continue; }
      if (!vistos.has(blingId)) {
        const um = async (sql, p) => { const [r] = await pool.query(sql, p); return Array.isArray(r) ? r : []; };
        let destino = 'novos';
        if ((await um('SELECT id FROM products WHERE bling_id = ? LIMIT 1', [blingId])).length) destino = 'refila';
        else if ((await um("SELECT bling_id FROM mdv_entrada_cor_auto WHERE bling_id = ? AND estado IN ('parado','erro') LIMIT 1", [blingId]).catch(() => [])).length) destino = 'calados';
        else if ((await um("SELECT id FROM bling_stock_webhook_inbox WHERE status = 'failed_notified' AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.data.produto.id')) = ? LIMIT 1", [blingId])).length) destino = 'calados';
        vistos.set(blingId, { destino, blingId, sku: data.produto?.codigo || '', estoque: data.saldoFisicoTotal ?? null });
      }
      const v = vistos.get(blingId); if (data.produto?.codigo) v.sku = data.produto.codigo; if (data.saldoFisicoTotal != null) v.estoque = data.saldoFisicoTotal;
      out[v.destino === 'novos' ? 'calados' : v.destino].push(row);
    }
    out.novos = [...vistos.values()].filter(v => v.destino === 'novos'); return out;
  }
  const marcar = (rows, sql) => rows.length ? pool.query(`UPDATE bling_stock_webhook_inbox SET ${sql} WHERE id IN (${rows.map(() => '?').join(',')})`, rows.map(r => r.id)) : null;
  async function avisoProdutosNovos(novos) {
    for (const v of novos) if (typeof nomeNoBling === 'function') v.nome = await Promise.resolve(nomeNoBling(v.blingId)).catch(() => null);
    const l = [`🆕 *Produto do Bling que ainda não está no MdV*`];
    for (const v of novos.slice(0, 10)) l.push('', `📦 ${v.nome || v.sku || v.blingId}`, ...(v.sku ? [`SKU: ${v.sku}`] : []), ...(v.estoque != null ? [`Estoque no Bling: ${v.estoque}`] : []), `🔗 https://app.bling.com.br/produtos/${v.blingId}`);
    if (novos.length > 10) l.push('', `… e mais ${novos.length - 10} produto(s).`);
    l.push('', 'Por quê: sem o cadastro, o estoque não chega ao site nem aos anúncios.', 'O que fazer: dê entrada pela tela Entrada, e o estoque vai sozinho.', 'Se ele não é para o MdV, pode ignorar: não aviso de novo.');
    await (notifyPrecisa || notify)(comAgente('marta', l.join('\n')));
  }
  // Um aviso por produto do Bling, agrupado: o que desistiu desde o último resumo.
  async function report() {
    if (typeof notify !== 'function') return { sent: 0 };
    await ensureSchema();
    const [todas] = await pool.query(`SELECT id, payload, last_error FROM bling_stock_webhook_inbox WHERE status='failed' ORDER BY received_at LIMIT 500`);
    if (!todas.length) return { sent: 0 };
    const decode = value => typeof value === 'string' ? JSON.parse(value) : value;
    const { resto: rows, novos, calados, refila } = await produtosNovos(todas, decode);
    await marcar(refila, "status='pending',attempts=0,next_attempt_at=NOW(3),updated_at=NOW(3)");
    if (novos.length) await avisoProdutosNovos(novos);
    await marcar(calados, "status='failed_notified'");
    if (!rows.length) return { sent: novos.length ? 1 : 0, receipts: todas.length, novos: novos.length, refila: refila.length };
    const byProduct = new Map();
    for (const row of rows) {
      const data = decode(row.payload)?.data || {};
      const key = String(data.produto?.id || data.produto?.codigo || '?');
      const entry = byProduct.get(key) || { count: 0, error: '' };
      entry.count += 1; entry.error = String(row.last_error || entry.error || '');
      byProduct.set(key, entry);
    }
    const lines = ['⚠️ *Estoque do Bling não repassado*', `${rows.length} aviso(s) pararam depois de ${maxAttempts} tentativas.`, ''];
    for (const [blingId, { count, error }] of [...byProduct].slice(0, 25)) lines.push(...linhas(`• Bling ${blingId} (${count}x): `, error.slice(0, 220)));
    if (byProduct.size > 25) lines.push(`… e mais ${byProduct.size - 25} produto(s).`);
    lines.push('', 'Depois de corrigir, dá para mandar de novo para a fila.');
    await (notifyPrecisa || notify)(comAgente('marta', lines.join('\n'))); // agentes-identificados-v1
    await pool.query(`UPDATE bling_stock_webhook_inbox SET status='failed_notified' WHERE id IN (${rows.map(() => '?').join(',')})`, rows.map(r => r.id));
    return { sent: 1, receipts: rows.length };
  }
  // Volta para a fila o que desistiu (todos ou só alguns produtos do Bling).
  async function requeue({ blingIds = [] } = {}) {
    await ensureSchema();
    const ids = (Array.isArray(blingIds) ? blingIds : []).map(String).filter(Boolean);
    const filter = ids.length ? ` AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.data.produto.id')) IN (${ids.map(() => '?').join(',')})` : '';
    const [result] = await pool.query(`UPDATE bling_stock_webhook_inbox SET status='pending',attempts=0,next_attempt_at=NOW(3),updated_at=NOW(3)
      WHERE status IN ('failed','failed_notified')${filter}`, ids);
    return { requeued: Number(result?.affectedRows || 0) };
  }
  function register(fastify, { requireAdminBearerToken }) {
    fastify.post('/api/bling-stock-inbox/requeue', { preHandler: requireAdminBearerToken }, async (request) => requeue({ blingIds: request.body?.bling_ids }));
    fastify.get('/api/bling-stock-inbox/status', { preHandler: requireAdminBearerToken }, async () => {
      await ensureSchema();
      const [rows] = await pool.query(`SELECT status, COUNT(*) n, MAX(attempts) max_attempts FROM bling_stock_webhook_inbox GROUP BY status`);
      return { rows };
    });
  }
  async function start() {
    await ensureSchema();
    timer = setInterval(() => void tick(), intervalMs);
    timer.unref?.();
    if (typeof notify === 'function') {
      reportTimer = setInterval(() => void report().catch(error => logger.warn('[bling-stock-inbox] report failed:', error.message)), reportEveryMs);
      reportTimer.unref?.();
    }
  }
  function stop() { clearInterval(timer); clearInterval(reportTimer); }
  return { enqueue, tick, start, stop, report, requeue, register };
}

function isBlingStockEvent(body) {
  const event = String(body?.event || body?.evento || '').toLowerCase();
  return event.includes('stock') || event.includes('estoque') || event.includes('movimentacao');
}

module.exports = { createBlingStockWebhookQueue, isBlingStockEvent };
