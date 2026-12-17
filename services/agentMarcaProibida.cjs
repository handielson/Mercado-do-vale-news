'use strict';
// marca-proibida-v1 (12/12/2026, dono: "nas plataformas algumas marcas são proibidas, tudo que colocar cai … Alphasat, cinebox e outros
// … faça uma varredura no que já foi colocado para excluir e travar"; escolheu a lista ampla). Marcas de receptor/TV box para sinal pirata
// (IKS/SKS/cardsharing e IPTV): o ML proíbe aparelhos e componentes de CS/IKS/SKS e TV box que abre canal pago; a Ancine/Anatel listaram
// AzAmerica, BTV, HTV, Red Play, My TV Box. Vale também para acessório que cita a marca (controle, fonte, adaptador "para receptor X").
// Rotas da limpeza no ML: situação do item (vendas) e excluir SÓ sem venda (com venda: o dono decide — "me mandar a lista").
const MARCA_PROIBIDA = /\b(alpha ?sat|aphasat|cine ?box|az ?america|tocom ?(?:sat|link|box)|free ?sky|athomics|duo ?sat|go ?sat|phantom|global ?sat|max ?fly|audisat|mibosat|meoflix|go ?box|nexum|blue ?tv|lexuz|naza ?box|btv|htv|red ?play|my ?tv ?box|iks|sks)\b/i;
const sem = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
function marcaProibida(...textos) { const m = sem(textos.filter(Boolean).join(' · ')).match(MARCA_PROIBIDA); return m ? m[0] : ''; }
// marca-bloqueada-v1 (14/12/2026, dono: "precisamos rodar uma exclusão e bloquear para novos envios o que tiver com o nome JBL"):
// marca famosa que o dono não quer nas plataformas (risco de denúncia de marca/produto falsificado). Trava no nome ou na marca do cadastro.
// marca-bloqueada-sandisk-v1 (17/12/2026, dono: "coloquei uns cartões sandisk, eles são das marcas que não podem ser enviados aos" marketplaces)
const MARCA_BLOQUEADA = /\b(jbl|san ?disk)\b/i;
function marcaBloqueada(...textos) { const m = sem(textos.filter(Boolean).join(' · ')).match(MARCA_BLOQUEADA); return m ? m[0] : ''; }
/** Motivo de marca para o produto não ir para as plataformas, ou ''. */
function motivoMarca(nome, marca) {
  const p = marcaProibida(nome, marca); if (p) return `marca de receptor pirata proibida nas plataformas ("${p}")`;
  const b = marcaBloqueada(nome, marca); if (b) return `marca bloqueada pelo dono ("${b}"): não vai para as plataformas`;
  return '';
}

function createMlPoliticas({ pool, request }) {
  const fail = (m, s = 400) => Object.assign(new Error(m), { statusCode: s });
  const idOk = (x) => { const id = String(x || '').trim().toUpperCase(); if (!/^MLB\d{6,14}$/.test(id)) throw fail('Informe o itemId (MLB…).'); return id; };
  async function situacao(query = {}) {
    const id = idOk(query.itemId);
    const it = await request(`/items/${id}?attributes=id,title,status,sold_quantity,permalink,sub_status`);
    return { itemId: id, titulo: it?.title || '', status: it?.status || '', vendas: Number(it?.sold_quantity) || 0, link: it?.permalink || '' };
  }
  async function excluir(body = {}) {
    const ap = body.aprovacao || {};
    if (!String(ap.por || '').trim() || !String(ap.em || '').trim()) throw fail('Excluir exige a aprovação registrada (por, em).', 403);
    const s = await situacao({ itemId: body.itemId });
    // marca-proibida-v2 (13/12, dono "Correção: excluir os 3"): com venda só sai com a autorização do dono para aquele item (comVenda)
    if (s.vendas > 0 && !(body.comVenda === true && String(ap.proposta || '').includes(s.itemId))) throw fail(`O anúncio ${s.itemId} tem ${s.vendas} venda(s): página com venda não se mexe (o dono decide).`, 409);
    if (s.status !== 'closed') await request(`/items/${s.itemId}`, { method: 'PUT', body: JSON.stringify({ status: 'closed' }) });
    await request(`/items/${s.itemId}`, { method: 'PUT', body: JSON.stringify({ deleted: 'true' }) });
    await pool.query('DELETE FROM mercado_livre_products WHERE item_id = ?', [s.itemId]);
    return { itemId: s.itemId, titulo: s.titulo, excluido: true, motivo: String(body.motivo || '').slice(0, 200) };
  }
  return { situacao, excluir };
}
function registerMlPoliticasRoutes(fastify, { pool, authorize, request }) {
  const api = createMlPoliticas({ pool, request });
  const rota = (fn, de) => async (req, reply) => {
    if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try { reply.header('Cache-Control', 'no-store'); return await fn(de === 'body' ? (req.body || {}) : (req.query || {})); }
    catch (e) { if (e?.statusCode) return reply.code(e.statusCode).send({ error: e.message }); return reply.code(502).send({ error: String(e?.message || e).slice(0, 200) }); }
  };
  fastify.get('/agent/monitor/ml/item/situacao', rota(api.situacao, 'query'));
  fastify.post('/agent/monitor/ml/item/excluir', rota(api.excluir, 'body'));
  return api;
}
module.exports = { MARCA_PROIBIDA, marcaProibida, MARCA_BLOQUEADA, marcaBloqueada, motivoMarca, createMlPoliticas, registerMlPoliticasRoutes };
