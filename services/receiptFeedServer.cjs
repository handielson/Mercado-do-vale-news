'use strict';
// receipt-feed-v1 (01/12/2026): feed SÓ DE LEITURA para a impressora complementar do servidor de casa (ZJ-9200 no CCE).
// O CCE pergunta "o que aconteceu desde X" e imprime uma via extra de cada venda (PDV, site, marketplaces) e de cada
// abertura/fechamento de caixa. Nada aqui grava no banco nem muda venda, caixa ou impressão existente
// (a Comprovante do Lenovo e o PDV continuam iguais).
// Autenticação: o mesmo token de aparelho da central de impressão (central_print_devices, "id.segredo").
const crypto = require('crypto');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIPOS = ['pdv', 'site', 'marketplace', 'caixa'];
// mesmos status que o grupo de vendas do WhatsApp ignora (venda não paga / cancelada)
const MKT_IGNORA = /^(unpaid|cancel+ed|in_cancel|payment_required|payment_in_process|pending|to_return|invalid)$/i;
const SITE_PAGO = /^(paid|approved|pago|aprovado|confirmed)$/i;
const LIMITE = 60;
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const json = (v, padrao) => { if (v == null || v === '') return padrao; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return padrao; } };
const iso = (v) => (v ? new Date(v).toISOString() : null);
const cents = (v) => Math.round(Number(v || 0));

/** "2026-12-01T14:00:00.000Z" | ms → Date (padrão: agora). Nunca mais de 3 dias para trás. */
function desde(valor, agora = Date.now()) {
  const n = /^\d+$/.test(String(valor || '')) ? Number(valor) : Date.parse(valor || '');
  const min = agora - 3 * 24 * 3600e3;
  if (!Number.isFinite(n)) return new Date(agora);
  return new Date(Math.min(agora, Math.max(min, n)));
}

function tiposPedidos(valor) {
  const lista = String(valor || TIPOS.join(',')).split(',').map((t) => t.trim()).filter((t) => TIPOS.includes(t));
  return lista.length ? lista : TIPOS;
}

function vendaPdv(s, itens) {
  return {
    tipo: 'pdv', ref: `pdv:${s.id}`, at: iso(s.created_at), id: s.id,
    cliente: s.customer_name || null, vendedor: s.seller_name || null,
    itens: itens.map((i) => ({ nome: i.product_name, sku: i.product_sku || null, qtd: Number(i.quantity || 1), unitario: cents(i.unit_price),
      desconto: cents(i.discount), total: cents(i.total), imei: i.imei || null, garantiaMeses: i.warranty_months || null })),
    subtotal: cents(s.subtotal), desconto: cents(s.discount_total ?? s.discount), entrega: cents(s.delivery_total), total: cents(s.total),
    pagamentos: json(s.payment_methods, []).map((p) => ({ forma: p.method, valor: cents(p.total_with_fee ?? p.amount), parcelas: p.installments || null,
      recebido: p.cash_received != null ? cents(p.cash_received) : null, troco: p.change_amount != null ? cents(p.change_amount) : null, vencimento: p.due_date || null })),
    entregaTipo: s.delivery_type || null, observacao: s.notes || null, caixa: s.session_number || null,
  };
}

function vendaSite(o, itens) {
  return {
    tipo: 'site', ref: `site:${o.id}`, at: iso(o.updated_at || o.created_at), id: o.id, criadoEm: iso(o.created_at),
    cliente: o.customer_name || null, loja: o.storefront || null,
    itens: itens.map((i) => ({ nome: i.product_name, sku: i.product_sku || null, qtd: Number(i.quantity || 1), unitario: cents(i.unit_price), total: cents(i.total), cor: i.product_color || null })),
    subtotal: cents(o.subtotal), desconto: cents(o.discount) + cents(o.coupon_discount) + cents(o.pix_discount) + cents(o.coins_discount),
    entrega: cents(o.shipping_cost || o.delivery_fee), total: cents(o.total),
    pagamentos: [{ forma: o.payment_method || 'online', valor: cents(o.total) }], entregaTipo: o.delivery_type || null, observacao: o.notes || null,
  };
}

