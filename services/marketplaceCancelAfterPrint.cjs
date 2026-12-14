'use strict';

// cancel-after-print-v1 (07/12/2026, pedido do dono): "tenho no Mercado Livre 2 pedidos que foram cancelados. Preciso que saia
// nas impressoras e no WhatsApp esses cancelamentos, quando a etiqueta já foi impressa, tanto para não enviar como para voltar o estoque."
//
// Regra: pedido de marketplace (ML, Shopee M/G, TikTok) CANCELADO quando a etiqueta já tinha sido impressa (e o pacote não saiu).
// - Detecção (a cada 2 min, só leitura e leve): pedidos cancelados do cache de vendas (marketplace_sales_cache) dos últimos
//   15 dias que têm etiqueta impressa: ML e TikTok pela fila de impressão (label_printed_at); Shopee pelo aviso
//   "etiqueta impressa" que o agente do servidor de casa manda (marketplace_group_sent print:shopee:<loja>:<pedido>:printed).
//   Pacote já enviado (ML shipped/delivered ou "enviado" no cancel-stock) fica de fora: esse tem o aviso próprio.
// - Estoque (quem devolve continua sendo o caminho que já existe; aqui só confere):
//   acessório da Shopee M, ML e TikTok = pedido cancelado no Bling pelo marketplace-cancel-stock (marketplace_cancel_moves);
//   acessório da Shopee G = entrada (E) do shopeeIndividualStock (shopee_g_stock_moves);
//   celular = o MdV é a fonte: aparelho preso ao pedido (units.order_id) tem que voltar a "disponível".
//   Voltou sozinho → o aviso diz "estoque já voltou no sistema". Não voltou em 8 min → proposta para o dono aprovar
//   (aba Aprovar, no padrão stock-proposals da Estela). Pedido fora do Bling → só aviso para conferir à mão.
// - Impressão: o servidor de casa lê GET /api/marketplace-cancel/print-feed e imprime o aviso "CANCELADO — NÃO ENVIAR"
//   na Comprovante (Lenovo) e a via complementar na ZJ-9200; devolve o código de separação em POST .../print-ack.
// - WhatsApp: a Marta avisa no grupo de vendas UMA vez por pedido, depois da impressão (ou 5 min sem resposta do servidor de casa).
// - Primeira rodada só marca o que já existe (não despeja o histórico).

const CANCEL = /^cancell?ed$/i;
const SERIAL_CATEGORY_IDS = new Set(['8b7c4852-c195-4527-8fd7-c3cc2debda42', 'fd2b4b01-e8d7-4085-848e-18176aa58a66']);
const ESPERA_ESTOQUE_MS = 8 * 60e3;
const ESPERA_IMPRESSAO_MS = 5 * 60e3;
const SEM_ETIQUETA_MS = 60 * 60e3;
const FEED_DIAS = 3;
const json = (v) => { if (!v) return {}; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return {}; } };
const ms = (v) => { if (v == null || v === '') return null; if (v instanceof Date) return v.getTime(); const n = Number(v); if (Number.isFinite(n) && n > 1e11) return n;
  const t = Date.parse(String(v).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? '' : 'Z')); return Number.isFinite(t) ? t : null; };
const quando = (t) => (t ? new Date(t).toLocaleString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '?');
const limpo = (v) => String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '');

function canalInfo(channel, connectionId) {
  if (channel === 'mercado_livre') return { label: 'Mercado Livre', codigo: 'mercado-livre', prefixo: 'ML', minimo: 5 };
  if (channel === 'tiktok') return { label: 'TikTok Shop', codigo: 'tiktok', prefixo: 'TK', minimo: 4 };
  const g = connectionId && connectionId !== 'primary';
  return { label: g ? 'Shopee G' : 'Shopee MV', codigo: g ? 'shopee-g' : 'shopee-m', prefixo: g ? 'SG' : 'SM', minimo: 4 };
}
/** Código de separação de reserva (o certo vem do servidor de casa, que guarda o registro dos códigos). */
function codigoReserva(info) {
  const c = canalInfo(info.canal, info.conexao);
  const base = limpo(info.codigo_base);
  return base ? `${c.prefixo} ${base.slice(-c.minimo)}` : '';
}

