'use strict';

// aniversario-resposta-v1 (11/12/2026). Caso real: 11/12 11:00 a automação mandou os parabéns ao Carlos (…1176); 11:07 ele
// respondeu "Muito obrigado" e o robô (n8n), sem saber dos parabéns, mandou "Bom dia, Carlos! Tudo bem? 😊" + "Fico feliz em ajudar! 😊".
// Dono: "não combina a resposta depois que o cliente agradece os parabéns" + "temos que prever mais respostas depois dessa, as vezes
// é só um obrigado sem necessidade de responder novamente, pq pode virar um fluxo infinito".
// Regra (antes de repassar ao n8n, no relay da Evolution):
//   - mensagem do cliente que é SÓ agradecimento (obrigado, amém, 🙏, ❤️…) até 24 h depois dos parabéns:
//       1ª vez no dia → "Nós que agradecemos, <nome>! 🥳 Aproveite muito o seu dia! 💚" (uma só mensagem);
//       depois → nada (fica só no histórico). Não vai ao n8n.
//   - agradecimento com pergunta ou pedido ("obrigado, tem capinha?") → segue para o robô normal.
//   - os parabéns, o agradecimento e a nossa resposta ficam no histórico da conversa (n8n_bot_messages).
const JANELA_H = 24;
const PALAVRAS = new Set(('obrigado obrigada obrigados obrigadas obrigadu brigado brigada obg obgd obrigad muito muita mto mt mtu muitooo valeu vlw amem amen '
  + 'deus te de abencoe abencoe abencoa abencoado abencoada voce voces vc vcs vcs tbm tambem igualmente grato grata agradeco agradecido agradecida '
  + 'pelo pela pelos pelas carinho lembranca mensagem msg parabens os as a o e que lindo linda linda lindas lindos demais amei show top ai '
  + 'kkk kkkk rs rsrs ah aah oh oi ola ola sim ja nos noss equipe todos todas vcs voces pra para vos mais bjs beijos abraco abracos '
  + 'feliz felicidade felicidades ganhei dia hoje meu minha toda todo do da mercado vale loja galera pessoal gente querido querida vida saude novo denovo mesmo mesma viu ta certo ok okay blz beleza tudo bom bem').split(/\s+/).filter(Boolean));
const TEM_GRATIDAO = /(obrigad|brigad|obg|valeu|vlw|ame[mn]|abenc|grat[oa]|agradec|igualmente|amei|🙏|❤|💚|💙|💛|🥰|😍|😘|☺|😊|🤗|👏|👍)/u;
const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** true = mensagem que é só agradecimento (sem pergunta, sem pedido). */
function soAgradecimento(texto) {
  const t = String(texto || '').trim();
  if (!t || t.length > 140 || /[?¿]/.test(t)) return false;
  if (!TEM_GRATIDAO.test(norm(t))) return false;
  const palavras = norm(t).replace(/[\p{Extended_Pictographic}‍️]/gu, ' ').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  return palavras.every((p) => PALAVRAS.has(p) || /^(k+|rs+|a+h+|o+b+r+i+g+a+d+[oa]+)$/.test(p));
}

const textoDe = (m = {}) => String(m.conversation || m.extendedTextMessage?.text || '').trim();
const digitos = (v) => String(v || '').replace(/\D/g, '');

/** Evento da Evolution → { jid, telefone, texto, nome, id } da mensagem de cliente (ou null). */
function lerMensagem(body = {}) {
  const event = String(body.event || '').toLowerCase().replace(/_/g, '.');
  if (event !== 'messages.upsert') return null;
  const d = Array.isArray(body.data) ? body.data[0] : (Array.isArray(body.data?.messages) ? body.data.messages[0] : body.data);
  const k = d?.key || {};
  if (!d || k.fromMe === true) return null;
  const jid = String(k.remoteJid || '');
  if (jid.endsWith('@g.us') || jid.endsWith('@broadcast')) return null;
  const pn = [k.remoteJidAlt, k.senderPn, jid].map(String).find((x) => /@s\.whatsapp\.net$/.test(x)) || '';
  const telefone = digitos(pn);
  const texto = textoDe(d.message || {});
  if (!telefone || !texto) return null;
  return { jid: pn || jid, telefone, texto, nome: String(d.pushName || '').trim(), id: String(k.id || '') };
}

