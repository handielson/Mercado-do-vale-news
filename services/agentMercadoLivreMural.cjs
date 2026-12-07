'use strict';

// agent-ml-mural-v1 (07/12/2026): mural do Mercado Livre no escritório dos agentes (painel 1.37.0). Pedido do dono.
// GET /agent/monitor/ml/mural (mesma chave do monitor, x-agent-key; token da conta principal de mercado_livre_settings).
// - conta: reputação (cor do termômetro e nível), MercadoLíder, % de reclamações, atrasos e cancelamentos, vendas concluídas
//   no período que o ML informa (/users/{id} → seller_reputation).
// - anúncios: ativos, pausados, fechados, em revisão (moderação), a corrigir (pausado com waiting_for_patch) e sem estoque
//   (pausado com out_of_stock), só a contagem (/users/{id}/items/search?...&limit=0).
// - perguntas: quantas sem resposta e a data da mais antiga (/questions/search?seller_id&status=UNANSWERED). Nunca o texto.
// Regras:
// - Só GET. Nada é publicado nem alterado no ML.
// - Cache de 10 min. Por quê: o painel pede a cada atualização da tela; não martelar o ML.
// - Parte que falha vira {ok:false, erro:'sem dado agora', status} sem derrubar as outras. Por quê: o mural mostra o que tiver.
// - Sem dado de cliente: do /users só sai a reputação; da pergunta só a data. O apelido/e-mail/telefone da conta também não saem.

const CACHE_MURAL_MS = 10 * 60e3;
const SEM_DADO = 'sem dado agora';
const CORES = { red: 'vermelho', orange: 'laranja', yellow: 'amarelo', light_green: 'verde-claro', green: 'verde' };
const LIDER = { platinum: 'MercadoLíder Platinum', gold: 'MercadoLíder Gold', silver: 'MercadoLíder', };
// contagens dos anúncios (chave da resposta → filtros do items/search)
const CONTAGENS = [
  ['ativos', { status: 'active' }],
  ['pausados', { status: 'paused' }],
  ['fechados', { status: 'closed' }],
  ['emRevisao', { status: 'under_review' }],
  ['aCorrigir', { status: 'paused', sub_status: 'waiting_for_patch' }],
  ['semEstoque', { status: 'paused', sub_status: 'out_of_stock' }],
];

const pct = (rate) => { const n = Number(rate); return Number.isFinite(n) ? Math.round(n * 10000) / 100 : null; };
const inteiro = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n) : null; };
const periodo = (v) => (typeof v === 'string' && /^[\w ]{1,30}$/.test(v) ? v : null);
const statusDe = (e) => Number(e?.remoteStatus || e?.statusCode) || 0;
const semDado = (e) => ({ ok: false, erro: SEM_DADO, ...(statusDe(e) ? { status: statusDe(e) } : {}), ...(e?.motivo ? { motivo: e.motivo } : {}) });

/** "5_green" → { nivel: 5, cor: 'verde' }. */
function corDoNivel(levelId) {
  const m = /^([1-5])_([a-z_]+)$/.exec(String(levelId || ''));
  if (!m || !CORES[m[2]]) return { nivel: null, cor: null };
  return { nivel: Number(m[1]), cor: CORES[m[2]] };
}

