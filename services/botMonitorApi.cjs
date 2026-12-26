'use strict';

// bot-monitor-v1 (21/11/2026): leitura para os agentes de monitoramento do robô (painel do servidor de casa).
// - só leitura; acesso com a chave MDV_MONITOR_KEY no cabeçalho x-agent-key (sem a variável, a rota fica desligada);
// - POST /agent/monitor/alert {text}: manda o alerta dos agentes no WhatsApp para os admins ativos (com freio);
//   agent-groups-v1 (02/12/2026): {text, grupo: 'atendimento'|'sistema'|'kits', privado?} manda no grupo do setor (jid na tabela
//   agent_monitor_groups); com privado=true vai também para os admins; grupo sem jid ou que falhou cai no privado (nada se perde).
// - GET /agent/monitor/snapshot?horas=N (1 a 48, padrão 24): conversas recentes do robô (n8n_bot_messages),
//   controles por cliente (pausa humana/bloqueio), atendimentos humanos abertos, respostas repetidas,
//   tempo de resposta do robô e estado da instância da Evolution.
// - GET /agent/monitor/conversation?jid=...&limite=N : mensagens de uma conversa (48 h), para os agentes de IA;
// - GET /agent/monitor/products?q=termo|termo : produtos ativos que batem com os termos (preço, promoção, estoque);
//   agent-monitor-parcelas-v1: + parcelas [{n, valorParcela, total}] de 1x a 12x pela tabela da maquininha (regra do PDV);
// - GET /agent/monitor/commands : comandos "agentes ..." que o admin mandou no WhatsApp (entrega uma vez só);
// - POST /agent/monitor/send {remote_jid, text} : mensagem ao cliente, só depois de aprovação no painel (o painel garante);
//   bot-focus-offer-v1 (07/12/2026): + foco opcional {sku | productId, tipo: 'oferta'|'card', aguardando: 'cor'|'confirmacao'|null};
//   sem ele, oferta de UM aparelho no texto é detectada (services/botFocusOffer.cjs). O aparelho vai para o estado do robô
//   (conversation_state.salesPostList); a resposta traz foco {gravado, sku, aguardando} ou {gravado:false, motivo}. Erro no foco não derruba o envio.
// - POST /agent/monitor/handoffs/close {older_than_hours} : fecha atendimentos humanos abertos antigos (aprovado no painel).
// Telefone e texto saem truncados; nada de payload bruto.

// Comando do admin no WhatsApp para os agentes: "agentes", "agentes pausar alertas", "agentes aprovar 1"...
// bot-monitor-ajustar-v1 (06/12/2026): "agentes ajustar 183: calcule a parcela de 6x" — o painel do servidor (CCE) manda o
// agente refazer a proposta com o pedido do dono; o texto vai inteiro (até 600), com maiúsculas e minúsculas.
// bot-monitor-manutencao-v1 (07/12/2026): "agentes manutencao n8n 10 deploy" / "agentes manutencao fim n8n" — aviso de
// manutenção ao Doutor Davi (painel 1.41.1); "manutenção" com acento é a mesma ação; o motivo mantém maiúsculas (até 200).
const AGENT_COMMAND = /^agentes?(?:\s+(status|pausar|reativar|rodar|aprovar|recusar|reprovar|ajustar|manuten[cç][aã]o|ajuda)(?:\s+([\s\S]{1,600}))?)?\s*$/i;
const TARGET_LIMIT = { ajustar: 600, manutencao: 200 };
const KEEP_CASE = new Set(['aprovar', 'recusar', 'reprovar', 'ajustar', 'manutencao']);
// bot-monitor-commands-v2: formas curtas do admin — "17 aprovar", "aprovar 17", "16 reprovar, motivo…", "#16 recusa".
const DECISAO = '(aprovar|aprova|aprovo|aprovado|aprovada|recusar|recusa|recuso|recusado|recusada|reprovar|reprova|reprovo|reprovado|reprovada)';
const SHORT_NUM_FIRST = new RegExp(`^#?(\\d{1,4})\\s*[-:,.]?\\s*${DECISAO}\\b[\\s,.:;-]*([\\s\\S]{0,300})$`, 'i');
const SHORT_ACTION_FIRST = new RegExp(`^${DECISAO}\\s*#?(\\d{1,4})\\b[\\s,.:;-]*([\\s\\S]{0,300})$`, 'i');
const decisao = (word) => (/^aprov/i.test(word) ? 'aprovar' : 'recusar');
// attr-opcao-v1 (09/12/2026, dono: "me mande as opções enumeradas e eu digo qual é para colocar"): "383 2", "#383 2 5", "383 opção 2"
const SHORT_OPCAO = /^#?(\d{1,4})(?:\s+|\s*[-:,.]\s*)(?:(?:op[cç][aã]o|opc)\s*[:.]?\s*)?(\d{1,2}(?:(?:\s*[,;]\s*|\s+)\d{1,2}){0,3})\s*$/i; // separador obrigatório: "17" sozinho não é opção
function parseAgentCommand(value) {
  const text = String(value || '').trim();
  const m = text.match(AGENT_COMMAND);
  if (m) {
    const action = /^manuten/i.test(m[1] || '') ? 'manutencao' : (m[1] || 'status').toLowerCase();
    const target = clean(m[2] || '', TARGET_LIMIT[action] || 300);
    return { action: action === 'reprovar' ? 'recusar' : action, target: KEEP_CASE.has(action) ? target : target.toLowerCase() };
  }
  // attr-opcao-v1: "#322 coaxial" (valor escrito; precisa do #, para não pegar conversa comum)
  const tx = text.match(/^#(\d{1,4})\s*[-:,.]?\s+(?!(?:aprov|recus|reprov))([^\d\s#][^\n]{0,59})$/i);
  if (tx) return { action: 'opcao', target: clean(`${tx[1]} =${tx[2]}`, 80) };
  const o = text.match(SHORT_OPCAO);
  if (o) return { action: 'opcao', target: clean(`${o[1]} ${o[2].replace(/[,;]/g, ' ')}`, 60) };
  const a = text.match(SHORT_NUM_FIRST);
  if (a) return { action: decisao(a[2]), target: clean(`${a[1]} ${a[3] || ''}`, 300) };
  const b = text.match(SHORT_ACTION_FIRST);
  if (b) return { action: decisao(b[1]), target: clean(`${b[2]} ${b[3] || ''}`, 300) };
  return null;
}

const crypto = require('node:crypto');
const fs = require('node:fs');
const WAHA_SAUDE_PADRAO = '/var/lib/mdv/waha-saude.json';
const { createBotErrorLibrary } = require('./botErrorLibrary.cjs');
const { createAgentMonitorLock } = require('./agentMonitorLock.cjs');
// agent-monitor-parcelas-v1: parcelas no cartão pela tabela da maquininha (mesma regra do PDV).
const { parcelasDaTabela } = require('./agentInstallments.cjs');
// bot-focus-offer-v1: aparelho em foco no estado do robô quando a oferta sai por fora do fluxo.
const { createBotFocusOffer } = require('./botFocusOffer.cjs');

const clean = (value, limit) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
const digits = (value) => String(value ?? '').replace(/\D/g, '');
// agent-groups-v1: setores com grupo próprio e o divisor usado nos grupos (o mesmo do grupo de marketplaces)
// grupo-kits-v1 (09/12/2026, dono: "vamos criar o grupo só para kits aprovação"): 🎁 Kits e Combos MdV — propostas de kit e combo.
// grupo-marketplaces-v1 (09/12/2026, dono): rascunhos de anúncio da Shopee vão no grupo de Vendas Marketplaces MdV.
// grupos-dois-v1 (10/12/2026, dono: "não estou gostando de tantos grupos"): 📥 MdV · Precisa de você (o que espera resposta) e
// 📊 MdV · Resultados (o que saiu sozinho). Os setores antigos continuam aceitos (o painel deixa de usar; o de vendas fica só com vendas e etiquetas).
const GROUP_SETORES = ['atendimento', 'sistema', 'kits', 'marketplaces', 'precisa', 'resultados', 'gcode', 'precos']; // email-gcode-v1: + 📧 Email GCode; v1.2.1269: + 💲 Preços (avisos da Pietra, dono: "cria um grupo só para esses avisos")
// email-gcode-v1: e-mail chega completo (até ~15 mil letras) e não conta no limite de 30 avisos/hora (tem o próprio: 40/hora)
const MAX_TEXTO_GCODE = 15000;
const LIMITE_HORA_GCODE = 40;
// divisor-separado-v1 (05/12/2026): o divisor vem do marketplaceSalesGroup e vai numa mensagem só dele (sendWithDivisor), não no fim do aviso.
const { sendWithDivisor, DIVISOR_DELAY_MS, numerarMensagem } = require('./marketplaceSalesGroup.cjs');
// telegram-pendencias-v1: aviso curto no WhatsApp quando o 📥 Precisa de você vai para o Telegram (o espelho do Telegram ignora este texto)
const AVISO_TELEGRAM_MARCA = 'Pendência nova no Telegram';
const AVISO_TELEGRAM_MS = 30 * 60e3;
const AVISO_TELEGRAM_RESULTADO = 'Resultado novo no Telegram'; // telegram-resultados-v1
const num = (value) => (value == null ? null : Number(value));

function clampHours(value) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 1) return 24;
  return Math.min(n, 48);
}

