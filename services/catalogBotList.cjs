'use strict';
// catalog-bot-list-v1 (18/12/2026, dono: "lembro de pedir para a lista de mensagem ter uma única fonte de verdade, mas vejo que
// ainda faltou 1 lugar que envia de outra forma" → "O robô manda a lista dele").
// Correção: o botão "Enviar ao cliente pelo bot" (Compartilhar Categoria, só admin) não monta mais o texto no site ("CATÁLOGO - ...").
// Ele pede ao robô do n8n a lista de celulares/tablets, como se o cliente tivesse pedido, e sai o mesmo "📱 Orçamento" do WhatsApp.
// Por quê: uma fonte só para a lista; e o robô fica sabendo que a mandou ("quero o 2" depois funciona).
const crypto = require('node:crypto');

const SMARTPHONES = '8b7c4852-c195-4527-8fd7-c3cc2debda42';
const TABLETS = 'fd2b4b01-e8d7-4085-848e-18176aa58a66';
const ehCategoriaDoRobo = (categoryId) => !categoryId || categoryId === SMARTPHONES || categoryId === TABLETS;

/** Frase do pedido que o robô recebe. Pura. */
function pedidoDaLista({ categoryId, marcas, precoMax } = {}) {
  const tipo = categoryId === TABLETS ? 'tablets' : 'celulares';
  const m = (Array.isArray(marcas) ? marcas : []).map((x) => String(x || '').replace(/[^\p{L}\p{N} .+-]/gu, '').trim()).filter(Boolean).slice(0, 4);
  const teto = Math.round(Number(precoMax) || 0);
  let t = `Me manda a lista de ${tipo}`;
  if (m.length) t += ` ${m.join(' e ')}`;
  if (teto > 0 && teto <= 100000) t += ` até R$ ${teto}`;
  return t;
}

/** Evento do Evolution (messages.upsert) que o webhook do robô já entende. Pura. */
function eventoDoCliente({ remoteJid, texto, id, agoraMs, instancia, ownerJid }) {
  return {
    event: 'messages.upsert', instance: instancia,
    data: { key: { remoteJid, remoteJidAlt: remoteJid, fromMe: false, id, participant: '' }, pushName: '', status: 'DELIVERY_ACK',
      message: { conversation: texto }, messageType: 'conversation', messageTimestamp: Math.floor(agoraMs / 1000), source: 'admin-catalog-bot-list' },
    date_time: new Date(agoraMs).toISOString(), sender: ownerJid,
  };
}

function createCatalogBotList({ pool, identidade, fetchImpl = fetch, agora = () => Date.now(), env = process.env } = {}) {
  const webhook = env.N8N_WHATSAPP_WEBHOOK_URL || 'https://n8n.mercadodovale.com.br/webhook/whatsapp';
  const instancia = env.EVOLUTION_BOT_INSTANCE || 'botmercadodovale';
  const ownerJid = env.EVOLUTION_BOT_OWNER_JID || '558788032612@s.whatsapp.net';
  async function enviar(body = {}) {
    const raw = String(body.phone || '').replace(/\D/g, '');
    const local = raw.startsWith('55') ? raw.slice(2) : raw;
    if (!/^\d{2}9?\d{8}$/.test(local)) throw Object.assign(new Error('Informe um celular brasileiro com DDD.'), { statusCode: 400 });
    if (!ehCategoriaDoRobo(body.categoryId)) throw Object.assign(new Error('O robô só manda a lista de celulares e de tablets.'), { statusCode: 400 });
    const id = identidade({ phone: `55${local}` });
    if (!id?.remoteJid) throw Object.assign(new Error('Celular inválido.'), { statusCode: 400 });
    const [[c]] = await pool.query(`SELECT blocked, (human_handoff_until IS NOT NULL AND human_handoff_until > CURRENT_TIMESTAMP) AS pausado
      FROM n8n_bot_client_controls WHERE remote_jid = ? LIMIT 1`, [id.remoteJid]);
    if (Number(c?.blocked) === 1) throw Object.assign(new Error('O robô está bloqueado para esse cliente.'), { statusCode: 409 });
    if (Number(c?.pausado) === 1) {
      throw Object.assign(new Error('Esse cliente está com atendente (robô pausado). Libere o atendimento antes.'), { statusCode: 409 });
    }
    const texto = pedidoDaLista(body);
    const msgId = `A5${crypto.randomBytes(15).toString('hex').toUpperCase()}`;
    const r = await fetchImpl(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(eventoDoCliente({ remoteJid: id.remoteJid, texto, id: msgId, agoraMs: agora(), instancia, ownerJid })), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw Object.assign(new Error('O robô não recebeu o pedido. Tente de novo.'), { statusCode: 502 });
    return { ok: true, phone: id.phone, pedido: texto };
  }
  function register(fastify, { guard }) {
    fastify.post('/admin/catalog/bot-list', guard, async (req, reply) => {
      try { return await enviar(req.body || {}); } catch (e) { return reply.code(e.statusCode || 500).send({ error: e.statusCode ? e.message : 'Falha ao pedir a lista ao robô.' }); }
    });
  }
  return { enviar, register };
}

module.exports = { createCatalogBotList, pedidoDaLista, eventoDoCliente, ehCategoriaDoRobo, SMARTPHONES, TABLETS };
