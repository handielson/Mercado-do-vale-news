'use strict';

// bot-focus-offer-v1 (07/12/2026, pedido do dono; casos finais 1939 e 9159).
// Oferta de UM aparelho que sai por fora do fluxo do robô (Vera pelo painel em /agent/monitor/send, card do coordenador
// com mídia registrada em /n8n-bot/messages/log, equipe respondendo à mão no WhatsApp → /n8n-bot/client-control/handoff)
// grava o aparelho em foco no MESMO estado que o robô usa: n8n_bot_client_controls.conversation_state.salesPostList
// (o que o "Controle Bot - Aplicar Controle" hidrata no staticData.salesPostList[jid] a cada mensagem do cliente), com
// 1 opção no formato que o card do aparelho grava no "Vendas - Contexto Produtos" (salesOfferCardV1).
// - com o campo foco {sku | productId, tipo: 'oferta'|'card', aguardando: 'cor'|'confirmacao'|null}: grava esse aparelho;
// - sem ele: detecção determinística do texto (card "📱 <modelo> — <RAM>/<ROM>", card "📱 *<modelo>*" + "💾 Memória: 8GB RAM + 256GB",
//   ou nome do catálogo + memória + pergunta). O SKU vem do catálogo; na dúvida (nenhum ou 2+ modelos, 2+ memórias, lista), não grava.
// - a revisão do estado sobe 1 (o robô reidrata; execução em andamento com a revisão velha refaz com o estado novo);
//   a versão do evento não muda, para não descartar mensagem do cliente.
// - aguardando 'confirmacao' com 1 cor em estoque → awaiting_purchase_confirmation + pedido pronto (o "sim" segue a confirmação);
//   com 2+ cores a cor ainda falta → aguardando 'cor'.
// Telefone e texto nunca saem nos logs.

const crypto = require('node:crypto');
const { parcelasDaTabela } = require('./agentInstallments.cjs');

