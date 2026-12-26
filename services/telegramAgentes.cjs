'use strict';

// telegram-agentes-v1 (11/12/2026). Dono: "quero fazer esses bot no telegram com botões, para parar de ter que escrever".
// Os avisos dos grupos 📥 Precisa de você e 📊 Resultados também vão para o bot do Telegram, com botões:
//   proposta → ✅ Aprovar · ❌ Recusar (motivos prontos ou ✍️ escrever) · 👁 Painel; atributo → um botão por opção.
// O toque vira o mesmo comando do WhatsApp ("aprovar 587") na fila dos agentes (agent_monitor_commands): o painel aplica em até 1 min.
// Quando a proposta é decidida (por qualquer caminho), a mensagem do Telegram perde os botões e ganha "✅ Decidida".
// Segurança: só os chats pareados (link com código de 10 min, gerado no admin) apertam; o webhook confere o segredo do Telegram;
// o token fica só no banco (nunca volta na resposta nem no log).
const crypto = require('node:crypto');
const { setGroupRedirect } = require('./marketplaceSalesGroup.cjs'); // telegram-sem-grupo-v1

const SETORES = ['precisa', 'resultados'];
const AVISO_TELEGRAM_MARCA = 'Pendência nova no Telegram';
const AVISO_TELEGRAM_RESULTADO = 'Resultado novo no Telegram'; // telegram-resultados-v1 // telegram-pendencias-v1: o aviso curto do WhatsApp não volta para o Telegram
const MOTIVOS = ['Sem motivo', 'Preço ou margem', 'Título ruim', 'Foto ruim', 'Informação errada', 'Não quero vender'];
const PAINEL = 'https://servidor.mercadodovale.com.br/agentes.html';
// telegram-analisar-v1 (dono: "preciso de um botão para mandar analisar"): o agente refaz a proposta olhando a fundo (comando "ajustar" do painel)
const PEDIDO_ANALISE = 'Analise a fundo antes de eu decidir: confira de novo as fontes (se for novidade de plataforma, abra a página completa e leia o texto inteiro), diga exatamente o que muda no MdV (o que usamos e o que é afetado) e o que fazer. Se não afeta nada, diga claramente que pode recusar.';
const RE_PROPOSTA = /#(\d{1,6})\b/g;
const clean = (v, n = 500) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n);
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const uniq = (a) => [...new Set(a)];

/** Texto do WhatsApp → HTML do Telegram (*negrito* → <b>), sem as instruções de responder no grupo. */
function paraTelegram(texto) {
  const linhas = String(texto ?? '').split('\n').filter((l) => !/^\s*↩️?\s*Responda|No grupo, responda|responda (esta|a) mensagem/i.test(l));
  return esc(linhas.join('\n').trim()).replace(/\*([^*\n]{1,200})\*/g, '<b>$1</b>').replace(/_([^_\n]{1,200})_/g, '<i>$1</i>').slice(0, 3900);
}
/** Números de proposta do aviso (#587), na ordem. */
function propostasDe(texto) { return uniq([...String(texto ?? '').matchAll(RE_PROPOSTA)].map((m) => Number(m[1])).filter((n) => n > 0)); }
/** Opções numeradas do aviso de atributo ("1) Coaxial", "2. HDMI") — só quando o aviso fala de opção. */
function opcoesDe(texto) {
  // telegram-atributos-v1: só as opções do bloco "Escolha o atributo que falta" (a descrição pode ter "1. Conecte…"); 1 atributo com opções
  const linhas = String(texto ?? '').split('\n');
  const ini = linhas.findIndex((l) => /Escolha o atributo/i.test(l));
  if (ini < 0) return [];
  const out = []; let grupos = 0, noGrupo = false;
  for (const l of linhas.slice(ini + 1)) {
    if (/Responda|Ou escreva/i.test(l)) break;
    const m = /^\s*(\d{1,2})\s*[).:-]\s*(.{1,60})$/.exec(l);
    if (m) { if (!noGrupo) { grupos++; noGrupo = true; } if (grupos === 1) out.push({ k: Number(m[1]), rotulo: clean(m[2].replace(/\*/g, ''), 30) }); }
    else if (l.trim()) noGrupo = false;
  }
  return grupos === 1 && out.length ? out.slice(0, 12) : [];
}
/** telegram-atributos-v1: o aviso aceita valor escrito (atributo de texto ou "pode escrever outro valor"). */
const aceitaEscrever = (t) => /pode escrever outro valor|Ou escreva o valor|Escreva o valor de|atributos obrigatórios sem valor/i.test(String(t ?? ''));
/** Botões do aviso. Uma proposta só: aprovar/recusar (e opções se tiver). Várias: só o painel. */
function botoesDe(texto) {
  const nums = propostasDe(texto);
  // telegram-botoes-v2 (dono: "continua sem as opções de execução"): a linha "Responda: agentes aprovar N" sai do texto do
  // Telegram, então no reenvio o aviso guardado não tinha mais "aprovar" → ficava só o 👁. O título da proposta já basta.
  const pedeDecisao = /aprovar|recusar|precisa de você|esperando (a sua|você)|decid|(Nova proposta|Proposta em análise|Lembrete)\s*·?\s*#\d+/i.test(String(texto ?? ''));
  const linhas = [];
  if (nums.length === 1 && pedeDecisao) {
    const n = nums[0];
    const ops = opcoesDe(texto);
    if (ops.length) for (let i = 0; i < ops.length; i += 2) linhas.push(ops.slice(i, i + 2).map((o) => ({ text: `${o.k}) ${o.rotulo}`, callback_data: `o:${n}:${o.k}` })));
    if (aceitaEscrever(texto)) linhas.push([{ text: '✍️ Escrever valor', callback_data: `e:${n}` }]);
    // ainda não dá para aprovar (falta atributo, peso…): sem o ✅, só o que resolve
    const naoPronta = /Ainda não dá para aprovar|ainda está em análise/i.test(String(texto ?? ''));
    linhas.push(naoPronta ? [{ text: '❌ Recusar', callback_data: `r:${n}` }] : [{ text: '✅ Aprovar', callback_data: `a:${n}` }, { text: '❌ Recusar', callback_data: `r:${n}` }]);
    linhas.push([{ text: '🔎 Analisar a fundo', callback_data: `n:${n}` }, { text: '✍️ Pedir ajuste', callback_data: `j:${n}` }]);
  }
  // telegram-link-proposta-v1 (dono: "abre a página com todos os agentes, muito ruim"): 1 proposta → o painel abre já nela (painel 1.85.0)
  linhas.push([nums.length === 1 ? { text: `👁 Ver #${nums[0]} no painel`, url: `${PAINEL}?p=${nums[0]}` } : { text: '👁 Painel', url: PAINEL }]);
  return { inline_keyboard: linhas };
}

