'use strict';
// stock-auditor-v1 (02/12/2026): "Estela do Estoque" — Auditor de Estoque do MdV.
// Fase 1: só ENXERGA e PROPÕE. Nada aqui muda estoque, venda, aparelho ou Bling.
// - Auditoria completa (todas as regras) a cada 30 min; saldo do Bling lido a cada 3 h.
// - Grupo próprio no WhatsApp (nome configurável), pelo número do robô (Evolution), com uma mensagem por venda nova
//   (PDV, site e marketplaces) e um resumo à noite só quando há novidade. Primeira rodada: um único resumo, sem histórico.
const crypto = require('node:crypto');
const core = require('./stockAuditCore.cjs');
const { loadAuditData, normRows } = require('./stockAuditData.cjs');
const { sendWithDivisor, DIVISOR_DELAY_MS, semMeioEmoji, comAgente, SKIP_STATUS } = require('./marketplaceSalesGroup.cjs');

const SITE = 'https://www.mercadodovale.com.br';
const PAGE = `${SITE}/admin/estoque/auditoria`;
const DEFAULT_GROUP_NAME = '📦 Estela do Estoque';
const AGENT_NAME = 'Estela do Estoque';
const parse = (v, fb) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v); } catch { return fb; } };
const sha = (t) => crypto.createHash('sha1').update(String(t)).digest('hex');
const isoDay = (t) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'America/Recife' });
const recifeHour = (t) => Number(new Date(t).toLocaleString('en-US', { timeZone: 'America/Recife', hour: '2-digit', hour12: false })) % 24;

function summaryMessage({ summary, novos = null, titulo, link = PAGE }) {
  // avisos-organizados-v1 (05/12/2026): título; números; tipos; link — com linha em branco entre os blocos.
  const lines = [titulo || `🔎 *${AGENT_NAME} · resumo do estoque*`, ''];
  if (novos != null) lines.push(`🆕 Novidades desde o último resumo: *${novos}*`);
  lines.push(`📋 Divergências abertas: *${summary.total}*`, '');
  const order = Object.keys(core.TYPES);
  for (const type of order) {
    const n = summary.por_tipo[type];
    if (n) lines.push(`• ${core.TYPES[type].titulo}: ${n}`);
  }
  lines.push('', `🔗 ${link}`);
  return lines.join('\n');
}

