'use strict';

// marketplace-sales-group-v1 (23/11/2026): grupo do WhatsApp só com as vendas dos marketplaces.
// - Venda nova (Shopee, Mercado Livre, TikTok Shop) → mensagem com itens, SKU, variação, valor, cliente, cidade,
//   prazo de postagem e o link do produto no site (para conferir na hora de embalar).
// - Etiqueta: ✅ impressa / ⚠️ não impressa com o motivo (ML e TikTok pela fila de impressão do servidor;
//   Shopee pelo agente do Lenovo em POST /api/marketplace-group/print-event).
// Manda pelo número do robô (Evolution). Na primeira rodada só marca o que já existe (não despeja o histórico).
const crypto = require('crypto');

const SITE = 'https://www.mercadodovale.com.br';
const SKIP_STATUS = /^(unpaid|cancel+ed|in_cancel|payment_required|payment_in_process|pending|to_return|invalid)$/i;
const MAX_AGE_MS = 2 * 24 * 3600e3;
const hashOf = (text) => crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 16);
// marketplace-sales-group-divisor (29/11/2026): toda mensagem do grupo termina com o divisor (o mesmo dos comprovantes térmicos)
// para separar uma mensagem da outra no WhatsApp.
const DIVISOR = '----------------------------';
const comDivisor = (t) => { const s = String(t).replace(/\s+$/, ''); return s.endsWith(DIVISOR) ? s : `${s}\n${DIVISOR}`; };
// divisor-separado-v1 (05/12/2026): pedido do dono ("o divisor está vindo junto com a última mensagem, quero que venha separado").
// O aviso sai SEM o divisor e o divisor vai numa mensagem só dele, no mesmo grupo, ~1 s depois — só se o aviso foi enviado.
// Se o divisor falhar, só registra no log: o aviso não é reenviado nem conta como erro.
// Função única para todos os grupos (Marta, Estela, Miguel, celulares e os avisos do monitor/Clara), para não divergir.
// postText(jid, texto) faz UM envio; falhou = lança erro, devolve false ou devolve { ok: false }.
const DIVISOR_DELAY_MS = 1000;
const semDivisor = (t) => { let s = String(t ?? '').replace(/\s+$/, ''); while (s.endsWith(DIVISOR)) s = s.slice(0, -DIVISOR.length).replace(/\s+$/, ''); return s; };
const enviou = (r) => r !== false && !(r && typeof r === 'object' && r.ok === false);
const filasDivisor = new Map(); // jid → último envio: aviso + divisor não se misturam com outro envio ao mesmo grupo neste processo
// grupo-limpeza-v1 (08/12/2026): onDivisor(resposta) recebe o envio do divisor (o id dele, para apagar junto com o aviso).
// grupo-fim-do-dia-v1 (09/12/2026): todo envio aos grupos passa aqui; o gancho (grupoLimpeza.registrarEnvio, ligado pela Clara)
// guarda o id do aviso e do divisor para apagar quando a proposta for decidida ou no fim do dia. Sem gancho, nada muda.
let groupSentHook = null;
function setGroupSentHook(fn) { groupSentHook = typeof fn === 'function' ? fn : null; }
// msg-numero-v1 (09/12/2026, dono: "cada mensagem enviada para mim deve conter um número, assim copio e lhe peço para ver o que é"):
// todo envio aos grupos dos agentes ganha "🔢 Nº <n>" no fim; o numerador (ligado pela Clara) guarda o texto com o número.
let messageNumberer = null;
function setMessageNumberer(fn) { messageNumberer = typeof fn === 'function' ? fn : null; }
/** telegram-pendencias-v1: o Nº de uma mensagem que vai só para o Telegram (mesma numeração dos grupos). */
async function numerarMensagem(jid, texto) { if (!messageNumberer) return null; try { const n = await messageNumberer(jid, texto); return Number(n) > 0 ? Number(n) : null; } catch { return null; } }
// telegram-sem-grupo-v1 (26/12/2026, dono: "quero tirar esse grupo do whatsapp e jogar para o telegram"): grupo que saiu do WhatsApp → o desvio
// (ligado pelo telegramAgentes) entrega no bot e nada é postado no grupo. Sem desvio, ou grupo que continua, nada muda.
let groupRedirect = null;
function setGroupRedirect(fn) { groupRedirect = typeof fn === 'function' ? fn : null; }
/** id da mensagem no retorno do postText: {id}, {key:{id}}, {json:{key:{id}}} ou um Response do fetch (lido por clone). */
async function idDoEnvio(r) {
  try {
    if (!r || typeof r !== 'object') return null;
    const direto = r.id || r.key?.id || r.json?.key?.id || r.body?.key?.id;
    if (direto) return String(direto);
    if (typeof r.clone === 'function') { const j = await r.clone().json().catch(() => null); return j?.key?.id ? String(j.key.id) : null; }
  } catch {}
  return null;
}
// email-gcode-limpo-v1 (dono, 11/12 00:12: "tire as automações que temos no grupo e deixe só referente ao e-mail"): divisor: false = sem a linha divisória.
function sendWithDivisor(postText, jid, text, { divisorDelayMs = DIVISOR_DELAY_MS, logger = console, onDivisor = null, divisor: comDivisor = true } = {}) {
  const base = semDivisor(text);
  const run = async () => {
    let principal = base;
    if (messageNumberer && !/🔢 Nº \d+\s*$/.test(base)) {
      try { const n = await messageNumberer(jid, base); if (Number(n) > 0) principal = `${base}\n\n🔢 Nº ${n}`; } catch (e) { logger.warn?.(`[grupo] número da mensagem: ${e?.message || e}`); }
    }
    if (groupRedirect) {
      const desvio = await groupRedirect(jid, principal); // null = o grupo continua no WhatsApp
      if (desvio) { if (!desvio.ok) throw new Error('Aviso não foi nem para o Telegram nem para o privado.'); return { ok: true, telegram: true, textoEnviado: principal }; }
    }
    const result = await postText(jid, principal);
    // msg-numero-privado-v1 (10/12/2026, dono: "faltou o numero da mensagem"): quem chama recebe o texto com o Nº (a cópia no privado leva o mesmo número)
    try { if (result && typeof result === 'object') result.textoEnviado = principal; } catch {}
    if (!enviou(result)) return result;
    let divisorId = null;
    if (comDivisor) try {
      if (divisorDelayMs > 0) await new Promise((r) => setTimeout(r, divisorDelayMs));
      const d = await postText(jid, DIVISOR);
      if (enviou(d)) divisorId = await idDoEnvio(d);
      if (enviou(d) && typeof onDivisor === 'function') { try { await onDivisor(d); } catch {} }
      if (!enviou(d)) logger.warn?.(`[grupo] divisor não foi para ${jid}${d?.status ? ` (Evolution ${d.status})` : ''}`);
    } catch (e) { logger.warn?.(`[grupo] divisor não foi para ${jid}: ${e?.message || e}`); }
    if (groupSentHook) { try { await groupSentHook({ grupo: jid, id: await idDoEnvio(result), texto: principal, divisorId }); } catch (e) { logger.warn?.(`[grupo] registro do envio: ${e?.message || e}`); } }
    return result;
  };
  const p = (filasDivisor.get(jid) || Promise.resolve()).then(run);
  const fim = p.then(() => {}, () => {});
  filasDivisor.set(jid, fim);
  fim.then(() => { if (filasDivisor.get(jid) === fim) filasDivisor.delete(jid); });
  return p;
}
// agentes-identificados-v1 (02/12/2026): toda mensagem de agente no grupo começa com o nome de quem manda
// (pedido do dono: "quando algum agente mandar mensagem no grupo, quero que se identifique").
// send/notice põem o cabeçalho; se o texto já vier assinado por um agente conhecido, fica como está (não duplica).
const AGENTES = Object.freeze({
  marta: '🛒 *Marta dos Marketplaces*',
  estela: '📦 *Estela do Estoque*',
  miguel: '🔎 *Miguel do Mercado*',
  celulares: '📱 *Sincronização de celulares*',
});
const AGENTE_PADRAO = 'marta'; // dona do grupo "Vendas Marketplaces MdV": aviso sem agente sai como dela
const temAgente = (t) => Object.values(AGENTES).some((h) => String(t).startsWith(`${h}\n`) || String(t) === h);
// avisos-organizados-v1 (05/12/2026): cabeçalho do agente + linha em branco antes do aviso (padrão aprovado pelo dono).
function comAgente(agente, text) {
  const s = String(text ?? '');
  if (temAgente(s)) return s;
  const head = AGENTES[agente];
  if (!head) throw new Error(`Agente desconhecido: ${agente}`);
  return `${head}\n\n${s.replace(/^\n+/, '')}`;
}
const semMeioEmoji = (t) => String(t).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
const brl = (cents) => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const when = (ms) => new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const json = (v) => { if (!v) return {}; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return {}; } };