function createMuralMl({ pool, request, now = () => Date.now() } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error('agent-ml-mural: falta pool');
  if (typeof request !== 'function') throw new Error('agent-ml-mural: falta request do ML');
  let cache = null;
  let emCurso = null;

  async function seller() {
    const [rows] = await pool.query('SELECT user_id FROM mercado_livre_settings WHERE id = 1 LIMIT 1');
    const id = String(rows?.[0]?.user_id || '');
    if (!/^\d+$/.test(id)) throw Object.assign(new Error('sem conta'), { motivo: 'Conecte a conta principal do Mercado Livre.' });
    return id;
  }
  const get = (resource) => request(resource, { method: 'GET' });

  async function conta(id) {
    const u = await get(`/users/${id}`);
    const rep = u?.seller_reputation;
    if (!rep || typeof rep !== 'object') throw new Error('sem reputação');
    const m = rep.metrics || {};
    const taxa = (x) => ({ pct: pct(x?.rate), qtd: inteiro(x?.value) });
    return { ok: true, ...corDoNivel(rep.level_id), levelId: corDoNivel(rep.level_id).nivel ? String(rep.level_id) : null,
      mercadoLider: LIDER[String(rep.power_seller_status || '')] || null,
      reclamacoes: taxa(m.claims), atrasos: taxa(m.delayed_handling_time), cancelamentos: taxa(m.cancellations),
      periodo: periodo(m.claims?.period || m.sales?.period),
      vendasConcluidas: { qtd: inteiro(m.sales?.completed ?? rep.transactions?.completed), periodo: periodo(m.sales?.period || rep.transactions?.period) } };
  }

  async function anuncios(id) {
    const out = { ok: true };
    const res = await Promise.all(CONTAGENS.map(([, f]) => get(`/users/${id}/items/search?${new URLSearchParams({ ...f, limit: '0' })}`)
      .then((r) => inteiro(r?.paging?.total), () => null)));
    CONTAGENS.forEach(([k], i) => { out[k] = res[i]; });
    if (res.every((v) => v == null)) throw new Error('items/search fora');
    return out;
  }

  async function perguntas(id) {
    const q = new URLSearchParams({ seller_id: id, status: 'UNANSWERED', api_version: '4', limit: '1', sort_fields: 'date_created', sort_types: 'ASC' });
    const r = await get(`/questions/search?${q}`);
    const total = inteiro(r?.total ?? r?.paging?.total);
    if (total == null) throw new Error('sem total');
    const data = Date.parse(r?.questions?.[0]?.date_created || '');
    return { ok: true, semResposta: total, maisAntigaEm: total > 0 && Number.isFinite(data) ? data : null }; // só a data: nunca o texto nem quem perguntou
  }

  async function montar() {
    let id;
    try { id = await seller(); } catch (e) { const x = semDado(e); return { atualizadoEm: now(), conta: x, anuncios: x, perguntas: x }; }
    const parte = (fn) => fn(id).catch(semDado);
    const [c, a, p] = await Promise.all([parte(conta), parte(anuncios), parte(perguntas)]);
    return { atualizadoEm: now(), conta: c, anuncios: a, perguntas: p };
  }

  async function mural() {
    if (cache && now() - cache.atualizadoEm < CACHE_MURAL_MS) return { ...cache, cache: true };
    if (!emCurso) emCurso = montar().then((m) => { cache = m; return m; }).finally(() => { emCurso = null; });
    return emCurso;
  }
  return { mural };
}

/** request padrão: o mlRequest da conta principal (token do MdV), com timeout. Só GET. */
function requestPadrao(pool) {
  return async (resource) => {
    const { mlRequest } = require('./mercadoLivreServer.cjs');
    const response = await mlRequest(pool, resource, { method: 'GET', signal: AbortSignal.timeout(15000) });
    return response.status === 204 ? null : response.json();
  };
}

function registerMuralMlRoutes(fastify, { pool, authorize, request, now } = {}) {
  if (typeof authorize !== 'function') throw new Error('agent-ml-mural: falta authorize');
  const api = createMuralMl({ pool, request: request || requestPadrao(pool), now });
  fastify.get('/agent/monitor/ml/mural', async (req, reply) => {
    if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try {
      reply.header('Cache-Control', 'no-store');
      return await api.mural();
    } catch (error) {
      console.error('[agent-ml-mural] falhou:', String(error?.message || error).slice(0, 200));
      return reply.code(500).send({ error: 'Falha no mural do ML.' });
    }
  });
  return api;
}

module.exports = { CACHE_MURAL_MS, corDoNivel, createMuralMl, registerMuralMlRoutes };
