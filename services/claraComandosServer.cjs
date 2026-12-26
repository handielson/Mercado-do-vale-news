'use strict';

// clara-comandos-v1: ligação da Clara dos Comandos com o MySQL, a Evolution e as rotas oficiais do MdV.
// Rotas de leitura para o painel do servidor de casa (chave do monitor no cabeçalho x-agent-key):
//   GET  /agent/monitor/clara/status            → cartão da Clara (modo, IA, grupos, contagem 24 h)
//   GET  /agent/monitor/clara/pedidos?status=   → fila "Pedidos do dono" (novo | andamento | feito)
//   POST /agent/monitor/clara/pedidos/:id       → {status, nota, por, proposta_antonio} muda o status do pedido
//   GET  /agent/monitor/clara/historico?limite= → o que a Clara fez (mensagem, interpretação, ação, resultado)
const { createClara, createClaraAi, HUMAN_SOURCES, RE_NAO_ENTENDI } = require('./claraComandos.cjs'); // clara-lida-v1
// grupo-limpeza-v1 (08/12/2026): mensagens de proposta decidida saem do grupo (aviso, divisor, comando do dono e respostas)
const { createGrupoLimpeza, numerosDoAviso, numeroDaRespostaClara } = require('./grupoLimpeza.cjs');
const { setGroupSentHook, setMessageNumberer } = require('./marketplaceSalesGroup.cjs'); // grupo-fim-do-dia-v1, msg-numero-v1
const { createGcodeEmail } = require('./emailGcodeRascunhos.cjs'); // email-gcode-previa-v1

const clean = (value, limit = 500) => String(value ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, limit);
const digits = (value) => String(value ?? '').replace(/\D/g, '');
const num = (v) => (v == null ? null : Number(v));
const STATUS = ['novo', 'andamento', 'feito'];

