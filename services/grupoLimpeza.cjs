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

const JANELA_H = 48;
const MAX_TENTATIVAS = 3;
const MAX_POR_RODADA = 15;
const RE_AVISO = /(?:Nova proposta|Proposta pronta para aprovar|Proposta em an[aá]lise)\s*#(\d{1,6})(?!\d)/gi;
const RE_RESPOSTA_SERVIDOR = /\b(?:Aprovada|Recusada)\s*#(\d{1,6})(?!\d)/g;
const RE_RESPOSTA_CLARA = /✅ Pronto: #(\d{1,6}) (?:aprovada|recusada)\b/;

const clean = (v, n = 160) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const uniq = (a) => [...new Set(a)];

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
      .catch((e) => { ready = null; throw e; });
    return ready;
  }

  /** Guarda uma mensagem do grupo para apagar depois. nums vazio = nada a fazer. Nunca lança. */
  async function registrar({ grupo, id, nums, tipo, fromMe = true, participant = null }) {
    try {
      const ns = uniq((nums || []).map(Number).filter((n) => Number.isInteger(n) && n > 0));
      const wid = clean(id);
      if (!ns.length || !wid || !/@g\.us$/.test(String(grupo || '')) || wid.startsWith('alerta-')) return false;
      await ensure();
      await pool.query(`INSERT IGNORE INTO agent_group_cleanup (group_jid, wa_message_id, from_me, participant, tipo, nums)
        VALUES (?, ?, ?, ?, ?, ?)`, [clean(grupo, 60), wid, fromMe ? 1 : 0, fromMe ? null : clean(participant, 120) || null, clean(tipo, 12), ns.join(',').slice(0, 400)]);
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
      WHERE estado = 'aguarda' AND tentativas < ? ORDER BY id LIMIT 500`, [MAX_TENTATIVAS]);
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

  return { ensure, registrar, limpar };
}

module.exports = { createGrupoLimpeza, numerosDoAviso, numeroDaRespostaClara, JANELA_H, MAX_TENTATIVAS };
