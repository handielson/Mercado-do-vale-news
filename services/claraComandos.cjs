'use strict';

// clara-comandos-v1 (02/12/2026): 🗂️ Clara dos Comandos — lê o que os ADMINS do robô escrevem nos 4 grupos do MdV
// (🛒 Marketplaces, 📦 Estoque, 💬 Atendimento do robô, 🛠️ Sistema) e segue o pedido. Lista FECHADA de ações:
//   a) responder a um cliente pelo número do robô (texto entre aspas vai igual; "diga que..." vira frase curta);
//   b) aprovar/recusar proposta (mesma fila dos comandos "agentes aprovar/recusar");
//   c) pausar/reativar o robô para um cliente (rota /n8n-bot/client-control/block);
//   d) repassar pedido de correção/tarefa (fila "Pedidos do dono"; sobre o robô também vai para o Antônio Aplicador).
// Nada de dinheiro, estoque, senha ou publicação. Nunca manda a cliente sem ter certeza de quem é: na dúvida, pergunta.
// As mensagens chegam pelo relay da Evolution (services/evolutionWebhookRelay.cjs, onGroupEvent); o n8n não vê grupos.
// Tudo fica no histórico (clara_command_log) com mensagem original, interpretação, ação e resultado.

const MARK = 'clara-comandos-v1';
const PREFIX = '🗂️ *Clara dos Comandos*';
const SETORES = { atendimento: '💬 Atendimento do robô', sistema: '🛠️ Sistema', estoque: '📦 Estoque', marketplaces: '🛒 Marketplaces', kits: '🎁 Kits e Combos', precisa: '📥 Precisa de você', resultados: '📊 Resultados' }; // grupo-kits-v1; grupos-dois-v1
const HUMAN_SOURCES = ['whatsapp-manual-handoff', 'admin-whatsapp-relay', 'agente-servidor-aprovado', 'admin-catalog-share'];
const TZ = 'America/Recife';

const clean = (value, limit = 500) => String(value ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, limit);
const digits = (value) => String(value ?? '').replace(/\D/g, '');
const norm = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const hhmm = (sec) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(sec * 1000));
const last4 = (phone) => digits(phone).slice(-4);

// ---------- leitura do pedido (regras; a IA só entra quando as regras não bastam) ----------

const RE_OK = /^(ok|okay|oks|okk+)[\s!.]*$/u; // msg-ok-v1
const ACK = /^(ok|okay|blz|beleza|valeu|vlw|obrigad[oa]s?|obg|show|top|certo|entendi|sim|nao|isso|perfeito|massa|otimo|kk+|rs+|👍|✅|🙏|👏)[\s!.]*$/u;
const VERBO_RESPONDER = '(?:responda|responde|responder|diga|diz|dizer|fala|fale|falar|manda|mande|mandar|envia|envie|enviar|avisa|avise|avisar|informa|informe|informar|explica|explique|explicar)';
const RE_RESPONDER = new RegExp(`^(?:clara[,:!]?\\s*)?(?:por favor[,:]?\\s*)?${VERBO_RESPONDER}\\b`);
const RE_RECUSAR = /\b(recusa|recusar|recuso|recusad[oa]|reprova|reprovar|reprovo|reprovad[oa]|nao aprov\w*|nao autoriz\w*|nao pode (?:corrigir|aplicar)|descarta|descartar)\b/;
const RE_APROVAR = /\b(aprova|aprovar|aprovo|aprovad[oa]|pode corrigir|pode aplicar|pode seguir|autorizo|autorizad[oa])\b/;
const RE_PAUSAR = /\b(pausa|pausar|pause|para|parar|pare|desliga|desligar|desligue|silencia|bloqueia|bloquear|segura)\b[^.]{0,25}\b(robo|bot|ia)\b/;
const RE_REATIVAR = /\b(reativa|reativar|reative|ativa|ativar|ative|liga|ligar|ligue|volta|voltar|volte|libera|liberar|libere|solta|soltar|desbloqueia|desbloquear)\b[^.]{0,25}\b(robo|bot|ia)\b/;
const RE_PEDIDO = /\b(corrig\w*|corrij\w*|conserta\w*|conserte|arrum\w*|ajust\w*|errad[oa]s?|errou|erro|bug|cria|criar|crie|faz|faca|fazer|relatorio\w*|melhor\w*|muda|mudar|mude|troca|trocar|troque|adiciona\w*|coloca\w*|coloque|tira|tirar|tire|remove\w*|implementa\w*|verifica\w*|verifique|investiga\w*|precisa\w*|quero|queria)\b/;
const RE_SENSIVEL = /\b(preco|precos|valor|valores|desconto|pix|pagamento|reembolso|estorno|dinheiro|estoque|senha|token|chave|publica\w*|deploy)\b/;

function extrairAspas(texto) {
  const m = String(texto).match(/["“”]([^"“”]{2,1500})["“”]/);
  return m ? m[1].trim() : '';
}

// "Responda ao cliente, que toda venda..." → "toda venda..."; "responde a Raquel que ..." → nome Raquel
function extrairFala(texto) {
  let resto = String(texto).trim()
    .replace(/^clara[,:!]?\s*/i, '')
    .replace(/^por favor[,:]?\s*/i, '')
    .replace(new RegExp(`^${VERBO_RESPONDER}\\b`, 'i'), '')
    .trim();
  let nome = '';
  const alvo = resto.match(/^(?:a|à|ao|aos|as|às|pro|pra|para|p\/)\s+(?:o\s+|a\s+)?(cliente|ele|ela|moça|moço|rapaz|senhor|senhora|[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÀ-ú@]*)(?:\s*·?\s*\.{0,3}\s*\d{4}\b)?/u);
  if (alvo) {
    if (/^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/u.test(alvo[1]) && !/^(Cliente|Ele|Ela)$/i.test(alvo[1])) nome = alvo[1];
    resto = resto.slice(alvo[0].length).trim();
  }
  resto = resto.replace(/^[,:;\-–]+\s*/, '').replace(/^(?:dizendo|falando|avisando|informando)?\s*que\s+/i, '').replace(/^[,:;\-–]+\s*/, '').trim();
  return { fala: resto, nome };
}

function fraseEducada(fala) {
  const t = String(fala).trim().replace(/\s+/g, ' ').replace(/[\s,;:]+$/, '');
  if (!t) return '';
  const cap = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?]$/.test(cap) ? cap : `${cap}.`;
}