function createClaraStore(pool, { now = () => Date.now() } = {}) {
  let ready = null;
  function ensure() {
    if (!ready) ready = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS clara_group_messages (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, group_jid VARCHAR(60) NOT NULL, wa_message_id VARCHAR(160) NOT NULL,
        text TEXT NOT NULL, at INT UNSIGNED NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_clara_group_msg (wa_message_id), KEY idx_clara_group_at (group_jid, at)) DEFAULT CHARSET=utf8mb4`);
      await pool.query(`CREATE TABLE IF NOT EXISTS clara_command_log (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, wa_message_id VARCHAR(160) NOT NULL, group_jid VARCHAR(60) NOT NULL,
        admin_phone VARCHAR(32) NULL, original TEXT NULL, citado TEXT NULL, interpretacao TEXT NULL,
        acao VARCHAR(20) NULL, resultado VARCHAR(30) NULL, resposta TEXT NULL, cliente_jid VARCHAR(120) NULL, texto_cliente TEXT NULL,
        pendente TEXT NULL, pendente_aberto TINYINT(1) NOT NULL DEFAULT 0, contexto_at INT UNSIGNED NULL, grupo_avisado TINYINT(1) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, finished_at TIMESTAMP NULL,
        UNIQUE KEY uniq_clara_log_msg (wa_message_id), KEY idx_clara_log_pend (group_jid, pendente_aberto, id), KEY idx_clara_log_at (created_at)) DEFAULT CHARSET=utf8mb4`);
      await pool.query(`CREATE TABLE IF NOT EXISTS clara_owner_requests (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, setor VARCHAR(20) NOT NULL, texto TEXT NOT NULL, contexto TEXT NULL,
        group_jid VARCHAR(60) NULL, admin_phone VARCHAR(32) NULL, wa_message_id VARCHAR(160) NULL,
        para_antonio TINYINT(1) NOT NULL DEFAULT 0, sensivel TINYINT(1) NOT NULL DEFAULT 0,
        status VARCHAR(12) NOT NULL DEFAULT 'novo', nota TEXT NULL, atualizado_por VARCHAR(80) NULL, proposta_antonio VARCHAR(40) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_clara_req_status (status, id)) DEFAULT CHARSET=utf8mb4`);
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }

  let cache = null;
  async function groups() {
    if (cache && now() - cache.at < 5 * 60e3) return cache.map;
    const map = new Map();
    const ok = (jid) => /^\d{10,30}@g\.us$/.test(String(jid || ''));
    const [a] = await pool.query('SELECT setor, group_jid FROM agent_monitor_groups').catch(() => [[]]);
    for (const r of a || []) if (ok(r.group_jid)) map.set(String(r.group_jid), String(r.setor));
    const [b] = await pool.query("SELECT v FROM stock_audit_config WHERE k = 'group_jid' LIMIT 1").catch(() => [[]]);
    if (ok(b?.[0]?.v)) map.set(String(b[0].v), 'estoque');
    const [c] = await pool.query("SELECT v FROM marketplace_group_config WHERE k = 'group_jid' LIMIT 1").catch(() => [[]]);
    if (ok(c?.[0]?.v)) map.set(String(c[0].v), 'marketplaces');
    cache = { at: now(), map };
    return map;
  }

  return {
    ensure, groups,
    async saveGroupMessage({ grupo, id, texto, at }) {
      await ensure();
      await pool.query('INSERT IGNORE INTO clara_group_messages (group_jid, wa_message_id, text, at) VALUES (?, ?, ?, ?)', [grupo, clean(id, 160), String(texto).slice(0, 6000), at]);
      if (Math.random() < 0.02) await pool.query('DELETE FROM clara_group_messages WHERE created_at < NOW() - INTERVAL 7 DAY').catch(() => {});
    },
    async findGroupMessage(grupo, id) {
      await ensure();
      const [r] = await pool.query('SELECT text, at FROM clara_group_messages WHERE group_jid = ? AND wa_message_id = ? LIMIT 1', [grupo, id]);
      return r?.[0] ? { text: r[0].text, at: num(r[0].at) } : null;
    },
    async lastNotice(grupo, sinceSec) {
      await ensure();
      const [r] = await pool.query('SELECT wa_message_id, text, at FROM clara_group_messages WHERE group_jid = ? AND at >= ? ORDER BY at DESC, id DESC LIMIT 1', [grupo, sinceSec]);
      return r?.[0] ? { text: r[0].text, at: num(r[0].at), id: r[0].wa_message_id } : null;
    },
    // clara-explica-v1: o aviso mais recente que fala da proposta #n (para o resumo de 1 linha)
    async findProposalNotice(n) {
      await ensure();
      const id = Number.parseInt(n, 10);
      if (!Number.isFinite(id) || id < 1) return null;
      const [r] = await pool.query(`SELECT text, at FROM clara_group_messages WHERE text LIKE ? AND created_at >= NOW() - INTERVAL 14 DAY
        ORDER BY at DESC, id DESC LIMIT 20`, [`%#${id}%`]);
      const hit = (r || []).find((x) => new RegExp(`#${id}(?!\\d)`).test(String(x.text)));
      return hit ? { text: hit.text, at: num(hit.at) } : null;
    },
    async claim(id, grupo) {
      await ensure();
      const [r] = await pool.query('INSERT IGNORE INTO clara_command_log (wa_message_id, group_jid) VALUES (?, ?)', [clean(id, 160), grupo]);
      return Number(r?.affectedRows || 0) === 1;
    },
    async finish(id, f = {}) {
      await pool.query(`UPDATE clara_command_log SET admin_phone = ?, original = ?, citado = ?, interpretacao = ?, acao = ?, resultado = ?, resposta = ?,
          cliente_jid = ?, texto_cliente = ?, pendente = ?, pendente_aberto = ?, contexto_at = ?, grupo_avisado = ?, finished_at = CURRENT_TIMESTAMP
        WHERE wa_message_id = ?`, [digits(f.admin).slice(0, 32) || null, clean(f.original, 2000), clean(f.citado, 3000) || null, JSON.stringify(f.interpretacao || {}).slice(0, 2000),
        clean(f.acao, 20), clean(f.resultado, 30), clean(f.resposta, 2000), clean(f.cliente, 120) || null, clean(f.textoCliente, 2000) || null,
        f.pendente ? JSON.stringify(f.pendente).slice(0, 2000) : null, f.pendente ? 1 : 0, f.contextoAt || null, f.grupoAvisado == null ? null : (f.grupoAvisado ? 1 : 0), clean(id, 160)]);
    },
    async pendingQuestion(grupo, sinceSec) {
      await ensure();
      const [r] = await pool.query(`SELECT id, pendente, citado, contexto_at FROM clara_command_log
        WHERE group_jid = ? AND pendente_aberto = 1 AND created_at >= FROM_UNIXTIME(?) ORDER BY id DESC LIMIT 1`, [grupo, sinceSec]);
      if (!r?.[0]) return null;
      let pendente = null; try { pendente = JSON.parse(r[0].pendente); } catch {}
      return pendente ? { id: r[0].id, pendente, contexto: r[0].citado || '', contexto_at: num(r[0].contexto_at) } : null;
    },
    async clearPending(id) { await pool.query('UPDATE clara_command_log SET pendente_aberto = 0 WHERE id = ?', [id]); },
    async recentClients(sinceSec) {
      const [r] = await pool.query(`SELECT remote_jid, MAX(phone) AS phone, MAX(contact_name) AS contact_name FROM n8n_bot_messages
        WHERE created_at >= FROM_UNIXTIME(?) AND remote_jid NOT LIKE '%@g.us' AND remote_jid NOT LIKE '%broadcast%'
        GROUP BY remote_jid ORDER BY MAX(id) DESC LIMIT 800`, [sinceSec]);
      return (r || []).map((x) => ({ remote_jid: String(x.remote_jid), phone: digits(x.phone), contact_name: clean(x.contact_name, 80) }));
    },
    async lastInboundAt(jid) {
      const [r] = await pool.query(`SELECT UNIX_TIMESTAMP(created_at) AS at FROM n8n_bot_messages WHERE remote_jid = ? AND direction = 'inbound' ORDER BY id DESC LIMIT 1`, [jid]);
      return num(r?.[0]?.at);
    },
    async lastHumanReplyAfter(jid, sinceSec) {
      const [r] = await pool.query(`SELECT UNIX_TIMESTAMP(created_at) AS at, source_node FROM n8n_bot_messages
        WHERE remote_jid = ? AND direction = 'outbound' AND created_at > FROM_UNIXTIME(?)
          AND (source_node IN (?) OR source_node LIKE '%manual%' OR source_node LIKE 'admin-%')
        ORDER BY id DESC LIMIT 1`, [jid, sinceSec, HUMAN_SOURCES]);
      return r?.[0] ? { at: num(r[0].at), source: r[0].source_node } : null;
    },
    async createRequest(p) {
      await ensure();
      const [r] = await pool.query(`INSERT INTO clara_owner_requests (setor, texto, contexto, group_jid, admin_phone, wa_message_id, para_antonio, sensivel)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [clean(p.setor, 20), clean(p.texto, 3000), clean(p.contexto, 4000) || null, p.grupo || null,
        digits(p.admin).slice(0, 32) || null, clean(p.waMessageId, 160) || null, p.paraAntonio ? 1 : 0, p.sensivel ? 1 : 0]);
      return Number(r.insertId);
    },
  };
}

function createClaraServer({ pool, monitor, findAdminByIdentity, sendText, call, logger = console, fetchImpl = globalThis.fetch, now = () => Date.now(), fimDoDiaAuto = true } = {}) {
  const store = createClaraStore(pool, { now });
  const ai = createClaraAi({ fetchImpl, logger });
  const limpeza = createGrupoLimpeza({ pool, fetchImpl, logger, now });
  // o comando do dono ("aprovar #210") que entrou na fila fica guardado para sair do grupo quando a proposta for decidida
  const storeClara = { ...store, apagarPorOk: (x) => limpeza.apagarPorOk(x), async finish(id, f = {}) {
    await store.finish(id, f);
    if (['aprovar', 'recusar'].includes(f.acao) && f.resultado === 'na_fila' && f.proposta && f.grupo)
      await limpeza.registrar({ grupo: f.grupo, id, nums: [f.proposta], tipo: 'comando', fromMe: false, participant: f.participante });
    // clara-lida-v1: o comando que a Clara não entendeu sai junto com a pergunta dela, depois que o dono lê
    if (f.acao === 'perguntar' && RE_NAO_ENTENDI.test(String(f.resposta || '')) && f.grupo)
      await limpeza.registrar({ grupo: f.grupo, id, nums: [], tipo: 'lido', fromMe: false, participant: f.participante, titulo: 'clara-nao-entendi' });
  } };
  const modo = () => (['ligada', 'ensaio', 'desligada'].includes(process.env.CLARA_MODO) ? process.env.CLARA_MODO : 'ligada');
  const numero = (c) => (String(c.remote_jid).endsWith('@s.whatsapp.net') ? digits(c.remote_jid) : String(c.remote_jid));

  // email-gcode-previa-v1: rascunho + prévia do e-mail do G-Code (foto pela Evolution; a prévia antiga sai do grupo)
  const evoCfg = () => ({ url: String(process.env.EVOLUTION_SERVER_URL || '').replace(/\/+$/, ''), key: process.env.EVOLUTION_API_KEY || '', inst: process.env.N8N_BOT_EVOLUTION_INSTANCE_NAME || '' });
  const gcodeEmail = createGcodeEmail({ pool, logger,
    enviarGrupo: async (jid, texto) => {
      const r = await sendText({ phone: jid, remoteJid: jid }, texto);
      if (!r?.ok || r?.body?.error === true) throw new Error(`Evolution ${r?.status}`);
      return clean(r?.body?.key?.id, 160) || null;
    },
    apagarMensagem: async (jid, id) => {
      const e = evoCfg(); if (!e.url || !e.key || !id) return;
      await fetchImpl(`${e.url}/chat/deleteMessageForEveryone/${encodeURIComponent(e.inst)}`, { method: 'DELETE', headers: { apikey: e.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, remoteJid: jid, fromMe: true }), signal: AbortSignal.timeout(15000) });
    },
    baixarMidia: async (raw) => {
      const e = evoCfg(); if (!e.url || !e.key || !raw) return null;
      const r = await fetchImpl(`${e.url}/chat/getBase64FromMediaMessage/${encodeURIComponent(e.inst)}`, { method: 'POST', headers: { apikey: e.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: raw, convertToMp4: false }), signal: AbortSignal.timeout(60000) });
      const j = await r.json().catch(() => ({}));
      return j?.base64 ? { base64: String(j.base64).replace(/^data:[^,]*,/, ''), mimetype: j.mimetype || null } : null;
    } });
  const clara = createClara({
    store: storeClara, ai, logger, now, mode: modo, gcodeEmail,
    findAdmin: async (jid) => {
      const v = String(jid || '');
      if (v.endsWith('@lid')) {
        const [r] = await pool.query('SELECT id, remote_jid, phone, label FROM n8n_bot_admin_numbers WHERE active = 1 AND remote_jid = ? LIMIT 1', [v]);
        return r?.[0] || null;
      }
      if (!v.endsWith('@s.whatsapp.net')) return null;
      return findAdminByIdentity({ remoteJid: v });
    },
    sendGroup: async (jid, text) => {
      const r = await sendText({ phone: jid, remoteJid: jid }, text);
      if (!r?.ok || r?.body?.error === true) throw new Error(`Evolution ${r?.status}`);
      const n = numeroDaRespostaClara(text); // grupo-limpeza-v1: "✅ Pronto: #210 aprovada." sai junto com o aviso
      if (RE_NAO_ENTENDI.test(text)) await limpeza.registrar({ grupo: jid, id: r?.body?.key?.id, nums: [], tipo: 'lido', titulo: 'clara-nao-entendi' }); // clara-lida-v1
      else if (n) await limpeza.registrar({ grupo: jid, id: r?.body?.key?.id, nums: [n], tipo: 'resposta' });
      else await limpeza.registrarEnvio({ grupo: jid, id: r?.body?.key?.id, texto: text }); // grupo-fim-do-dia-v1: outras respostas saem no fim do dia
    },
    sendCustomer: async (cliente, text) => {
      const r = await sendText({ phone: numero(cliente), remoteJid: cliente.remote_jid }, text);
      return { ok: Boolean(r?.ok && r?.body?.error !== true), waMessageId: clean(r?.body?.key?.id || r?.body?.messageId, 160) || '' };
    },
    // igual à resposta manual: atendimento humano por 2 h e a mensagem no histórico como "whatsapp-manual-handoff"
    recordTeamReply: async (cliente, text, waMessageId) => {
      const r = await call('POST', '/n8n-bot/client-control/handoff', { remoteJid: cliente.remote_jid, phone: cliente.phone, message: text, waMessageId, handoffBy: 'clara-dos-comandos', durationSeconds: 7200 });
      if (r.status >= 300) throw new Error(`handoff ${r.status}`);
    },
    setClientBlocked: async (cliente, blocked) => {
      const r = await call('POST', '/n8n-bot/client-control/block', { remoteJid: cliente.remote_jid, phone: cliente.phone, blocked,
        reason: 'Clara dos Comandos: pedido do dono no grupo', blockedBy: 'clara-dos-comandos' });
      return r.status < 300;
    },
    enqueueAgentCommand: (command, admin) => monitor.enqueueCommand({ command, admin }),
    isLocked: async () => Boolean((await monitor.trava.estado())?.travado),
  });

  // clara-sucesso-v1: avisos que a API manda aos grupos (Alice, Quitéria…) viram contexto da Clara na hora do envio.
  if (monitor && typeof monitor === 'object') {
    monitor.onGroupSent = async ({ jid, text, id, divisorId = null }) => {
      const grupos = await store.groups();
      if (!grupos.has(jid)) return;
      // grupo-limpeza-v1: aviso de proposta e resposta de comando do servidor (+ o divisor) ficam guardados para sair depois
      const nums = numerosDoAviso(text);
      if (nums.length) {
        await limpeza.registrar({ grupo: jid, id, nums, tipo: 'aviso' });
        if (divisorId) await limpeza.registrar({ grupo: jid, id: divisorId, nums, tipo: 'divisor' });
      }
      if (!/\*[^*\n]{2,60}\*/.test(String(text || ''))) return;
      await store.saveGroupMessage({ grupo: jid, id, texto: String(text), at: Math.floor(now() / 1000) });
    };
  }

  // grupo-fim-do-dia-v1 (09/12/2026): tudo que o robô manda aos grupos dos agentes é registrado (sendWithDivisor);
  // às 23:50 de Recife os avisos sem proposta saem e cada grupo recebe o 📋 Resumo do dia (que fica).
  const NOMES_GRUPO = { atendimento: '💬 Atendimento do robô MdV', sistema: '🛠️ Sistema MdV', estoque: '📦 Estoque MdV', marketplaces: '🛒 Marketplaces MdV', kits: '🎁 Kits e Combos MdV', precisa: '📥 MdV · Precisa de você', resultados: '📊 MdV · Resultados', gcode: '📧 Email GCode' }; // grupos-dois-v1 + email-gcode-v1
  setGroupSentHook(async (x) => { const grupos = await store.groups(); if (grupos.has(x.grupo)) await limpeza.registrarEnvio(x); });
  // msg-numero-v1: número de cada mensagem aos grupos dos agentes (o dono copia o número e pede para ver); o texto fica guardado
  let numeroPronto = null;
  setMessageNumberer(async (jid, texto) => {
    const grupos = await store.groups(); if (!grupos.has(jid)) return null;
    numeroPronto ||= pool.query(`CREATE TABLE IF NOT EXISTS agent_group_messages (id BIGINT AUTO_INCREMENT PRIMARY KEY, group_jid VARCHAR(60) NOT NULL,
      texto MEDIUMTEXT NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4 AUTO_INCREMENT=1001`).catch((e) => { numeroPronto = null; throw e; });
    await numeroPronto;
    const [r] = await pool.query('INSERT INTO agent_group_messages (group_jid, texto) VALUES (?, ?)', [String(jid).slice(0, 60), String(texto).slice(0, 60000)]);
    return Number(r?.insertId) || null;
  });
  async function fimDoDia(b = {}) {
    // email-gcode-v1: o 📧 Email GCode fica de fora do fim do dia (os e-mails não podem sumir; sem resumo do dia lá)
    // telegram-sem-grupo-v1: o grupo que foi para o Telegram também fica de fora (nada mais é postado lá)
    const semGrupo = typeof monitor?.telegram?.semGrupo === 'function' ? monitor.telegram.semGrupo : async () => false;
    const ficam = [];
    for (const g of await store.groups()) if (g[1] !== 'gcode' && !(await semGrupo(g[0]).catch(() => false))) ficam.push(g);
    const grupos = ficam.map(([jid, setor]) => ({ jid, nome: NOMES_GRUPO[setor] || setor }));
    return limpeza.fimDoDia({ grupos, simular: b.simular === true, forcar: b.forcar === true,
      sendGroup: async (jid, texto) => { const r = await sendText({ phone: jid, remoteJid: jid }, texto); if (!r?.ok || r?.body?.error === true) throw new Error(`Evolution ${r?.status}`); } });
  }
  if (fimDoDiaAuto) {
    // clara-lida-v1 (dono: "apague essas mensagens depois que eu ler"): a cada minuto, o "❓ Não entendi" com mais de LIDA_MIN minutos sai do grupo
    const LIDA_MIN = Number(process.env.CLARA_LIDA_MINUTOS) > 0 ? Number(process.env.CLARA_LIDA_MINUTOS) : 15;
    let apagando = false;
    const tl = setInterval(() => {
      if (apagando) return; apagando = true;
      limpeza.apagarLidas({ minutos: LIDA_MIN }).then((r) => { if (r?.apagadas) logger.info?.(`[clara-lida] apaguei ${r.apagadas}`); })
        .catch((e) => logger.warn?.('[clara-lida]', e?.message || e)).finally(() => { apagando = false; });
    }, 60e3);
    tl.unref?.();
    const tg = setInterval(() => { gcodeEmail.limparVelhos().catch((e) => logger.warn?.('[gcode] limpar:', e?.message || e)); }, 6 * 3600e3); // fotos > 7 dias
    tg.unref?.();
    let rodando = false;
    const t = setInterval(() => {
      if (rodando || !limpeza.horaDoFimDoDia()) return;
      rodando = true;
      fimDoDia().then((r) => { const feitos = r.grupos.filter((g) => !g.pulado); if (feitos.length) logger.info?.(`[grupo-fim-do-dia] ${JSON.stringify(feitos).slice(0, 400)}`); })
        .catch((e) => logger.warn?.('[grupo-fim-do-dia]', e?.message || e)).finally(() => { rodando = false; });
    }, 5 * 60e3);
    t.unref?.();
  }

  async function status() {
    await store.ensure();
    const grupos = await store.groups();
    const [porAcao] = await pool.query(`SELECT acao, resultado, COUNT(*) AS n FROM clara_command_log WHERE created_at >= NOW() - INTERVAL 24 HOUR GROUP BY acao, resultado`);
    const [ultima] = await pool.query('SELECT UNIX_TIMESTAMP(created_at) AS at, acao, resultado FROM clara_command_log WHERE acao IS NOT NULL ORDER BY id DESC LIMIT 1');
    const [abertos] = await pool.query("SELECT status, COUNT(*) AS n FROM clara_owner_requests WHERE status <> 'feito' GROUP BY status");
    return { nome: 'Clara dos Comandos', emoji: '🗂️', modo: modo(), ia: ai.ligada, grupos: [...grupos.values()],
      ultimas_24h: (porAcao || []).map((r) => ({ acao: r.acao, resultado: r.resultado, n: Number(r.n) })),
      ultima_acao: ultima?.[0] ? { at: num(ultima[0].at), acao: ultima[0].acao, resultado: ultima[0].resultado } : null,
      pedidos_abertos: Object.fromEntries((abertos || []).map((r) => [r.status, Number(r.n)])) };
  }
  async function pedidos(q = {}) {
    await store.ensure();
    const st = STATUS.includes(q.status) ? q.status : null;
    const n = Math.min(Math.max(Number.parseInt(q.limite, 10) || 50, 1), 200);
    const [rows] = await pool.query(`SELECT id, setor, texto, contexto, para_antonio, sensivel, status, nota, atualizado_por, proposta_antonio,
        UNIX_TIMESTAMP(created_at) AS criado, UNIX_TIMESTAMP(updated_at) AS atualizado FROM clara_owner_requests
      ${st ? 'WHERE status = ?' : ''} ORDER BY FIELD(status, 'novo', 'andamento', 'feito'), id DESC LIMIT ?`, st ? [st, n] : [n]);
    return { pedidos: (rows || []).map((r) => ({ id: Number(r.id), setor: r.setor, texto: r.texto, contexto: clean(r.contexto, 1500) || null,
      para_antonio: !!Number(r.para_antonio), sensivel: !!Number(r.sensivel), status: r.status, nota: r.nota || null, atualizado_por: r.atualizado_por || null,
      proposta_antonio: r.proposta_antonio || null, criado: num(r.criado), atualizado: num(r.atualizado) })) };
  }
  async function atualizarPedido(id, b = {}) {
    await store.ensure();
    const n = Number.parseInt(id, 10);
    if (!Number.isFinite(n) || n < 1) throw Object.assign(new Error('Pedido inválido.'), { statusCode: 400 });
    if (b.status != null && !STATUS.includes(b.status)) throw Object.assign(new Error('Status deve ser novo, andamento ou feito.'), { statusCode: 400 });
    const [r] = await pool.query(`UPDATE clara_owner_requests SET status = COALESCE(?, status), nota = COALESCE(?, nota), atualizado_por = COALESCE(?, atualizado_por),
      proposta_antonio = COALESCE(?, proposta_antonio) WHERE id = ?`, [b.status || null, b.nota == null ? null : clean(b.nota, 2000), b.por == null ? null : clean(b.por, 80),
      b.proposta_antonio == null ? null : clean(b.proposta_antonio, 40), n]);
    if (!Number(r?.affectedRows)) throw Object.assign(new Error('Pedido não encontrado.'), { statusCode: 404 });
    return { ok: true, id: n };
  }
  async function historico(q = {}) {
    await store.ensure();
    const n = Math.min(Math.max(Number.parseInt(q.limite, 10) || 30, 1), 200);
    const [rows] = await pool.query(`SELECT id, group_jid, original, interpretacao, acao, resultado, resposta, cliente_jid, UNIX_TIMESTAMP(created_at) AS at
      FROM clara_command_log WHERE acao IS NOT NULL ORDER BY id DESC LIMIT ?`, [n]);
    return { historico: (rows || []).map((r) => ({ id: Number(r.id), grupo: r.group_jid, mensagem: clean(r.original, 600), acao: r.acao, resultado: r.resultado,
      resposta: clean(r.resposta, 600), cliente: r.cliente_jid ? `...${digits(r.cliente_jid).slice(-4)}` : null, at: num(r.at),
      interpretacao: (() => { try { return JSON.parse(r.interpretacao); } catch { return null; } })() })) };
  }

  function register(fastify) {
    const route = (method, url, fn) => fastify[method](url, async (request, reply) => {
      if (!monitor.authorize(request.headers)) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
      try {
        reply.header('Cache-Control', 'no-store');
        return await fn(request);
      } catch (error) {
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
        logger.error?.(`[clara] ${url}:`, error?.message || error);
        return reply.code(500).send({ error: 'Falha na Clara dos Comandos.' });
      }
    });
    route('get', '/agent/monitor/clara/status', () => status());
    route('get', '/agent/monitor/clara/pedidos', (r) => pedidos(r.query || {}));
    route('post', '/agent/monitor/clara/pedidos/:id', (r) => atualizarPedido(r.params?.id, r.body || {}));
    route('get', '/agent/monitor/clara/historico', (r) => historico(r.query || {}));
    // grupo-limpeza-v1: o painel manda as propostas decididas; sai do grupo o que só falava delas
    route('post', '/agent/monitor/grupo/limpar', (r) => limpeza.limpar(r.body || {}));
    route('post', '/agent/monitor/grupo/resolver', (r) => limpeza.resolver(r.body || {})); // grupo-resolvido-v1: aviso de falha resolvida sai do grupo
    // grupo-fim-do-dia-v1: {simular: true} mostra o resumo e quantas sairiam; {forcar: true} refaz mesmo já feito hoje
    route('post', '/agent/monitor/grupo/fim-do-dia', (r) => fimDoDia(r.body || {}));
    // email-gcode-previa-v1: o painel pega o rascunho (com as fotos) e devolve o resultado do envio
    route('get', '/agent/monitor/gcode/rascunho/:id', (r) => gcodeEmail.paraEnvio(r.params?.id));
    route('post', '/agent/monitor/gcode/rascunho/:id/estado', (r) => gcodeEmail.marcar(r.params?.id, r.body || {}));
  }

  return { handleWebhook: clara.handleWebhook, gcodeEmail, register, status, pedidos, atualizarPedido, historico, store, limpeza, fimDoDia };
}

module.exports = { createClaraStore, createClaraServer };