/** Texto do grupo (Marta). Uma ideia por linha. */
function mensagemCancelamento(a) {
  const c = canalInfo(a.canal, a.conexao);
  const linhas = [`❌ *CANCELADO · NÃO ENVIAR · ${c.label}*`];
  if (a.codigo) linhas.push(`🏷️ Código: *${a.codigo}*`);
  linhas.push(`🧾 Pedido: ${a.pedido}`);
  if (a.envio && a.envio !== a.pedido) linhas.push(`📮 ${a.canal === 'tiktok' ? 'Pacote' : 'Envio'}: ${a.envio}`);
  linhas.push(a.so_via ? `🖨️ Via de separação impressa: ${quando(a.etiqueta_em)} (etiqueta não saiu)` : `🖨️ Etiqueta impressa: ${quando(a.etiqueta_em)}`, `🚫 Cancelado: ${quando(a.cancelado_em)}`, ''); // cancel-via-v1
  (a.itens || []).forEach((i, n) => {
    if (n) linhas.push('');
    linhas.push(`*${Number(i.qtd || 1)}x* ${i.nome || 'Produto'}${i.variacao ? ` (${i.variacao})` : ''}`);
    if (i.sku) linhas.push(`SKU: ${i.sku}`);
  });
  linhas.push('', '🛑 *NÃO ENVIAR — devolver estoque*', 'Separe o pacote.', 'Não envie.', 'Devolva os itens à prateleira.', '');
  for (const l of a.estoque?.linhas || []) linhas.push(l);
  linhas.push(a.impresso ? '🖨️ Aviso impresso na Comprovante.' : '⚠️ Aviso ainda não impresso (servidor de casa sem resposta).');
  return linhas.join('\n');
}