// Junta as mensagens de cada conversa: última do cliente, última do robô/equipe e quantas o cliente mandou sem resposta.
function summarizeConversations(rows) {
  const byJid = new Map();
  for (const r of rows) {
    const jid = String(r.remote_jid || '');
    if (!jid || jid.endsWith('@g.us') || jid.includes('broadcast')) continue;
    let c = byJid.get(jid);
    if (!c) {
      c = { remote_jid: jid, phone: digits(r.phone) || null, contact_name: null, inbound: 0, outbound: 0,
        last_in_at: null, last_in_text: null, last_out_at: null, last_out_text: null, last_out_source: null, unanswered_in: 0 };
      byJid.set(jid, c);
    }
    if (!c.phone && r.phone) c.phone = digits(r.phone);
    if (r.contact_name) c.contact_name = clean(r.contact_name, 80);
    const at = num(r.ts);
    if (r.direction === 'inbound') {
      c.inbound += 1;
      c.last_in_at = at;
      c.last_in_text = clean(r.message_text, 200) || `[${clean(r.message_type, 40) || 'mídia'}]`;
      c.unanswered_in += 1;
    } else {
      c.outbound += 1;
      c.last_out_at = at;
      c.last_out_text = clean(r.message_text, 200) || `[${clean(r.message_type, 40) || 'mídia'}]`;
      c.last_out_source = clean(r.source_node, 80) || null;
      c.unanswered_in = 0;
    }
  }
  return [...byJid.values()];
}

// Mesmo texto do robô para o mesmo cliente em menos de 2 minutos = provável resposta duplicada/loop.
function findDuplicates(rows, windowSec = 120) {
  const last = new Map();
  const found = [];
  for (const r of rows) {
    if (r.direction === 'inbound') continue;
    const text = clean(r.message_text, 400);
    if (!text || /^\[.*\]$/.test(text)) continue; // [Áudio], [imagem]... são marcadores, não texto repetido
    const key = `${r.remote_jid}|${text.toLowerCase()}`;
    const at = num(r.ts);
    const prev = last.get(key);
    if (prev != null && at - prev <= windowSec) found.push({ remote_jid: String(r.remote_jid), text: text.slice(0, 160), at, gap_sec: at - prev });
    last.set(key, at);
  }
  return found;
}

// Tempo entre a mensagem do cliente e a próxima resposta, na janela pedida.
function responseTimes(rows) {
  const pending = new Map();
  const gaps = [];
  for (const r of rows) {
    const jid = String(r.remote_jid);
    if (r.direction === 'inbound') { if (!pending.has(jid)) pending.set(jid, num(r.ts)); }
    else if (pending.has(jid)) { gaps.push(num(r.ts) - pending.get(jid)); pending.delete(jid); }
  }
  gaps.sort((a, b) => a - b);
  const pick = (q) => (gaps.length ? gaps[Math.min(gaps.length - 1, Math.floor(q * gaps.length))] : null);
  return { samples: gaps.length, p50_sec: pick(0.5), p90_sec: pick(0.9), max_sec: gaps.length ? gaps[gaps.length - 1] : null };
}