function createStockAuditor({ pool, getBlingBalances = null, evolution = {}, fetchImpl = globalThis.fetch, now = () => Date.now(),
  logger = console, blingEveryMs = 3 * 3600e3, divisorDelayMs = DIVISOR_DELAY_MS } = {}) {
  const evo = {
    url: String(evolution.url ?? process.env.EVOLUTION_SERVER_URL ?? '').replace(/\/+$/, ''),
    key: evolution.key ?? process.env.EVOLUTION_API_KEY ?? '',
    instance: evolution.instance ?? process.env.N8N_BOT_EVOLUTION_INSTANCE_NAME ?? '',
  };
  let ready = null;
  let running = false;
  let salesRunning = false;
  let blingCache = { at: 0, map: null, error: null };
  let last = null;

  function ensure() {
    if (!ready) ready = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS stock_audit_config (k VARCHAR(60) PRIMARY KEY, v TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4`);
      await pool.query(`CREATE TABLE IF NOT EXISTS stock_audit_findings (
        fkey CHAR(40) PRIMARY KEY, type VARCHAR(40) NOT NULL, grupo CHAR(1) NOT NULL, severidade VARCHAR(12) NOT NULL,
        product_id CHAR(36) NULL, sale_id CHAR(36) NULL, unit_id CHAR(36) NULL, data JSON NOT NULL,
        first_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, last_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        resolved_at DATETIME NULL, INDEX idx_saf_open (resolved_at, type), INDEX idx_saf_first (first_seen)
      ) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query(`CREATE TABLE IF NOT EXISTS stock_audit_sale_checks (
        ref VARCHAR(190) PRIMARY KEY, canal VARCHAR(20) NOT NULL, occurred_at DATETIME NULL, status VARCHAR(12) NOT NULL,
        message TEXT NULL, sent TINYINT NOT NULL DEFAULT 0, checked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_sasc_checked (checked_at)
      ) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }
  async function config() {
    await ensure();
    const [rows] = await pool.query('SELECT k, v FROM stock_audit_config');
    return Object.fromEntries((rows || []).map((r) => [r.k, r.v]));
  }
  async function setConfig(k, v) { await ensure(); await pool.query('INSERT INTO stock_audit_config (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, String(v)]); }

  async function evoFetch(path, init = {}) {
    if (!evo.url || !evo.key || !evo.instance || typeof fetchImpl !== 'function') throw new Error('Evolution não configurada.');
    const res = await fetchImpl(`${evo.url}${path}`, { ...init, headers: { apikey: evo.key, 'Content-Type': 'application/json', ...(init.headers || {}) }, signal: AbortSignal.timeout(25000) });
    const text = await res.text().catch(() => '');
    if (!res.ok) throw new Error(`Evolution respondeu ${res.status}: ${text.slice(0, 200)}`);
    return parse(text, {});
  }
  async function send(text) {
    const cfg = await config();
    if (!cfg.group_jid || cfg.enabled === '0') return false;
    // agentes-identificados-v1 + divisor-separado-v1: aviso assinado pela Estela; o divisor vai numa mensagem só dele, logo depois.
    const post = async (jid, texto) => { await evoFetch(`/message/sendText/${encodeURIComponent(evo.instance)}`, { method: 'POST', body: JSON.stringify({ number: jid, text: texto }) }); return true; };
    await sendWithDivisor(post, cfg.group_jid, semMeioEmoji(comAgente('estela', text)), { divisorDelayMs, logger });
    return true;
  }

  async function blingBalances({ force = false } = {}) {
    if (typeof getBlingBalances !== 'function') return null;
    if (!force && blingCache.map && now() - blingCache.at < blingEveryMs) return blingCache.map;
    try {
      const [rows] = await pool.query('SELECT bling_id FROM products WHERE bling_id IS NOT NULL');
      const map = await getBlingBalances(rows.map((r) => String(r.bling_id)));
      blingCache = { at: now(), map: map instanceof Map ? map : null, error: null };
    } catch (e) {
      blingCache = { ...blingCache, error: e.message };
      logger.warn?.(`[stock-auditor] saldo do Bling: ${e.message}`);
    }
    return blingCache.map;
  }

  // Roda todas as regras e guarda o que está aberto/resolvido. Só escreve nas tabelas do próprio auditor.
  async function run({ forceBling = false } = {}) {
    if (running) return { skipped: 'rodando' };
    running = true;
    const t0 = now();
    try {
      await ensure();
      const balances = await blingBalances({ force: forceBling });
      const data = await loadAuditData(pool, { blingBalances: balances, now: now() });
      const findings = core.auditStock(data);
      const keys = new Set();
      for (const f of findings) {
        const fkey = sha(f.key);
        keys.add(fkey);
        await pool.query(`INSERT INTO stock_audit_findings (fkey, type, grupo, severidade, product_id, sale_id, unit_id, data)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE severidade = VALUES(severidade), data = VALUES(data),
          last_seen = CURRENT_TIMESTAMP, resolved_at = NULL`,
        [fkey, f.type, f.grupo, f.severidade, f.product_id || null, f.sale_id || null, f.unit_id || null, JSON.stringify(f)]);
      }
      const [open] = await pool.query('SELECT fkey FROM stock_audit_findings WHERE resolved_at IS NULL');
      const gone = open.map((r) => r.fkey).filter((k) => !keys.has(k));
      for (let i = 0; i < gone.length; i += 200) {
        const chunk = gone.slice(i, i + 200);
        await pool.query(`UPDATE stock_audit_findings SET resolved_at = CURRENT_TIMESTAMP WHERE fkey IN (${chunk.map(() => '?').join(',')})`, chunk);
      }
      last = { at: new Date(now()).toISOString(), ms: now() - t0, summary: core.summarize(findings), resolved: gone.length,
        bling: { lido_em: blingCache.at ? new Date(blingCache.at).toISOString() : null, erro: blingCache.error, produtos: balances?.size || 0 } };
      await setConfig('last_run', JSON.stringify(last));
      return last;
    } finally { running = false; }
  }

  async function list({ includeResolved = false } = {}) {
    await ensure();
    const [rows] = await pool.query(`SELECT fkey, type, grupo, severidade, data, first_seen, last_seen, resolved_at FROM stock_audit_findings
      ${includeResolved ? 'WHERE resolved_at IS NULL OR resolved_at > NOW() - INTERVAL 7 DAY' : 'WHERE resolved_at IS NULL'} ORDER BY first_seen DESC LIMIT 3000`);
    return normRows(rows).map((r) => ({ ...parse(r.data, {}), id: r.fkey, first_seen: r.first_seen, last_seen: r.last_seen, resolved_at: r.resolved_at }));
  }

  // Lista para a contagem física dos celulares/tablets disponíveis.
  async function countList() {
    const [rows] = await pool.query(`SELECT u.id, u.imei_1, u.imei_2, u.imei, u.serial, u.created_at, p.name, p.sku, p.category_id,
        JSON_UNQUOTE(JSON_EXTRACT(p.specs, '$.color')) AS color, l.name AS location_name, d.name AS deposit_name
      FROM units u JOIN products p ON p.id = u.product_id LEFT JOIN stock_locations l ON l.id = u.location_id LEFT JOIN stock_deposits d ON d.id = u.deposit_id
      WHERE u.status = 'available' ORDER BY p.name, u.created_at`).catch(async () => {
      const [r] = await pool.query(`SELECT u.id, u.imei_1, u.imei_2, u.imei, u.serial, u.created_at, p.name, p.sku, NULL AS color, l.name AS location_name, d.name AS deposit_name
        FROM units u JOIN products p ON p.id = u.product_id LEFT JOIN stock_locations l ON l.id = u.location_id LEFT JOIN stock_deposits d ON d.id = u.deposit_id
        WHERE u.status = 'available' ORDER BY p.name, u.created_at`); return [r];
    });
    const [idle] = await pool.query(`SELECT unit_id FROM stock_audit_findings WHERE resolved_at IS NULL AND type = 'aparelho_parado'`).catch(() => [[]]);
    const idleSet = new Set(idle.map((r) => r.unit_id));
    return normRows(rows).map((r) => ({ modelo: r.name, sku: r.sku, cor: r.color || '', imei: r.imei_1 || r.imei || r.serial || '', imei_2: r.imei_2 || '',
      local: [r.deposit_name, r.location_name].filter(Boolean).join(' / '), entrada: String(r.created_at || '').slice(0, 10), suspeito: idleSet.has(r.id) }));
  }

  // ── Conferência de cada venda nova ──
  async function recentSales(sinceHours = 48) {
    const out = [];
    const q = async (sql, params) => [normRows((await pool.query(sql, params))[0])];
    const [sales] = await q(`SELECT id, customer_id, total, payment_status, created_at FROM sales
      WHERE created_at > NOW() - INTERVAL ? HOUR AND payment_status IN ('paid','partial')`, [sinceHours]);
    if (sales.length) {
      const ids = sales.map((s) => s.id);
      const [items] = await pool.query(`SELECT sale_id, product_id, product_name, product_sku, quantity, imei, serialized_unit_id FROM sale_items WHERE sale_id IN (${ids.map(() => '?').join(',')})`, ids);
      const [moves] = await pool.query(`SELECT reference_id, product_id, quantity FROM stock_location_movements WHERE reference_type = 'sale' AND movement_type = 'sale'
        AND reference_id IN (${ids.map(() => '?').join(',')})`, ids);
      for (const s of sales) out.push({ canal: 'pdv', ref: `pdv:${s.id}`, ref_label: `#${s.id.slice(0, 8).toUpperCase()}`, id: s.id, quando: s.created_at, cliente_id: s.customer_id,
        total: Number(s.total), itens: items.filter((i) => i.sale_id === s.id).map((i) => ({ product_id: i.product_id, sku: i.product_sku, nome: i.product_name, quantidade: i.quantity,
          serialized_unit_id: i.serialized_unit_id, imei: i.imei })), localMoves: moves.filter((m) => m.reference_id === s.id) });
    }
    const [orders] = await q(`SELECT id, total, created_at, updated_at FROM orders WHERE payment_status = 'paid' AND storefront = 'mercado_do_vale'
      AND updated_at > NOW() - INTERVAL ? HOUR`, [sinceHours]).catch(() => [[]]);
    for (const o of orders) {
      const [items] = await pool.query('SELECT product_id, product_name, product_sku, quantity FROM order_items WHERE order_id = ?', [o.id]);
      const [moves] = await pool.query(`SELECT product_id, quantity FROM stock_location_movements WHERE reference_type = 'order' AND movement_type = 'sale' AND reference_id = ?`, [o.id]);
      out.push({ canal: 'site', ref: `site:${o.id}`, ref_label: `#${o.id.slice(0, 8).toUpperCase()}`, id: o.id, quando: o.created_at, total: Number(o.total),
        itens: items.map((i) => ({ product_id: i.product_id, sku: i.product_sku, nome: i.product_name, quantidade: i.quantity })), localMoves: moves });
    }
    const [mk] = await q(`SELECT channel, connection_id, external_id, occurred_at, status, sale_json FROM marketplace_sales_cache
      WHERE occurred_at > NOW() - INTERVAL ? HOUR`, [sinceHours]);
    const { channelLabel } = require('./marketplaceSalesGroup.cjs');
    for (const r of mk) {
      if (SKIP_STATUS.test(String(r.status || '').trim())) continue;
      const sale = parse(r.sale_json, {});
      out.push({ canal: 'marketplace', label: channelLabel(r.channel, r.connection_id), ref: `mk:${r.channel}:${r.connection_id}:${r.external_id}`, ref_label: r.external_id,
        quando: r.occurred_at, total: Number(sale.total_cents || 0) / 100,
        itens: (sale.details?.items || []).map((i) => ({ sku: i.sku, nome: [i.name, i.variation].filter(Boolean).join(' - '), quantidade: i.quantity })), localMoves: [] });
    }
    return out.sort((a, b) => core.ms(a.quando) - core.ms(b.quando));
  }

  async function saleContext(sinceHours = 60) {
    const [products] = await pool.query('SELECT id, sku, name, category_id, track_inventory, is_combo, bling_id FROM products');
    const [units] = await pool.query('SELECT id, product_id, status, imei, imei_1, imei_2, serial, sale_id FROM units');
    const [events] = [normRows((await pool.query(`SELECT JSON_UNQUOTE(JSON_EXTRACT(payload,'$.eventId')) AS event_id, JSON_UNQUOTE(JSON_EXTRACT(payload,'$.data.produto.id')) AS bling_id,
        JSON_EXTRACT(payload,'$.data.quantidade') AS qty, MIN(received_at) AS at FROM webhook_logs
      WHERE source = 'bling-webhook' AND received_at > NOW() - INTERVAL ? HOUR AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.data.operacao')) = 'S'
      GROUP BY event_id, bling_id, qty`, [sinceHours]))[0])];
    const unitProducts = new Set(units.map((u) => u.product_id));
    return {
      products: new Map(products.map((p) => [p.id, p])),
      productsBySku: new Map(products.filter((p) => p.sku).map((p) => [String(p.sku).trim().toUpperCase(), p])),
      unitsById: new Map(units.map((u) => [u.id, u])),
      serialProductIds: new Set(products.filter((p) => core.SERIAL_CATEGORY_IDS.has(String(p.category_id)) || unitProducts.has(p.id)).map((p) => p.id)),
      take: core.createBlingOutMatcher(events.map((e) => ({ bling_id: String(e.bling_id), qty: Number(e.qty) || 0, at: e.at }))),
    };
  }

  async function tickSales() {
    if (salesRunning) return { skipped: 'rodando' };
    salesRunning = true;
    try {
      const cfg = await config();
      if (!cfg.group_jid || cfg.enabled === '0') return { skipped: 'sem grupo' };
      const vendas = await recentSales();
      const [done] = await pool.query(`SELECT ref FROM stock_audit_sale_checks WHERE checked_at > NOW() - INTERVAL 4 DAY`);
      const seen = new Set(done.map((r) => r.ref));
      const novas = vendas.filter((v) => !seen.has(v.ref));
      if (cfg.baseline_done !== '1') {
        for (const v of novas) await pool.query('INSERT IGNORE INTO stock_audit_sale_checks (ref, canal, occurred_at, status, sent) VALUES (?, ?, ?, ?, 0)', [v.ref, v.canal, v.quando, 'baseline']);
        const summary = last?.summary || (await run()).summary;
        await send(summaryMessage({ summary, titulo: `🔎 *${AGENT_NAME} começou a conferir o estoque*\nDaqui em diante, cada venda nova (PDV, site e marketplaces) é conferida aqui.` }));
        await setConfig('baseline_done', '1');
        await setConfig('last_daily_count', String(summary.total));
        return { baseline: true, marcadas: novas.length };
      }
      if (!novas.length) return { sent: 0 };
      const ctx = await saleContext();
      // Venda repetida: mesmo cliente, total e itens, em poucos minutos, contra as vendas pagas recentes.
      const pdv = vendas.filter((v) => v.canal === 'pdv');
      let sent = 0;
      for (const v of novas) {
        if (v.canal === 'pdv') {
          const prev = pdv.find((o) => o !== v && o.cliente_id && o.cliente_id === v.cliente_id && core.ms(o.quando) <= core.ms(v.quando)
            && core.ms(v.quando) - core.ms(o.quando) <= 15 * 60e3 && core.sameSaleSignature(o, v));
          if (prev) v.duplicada_de = prev.id;
        }
        const result = core.checkSaleStock(v, { ...ctx, localMoves: v.localMoves, now: now() });
        if (result.status === 'pending') continue;
        const text = core.saleCheckMessage(v, result, { link: PAGE });
        let ok = false;
        try { ok = await send(text); } catch (e) { logger.warn?.(`[stock-auditor] envio falhou (${v.ref}): ${e.message}`); break; }
        await pool.query('INSERT IGNORE INTO stock_audit_sale_checks (ref, canal, occurred_at, status, message, sent) VALUES (?, ?, ?, ?, ?, ?)',
          [v.ref, v.canal, v.quando, result.status, text.slice(0, 4000), ok ? 1 : 0]);
        sent += 1;
        await new Promise((r) => setTimeout(r, 1500));
      }
      return { sent };
    } finally { salesRunning = false; }
  }

  // Resumo do dia à noite (21h Recife), só quando apareceu divergência nova desde o último resumo.
  async function tickDaily() {
    const cfg = await config();
    if (!cfg.group_jid || cfg.enabled === '0' || cfg.baseline_done !== '1') return { skipped: true };
    const hour = Number(cfg.daily_hour || 21);
    const today = isoDay(now());
    if (recifeHour(now()) < hour || cfg.last_daily_day === today) return { skipped: 'fora da hora' };
    const res = await run();
    const since = cfg.last_daily_at || new Date(now() - 24 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM stock_audit_findings WHERE resolved_at IS NULL AND first_seen > ?', [since]);
    await setConfig('last_daily_day', today);
    await setConfig('last_daily_at', new Date(now()).toISOString().slice(0, 19).replace('T', ' '));
    if (!Number(n)) return { sent: 0, novos: 0 };
    await send(summaryMessage({ summary: res.summary || last.summary, novos: Number(n), titulo: `🌙 *${AGENT_NAME} · resumo do dia*` }));
    return { sent: 1, novos: Number(n) };
  }

  // Números do dia (para o relatório diário dos agentes).
  async function dailyNumbers(day = isoDay(now())) {
    await ensure();
    const [checks] = await pool.query(`SELECT status, COUNT(*) AS n FROM stock_audit_sale_checks WHERE status <> 'baseline' AND DATE(CONVERT_TZ(checked_at, @@session.time_zone, '-03:00')) = ? GROUP BY status`, [day]).catch(async () => {
      const [r] = await pool.query(`SELECT status, COUNT(*) AS n FROM stock_audit_sale_checks WHERE status <> 'baseline' AND DATE(checked_at) = ? GROUP BY status`, [day]); return [r];
    });
    const by = Object.fromEntries(checks.map((r) => [r.status, Number(r.n)]));
    const [open] = await pool.query('SELECT type, COUNT(*) AS n FROM stock_audit_findings WHERE resolved_at IS NULL GROUP BY type');
    const [resolved] = await pool.query('SELECT COUNT(*) AS n FROM stock_audit_findings WHERE DATE(resolved_at) = ?', [day]);
    // stock-proposals-v1: correções da Estela aplicadas no dia (aprovadas no painel). Sem a tabela ainda = 0.
    const [aplicadas] = await pool.query(`SELECT COUNT(*) AS n FROM stock_proposal_log WHERE agente = 'estela' AND evento = 'aplicar' AND resultado = 'aplicada' AND DATE(created_at) = ?`, [day]).catch(() => [[{ n: 0 }]]);
    return {
      agente: AGENT_NAME, dia: day,
      vendas_conferidas: (by.ok || 0) + (by.problema || 0), vendas_ok: by.ok || 0, vendas_com_problema: by.problema || 0,
      problemas_por_tipo: Object.fromEntries(open.map((r) => [r.type, Number(r.n)])),
      propostas_abertas: open.reduce((s, r) => s + Number(r.n), 0), propostas_aplicadas: Number(aplicadas[0]?.n || 0), resolvidas_no_dia: Number(resolved[0]?.n || 0),
      ultima_rodada: last?.at || null,
    };
  }

  // Cria o grupo próprio com os mesmos participantes do grupo de marketplaces (lidos da Evolution, nada inventado).
  async function createGroup({ subject } = {}) {
    const cfg = await config();
    if (cfg.group_jid) return { ok: true, group_jid: cfg.group_jid, already: true };
    const [[mk]] = await pool.query("SELECT v FROM marketplace_group_config WHERE k = 'group_jid'");
    if (!mk?.v) throw Object.assign(new Error('Grupo de marketplaces não configurado.'), { statusCode: 409 });
    const info = await evoFetch(`/group/participants/${encodeURIComponent(evo.instance)}?groupJid=${encodeURIComponent(mk.v)}`);
    const list = Array.isArray(info?.participants) ? info.participants : Array.isArray(info) ? info : [];
    const own = String(process.env.EVOLUTION_INSTANCE_NUMBER || '').replace(/\D/g, '');
    const numbers = [...new Set(list.map((p) => String(p.phoneNumber || p.jid || p.id || ''))
      .filter((j) => /@s\.whatsapp\.net$/.test(j)).map((j) => j.split('@')[0].replace(/\D/g, '')).filter((n) => n && n !== own))];
    if (!numbers.length) throw Object.assign(new Error('Não achei participantes com número no grupo de marketplaces.'), { statusCode: 409 });
    const name = String(subject || cfg.group_name || DEFAULT_GROUP_NAME).slice(0, 100);
    const created = await evoFetch(`/group/create/${encodeURIComponent(evo.instance)}`, { method: 'POST',
      body: JSON.stringify({ subject: name, description: `${AGENT_NAME}: conferência de cada venda e do estoque do MdV. Tela: ${PAGE}`, participants: numbers }) });
    const jid = String(created?.id || created?.groupJid || created?.gid || '');
    if (!/@g\.us$/.test(jid)) throw new Error('A Evolution não devolveu o id do grupo.');
    await setConfig('group_jid', jid);
    await setConfig('group_name', name);
    return { ok: true, group_jid: jid, participantes: numbers.length };
  }

  function start({ everyMs = 30 * 60_000, salesEveryMs = 2 * 60_000 } = {}) {
    const safe = (fn, tag) => () => fn().catch((e) => logger.warn?.(`[stock-auditor] ${tag}: ${e.message}`));
    setTimeout(safe(() => run(), 'auditoria'), 90_000).unref?.();
    setInterval(safe(() => run(), 'auditoria'), everyMs).unref?.();
    setInterval(safe(tickSales, 'vendas'), salesEveryMs).unref?.();
    setInterval(safe(tickDaily, 'resumo'), 10 * 60_000).unref?.();
  }

  function register(fastify, { requireAdminBearerToken }) {
    const pre = { preHandler: requireAdminBearerToken };
    const wrap = (fn) => async (req, reply) => {
      try { reply.header('Cache-Control', 'no-store'); return await fn(req, reply); }
      catch (e) { return reply.code(e.statusCode || 500).send({ error: e.message }); }
    };
    fastify.get('/admin/stock-audit', pre, wrap(async (req) => {
      const cfg = await config();
      const findings = await list({ includeResolved: String(req.query?.resolvidas || '') === '1' });
      return { agente: AGENT_NAME, last_run: parse(cfg.last_run, null), tipos: core.TYPES, findings,
        grupo: { group_jid: cfg.group_jid || null, group_name: cfg.group_name || DEFAULT_GROUP_NAME, enabled: cfg.enabled !== '0' } };
    }));
    fastify.post('/admin/stock-audit/run', pre, wrap(async (req) => run({ forceBling: req.body?.bling === true })));
    fastify.get('/admin/stock-audit/contagem', pre, wrap(async () => countList()));
    fastify.get('/admin/stock-audit/daily-report', pre, wrap(async (req) => dailyNumbers(String(req.query?.dia || '') || undefined)));
    fastify.get('/admin/stock-audit/sale-checks', pre, wrap(async () => {
      await ensure();
      const [rows] = await pool.query(`SELECT ref, canal, occurred_at, status, message, sent, checked_at FROM stock_audit_sale_checks
        WHERE status <> 'baseline' ORDER BY checked_at DESC LIMIT 100`);
      return rows;
    }));
    fastify.post('/admin/stock-audit/group', pre, wrap(async (req) => {
      const b = req.body || {};
      if (b.group_name !== undefined) await setConfig('group_name', String(b.group_name).slice(0, 100));
      if (b.enabled !== undefined) await setConfig('enabled', b.enabled ? '1' : '0');
      if (b.daily_hour !== undefined) {
        const h = Number(b.daily_hour);
        if (!Number.isInteger(h) || h < 0 || h > 23) throw Object.assign(new Error('Hora inválida.'), { statusCode: 400 });
        await setConfig('daily_hour', String(h));
      }
      return { ok: true };
    }));
    fastify.post('/admin/stock-audit/group/create', pre, wrap(async (req) => createGroup({ subject: req.body?.subject })));
  }

  // stock-proposals-v1: aviso no grupo da Estela (📦 Estoque MdV) quando uma correção aprovada é aplicada ou falha.
  async function notice(text) { return send(text); }

  return { run, list, countList, tickSales, tickDaily, dailyNumbers, createGroup, start, register, config, setConfig, recentSales, saleContext, notice };
}

module.exports = { createStockAuditor, summaryMessage, AGENT_NAME, DEFAULT_GROUP_NAME, PAGE };