function channelLabel(channel, connectionId, shopeeNames = {}) {
  if (channel === 'mercado_livre') return 'Mercado Livre';
  if (channel === 'tiktok') return 'TikTok Shop';
  if (channel === 'shopee') return !connectionId || connectionId === 'primary' ? 'Shopee MV' : (shopeeNames[connectionId] || 'Shopee G');
  return String(channel);
}

// avisos-organizados-v1 (05/12/2026): layout aprovado pelo dono para os avisos do grupo.
// - um dado por linha (nada emendado com " · " na mesma linha; o " · " só fica no título em negrito);
// - linha em branco entre os blocos e entre um item e outro;
// - o link do produto só vai na mensagem da venda nova (etiqueta-sem-link-v1).
const itemTitulo = (item) => `*${Number(item.quantity || 1)}x* ${item.name || 'Produto'}${item.variation ? ` (${item.variation})` : ''}`;
function clienteLinhas(sale) {
  const d = sale?.details || {};
  const addr = d.shipping_address || {};
  const city = [addr.city, addr.state].filter(Boolean).join('/');
  const name = sale?.customer_name || addr.name;
  return [name ? `👤 ${name}` : '', city ? `📍 ${city}` : ''].filter(Boolean);
}
// estoque-vai-ficar-v1 (dono, 09/12/2026): no WhatsApp também, "Estoque atual" e "Vai ficar" (atual - quantidade do pedido).
function estoqueLinhas(item, estoque) {
  if (!estoque) return [];
  const atual = estoque[String(item?.sku || '').trim().toUpperCase()];
  if (!Number.isFinite(atual)) return [];
  const a = Math.max(0, Math.round(atual));
  const fica = Math.max(0, a - Math.max(1, Number(item?.quantity) || 1));
  return [`📦 Estoque atual: ${a} un.`, `➡️ Vai ficar: ${fica} un.${fica <= 0 ? ' · ⚠️ última peça' : ''}`];
}
/** Itens em blocos separados por linha em branco. comPreco/links só na venda nova. */
function itensLinhas(items, { comPreco = false, links = null, estoque = null } = {}) {
  const out = [];
  for (const item of items || []) {
    if (out.length) out.push('');
    out.push(itemTitulo(item));
    if (item.sku) out.push(`SKU: ${item.sku}`);
    out.push(...estoqueLinhas(item, estoque));
    if (comPreco && (item.total_cents || item.unit_price_cents)) out.push(brl(item.total_cents || item.unit_price_cents));
    if (links) {
      const link = links[String(item.sku || '').toUpperCase()];
      out.push(link ? `🔗 ${link}` : '🔗 sem produto com esse SKU no site');
    }
  }
  return out;
}