// promessa-equipe-v1 (26/12/2026): "Vou confirmar com a equipe o prazo e te retorno" saía para o cliente e ninguém ficava sabendo.
const VERBO_CONSULTA = '(?:confirm\\w*|verific\\w*|verifiqu\\w*|consult\\w*|confer\\w*|confir\\w*|chec\\w*)';
const PROMESSA_EQUIPE = new RegExp(`\\b(?:vou|vamos|irei|preciso|precisa|vai)\\b[^.!?\\n]{0,60}\\b${VERBO_CONSULTA}\\b[^.!?\\n]*\\b(?:equipe|atendente)\\b|\\b(?:equipe|atendente)\\b[^.!?\\n]{0,30}\\b(?:vai|precisa)\\b[^.!?\\n]{0,20}\\b${VERBO_CONSULTA}\\b|\\b(?:vou|vamos)\\b[^.!?\\n]{0,40}\\b(?:equipe|atendente)\\b[^.!?\\n]{0,30}\\b${VERBO_CONSULTA}\\b`);
const PROMESSA_RETORNO = new RegExp(`\\b(?:vou|vamos|preciso)\\b[^.!?\\n]{0,20}\\b${VERBO_CONSULTA}\\b[^?]*\\b(?:te|lhe) (?:retorno|aviso|confirmo|informo|respondo)\\b`);
function prometeuEquipe(text) {
  const t = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return PROMESSA_EQUIPE.test(t) || PROMESSA_RETORNO.test(t);
}
function textoPromessa({ quem, cliente, robo, responder }) {
  const linha = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
  return ['🙋 *Cliente esperando resposta da equipe*', '', `👤 ${linha(quem, 90)}`, ...(cliente ? [`💬 Cliente: "${linha(cliente, 200)}"`] : []),
    `🤖 Robô: "${linha(robo, 260)}"`, '', `👉 ${responder}`].join('\n');
}