function createCancelAfterPrint({ pool, notify = async () => false, now = () => Date.now(), logger = console }) {
  let ready = null;
  let running = false;
  function ensure() {
    if (!ready) ready = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_cancel_print_alerts (ref VARCHAR(190) PRIMARY KEY, channel VARCHAR(32) NOT NULL,
        connection_id VARCHAR(64) NOT NULL DEFAULT '', external_id VARCHAR(120) NOT NULL, estado VARCHAR(20) NOT NULL, info JSON NULL, estoque JSON NULL,
        codigo VARCHAR(40) NULL, detectado_ms BIGINT NOT NULL, pronto_ms BIGINT NULL, impresso_ms BIGINT NULL, zj_ms BIGINT NULL, whatsapp_ms BIGINT NULL,
        INDEX idx_mcpa_estado (estado, detectado_ms)) DEFAULT CHARSET=utf8mb4`);
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_cancel_print_config (k VARCHAR(40) PRIMARY KEY, v TEXT NOT NULL) DEFAULT CHARSET=utf8mb4`);
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }
  const refDe = (r) => `cancel:${r.channel}:${r.connection_id || ''}:${r.external_id}`;
  async function gravar(r, estado, info = null) {
    await pool.query('INSERT IGNORE INTO marketplace_cancel_print_alerts (ref, channel, connection_id, external_id, estado, info, detectado_ms) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [refDe(r), r.channel, r.connection_id || '', r.external_id, estado, info ? JSON.stringify(info) : null, now()]);
  }

  // cancel-via-v1 (14/12/2026, dono: "o comprovante de cancelamento não está saindo na impressora ZJ"): o pedido 261214UDFRRKGM
  // teve a via de separação (ZJ/Comprovante) impressa, mas a etiqueta não saiu (NF-e não pronta) e foi cancelado: ninguém foi avisado.
  // Sem etiqueta, vale a venda anunciada no grupo (a mesma que solta a via de separação): o aviso "CANCELADO — NÃO ENVIAR" sai igual.
  async function soVia(r) {
    const [rows] = await pool.query('SELECT sent_at FROM marketplace_group_sent WHERE ref = ? LIMIT 1', [`sale:${r.channel}:${r.connection_id || ''}:${r.external_id}`]);
    if (!rows?.length) return null;
    return { etiqueta_em: ms(rows[0].sent_at), envio: '', rastreio: '', codigo_base: r.external_id, pedido_codigo: r.external_id, enviado: false, so_via: true };
  }
  // Etiqueta impressa? Devolve { etiqueta_em, envio, rastreio, codigo_base, pedido_codigo, enviado } ou null.
  async function etiqueta(r, sale) {
    if (r.channel === 'mercado_livre') {
      const ids = [r.external_id, sale.details?.pack_id, sale.pack_id].filter(Boolean).map(String);
      const [rows] = await pool.query(`SELECT shipment_id, order_id, pack_id, shipment_status, tracking_number, label_printed_at FROM mercado_livre_print_jobs
        WHERE (order_id IN (?) OR pack_id IN (?)) AND label_printed_at IS NOT NULL ORDER BY label_printed_at DESC LIMIT 1`, [ids, ids]);
      const j = rows?.[0];
      if (!j) return null;
      return { etiqueta_em: ms(j.label_printed_at), envio: String(j.shipment_id), rastreio: j.tracking_number || '', codigo_base: String(j.shipment_id),
        pedido_codigo: String(j.order_id || r.external_id), enviado: /^(shipped|delivered)$/i.test(String(j.shipment_status || '')) };
    }
    if (r.channel === 'tiktok') {
      const [rows] = await pool.query(`SELECT package_id, order_id, tracking_number, summary, label_printed_at FROM tiktok_shop_print_jobs
        WHERE order_id = ? AND label_printed_at IS NOT NULL ORDER BY label_printed_at DESC LIMIT 1`, [r.external_id]);
      const j = rows?.[0];
      if (!j) return null;
      const resumo = json(j.summary);
      return { etiqueta_em: ms(j.label_printed_at), envio: String(j.package_id), rastreio: resumo.trackingNumber || j.tracking_number || '',
        codigo_base: String(resumo.trackingNumber || j.package_id), pedido_codigo: String(resumo.orderSn || j.order_id || r.external_id), enviado: false };
    }
    if (r.channel === 'shopee') {
      const [rows] = await pool.query('SELECT sent_at FROM marketplace_group_sent WHERE ref = ? LIMIT 1', [`print:shopee:${r.connection_id || 'primary'}:${r.external_id}:printed`]);
      if (!rows?.length) return null;
      return { etiqueta_em: ms(rows[0].sent_at), envio: '', rastreio: '', codigo_base: r.external_id, pedido_codigo: r.external_id, enviado: false };
    }
    return null;
  }

  // ── Estoque: voltou sozinho? ──
  async function produtos(itens) {
    const skus = [...new Set(itens.map((i) => String(i.sku || '').trim()).filter(Boolean))];
    if (!skus.length) return {};
    const [rows] = await pool.query('SELECT id, sku, bling_id, category_id FROM products WHERE sku IN (?)', [skus]);
    const ids = rows.map((p) => p.id);
    const [units] = ids.length ? await pool.query('SELECT product_id, COUNT(*) AS n FROM units WHERE product_id IN (?) GROUP BY product_id', [ids]) : [[]];
    const comUnidades = new Set(units.filter((u) => Number(u.n) > 0).map((u) => u.product_id));
    return Object.fromEntries(rows.map((p) => [String(p.sku).toUpperCase(), { ...p, serial: SERIAL_CATEGORY_IDS.has(String(p.category_id)) || comUnidades.has(p.id) }]));
  }

  /**
   * { estado: 'esperando' | 'voltou' | 'proposta' | 'aviso', linhas: [texto], itens_proposta: [...] }
   * detectadoMs: até ESPERA_ESTOQUE_MS esperando o caminho automático (cancel-stock roda a cada 5 min).
   */
  async function estoqueAgora(channel, connectionId, externalId, itens, detectadoMs = now()) {
    const prods = await produtos(itens);
    const linhas = []; const proposta = []; let esperando = false; let aviso = false;
    const acessorios = []; const celulares = [];
    for (const i of itens) (prods[String(i.sku || '').toUpperCase()]?.serial ? celulares : acessorios).push({ ...i, produto: prods[String(i.sku || '').toUpperCase()] || null });
    if (celulares.length) {
      const [units] = await pool.query(`SELECT id, product_id, imei, status FROM units WHERE order_id = ? AND status IN ('sold','reserved')`, [externalId]);
      for (const c of celulares) {
        const presos = units.filter((u) => u.product_id === c.produto.id).slice(0, Number(c.qtd || 1));
        if (presos.length) presos.forEach((u) => proposta.push({ product_id: c.produto.id, sku: c.produto.sku, quantidade: 1, unit_id: u.id, imei_final: String(u.imei || '').slice(-6) }));
      }
      if (!proposta.length) linhas.push('📱 Celular: o aparelho continua disponível no MdV.');
    }
    if (acessorios.length) {
      if (channel === 'shopee' && connectionId && connectionId !== 'primary') {
        const [moves] = await pool.query('SELECT op, status FROM shopee_g_stock_moves WHERE connection_id = ? AND order_sn = ?', [connectionId, externalId]);
        const saiu = moves.some((m) => m.op === 'S' && m.status === 'ok');
        const voltou = moves.some((m) => m.op === 'E' && m.status === 'ok');
        if (voltou) linhas.push('📦 Estoque já voltou no sistema.', 'Bling: entrada da Shopee G lançada.');
        else if (!saiu) linhas.push('📦 Estoque já está no sistema.', 'A saída não tinha sido lançada no Bling.');
        else if (now() - detectadoMs < ESPERA_ESTOQUE_MS) esperando = true;
        else acessorios.forEach((a) => proposta.push({ product_id: a.produto?.id || null, sku: a.sku || null, bling_id: a.produto?.bling_id ? String(a.produto.bling_id) : null, quantidade: Number(a.qtd || 1) }));
      } else {
        const [[m]] = await pool.query('SELECT action, bling_pedido FROM marketplace_cancel_moves WHERE channel = ? AND external_id = ? LIMIT 1', [channel, externalId]);
        if (m && ['cancelado', 'ja_cancelado', 'proposta_devolvida'].includes(m.action)) {
          linhas.push('📦 Estoque já voltou no sistema.', m.action === 'proposta_devolvida' ? 'Devolução aprovada pelo dono.' : `Bling: pedido ${m.bling_pedido} cancelado.`);
        } else if (m && m.action === 'nao_no_bling') {
          aviso = true; linhas.push('⚠️ Estoque: o pedido não está no Bling.', 'Confira à mão se a saída foi lançada.');
        } else if (now() - detectadoMs < ESPERA_ESTOQUE_MS) esperando = true;
        else acessorios.forEach((a) => proposta.push({ product_id: a.produto?.id || null, sku: a.sku || null, bling_id: a.produto?.bling_id ? String(a.produto.bling_id) : null, quantidade: Number(a.qtd || 1) }));
      }
    }
    if (esperando) return { estado: 'esperando', linhas: [], itens_proposta: [] };
    const validos = proposta.filter((p) => p.product_id && (p.unit_id || p.bling_id));
    if (proposta.length) {
      if (validos.length === proposta.length) linhas.push('📝 Estoque NÃO voltou sozinho.', 'Proposta de devolução enviada ao dono (aba Aprovar).');
      else { aviso = true; linhas.push('⚠️ Estoque NÃO voltou sozinho.', 'Item sem vínculo no MdV/Bling: devolver à mão.'); }
    }
    const estado = validos.length && validos.length === proposta.length ? 'proposta' : aviso ? 'aviso' : 'voltou';
    return { estado, linhas, itens_proposta: estado === 'proposta' ? validos : [] };
  }

  async function tick() {
    if (running) return { skipped: 'rodando' };
    running = true;
    try {
      await ensure();
      const [[cfg]] = await pool.query("SELECT v FROM marketplace_cancel_print_config WHERE k = 'baseline_done'");
      const baseline = !cfg;
      const out = { novos: 0, baseline: 0, prontos: 0, avisados: 0, erro: 0 };
      const [rows] = await pool.query(`SELECT c.channel, c.connection_id, c.external_id, c.status, c.changed_at, c.sale_json FROM marketplace_sales_cache c
        LEFT JOIN marketplace_cancel_print_alerts a ON a.ref = CONCAT('cancel:', c.channel, ':', c.connection_id, ':', c.external_id)
        WHERE a.ref IS NULL AND LOWER(c.status) IN ('cancelled', 'canceled') AND c.occurred_at > NOW() - INTERVAL 15 DAY
          AND c.channel IN ('mercado_livre', 'tiktok', 'shopee')`);
      for (const r of rows) {
        if (!CANCEL.test(String(r.status))) continue;
        try {
          const sale = json(r.sale_json);
          const et = (await etiqueta(r, sale)) || (await soVia(r)); // cancel-via-v1
          if (!et) { if (now() - (ms(r.changed_at) || now()) > SEM_ETIQUETA_MS) await gravar(r, 'sem_etiqueta'); continue; }
          if (baseline) { await gravar(r, 'baseline'); out.baseline += 1; continue; }
          const [[mv]] = await pool.query('SELECT action FROM marketplace_cancel_moves WHERE channel = ? AND external_id = ? LIMIT 1', [r.channel, r.external_id]);
          if (et.enviado || mv?.action === 'enviado') { await gravar(r, 'enviado'); continue; }
          const info = { canal: r.channel, conexao: r.connection_id || '', pedido: r.external_id, ...et, cancelado_em: ms(r.changed_at) || now(),
            itens: (sale.details?.items || []).map((i) => ({ nome: i.name || 'Produto', sku: i.sku || '', variacao: i.variation || '', qtd: Number(i.quantity || 1) })) };
          await gravar(r, 'esperando', info);
          out.novos += 1;
        } catch (e) { out.erro += 1; logger.warn?.(`[cancel-print] ${r.channel} ${r.external_id}: ${e.message}`); }
      }
      if (baseline) await pool.query("INSERT IGNORE INTO marketplace_cancel_print_config (k, v) VALUES ('baseline_done', '1')");
      // esperando → pronto (estoque resolvido); proposta → confere de novo se voltou sozinho
      const [abertos] = await pool.query("SELECT ref, channel, connection_id, external_id, estado, info, estoque, detectado_ms FROM marketplace_cancel_print_alerts WHERE estado IN ('esperando', 'proposta')");
      for (const a of abertos) {
        try {
          const info = json(a.info);
          const st = await estoqueAgora(a.channel, a.connection_id, a.external_id, info.itens || [], Number(a.detectado_ms));
          if (st.estado === 'esperando') continue;
          if (a.estado === 'esperando') {
            await pool.query('UPDATE marketplace_cancel_print_alerts SET estado = ?, estoque = ?, pronto_ms = ? WHERE ref = ? AND estado = ?',
              [st.estado === 'proposta' ? 'proposta' : 'pronto', JSON.stringify(st), now(), a.ref, 'esperando']);
            out.prontos += 1;
          } else if (st.estado !== 'proposta') {
            // a proposta saiu da lista (voltou sozinho ou foi aplicada): o aviso continua pronto, com o estoque anterior
            await pool.query('UPDATE marketplace_cancel_print_alerts SET estado = ? WHERE ref = ? AND estado = ?', ['pronto', a.ref, 'proposta']);
          }
        } catch (e) { out.erro += 1; logger.warn?.(`[cancel-print] estoque ${a.ref}: ${e.message}`); }
      }
      // WhatsApp: uma vez por pedido, depois da impressão (ou 5 min sem resposta do servidor de casa)
      const [paraAvisar] = await pool.query(`SELECT ref, info, estoque, codigo, pronto_ms, impresso_ms FROM marketplace_cancel_print_alerts
        WHERE estado IN ('pronto', 'proposta') AND whatsapp_ms IS NULL AND pronto_ms IS NOT NULL`);
      for (const a of paraAvisar) {
        if (!a.impresso_ms && now() - Number(a.pronto_ms) < ESPERA_IMPRESSAO_MS) continue;
        const [claim] = await pool.query('UPDATE marketplace_cancel_print_alerts SET whatsapp_ms = ? WHERE ref = ? AND whatsapp_ms IS NULL', [now(), a.ref]);
        if (!claim.affectedRows) continue;
        const info = json(a.info);
        const texto = mensagemCancelamento({ ...info, codigo: a.codigo || codigoReserva(info), estoque: json(a.estoque), impresso: !!a.impresso_ms });
        try {
          const r = await notify(texto);
          if (r === false) throw new Error('grupo desligado');
          out.avisados += 1;
        } catch (e) {
          await pool.query('UPDATE marketplace_cancel_print_alerts SET whatsapp_ms = NULL WHERE ref = ?', [a.ref]);
          logger.warn?.(`[cancel-print] WhatsApp ${a.ref}: ${e.message}`);
          break;
        }
      }
      return out;
    } finally { running = false; }
  }

  /** Avisos prontos para imprimir (últimos 3 dias). O servidor de casa guarda o que já imprimiu (uma vez por pedido). */
  async function feed() {
    await ensure();
    const [rows] = await pool.query(`SELECT ref, info, estoque, codigo, impresso_ms, zj_ms, pronto_ms FROM marketplace_cancel_print_alerts
      WHERE estado IN ('pronto', 'proposta') AND pronto_ms IS NOT NULL AND detectado_ms > ? ORDER BY pronto_ms`, [now() - FEED_DIAS * 86400e3]);
    return { agora: new Date(now()).toISOString(), avisos: rows.map((a) => {
      const info = json(a.info); const c = canalInfo(info.canal, info.conexao);
      return { ref: a.ref, canal: info.canal, conexao: info.conexao || '', canal_nome: c.label, canal_codigo: c.codigo, pedido: info.pedido,
        pedido_codigo: info.pedido_codigo || info.pedido, envio: info.envio || '', rastreio: info.rastreio || '', codigo_base: info.codigo_base || '',
        codigo_reserva: codigoReserva(info), etiqueta_em: info.etiqueta_em ? new Date(info.etiqueta_em).toISOString() : null,
        cancelado_em: info.cancelado_em ? new Date(info.cancelado_em).toISOString() : null, itens: info.itens || [],
        estoque: { estado: json(a.estoque).estado || 'voltou', linhas: json(a.estoque).linhas || [] },
        impresso: !!a.impresso_ms, zj: !!a.zj_ms };
    }) };
  }

  async function ack(body = {}) {
    await ensure();
    const ref = String(body.ref || '').slice(0, 190);
    if (!/^cancel:[a-z_]+:[\w-]*:[\w-]+$/.test(ref)) throw Object.assign(new Error('ref inválida.'), { statusCode: 400 });
    const codigo = String(body.codigo || '').toUpperCase().replace(/[^0-9A-Z ]/g, '').trim().slice(0, 40) || null;
    const coluna = body.impressora === 'zj' ? 'zj_ms' : 'impresso_ms';
    const [r] = await pool.query(`UPDATE marketplace_cancel_print_alerts SET ${coluna} = COALESCE(${coluna}, ?), codigo = COALESCE(?, codigo) WHERE ref = ?`, [now(), codigo, ref]);
    if (!r.affectedRows) throw Object.assign(new Error('Aviso não encontrado.'), { statusCode: 404 });
    return { ok: true };
  }

  /** Propostas/avisos no padrão stock-proposals (agente Estela). */
  async function propostas() {
    await ensure();
    const [rows] = await pool.query(`SELECT ref, info, estoque, estado, pronto_ms FROM marketplace_cancel_print_alerts
      WHERE estado = 'proposta' OR (estado = 'pronto' AND JSON_UNQUOTE(JSON_EXTRACT(estoque, '$.estado')) = 'aviso' AND detectado_ms > ?)`, [now() - 7 * 86400e3]);
    return rows.map((a) => {
      const info = json(a.info); const st = json(a.estoque); const c = canalInfo(info.canal, info.conexao);
      const itens = st.itens_proposta || [];
      const prova = { canal: c.label, pedido: info.pedido, etiqueta_impressa: quando(info.etiqueta_em), cancelado: quando(info.cancelado_em),
        itens: (info.itens || []).map((i) => `${i.qtd}x ${i.sku || i.nome}`) };
      const base = { id: `estela:cancelamento-${info.canal}-${limpo(info.pedido)}`, agente: 'estela', tipo: 'cancelamento_apos_etiqueta', severidade: 'atencao',
        produto: itens[0] ? { id: itens[0].product_id, sku: itens[0].sku || null } : null, prova, desde: info.cancelado_em ? new Date(info.cancelado_em).toISOString() : null };
      if (a.estado !== 'proposta') {
        return { ...base, resumo: `Pedido ${c.label} ${info.pedido} cancelado depois da etiqueta impressa. Por quê: o estoque não voltou sozinho e o pedido não está no Bling.`,
          aviso: 'Correção: conferir à mão se a saída foi lançada e devolver o que faltar.' };
      }
      const texto = itens.map((i) => (i.unit_id ? `aparelho ${i.sku || ''} IMEI final ${i.imei_final || '?'} volta a disponível` : `entrada de ${i.quantidade}x ${i.sku || 'produto'} no Bling`)).join('; ');
      return { ...base, resumo: `Pedido ${c.label} ${info.pedido} cancelado depois da etiqueta impressa e o estoque não voltou sozinho. Por quê: o pacote não foi enviado, os itens estão na loja.`,
        acao: { tipo: 'devolver_estoque_cancelamento', texto: `Correção: ${texto}`.slice(0, 300),
          parametros: { canal: info.canal, conexao: info.conexao || '', pedido: String(info.pedido), itens: itens.map((i) => ({ product_id: i.product_id, quantidade: i.quantidade,
            ...(i.unit_id ? { unit_id: i.unit_id } : { bling_id: i.bling_id }) })) } } };
    });
  }

  /** Depois de aplicada a proposta: registra para o cancel-stock não cancelar o pedido no Bling de novo. */
  async function marcarDevolvido(canal, pedido) {
    await pool.query('INSERT INTO marketplace_cancel_moves (channel, external_id, action) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE action = VALUES(action)', [canal, pedido, 'proposta_devolvida']);
  }
  async function estoqueDoPedido(canal, conexao, pedido) {
    await ensure();
    const [[a]] = await pool.query('SELECT info, detectado_ms FROM marketplace_cancel_print_alerts WHERE ref = ?', [`cancel:${canal}:${conexao || ''}:${pedido}`]);
    if (!a) return null;
    return estoqueAgora(canal, conexao, pedido, json(a.info).itens || [], 0);
  }

  /** Reabre um pedido marcado na primeira rodada (baseline) para a regra rodar nele (uso: os pedidos pedidos pelo dono). */
  async function reabrir(channel, connectionId, externalId) {
    await ensure();
    const [r] = await pool.query("DELETE FROM marketplace_cancel_print_alerts WHERE ref = ? AND estado = 'baseline'", [`cancel:${channel}:${connectionId || ''}:${externalId}`]);
    return r.affectedRows > 0;
  }

  function register(fastify, { requireSyncKey }) {
    fastify.get('/api/marketplace-cancel/print-feed', { preHandler: requireSyncKey }, async (request, reply) => { reply.header('Cache-Control', 'no-store'); return feed(); });
    fastify.post('/api/marketplace-cancel/print-ack', { preHandler: requireSyncKey }, async (request, reply) => {
      try { return await ack(request.body || {}); } catch (e) { return reply.code(e.statusCode || 500).send({ error: e.message }); }
    });
  }

  function start({ everyMs = 2 * 60_000, firstMs = 60_000 } = {}) {
    const run = () => tick().then((r) => { if (r && (r.novos || r.prontos || r.avisados || r.erro)) logger.log?.('[cancel-print]', JSON.stringify(r)); })
      .catch((e) => logger.warn?.(`[cancel-print] ${e.message}`));
    setTimeout(run, firstMs).unref?.();
    setInterval(run, everyMs).unref?.();
  }

  return { tick, feed, ack, propostas, marcarDevolvido, estoqueDoPedido, reabrir, register, start };
}

module.exports = { createCancelAfterPrint, mensagemCancelamento, codigoReserva, canalInfo, ESPERA_ESTOQUE_MS, ESPERA_IMPRESSAO_MS };