function createTelegramAgentes({ pool, fetchImpl = globalThis.fetch, logger = console, now = () => Date.now(), enqueue, setorDe, apiBase = 'https://api.xiaomipetrolina.com.br' } = {}) {
  let pronto = null;
  const ensure = () => (pronto ||= (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS telegram_agentes_config (id TINYINT PRIMARY KEY, token VARCHAR(200) NULL, bot VARCHAR(80) NULL,
      segredo CHAR(48) NULL, codigo CHAR(8) NULL, codigo_expira DATETIME NULL, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4`);
    await pool.query(`CREATE TABLE IF NOT EXISTS telegram_agentes_chats (chat_id BIGINT PRIMARY KEY, nome VARCHAR(80) NULL, ativo TINYINT NOT NULL DEFAULT 1,
      criado DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4`);
    await pool.query(`CREATE TABLE IF NOT EXISTS telegram_agentes_msgs (id BIGINT AUTO_INCREMENT PRIMARY KEY, chat_id BIGINT NOT NULL, message_id BIGINT NOT NULL,
      nums VARCHAR(200) NOT NULL DEFAULT '', html MEDIUMTEXT NOT NULL, estado VARCHAR(12) NOT NULL DEFAULT 'aberta', criado DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_estado (estado, criado)) DEFAULT CHARSET=utf8mb4`);
  })().catch((e) => { pronto = null; throw e; }));
  const erro = (st, msg) => Object.assign(new Error(msg), { statusCode: st });
  const escrevendo = new Map(); // chat_id → { n, ate } (✍️ motivo da recusa)

  async function config() { await ensure(); const [r] = await pool.query('SELECT token, bot, segredo, codigo, UNIX_TIMESTAMP(codigo_expira) AS expira FROM telegram_agentes_config WHERE id = 1'); return r?.[0] || null; }
  async function tg(metodo, corpo, token0 = null) {
    const token = token0 || (await config())?.token;
    if (!token) throw erro(409, 'Bot do Telegram não configurado.');
    const r = await fetchImpl(`https://api.telegram.org/bot${token}/${metodo}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo || {}), signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    if (!j?.ok) throw erro(502, `Telegram ${metodo}: ${clean(j?.description || r.status, 160)}`);
    return j.result;
  }
  async function chats() { await ensure(); const [r] = await pool.query('SELECT chat_id, nome FROM telegram_agentes_chats WHERE ativo = 1 ORDER BY criado'); return (r || []).map((x) => ({ id: String(x.chat_id), nome: x.nome || '' })); }
  async function autorizado(chatId) { const [r] = await pool.query('SELECT 1 FROM telegram_agentes_chats WHERE chat_id = ? AND ativo = 1', [String(chatId)]); return !!r?.length; }

  // ---------- admin ----------
  async function estado() {
    const c = await config();
    let webhook = null;
    if (c?.token) { try { const w = await tg('getWebhookInfo', {}); webhook = { ok: !!w.url && !w.last_error_message, erro: clean(w.last_error_message, 160) || null, pendentes: w.pending_update_count || 0 }; } catch (e) { webhook = { ok: false, erro: clean(e.message, 160) }; } }
    return { configurado: !!c?.token, bot: c?.bot || null, webhook, chats: (await chats()).map((x) => ({ id: `…${x.id.slice(-4)}`, chat: x.id, nome: x.nome })) };
  }
  async function salvarToken(b = {}) {
    const token = String(b.token || '').trim();
    if (!/^\d{5,15}:[\w-]{30,60}$/.test(token)) throw erro(400, 'Token inválido. Copie o token inteiro que o @BotFather mandou.');
    const me = await tg('getMe', {}, token);
    const segredo = crypto.randomBytes(24).toString('hex');
    await tg('setWebhook', { url: `${apiBase}/telegram/agentes/webhook`, secret_token: segredo, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true }, token);
    await ensure();
    await pool.query(`INSERT INTO telegram_agentes_config (id, token, bot, segredo) VALUES (1, ?, ?, ?) ON DUPLICATE KEY UPDATE token = VALUES(token), bot = VALUES(bot), segredo = VALUES(segredo)`, [token, clean(me.username, 80), segredo]);
    try { await configurarMenu(token); } catch {}
    return { ok: true, bot: me.username };
  }
  // telegram-menu-v1: menu do bot (botão ☰ ao lado da caixa de texto)
  async function configurarMenu(token0 = null) {
    await tg('setMyCommands', { commands: [
      { command: 'agentes', description: 'Como estão os agentes agora' },
      { command: 'pendencias', description: 'Limpar o chat e reenviar as pendências' },
      { command: 'limpar', description: 'Limpar o chat (pendências continuam no painel)' },
    ] }, token0);
    await tg('setChatMenuButton', { menu_button: { type: 'commands' } }, token0);
    return true;
  }
  async function parear() {
    const c = await config();
    if (!c?.token) throw erro(409, 'Salve o token do bot primeiro.');
    const codigo = String(crypto.randomInt(0, 1e8)).padStart(8, '0');
    await pool.query('UPDATE telegram_agentes_config SET codigo = ?, codigo_expira = DATE_ADD(NOW(), INTERVAL 10 MINUTE) WHERE id = 1', [codigo]);
    return { ok: true, link: `https://t.me/${c.bot}?start=${codigo}`, validoMin: 10 };
  }
  async function remover(b = {}) { await ensure(); await pool.query('UPDATE telegram_agentes_chats SET ativo = 0 WHERE chat_id = ?', [String(b.chat || '')]); return { ok: true }; }
  async function teste() {
    const lista = await chats();
    if (!lista.length) throw erro(409, 'Nenhum Telegram pareado.');
    const texto = '🧪 <b>Teste do bot dos agentes</b>\n\nOs avisos do 📥 Precisa de você e do 📊 Resultados chegam aqui, com botões.';
    for (const c of lista) await tg('sendMessage', { chat_id: c.id, text: texto, parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '👁 Painel', url: PAINEL }]] } });
    return { ok: true, enviados: lista.length };
  }

  // ---------- espelho dos grupos ----------
  async function espelhar({ jid, text: text0, textoNumerado } = {}) {
    const text = textoNumerado || text0; // com o "🔢 Nº" do grupo, para copiar e pedir para ver
    if (String(text || '').includes(AVISO_TELEGRAM_MARCA) || String(text || '').includes(AVISO_TELEGRAM_RESULTADO)) return 0; // telegram-pendencias-v1: já foi inteiro pelo pendencia()
    try {
      const setor = setorDe ? await setorDe(jid) : null;
      if (!SETORES.includes(setor)) return 0;
      const c = await config(); if (!c?.token) return 0;
      const lista = await chats(); if (!lista.length) return 0;
      const html = paraTelegram(text); if (!html) return 0;
      const teclado = botoesDe(text);
      const nums = propostasDe(text);
      const temBotao = teclado.inline_keyboard.some((l) => l.some((b) => b.callback_data));
      let n = 0;
      for (const ch of lista) {
        try {
          const htmlC = await completar(html, nums, ch.id);
          const m = await tg('sendMessage', { chat_id: ch.id, text: htmlC, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: teclado });
          // telegram-limpo-v1 (dono: "vai continuar nas mensagens? deve apagar"): toda mensagem do 📥 com #N sai quando a proposta é decidida;
          // as do 📊 Resultados (link do anúncio) ficam
          if (nums.length) await pool.query('INSERT INTO telegram_agentes_msgs (chat_id, message_id, nums, html, estado) VALUES (?, ?, ?, ?, ?)', [ch.id, m.message_id, nums.join(','), html, setor === 'resultados' ? 'resultado' : 'aberta']);
          n++;
        } catch (e) { logger.warn?.(`[telegram] envio: ${clean(e?.message || e, 160)}`); }
      }
      return n;
    } catch (e) { logger.warn?.(`[telegram] espelho: ${clean(e?.message || e, 160)}`); return 0; }
  }
  // telegram-pendencias-v1: o 📥 Precisa de você vai inteiro para o bot (o WhatsApp leva só o aviso curto com o link)
  async function ativo() { const c = await config(); return !!c?.token && (await chats()).length > 0; }
  async function link() { const c = await config(); return c?.bot ? `https://t.me/${c.bot}` : 'https://t.me/'; }
  async function pendencia(text, { setor = 'precisa' } = {}) {
    const lista = await chats();
    if (setor === 'status') { // telegram-menu-v1: só a última situação dos agentes fica no chat
      try { const [velhas] = await pool.query("SELECT id, chat_id, message_id FROM telegram_agentes_msgs WHERE estado = 'status'"); for (const v of velhas || []) { if ((await fixadas(v.chat_id)).has(Number(v.message_id))) { await pool.query("UPDATE telegram_agentes_msgs SET estado = 'apagada' WHERE id = ?", [v.id]); continue; } await tg('deleteMessage', { chat_id: String(v.chat_id), message_id: Number(v.message_id) }).catch(() => {}); await pool.query("UPDATE telegram_agentes_msgs SET estado = 'apagada' WHERE id = ?", [v.id]); } } catch {}
    }
    const html = paraTelegram(text);
    if (!lista.length || !html) return { ok: false, sent: 0 };
    const teclado = botoesDe(text); const nums = propostasDe(text);
    const temBotao = teclado.inline_keyboard.some((l) => l.some((b) => b.callback_data));
    let sent = 0;
    for (const ch of lista) {
      try {
        const htmlC = await completar(html, nums, ch.id);
        const m = await tg('sendMessage', { chat_id: ch.id, text: htmlC, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: teclado });
        if (nums.length || setor === 'status' || setor === 'precisa') await pool.query('INSERT INTO telegram_agentes_msgs (chat_id, message_id, nums, html, estado) VALUES (?, ?, ?, ?, ?)', [ch.id, m.message_id, nums.join(','), html, setor === 'resultados' ? 'resultado' : setor === 'status' ? 'status' : nums.length ? 'aberta' : 'aviso']); // telegram-limpo-v1 (resultado fica); aviso sem proposta: sai com "ok" ou quando se resolve
        sent++;
      } catch (e) { logger.warn?.(`[telegram] pendência: ${clean(e?.message || e, 160)}`); }
    }
    return { ok: sent > 0, sent };
  }
  /** Propostas decididas (o painel manda para limpar o WhatsApp, depois de executar): a mensagem do Telegram é apagada. */
  async function decididas(lista = []) {
    try {
      const feitas = new Set((Array.isArray(lista) ? lista : []).map(Number).filter((n) => n > 0));
      if (!feitas.size) return 0;
      await ensure();
      const [rows] = await pool.query("SELECT id, chat_id, message_id, nums, html FROM telegram_agentes_msgs WHERE estado IN ('aberta','fila') AND criado > NOW() - INTERVAL 7 DAY ORDER BY id LIMIT 300");
      let n = 0;
      for (const r of rows || []) {
        const nums = String(r.nums).split(',').map(Number).filter(Boolean);
        if (!nums.length || !nums.every((x) => feitas.has(x))) continue;
        // telegram-apagar-v1 (dono: "as que forem decididas, apaga para não encher, assim que forem executadas"): sai do chat;
        // mensagem com mais de 48 h o Telegram não deixa apagar → fica sem botões e com "✅ Decidida"
        try { if ((await fixadas(r.chat_id)).has(Number(r.message_id))) throw new Error('fixada'); await tg('deleteMessage', { chat_id: String(r.chat_id), message_id: Number(r.message_id) }); }
        catch { try { await tg('editMessageText', { chat_id: String(r.chat_id), message_id: Number(r.message_id), text: `${r.html}\n\n✅ <b>Decidida</b>`.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: [] } }); } catch {} }
        await pool.query("UPDATE telegram_agentes_msgs SET estado = 'decidida' WHERE id = ?", [r.id]);
        n++;
      }
      return n;
    } catch (e) { logger.warn?.(`[telegram] decididas: ${clean(e?.message || e, 160)}`); return 0; }
  }

  // telegram-sem-grupo-v1: o que valia no grupo do WhatsApp vale aqui — falha resolvida some; "ok" respondendo o aviso apaga o aviso.
  const textoPuro = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  async function resolvidas(contem = []) {
    try {
      const trechos = (Array.isArray(contem) ? contem : [contem]).map((x) => clean(x, 120).toLowerCase()).filter((x) => x.length >= 6).slice(0, 20);
      if (!trechos.length) return 0;
      await ensure();
      const [rows] = await pool.query("SELECT id, chat_id, message_id, html FROM telegram_agentes_msgs WHERE estado = 'aviso' AND criado > NOW() - INTERVAL 47 HOUR ORDER BY id LIMIT 200");
      let n = 0;
      for (const r of rows || []) {
        const t = textoPuro(r.html).toLowerCase();
        if (/\((?:[2-9]|\d{2,}) avisos\)/.test(t) || !trechos.some((x) => t.includes(x))) continue; // vários avisos juntos: só sai com "ok"
        if ((await fixadas(r.chat_id)).has(Number(r.message_id))) continue;
        try { await tg('deleteMessage', { chat_id: String(r.chat_id), message_id: Number(r.message_id) }); } catch { continue; }
        await pool.query("UPDATE telegram_agentes_msgs SET estado = 'apagada' WHERE id = ?", [r.id]);
        n++;
      }
      return n;
    } catch (e) { logger.warn?.(`[telegram] resolvidas: ${clean(e?.message || e, 160)}`); return 0; }
  }
  async function apagarPorOk(m) {
    const chat = String(m.chat.id); const alvo = m.reply_to_message; const id = Number(alvo.message_id);
    const [r] = await pool.query('SELECT id, estado, nums FROM telegram_agentes_msgs WHERE chat_id = ? AND message_id = ? ORDER BY id DESC LIMIT 1', [chat, id]);
    const linha = r?.[0];
    if (linha && linha.nums && ['aberta', 'fila'].includes(linha.estado))
      return tg('sendMessage', { chat_id: chat, text: `A #${String(linha.nums).split(',').join(', #')} ainda espera a sua decisão.\nUse os botões da mensagem.`, reply_to_message_id: id });
    if ((await fixadas(chat)).has(id)) return null;
    for (const x of [id, Number(m.message_id)]) await tg('deleteMessage', { chat_id: chat, message_id: x }).catch(() => {});
    if (linha) await pool.query("UPDATE telegram_agentes_msgs SET estado = 'apagada' WHERE id = ?", [linha.id]);
    return null;
  }

  // ---------- webhook ----------
  async function marcar(chatId, messageId, rodape, teclado = { inline_keyboard: [] }) {
    const [r] = await pool.query('SELECT id, html FROM telegram_agentes_msgs WHERE chat_id = ? AND message_id = ? LIMIT 1', [String(chatId), Number(messageId)]);
    const html = r?.[0]?.html;
    if (html) {
      await pool.query("UPDATE telegram_agentes_msgs SET estado = 'fila' WHERE id = ?", [r[0].id]);
      await tg('editMessageText', { chat_id: String(chatId), message_id: Number(messageId), text: `${html}\n\n${rodape}`.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: teclado });
    } else await tg('editMessageReplyMarkup', { chat_id: String(chatId), message_id: Number(messageId), reply_markup: teclado });
  }
  const hora = () => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Recife' }).format(new Date(now()));
  async function comando(action, target, chatId) { await enqueue({ action, target: clean(target, 300) }, { phone: '', origem: 'telegram', chat: String(chatId) }); }

  async function callback(q) {
    const chatId = q?.message?.chat?.id; const msgId = q?.message?.message_id;
    const responder = (text) => tg('answerCallbackQuery', { callback_query_id: q.id, text: clean(text, 190) }).catch(() => {});
    if (!chatId || !(await autorizado(chatId))) return responder('Este Telegram não está pareado.');
    const [tipo, a, b] = String(q.data || '').split(':');
    const n = Number(a);
    if (!Number.isInteger(n) || n <= 0) return responder('Botão inválido.');
    if (tipo === 'a') { await comando('aprovar', String(n), chatId); await marcar(chatId, msgId, `⏳ <b>Aprovando #${n}</b> (${hora()}) — o servidor aplica em até 1 min.`); return responder(`#${n}: aprovando…`); }
    if (tipo === 'r') {
      const linhas = []; for (let i = 0; i < MOTIVOS.length; i += 2) linhas.push(MOTIVOS.slice(i, i + 2).map((m, j) => ({ text: m, callback_data: `m:${n}:${i + j}` })));
      linhas.push([{ text: '✍️ Escrever motivo', callback_data: `w:${n}` }, { text: '↩️ Voltar', callback_data: `v:${n}` }]);
      await tg('editMessageReplyMarkup', { chat_id: String(chatId), message_id: msgId, reply_markup: { inline_keyboard: linhas } });
      return responder('Escolha o motivo da recusa.');
    }
    if (tipo === 'v') { await tg('editMessageReplyMarkup', { chat_id: String(chatId), message_id: msgId, reply_markup: { inline_keyboard: [[{ text: '✅ Aprovar', callback_data: `a:${n}` }, { text: '❌ Recusar', callback_data: `r:${n}` }], [{ text: `👁 Ver #${n} no painel`, url: `${PAINEL}?p=${n}` }]] } }); return responder(''); }
    if (tipo === 'm') {
      const motivo = MOTIVOS[Number(b)] ?? MOTIVOS[0];
      await comando('recusar', motivo === MOTIVOS[0] ? String(n) : `${n} ${motivo}`, chatId);
      await marcar(chatId, msgId, `⏳ <b>Recusando #${n}</b> (${hora()})${motivo === MOTIVOS[0] ? '' : ` — motivo: ${esc(motivo)}`}.`);
      return responder(`#${n}: recusando…`);
    }
    if (tipo === 'w') {
      escrevendo.set(String(chatId), { n, msgId, ate: now() + 10 * 60e3 });
      await tg('sendMessage', { chat_id: String(chatId), text: `✍️ Escreva o motivo da recusa da #${n}:`, reply_markup: { force_reply: true, input_field_placeholder: `Motivo da #${n}` } });
      return responder('Escreva o motivo.');
    }
    if (tipo === 'n') {
      await comando('ajustar', `${n}: ${PEDIDO_ANALISE}`, chatId);
      await marcar(chatId, msgId, `🔎 <b>Analisando #${n}</b> (${hora()}) — o agente refaz e manda a versão nova aqui.`);
      return responder(`#${n}: pedi a análise`);
    }
    if (tipo === 'e') {
      escrevendo.set(String(chatId), { n, msgId, ate: now() + 10 * 60e3, modo: 'valor' });
      await tg('sendMessage', { chat_id: String(chatId), text: `✍️ Escreva o valor do atributo da #${n} (mais de um: separe com ; na ordem):`, reply_markup: { force_reply: true, input_field_placeholder: `Valor da #${n}` } });
      return responder('Escreva o valor.');
    }
    if (tipo === 'j') {
      escrevendo.set(String(chatId), { n, msgId, ate: now() + 10 * 60e3, modo: 'ajuste' });
      await tg('sendMessage', { chat_id: String(chatId), text: `✍️ O que mudar na #${n}?`, reply_markup: { force_reply: true, input_field_placeholder: `Ajuste da #${n}` } });
      return responder('Escreva o ajuste.');
    }
    if (tipo === 'o') {
      const k = Number(b);
      if (!Number.isInteger(k) || k <= 0) return responder('Opção inválida.');
      await comando('opcao', `${n} ${k}`, chatId);
      await marcar(chatId, msgId, `⏳ <b>#${n}: opção ${k}</b> (${hora()}) — o servidor coloca no anúncio e confere em até 1 min.`);
      return responder(`#${n}: opção ${k}`);
    }
    return responder('Botão desconhecido.');
  }

  // telegram-limpar-v1 (dono: "limpe o bot e mande as pendências… coloque essas funções para limpar e reenviar"):
  // apaga tudo do chat (mensagens do bot e as dele) desde a última limpeza e, com reenviar, manda de novo só o que
  // ainda está aberto (uma mensagem por proposta: a mais nova), com os botões.
  // telegram-fixadas-v1 (dono: "estou fixando o bot e você está tirando"): mensagem fixada nunca é apagada pelo bot
  // (limpeza, decidida, situação velha). Fixada = a que o Telegram diz estar fixada agora + as que ele fixou (aviso de fixar no webhook).
  async function fixadas(chat) {
    const s = new Set();
    try { const c = await tg('getChat', { chat_id: String(chat) }); if (c?.pinned_message?.message_id) s.add(Number(c.pinned_message.message_id)); } catch {}
    try { const [r] = await pool.query("SELECT message_id FROM telegram_agentes_msgs WHERE chat_id = ? AND estado = 'fixada'", [String(chat)]); for (const x of r || []) s.add(Number(x.message_id)); } catch {}
    return s;
  }
  // telegram-completo-v1 (dono: "preciso que traga toda a informação, não consigo aprovar sem saber o que é"): resposta de comando
  // sobre uma proposta (ex.: "#636 ainda está em análise") vai junto com a proposta inteira, para decidir sem abrir o painel.
  async function completar(html, nums, chat) {
    if (!/Resposta do comando|Lembrete/i.test(html) || nums.length !== 1) return html;
    try {
      const [r] = await pool.query("SELECT html FROM telegram_agentes_msgs WHERE chat_id = ? AND nums = ? AND html NOT LIKE '%Resposta do comando%' ORDER BY LENGTH(html) DESC LIMIT 1", [String(chat), String(nums[0])]);
      const orig = r?.[0]?.html;
      if (!orig || html.includes(orig.slice(0, 120))) return html;
      const junto = `${html}\n\n📋 <b>A proposta #${nums[0]}:</b>\n${orig}`;
      return junto.length <= 4000 ? junto : `${html}\n\n📋 <b>A proposta #${nums[0]}:</b>\n${orig.slice(0, 3990 - html.length - 40)}…`;
    } catch { return html; }
  }
  async function limpar(chatId, ateId, { reenviar = false } = {}) {
    await ensure();
    const chat = String(chatId);
    const fix = await fixadas(chat);
    const [abertas0] = await pool.query("SELECT id, nums, html, message_id FROM telegram_agentes_msgs WHERE chat_id = ? AND estado IN ('aberta','fila') AND criado > NOW() - INTERVAL 7 DAY ORDER BY id", [chat]);
    const fixNums = new Set((abertas0 || []).filter((r) => fix.has(Number(r.message_id))).map((r) => String(r.nums)));
    const abertas = (abertas0 || []).filter((r) => !fixNums.has(String(r.nums))); // proposta fixada fica onde está (não duplica)
    // telegram-fixar-chat-v1 (dono: "é bot fixado no início dos chats"): o chat nunca pode ficar vazio, senão o Telegram tira
    // o bot do topo da lista. Primeiro manda o novo (pendências + aviso), depois apaga o velho (até a mensagem do comando).
    let n = 0; const novas = new Set();
    if (reenviar) {
      const porProposta = new Map();
      for (const r of abertas || []) porProposta.set(String(r.nums), r); // a mais nova de cada proposta
      for (const r of porProposta.values()) {
        try {
          const html2 = await completar(String(r.html), String(r.nums).split(',').filter(Boolean), chat);
          const texto = String(r.html).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
          const m2 = await tg('sendMessage', { chat_id: chat, text: html2, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: botoesDe(texto) });
          await pool.query("INSERT INTO telegram_agentes_msgs (chat_id, message_id, nums, html, estado) VALUES (?, ?, ?, ?, ?)", [chat, m2.message_id, r.nums, html2, 'aberta']);
          novas.add(Number(m2.message_id)); n++;
        } catch (e) { logger.warn?.(`[telegram] reenvio: ${clean(e?.message || e, 160)}`); }
      }
    }
    await tg('sendMessage', { chat_id: chat, text: reenviar ? (n ? `🧹 Chat limpo. ${n} pendência(s) reenviada(s) acima.` : '🧹 Chat limpo. Nenhuma pendência aberta agora.') : '🧹 Chat limpo. As pendências continuam no painel; /pendencias manda de novo.' }).catch(() => {});
    const [[lim]] = await pool.query("SELECT MAX(message_id) AS m FROM telegram_agentes_msgs WHERE chat_id = ? AND estado = 'limpeza'", [chat]);
    const de = Math.max(1, Number(lim?.m || 0) + 1, Number(ateId) - 3000);
    let apagadas = 0;
    for (let i = de; i <= Number(ateId); i += 100) {
      const ids = []; for (let k = i; k < Math.min(i + 100, Number(ateId) + 1); k++) if (!fix.has(k) && !novas.has(k)) ids.push(k);
      if (!ids.length) continue;
      try { await tg('deleteMessages', { chat_id: chat, message_ids: ids }); apagadas += ids.length; } catch {}
    }
    await pool.query("UPDATE telegram_agentes_msgs SET estado = 'apagada' WHERE chat_id = ? AND estado NOT IN ('apagada','decidida','limpeza','fixada') AND message_id NOT IN (?) AND message_id <= ?", [chat, [...fix, ...novas, 0], Number(ateId)]);
    await pool.query("INSERT INTO telegram_agentes_msgs (chat_id, message_id, nums, html, estado) VALUES (?, ?, ?, ?, ?)", [chat, Number(ateId), '', '', 'limpeza']);
    return { apagadas, reenviadas: n, fixadas: fix.size };
  }
  async function mensagem(m) {
    if (m?.pinned_message?.message_id && m?.chat?.id && (await autorizado(m.chat.id))) {
      await pool.query("INSERT INTO telegram_agentes_msgs (chat_id, message_id, nums, html, estado) VALUES (?, ?, ?, ?, ?)", [String(m.chat.id), Number(m.pinned_message.message_id), '', '', 'fixada']);
      return;
    }
    const chatId = m?.chat?.id; const texto = clean(m?.text, 600);
    if (!chatId || !texto) return;
    if (/^\/(limpar|pendencias|pendências)(@\w+)?$/i.test(texto)) {
      if (!(await autorizado(chatId))) return;
      const reenviar = !/limpar/i.test(texto);
      await limpar(chatId, m.message_id, { reenviar });
      return;
    }
    // telegram-menu-v1: /agentes (menu do bot) → a situação dos agentes agora (o painel responde em até 1 min)
    if (/^\/agentes(@\w+)?$|^📊 Agentes agora$/i.test(texto)) {
      if (!(await autorizado(chatId))) return;
      await comando('status', '', chatId);
      return tg('sendMessage', { chat_id: String(chatId), text: '⏳ Perguntei aos agentes. A situação chega aqui em até 1 minuto.' });
    }
    const inicio = /^\/start(?:\s+(\d{8}))?$/.exec(texto);
    if (inicio) {
      if (await autorizado(chatId)) return tg('sendMessage', { chat_id: String(chatId), text: '✅ Este Telegram já está pareado com os agentes do MdV.' });
      const c = await config();
      if (!inicio[1] || !c?.codigo || String(c.codigo) !== inicio[1] || !(Number(c.expira) * 1000 > now())) return tg('sendMessage', { chat_id: String(chatId), text: 'Para parear, gere o link em Admin → Telegram dos agentes e toque nele de novo.' });
      const nome = clean([m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || m.from?.username, 80);
      await pool.query('INSERT INTO telegram_agentes_chats (chat_id, nome, ativo) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE ativo = 1, nome = VALUES(nome)', [String(chatId), nome]);
      await pool.query('UPDATE telegram_agentes_config SET codigo = NULL, codigo_expira = NULL WHERE id = 1');
      return tg('sendMessage', { chat_id: String(chatId), text: `✅ Pareado, ${nome || 'tudo certo'}!\nOs avisos do 📥 Precisa de você e do 📊 Resultados vão chegar aqui, com botões.` });
    }
    if (!(await autorizado(chatId))) return;
    // telegram-resposta-v1 (dono: "já recusei, vou fazer novamente" e a recusa da #641 não chegou): a resposta ao "✍️ Escreva…"
    // vale mesmo depois de 10 min ou de um reinício da API (lê o #N da mensagem respondida); e "recusar 641 motivo" /
    // "aprovar 641" escritos direto também valem.
    if (/^(?:ok|okay|blz|beleza|certo|feito|👍)[\s.!]*$/iu.test(texto) && m.reply_to_message?.message_id && m.reply_to_message.from?.is_bot !== false
      && !/^✍️/u.test(String(m.reply_to_message.text || ''))) return apagarPorOk(m);
    let esp = escrevendo.get(String(chatId));
    if (!(esp && esp.ate > now())) {
      esp = null;
      const rt = String(m.reply_to_message?.text || '');
      const r1 = /motivo da recusa da #(\d+)/i.exec(rt) || /valor do atributo da #(\d+)/i.exec(rt) || /O que mudar na #(\d+)/i.exec(rt);
      if (r1) {
        const n = Number(r1[1]);
        let msgId = null;
        try { const [q] = await pool.query("SELECT message_id FROM telegram_agentes_msgs WHERE chat_id = ? AND nums = ? AND estado IN ('aberta','fila') ORDER BY id DESC LIMIT 1", [String(chatId), String(n)]); msgId = q?.[0]?.message_id || null; } catch {}
        esp = { n, msgId, ate: now() + 1, modo: /valor do atributo/i.test(rt) ? 'valor' : /O que mudar/i.test(rt) ? 'ajuste' : undefined };
      } else {
        const d = /^(aprovar|recusar)\s+#?(\d+)\s*[-:,.;]*\s*(.*)$/i.exec(texto);
        if (d) {
          const acao = d[1].toLowerCase(); const n = Number(d[2]); const motivo = clean(d[3], 280);
          await comando(acao, motivo ? `${n} ${motivo}` : String(n), chatId);
          return tg('sendMessage', { chat_id: String(chatId), text: acao === 'aprovar' ? `✅ Aprovando a #${n}. O servidor aplica em até 1 min.` : `❌ Recusando a #${n}${motivo ? ' com o motivo' : ''}. O servidor aplica em até 1 min.` });
        }
      }
    }
    if (esp && esp.ate > now()) {
      escrevendo.delete(String(chatId));
      if (esp.modo === 'valor') {
        await comando('opcao', `${esp.n} =${texto}`, chatId);
        if (esp.msgId) try { await marcar(chatId, esp.msgId, `⏳ <b>#${esp.n}: ${esc(texto)}</b> (${hora()}) — o servidor coloca no anúncio e confere em até 1 min.`); } catch {}
        return tg('sendMessage', { chat_id: String(chatId), text: `✅ Mandei "${texto}" para a #${esp.n}. Se passar na conferência, aprova sozinho.` });
      }
      if (esp.modo === 'ajuste') {
        await comando('ajustar', `${esp.n}: ${texto}`, chatId);
        if (esp.msgId) try { await marcar(chatId, esp.msgId, `✍️ <b>Ajustando #${esp.n}</b> (${hora()}) — pedido: ${esc(texto)}.`); } catch {}
        return tg('sendMessage', { chat_id: String(chatId), text: `✍️ Pedi o ajuste da #${esp.n}. A versão nova chega aqui.` });
      }
      await comando('recusar', `${esp.n} ${texto}`, chatId);
      if (esp.msgId) try { await marcar(chatId, esp.msgId, `⏳ <b>Recusando #${esp.n}</b> (${hora()}) — motivo: ${esc(texto)}.`); } catch {}
      return tg('sendMessage', { chat_id: String(chatId), text: `❌ Recusando a #${esp.n} com o motivo. O servidor aplica em até 1 min.` });
    }
    return tg('sendMessage', { chat_id: String(chatId), text: 'Não entendi. Use os botões das mensagens, ou escreva "recusar 641 motivo" / "aprovar 641".' });
  }

  async function webhook(headers = {}, body = {}) {
    const c = await config();
    const seg = String(headers['x-telegram-bot-api-secret-token'] || '');
    if (!c?.segredo || seg.length !== c.segredo.length || !crypto.timingSafeEqual(Buffer.from(seg), Buffer.from(c.segredo))) throw erro(401, 'segredo inválido');
    try {
      if (body.callback_query) await callback(body.callback_query);
      else if (body.message) await mensagem(body.message);
    } catch (e) { logger.warn?.(`[telegram] webhook: ${clean(e?.message || e, 160)}`); }
    return { ok: true };
  }

  function register(fastify, { requireAdminBearerToken }) {
    const resp = (fn) => async (request, reply) => {
      try { reply.header('Cache-Control', 'no-store'); return await fn(request); }
      catch (e) { if (e?.statusCode) return reply.code(e.statusCode).send({ error: e.message }); logger.error?.('[telegram]', clean(e?.message || e, 200)); return reply.code(500).send({ error: 'Falha no Telegram dos agentes.' }); }
    };
    const admin = { preHandler: requireAdminBearerToken };
    fastify.post('/telegram/agentes/webhook', resp((r) => webhook(r.headers || {}, r.body || {})));
    fastify.get('/admin/telegram/estado', admin, resp(() => estado()));
    fastify.post('/admin/telegram/token', admin, resp((r) => salvarToken(r.body || {})));
    fastify.post('/admin/telegram/parear', admin, resp(() => parear()));
    fastify.post('/admin/telegram/remover', admin, resp((r) => remover(r.body || {})));
    fastify.post('/admin/telegram/teste', admin, resp(() => teste()));
  }

  return { estado, salvarToken, parear, remover, teste, espelhar, decididas, webhook, callback, mensagem, register, ativo, link, pendencia, configurarMenu, config, limpar, resolvidas };
}