function createBotMonitorApi({ pool, key = process.env.MDV_MONITOR_KEY, evolution = {}, fetchImpl = globalThis.fetch, now = () => Date.now(),
  divisorDelayMs = DIVISOR_DELAY_MS, focusOffer = null, wahaSaudePath = process.env.MDV_WAHA_SAUDE_PATH || WAHA_SAUDE_PADRAO } = {}) {
  const foco = focusOffer || createBotFocusOffer({ pool, now });
  const expected = Buffer.from(String(key || ''));
  const evo = {
    url: String(evolution.url ?? process.env.EVOLUTION_SERVER_URL ?? '').replace(/\/+$/, ''),
    key: evolution.key ?? process.env.EVOLUTION_API_KEY ?? '',
    instance: evolution.instance ?? process.env.N8N_BOT_EVOLUTION_INSTANCE_NAME ?? '',
  };

  function authorize(headers = {}) {
    if (expected.length < 32) return false;
    const got = Buffer.from(String(headers['x-agent-key'] || ''));
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  }

  // waha-saude-v1 (10/12/2026): WAHA (Status do WhatsApp) no retrato do Doutor Davi.
  // O vigia da VPS (/root/mdv-ops/waha-vigia.py, cron 5 min) grava status da sessão + RAM do container nesse JSON.
  // Por quê: o WAHA chegou a 5,3 GiB sem ninguém ver; os agendamentos de Status dependem dele.
  // Sem arquivo/arquivo quebrado = { status: 'desconhecido' } (o Davi mostra aviso, não queda).
  function wahaSaude() {
    try {
      const o = JSON.parse(fs.readFileSync(wahaSaudePath, 'utf8'));
      const num = (v) => (Number.isFinite(Number(v)) && v !== null ? Number(v) : null);
      const r = o?.ultimoReinicio && typeof o.ultimoReinicio === 'object' ? o.ultimoReinicio : null;
      return {
        status: clean(o?.status || 'desconhecido', 30), em: clean(o?.em || '', 25), ram_mib: num(o?.ramMiB),
        pico_ram_24h_mib: num(o?.picoRam24hMiB), livre_vps_mib: num(o?.livreVpsMiB), iniciado_em: clean(o?.iniciadoEm || '', 25),
        falhas_seguidas: num(o?.falhasSeguidas) || 0,
        ultimo_reinicio: r ? { em: clean(r.em || '', 25), ok: !!r.ok, segundos: num(r.segundos), tentativas: num(r.tentativas) } : null,
      };
    } catch { return { status: 'desconhecido', note: 'vigia do WAHA sem dados' }; }
  }

  async function evolutionState() {
    if (!evo.url || !evo.key || !evo.instance || typeof fetchImpl !== 'function') return { state: 'desconhecido', note: 'Evolution não configurada' };
    const started = now();
    try {
      const res = await fetchImpl(`${evo.url}/instance/connectionState/${encodeURIComponent(evo.instance)}`, {
        headers: { apikey: evo.key }, signal: AbortSignal.timeout(8000),
      });
      const body = await res.json().catch(() => ({}));
      return { state: clean(body?.instance?.state || (res.ok ? 'desconhecido' : `http ${res.status}`), 40), instance: evo.instance, ms: now() - started };
    } catch (error) {
      return { state: 'erro', note: clean(error?.message || error, 160), ms: now() - started };
    }
  }

  // Nome do perfil do WhatsApp (pushName) pela Evolution, só para quem não tem nome; guarda 6 h.
  const pushCache = new Map();
  async function pushNames(jids) {
    const out = new Map();
    if (!evo.url || !evo.key || !evo.instance || typeof fetchImpl !== 'function') return out;
    const falta = [];
    for (const jid of jids) {
      const c = pushCache.get(jid);
      if (c && now() - c.at < 6 * 3600e3) { if (c.name) out.set(jid, c.name); } else falta.push(jid);
    }
    const fila = falta.slice(0, 40);
    for (let i = 0; i < fila.length; i += 5) {
      await Promise.all(fila.slice(i, i + 5).map(async (jid) => {
        try {
          const res = await fetchImpl(`${evo.url}/chat/findContacts/${encodeURIComponent(evo.instance)}`, {
            method: 'POST', headers: { apikey: evo.key, 'Content-Type': 'application/json' },
            body: JSON.stringify({ where: { remoteJid: jid } }), signal: AbortSignal.timeout(6000),
          });
          const list = await res.json().catch(() => []);
          const name = clean(Array.isArray(list) ? list[0]?.pushName : '', 80) || null;
          pushCache.set(jid, { name, at: now() });
          if (name) out.set(jid, name);
        } catch {}
      }));
    }
    return out;
  }

  async function customerNames(phones) {
    const tails = [...new Set(phones.map((p) => digits(p).slice(-8)).filter((t) => t.length === 8))];
    if (!tails.length) return new Map();
    const [rows] = await pool.query(
      `SELECT name, RIGHT(REGEXP_REPLACE(phone, '[^0-9]', ''), 8) AS tail FROM customers
        WHERE phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', ''), 8) IN (?)`,
      [tails],
    );
    const map = new Map();
    for (const r of rows || []) if (r.name && !map.has(r.tail)) map.set(r.tail, clean(r.name, 80));
    return map;
  }

  async function snapshot(query = {}) {
    const hours = clampHours(query.horas);
    const [messages] = await pool.query(
      `SELECT remote_jid, phone, direction, message_text, message_type, source_node, contact_name, UNIX_TIMESTAMP(created_at) AS ts
         FROM n8n_bot_messages
        WHERE created_at >= NOW() - INTERVAL ? HOUR
        ORDER BY created_at, id`,
      [hours],
    );
    const rows = messages || [];
    const conversations = summarizeConversations(rows);
    const jids = conversations.map((c) => c.remote_jid);
    const controls = new Map();
    if (jids.length) {
      const [ctl] = await pool.query(
        `SELECT remote_jid, blocked, UNIX_TIMESTAMP(human_handoff_until) AS handoff_until, human_handoff_by
           FROM n8n_bot_client_controls WHERE remote_jid IN (?)`,
        [jids],
      );
      for (const r of ctl || []) controls.set(String(r.remote_jid), r);
    }
    const names = await customerNames(conversations.map((c) => c.phone).filter(Boolean));
    for (const c of conversations) {
      const ctl = controls.get(c.remote_jid);
      c.blocked = !!(ctl && Number(ctl.blocked));
      c.handoff_until = ctl ? num(ctl.handoff_until) : null;
      c.handoff_by = ctl ? clean(ctl.human_handoff_by, 60) || null : null;
      c.customer_name = c.phone ? names.get(c.phone.slice(-8)) || null : null;
    }
    const semNome = conversations.filter((c) => !c.customer_name && !c.contact_name).map((c) => c.remote_jid);
    const perfis = await pushNames(semNome);
    for (const c of conversations) if (!c.contact_name && perfis.has(c.remote_jid)) c.contact_name = perfis.get(c.remote_jid);
    const [handoffs] = await pool.query(
      `SELECT remote_jid, phone, contact_name, code, status, UNIX_TIMESTAMP(requested_at) AS requested_at,
              UNIX_TIMESTAMP(expires_at) AS expires_at, UNIX_TIMESTAMP(last_admin_response_at) AS last_admin_response_at
         FROM n8n_bot_handoffs WHERE status = 'open' ORDER BY requested_at DESC LIMIT 200`,
    );
    const [global] = await pool.query('SELECT paused, UNIX_TIMESTAMP(changed_at) AS changed_at FROM n8n_bot_global_control LIMIT 1');
    return {
      generated_at: Math.floor(now() / 1000),
      hours,
      bot_paused: !!(global?.[0] && Number(global[0].paused)),
      evolution: await evolutionState(),
      waha: wahaSaude(),
      response_times: responseTimes(rows),
      totals: { messages: rows.length, inbound: rows.filter((r) => r.direction === 'inbound').length, conversations: conversations.length },
      conversations,
      handoffs_open: (handoffs || []).map((h) => ({
        remote_jid: String(h.remote_jid), phone: digits(h.phone) || null, contact_name: clean(h.contact_name, 80) || null,
        requested_at: num(h.requested_at), expires_at: num(h.expires_at), last_admin_response_at: num(h.last_admin_response_at),
      })),
      duplicates: findDuplicates(rows),
    };
  }

  // Alerta dos agentes no WhatsApp: vai do número do robô para os números de admin ativos (n8n_bot_admin_numbers).
  // Freio: no máximo 30 por hora e o mesmo texto só uma vez a cada 20 min.
  const enviados = [];
  const ultimoAvisoTelegram = {}; // telegram-pendencias-v1: por setor
  const enviadosGcode = []; // email-gcode-v1
  const ultimos = new Map();
  // manda direto para os admins ativos (sem freio): usado pela trava de emergência
  async function enviarAdmins(text) {
    if (!evo.url || !evo.key || !evo.instance || typeof fetchImpl !== 'function') throw new Error('Evolution não configurada.');
    const [rows] = await pool.query('SELECT phone FROM n8n_bot_admin_numbers WHERE active = 1');
    const numbers = [...new Set((rows || []).map((r) => digits(r.phone)).filter((n) => n.length >= 10))];
    let sent = 0;
    for (const number of numbers) {
      try {
        const res = await fetchImpl(`${evo.url}/message/sendText/${encodeURIComponent(evo.instance)}`, {
          method: 'POST', headers: { apikey: evo.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ number, text: String(text).slice(0, 3500) }), signal: AbortSignal.timeout(15000),
        });
        if (res.ok) sent += 1;
      } catch {}
    }
    if (!sent) throw new Error('WhatsApp não enviou.');
    return sent;
  }
  const trava = createAgentMonitorLock({ pool, sendAdmins: enviarAdmins, now });

  // agent-groups-v1: grupos do WhatsApp por setor (painel do servidor de casa): 💬 Atendimento do robô e 🛠️ Sistema.
  let groupsReady = null;
  function ensureGroupsTable() {
    if (!groupsReady) groupsReady = pool.query(`CREATE TABLE IF NOT EXISTS agent_monitor_groups (
      setor VARCHAR(20) PRIMARY KEY, group_jid VARCHAR(60) NOT NULL, nome VARCHAR(100) NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4`).catch((e) => { groupsReady = null; throw e; });
    return groupsReady;
  }
  async function groupJid(setor) {
    await ensureGroupsTable();
    const [rows] = await pool.query('SELECT group_jid FROM agent_monitor_groups WHERE setor = ? LIMIT 1', [setor]);
    const jid = String(rows?.[0]?.group_jid || '');
    return /^\d{10,30}@g\.us$/.test(jid) ? jid : null;
  }
  async function alert(body = {}) {
    // alert-surrogate-v1: meio emoji (corte de texto) faz a Evolution mandar e responder erro → aviso reenviado sem parar.
    const ehGcode = String(body.grupo || '') === 'gcode'; // email-gcode-v1
    const text0 = String(body.text ?? '').replace(/\u0000/g, '').trim().slice(0, ehGcode ? MAX_TEXTO_GCODE : 3500).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
    if (!text0) throw Object.assign(new Error('Texto vazio.'), { statusCode: 400 });
    if (!evo.url || !evo.key || !evo.instance || typeof fetchImpl !== 'function') throw Object.assign(new Error('Evolution não configurada.'), { statusCode: 503 });
    const agora = now();
    const fila = ehGcode ? enviadosGcode : enviados;
    while (fila.length && agora - fila[0] > 3600e3) fila.shift();
    if (fila.length >= (ehGcode ? LIMITE_HORA_GCODE : 30)) return { ok: false, skipped: 'limite_hora', sent: 0 };
    const chave = text0.toLowerCase();
    if (ultimos.has(chave) && agora - ultimos.get(chave) < 20 * 60e3) return { ok: true, skipped: 'repetido', sent: 0 };
    const setor = GROUP_SETORES.includes(String(body.grupo || '')) ? String(body.grupo) : null;
    let noGrupo = false;
    // telegram-pendencias-v1 (dono, 11/12: "vamos mandar as pendências agora nele, e no whatsapp mande só um aviso que tem pendências no
    // telegram e mande o link para abrir o bot"): com o Telegram pareado, o 📥 Precisa de você vai inteiro para o bot (com botões e o Nº);
    // no grupo do WhatsApp sai só um aviso curto com o link, no máximo 1 a cada 30 min.
    let text = text0;
    // telegram-sem-grupo-v1 (26/12/2026, dono: "quero tirar esse grupo do whatsapp e jogar para o telegram"): o 📥 Precisa de você saiu do WhatsApp.
    // Vale para todo setor que cai no mesmo grupo (sistema, kits). Telegram fora do ar → privado do dono, para nada se perder.
    const jidSetor = setor ? await groupJid(setor).catch(() => null) : null;
    // telegram-sem-grupo-v2 (dono: "📊 MdV · Resultados fazer o mesmo"): semGrupo devolve o setor do bot (precisa ou resultados)
    const semGrupo = setor && typeof api.telegram?.semGrupo === 'function'
      ? await api.telegram.semGrupo(setor).catch(() => false) || await api.telegram.semGrupo(jidSetor).catch(() => false) : false;
    const setorT = semGrupo || setor;
    // telegram-resultados-v1 (dono: "Telegram: Resultados"): o 📊 Resultados também vai inteiro para o bot; no WhatsApp, só o aviso curto
    if ((setorT === 'precisa' || setorT === 'resultados') && api.telegram && await api.telegram.ativo().catch(() => false)) {
      // telegram-analisar-v1: "Resposta do comando" de aprovar/recusar que deu certo não vai a lugar nenhum (o Telegram já mostra ⏳ e apaga
      // quando executa); erro, ajuste refeito (✏️) e o resto vão para o Telegram
      // telegram-menu-v1 (dono: "no menu, ver como estão os agentes naquele momento"): a resposta do /agentes vai só para o Telegram
      if (setorT === 'precisa' && /Resposta do comando/.test(text0) && /Para aprovar|Nada para aprovar/.test(text0)) {
        const rs = await api.telegram.pendencia(text0, { setor: 'status' }).catch(() => ({ ok: false }));
        if (rs?.ok) { fila.push(agora); ultimos.set(chave, agora); return { ok: true, sent: rs.sent, grupo: 'telegram', skipped: 'status' }; }
      }
      if (setorT === 'precisa' && /Resposta do comando/.test(text0) && !/❌|⚠️|✏️|não consegui|não achei|não deu|falhou/i.test(text0)) { fila.push(agora); ultimos.set(chave, agora); return { ok: true, sent: 0, grupo: 'telegram', skipped: 'resposta_ok' }; }
      const jidP = jidSetor;
      const n = jidP ? await numerarMensagem(jidP, text0) : null;
      const r = await api.telegram.pendencia(n ? `${text0}\n\n🔢 Nº ${n}` : text0, { setor: setorT }).catch((e) => ({ ok: false, erro: e?.message }));
      if (semGrupo) {
        if (r?.ok) {
          const privados = body.privado === true ? await enviarAdmins(n ? `${text0}\n\n🔢 Nº ${n}` : text0).catch(() => 0) : 0; // segurança continua também no privado
          fila.push(agora); ultimos.set(chave, agora);
          return { ok: true, sent: r.sent + privados, grupo: 'telegram' };
        }
        if (n) text = `${text0}\n\n🔢 Nº ${n}`;
      } else if (r?.ok) {
        if (agora - (ultimoAvisoTelegram[setor] ?? -Infinity) < AVISO_TELEGRAM_MS) { fila.push(agora); ultimos.set(chave, agora); return { ok: true, sent: r.sent, grupo: 'telegram' }; }
        ultimoAvisoTelegram[setor] = agora;
        const nums = [...new Set([...text0.matchAll(/#(\d{1,6})\b/g)].map((x) => `#${x[1]}`))].slice(0, 5);
        const titulo = text0.split('\n').map((l) => l.trim()).find((l) => /#\d/.test(l)) || text0.split('\n')[0];
        text = [setor === 'resultados' ? `📊 *${AVISO_TELEGRAM_RESULTADO}*` : `📥 *${AVISO_TELEGRAM_MARCA}*`, clean(titulo, 120), nums.length > 1 ? `(${nums.join(' ')})` : '', `👉 Abra o bot: ${await api.telegram.link().catch(() => 'https://t.me/')}`,
          'Nos próximos 30 min, as novas vão só para o Telegram.'].filter(Boolean).join('\n');
      }
    }
    let textoNumerado = null; // msg-numero-privado-v1: o urgente que vai também no privado leva o mesmo Nº do grupo
    if (setor && !semGrupo) {
      try {
        const jid = await groupJid(setor);
        if (jid) {
          // divisor-separado-v1: o aviso vai sem o divisor; o divisor sai sozinho logo depois, só se o aviso foi.
          const post = (to, texto) => fetchImpl(`${evo.url}/message/sendText/${encodeURIComponent(evo.instance)}`, {
            method: 'POST', headers: { apikey: evo.key, 'Content-Type': 'application/json' },
            body: JSON.stringify({ number: to, text: texto }), signal: AbortSignal.timeout(15000),
          });
          // grupo-limpeza-v1: o id do divisor vai junto, para sair do grupo com o aviso quando a proposta for decidida
          let divisorId = null;
          const res = await sendWithDivisor(post, jid, text, { divisorDelayMs, divisor: !ehGcode, // email-gcode-limpo-v1: sem divisor no 📧 Email GCode
            onDivisor: async (d) => { const o = typeof d?.json === 'function' ? await d.json().catch(() => ({})) : {}; divisorId = clean(o?.key?.id, 160) || null; } });
          noGrupo = !!res?.ok;
          if (noGrupo && typeof res?.textoEnviado === 'string') textoNumerado = res.textoEnviado; // msg-numero-privado-v1
          // clara-sucesso-v1: o aviso que foi ao grupo fica guardado para a Clara (resumo da proposta "#N" quando o dono responde).
          // A Evolution não devolve pelo webhook o que a própria API mandou; por isso o registro é aqui, no envio.
          if (noGrupo && typeof api.onGroupSent === 'function') {
            const out = await res.json().catch(() => ({}));
            Promise.resolve().then(() => api.onGroupSent({ jid, text, textoNumerado, id: clean(out?.key?.id, 160) || `alerta-${now()}-${crypto.randomBytes(4).toString('hex')}`, divisorId })) // telegram-agentes-v1: com o Nº
              .catch((e) => console.warn('[bot-monitor] aviso para a Clara:', e?.message || e));
          }
        }
      } catch {}
    }
    let sent = noGrupo ? 1 : 0;
    let numbers = [];
    if (!noGrupo || body.privado === true) {
      const [rows] = await pool.query('SELECT phone FROM n8n_bot_admin_numbers WHERE active = 1');
      numbers = [...new Set((rows || []).map((r) => digits(r.phone)).filter((n) => n.length >= 10))];
      if (!numbers.length && !noGrupo) return { ok: false, skipped: 'sem_admin', sent: 0 };
      for (const number of numbers) {
        try {
          const res = await fetchImpl(`${evo.url}/message/sendText/${encodeURIComponent(evo.instance)}`, {
            method: 'POST', headers: { apikey: evo.key, 'Content-Type': 'application/json' },
            body: JSON.stringify({ number, text: textoNumerado || text }), signal: AbortSignal.timeout(15000),
          });
          if (res.ok) sent += 1;
        } catch {}
      }
    }
    if (sent) { fila.push(agora); ultimos.set(chave, agora); }
    for (const [k, v] of ultimos) if (agora - v > 3600e3) ultimos.delete(k);
    return { ok: sent > 0, sent, admins: numbers.length, ...(setor ? { grupo: noGrupo ? setor : null, ...(noGrupo ? {} : { fallback: 'privado' }) } : {}) };
  }

  let commandsReady = null;
  function ensureCommandsTable() {
    if (!commandsReady) commandsReady = pool.query(`CREATE TABLE IF NOT EXISTS agent_monitor_commands (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, action VARCHAR(20) NOT NULL, target VARCHAR(600) NOT NULL DEFAULT '',
      admin_phone VARCHAR(32) NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, consumed_at TIMESTAMP NULL,
      KEY idx_pending (consumed_at, id)) DEFAULT CHARSET=utf8mb4`)
      // bot-monitor-commands-v2: motivo da recusa cabe no alvo.
      // bot-monitor-ajustar-v1: o pedido de ajuste cabe inteiro (até 600).
      // email-gcode-v1: a resposta do e-mail (até 3.500 letras, em JSON) cabe no alvo.
      .then(() => pool.query("ALTER TABLE agent_monitor_commands MODIFY target VARCHAR(8000) NOT NULL DEFAULT ''"))
      .catch((e) => { commandsReady = null; throw e; });
    return commandsReady;
  }
  async function enqueueCommand({ command, admin = {} }) {
    await ensureCommandsTable();
    await pool.query('INSERT INTO agent_monitor_commands (action, target, admin_phone) VALUES (?, ?, ?)', [command.action, command.target, digits(admin.phone).slice(0, 32) || null]);
    const what = command.action === 'ajuda' ? 'Pedido de ajuda' : `${command.action}${command.target ? ` ${String(command.target).slice(0, 60)}` : ''}`;
    return { handled: true, reply: `🤖 Agentes: recebi "${what}". O servidor aplica em até 1 minuto e te responde aqui.` };
  }
  async function commands() {
    await ensureCommandsTable();
    const [rows] = await pool.query('SELECT id, action, target, admin_phone, UNIX_TIMESTAMP(created_at) AS at FROM agent_monitor_commands WHERE consumed_at IS NULL ORDER BY id LIMIT 20');
    const list = rows || [];
    if (list.length) await pool.query('UPDATE agent_monitor_commands SET consumed_at = CURRENT_TIMESTAMP WHERE id IN (?) AND consumed_at IS NULL', [list.map((r) => r.id)]);
    return { commands: list.map((r) => ({ id: Number(r.id), action: r.action, target: r.target, at: num(r.at) })) };
  }

  async function conversation(query = {}) {
    const jid = clean(query.jid, 120);
    if (!jid) throw Object.assign(new Error('Conversa não informada.'), { statusCode: 400 });
    const n = Number.parseInt(query.limite, 10);
    const limit = Number.isFinite(n) && n > 0 ? Math.min(n, 80) : 40;
    const [rows] = await pool.query(
      `SELECT direction, message_text, message_type, source_node, UNIX_TIMESTAMP(created_at) AS ts FROM n8n_bot_messages
        WHERE remote_jid = ? AND created_at >= NOW() - INTERVAL 48 HOUR ORDER BY created_at DESC, id DESC LIMIT ?`, [jid, limit]);
    return { remote_jid: jid, messages: (rows || []).reverse().map((r) => ({
      from: r.direction === 'inbound' ? 'cliente' : (String(r.source_node || '').includes('handoff') || String(r.source_node || '').includes('admin') ? 'equipe' : 'robo'),
      text: clean(r.message_text, 1200) || `[${clean(r.message_type, 40) || 'mídia'}]`, at: num(r.ts),
    })) };
  }

  async function products(query = {}) {
    const terms = String(query.q || '').split('|').map((t) => clean(t, 40)).filter((t) => t.length >= 2).slice(0, 8);
    if (!terms.length) return { products: [] };
    const seen = new Map();
    for (const term of terms) {
      const [rows] = await pool.query(
        `SELECT id, name, sku, price_retail, price_promo, promo_start, promo_end, stock_quantity,
                JSON_UNQUOTE(JSON_EXTRACT(specs, '$.color')) AS cor, JSON_UNQUOTE(JSON_EXTRACT(specs, '$.ram')) AS ram,
                JSON_UNQUOTE(JSON_EXTRACT(specs, '$.storage')) AS armazenamento
           FROM products
          WHERE status = 'active' AND (is_parent = 0 OR is_parent IS NULL) AND name LIKE ? ORDER BY stock_quantity > 0 DESC, sales_count DESC LIMIT 30`,
        [`%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`]);
      for (const r of rows || []) {
        if (seen.has(r.id)) continue;
        const t = now();
        const promoOn = r.price_promo && Number(r.price_promo) > 0 && (!r.promo_start || Date.parse(r.promo_start) <= t) && (!r.promo_end || Date.parse(r.promo_end) >= t);
        // preços ficam em centavos no banco; aqui saem em reais
        // variação (cor, memória) vem de specs; só esses campos saem (specs também tem IMEI e serial, que nunca saem)
        const variante = [clean(r.ram, 12) && clean(r.armazenamento, 12) ? `${clean(r.ram, 12)}/${clean(r.armazenamento, 12)}` : clean(r.ram || r.armazenamento, 12), clean(r.cor, 30)]
          .filter((v) => v && v !== 'null').join(' ');
        seen.set(r.id, { name: clean(r.name, 160), variant: variante || null, sku: clean(r.sku, 60), price: r.price_retail == null ? null : Number(r.price_retail) / 100,
          promo_price: promoOn ? Number(r.price_promo) / 100 : null, stock: Number(r.stock_quantity || 0), term,
          cents: promoOn ? Number(r.price_promo) : (r.price_retail == null ? null : Number(r.price_retail)) });
      }
    }
    const lista = [...seen.values()].slice(0, 80);
    // agent-monitor-parcelas-v1 (06/12/2026): cada produto ganha parcelas [{n, valorParcela, total}] de 1x a 12x pela
    // tabela da maquininha (payment_fees, a mesma do GET /payment-fees), no preço que o cliente paga (promoção ativa ou
    // preço normal). Sem tabela de crédito (ou erro ao ler), o campo não vem; o resto da resposta não muda.
    if (lista.length) {
      let taxas = null;
      try { [taxas] = await pool.query('SELECT method, channel, installments, applied_fee_pct, operator_fee_pct FROM payment_fees'); }
      catch (error) { console.warn('[bot-monitor] parcelas sem tabela:', clean(error?.message || error, 120)); }
      for (const item of lista) {
        const { cents } = item;
        delete item.cents; // centavos ficam só aqui dentro
        const parcelas = taxas ? parcelasDaTabela(cents, taxas) : null;
        if (parcelas) item.parcelas = parcelas;
      }
    }
    return { products: lista };
  }

  async function sendToCustomer(body = {}) {
    await trava.exigirDestravado();
    const jid = clean(body.remote_jid, 120);
    const text = String(body.text ?? '').trim().slice(0, 2000);
    if (!jid || !text || jid.endsWith('@g.us')) throw Object.assign(new Error('Conversa ou texto inválido.'), { statusCode: 400 });
    if (!evo.url || !evo.key || !evo.instance || typeof fetchImpl !== 'function') throw Object.assign(new Error('Evolution não configurada.'), { statusCode: 503 });
    const [rows] = await pool.query('SELECT phone FROM n8n_bot_messages WHERE remote_jid = ? AND created_at >= NOW() - INTERVAL 7 DAY ORDER BY id DESC LIMIT 1', [jid]);
    if (!rows?.length) throw Object.assign(new Error('Conversa sem mensagens nos últimos 7 dias.'), { statusCode: 404 });
    const number = jid.endsWith('@s.whatsapp.net') ? jid.replace('@s.whatsapp.net', '') : jid;
    const res = await fetchImpl(`${evo.url}/message/sendText/${encodeURIComponent(evo.instance)}`, {
      method: 'POST', headers: { apikey: evo.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ number, text }), signal: AbortSignal.timeout(15000),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(`Evolution respondeu ${res.status}.`), { statusCode: 502 });
    await pool.query(`INSERT INTO n8n_bot_messages (remote_jid, phone, direction, message_text, message_type, source_node, wa_message_id, created_at)
      VALUES (?, ?, 'outbound', ?, 'text', 'agente-servidor-aprovado', ?, CURRENT_TIMESTAMP)`,
      [jid, digits(rows[0].phone) || '', text, clean(out?.key?.id, 160) || null]).catch(() => {});
    // bot-focus-offer-v1: o aparelho oferecido vira o aparelho em foco do robô (com o foco do painel ou pela detecção do texto)
    let focoResult;
    try {
      focoResult = await foco.registrar({ remoteJid: jid, foco: body.foco && typeof body.foco === 'object' ? body.foco : null, text, origem: 'agente-send' });
    } catch (error) {
      console.warn('[bot-focus-offer] send:', clean(error?.message || error, 120));
      focoResult = { gravado: false, motivo: 'falha ao gravar o foco' };
    }
    return { ok: true, foco: focoResult };
  }

  async function closeHandoffs(body = {}) {
    await trava.exigirDestravado();
    const h = Number.parseInt(body.older_than_hours, 10);
    const hours = Number.isFinite(h) && h >= 2 ? Math.min(h, 24 * 90) : 2;
    const [r] = await pool.query(`UPDATE n8n_bot_handoffs SET status = 'closed', last_admin_phone = 'agente-pausa-esquecida'
      WHERE status = 'open' AND requested_at < UTC_TIMESTAMP() - INTERVAL ? HOUR`, [hours]);
    return { ok: true, closed: Number(r?.affectedRows || 0), older_than_hours: hours };
  }

  // delivery-alert-v1: o robô disse ao cliente que vamos chamar um motoboy → avisa o admin no WhatsApp na hora.
  const DELIVERY_MARK = /chamar um motoboy/i;
  async function deliveryAlertFromLog(body = {}) {
    if (String(body.direction || '') !== 'outbound') return { skipped: 'direcao' };
    const text = String(body.message || body.text || body.message_text || '');
    // promessa-equipe-v1: o robô prometeu consultar a equipe → o dono é avisado (no Telegram). Mensagem digitada pela equipe não conta.
    if (!DELIVERY_MARK.test(text) && prometeuEquipe(text) && !/manual|atendente|admin|human|agente|automation/i.test(String(body.sourceNode || body.source_node || ''))) return promessaAlert(body, text);
    if (!DELIVERY_MARK.test(text)) return { skipped: 'texto' };
    const jid = clean(body.remoteJid || body.remote_jid, 120);
    if (!jid || jid.endsWith('@g.us')) return { skipped: 'conversa' };
    const phone = digits(jid.split('@')[0]);
    const [rows] = await pool.query(`SELECT contact_name, message_text FROM n8n_bot_messages WHERE remote_jid = ? AND direction = 'inbound'
      AND created_at >= NOW() - INTERVAL 2 HOUR ORDER BY id DESC LIMIT 5`, [jid]);
    const name = clean((rows || []).map((r) => r.contact_name).find(Boolean) || '', 60);
    const pedido = clean((rows || [])[0]?.message_text || '', 160);
    const national = phone.startsWith('55') && phone.length >= 12 ? phone.slice(2) : phone;
    const local = national.slice(2);
    const quem = [name, national.length >= 10 ? `(${national.slice(0, 2)}) ${local.slice(0, -4)}-${local.slice(-4)}` : phone].filter(Boolean).join(' · ');
    const aviso = `🛵 *Entrega esperando você*\nCliente: ${quem || jid}\n${pedido ? `Pediu: "${pedido}"\n` : ''}`
      + 'O robô disse que vamos chamar um motoboy e que já já confirmamos a entrega.\n'
      + `➜ Responda pelo WhatsApp da loja: https://wa.me/${phone}`;
    return alert({ text: aviso });
  }

  async function promessaAlert(body, text) {
    const jid = clean(body.remoteJid || body.remote_jid, 120);
    if (!jid || jid.endsWith('@g.us')) return { skipped: 'conversa' };
    const phone = digits(jid.split('@')[0]);
    const [rows] = await pool.query(`SELECT contact_name, message_text FROM n8n_bot_messages WHERE remote_jid = ? AND direction = 'inbound'
      AND created_at >= NOW() - INTERVAL 2 HOUR ORDER BY id DESC LIMIT 5`, [jid]);
    const national = phone.startsWith('55') && phone.length >= 12 ? phone.slice(2) : phone;
    const local = national.slice(2);
    const nome = clean((rows || []).map((r) => r.contact_name).find(Boolean) || '', 60);
    return alert({ grupo: 'precisa', text: textoPromessa({
      quem: [nome, national.length >= 10 ? `(${national.slice(0, 2)}) ${local.slice(0, -4)}-${local.slice(-4)}` : phone].filter(Boolean).join(' · '),
      cliente: (rows || [])[0]?.message_text, robo: text, responder: `Responda pelo WhatsApp da loja: https://wa.me/${phone}` }) });
  }
  // Messenger e Instagram (fila própria da API, não passa pelo /n8n-bot/messages/log)
  async function promessaMeta({ event = {}, text = '' } = {}) {
    if (!prometeuEquipe(text)) return { skipped: 'texto' };
    const canal = event.channel === 'instagram' ? 'Instagram' : 'Messenger';
    return alert({ grupo: 'precisa', text: textoPromessa({ quem: canal, cliente: event.text, robo: text, responder: `Responda pelo ${canal} da loja (Meta Business Suite)` }) });
  }

  // clara-sucesso-v1: api.onGroupSent é ligado pela Clara (claraComandosServer); sem ela, nada muda.
  const api = { authorize, snapshot, evolutionState, wahaSaude, alert, enqueueCommand, commands, conversation, products, sendToCustomer, closeHandoffs, trava, deliveryAlertFromLog, promessaMeta,
    // bot-focus-offer-v1: ganchos de /n8n-bot/messages/log (foco explícito ou mensagem dos agentes) e da mensagem manual da equipe
    focoFromLog: (body) => foco.fromLog(body), focoFromManual: (input) => foco.fromManual(input), onGroupSent: null, telegram: null, groupJid, enviarAdmins }; // telegram-pendencias-v1: api.telegram = { ativo, pendencia, link } (telegramAgentes)
  return api;
}

function registerBotMonitorRoutes(fastify, { pool, ...options } = {}) {
  const api = createBotMonitorApi({ pool, ...options });
  require('./metaAttendanceReplies.cjs').setOnTextSent?.((sent) => api.promessaMeta(sent)); // promessa-equipe-v1
  fastify.get('/agent/monitor/snapshot', async (request, reply) => {
    if (!api.authorize(request.headers)) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try {
      reply.header('Cache-Control', 'no-store');
      return await api.snapshot(request.query || {});
    } catch (error) {
      console.error('[bot-monitor] snapshot failed:', error?.message || error);
      return reply.code(500).send({ error: 'Falha ao montar o retrato do robô.' });
    }
  });
  const route = (method, url, fn) => fastify[method](url, async (request, reply) => {
    if (!api.authorize(request.headers)) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try {
      reply.header('Cache-Control', 'no-store');
      return await fn(method === 'get' ? request.query || {} : request.body || {});
    } catch (error) {
      if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      console.error(`[bot-monitor] ${url} failed:`, error?.message || error);
      return reply.code(500).send({ error: 'Falha no monitor do robô.' });
    }
  });
  route('get', '/agent/monitor/conversation', api.conversation);
  route('get', '/agent/monitor/products', api.products);
  route('get', '/agent/monitor/commands', api.commands);
  route('post', '/agent/monitor/send', api.sendToCustomer);
  route('post', '/agent/monitor/handoffs/close', api.closeHandoffs);
  // agent-lock-v1: trava de emergência (destravar só com código mandado no WhatsApp dos admins)
  route('get', '/agent/monitor/lock', () => api.trava.estado());
  route('post', '/agent/monitor/lock', (b) => api.trava.travar(b));
  route('post', '/agent/monitor/unlock/request', () => api.trava.pedirCodigo());
  route('post', '/agent/monitor/unlock', (b) => api.trava.destravar(b));

  // bot-error-library-v1: biblioteca de erros (services/botErrorLibrary.cjs)
  const biblioteca = createBotErrorLibrary({ pool });
  api.biblioteca = biblioteca;
  route('get', '/agent/monitor/errors', biblioteca.listar);
  route('get', '/agent/monitor/errors/similar', biblioteca.parecidos);
  route('post', '/agent/monitor/errors', biblioteca.registrar);
  fastify.post('/agent/monitor/errors/:id', async (request, reply) => {
    if (!api.authorize(request.headers)) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try { return await biblioteca.atualizar(request.params?.id, request.body || {}); }
    catch (error) { return reply.code(error?.statusCode || 500).send({ error: error?.statusCode ? error.message : 'Falha na biblioteca de erros.' }); }
  });
  // erros do n8n (workflow de erros → /n8n-bot/error-alerts) entram sozinhos na biblioteca
  fastify.addHook('onResponse', async (request, reply) => {
    if (request.method !== 'POST' || reply.statusCode >= 300) return;
    const url = request.routeOptions?.url || request.routerPath || String(request.url || '').split('?')[0];
    if (url !== '/n8n-bot/error-alerts') return;
    const b = request.body || {};
    const workflow = clean(b.workflowName || 'Workflow', 120);
    const erro = clean(b.error || 'Erro sem mensagem', 300);
    biblioteca.registrar({
      chave: `n8n|${workflow.toLowerCase()}|${erro.toLowerCase().replace(/\d+/g, '#')}`,
      titulo: `${workflow}: ${erro}`.slice(0, 200), sintoma: erro, onde: `n8n · ${clean(b.node || 'nó não informado', 100)}`, origem: 'n8n', tags: 'n8n,erro-execucao',
    }).catch((e) => console.warn('[bot-error-library] n8n:', e?.message || e));
  });
  fastify.post('/agent/monitor/alert', async (request, reply) => {
    if (!api.authorize(request.headers)) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try {
      return await api.alert(request.body || {});
    } catch (error) {
      if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      console.error('[bot-monitor] alert failed:', error?.message || error);
      return reply.code(500).send({ error: 'Falha ao mandar o alerta.' });
    }
  });
  return api;
}

module.exports = { prometeuEquipe, AVISO_TELEGRAM_MARCA, AVISO_TELEGRAM_RESULTADO, parseAgentCommand, createBotMonitorApi, registerBotMonitorRoutes, summarizeConversations, findDuplicates, responseTimes, clampHours };
