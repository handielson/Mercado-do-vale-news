'use strict';
// compra-sem-conta-v1 (23/12/2026, pedido do dono): Pix ou cartão no site só com nome e WhatsApp.
// O pedido nasce no servidor, sem cliente vinculado (nunca entra na conta de quem já tem cadastro com o mesmo número).
// Quem comprou vê só o próprio pedido, com uma chave assinada devolvida na criação.
const crypto = require('node:crypto');

const erro = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const texto = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/https?:\/\/\S*|www\.\S*/gi, '').replace(/\s+/g, ' ').trim().slice(0, max);
const inteiro = (v) => (Number.isSafeInteger(Number(v)) ? Number(v) : NaN);
const MAX_ABERTOS = 3;

function lerPedido(body, normalizePhone) {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const nome = texto(b.customer_name, 80);
  if (nome.length < 3 || !/^[\p{L}\p{M} .'-]+$/u.test(nome)) throw erro(400, 'Informe seu nome, só com letras.');
  const telefone = normalizePhone(b.customer_phone);
  if (!telefone) throw erro(400, 'Informe um WhatsApp válido com DDD.');
  const email = texto(b.customer_email, 120).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw erro(400, 'O e-mail não parece certo. Corrija ou deixe em branco.');
  if (!['pix', 'credit_card'].includes(b.payment_method)) throw erro(400, 'Escolha Pix ou cartão.');
  if (b.payment_method === 'credit_card' && (!b.card?.token || !b.card?.payment_method_id)) throw erro(400, 'Preencha os dados do cartão.');
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 30) throw erro(400, 'Seu carrinho está vazio ou tem itens demais.');
  const itens = b.items.map((i) => {
    const quantity = inteiro(i?.quantity), unit = inteiro(i?.unit_price);
    if (!i?.product_id || !(quantity > 0 && quantity <= 50) || !(unit > 0)) throw erro(400, 'Um item do carrinho não está certo. Atualize a página.');
    return { product_id: String(i.product_id).slice(0, 36), product_name: texto(i.product_name, 200), product_sku: texto(i.product_sku, 80) || null,
      product_image_url: String(i.product_image_url || '').slice(0, 500) || null, product_color: texto(i.product_color, 120) || null,
      combo_selections: Array.isArray(i.combo_selections) && JSON.stringify(i.combo_selections).length < 20000 ? i.combo_selections : null,
      quantity, unit_price: unit, subtotal: unit * quantity };
  });
  const entrega = b.delivery_type === 'delivery';
  let endereco = null, frete = 0;
  if (entrega) {
    const e = b.shipping_address || {};
    endereco = Object.fromEntries(['cep', 'street', 'number', 'complement', 'neighborhood', 'city', 'state'].map((k) => [k, texto(e[k], 120)]));
    if (endereco.cep.replace(/\D/g, '').length !== 8 || !endereco.street || !endereco.number) throw erro(400, 'Complete o endereço de entrega.');
    frete = inteiro(b.shipping_cost);
    if (!(frete >= 0)) throw erro(400, 'Escolha uma opção de entrega.');
  }
  const obs = [texto(b.notes, 300), 'Compra sem conta', entrega && frete === 0 ? 'Conferir o frete (veio zerado)' : ''].filter(Boolean).join(' | ');
  return { nome, telefone, email: email || null, pagamento: b.payment_method, card: b.card || null, itens, entrega, endereco, frete, obs,
    cep_origem: texto(b.shipping_origin_cep, 16) || null, rotulo_origem: texto(b.shipping_origin_label, 255) || null };
}

function createGuestCheckout({ pool, secret, normalizePhone, getAuth, chamar, guard = require('./orderTotalGuard.cjs'),
  reservar = require('./priorityStockReservation.cjs').reservePriorityStock,
  reserva = require('./orderStockReservation.cjs').processOrderReservation, fetchImpl = fetch, logger = console }) {
  const assinar = (id) => crypto.createHmac('sha256', secret).update(`compra-sem-conta:${id}`).digest('hex');
  const confere = (id, token) => {
    const a = Buffer.from(assinar(id)), b = Buffer.from(String(token || ''));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const soltar = (id, motivo) => reserva(pool, { orderId: id, mode: 'release', reason: 'Compra sem conta não concluída', notes: motivo })
    .catch((e) => logger.warn('[compra-sem-conta] reserva não liberada', id, e?.message || e));
  const desfazer = async (id, motivo) => {
    await soltar(id, motivo);
    await pool.query("UPDATE orders SET status = 'cancelled', payment_status = 'failed', notes = LEFT(CONCAT(COALESCE(notes,''), ' | ', ?), 500) WHERE id = ?", [motivo, id]);
  };

  async function criar(body) {
    const p = lerPedido(body, normalizePhone);
    const [abertos] = await pool.query(
      `SELECT COUNT(*) AS n FROM orders WHERE customer_id IS NULL AND customer_phone = ? AND payment_status = 'pending'
       AND status IN ('pending','awaiting_payment') AND created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)`, [p.telefone]);
    if (Number(abertos?.[0]?.n || 0) >= MAX_ABERTOS) throw erro(429, 'Você já tem pedidos aguardando pagamento. Pague um deles ou fale com a loja.');
    const [lojas] = await pool.query("SELECT company_id FROM payment_integrations WHERE gateway_name = 'mercado_pago' AND is_active = 1 LIMIT 1");
    if (!lojas?.[0]?.company_id) throw erro(503, 'O pagamento online está fora do ar. Peça pelo WhatsApp.');

    const produtos = p.itens.filter((i) => !guard.isWarrantyLine(i));
    if (!produtos.length) throw erro(400, 'Seu carrinho está vazio.');
    const ids = [...new Set(produtos.map((i) => i.product_id))];
    const [linhas] = await pool.query(`SELECT id, name, status FROM products WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    const porId = new Map(linhas.map((l) => [String(l.id), l]));
    for (const i of produtos) {
      const l = porId.get(i.product_id);
      if (!l || l.status !== 'active') throw erro(409, `${i.product_name || 'Um produto'} não está mais à venda. Tire do carrinho para continuar.`);
      i.product_name = String(l.name || i.product_name).slice(0, 500); // o nome vem do cadastro, não do navegador
    }

    const id = crypto.randomUUID();
    const subtotal = p.itens.reduce((s, i) => s + i.subtotal, 0);
    await pool.query(
      `INSERT INTO orders (id, company_id, customer_id, customer_name, customer_phone, customer_email, status, payment_status, payment_method,
        payment_gateway, delivery_type, shipping_address, shipping_cost, shipping_origin_cep, shipping_origin_label, subtotal, discount, total, notes)
       VALUES (?, ?, NULL, ?, ?, ?, 'pending', 'pending', ?, 'mercado_pago', ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [id, lojas[0].company_id, p.nome, p.telefone, p.email, p.pagamento, p.entrega ? 'delivery' : 'pickup',
        p.endereco ? JSON.stringify(p.endereco) : null, p.frete, p.cep_origem, p.rotulo_origem, subtotal, subtotal + p.frete, p.obs]);
    try {
      const itens = p.itens.map((i) => ({ ...i, order_id: id }));
      const conferido = await guard.guardCustomerOrderItems(pool, itens);
      if (!conferido.ok) throw erro(conferido.status, conferido.body.error);
      for (const i of itens) await pool.query(
        `INSERT INTO order_items (id, order_id, product_id, product_name, product_sku, product_image_url, product_color, combo_selections, quantity, unit_price, subtotal)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), id, i.product_id, i.product_name, i.product_sku, i.product_image_url, i.product_color,
          i.combo_selections ? JSON.stringify(i.combo_selections) : null, i.quantity, i.unit_price, i.subtotal]);
      for (const i of produtos) {
        const r = await reservar(pool, { product_id: i.product_id, quantity: i.quantity, reason: `Reserva pedido online #${id.slice(0, 8)}`,
          reference_type: 'order_reservation', reference_id: id, notes: 'Reserva automática de compra sem conta.' });
        if (r.error) throw erro(409, `Não temos ${i.quantity} de ${i.product_name} em estoque agora. Ajuste o carrinho ou fale com a loja.`);
      }
    } catch (e) {
      await soltar(id, 'Itens ou estoque não conferem');
      await pool.query('DELETE FROM order_items WHERE order_id = ?', [id]);
      await pool.query('DELETE FROM orders WHERE id = ? AND gateway_payment_id IS NULL', [id]);
      if (!e.statusCode) logger.error('[compra-sem-conta]', e);
      throw e.statusCode ? e : erro(500, 'Não foi possível criar o pedido. Tente de novo em um minuto.');
    }

    const caminho = `/orders/${id}/payments/mercado-pago/${p.pagamento === 'pix' ? 'pix' : 'card'}`;
    const c = p.card || {};
    const pago = await chamar(caminho, p.pagamento === 'pix' ? {} : { token: c.token, installments: c.installments,
      payment_method_id: c.payment_method_id, issuer_id: c.issuer_id, payer: c.payer });
    if (pago.statusCode >= 400) {
      // 4xx/502 = cobrança não criada. Qualquer outro erro é incerto: o pedido fica aberto para a loja conferir.
      if (pago.statusCode < 500 || pago.statusCode === 502) {
        await desfazer(id, 'Pagamento não iniciado');
        throw erro(402, pago.body?.error || 'Pagamento recusado. Tente outra forma de pagamento.');
      }
      throw erro(502, `Não deu para confirmar o pagamento do pedido #${id.slice(0, 8)}. Fale com a loja antes de tentar de novo.`);
    }
    if (pago.body?.status === 'rejected') {
      await desfazer(id, 'Cartão recusado');
      return { rejected: true, status_detail: String(pago.body.status_detail || '') };
    }
    chamar(`/orders/${id}/purchase-notification`, {}).catch((e) => logger.warn('[compra-sem-conta] aviso', e?.message || e));
    return { order_id: id, order_token: assinar(id), gateway_pix_data: pago.body?.gateway_pix_data || null,
      order_status: pago.body?.order_status, payment_status: pago.body?.payment_status };
  }

  async function ver(request) {
    const id = String(request.body?.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw erro(404, 'Pedido não encontrado.');
    const auth = await getAuth(request);
    const [rows] = await pool.query(
      `SELECT id, customer_id, customer_name, status, payment_status, payment_method, payment_gateway, gateway_payment_url, gateway_pix_data,
        delivery_type, shipping_address, shipping_cost, subtotal, discount, total, coupon_code, coupon_discount, coins_discount, storefront, created_at, updated_at
       FROM orders WHERE id = ? LIMIT 1`, [id]);
    const order = rows?.[0];
    const dono = order && (confere(id, request.body?.token) || auth.isAdmin || (auth.customerId && String(order.customer_id || '') === String(auth.customerId)));
    if (!dono) throw erro(404, 'Pedido não encontrado.');
    const [items] = await pool.query('SELECT * FROM order_items WHERE order_id = ? ORDER BY created_at, id', [id]);
    return { ...order, items };
  }

  // Pix que ninguém pagou: o Mercado Pago encerra em 24 h; depois disso o pedido é cancelado e o estoque volta.
  async function limparVencidos() {
    const [rows] = await pool.query(
      `SELECT o.id, o.gateway_payment_id, i.access_token FROM orders o
       JOIN payment_integrations i ON i.company_id = o.company_id AND i.gateway_name = 'mercado_pago' AND i.is_active = 1
       WHERE o.customer_id IS NULL AND o.storefront = 'mercado_do_vale' AND o.payment_method = 'pix' AND o.status = 'awaiting_payment'
         AND o.payment_status = 'pending' AND o.gateway_payment_id IS NOT NULL AND o.created_at < DATE_SUB(NOW(), INTERVAL 25 HOUR) LIMIT 20`);
    let n = 0;
    for (const o of rows || []) {
      const r = await fetchImpl(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(o.gateway_payment_id)}`,
        { headers: { Authorization: `Bearer ${o.access_token}` }, signal: AbortSignal.timeout(12000) }).catch(() => null);
      const pg = r?.ok ? await r.json().catch(() => null) : null;
      if (!['cancelled', 'rejected', 'expired'].includes(String(pg?.status || ''))) continue;
      const [u] = await pool.query("UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = 'awaiting_payment' AND payment_status = 'pending'", [o.id]);
      if (u.affectedRows === 1) { await soltar(o.id, 'Pix vencido sem pagamento'); n++; }
    }
    return n;
  }

  function register(fastify, { clientIp }) {
    const rota = (fn) => async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      try { return await fn(request); }
      catch (e) { if (!e.statusCode) throw e; return reply.code(e.statusCode).send({ error: e.message }); }
    };
    fastify.post('/guest/checkout', { config: { rateLimit: { max: 12, timeWindow: '1 hour', keyGenerator: clientIp } } }, rota((r) => criar(r.body)));
    fastify.post('/guest/orders/view', { config: { rateLimit: { max: 60, timeWindow: '1 minute', keyGenerator: clientIp } } }, rota(ver));
    const t = setInterval(() => limparVencidos().catch((e) => logger.warn('[compra-sem-conta] limpeza', e?.message || e)), 30 * 60 * 1000);
    t.unref?.();
  }
  return { criar, ver, limparVencidos, register, assinar };
}

module.exports = { createGuestCheckout, lerPedido };