function numeroProposta(texto) {
  const n = norm(texto);
  const m = n.match(/#\s*(\d{1,4})\b/)
    || n.match(/\b(?:aprov\w*|recus\w*|reprov\w*|proposta|corrigir|aplicar)\s*#?(\d{1,4})\b/)
    || n.match(/^#?(\d{1,4})\s*[-:,.]?\s*(?:aprov|recus|reprov)/);
  return m ? Number(m[1]) : null;
}

/** Interpreta só o texto do admin. Devolve { acao, ... }; acao ∈ responder|aprovar|recusar|pausar|reativar|pedido|ignorar|desconhecido. */
// clara-opcao-v1 (10/12/2026, dono, Nº 1013: "#427 lâmina retrátil não reconhece"): resposta ao bloco "Escolha o atributo que falta"
// ("427 2", "#427 2 5", "#427 lâmina retrátil") vai para a mesma fila dos agentes (ação opcao), como no parseAgentCommand.
const RE_OPCAO_NUM = /^#?(\d{1,4})(?:\s+|\s*[-:,.]\s*)(?:(?:op[cç][aã]o|opc)\s*[:.]?\s*)?(\d{1,2}(?:(?:\s*[,;]\s*|\s+)\d{1,2}){0,3})\s*$/i;
const RE_OPCAO_TEXTO = /^#(\d{1,4})\s*[-:,.]?\s+(?!(?:aprov|recus|reprov|respond|diga|pausa|reativ))([^\d\s#][^\n]{0,59})$/i;
function opcaoDe(texto) {
  const t = String(texto || '').trim();
  const o = t.match(RE_OPCAO_NUM);
  if (o) return { acao: 'opcao', proposta: Number(o[1]), alvo: clean(`${o[1]} ${o[2].replace(/[,;]/g, ' ').replace(/\s+/g, ' ')}`, 60) };
  const x = t.match(RE_OPCAO_TEXTO);
  if (x) return { acao: 'opcao', proposta: Number(x[1]), alvo: clean(`${x[1]} =${x[2].trim()}`, 80) };
  return null;
}

function interpretar(textoOriginal) {
  const texto = clean(textoOriginal, 2000);
  const n = norm(texto);
  if (!n || ACK.test(n)) return { acao: 'ignorar' };
  const aspas = extrairAspas(texto);
  if (RE_RESPONDER.test(n) || (aspas && /\bcliente\b/.test(n))) {
    const { fala, nome } = extrairFala(texto);
    if (aspas) return { acao: 'responder', texto: aspas, exato: true, nome };
    return { acao: 'responder', texto: fala, exato: false, nome };
  }
  const op = opcaoDe(texto); // clara-opcao-v1
  if (op) return op;
  if (RE_RECUSAR.test(n)) return { acao: 'recusar', proposta: numeroProposta(texto), motivo: texto };
  if (RE_APROVAR.test(n)) return { acao: 'aprovar', proposta: numeroProposta(texto) };
  if (RE_REATIVAR.test(n)) return { acao: 'reativar' };
  if (RE_PAUSAR.test(n)) return { acao: 'pausar' };
  if (RE_PEDIDO.test(n)) return { acao: 'pedido' };
  return { acao: 'desconhecido' };
}

// ---------- de qual cliente ele está falando ----------

/** Pistas de cliente num texto: telefones completos, finais de 4 dígitos e nomes ("Raquel · 7426"). */
function pistas(texto) {
  const t = String(texto || '');
  const fones = new Set();
  const finais = new Set();
  const nomes = new Map(); // final → nome
  for (const m of t.matchAll(/(?:wa\.me\/|\+)?(?<!\d)(55\d{10,11}|\d{10,11})(?!\d)/g)) fones.add(m[1].startsWith('55') ? m[1] : `55${m[1]}`);
  for (const m of t.matchAll(/(?:·|\.{2,}|…|\bfinal\s*|\bterminad[oa] em\s*)\s*(\d{4})(?!\d)/gi)) finais.add(m[1]);
  // "Bruna · 7426", "Joana ...5382", "Joana (...5382)"
  for (const m of t.matchAll(/([A-Za-zÀ-ú@][\wÀ-ú@]*)\s*\(?\s*(?:·|\.{2,}|…)\s*(\d{4})(?!\d)/g)) {
    if (!/^(cliente|final|o|a|de|do|da)$/i.test(m[1])) nomes.set(m[2], m[1]);
  }
  for (const f of fones) finais.add(f.slice(-4));
  return { fones: [...fones], finais: [...finais], nomes };
}

const parecido = (contato, nome) => {
  const a = norm(contato).replace(/[^a-z0-9@ ]/g, '');
  const b = norm(nome).replace(/[^a-z0-9@ ]/g, '');
  if (!a || !b || b.length < 3) return false;
  const primeiro = b.split(' ').find((w) => w.length >= 3) || b;
  return a.includes(primeiro) || primeiro.includes(a.split(' ')[0]);
};

/**
 * Acha o cliente com certeza ou diz por que não deu.
 * recentes: [{remote_jid, phone, contact_name}] das últimas 72 h (só conversas privadas).
 */
function acharCliente({ textoAdmin = '', nomeAdmin = '', contexto = '', recentes = [] }) {
  const doAdmin = pistas(textoAdmin);
  // final solto ("o 5382") só vale se bater com um cliente recente
  const soltos = [...String(textoAdmin).matchAll(/(?<![\d#])(\d{4})(?![\d])/g)].map((m) => m[1])
    .filter((f) => recentes.some((c) => last4(c.phone || c.remote_jid) === f));
  const finaisAdmin = [...new Set([...doAdmin.finais, ...soltos])];
  const usarAdmin = doAdmin.fones.length || finaisAdmin.length || nomeAdmin;
  const p = usarAdmin ? { fones: doAdmin.fones, finais: finaisAdmin, nomes: doAdmin.nomes } : pistas(contexto);
  const nomeDica = usarAdmin ? nomeAdmin : '';

  let candidatos = [];
  if (p.fones.length) {
    const tails = p.fones.map((f) => f.slice(-8));
    candidatos = recentes.filter((c) => tails.includes(digits(c.phone || c.remote_jid).slice(-8)));
    if (!candidatos.length && p.fones.length === 1) {
      const f = p.fones[0];
      return { ok: true, cliente: { remote_jid: `${f}@s.whatsapp.net`, phone: f, contact_name: p.nomes.get(f.slice(-4)) || '' }, fonte: 'telefone', doDono: Boolean(usarAdmin) };
    }
  } else if (p.finais.length) {
    if (p.finais.length > 1) return { ok: false, motivo: 'varios', finais: p.finais };
    candidatos = recentes.filter((c) => last4(c.phone || c.remote_jid) === p.finais[0]);
  } else if (nomeDica) {
    // só o nome: se o aviso tem finais, o nome escolhe entre eles (não sai procurando outra pessoa com o mesmo nome)
    const doAviso = pistas(contexto).finais;
    const base = doAviso.length ? recentes.filter((c) => doAviso.includes(last4(c.phone || c.remote_jid))) : recentes;
    candidatos = base.filter((c) => parecido(c.contact_name, nomeDica));
  } else {
    return { ok: false, motivo: 'sem_pista' };
  }
  const unicos = [...new Map(candidatos.map((c) => [c.remote_jid, c])).values()];
  if (unicos.length > 1) {
    const nome = nomeDica || (p.finais.length === 1 ? p.nomes.get(p.finais[0]) : '');
    const filtrados = nome ? unicos.filter((c) => parecido(c.contact_name, nome)) : [];
    if (filtrados.length === 1) return { ok: true, cliente: filtrados[0], fonte: 'final+nome', doDono: Boolean(usarAdmin) };
    return { ok: false, motivo: 'varios', candidatos: unicos.slice(0, 5) };
  }
  if (!unicos.length) return { ok: false, motivo: 'nao_achei', finais: p.finais };
  return { ok: true, cliente: unicos[0], fonte: p.fones.length ? 'telefone' : 'final', doDono: Boolean(usarAdmin) };
}

// clara-explica-v1 (02/12/2026, pedido do dono: "traga o porque"): toda resposta diz o que ela entendeu (com as palavras
// dele), de onde tirou o número/cliente, um resumo de 1 linha da proposta e o efeito da ação.
const citar = (texto) => `'${clean(String(texto).replace(/\s+/g, ' '), 90)}'`;

/** Motivo da recusa só se o dono escreveu um (tira o verbo e o número; nunca inventa). */
function motivoDaRecusa(texto) {
  const sem = String(texto || '').trim()
    .replace(/^agentes?\s+/i, '')
    .replace(/^#?\d{1,4}\s*[-:,.]?\s*/i, '')
    .replace(/^(?:clara[,:]?\s*)?(?:n[ãa]o\s+)?(?:recus\w*|reprov\w*|aprov\w*|descart\w*|autoriz\w*|pode\s+(?:corrigir|aplicar))\b\s*/i, '')
    .replace(/^(?:a\s+|essa\s+|esta\s+|proposta\s+)*#?\d{0,4}\b/i, '')
    .replace(/^[\s,.:;\-–]+/, '')
    .replace(/^(?:porque|pq|motivo:?)\s*/i, '');
  return (sem.match(/[a-zà-ú]/gi) || []).length >= 3 ? clean(sem, 200) : '';
}

/** Resumo de 1 linha da proposta #n a partir do aviso do grupo ("Nova proposta #142: Robô errou com X · 5169: ..."). */
function resumoProposta(aviso, n) {
  if (!aviso) return '';
  const linha = String(aviso).split('\n').find((l) => new RegExp(`#${n}(?!\\d)`).test(l)) || '';
  if (!linha) return '';
  const agente = (linha.match(/\*([^*]+)\*/) || [])[1] || '';
  let resto = linha.slice(linha.search(new RegExp(`#${n}(?!\\d)`)) + String(n).length + 1).replace(/^[\s:·–-]+/, '');
  resto = resto.replace(/^Rob[ôo] errou com\s+/i, '').replace(/\s*·\s*(\d{4})\b/, ' ·$1').replace(/\s+/g, ' ');
  const quem = agente ? agente.split(/\s+/)[0] : '';
  return clean(`#${n}${quem ? ` · ${quem}` : ''} · ${resto}`, 200);
}

function propostaDoContexto(contexto) {
  const nums = [...new Set([...String(contexto || '').matchAll(/#(\d{1,4})\b/g)].map((m) => Number(m[1])))];
  return nums.length === 1 ? nums[0] : null;
}

// ---------- IA (opcional): frase educada e classificação do que as regras não entenderam ----------

function createClaraAi({ apiKey = process.env.CLARA_OPENAI_API_KEY || '', model = process.env.CLARA_AI_MODEL || 'gpt-4.1-mini', fetchImpl = globalThis.fetch, logger = console } = {}) {
  const ligada = Boolean(apiKey && typeof fetchImpl === 'function');
  async function chat(system, user) {
    if (!ligada) return null;
    try {
      const res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, temperature: 0, max_tokens: 300, response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`OpenAI ${res.status}`);
      const body = await res.json();
      return JSON.parse(body?.choices?.[0]?.message?.content || 'null');
    } catch (error) {
      logger.warn?.('[clara] IA indisponível:', String(error?.message || error).slice(0, 120));
      return null;
    }
  }
  return {
    ligada,
    // Só reescreve o que o dono disse: sem número, link, promessa ou informação nova.
    async frase(fala) {
      const out = await chat(
        'Você escreve mensagens de WhatsApp de uma loja de celulares para um cliente. Reescreva a instrução do dono como UMA ou duas frases curtas e educadas em português do Brasil, falando direto com o cliente. NÃO acrescente nenhuma informação, número, prazo, preço, link, promessa ou saudação longa que o dono não disse. Responda em JSON: {"texto": "..."}',
        String(fala).slice(0, 600));
      const texto = clean(out?.texto, 600);
      if (!texto) return null;
      const numerosDono = new Set(digits(fala) ? String(fala).match(/\d+/g) : []);
      const numerosIa = String(texto).match(/\d+/g) || [];
      if (numerosIa.some((x) => !numerosDono.has(x)) || /https?:|www\./i.test(texto) || texto.length > Math.max(200, fala.length * 2 + 80)) return null;
      return texto;
    },
    async classificar(texto, contexto) {
      const out = await chat(
        'Você recebe a mensagem do dono de uma loja num grupo interno de WhatsApp e o último aviso do grupo. Diga qual ação ele quer, escolhendo SÓ uma: "responder" (mandar mensagem ao cliente), "aprovar" ou "recusar" (proposta de correção), "pausar" ou "reativar" (robô para um cliente), "pedido" (correção ou tarefa para a equipe de desenvolvimento), "conversa" (não é pedido). Se for responder, dê em "texto" o que ele quer dizer ao cliente, sem inventar nada. JSON: {"acao": "...", "texto": "..."}',
        `Mensagem do dono: ${String(texto).slice(0, 800)}\n\nÚltimo aviso do grupo: ${String(contexto || '(nenhum)').slice(0, 1500)}`);
      const acao = String(out?.acao || '');
      if (!['responder', 'aprovar', 'recusar', 'pausar', 'reativar', 'pedido', 'conversa'].includes(acao)) return null;
      return { acao, texto: clean(out?.texto, 600) };
    },
  };
}

// ---------- webhook da Evolution ----------

const textoDaMensagem = (m = {}) => String(
  m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || '',
).trim();

function contextInfoDe(data = {}) {
  if (data.contextInfo) return data.contextInfo;
  for (const value of Object.values(data.message || {})) if (value && typeof value === 'object' && value.contextInfo) return value.contextInfo;
  return null;
}

/** Normaliza o evento da Evolution para o que a Clara usa. Devolve null se não for mensagem de grupo. */
function lerEvento(body = {}) {
  const event = String(body?.event || '').toLowerCase().replace(/_/g, '.');
  if (event !== 'messages.upsert') return null;
  const data = Array.isArray(body.data) ? body.data[0] : (Array.isArray(body.data?.messages) ? body.data.messages[0] : body.data);
  const key = data?.key || {};
  const grupo = String(key.remoteJid || '');
  if (!grupo.endsWith('@g.us')) return null;
  const ctx = contextInfoDe(data);
  const citado = ctx?.quotedMessage ? { id: clean(ctx.stanzaId, 160), texto: textoDaMensagem(ctx.quotedMessage) } : null;
  const autores = [key.participantAlt, key.participantPn, key.senderPn, key.participant, data.participant]
    .map((v) => String(v || '')).filter(Boolean);
  const ts = Number(data.messageTimestamp?.low ?? data.messageTimestamp);
  return {
    grupo, id: clean(key.id, 160), fromMe: key.fromMe === true, texto: textoDaMensagem(data.message || {}),
    participante: clean(key.participant || data.participant, 120), // grupo-limpeza-v1: para apagar o comando do dono depois
    audio: Boolean(data.message?.audioMessage), autores, pushName: clean(data.pushName, 80), citado,
    at: Number.isFinite(ts) && ts > 0 ? ts : null,
  };
}

// ---------- núcleo ----------

// email-gcode-v1: o aviso do e-mail traz "✉️ E-mail <uid>"; a resposta citando esse aviso vira resposta do e-mail.
const RE_REF_EMAIL = /✉️ E-mail (\d{1,10})\b/u;
const MAX_RESPOSTA_EMAIL = 3500;
const ASSUNTO_PADRAO_GCODE = 'G-Code 3D';
const RE_EMAIL_VALIDO = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
/** email-gcode-novo-v1: "Enviar para x@y.com" (1ª linha) + "Assunto: ..." (opcional) + texto. null = não é pedido de e-mail novo. */
function emailNovoGcode(textoOriginal) {
  const linhas = String(textoOriginal || '').replace(/\r/g, '').split('\n');
  const m = /^\s*enviar\s+(?:(?:um\s+)?e-?mail\s+)?para\s*:?\s*(\S+)\s*$/i.exec(linhas[0] || '');
  if (!m) return null;
  const para = m[1].replace(/^<|>$/g, '').replace(/^mailto:/i, '').toLowerCase();
  if (!RE_EMAIL_VALIDO.test(para)) return { erro: `✋ "${m[1].slice(0, 80)}" não parece um e-mail.\nMande assim:\nEnviar para cliente@exemplo.com\nAssunto: (opcional)\ntexto do e-mail` };
  let resto = linhas.slice(1);
  let assunto = ASSUNTO_PADRAO_GCODE;
  const ia = resto.findIndex((l) => l.trim());
  const ma = ia >= 0 ? /^\s*assunto\s*:\s*(.+)$/i.exec(resto[ia]) : null;
  if (ma) { assunto = ma[1].trim().slice(0, 200); resto = resto.slice(ia + 1); }
  const texto = resto.join('\n').trim();
  if (!texto) return { erro: '✋ Faltou o texto do e-mail.\nMande assim:\nEnviar para cliente@exemplo.com\nAssunto: (opcional)\ntexto do e-mail' };
  if (texto.length > MAX_RESPOSTA_EMAIL) return { erro: `✋ Texto grande demais para o WhatsApp (${texto.length} letras).\nO limite é ${MAX_RESPOSTA_EMAIL}.` };
  return { para, assunto, texto };
}
function refEmailGcode(texto) { const m = RE_REF_EMAIL.exec(String(texto || '')); return m ? Number(m[1]) : null; }

function createClara({ store, sendGroup, sendCustomer, recordTeamReply, setClientBlocked, enqueueAgentCommand, findAdmin,
  isLocked = async () => false, ai = createClaraAi({ apiKey: '' }), mode = () => process.env.CLARA_MODO || 'ligada', now = () => Date.now(), logger = console } = {}) {
  const envios = [];
  const nowSec = () => Math.floor(now() / 1000);

  async function responderGrupo(grupo, texto) {
    try { await sendGroup(grupo, `${PREFIX}\n${texto}`); return true; } catch (error) { logger.warn?.('[clara] grupo:', error?.message || error); return false; }
  }

  async function quemEscreveu(ev) {
    for (const autor of ev.autores) {
      const admin = await findAdmin(autor);
      if (admin) return admin;
    }
    return null;
  }

  async function contextoDe(ev) {
    if (ev.citado?.texto) {
      const salvo = ev.citado.id ? await store.findGroupMessage(ev.grupo, ev.citado.id) : null;
      return { texto: ev.citado.texto, at: salvo?.at ?? null, origem: 'citado' };
    }
    const ultimo = await store.lastNotice(ev.grupo, nowSec() - 6 * 3600);
    return ultimo ? { texto: ultimo.text, at: ultimo.at, origem: 'ultimo_aviso' } : { texto: '', at: null, origem: 'nenhum' };
  }

  function nomeCurto(c) {
    const nome = clean(c.contact_name, 40);
    return `${nome ? `${nome} ` : ''}(...${last4(c.phone || c.remote_jid)})`;
  }

  // texto-curto-v1 (03/12): uma ideia por linha; blocos separados por linha em branco.
  const junta = (...partes) => partes.flat(Infinity).filter((p) => p !== null && p !== undefined && p !== false).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const deOndeCliente = (achado, ctx) => (achado.doDono ? 'do que você escreveu' : ctx.origem === 'citado' ? 'do aviso que você respondeu'
    : ctx.origem === 'pergunta' ? 'da sua resposta à minha pergunta' : 'do último aviso do grupo');

  async function executarResponder({ ev, interp, ctx, setor, admin }) {
    const recentes = await store.recentClients(nowSec() - 72 * 3600);
    const achado = acharCliente({ textoAdmin: ev.texto, nomeAdmin: interp.nome, contexto: ctx.texto, recentes });
    if (!achado.ok) {
      const lista = achado.candidatos?.length ? `• Achei: ${achado.candidatos.map(nomeCurto).join(', ')}`
        : achado.finais?.length > 1 ? `• O aviso fala de mais de um: ${achado.finais.map((f) => `...${f}`).join(', ')}` : null;
      return { acao: 'perguntar', pendente: { acao: 'responder', texto: interp.texto, exato: interp.exato },
        resposta: junta('❓ De qual cliente você está falando?', lista, '', 'Responda com o final do número (ex.: "5382").', 'Aí eu mando.') };
    }
    const cliente = achado.cliente;
    const porque = [`Porque você escreveu ${citar(ev.texto)}.`, `• Cliente: ${deOndeCliente(achado, ctx)}.`, interp.exato ? '• Texto entre aspas: vai igual.' : null];
    if (!interp.texto) return { acao: 'perguntar', resposta: junta(`❓ O que você quer que eu diga a ${nomeCurto(cliente)}?`, 'Escreva entre aspas.') };
    // já houve resposta humana depois do aviso? então não manda
    const ref = ctx.at || (await store.lastInboundAt(cliente.remote_jid)) || nowSec() - 3600;
    const humano = await store.lastHumanReplyAfter(cliente.remote_jid, ref);
    if (humano) return { acao: 'responder', resultado: 'ja_respondido', cliente: cliente.remote_jid,
      resposta: junta(`⏭️ Não mandei para ${nomeCurto(cliente)}.`, `Já foi respondido às ${hhmm(humano.at)}, depois do aviso.`, '', porque) };
    let texto = interp.texto;
    if (!interp.exato) texto = (await ai.frase(interp.texto)) || fraseEducada(interp.texto);
    if (await isLocked()) return { acao: 'responder', resultado: 'travado', resposta: junta('🔒 A trava de emergência dos agentes está ligada.', 'Não mandei nada ao cliente.') };
    const agora = now();
    while (envios.length && agora - envios[0] > 3600e3) envios.shift();
    if (envios.length >= 30) return { acao: 'responder', resultado: 'limite', resposta: junta('⚠️ Já mandei 30 mensagens a clientes nesta hora.', 'Responda direto pelo WhatsApp da loja.') };
    const efeito = ['🔧 Efeito:', '• Sai pelo número do robô e conta como resposta da equipe.', '• O robô fica 2 h sem falar com esse cliente.'];
    if (mode() === 'ensaio') return { acao: 'responder', resultado: 'ensaio', cliente: cliente.remote_jid, texto,
      resposta: junta(`🧪 (ensaio) Eu responderia a ${nomeCurto(cliente)}:`, `"${texto}"`, '', porque, '', efeito) };
    const envio = await sendCustomer(cliente, texto);
    if (!envio?.ok) return { acao: 'responder', resultado: 'falhou', cliente: cliente.remote_jid, resposta: junta(`⚠️ Não consegui mandar a ${nomeCurto(cliente)}.`, 'O WhatsApp do robô não aceitou o envio.', '➡️ Responda pelo WhatsApp da loja.') };
    envios.push(agora);
    await recordTeamReply(cliente, texto, envio.waMessageId, admin).catch((e) => logger.warn?.('[clara] registro:', e?.message || e));
    return { acao: 'responder', resultado: 'enviado', cliente: cliente.remote_jid, texto,
      resposta: junta(`✅ Respondi a ${nomeCurto(cliente)}:`, `"${texto}"`, '', porque, '', efeito) };
  }

  async function executar(ev, interp, ctx, setor, admin) {
    switch (interp.acao) {
      case 'responder': return executarResponder({ ev, interp, ctx, setor, admin });
      case 'aprovar':
      case 'recusar': {
        const n = interp.proposta || propostaDoContexto(ctx.texto);
        if (!n) return { acao: 'perguntar', pendente: { acao: interp.acao }, resposta: junta(`❓ Qual proposta você quer ${interp.acao}?`, `Mande o número (ex.: "${interp.acao} 138").`) };
        // clara-sucesso-v1 (03/12): o dono achava que "retorna sem sucesso". Sucesso claro na 1ª linha; nada de linha que
        // soe como erro ("não achei", "sem motivo"); falha de verdade começa com ⚠️ + motivo + o que fazer.
        const feita = interp.acao === 'aprovar' ? 'aprovada' : 'recusada';
        const outroNum = propostaDoContexto(ctx.texto);
        const aviso = ctx.texto && new RegExp(`#${n}(?!\\d)`).test(ctx.texto) ? ctx.texto : (await store.findProposalNotice?.(n))?.text || '';
        const resumo = resumoProposta(aviso, n);
        const motivo = interp.acao === 'recusar' ? motivoDaRecusa(interp.motivo || ev.texto) : '';
        const corpo = [
          `📝 Você escreveu: "${clean(String(ev.texto).replace(/\s+/g, ' '), 90)}"`,
          interp.proposta && outroNum && outroNum !== n ? `📎 A mensagem citada era da #${outroNum}; valeu a #${n} que você escreveu.` : null,
          !interp.proposta ? `📎 O número veio ${ctx.origem === 'citado' ? 'do aviso que você respondeu' : 'do último aviso do grupo'}.` : null,
          resumo ? `📌 ${resumo}` : null,
          motivo ? `💬 Motivo: "${motivo}"` : null,
          interp.acao === 'aprovar'
            ? ['➡️ O servidor de casa aplica a correção no robô em até 1 minuto.', '➡️ Ele avisa aqui quando terminar.']
            : '➡️ A correção não vai para o robô.',
        ];
        const falha = (porque, fazer) => junta(`⚠️ Não consegui ${interp.acao} a #${n}.`, porque, `➡️ ${fazer}`);
        if (await isLocked()) return { acao: interp.acao, resultado: 'travado', proposta: n,
          resposta: falha('A trava de emergência dos agentes está ligada.', 'Destrave no painel e mande de novo.') };
        if (mode() === 'ensaio') return { acao: interp.acao, resultado: 'ensaio', proposta: n, motivo, resposta: junta(`🧪 (ensaio) A #${n} seria ${feita}.`, '', corpo) };
        try {
          await enqueueAgentCommand({ action: interp.acao, target: clean(`${n}${motivo ? ` ${motivo}` : ''}`, 300) }, admin);
        } catch (error) {
          return { acao: interp.acao, resultado: 'falhou', proposta: n,
            resposta: falha(`Motivo: ${clean(error?.message || error, 160)}`, 'Mande de novo daqui a pouco ou use o painel (aba Aprovar).') };
        }
        return { acao: interp.acao, resultado: 'na_fila', proposta: n, motivo, resposta: junta(`✅ Pronto: #${n} ${feita}.`, '', corpo) };
      }
      case 'opcao': { // clara-opcao-v1
        const n = interp.proposta;
        const valor = interp.alvo.replace(/^\d+\s*/, '');
        if (await isLocked()) return { acao: 'opcao', resultado: 'travado', proposta: n, resposta: junta(`⚠️ Não consegui mandar o atributo da #${n}.`, 'A trava de emergência dos agentes está ligada.', '➡️ Destrave no painel e mande de novo.') };
        if (mode() === 'ensaio') return { acao: 'opcao', resultado: 'ensaio', proposta: n, resposta: `🧪 (ensaio) A #${n} receberia: ${valor}` };
        try { await enqueueAgentCommand({ action: 'opcao', target: interp.alvo }, admin); }
        catch (error) { return { acao: 'opcao', resultado: 'falhou', proposta: n, resposta: junta(`⚠️ Não consegui mandar o atributo da #${n}.`, `Motivo: ${clean(error?.message || error, 160)}`, '➡️ Mande de novo daqui a pouco.') }; }
        return { acao: 'opcao', resultado: 'na_fila', proposta: n, resposta: junta(`✅ Recebi o atributo da #${n}: ${valor.startsWith('=') ? `"${valor.slice(1)}"` : `opção ${valor}`}.`,
          '➡️ O servidor de casa coloca no anúncio e confere em até 1 minuto.', '➡️ Ele avisa aqui o resultado.') };
      }
      case 'pausar':
      case 'reativar': {
        const recentes = await store.recentClients(nowSec() - 72 * 3600);
        const achado = acharCliente({ textoAdmin: ev.texto, contexto: ctx.texto, recentes });
        if (!achado.ok) return { acao: 'perguntar', pendente: { acao: interp.acao }, resposta: junta(`❓ Para qual cliente eu ${interp.acao === 'pausar' ? 'pauso' : 'reativo'} o robô?`, 'Mande o final do número.') };
        const porque = [`Porque você escreveu ${citar(ev.texto)}.`, `• Cliente: ${deOndeCliente(achado, ctx)}.`];
        const efeito = interp.acao === 'pausar' ? ['🔧 Pausado:', '• o robô não responde esse cliente;', '• volta quando você mandar reativar.'] : ['🔧 Reativado:', '• o robô volta a responder esse cliente.'];
        if (mode() === 'ensaio') return { acao: interp.acao, resultado: 'ensaio', cliente: achado.cliente.remote_jid,
          resposta: junta(`🧪 (ensaio) Eu ${interp.acao === 'pausar' ? 'pausaria' : 'reativaria'} o robô para ${nomeCurto(achado.cliente)}.`, porque, '', efeito) };
        const ok = await setClientBlocked(achado.cliente, interp.acao === 'pausar', admin);
        if (!ok) return { acao: interp.acao, resultado: 'falhou', resposta: junta(`⚠️ Não consegui ${interp.acao} o robô para ${nomeCurto(achado.cliente)}.`, 'A rota de controle do robô não respondeu.', '➡️ Tente pelo painel.') };
        return { acao: interp.acao, resultado: 'feito', cliente: achado.cliente.remote_jid,
          resposta: junta(`${interp.acao === 'pausar' ? '⏸️ Pausei' : '▶️ Reativei'} o robô para ${nomeCurto(achado.cliente)}.`, porque, '', efeito) };
      }
      case 'pedido': {
        const paraAntonio = setor === 'atendimento' || /\b(robo|bot)\b/.test(norm(`${ev.texto} ${ctx.texto}`));
        const sensivel = RE_SENSIVEL.test(norm(ev.texto));
        const id = await store.createRequest({ setor, texto: ev.texto, contexto: ctx.texto, grupo: ev.grupo, admin: admin?.phone, paraAntonio, sensivel, waMessageId: ev.id });
        return { acao: 'pedido', resultado: 'registrado', pedido: id,
          resposta: junta(`📝 Anotei o pedido #${id}.`, `Porque você escreveu ${citar(ev.texto)}.`,
            ctx.texto ? `• Sobre: ${ctx.origem === 'citado' ? 'o aviso que você respondeu' : 'o último aviso do grupo'}.` : null,
            `• Setor: ${SETORES[setor] || setor}.`, '• Fila: "Pedidos do dono" no painel, status *novo*.',
            paraAntonio ? '• Também vai como proposta para o Antônio Aplicador.' : null,
            '', '🔧 Quem faz: o coordenador e os agentes de desenvolvimento.', '• Eu não mexo em código.',
            sensivel ? ['', '⚠️ Mexe em dinheiro, estoque, senha ou publicação.', '• Só com você aprovando no painel.'] : null) };
      }
      default:
        return { acao: 'perguntar', resposta: junta('❓ Não entendi o que fazer.', 'Posso:', '• responder ao cliente (texto entre aspas);',
          '• aprovar ou recusar a proposta;', '• pausar ou reativar o robô para um cliente;', '• anotar um pedido de correção.', 'Qual?') };
    }
  }

  async function processar(ev, setor) {
    if (!ev.texto && !ev.audio) return { ignorado: 'sem_texto' };
    const admin = await quemEscreveu(ev);
    if (!admin) return { ignorado: 'nao_admin' };
    if (!(await store.claim(ev.id, ev.grupo))) return { ignorado: 'repetido' };
    if (ev.audio && !ev.texto) {
      await store.finish(ev.id, { admin: admin.phone, original: '[áudio]', interpretacao: { acao: 'audio' }, acao: 'perguntar', resultado: 'audio', resposta: 'áudio' });
      await responderGrupo(ev.grupo, '🎧 Ainda não ouço áudio.\nMe mande o pedido em texto, por favor.');
      return { acao: 'audio' };
    }
    const ctx = await contextoDe(ev);
    let interp = interpretar(ev.texto);
    // msg-ok-v1: "ok" citando um aviso do robô apaga o aviso (e o "ok") do grupo
    if (interp.acao === 'ignorar' && ev.citado?.id && RE_OK.test(norm(ev.texto)) && typeof store.apagarPorOk === 'function') {
      let r = null; try { r = await store.apagarPorOk({ grupo: ev.grupo, citadoId: ev.citado.id, okId: ev.id, participant: ev.participante }); } catch (e) { logger.warn?.('[clara] ok:', e?.message || e); }
      await store.finish(ev.id, { admin: admin.phone, original: ev.texto, citado: ev.citado.texto, interpretacao: { acao: 'ok' }, acao: 'ignorar', resultado: r?.ok ? 'apagou' : `ok_${r?.motivo || 'falhou'}` });
      return { acao: 'ok', apagadas: r?.apagadas || 0 };
    }
    // resposta a uma pergunta minha ("o 5382", "#138")?
    const pendente = await store.pendingQuestion(ev.grupo, nowSec() - 15 * 60);
    if (pendente && ['desconhecido', 'ignorar'].includes(interp.acao) && /\d{3,4}|#\d|[A-ZÁÉÍÓÚ]/u.test(ev.texto)) {
      const p = pendente.pendente || {};
      const nomeResp = (ev.texto.match(/[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÀ-ú@]{2,}/u) || [''])[0];
      interp = { ...p, proposta: p.acao === 'aprovar' || p.acao === 'recusar' ? numeroProposta(`#${digits(ev.texto)}`) : undefined, nome: nomeResp };
      await store.clearPending(pendente.id);
      const ctxPend = { texto: pendente.contexto || ctx.texto, at: pendente.contexto_at ?? ctx.at, origem: 'pergunta' };
      const r = await executar(ev, interp, ctxPend, setor, admin);
      return fechar(ev, admin, interp, ctxPend, r);
    }
    if (interp.acao === 'ignorar') { await store.finish(ev.id, { admin: admin.phone, original: ev.texto, interpretacao: interp, acao: 'ignorar', resultado: 'conversa' }); return { acao: 'ignorar' }; }
    let via = 'regras';
    if (interp.acao === 'desconhecido' && ai.ligada) {
      const c = await ai.classificar(ev.texto, ctx.texto);
      if (c?.acao === 'conversa') { await store.finish(ev.id, { admin: admin.phone, original: ev.texto, interpretacao: { acao: 'conversa', via: 'ia' }, acao: 'ignorar', resultado: 'conversa' }); return { acao: 'ignorar' }; }
      if (c) { via = 'ia'; interp = c.acao === 'responder' ? { acao: 'responder', texto: c.texto, exato: false, nome: '' } : c.acao === 'aprovar' || c.acao === 'recusar' ? { acao: c.acao, proposta: numeroProposta(ev.texto), motivo: ev.texto } : { acao: c.acao }; }
    }
    if (interp.acao === 'desconhecido' && ev.texto.length >= 25) interp = { acao: 'pedido' }; // fora da lista e longo: vira pedido
    const r = await executar(ev, interp, ctx, setor, admin);
    return fechar(ev, admin, { ...interp, via }, ctx, r);
  }

  async function fechar(ev, admin, interp, ctx, r) {
    const enviado = await responderGrupo(ev.grupo, r.resposta);
    await store.finish(ev.id, { admin: admin.phone, original: ev.texto, citado: ctx.texto, interpretacao: interp, acao: r.acao,
      resultado: r.resultado || (r.acao === 'perguntar' ? 'pergunta' : ''), resposta: r.resposta, cliente: r.cliente, textoCliente: r.texto,
      pendente: r.pendente || null, contextoAt: ctx.at, grupoAvisado: enviado,
      proposta: r.proposta || null, grupo: ev.grupo, participante: ev.participante || null }); // grupo-limpeza-v1
    return r;
  }

  // email-gcode-v1 (dono, 10/12 23:37): "eu ou a pessoa que vou adicionar la no grupo, receba o email completo no whatsapp,
  // e que eu ou ela possa responder esse email por lá". No grupo 📧 Email GCode:
  // - responder CITANDO o aviso do e-mail ("✉️ E-mail <n>") = resposta do e-mail (o painel envia pelo iCloud e confirma no grupo);
  // - qualquer membro do grupo pode responder (o dono escolhe quem entra); "ok" citando apaga o aviso, como nos outros grupos;
  // - o resto do grupo é conversa: a Clara não interpreta comandos aqui.
  async function emailGcode(ev) {
    if (!ev.texto) return { ignorado: 'sem_texto' };
    const ref = ev.citado ? refEmailGcode(ev.citado.texto) : null;
    const novo = ref ? null : emailNovoGcode(ev.texto); // email-gcode-novo-v1: "Enviar para x@y.com" + texto
    if (novo) return emailNovo(ev, novo);
    if (!ref) return { ignorado: 'conversa_gcode' };
    if (!(await store.claim(ev.id, ev.grupo))) return { ignorado: 'repetido' };
    const quem = digits(ev.autores?.find((a) => /@(s\.whatsapp\.net|c\.us)$/.test(a)) || ev.participante).slice(0, 32) || null;
    if (RE_OK.test(norm(ev.texto)) && typeof store.apagarPorOk === 'function') {
      let r = null; try { r = await store.apagarPorOk({ grupo: ev.grupo, citadoId: ev.citado.id, okId: ev.id, participant: ev.participante }); } catch (e) { logger.warn?.('[clara] ok:', e?.message || e); }
      await store.finish(ev.id, { admin: quem, original: ev.texto, citado: ev.citado.texto, interpretacao: { acao: 'ok' }, acao: 'ignorar', resultado: r?.ok ? 'apagou' : 'ok' });
      return { acao: 'ok' };
    }
    const texto = String(ev.texto).trim();
    if (texto.length > MAX_RESPOSTA_EMAIL) {
      await responderGrupo(ev.grupo, `✋ Resposta grande demais para o WhatsApp (${texto.length} letras).\nO limite é ${MAX_RESPOSTA_EMAIL}.\nResponda pelo e-mail ou mande mais curta.`);
      await store.finish(ev.id, { admin: quem, original: texto.slice(0, 500), interpretacao: { acao: 'email-resp' }, acao: 'perguntar', resultado: 'grande' });
      return { acao: 'email-grande' };
    }
    const alvo = JSON.stringify({ uid: ref, texto, quem: ev.pushName || null, msg: ev.id });
    await enqueueAgentCommand({ action: 'email-resp', target: alvo }, { phone: quem });
    const resposta = `📤 Enviando sua resposta do e-mail ${ref}…\nO servidor envia em até 1 minuto e confirma aqui.`;
    await responderGrupo(ev.grupo, resposta);
    await store.finish(ev.id, { admin: quem, original: texto.slice(0, 2000), citado: ev.citado.texto, interpretacao: { acao: 'email-resp', uid: ref }, acao: 'email-resp', resultado: 'na_fila', resposta });
    return { acao: 'email-resp', uid: ref };
  }

  // email-gcode-novo-v1 (dono, 10/12 23:52): "e se um de nós quiser enviar algum email ... Enviar para xxx@xxx ... e assim enviar
  // um email com a assinatura e da caixa de email da gcode".
  async function emailNovo(ev, novo) {
    if (!(await store.claim(ev.id, ev.grupo))) return { ignorado: 'repetido' };
    const quem = digits(ev.autores?.find((a) => /@(s\.whatsapp\.net|c\.us)$/.test(a)) || ev.participante).slice(0, 32) || null;
    if (novo.erro) {
      await responderGrupo(ev.grupo, novo.erro);
      await store.finish(ev.id, { admin: quem, original: String(ev.texto).slice(0, 500), interpretacao: { acao: 'email-novo' }, acao: 'perguntar', resultado: 'formato' });
      return { acao: 'email-novo-erro' };
    }
    await enqueueAgentCommand({ action: 'email-novo', target: JSON.stringify({ para: novo.para, assunto: novo.assunto, texto: novo.texto, quem: ev.pushName || null, msg: ev.id }) }, { phone: quem });
    const resposta = `📤 Enviando e-mail para ${novo.para}…\nAssunto: ${novo.assunto}\nO servidor envia em até 1 minuto e confirma aqui.`;
    await responderGrupo(ev.grupo, resposta);
    await store.finish(ev.id, { admin: quem, original: String(ev.texto).slice(0, 2000), interpretacao: { acao: 'email-novo', para: novo.para }, acao: 'email-novo', resultado: 'na_fila', resposta });
    return { acao: 'email-novo', para: novo.para };
  }

  /** Entrada pelo relay da Evolution (já sem n8n). Nunca lança. */
  async function handleWebhook(body) {
    try {
      if (mode() === 'desligada') return { ignorado: 'desligada' };
      const ev = lerEvento(body);
      if (!ev || !ev.id) return { ignorado: 'nao_grupo' };
      const grupos = await store.groups();
      const setor = grupos.get(ev.grupo);
      if (!setor) return { ignorado: 'grupo_fora' };
      if (ev.fromMe) {
        // aviso do próprio robô: só guarda como contexto (as respostas da Clara não contam como aviso)
        if (ev.texto && !ev.texto.startsWith(PREFIX) && /\*[^*\n]{2,60}\*/.test(ev.texto)) await store.saveGroupMessage({ grupo: ev.grupo, id: ev.id, texto: ev.texto, at: ev.at || nowSec() });
        return { ignorado: 'robo' };
      }
      if (setor === 'gcode') return await emailGcode(ev); // email-gcode-v1
      return await processar(ev, setor);
    } catch (error) {
      logger.error?.('[clara] falhou:', String(error?.message || error).slice(0, 200));
      return { erro: true };
    }
  }

  return { handleWebhook, processar };
}

/** clara-lida-v1: a resposta "❓ Não entendi o que fazer" (e o comando que a gerou) sai do grupo depois que o dono lê. */
const RE_NAO_ENTENDI = /❓ Não entendi o que fazer/;
module.exports = { emailNovoGcode, refEmailGcode, MAX_RESPOSTA_EMAIL, RE_OK, RE_NAO_ENTENDI, MARK, PREFIX, SETORES, HUMAN_SOURCES, motivoDaRecusa, resumoProposta, interpretar, pistas, acharCliente, propostaDoContexto, extrairFala, fraseEducada, numeroProposta, lerEvento, createClara, createClaraAi, norm };