// shopee-envio-v1 (dono, 22/12/2026): destaca a Entrega Direta da Shopee; envio comum (Correios) fica como antes.
const { envioEspecial } = require('./shopeeEnvio.cjs');
const envioLinha = (nome) => (nome ? `🛵 *${nome}*` : '');
const envioDaVenda = (sale) => (sale?.channel && sale.channel !== 'shopee' ? '' : envioEspecial(sale?.details?.shipping_carrier));

function saleMessage(sale, { label, links = {}, estoque = null }) {
  const d = sale.details || {};
  const lines = [`🛒 *Venda nova · ${label}*`, `🧾 Pedido: ${sale.external_id}`, envioLinha(envioDaVenda(sale)), ...clienteLinhas(sale)].filter(Boolean);
  lines.push('', '📦 *Itens:*', '', ...itensLinhas(d.items, { comPreco: true, links, estoque }));
  lines.push('', `💰 Total: *${brl(sale.total_cents)}*`);
  if (d.payment) lines.push(`💳 ${d.payment}`);
  const shipBy = Number(d.ship_by_date || 0);
  if (shipBy > 0) lines.push(`⏰ Postar até: ${when(shipBy < 1e12 ? shipBy * 1000 : shipBy)}`);
  return lines.join('\n');
}

// marketplace-sales-group-v3: resumo do pedido (cliente, itens, SKU) também no aviso de etiqueta (sem link: etiqueta-sem-link-v1).
function orderSummary(sale, links = null, estoque = null) {
  if (!sale) return '';
  const d = sale.details || {};
  const lines = [];
  const cliente = clienteLinhas(sale);
  if (cliente.length) lines.push(...cliente, '');
  lines.push('📦 *Itens:*', '', ...itensLinhas(d.items, { links: links && Object.keys(links).length ? links : null, estoque }));
  if (sale.total_cents) lines.push('', `💰 Total: *${brl(sale.total_cents)}*`);
  return lines.join('\n');
}

