'use strict';

// grupo-limpeza-v1 (08/12/2026): pedido do dono — "podemos apagar as mensagens respondidas no grupo, para não encher".
// Quando uma proposta é decidida (aprovada ou recusada de vez), some do grupo:
//   • o aviso da proposta e o divisor que veio logo depois;
//   • o comando do dono no grupo ("aprovar #210") e a resposta da Clara ("✅ Pronto: #210 aprovada");
//   • a resposta do servidor ("Resposta do comando … Aprovada #210").
// Aviso de sistema (API fora, manutenção…) NÃO entra: não tem "resposta" e fica como registro.
// Aviso com várias propostas só sai quando TODAS foram decididas. O WhatsApp só apaga para todos até ~2 dias:
// passou de JANELA_H, a linha fica como "expirada" e a mensagem fica no grupo.
// Apagar mensagem de outra pessoa (o comando do dono) exige o número do robô como administrador do grupo;
// se o WhatsApp recusar, fica o erro na linha e tenta de novo até MAX_TENTATIVAS.
// Quem chama: o painel do servidor de casa (Alice), com a lista das propostas decididas nas últimas JANELA_H horas.
//
// grupo-fim-do-dia-v1 (09/12/2026, dono: "os que não dependem de aprovação apague no fim do dia e mande um resumo do dia,
// esse não apaga, todos os dias em todos os grupos"):
//   • todo envio do robô a um grupo dos agentes passa por sendWithDivisor (marketplaceSalesGroup) e é registrado aqui
//     (registrarEnvio): com "#N" de proposta = tipo 'aviso' (sai quando decidida); sem proposta = tipo 'dia' (sai no fim do dia);
//   • às 23:50 de Recife (fimDoDia): apaga os 'dia' das últimas 24 h de cada grupo e manda o 📋 Resumo do dia, que NÃO é registrado (fica);
//   • o resumo da Rosa e o próprio resumo do dia nunca são registrados.

const JANELA_H = 48;
const MAX_TENTATIVAS = 3;
const MAX_POR_RODADA = 15;
const RE_AVISO = /(?:Nova proposta|Proposta pronta para aprovar|Proposta em an[aá]lise)\s*#(\d{1,6})(?!\d)/gi;
const RE_RESPOSTA_SERVIDOR = /\b(?:Aprovada|Recusada)\s*#(\d{1,6})(?!\d)/g;
const RE_RESPOSTA_CLARA = /✅ Pronto: #(\d{1,6}) (?:aprovada|recusada)\b/;

