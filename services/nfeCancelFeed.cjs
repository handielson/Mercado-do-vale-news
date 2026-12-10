'use strict';
// nfe-cancel-feed-v1 (10/12/2026, dono: "gerar a rotina de cancelamento de nota automatica, para cancelar precisamos cancelar em ate 24h da
// emissão ... se encontrar algum cancelado ele ja faz o cancelamento automatico e coloca o motivo do cancelamento como Cliente desistiu da compra"):
// a API do Bling não cancela NF-e (não existe a rota), então quem cancela é o agente do painel no servidor de casa, pelo site do Bling.
// Aqui só a parte de leitura, com a chave do monitor:
//   GET /agent/monitor/fiscal/nfe-pedido-cancelado?horas=24  → NF-e autorizadas nas últimas N horas cujo pedido de venda no Bling está Cancelado
//   GET /agent/monitor/fiscal/nfe/:id                         → situação atual da NF-e (para conferir depois de cancelar)
const BLING = 'https://api.bling.com.br/Api/v3';
const MARK = 'nfe-cancel-feed-v1';
const AUTORIZADA = new Set([5, 6]);
const PRAZO_MS = 24 * 3600e3;
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const emissaoMs = (t) => { const ms = Date.parse(`${String(t || '').replace(' ', 'T')}-03:00`); return Number.isFinite(ms) ? ms : null; };
const diaSP = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

function createNfeCancelFeed({ getAuthHeader, fetchImpl = globalThis.fetch, now = () => Date.now(), pausaMs = 350 } = {}) {
  const situacoes = new Map(); // id → nome (cache)
  async function bling(caminho) {
    const auth = await getAuthHeader();
    if (!auth) throw Object.assign(new Error('Bling não conectado.'), { statusCode: 409 });
    const r = await fetchImpl(`${BLING}${caminho}`, { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`Bling ${r.status}: ${String(j?.error?.description || j?.error?.message || '').slice(0, 160)}`), { statusCode: 502 });
    return j;
  }
  async function nomeSituacao(id) {
    if (!id) return '';
    if (!situacoes.has(id)) { try { situacoes.set(id, String((await bling(`/situacoes/${id}`))?.data?.nome || '')); } catch { situacoes.set(id, ''); } }
    return situacoes.get(id);
  }
  /** Cancelado de verdade: id 12 (padrão do Bling) ou situação cujo nome é "Cancelado". */
  const cancelado = (id, nome) => Number(id) === 12 || /^cancelad/i.test(String(nome || '').trim());

  async function candidatas({ horas = 24 } = {}) {
    const h = Math.min(Math.max(Number(horas) || 24, 1), 24);
    const agora = now(); const desde = agora - h * 3600e3;
    const lista = await bling(`/nfe?${new URLSearchParams({ pagina: '1', limite: '100', tipo: '1', dataEmissaoInicial: diaSP(desde), dataEmissaoFinal: diaSP(agora) })}`);
    const itens = []; let conferidas = 0;
    for (const c of Array.isArray(lista?.data) ? lista.data : []) {
      if (!AUTORIZADA.has(Number(c?.situacao))) continue;
      const em = emissaoMs(c?.dataEmissao); if (em == null || em < desde) continue;
      await espera(pausaMs);
      const nf = (await bling(`/nfe/${encodeURIComponent(c.id)}`))?.data || {};
      conferidas++;
      const loja = String(nf.numeroPedidoLoja || '').trim();
      if (!loja || !AUTORIZADA.has(Number(nf.situacao))) continue;
      await espera(pausaMs);
      const pedidos = (await bling(`/pedidos/vendas?${new URLSearchParams({ 'numerosLojas[]': loja })}`))?.data || [];
      for (const p of pedidos) {
        const sit = p?.situacao?.id;
        const nome = await nomeSituacao(sit);
        if (!cancelado(sit, nome)) continue;
        itens.push({ nfeId: String(nf.id), numero: String(nf.numero || ''), serie: String(nf.serie ?? ''), dataEmissao: nf.dataEmissao, prazo: new Date(em + PRAZO_MS).toISOString(),
          valor: Number(nf.valorNota || 0), cliente: String(nf.contato?.nome || '').slice(0, 80), numeroPedidoLoja: loja, pedidoId: String(p.id), pedidoNumero: String(p.numero || ''),
          situacaoPedido: nome || String(sit), lojaId: String(nf.loja?.id || '') });
        break;
      }
    }
    return { agora: new Date(agora).toISOString(), horas: h, conferidas, itens };
  }
  async function nota(id) {
    if (!/^\d{1,20}$/.test(String(id || ''))) throw Object.assign(new Error('id inválido'), { statusCode: 400 });
    const nf = (await bling(`/nfe/${id}`))?.data || {};
    return { nfeId: String(nf.id || id), numero: String(nf.numero || ''), situacao: Number(nf.situacao), cancelada: Number(nf.situacao) === 2, numeroPedidoLoja: String(nf.numeroPedidoLoja || '') };
  }
  function register(fastify, { authorize }) {
    const rota = (fn) => async (req, reply) => {
      if (!authorize(req.headers)) return reply.code(401).send({ error: 'unauthorized' });
      try { reply.header('Cache-Control', 'no-store'); return await fn(req); }
      catch (e) { return reply.code(e.statusCode || 500).send({ error: String(e.message || e).slice(0, 300) }); }
    };
    fastify.get('/agent/monitor/fiscal/nfe-pedido-cancelado', rota((req) => candidatas({ horas: req.query?.horas })));
    fastify.get('/agent/monitor/fiscal/nfe/:id', rota((req) => nota(req.params.id)));
  }
  return { candidatas, nota, register };
}
module.exports = { MARK, createNfeCancelFeed, PRAZO_MS };
