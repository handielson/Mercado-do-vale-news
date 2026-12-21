'use strict';
// status-agente-v1 (21/12/2026): o Status do WhatsApp sai pelo agente do servidor de casa
// (celular POCO no USB do CCE, WhatsApp Business vinculado ao número da loja), em vez do WAHA.
// Liga com STORY_WHATSAPP_VIA=agente no .env da API. Sem isso, tudo segue pelo WAHA como antes.
//
// Fluxo: a entrega do Story vira uma tarefa nesta fila e a API espera o resultado.
//   - agente posta e confere na tela "Meu status" → published (a entrega vira publicada)
//   - agente não conseguiu → failed (não repete, para não duplicar)
//   - ninguém pegou a tarefa a tempo → cancelada, nada foi postado → nova tentativa automática
const crypto = require('crypto');

const MARK = 'status-agente-v1';
const SCHEMA = `CREATE TABLE IF NOT EXISTS whatsapp_status_agent_jobs (
  id CHAR(36) NOT NULL PRIMARY KEY,
  media_type ENUM('image','video') NOT NULL,
  media_url TEXT NOT NULL,
  caption TEXT NULL,
  label VARCHAR(255) NULL,
  status ENUM('pending','claimed','published','failed','cancelled') NOT NULL DEFAULT 'pending',
  claimed_at DATETIME NULL,
  finished_at DATETIME NULL,
  note VARCHAR(500) NULL,
  print_ref VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_status_agent_jobs (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

function ativo(env = process.env) {
  return String(env.STORY_WHATSAPP_VIA || '').trim().toLowerCase() === 'agente';
}

function numero(valor, padrao, min, max) {
  const n = Number(valor);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
}

function erro(code, message) {
  return Object.assign(new Error(message), { code });
}

function createStatusAgent({ pool, env = process.env, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() }) {
  let schema = null;
  const garantir = () => (schema ||= pool.query(SCHEMA).catch((e) => { schema = null; throw e; }));
  const cfg = () => ({
    intervaloMs: numero(env.STATUS_AGENTE_INTERVALO_MS, 5000, 200, 60000),
    pegarMs: numero(env.STATUS_AGENTE_PEGAR_MS, 3 * 60000, 1000, 15 * 60000),
    // abaixo dos 20 min em que a entrega "processing" é dada como interrompida
    esperaMs: numero(env.STATUS_AGENTE_ESPERA_MS, 12 * 60000, 2000, 15 * 60000),
  });

  /** Coloca o Story na fila do agente e espera ele postar. Mesmo formato do envio pelo WAHA. */
  async function postarEsperando({ type, mediaUrl, caption = '', label = '' }) {
    if (!/^https:\/\//i.test(String(mediaUrl || ''))) throw erro('SOCIAL_STORY_MEDIA_UNAVAILABLE', 'A mídia do Status precisa ter URL HTTPS pública');
    await garantir();
    const { intervaloMs, pegarMs, esperaMs } = cfg();
    const id = crypto.randomUUID();
    await pool.query(
      'INSERT INTO whatsapp_status_agent_jobs (id,media_type,media_url,caption,label) VALUES (?,?,?,?,?)',
      [id, type === 'video' ? 'video' : 'image', String(mediaUrl), String(caption || ''), String(label || '').slice(0, 255)],
    );
    const inicio = now();
    for (;;) {
      await sleep(intervaloMs);
      const [rows] = await pool.query('SELECT status,note FROM whatsapp_status_agent_jobs WHERE id=?', [id]);
      const job = rows[0] || {};
      if (job.status === 'published') return { id, publicationId: id, status: 200, body: { id } };
      if (job.status === 'failed') {
        throw erro('STATUS_AGENTE_FALHOU', `Agente de Status: ${job.note || 'não confirmou a publicação'}. Não foi repetido para não duplicar; confira o celular.`);
      }
      const passou = now() - inicio;
      if (job.status === 'pending' && passou >= pegarMs) {
        const [r] = await pool.query("UPDATE whatsapp_status_agent_jobs SET status='cancelled',finished_at=NOW(),note='O agente não pegou a tarefa a tempo' WHERE id=? AND status='pending'", [id]);
        if (r.affectedRows) {
          // nada foi postado: pode tentar de novo (mesmo código do pré-envio indisponível)
          throw erro('WAHA_STATUS_PREFLIGHT_UNAVAILABLE', 'O agente de Status (celular do CCE) não respondeu; nada foi postado. Nova tentativa automática.');
        }
        continue;
      }
      if (passou >= esperaMs) {
        throw erro('STATUS_AGENTE_SEM_RESPOSTA', 'O agente de Status pegou o Story mas não respondeu a tempo. Não foi repetido para não duplicar; confira o celular.');
      }
    }
  }

  /** O agente pega a próxima tarefa. Tarefa pega há mais de 15 min sem resposta vira falha (não repete). */
  async function fila() {
    await garantir();
    await pool.query("UPDATE whatsapp_status_agent_jobs SET status='failed',finished_at=NOW(),note='Agente parou no meio; não repetido para não duplicar' WHERE status='claimed' AND claimed_at<DATE_SUB(NOW(),INTERVAL 15 MINUTE)");
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query("SELECT id,media_type,media_url,caption,label FROM whatsapp_status_agent_jobs WHERE status='pending' ORDER BY created_at ASC LIMIT 1 FOR UPDATE");
      if (!rows.length) { await conn.commit(); return { job: null }; }
      const j = rows[0];
      await conn.query("UPDATE whatsapp_status_agent_jobs SET status='claimed',claimed_at=NOW() WHERE id=?", [j.id]);
      await conn.commit();
      return { job: { id: j.id, tipo: j.media_type, url: j.media_url, legenda: j.caption || '', rotulo: j.label || '' } };
    } catch (e) {
      await conn.rollback().catch(() => {});
      throw e;
    } finally {
      conn.release();
    }
  }

  /** O agente devolve o resultado: { id, ok, nota, print }. */
  async function resultado(body = {}) {
    await garantir();
    const id = String(body.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw erro('BAD_REQUEST', 'id inválido');
    const ok = body.ok === true;
    const nota = String(body.nota || (ok ? 'Publicado e conferido em Meu status' : 'Não confirmou')).slice(0, 500);
    const print = body.print ? String(body.print).slice(0, 255) : null;
    const [r] = await pool.query(
      "UPDATE whatsapp_status_agent_jobs SET status=?,finished_at=NOW(),note=?,print_ref=? WHERE id=? AND status='claimed'",
      [ok ? 'published' : 'failed', nota, print, id],
    );
    return { atualizado: r.affectedRows === 1 };
  }

  function register(fastify) {
    const chave = (req) => {
      const certa = Buffer.from(String(env.MDV_MONITOR_KEY || ''));
      const veio = Buffer.from(String(req.headers['x-agent-key'] || ''));
      return certa.length > 0 && veio.length === certa.length && crypto.timingSafeEqual(veio, certa);
    };
    const agente = (fn) => async (req, reply) => {
      if (!chave(req)) return reply.code(401).send({ error: 'chave inválida' });
      try { return await fn(req); } catch (e) {
        return reply.code(e.code === 'BAD_REQUEST' ? 400 : 500).send({ error: String(e.message || e).slice(0, 300) });
      }
    };
    fastify.get('/agent/monitor/status-wpp/fila', agente(() => fila()));
    fastify.post('/agent/monitor/status-wpp/resultado', agente((req) => resultado(req.body || {})));
  }

  return { ativo: () => ativo(env), postarEsperando, fila, resultado, register };
}

/** Envio do Story pelo WhatsApp: agente quando STORY_WHATSAPP_VIA=agente, senão o envio antigo (WAHA). */
function escolherEnvio(agent, envioWaha, env = process.env) {
  return (args) => (ativo(env) ? agent.postarEsperando(args) : envioWaha(args));
}

const porPool = new WeakMap();
/** Uma fila por pool (o server.js chama em dois lugares: rotas e envio). */
function statusAgentDe(pool) {
  if (!porPool.has(pool)) porPool.set(pool, createStatusAgent({ pool }));
  return porPool.get(pool);
}

module.exports = { MARK, SCHEMA, ativo, createStatusAgent, escolherEnvio, statusAgentDe };