function vendaMarketplace(r) {
  const v = json(r.sale_json, {});
  const d = v.details || {};
  const end = d.shipping_address || {};
  return {
    tipo: 'marketplace', ref: `marketplace:${r.channel}:${r.connection_id}:${r.external_id}`, at: iso(r.changed_at || r.occurred_at),
    canal: r.channel, conexao: r.connection_id, pedido: r.external_id, criadoEm: iso(r.occurred_at), status: r.status,
    cliente: v.customer_name || end.name || null, cidade: [end.city, end.state].filter(Boolean).join('/') || null,
    itens: (d.items || []).map((i) => ({ nome: i.name, variacao: i.variation || null, sku: i.sku || null, qtd: Number(i.quantity || 1),
      unitario: cents(i.unit_price_cents), total: cents(i.total_cents || i.unit_price_cents) })),
    total: cents(v.total_cents), pagamentos: d.payment ? [{ forma: String(d.payment), valor: cents(v.total_cents) }] : [],
    postarAte: d.ship_by_date ? iso(Number(d.ship_by_date) < 1e12 ? Number(d.ship_by_date) * 1000 : Number(d.ship_by_date)) : null,
  };
}

function registerReceiptFeedRoutes(app, { pool, computeCashSessionSummary = null, logger = console, agora = () => Date.now() }) {
  const aparelho = async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const token = String(req.headers.authorization || '').replace(/^Bearer /i, '');
    const [id, segredo] = token.split('.');
    if (!UUID.test(id || '') || !/^[a-f0-9]{64}$/.test(segredo || '')) return reply.code(401).send({ error: 'Dispositivo não autorizado.' });
    const [rows] = await pool.query('SELECT id, secret_hash FROM central_print_devices WHERE id=? AND enabled=1', [id]);
    const row = rows[0];
    if (!row || !crypto.timingSafeEqual(Buffer.from(String(row.secret_hash), 'hex'), Buffer.from(sha256(segredo), 'hex'))) {
      return reply.code(401).send({ error: 'Dispositivo não autorizado.' });
    }
    req.printDevice = { id: row.id };
  };

  async function feed({ since, tipos }) {
    const de = desde(since, agora());
    const seg = Math.max(0, Math.ceil((agora() - de.getTime()) / 1000)); // janela calculada pelo próprio banco (NOW()), sem depender de fuso
    const eventos = [];
    if (tipos.includes('pdv')) {
      const [vendas] = await pool.query(`SELECT s.*, c.name AS customer_name, sel.name AS seller_name, cs.session_number
        FROM sales s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN customers sel ON sel.id = s.seller_id
        LEFT JOIN pdv_cash_sessions cs ON cs.id = s.cash_session_id
        WHERE s.created_at >= NOW() - INTERVAL ? SECOND ORDER BY s.created_at, s.id LIMIT ?`, [seg, LIMITE]);
      const ids = vendas.map((v) => v.id);
      const [itens] = ids.length ? await pool.query(`SELECT * FROM sale_items WHERE sale_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at, id`, ids) : [[]];
      for (const v of vendas) eventos.push(vendaPdv(v, itens.filter((i) => i.sale_id === v.id)));
    }
    if (tipos.includes('site')) {
      const [pedidos] = await pool.query(`SELECT * FROM orders WHERE updated_at >= NOW() - INTERVAL ? SECOND AND created_at > NOW() - INTERVAL 7 DAY ORDER BY updated_at, id LIMIT ?`, [seg, LIMITE]);
      const pagos = pedidos.filter((o) => SITE_PAGO.test(String(o.payment_status || '').trim()));
      const ids = pagos.map((o) => o.id);
      const [itens] = ids.length ? await pool.query(`SELECT * FROM order_items WHERE order_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at, id`, ids) : [[]];
      for (const o of pagos) eventos.push(vendaSite(o, itens.filter((i) => i.order_id === o.id)));
    }
    if (tipos.includes('marketplace')) {
      const [linhas] = await pool.query(`SELECT channel, connection_id, external_id, occurred_at, status, sale_json, changed_at FROM marketplace_sales_cache
        WHERE COALESCE(changed_at, occurred_at) >= NOW() - INTERVAL ? SECOND AND occurred_at > NOW() - INTERVAL 3 DAY ORDER BY COALESCE(changed_at, occurred_at) LIMIT ?`, [seg, LIMITE]);
      for (const r of linhas) if (!MKT_IGNORA.test(String(r.status || '').trim())) eventos.push(vendaMarketplace(r));
    }
    if (tipos.includes('caixa')) {
      const [evs] = await pool.query(`SELECT e.id, e.session_id, e.closing_id, e.event_type, e.auth_user_name, e.amount_cents, e.payload_json, e.created_at,
          s.session_number, s.operator_name, s.opened_at, s.opening_amount_cents, s.opening_count_json, s.opening_notes
        FROM pdv_cash_events e LEFT JOIN pdv_cash_sessions s ON s.id = e.session_id
        WHERE e.created_at >= NOW() - INTERVAL ? SECOND AND e.event_type IN ('opening','closing') ORDER BY e.created_at, e.id LIMIT ?`, [seg, LIMITE]);
      for (const e of evs) {
        const base = { tipo: 'caixa', evento: e.event_type === 'opening' ? 'abertura' : 'fechamento', ref: `caixa:${e.id}`, at: iso(e.created_at),
          caixa: e.session_number, operador: e.operator_name || e.auth_user_name || null, abertoEm: iso(e.opened_at),
          fundo: cents(e.opening_amount_cents), contagemAbertura: json(e.opening_count_json, null), obsAbertura: e.opening_notes || null };
        if (e.event_type === 'opening') { eventos.push(base); continue; }
        const [fech] = await pool.query('SELECT * FROM pdv_cash_closings WHERE id = ? LIMIT 1', [e.closing_id]);
        const f = fech[0] || {};
        let resumo = json(f.report_snapshot_json, null)?.summary || null;
        if (!resumo && computeCashSessionSummary) resumo = await computeCashSessionSummary(pool, e.session_id).catch((err) => { logger.warn('[receipt-feed] resumo do caixa:', err.message); return null; });
        eventos.push({ ...base, fechadoEm: iso(f.closed_at || e.created_at), fechadoPor: f.closed_by_name || e.auth_user_name || null,
          esperado: cents(f.expected_cash_cents), contado: cents(f.counted_cash_cents), diferenca: cents(f.difference_cents),
          justificativa: f.justification || null, contagem: json(f.counted_count_json, null), porForma: json(f.expected_by_method_json, null) || resumo?.by_method || null,
          resumo: resumo ? { porForma: resumo.by_method || null, entradas: cents(resumo.total_in_cents), movEntrada: cents(resumo.movements_in_cents),
            movSaida: cents(resumo.movements_out_cents), vendas: (resumo.sales || []).length, totalVendas: (resumo.sales || []).reduce((a, v) => a + cents(v.total_cents), 0),
            estornos: (resumo.refunds || []).length, movimentos: (resumo.movements || []).map((m) => ({ tipo: m.type, direcao: m.direction, valor: cents(m.amount_cents), descricao: m.description || null })) } : null });
      }
    }
    eventos.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    return { agora: new Date(agora()).toISOString(), desde: de.toISOString(), eventos };
  }

  app.get('/print/receipt-feed', { preHandler: aparelho }, async (req, reply) => {
    try { return await feed({ since: req.query?.since, tipos: tiposPedidos(req.query?.tipos) }); }
    catch (err) { logger.error('[receipt-feed]', err); return reply.code(500).send({ error: 'Não deu para ler as vendas agora.' }); }
  });
  return { feed };
}

module.exports = { registerReceiptFeedRoutes, desde, tiposPedidos, vendaPdv, vendaSite, vendaMarketplace, TIPOS };