// marketplace-sales-group-v5: se a venda já foi avisada no grupo, a etiqueta traz só os itens (sem repetir cliente, link e total).
function shortSummary(sale, estoque = null) {
  return itensLinhas(sale?.details?.items, { estoque }).join('\n');
}

// texto-curto-v1: motivo e instrução vêm de fora (API da Shopee/ML); uma frase por linha.
const quebra = (prefixo, texto) => require('./agentText.cjs').linhas(prefixo, texto).join('\n');
// codigo-no-aviso-v1 (dono, 08/12/2026): "coloque o código que estamos colocando em cada etiqueta". O código de separação
// (ex.: "SM X0Y") é calculado pelo agente de impressão (scripts/codigo-separacao.cjs) e chega pronto; aqui só valida.
function limpaCodigo(v) {
  const c = String(v || '').toUpperCase().replace(/\s+/g, ' ').trim();
  return /^[A-Z]{2} [0-9A-Z]{3,40}$/.test(c) ? c : '';
}
function printMessage({ ok, label, order, codigo, envio = '', tracking, stage, reason, instructions, summary = '' }) {
  // avisos-organizados-v1: dados do pedido / etapa e motivo / o que fazer / itens, cada um no seu bloco.
  const cod = limpaCodigo(codigo);
  const blocos = [[`${ok ? '🖨️✅ *Etiqueta impressa' : '⚠️❌ *Etiqueta NÃO impressa'} · ${label}*`, `🧾 Pedido: ${order}`, envioLinha(envio), cod ? `🏷️ Código: ${cod}` : '', tracking ? `🚚 Rastreio: ${tracking}` : '']];
  if (!ok) {
    blocos.push([stage ? `📍 Etapa: ${stage}` : '', quebra('❓ Motivo: ', String(reason || 'não informado').slice(0, 600))]);
    if (instructions) blocos.push([quebra('🛠️ O que fazer: ', String(instructions).slice(0, 500))]);
  }
  if (summary) blocos.push([summary]);
  return blocos.map((b) => b.filter(Boolean).join('\n')).filter(Boolean).join('\n\n');
}