/** Liga no servidor: espelha o que a Clara registra dos grupos e tira os botões quando o painel limpa as decididas. */
function registerTelegramAgentes(fastify, { pool, requireAdminBearerToken, monitor, clara, logger = console } = {}) {
  const t = createTelegramAgentes({ pool, logger,
    enqueue: (command, admin) => monitor.enqueueCommand({ command, admin }),
    setorDe: async (jid) => (await clara.store.groups()).get(jid) || null });
  t.register(fastify, { requireAdminBearerToken });
  // telegram-sem-grupo-v1 (26/12/2026, dono: "quero tirar esse grupo do whatsapp e jogar para o telegram"): setores fora do WhatsApp. Quem aponta para o
  // mesmo grupo (sistema, kits, auditoria de estoque) vai junto. Voltar atrás sem deploy: agent_monitor_settings, chave grupos_so_telegram = [].
  async function semGrupo(alvo) {
    if (!alvo) return false;
    let setores = ['precisa', 'resultados']; // telegram-sem-grupo-v2 (dono, 26/12: "📊 MdV · Resultados fazer o mesmo")
    try { const [r] = await pool.query("SELECT valor FROM agent_monitor_settings WHERE chave = 'grupos_so_telegram'"); const v = r?.[0]?.valor; const l = typeof v === 'string' ? JSON.parse(v) : v; if (Array.isArray(l)) setores = l.map(String); } catch {}
    for (const s of setores) if (alvo === s || (typeof monitor.groupJid === 'function' && alvo === await monitor.groupJid(s).catch(() => null))) return s; // o setor em que o aviso entra no bot
    return false;
  }
  const antes = monitor.onGroupSent;
  monitor.onGroupSent = async (x) => { try { if (typeof antes === 'function') await antes(x); } finally { t.espelhar(x).catch(() => {}); } };
  monitor.telegram = { ativo: () => t.ativo(), pendencia: (text, o) => t.pendencia(text, o), link: () => t.link(), semGrupo };
  setGroupRedirect(async (jid, text) => {
    const setor = await semGrupo(jid).catch(() => false);
    if (!setor) return null;
    const r = await t.pendencia(text, { setor }).catch(() => ({ ok: false }));
    if (r.ok) return r;
    const n = typeof monitor.enviarAdmins === 'function' ? await monitor.enviarAdmins(text).catch(() => 0) : 0;
    return { ok: n > 0, sent: n };
  });
  setTimeout(() => { t.config().then((c) => (c?.token ? t.configurarMenu() : null)).catch(() => {}); }, 10000).unref?.(); // telegram-menu-v1 // telegram-pendencias-v1
  // telegram-pendencias-v1: o painel manda as pendências que já estavam abertas (uma por vez, sem passar pelo WhatsApp)
  fastify.post('/agent/monitor/telegram/pendencias', async (request, reply) => {
    if (!monitor.authorize?.(request.headers)) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    const itens = Array.isArray(request.body?.itens) ? request.body.itens.slice(0, 40) : [];
    let enviados = 0;
    for (const it of itens) { const r = await t.pendencia(String(it?.texto || '').slice(0, 3800)).catch(() => ({ ok: false })); if (r.ok) enviados++; }
    return { ok: true, enviados, de: itens.length };
  });
  const limparAntes = clara.limpeza.limpar.bind(clara.limpeza);
  clara.limpeza.limpar = async (b = {}) => { const r = await limparAntes(b); t.decididas(b.decididas || []).catch(() => {}); return r; };
  const resolverAntes = typeof clara.limpeza.resolver === 'function' ? clara.limpeza.resolver.bind(clara.limpeza) : async () => ({ ok: true, apagadas: 0 });
  clara.limpeza.resolver = async (b = {}) => { const n = await t.resolvidas(b.contem || []); const r = await resolverAntes(b); return { ...r, telegram: n }; };
  return t;
}

module.exports = { AVISO_TELEGRAM_MARCA, createTelegramAgentes, registerTelegramAgentes, paraTelegram, propostasDe, opcoesDe, botoesDe, MOTIVOS };