// grupo-resultado-fica-v1 (09/12/2026, dono: "quando aprovar ou recusar, deve excluir as 2 mensagem e deixar somente a com os links dos anuncios"):
// o resultado com o link do anúncio publicado (🔗 ... mercadolivre/shopee) não é registrado: fica no grupo (nem o fim do dia apaga).
const RE_RESULTADO_FICA = /🔗[^\n]*https:\/\/(?:[\w-]+\.)*(?:mercadolivre\.com\.br|mercadolibre\.com|shopee\.com\.br)\//u;
const RE_RESUMO = /^\s*(?:📋\s*\*Resumo do dia|\S*\s*\*Rosa do Resumo\*)/u;
const HORA_FIM_DIA = { h: 23, m: 50 }; // Recife
const MAX_FIM_DIA = 300;
const clean = (v, n = 160) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const uniq = (a) => [...new Set(a)];
/** Cabeçalho do agente ("🛒 *Marta dos Marketplaces*" → "🛒 Marta dos Marketplaces") e o assunto (1ª linha depois dele). Pura. */
function agenteETitulo(texto) {
  const ls = String(texto ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const m = /^(\S+\s+)?\*([^*\n]{2,60})\*/u.exec(ls[0] || '');
  const agente = m ? clean(`${m[1] || ''}${m[2]}`, 60) : 'Outros';
  const resto = m ? ls.slice(1) : ls;
  const titulo = clean((resto[0] || ls[0] || '').replace(/\*/g, ''), 120);
  return { agente, titulo };
}
/** Assunto sem números/valores, para agrupar no resumo ("Venda nova #123 R$ 45,00" → "Venda nova"). Pura. */
const assunto = (t) => clean(String(t ?? '').replace(/#\d+|R\$\s*[\d.,]+|\b\d[\d.,:/x-]*\b|\(.*?\)/g, ' ').replace(/[·:–—-]\s*$/, '').replace(/\s+/g, ' '), 60) || 'aviso';
const diaRecife = (ms) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit' }).format(new Date(ms));
const horaRecife = (ms) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return { dia: `${p.year}-${p.month}-${p.day}`, h: Number(p.hour) % 24, m: Number(p.minute) }; };
/**
 * Texto do resumo do dia de um grupo, com uma ideia por linha. linhas: [{tipo, estado, nums, agente, titulo}]. Pura.
 */
function resumoDoDia({ nomeGrupo, dia, linhas }) {
  const ls = (linhas || []).filter((l) => l.tipo === 'dia' || l.tipo === 'aviso');
  const porAgente = new Map();
  for (const l of ls) {
    const a = l.agente || 'Outros';
    if (!porAgente.has(a)) porAgente.set(a, new Map());
    const k = assunto(l.titulo);
    porAgente.get(a).set(k, (porAgente.get(a).get(k) || 0) + 1);
  }
  const props = new Map(); // número → decidida?
  for (const l of ls.filter((x) => x.tipo === 'aviso')) for (const n of String(l.nums || '').split(',').map(Number).filter((x) => x > 0)) {
    props.set(n, (props.get(n) || false) || l.estado === 'apagada');
  }
  const out = [`📋 *Resumo do dia ${dia}*`, clean(nomeGrupo, 80), ''];
  if (!ls.length) out.push('Nenhum aviso hoje.');
  else {
    out.push('*Avisos do dia*');
    for (const [a, assuntos] of [...porAgente].sort((x, y) => sum(y[1]) - sum(x[1]))) {
      out.push(`• ${a}: ${sum(assuntos)}`);
      for (const [k, n] of [...assuntos].sort((x, y) => y[1] - x[1]).slice(0, 4)) out.push(`   – ${k}: ${n}`);
    }
  }
  if (props.size) {
    const pend = [...props].filter(([, d]) => !d).map(([n]) => n).sort((x, y) => x - y);
    out.push('', '*Propostas*', `✅ Resolvidas: ${props.size - pend.length}`, `⏳ Esperando você: ${pend.length}`);
    if (pend.length) out.push(pend.slice(0, 20).map((n) => `#${n}`).join(', '));
  }
  out.push('', 'Os avisos do dia foram apagados.', 'Este resumo fica.');
  return out.join('\n');
}
function sum(m) { let t = 0; for (const v of m.values()) t += v; return t; }

/** Números das propostas que um aviso enviado ao grupo carrega ("Nova proposta #210", "Proposta pronta para aprovar #211"…). */
function numerosDoAviso(texto) {
  const t = String(texto ?? '');
  const nums = [...t.matchAll(RE_AVISO)].map((m) => Number(m[1]));
  // resposta do comando que o servidor manda ("Resposta do comando (hh:mm)\n\n✅\nAprovada #210: …")
  if (/Resposta do comando/i.test(t)) nums.push(...[...t.matchAll(RE_RESPOSTA_SERVIDOR)].map((m) => Number(m[1])));
  return uniq(nums.filter((n) => Number.isInteger(n) && n > 0));
}
/** Número da proposta na resposta de sucesso da Clara ("✅ Pronto: #210 aprovada."). Falha (⚠️) não entra: o dono precisa ver. */
function numeroDaRespostaClara(texto) {
  const m = RE_RESPOSTA_CLARA.exec(String(texto ?? ''));
  return m ? Number(m[1]) : null;
}

function createGrupoLimpeza({ pool, fetchImpl = globalThis.fetch, evolution = {}, now = () => Date.now(), logger = console } = {}) {
  const evo = {
    url: String(evolution.url ?? process.env.EVOLUTION_SERVER_URL ?? '').replace(/\/+$/, ''),
    key: evolution.key ?? process.env.EVOLUTION_API_KEY ?? '',
    instance: evolution.instance ?? process.env.N8N_BOT_EVOLUTION_INSTANCE_NAME ?? '',
  };
  let ready = null;
  function ensure() {
    if (!ready) ready = pool.query(`CREATE TABLE IF NOT EXISTS agent_group_cleanup (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, group_jid VARCHAR(60) NOT NULL, wa_message_id VARCHAR(160) NOT NULL,
      from_me TINYINT(1) NOT NULL DEFAULT 1, participant VARCHAR(120) NULL, tipo VARCHAR(12) NOT NULL, nums VARCHAR(400) NOT NULL,
      tentativas TINYINT UNSIGNED NOT NULL DEFAULT 0, erro VARCHAR(200) NULL, estado VARCHAR(10) NOT NULL DEFAULT 'aguarda',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, apagada_em TIMESTAMP NULL,
      UNIQUE KEY uniq_agc_msg (wa_message_id), KEY idx_agc_estado (estado, created_at)) DEFAULT CHARSET=utf8mb4`)
      .then(async () => { // grupo-fim-do-dia-v1: agente e assunto para o resumo (MySQL 8 não tem ADD COLUMN IF NOT EXISTS)
        for (const sql of ['ALTER TABLE agent_group_cleanup ADD COLUMN agente VARCHAR(60) NULL', 'ALTER TABLE agent_group_cleanup ADD COLUMN titulo VARCHAR(160) NULL']) {
          try { await pool.query(sql); } catch (e) { if (!/Duplicate column/i.test(String(e?.message))) throw e; }
        }
        await pool.query(`CREATE TABLE IF NOT EXISTS agent_group_daily (dia CHAR(10) NOT NULL, group_jid VARCHAR(60) NOT NULL, apagadas INT NOT NULL DEFAULT 0,
          falhas INT NOT NULL DEFAULT 0, resumo_ok TINYINT(1) NOT NULL DEFAULT 0, erro VARCHAR(200) NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (dia, group_jid)) DEFAULT CHARSET=utf8mb4`);
      })
      .catch((e) => { ready = null; throw e; });
    return ready;
  }

  /** Guarda uma mensagem do grupo para apagar depois. nums vazio = nada a fazer. Nunca lança. */
  async function registrar({ grupo, id, nums, tipo, fromMe = true, participant = null, agente = null, titulo = null }) {
    try {
      const ns = uniq((nums || []).map(Number).filter((n) => Number.isInteger(n) && n > 0));
      const wid = clean(id);
      if ((!ns.length && tipo !== 'dia' && tipo !== 'lido') || !wid || !/@g\.us$/.test(String(grupo || '')) || wid.startsWith('alerta-')) return false;
      await ensure();
      await pool.query(`INSERT IGNORE INTO agent_group_cleanup (group_jid, wa_message_id, from_me, participant, tipo, nums, agente, titulo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [clean(grupo, 60), wid, fromMe ? 1 : 0, fromMe ? null : clean(participant, 120) || null, clean(tipo, 12), ns.join(',').slice(0, 400),
        agente ? clean(agente, 60) : null, titulo ? clean(titulo, 160) : null]);
      return true;
    } catch (e) { logger.warn?.('[grupo-limpeza] registrar:', e?.message || e); return false; }
  }

  async function apagarNoWhatsApp(l) {
    const corpo = { id: l.wa_message_id, remoteJid: l.group_jid, fromMe: !!Number(l.from_me), ...(l.participant ? { participant: l.participant } : {}) };
    const r = await fetchImpl(`${evo.url}/chat/deleteMessageForEveryone/${encodeURIComponent(evo.instance)}`, {
      method: 'DELETE', headers: { apikey: evo.key, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(15000),
    });
    if (r.ok) return null;
    let txt = ''; try { txt = JSON.stringify(await r.json()); } catch {}
    return `Evolution ${r.status}${txt ? ` ${txt}` : ''}`.slice(0, 200);
  }

  /** decididas: números das propostas já decididas (o painel manda). Apaga o que só fala delas. */
  async function limpar({ decididas = [] } = {}) {
    if (!Array.isArray(decididas)) throw Object.assign(new Error('decididas deve ser uma lista de números.'), { statusCode: 400 });
    const feitas = new Set(decididas.slice(0, 2000).map(Number).filter((n) => Number.isInteger(n) && n > 0));
    if (!evo.url || !evo.key || !evo.instance || typeof fetchImpl !== 'function') throw Object.assign(new Error('Evolution não configurada.'), { statusCode: 503 });
    await ensure();
    await pool.query(`UPDATE agent_group_cleanup SET estado = 'expirada' WHERE estado = 'aguarda' AND created_at < NOW() - INTERVAL ${JANELA_H} HOUR`);
    if (!feitas.size) return { ok: true, apagadas: 0, falhas: 0, aguardando: null };
    const [linhas] = await pool.query(`SELECT id, group_jid, wa_message_id, from_me, participant, tipo, nums, tentativas FROM agent_group_cleanup
      WHERE estado = 'aguarda' AND tipo <> 'dia' AND tentativas < ? ORDER BY id LIMIT 500`, [MAX_TENTATIVAS]);
    const prontas = (linhas || []).filter((l) => String(l.nums).split(',').map(Number).every((n) => feitas.has(n))).slice(0, MAX_POR_RODADA);
    let apagadas = 0, falhas = 0;
    const erros = [];
    for (const l of prontas) {
      let erro;
      try { erro = await apagarNoWhatsApp(l); } catch (e) { erro = clean(e?.message || e, 200); }
      if (!erro) {
        apagadas++;
        await pool.query("UPDATE agent_group_cleanup SET estado = 'apagada', apagada_em = CURRENT_TIMESTAMP, erro = NULL WHERE id = ?", [l.id]);
      } else {
        falhas++;
        // "item-not-found": já não existe no WhatsApp (alguém apagou à mão) — não insiste
        const sumiu = /item-not-found/i.test(erro);
        // MySQL aplica o SET da esquerda para a direita: no "estado", tentativas já é o valor novo
        await pool.query(`UPDATE agent_group_cleanup SET tentativas = tentativas + 1, erro = ?,
          estado = CASE WHEN ? THEN 'sumiu' WHEN tentativas >= ? THEN 'falhou' ELSE 'aguarda' END WHERE id = ?`, [erro, sumiu ? 1 : 0, MAX_TENTATIVAS, l.id]);
        if (erros.length < 3) erros.push({ tipo: l.tipo, nums: String(l.nums), erro });
      }
    }
    const [[c]] = await pool.query("SELECT COUNT(*) AS n FROM agent_group_cleanup WHERE estado = 'aguarda'");
    return { ok: true, apagadas, falhas, aguardando: Number(c?.n || 0), ...(erros.length ? { erros } : {}) };
  }

  /** grupo-resolvido-v1 (09/12/2026, dono: "se saiu preciso que apague a mensagem, para não confundir"): o painel avisa que o assunto
   *  de um aviso de falha se resolveu (o kit saiu, o anúncio publicou) e sai do grupo o aviso que falava dele (e o divisor logo depois).
   *  `contem`: trechos da 1ª linha do aviso (ex.: "kit 10 de CTT473B"); só avisos sem proposta (tipo 'dia'), ainda no grupo, até 48 h. */
  async function resolver({ contem = [] } = {}) {
    const trechos = (Array.isArray(contem) ? contem : [contem]).map((x) => clean(x, 120)).filter((x) => x.length >= 6).slice(0, 20);
    if (!trechos.length) return { ok: true, apagadas: 0 };
    if (!evo.url || !evo.key || !evo.instance || typeof fetchImpl !== 'function') throw Object.assign(new Error('Evolution não configurada.'), { statusCode: 503 });
    await ensure();
    const [linhas] = await pool.query(`SELECT id, group_jid, wa_message_id, from_me, participant, tipo, titulo FROM agent_group_cleanup
      WHERE estado = 'aguarda' AND tipo = 'dia' AND created_at > NOW() - INTERVAL ${JANELA_H} HOUR AND (${trechos.map(() => 'titulo LIKE ?').join(' OR ')}) ORDER BY id LIMIT 30`,
      trechos.map((t) => `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`));
    let apagadas = 0; const erros = [];
    for (const l of linhas || []) {
      const [[div]] = await pool.query("SELECT id, group_jid, wa_message_id, from_me, participant FROM agent_group_cleanup WHERE id = ? AND group_jid = ? AND titulo = '—' AND estado = 'aguarda'", [Number(l.id) + 1, l.group_jid]);
      for (const x of [l, div].filter(Boolean)) {
        let erro; try { erro = await apagarNoWhatsApp(x); } catch (e) { erro = clean(e?.message || e, 200); }
        if (!erro || /item-not-found/i.test(erro)) { apagadas++; await pool.query("UPDATE agent_group_cleanup SET estado = 'apagada', apagada_em = CURRENT_TIMESTAMP, erro = NULL WHERE id = ?", [x.id]); }
        else if (erros.length < 3) erros.push(erro);
      }
    }
    return { ok: true, apagadas, ...(erros.length ? { erros } : {}) };
  }

  /** clara-lida-v1 (10/12/2026, dono: "❓ Não entendi o que fazer… apague essas mensagens depois que eu ler"): o que foi registrado
   *  como 'lido' (a pergunta da Clara e o comando do dono que ela não entendeu) sai do grupo depois de `minutos` (dá tempo de ler). */
  async function apagarLidas({ minutos = 15 } = {}) {
    if (!evo.url || !evo.key || !evo.instance || typeof fetchImpl !== 'function') return { ok: false, apagadas: 0 };
    await ensure();
    const m = Math.max(1, Math.min(Number(minutos) || 15, 24 * 60));
    const [linhas] = await pool.query(`SELECT id, group_jid, wa_message_id, from_me, participant FROM agent_group_cleanup
      WHERE estado = 'aguarda' AND tipo = 'lido' AND tentativas < ? AND created_at < NOW() - INTERVAL ${m} MINUTE ORDER BY id LIMIT ${MAX_POR_RODADA}`, [MAX_TENTATIVAS]);
    let apagadas = 0;
    for (const l of linhas || []) {
      let erro; try { erro = await apagarNoWhatsApp(l); } catch (e) { erro = clean(e?.message || e, 200); }
      if (!erro || /item-not-found/i.test(erro)) { apagadas++; await pool.query("UPDATE agent_group_cleanup SET estado = 'apagada', apagada_em = CURRENT_TIMESTAMP, erro = NULL WHERE id = ?", [l.id]); }
      else await pool.query("UPDATE agent_group_cleanup SET tentativas = tentativas + 1, erro = ?, estado = CASE WHEN tentativas >= ? THEN 'falhou' ELSE 'aguarda' END WHERE id = ?", [erro, MAX_TENTATIVAS, l.id]);
    }
    return { ok: true, apagadas };
  }

  /** msg-ok-v1 (10/12/2026, dono: "essas mensagens eu quero que apague quando eu responder ok na mensagem"): o dono responde "ok"
   *  citando um aviso do robô → sai o aviso, o divisor dele e o "ok". Proposta com #N (tipo aviso) não sai: ainda espera decisão. */
  async function apagarPorOk({ grupo, citadoId, okId, participant = null } = {}) {
    if (!evo.url || !evo.key || !evo.instance || typeof fetchImpl !== 'function') return { ok: false, apagadas: 0, motivo: 'sem_evolution' };
    const g = clean(grupo, 60); const cid = clean(citadoId);
    if (!cid || !/@g\.us$/.test(g)) return { ok: false, apagadas: 0, motivo: 'sem_citado' };
    await ensure();
    const [r] = await pool.query(`SELECT id, group_jid, wa_message_id, from_me, participant, tipo FROM agent_group_cleanup
      WHERE group_jid = ? AND wa_message_id = ? AND estado = 'aguarda' LIMIT 1`, [g, cid]);
    const aviso = r?.[0];
    if (!aviso) return { ok: false, apagadas: 0, motivo: 'nao_registrado' };
    if (!['dia', 'lido'].includes(aviso.tipo)) return { ok: false, apagadas: 0, motivo: 'proposta' };
    const [d] = await pool.query(`SELECT id, group_jid, wa_message_id, from_me, participant FROM agent_group_cleanup
      WHERE group_jid = ? AND id > ? AND id <= ? AND titulo = '—' AND estado = 'aguarda' ORDER BY id LIMIT 1`, [g, aviso.id, Number(aviso.id) + 3]);
    const linhas = [aviso, ...(d?.[0] ? [d[0]] : [])];
    let apagadas = 0;
    for (const l of linhas) {
      let erro; try { erro = await apagarNoWhatsApp(l); } catch (e) { erro = clean(e?.message || e, 200); }
      if (!erro || /item-not-found/i.test(erro)) { apagadas++; await pool.query("UPDATE agent_group_cleanup SET estado = 'apagada', apagada_em = CURRENT_TIMESTAMP, erro = NULL WHERE id = ?", [l.id]); }
      else await pool.query('UPDATE agent_group_cleanup SET tentativas = tentativas + 1, erro = ? WHERE id = ?', [erro, l.id]);
    }
    if (okId && apagadas) {
      let erro; try { erro = await apagarNoWhatsApp({ wa_message_id: clean(okId), group_jid: g, from_me: 0, participant: clean(participant, 120) || null }); } catch (e) { erro = clean(e?.message || e, 200); }
      if (!erro) apagadas++;
    }
    return { ok: apagadas > 0, apagadas };
  }

  /** grupo-fim-do-dia-v1: todo envio do robô a um grupo dos agentes (aviso + divisor). Nunca lança. */
  async function registrarEnvio({ grupo, id, texto, divisorId = null }) {
    try {
      if (RE_RESUMO.test(String(texto ?? ''))) return false; // resumo do dia e resumo da Rosa ficam
      const nums = numerosDoAviso(texto);
      if (!nums.length && RE_RESULTADO_FICA.test(String(texto ?? ''))) return false; // grupo-resultado-fica-v1
      const { agente, titulo } = agenteETitulo(texto);
      const tipo = nums.length ? 'aviso' : 'dia';
      const ok = await registrar({ grupo, id, nums, tipo, agente, titulo });
      if (divisorId) await registrar({ grupo, id: divisorId, nums, tipo: nums.length ? 'divisor' : 'dia', agente, titulo: '—' });
      return ok;
    } catch (e) { logger.warn?.('[grupo-fim-do-dia] registrar envio:', e?.message || e); return false; }
  }

  /**
   * grupo-fim-do-dia-v1: para cada grupo {jid, nome}: apaga os avisos do dia que não dependem de aprovação e manda o resumo (que fica).
   * simular=true: só devolve os textos e quantas sairiam. sendGroup(jid, texto) manda o resumo sem registrar.
   */
  async function fimDoDia({ grupos = [], sendGroup, simular = false, forcar = false, pausaMs = 400 } = {}) {
    await ensure();
    const { dia } = horaRecife(now());
    const out = [];
    for (const g of grupos) {
      const jid = String(g.jid || '');
      if (!/@g\.us$/.test(jid)) continue;
      if (!simular && !forcar) {
        const [[ja]] = await pool.query('SELECT resumo_ok FROM agent_group_daily WHERE dia = ? AND group_jid = ?', [dia, jid]);
        if (ja && Number(ja.resumo_ok)) { out.push({ grupo: g.nome, pulado: 'já feito hoje' }); continue; }
      }
      const [linhas] = await pool.query(`SELECT id, group_jid, wa_message_id, from_me, participant, tipo, nums, estado, agente, titulo FROM agent_group_cleanup
        WHERE group_jid = ? AND created_at >= NOW() - INTERVAL 24 HOUR ORDER BY id`, [jid]);
      const apagar = (linhas || []).filter((l) => l.tipo === 'dia' && l.estado === 'aguarda').slice(0, MAX_FIM_DIA);
      const texto = resumoDoDia({ nomeGrupo: g.nome || jid, dia: diaRecife(now()), linhas: linhas || [] });
      if (simular) { out.push({ grupo: g.nome, apagaria: apagar.length, resumo: texto }); continue; }
      let apagadas = 0, falhas = 0, erro = null;
      for (const l of apagar) {
        let e;
        try { e = await apagarNoWhatsApp(l); } catch (x) { e = clean(x?.message || x, 200); }
        if (!e) { apagadas++; await pool.query("UPDATE agent_group_cleanup SET estado = 'apagada', apagada_em = CURRENT_TIMESTAMP, erro = NULL WHERE id = ?", [l.id]); }
        else {
          falhas++; erro = erro || e;
          await pool.query("UPDATE agent_group_cleanup SET tentativas = tentativas + 1, erro = ?, estado = ? WHERE id = ?", [e, /item-not-found/i.test(e) ? 'sumiu' : 'falhou', l.id]);
        }
        if (pausaMs > 0) await new Promise((r) => setTimeout(r, pausaMs));
      }
      let resumoOk = 0;
      try { await sendGroup(jid, texto); resumoOk = 1; } catch (x) { erro = erro || clean(`resumo: ${x?.message || x}`, 200); }
      await pool.query(`INSERT INTO agent_group_daily (dia, group_jid, apagadas, falhas, resumo_ok, erro) VALUES (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE apagadas = apagadas + VALUES(apagadas), falhas = VALUES(falhas), resumo_ok = GREATEST(resumo_ok, VALUES(resumo_ok)), erro = VALUES(erro)`,
      [dia, jid, apagadas, falhas, resumoOk, erro]);
      out.push({ grupo: g.nome, apagadas, falhas, resumo: !!resumoOk, ...(erro ? { erro } : {}) });
    }
    return { ok: true, dia, grupos: out };
  }
  /** É hora do fim do dia (23:50 de Recife em diante)? */
  const horaDoFimDoDia = () => { const t = horaRecife(now()); return t.h > HORA_FIM_DIA.h || (t.h === HORA_FIM_DIA.h && t.m >= HORA_FIM_DIA.m); };

  return { ensure, registrar, limpar, resolver, registrarEnvio, fimDoDia, horaDoFimDoDia, apagarLidas, apagarPorOk };
}

module.exports = { RE_RESULTADO_FICA, createGrupoLimpeza, numerosDoAviso, numeroDaRespostaClara, JANELA_H, MAX_TENTATIVAS, resumoDoDia, agenteETitulo, assunto, horaRecife, RE_RESUMO };