const MARK = 'bot-focus-offer-v1';
const TTL_MS = 24 * 60 * 60 * 1000;
const plain = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const brl = (cents) => (Math.round(Number(cents) || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const gb = (v) => { const m = String(v ?? '').match(/(\d+(?:[.,]\d+)?)\s*(tb|gb)?/i); if (!m) return 0; const n = Number(m[1].replace(',', '.')); return /tb/i.test(m[2] || '') ? n * 1024 : n; };
const specsOf = (row) => { if (row?.specs && typeof row.specs === 'object') return row.specs; try { return JSON.parse(row?.specs || '{}') || {}; } catch { return {}; } };
const imagesOf = (row) => { let v = row?.images; if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = []; } } return (Array.isArray(v) ? v : []).filter((u) => /^https:\/\//.test(String(u || ''))); };

const MEM_RE = /(\d{1,2})\s*gb(?:\s*(?:de\s*)?ram)?\s*(?:\/|\+|,|e|-)\s*(\d{2,4})\s*(gb|tb)\b/gi;
const COLOR_Q = /\b(?:cor que (?:voce|vc) prefere|qual cor|qual (?:a )?cor|qual das cores|quais cores|prefere (?:o |a )?(?:preto|branco|azul|verde|roxo|rosa|cinza|prata|dourado|amarelo|titanio)\b.*\bou\b)/;
const CONFIRM_Q = /\b(?:posso separar|quer que eu separe|separo (?:o seu|um|pra voce|para voce)|responder sim|quer garantir|vamos fechar|fechamos)\b/;

// Lê o texto enviado e diz se é oferta de UM aparelho: {modelo|null, ram, rom, tipo, aguardando}. null = não é oferta de um aparelho.
function detectOfferText(text) {
  const raw = String(text || '');
  if (!raw.trim() || raw.length > 2000) return null;
  if (/(?:^|\n|\|)\s*\d{1,2}\s*[.)-]\s+\S/.test(raw)) return null; // lista numerada
  const lines = raw.split(/\n|\[\[BR\]\]|\[\[MSG\]\]/);
  const phoneLines = lines.filter((l) => /📱/u.test(l));
  const RAMS = new Set([2, 3, 4, 6, 8, 12, 16, 24]), ROMS = new Set([32, 64, 128, 256, 512, 1024]);
  const mems = [...plain(raw).matchAll(/(\d{1,2})\s*gb(?:\s*(?:de\s*)?ram)?\s*(?:e|\+)?\s*(\d{2,4})\s*(gb|tb)\b/g)]
    .map((m) => `${Number(m[1])}/${Number(m[2]) * (m[3] === 'tb' ? 1024 : 1)}`);
  // "8/256" sem GB (só RAM e armazenamento que existem, para não confundir com data)
  for (const m of raw.matchAll(/(?<![\d/])(\d{1,2})\s*\/\s*(\d{2,4})(?![\d/])/g)) {
    if (RAMS.has(Number(m[1])) && ROMS.has(Number(m[2]))) mems.push(`${Number(m[1])}/${Number(m[2])}`);
  }
  const memSet = [...new Set(mems)];
  if (memSet.length !== 1) return null;
  const [ram, rom] = memSet[0].split('/').map(Number);
  const tail = plain(raw.slice(-400));
  const aguardando = COLOR_Q.test(tail) ? 'cor' : (CONFIRM_Q.test(tail) ? 'confirmacao' : null);
  // card = ficha do aparelho sem pergunta no fim (a pergunta vem na mensagem seguinte); com pergunta é oferta
  const tipo = /[?？]/.test(raw.slice(-300)) ? 'oferta' : 'card';
  if (phoneLines.length > 1) {
    const names = new Set(phoneLines.map((l) => plain(l.replace(/[—–-].*$/, '').replace(/\d+\s*gb.*$/i, ''))).filter((n) => n && !/^\d/.test(n)));
    if (names.size > 1) return null;
  }
  // card A: "📱 Poco X8 Pro 5G — 8GB/256GB"
  for (const l of phoneLines) {
    const m = l.match(/📱\s*\*?\s*([^*\n]+?)\s*\*?\s*[—–-]\s*\d{1,2}\s*GB/iu);
    if (m && plain(m[1]).length >= 3) return { modelo: clean(m[1], 120), ram, rom, tipo, aguardando };
  }
  // card B: "📱 *Redmi 15*" + "💾 Memória: 8GB RAM + 256GB"
  for (const l of phoneLines) {
    const m = l.match(/📱\s*\*([^*\n]{3,120})\*\s*$/u);
    if (m) return { modelo: clean(m[1], 120), ram, rom, tipo, aguardando };
  }
  // nome do catálogo + memória + pergunta (o nome é casado depois, no catálogo)
  if (!/[?？]/.test(raw)) return null;
  return { modelo: null, ram, rom, tipo: 'oferta', aguardando };
}

// Linhas do catálogo (DB ou /products) de UM modelo e UMA configuração → salesPostList com 1 opção (formato do Contexto Produtos).
function buildFocusState(rows, { tipo = 'oferta', aguardando = null, taxas = null, now = Date.now(), origem = 'agente', sku = '' } = {}) {
  const priceOf = (r) => {
    const promo = Number(r.price_promo || 0);
    const on = promo > 0 && (!r.promo_start || Date.parse(r.promo_start) <= now) && (!r.promo_end || Date.parse(r.promo_end) >= now);
    return { cents: Math.round(on ? promo : Number(r.price_retail || 0)), promoActive: on, retail: Math.round(Number(r.price_retail || 0)), promoEnd: on ? (r.promo_end || null) : null };
  };
  const live = rows.filter((r) => Number(r.stock_quantity || 0) > 0 && priceOf(r).cents > 0);
  if (!live.length) return null;
  const byColor = new Map();
  for (const r of live) {
    const color = clean(specsOf(r).color || specsOf(r).cor || '', 40);
    const key = plain(color) || r.id;
    const cur = byColor.get(key);
    if (cur) { cur.stock += Number(r.stock_quantity || 0); cur.rows.push(r); } else byColor.set(key, { color, stock: Number(r.stock_quantity || 0), rows: [r] });
  }
  const pref = sku ? live.find((r) => plain(r.sku) === plain(sku)) : null;
  const head = pref || live[0];
  const sp = specsOf(head);
  const memory = `${sp.ram}/${sp.storage}`.replace(/\s+/g, '');
  const card = (cents) => {
    const p = taxas ? parcelasDaTabela(cents, taxas) : null;
    const twelve = Array.isArray(p) ? p.find((x) => Number(x.n) === 12) : null;
    return twelve ? { installments: 12, installment: brl(Math.round(twelve.valorParcela * 100)), total: brl(Math.round(twelve.total * 100)) } : null;
  };
  const urlOf = (r) => (r.slug ? 'https://mercadodovale.com.br/produto/' + r.slug : '');
  const hp = priceOf(head);
  const colors = [...byColor.values()].map((c) => {
    const r = c.rows.find((x) => pref && x.id === pref.id) || c.rows[0];
    const p = priceOf(r);
    return { memory, price: brl(p.cents), promoEnd: p.promoEnd, promoActive: p.promoActive, retailPrice: brl(p.retail), priceCents: p.cents, card: card(p.cents),
      color: c.color, productId: r.id, sku: r.sku || '', stock: c.stock, url: urlOf(r), images: imagesOf(r).slice(0, 3), blueprintImageUrl: '' };
  });
  const productIds = colors.map((c) => c.productId);
  const option = { number: 1, name: clean(head.name, 160), featureSummary: '', condition: 'new', conditionNote: '', memory,
    price: brl(hp.cents), priceCents: hp.cents, promoEnd: hp.promoEnd, promoActive: hp.promoActive, retailPrice: brl(hp.retail),
    sku: head.sku || '', productId: head.id, card: card(hp.cents), url: urlOf(head),
    memoryOptions: [{ memory, priceCents: hp.cents, price: brl(hp.cents), promoEnd: hp.promoEnd, promoActive: hp.promoActive, retailPrice: brl(hp.retail),
      sku: head.sku || '', productId: head.id, card: card(hp.cents), url: urlOf(head), productIds, colors: colors.map((c) => c.color) }],
    colors };
  const at = new Date(now).toISOString();
  const wait = aguardando === 'confirmacao' && colors.length > 1 ? 'cor' : (aguardando === 'cor' || aguardando === 'confirmacao' ? aguardando : null);
  const state = { flow: 'sales_post_list', step: 'awaiting_product_choice', preparedForInboundWaMessageId: '', photoChoiceOfferedV1: false,
    createdAt: at, updatedAt: at, expiresAt: now + TTL_MS, categoryId: String(head.category_id || ''),
    filters: { nfc: '', network: '', ramGb: [], storageGb: [] }, options: [option],
    externalFocusV1: { origem: clean(origem, 40), tipo: tipo === 'card' ? 'card' : 'oferta', aguardando: wait, sku: head.sku || '', productId: head.id, at } };
  if (wait === 'confirmacao' && colors.length === 1) {
    const c = colors[0];
    Object.assign(state, { step: 'awaiting_purchase_confirmation', selectedOptionNumber: 1, selectedColor: c.color,
      orderDraft: { productId: c.productId, productIds, sku: c.sku, promoEnd: c.promoEnd, name: option.name, memory, color: c.color, price: c.price,
        unitPriceCents: c.priceCents, url: c.url || option.url, quantity: 1 } });
  }
  return state;
}

function createBotFocusOffer({ pool, now = () => Date.now(), logger = console } = {}) {
  const COLS = `id, name, sku, slug, price_retail, price_promo, promo_start, promo_end, stock_quantity, category_id, specs, images`;
  const BASE = `status = 'active' AND (is_parent = 0 OR is_parent IS NULL) AND (\`condition\` IS NULL OR \`condition\` IN ('', 'new', 'novo'))`;

  // Mesmo modelo (nome) e mesma configuração (RAM/armazenamento) do aparelho indicado.
  async function rowsOfConfig(name, ram, rom) {
    const [rows] = await pool.query(`SELECT ${COLS} FROM products WHERE ${BASE} AND name = ?`, [name]);
    return (rows || []).filter((r) => plain(r.name) === plain(name) && gb(specsOf(r).ram) === ram && gb(specsOf(r).storage) === rom);
  }

  async function resolveFoco(foco = {}) {
    const sku = clean(foco.sku, 100), productId = clean(foco.productId ?? foco.product_id, 36);
    if (!sku && !productId) return { motivo: 'foco sem sku nem productId' };
    const [rows] = await pool.query(`SELECT ${COLS} FROM products WHERE ${BASE} AND ${productId ? 'id = ?' : 'sku = ?'} LIMIT 5`, [productId || sku]);
    const head = (rows || [])[0];
    if (!head) return { motivo: 'produto não encontrado no catálogo' };
    const sp = specsOf(head);
    return { rows: await rowsOfConfig(head.name, gb(sp.ram), gb(sp.storage)), sku: head.sku };
  }

  async function resolveTexto(det) {
    if (det.modelo) {
      const rows = await rowsOfConfig(det.modelo, det.ram, det.rom);
      if (!rows.length) return { motivo: 'modelo do card não está no catálogo' };
      return { rows };
    }
    // nome + memória + pergunta: o texto tem de citar UM modelo do catálogo com essa configuração em estoque
    const [rows] = await pool.query(`SELECT ${COLS} FROM products WHERE ${BASE} AND stock_quantity > 0`);
    const text = ' ' + plain(det.texto) + ' ';
    const names = [...new Set((rows || []).filter((r) => gb(specsOf(r).ram) === det.ram && gb(specsOf(r).storage) === det.rom).map((r) => clean(r.name, 160)))]
      .filter((n) => plain(n).length >= 4 && text.includes(' ' + plain(n) + ' '));
    // "Poco X8 Pro 5G" contém "Poco X8"? fica o nome mais longo; dois modelos diferentes → dúvida, não grava
    const longest = names.filter((n) => !names.some((o) => o !== n && (' ' + plain(o) + ' ').includes(' ' + plain(n) + ' ')));
    if (longest.length !== 1) return { motivo: longest.length ? 'mais de um modelo no texto' : 'nenhum modelo do catálogo no texto' };
    return { rows: (rows || []).filter((r) => plain(r.name) === plain(longest[0])) };
  }

  async function taxas() {
    try { const [r] = await pool.query('SELECT method, channel, installments, applied_fee_pct, operator_fee_pct FROM payment_fees'); return r; }
    catch { return null; }
  }

  // Grava conversation_state.salesPostList (CAS pela revisão, como /n8n-bot/client-control/conversation-state).
  async function gravar(remoteJid, state) {
    const jid = clean(remoteJid, 120);
    const phone = jid.replace(/@.*$/, '').replace(/\D/g, '');
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query('SELECT conversation_state, conversation_state_revision FROM n8n_bot_client_controls WHERE remote_jid = ? LIMIT 1 FOR UPDATE', [jid]);
      const row = rows?.[0];
      let current = {};
      try { current = typeof row?.conversation_state === 'string' ? JSON.parse(row.conversation_state || '{}') || {} : (row?.conversation_state || {}); } catch { current = {}; }
      const next = { ...current, salesPostList: state };
      delete next.pendingDeviceClarification; // o aparelho em foco substitui a dúvida de modelo pendente
      const revision = Number(row?.conversation_state_revision || 0) + 1;
      if (row) {
        await conn.query(`UPDATE n8n_bot_client_controls SET conversation_state = ?, conversation_state_revision = ?, conversation_state_updated_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP WHERE remote_jid = ?`, [JSON.stringify(next), revision, jid]);
      } else {
        await conn.query(`INSERT INTO n8n_bot_client_controls (id, remote_jid, phone, conversation_state, conversation_state_revision, conversation_state_updated_at, last_seen_at)
          VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`, [crypto.randomUUID(), jid, phone, JSON.stringify(next), revision]);
      }
      await conn.commit();
      return revision;
    } catch (error) { await conn.rollback().catch(() => {}); throw error; } finally { conn.release(); }
  }

  // {remoteJid, foco?, text?, origem} → {gravado, sku, aguardando, revisao} | {gravado:false, motivo}
  async function registrar({ remoteJid, foco = null, text = '', origem = 'agente' } = {}) {
    const jid = clean(remoteJid, 120);
    if (!jid || jid.endsWith('@g.us') || jid.includes('broadcast')) return { gravado: false, motivo: 'conversa inválida' };
    let found, tipo, aguardando;
    if (foco && typeof foco === 'object') {
      tipo = foco.tipo === 'card' ? 'card' : 'oferta';
      aguardando = ['cor', 'confirmacao'].includes(foco.aguardando) ? foco.aguardando : null;
      found = await resolveFoco(foco);
    } else {
      const det = detectOfferText(text);
      if (!det) return { gravado: false, motivo: 'não é oferta de um aparelho' };
      tipo = det.tipo; aguardando = det.aguardando;
      found = await resolveTexto({ ...det, texto: text });
    }
    if (!found?.rows?.length) return { gravado: false, motivo: found?.motivo || 'aparelho não encontrado' };
    const names = new Set(found.rows.map((r) => plain(r.name)));
    if (names.size !== 1) return { gravado: false, motivo: 'mais de um modelo' };
    const live = found.rows.filter((r) => Number(r.stock_quantity || 0) > 0);
    // card sem pergunta: o card pergunta a cor (2+ cores) ou pede a confirmação (1 cor)
    if (!aguardando && tipo === 'card') aguardando = new Set(live.map((r) => plain(specsOf(r).color))).size > 1 ? 'cor' : 'confirmacao';
    const state = buildFocusState(found.rows, { tipo, aguardando, taxas: await taxas(), now: now(), origem, sku: found.sku || '' });
    if (!state) return { gravado: false, motivo: 'aparelho sem estoque' };
    const revisao = await gravar(jid, state);
    logger.info?.(`[${MARK}] foco gravado (${origem}) sku=${state.externalFocusV1.sku} aguardando=${state.externalFocusV1.aguardando || '-'} rev=${revisao}`);
    return { gravado: true, sku: state.externalFocusV1.sku, aguardando: state.externalFocusV1.aguardando, revisao };
  }

  // /n8n-bot/messages/log: só com foco explícito ou mensagem dos agentes (o robô já grava o próprio estado).
  async function fromLog(body = {}) {
    if (String(body.direction || '') !== 'outbound') return { gravado: false, motivo: 'direcao' };
    const source = String(body.sourceNode || body.source_node || '');
    const jid = body.remoteJid || body.remote_jid;
    if (body.foco && typeof body.foco === 'object') return registrar({ remoteJid: jid, foco: body.foco, origem: 'log-foco' });
    if (!/^(?:agente|coordenador)/i.test(source)) return { gravado: false, motivo: 'origem do robô' };
    return registrar({ remoteJid: jid, text: body.message || body.text || body.message_text || '', origem: 'log-agente' });
  }

  // mensagem digitada pela equipe no WhatsApp da loja (fromMe → "Handoff - Registrar manual" → /n8n-bot/client-control/handoff)
  async function fromManual({ remoteJid, message = '', handoffBy = '' } = {}) {
    if (!/^whatsapp/i.test(String(handoffBy || 'whatsapp-manual'))) return { gravado: false, motivo: 'origem' };
    if (/^\[(?:Áudio|Imagem|Vídeo|Documento|Figurinha|Localização|Contato|Reação) enviad[oa] pelo atendente\]$/u.test(String(message).trim())) return { gravado: false, motivo: 'mídia sem texto' };
    return registrar({ remoteJid, text: message, origem: 'equipe-manual' });
  }

  return { registrar, fromLog, fromManual, resolveFoco };
}

module.exports = { MARK, detectOfferText, buildFocusState, createBotFocusOffer };