const primeiroNome = (nome) => { const n = String(nome || '').trim().split(/\s+/)[0] || ''; return /^[\p{L}][\p{L}'-]{1,30}$/u.test(n) ? n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() : ''; };
const nomeDosParabens = (t) => (/Parab[ée]ns pelo seu dia ([^!\n]+)!/u.exec(String(t || '')) || [])[1] || '';
const respostaPara = (nome) => (nome ? `Nós que agradecemos, ${nome}! 🥳 Aproveite muito o seu dia! 💚` : 'Nós que agradecemos! 🥳 Aproveite muito o seu dia! 💚');

function createAniversarioResposta({ pool, enviar, logger = console } = {}) {
  let pronto = null;
  const ensure = () => (pronto ||= pool.query(`CREATE TABLE IF NOT EXISTS aniversario_respostas (fone8 VARCHAR(12) NOT NULL, parabens_em DATETIME NOT NULL,
    respondido_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, silenciadas INT NOT NULL DEFAULT 0, PRIMARY KEY (fone8, parabens_em)) DEFAULT CHARSET=utf8mb4`)
    .catch((e) => { pronto = null; throw e; }));
  const log = (m, direcao, texto, fonte) => pool.query(`INSERT INTO n8n_bot_messages (remote_jid, phone, direction, message_text, message_type, source_node, wa_message_id, contact_name)
    VALUES (?, ?, ?, ?, 'text', ?, ?, ?)`, [m.jid, m.telefone, direcao, texto, fonte, direcao === 'inbound' ? m.id || null : null, m.nome || null]).catch((e) => logger.warn?.('[aniversario] histórico:', e?.message || e));

  /** Mensagem direta da Evolution. { tratou: true } = não repassa ao n8n. Nunca lança. */
  async function tratar(body) {
    try {
      const m = lerMensagem(body);
      if (!m || !soAgradecimento(m.texto)) return { tratou: false };
      const fone8 = m.telefone.slice(-8);
      const [r] = await pool.query(`SELECT created_at, rendered_text FROM whatsapp_automation_logs WHERE template_key = 'birthday_greeting' AND status = 'sent'
        AND phone LIKE ? AND created_at > NOW() - INTERVAL ? HOUR AND rendered_text NOT LIKE 'Musica%' ORDER BY created_at DESC LIMIT 1`, [`%${fone8}`, JANELA_H]);
      const parabens = r?.[0];
      if (!parabens) return { tratou: false };
      await ensure();
      const [ins] = await pool.query('INSERT IGNORE INTO aniversario_respostas (fone8, parabens_em) VALUES (?, ?)', [fone8, parabens.created_at]);
      const primeira = Number(ins?.affectedRows) === 1;
      if (primeira) await log(m, 'outbound', String(parabens.rendered_text || ''), 'aniversario-parabens (automação)'); // o robô passa a ver os parabéns
      await log(m, 'inbound', m.texto, 'aniversario-resposta-v1');
      if (!primeira) {
        await pool.query('UPDATE aniversario_respostas SET silenciadas = silenciadas + 1 WHERE fone8 = ? AND parabens_em = ?', [fone8, parabens.created_at]);
        return { tratou: true, acao: 'silencio' };
      }
      const texto = respostaPara(primeiroNome(m.nome) || primeiroNome(nomeDosParabens(parabens.rendered_text)));
      await enviar(m.jid, texto);
      await log(m, 'outbound', texto, 'aniversario-resposta-v1');
      return { tratou: true, acao: 'respondeu', texto };
    } catch (e) {
      logger.warn?.('[aniversario] falhou, segue para o robô:', e?.message || e);
      return { tratou: false };
    }
  }
  return { tratar };
}

let padraoVps = null;
/** Instância da API (Evolution pelo .env). */
function padrao({ pool, fetchImpl = globalThis.fetch, logger = console } = {}) {
  if (padraoVps) return padraoVps;
  const url = String(process.env.EVOLUTION_SERVER_URL || '').replace(/\/+$/, '');
  const inst = process.env.N8N_BOT_EVOLUTION_INSTANCE_NAME || '';
  padraoVps = createAniversarioResposta({ pool, logger, enviar: async (jid, text) => {
    const r = await fetchImpl(`${url}/message/sendText/${encodeURIComponent(inst)}`, { method: 'POST', headers: { apikey: process.env.EVOLUTION_API_KEY || '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: jid, text }), signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`Evolution ${r.status}`);
  } });
  return padraoVps;
}

module.exports = { createAniversarioResposta, padrao, soAgradecimento, lerMensagem, respostaPara, primeiroNome, nomeDosParabens };