function createMarketplaceSalesGroup({ pool, evolution = {}, fetchImpl = globalThis.fetch, now = () => Date.now(), logger = console, delayMs = 1500,
  divisorDelayMs = Math.min(delayMs, DIVISOR_DELAY_MS) }) { // divisor-separado-v1
  const evo = {
    url: String(evolution.url ?? process.env.EVOLUTION_SERVER_URL ?? '').replace(/\/+$/, ''),
    key: evolution.key ?? process.env.EVOLUTION_API_KEY ?? '',
    instance: evolution.instance ?? process.env.N8N_BOT_EVOLUTION_INSTANCE_NAME ?? '',
  };
  let ready = null;
  let running = false;
  function ensure() {
    if (!ready) ready = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_group_config (k VARCHAR(60) PRIMARY KEY, v TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4`);
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_group_sent (ref VARCHAR(190) PRIMARY KEY, kind VARCHAR(20) NOT NULL,
        sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, ok TINYINT NOT NULL DEFAULT 1) DEFAULT CHARSET=utf8mb4`);
      // codigo-no-aviso-v1: código de separação por pedido (canal:id), para o aviso da fila ML/TikTok.
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_group_codigo (ref VARCHAR(120) PRIMARY KEY, codigo VARCHAR(60) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4`);
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }
  async function config() {
    await ensure();
    const [rows] = await pool.query('SELECT k, v FROM marketplace_group_config');
    return Object.fromEntries((rows || []).map((r) => [r.k, r.v]));
  }
  async function setConfig(k, v) { await ensure(); await pool.query('INSERT INTO marketplace_group_config (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, String(v)]); }
  async function wasSent(ref) { const [r] = await pool.query('SELECT 1 FROM marketplace_group_sent WHERE ref = ? LIMIT 1', [ref]); return r.length > 0; }
  async function wasAnnounced(ref) { const [r] = await pool.query('SELECT 1 FROM marketplace_group_sent WHERE ref = ? AND ok = 1 LIMIT 1', [ref]); return r.length > 0; }
  async function markSent(ref, kind, ok = 1) { await pool.query('INSERT IGNORE INTO marketplace_group_sent (ref, kind, ok) VALUES (?, ?, ?)', [ref.slice(0, 190), kind, ok ? 1 : 0]); }

  async function send(groupJid, text, { agente = AGENTE_PADRAO } = {}) {
    if (!evo.url || !evo.key || !evo.instance || typeof fetchImpl !== 'function') throw new Error('Evolution não configurada.');
    const post = async (jid, texto) => {
      const res = await fetchImpl(`${evo.url}/message/sendText/${encodeURIComponent(evo.instance)}`, {
        method: 'POST', headers: { apikey: evo.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ number: jid, text: texto }), signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`Evolution respondeu ${res.status}`);
      const j = typeof res.json === 'function' ? await res.json().catch(() => null) : null; // grupo-fim-do-dia-v1: o id para apagar depois
      return { ok: true, id: j?.key?.id || null };
    };
    return sendWithDivisor(post, groupJid, semMeioEmoji(comAgente(agente, text)), { divisorDelayMs, logger }) // divisor-separado-v1
      .then((r) => (r && typeof r === 'object' && r.ok === true ? true : r)); // quem chama continua recebendo true
  }

  // codigo-no-aviso-v1: guarda/acha o código do pedido; falha aqui nunca impede o aviso.
  const codigoRefs = (channel, ids) => [...new Set((ids || []).map((x) => String(x || '').trim()).filter(Boolean))]
    .slice(0, 5).map((id) => `${String(channel || '').slice(0, 20)}:${id.slice(0, 90)}`);
  async function saveCodigo(channel, ids, codigo) {
    const cod = limpaCodigo(codigo); const refs = codigoRefs(channel, ids);
    if (!cod || !refs.length) return false;
    try {
      await ensure();
      for (const ref of refs) await pool.query('INSERT INTO marketplace_group_codigo (ref, codigo) VALUES (?, ?) ON DUPLICATE KEY UPDATE codigo = VALUES(codigo)', [ref, cod]);
      await pool.query('DELETE FROM marketplace_group_codigo WHERE created_at < NOW() - INTERVAL 10 DAY');
      return true;
    } catch (e) { logger.warn?.(`[marketplace-group] código não guardado: ${e.message}`); return false; }
  }
  async function codigoFor(channel, ids) {
    const refs = codigoRefs(channel, ids);
    if (!refs.length) return '';
    try {
      const [rows] = await pool.query(`SELECT codigo FROM marketplace_group_codigo WHERE ref IN (${refs.map(() => '?').join(',')}) LIMIT 1`, refs);
      return limpaCodigo(rows?.[0]?.codigo);
    } catch { return ''; }
  }

  async function shopeeNames() {
    try {
      const [rows] = await pool.query('SELECT id, display_name FROM shopee_shop_connections');
      return Object.fromEntries((rows || []).map((r) => [String(r.id), String(r.display_name || 'Shopee')]));
    } catch { return {}; }
  }
  async function productLinks(skus) {
    const list = [...new Set(skus.map((s) => String(s || '').trim()).filter(Boolean))];
    if (!list.length) return {};
    const [rows] = await pool.query(`SELECT sku, slug, id FROM products WHERE sku IN (${list.map(() => '?').join(',')})`, list);
    return Object.fromEntries((rows || []).map((r) => [String(r.sku).toUpperCase(), `${SITE}/produto/${encodeURIComponent(r.slug || r.id)}`]));
  }

  // estoque-vai-ficar-v1: estoque do produto pelo SKU (o mesmo número do comprovante: products.stock_quantity). Erro = sem as linhas.
  async function productStock(skus) {
    const list = [...new Set((skus || []).map((s) => String(s || '').trim()).filter(Boolean))];
    if (!list.length) return null;
    try {
      const [rows] = await pool.query(`SELECT sku, stock_quantity FROM products WHERE sku IN (${list.map(() => '?').join(',')})`, list);
      const out = {};
      for (const r of rows || []) { const n = Number(r.stock_quantity); if (Number.isFinite(n)) out[String(r.sku).toUpperCase()] = Math.max(out[String(r.sku).toUpperCase()] ?? 0, n); }
      return Object.keys(out).length ? out : null;
    } catch { return null; }
  }

  // shopee-envio-v1: a transportadora do pedido, já guardada na venda; falha aqui nunca impede o aviso.
  async function envioFor(order) {
    try {
      const [rows] = await pool.query('SELECT connection_id, external_id, sale_json FROM marketplace_sales_cache WHERE channel = ? AND external_id IN (?) LIMIT 1', ['shopee', order]);
      return envioDaVenda(json(rows?.[0]?.sale_json));
    } catch { return ''; }
  }
  async function summaryFor(channel, ids) {
    const list = [...new Set((ids || []).map((x) => String(x || '').trim()).filter(Boolean))];
    if (!list.length) return '';
    try {
      const [rows] = await pool.query(`SELECT connection_id, external_id, sale_json FROM marketplace_sales_cache WHERE channel = ? AND external_id IN (${list.map(() => '?').join(',')}) LIMIT 1`, [channel, ...list]);
      if (!rows?.length) return '';
      const sale = json(rows[0].sale_json);
      const estoque = await productStock((sale?.details?.items || []).map((i) => i.sku));
      if (await wasAnnounced(`sale:${channel}:${rows[0].connection_id}:${rows[0].external_id}`)) return shortSummary(sale, estoque);
      // etiqueta-sem-link-v1: o link do produto vai só na mensagem da venda; a da etiqueta nunca repete o link.
      return orderSummary(sale, null, estoque);
    } catch { return ''; }
  }

  // Coleta o que ainda não foi avisado. baseline=true só marca (primeira rodada).
  async function pending() {
    const items = [];
    const [sales] = await pool.query(`SELECT channel, connection_id, external_id, occurred_at, status, sale_json FROM marketplace_sales_cache
      WHERE occurred_at > NOW() - INTERVAL 3 DAY ORDER BY occurred_at`);
    for (const row of sales || []) {
      const ref = `sale:${row.channel}:${row.connection_id}:${row.external_id}`;
      items.push({ ref, kind: 'sale', row, skip: SKIP_STATUS.test(String(row.status || '').trim()) });
    }
    // v4: impressa = etiqueta impressa nas últimas 24 h (updated_at muda quando o envio vira "enviado"/"entregue").
    const [ml] = await pool.query(`SELECT shipment_id, order_id, pack_id, status, tracking_number, last_error, updated_at FROM mercado_livre_print_jobs
      WHERE (status = 'printed' AND label_printed_at > NOW() - INTERVAL 1 DAY) OR (status = 'intervention' AND updated_at > NOW() - INTERVAL 3 DAY)`).catch(() => [[]]);
    for (const j of ml || []) {
      const err = j.status === 'intervention' ? String(j.last_error || 'Remessa não está pronta para imprimir no Mercado Livre.') : '';
      items.push({ ref: `print:ml:${j.shipment_id}:${j.status}${err ? `:${hashOf(err)}` : ''}`, kind: 'print', lookup: ['mercado_livre', [j.order_id, j.pack_id]],
        codigoKey: ['mercado-livre', [j.order_id, j.shipment_id, j.pack_id]], print: {
        ok: j.status === 'printed', label: 'Mercado Livre', order: j.order_id || j.shipment_id, tracking: j.tracking_number, stage: 'Impressão', reason: err,
        instructions: err ? 'Abra a venda no Mercado Livre, resolva o que está no motivo e imprima de novo pelo painel.' : '' } });
    }
    const [tt] = await pool.query(`SELECT package_id, order_id, status, tracking_number, last_error, updated_at FROM tiktok_shop_print_jobs
      WHERE (status = 'printed' AND label_printed_at > NOW() - INTERVAL 1 DAY) OR (status = 'intervention' AND updated_at > NOW() - INTERVAL 3 DAY)`).catch(() => [[]]);
    for (const j of tt || []) {
      const err = j.status === 'intervention' ? String(j.last_error || 'Falha na impressão.') : '';
      items.push({ ref: `print:tiktok:${j.package_id}:${j.status}${err ? `:${hashOf(err)}` : ''}`, kind: 'print', lookup: ['tiktok', [j.order_id]],
        codigoKey: ['tiktok', [j.order_id, j.package_id]], print: {
        ok: j.status === 'printed', label: 'TikTok Shop', order: j.order_id, tracking: j.tracking_number, stage: 'Impressão', reason: err,
        instructions: err ? 'Abra o pedido no TikTok Shop, resolva o que está no motivo e imprima de novo pelo painel.' : '' } });
    }
    return items;
  }

  async function tick() {
    if (running) return { skipped: 'rodando' };
    running = true;
    try {
      const cfg = await config();
      if (!cfg.group_jid || cfg.enabled === '0') return { skipped: 'desligado' };
      const baseline = cfg.baseline_done !== '1';
      const items = await pending();
      const names = await shopeeNames();
      let sent = 0;
      for (const it of items) {
        if (await wasSent(it.ref)) continue;
        if (it.kind === 'sale' && it.skip) continue; // não pago/cancelado: espera mudar de status
        if (baseline) { await markSent(it.ref, it.kind, 0); continue; }
        let text;
        if (it.kind === 'sale') {
          const sale = json(it.row.sale_json);
          if (now() - new Date(it.row.occurred_at).getTime() > MAX_AGE_MS) { await markSent(it.ref, it.kind, 0); continue; }
          const links = await productLinks((sale.details?.items || []).map((i) => i.sku));
          const estoque = await productStock((sale.details?.items || []).map((i) => i.sku));
          text = saleMessage({ ...sale, external_id: sale.external_id || it.row.external_id }, { label: channelLabel(it.row.channel, it.row.connection_id, names), links, estoque });
        } else text = printMessage({ ...it.print, codigo: it.codigoKey ? await codigoFor(...it.codigoKey) : '', summary: it.lookup ? await summaryFor(...it.lookup) : '' });
        try { await send(cfg.group_jid, text, { agente: 'marta' }); await markSent(it.ref, it.kind); sent += 1; }
        catch (e) { logger.warn?.(`[marketplace-group] envio falhou (${it.ref}): ${e.message}`); break; }
        await new Promise((r) => setTimeout(r, delayMs));
      }
      if (baseline) await setConfig('baseline_done', '1');
      return { sent, baseline };
    } finally { running = false; }
  }

  // Shopee (agente do Lenovo): resultado da impressão.
  async function printEvent(body = {}) {
    const cfg = await config();
    if (!cfg.group_jid || cfg.enabled === '0') return { ok: false, skipped: 'desligado' };
    const order = String(body.order || '').trim().slice(0, 60);
    if (!order) throw Object.assign(new Error('Pedido obrigatório.'), { statusCode: 400 });
    const ok = body.ok === true;
    const reason = String(body.reason || body.message || '').slice(0, 800);
    const ref = `print:${String(body.channel || 'shopee').slice(0, 20)}:${String(body.connection || '').slice(0, 40)}:${order}:${ok ? 'printed' : `err:${hashOf(`${body.stage}|${reason}`)}`}`;
    if (await wasSent(ref)) return { ok: true, skipped: 'repetido' };
    const names = await shopeeNames();
    const label = body.label ? String(body.label).slice(0, 40) : channelLabel('shopee', String(body.connection || ''), names);
    const summary = await summaryFor('shopee', [order]);
    const codigo = limpaCodigo(body.codigo);
    if (codigo) await saveCodigo(String(body.channel || 'shopee'), [order], codigo);
    const envio = envioEspecial(body.envio) || await envioFor(order);
    await send(cfg.group_jid, printMessage({ summary, ok, label, order, codigo, envio, tracking: String(body.tracking || '').trim().slice(0, 60), stage: body.stage, reason, instructions: body.instructions }), { agente: 'marta' });
    await markSent(ref, 'print', ok);
    return { ok: true };
  }

  function start({ everyMs = 2 * 60_000, firstMs = 40_000 } = {}) {
    const run = () => tick().catch((e) => logger.warn?.(`[marketplace-group] ${e.message}`));
    setTimeout(run, firstMs).unref?.();
    setInterval(run, everyMs).unref?.();
  }

  function register(fastify, { requireSyncKey, requireAdminBearerToken }) {
    fastify.post('/api/marketplace-group/print-event', { preHandler: requireSyncKey }, async (request, reply) => {
      try { return await printEvent(request.body || {}); }
      catch (e) { return reply.code(e.statusCode || 500).send({ error: e.message }); }
    });
    // codigo-no-aviso-v1: agentes ML/TikTok mandam o código do pedido (sem aviso no grupo; o aviso sai pela fila).
    fastify.post('/api/marketplace-group/codigo', { preHandler: requireSyncKey }, async (request, reply) => {
      const b = request.body || {};
      const ids = [b.order, ...(Array.isArray(b.ids) ? b.ids : [])];
      const saved = await saveCodigo(String(b.channel || ''), ids, b.codigo);
      return saved ? { ok: true } : reply.code(400).send({ error: 'Código ou pedido inválido.' });
    });
    fastify.get('/admin/marketplace-group', { preHandler: requireAdminBearerToken }, async () => {
      const cfg = await config();
      return { group_jid: cfg.group_jid || null, enabled: cfg.enabled !== '0', baseline_done: cfg.baseline_done === '1' };
    });
    fastify.post('/admin/marketplace-group', { preHandler: requireAdminBearerToken }, async (request) => {
      const b = request.body || {};
      if (b.group_jid !== undefined) {
        if (!/^\d{10,30}@g\.us$/.test(String(b.group_jid))) throw Object.assign(new Error('Grupo inválido.'), { statusCode: 400 });
        await setConfig('group_jid', b.group_jid);
      }
      if (b.enabled !== undefined) await setConfig('enabled', b.enabled ? '1' : '0');
      return { ok: true };
    });
  }

  // Aviso avulso no grupo (ex.: estoque da loja PF não baixado).
  // agentes-identificados-v1: notice(text, { agente }) ou notice({ agente, texto }). Sem agente e sem cabeçalho = Marta.
  async function notice(text, opts = {}) {
    const msg = text && typeof text === 'object' ? text : { texto: text, agente: opts.agente };
    const cfg = await config();
    if (!cfg.group_jid || cfg.enabled === '0') return false;
    return send(cfg.group_jid, msg.texto, { agente: msg.agente || AGENTE_PADRAO });
  }

  return { tick, printEvent, start, register, config, setConfig, saleMessage, printMessage, notice, saveCodigo, codigoFor };
}

// stock-auditor-v1: o auditor de estoque usa o mesmo divisor e a mesma limpeza de emoji no grupo dele.
module.exports = { limpaCodigo, AGENTES, comAgente, temAgente, shortSummary, itensLinhas, createMarketplaceSalesGroup, saleMessage, printMessage, orderSummary, channelLabel, SKIP_STATUS, DIVISOR, comDivisor, semMeioEmoji,
  sendWithDivisor, semDivisor, DIVISOR_DELAY_MS, setGroupSentHook, setMessageNumberer, setGroupRedirect, idDoEnvio, numerarMensagem }; // divisor-separado-v1, grupo-fim-do-dia-v1
