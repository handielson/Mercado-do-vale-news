'use strict';
// vendas-feed-v1 (13/12/2026, dono: "criar uma espécie de webhook do MDV ... quando um aparelho ou um produto for vendido, automaticamente
// ele entra na intenção de compra ... e no cotação das outras lojas ... repor vendas"): o MdV publica as vendas pagas de TODOS os canais
// numa rota só (só leitura, chave do monitor). Quem assina (a cotação no servidor de casa) consulta a cada poucos minutos e não repete
// venda já vista (id estável). Fontes:
//   - loja física (PDV): sales + sale_items pagos;                       id "pdv:<sale>"
//   - site: orders + order_items pagos;                                  id "site:<order>"
//   - marketplaces (ML, Shopee, TikTok…): pedidos de venda do Bling com número da loja (pedido do marketplace), não cancelados;
//     o item do Bling chega pelo código (SKU) e é ligado ao produto do MdV.  id "bling:<pedido>"
// Cada item vem com o que a cotação precisa: SKU, nome, quantidade, marca, modelo, RAM, armazenamento, cor e se é celular.
const BLING = 'https://api.bling.com.br/Api/v3';
const MARK = 'vendas-feed-v1';
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const diaSP = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const sqlData = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const json = (v, d) => { if (v == null) return d; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return d; } };
const txt = (v, n = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Canal pelo número do pedido na loja (formato de cada marketplace). Pura. */
function canalDoPedido(numeroLoja, lojaNome = '') {
  const l = String(numeroLoja || '').trim(); const n = String(lojaNome || '');
  if (/shopee/i.test(n) || /^\d{6}(?=[A-Z0-9]{8}$)[A-Z0-9]*[A-Z]/i.test(l)) return 'shopee';
  if (/mercado ?livre|meli/i.test(n) || /^20\d{14}$/.test(l)) return 'mercado_livre';
  if (/tiktok/i.test(n) || /^5\d{17}$/.test(l)) return 'tiktok';
  return n ? txt(n, 40).toLowerCase() : 'marketplace';
}
/** Celular? Pela categoria (nome com celular/smartphone) ou ficha com RAM + armazenamento. Pura. */
function ehCelular(p = {}) {
  const cat = String(p.categoria || '').trim();
  if (/smartphones?/i.test(cat) || /^celulares?\b/i.test(cat)) return true; // "Suporte para Celulares" não é celular
  const s = p.specs || {};
  return Boolean(s.ram && s.storage && !/tablet|rel[oó]gio|watch/i.test(String(p.categoria || '') + ' ' + String(p.nome || '')));
}

function createVendasFeed({ pool, getAuthHeader, fetchImpl = globalThis.fetch, now = () => Date.now(), pausaMs = 400 } = {}) {
  const q = async (sql, params = []) => (await pool.query(sql, params))[0];
  const detalhes = new Map(); // id do pedido no Bling → itens (o pedido não muda depois de pago; cache da vida do processo)
  async function bling(caminho) {
    const auth = await getAuthHeader();
    if (!auth) throw Object.assign(new Error('Bling não conectado.'), { statusCode: 409 });
    const r = await fetchImpl(`${BLING}${caminho}`, { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`Bling ${r.status}: ${txt(j?.error?.description || j?.error?.message, 160)}`), { statusCode: 502 });
    return j;
  }
  const PRODUTO_SQL = `SELECT p.id, p.sku, p.name, p.specs, p.parent_id, cat.name AS categoria,
      COALESCE((SELECT b.name FROM brands b WHERE b.id = p.brand_id LIMIT 1), NULLIF(p.brand, '')) AS marca,
      (SELECT m.name FROM models m WHERE m.id = p.model_id LIMIT 1) AS modelo
    FROM products p LEFT JOIN categories cat ON cat.id = p.category_id`;
  async function produtos({ ids = [], skus = [] }) {
    const out = new Map();
    const pega = async (col, lista) => {
      const l = [...new Set(lista.filter(Boolean).map(String))]; if (!l.length) return;
      for (const r of await q(`${PRODUTO_SQL} WHERE p.${col} IN (?)`, [l])) out.set(`${col}:${r[col]}`, r);
    };
    await pega('id', ids); await pega('sku', skus);
    return out;
  }
  const item = (p, { sku, nome, qtd }) => {
    const s = json(p?.specs, {}) || {};
    const base = { sku: txt(p?.sku || sku, 80) || null, productId: p?.id || null, nome: txt(p?.name || nome, 200), qtd: Math.max(1, Math.round(Number(qtd) || 1)),
      categoria: txt(p?.categoria, 80) || null, marca: txt(p?.marca, 60) || null, modelo: txt(p?.modelo, 80) || null,
      ram: txt(s.ram, 20) || null, armazenamento: txt(s.storage, 20) || null, cor: txt(s.color, 40) || null };
    return { ...base, celular: ehCelular({ categoria: base.categoria, nome: base.nome, specs: s }), noMdv: Boolean(p) };
  };

  async function feed(query = {}) {
    const dias = Math.min(Math.max(Number(query.dias) || 2, 1), 7);
    const desde = now() - dias * 86400e3;
    const vendas = [];
    // loja física
    const pdv = await q(`SELECT s.id, s.created_at, si.product_id, si.product_sku, si.product_name, si.quantity FROM sales s JOIN sale_items si ON si.sale_id = s.id
      WHERE s.payment_status = 'paid' AND s.created_at >= ? ORDER BY s.created_at`, [sqlData(desde)]);
    // site
    const site = await q(`SELECT o.id, o.created_at, oi.product_id, oi.product_sku, oi.product_name, oi.quantity FROM orders o JOIN order_items oi ON oi.order_id = o.id
      WHERE o.payment_status IN ('paid', 'approved') AND o.created_at >= ? ORDER BY o.created_at`, [sqlData(desde)]).catch(() => []);
    const prodLocal = await produtos({ ids: [...pdv, ...site].map((r) => r.product_id) });
    const junta = (rows, canal, prefixo) => {
      const m = new Map();
      for (const r of rows) {
        const id = `${prefixo}:${r.id}`;
        if (!m.has(id)) m.set(id, { id, canal, data: new Date(r.created_at).toISOString(), numero: String(r.id).slice(0, 8).toUpperCase(), itens: [] });
        m.get(id).itens.push(item(prodLocal.get(`id:${r.product_id}`), { sku: r.product_sku, nome: r.product_name, qtd: r.quantity }));
      }
      vendas.push(...m.values());
    };
    junta(pdv, 'loja', 'pdv'); junta(site, 'site', 'site');
    // marketplaces pelo Bling
    const erros = [];
    try {
      const pedidos = [];
      for (let pagina = 1; pagina <= 5; pagina++) {
        const j = await bling(`/pedidos/vendas?${new URLSearchParams({ pagina: String(pagina), limite: '100', dataInicial: diaSP(desde), dataFinal: diaSP(now()) })}`);
        const l = Array.isArray(j?.data) ? j.data : []; pedidos.push(...l);
        if (l.length < 100) break; await espera(pausaMs);
      }
      for (const p of pedidos) {
        const numeroLoja = txt(p?.numeroLoja, 60);
        if (!numeroLoja || Number(p?.situacao?.id) === 12) continue; // sem número da loja = feito à mão/PDV (já vem do MdV); 12 = cancelado
        let itens = detalhes.get(String(p.id));
        if (!itens) {
          await espera(pausaMs);
          const d = (await bling(`/pedidos/vendas/${encodeURIComponent(p.id)}`))?.data || {};
          if (Number(d?.situacao?.id) === 12) continue;
          itens = (d.itens || []).map((x) => ({ sku: txt(x.codigo, 80), nome: txt(x.descricao, 200), qtd: Number(x.quantidade) || 1 }));
          detalhes.set(String(p.id), itens);
        }
        vendas.push({ id: `bling:${p.id}`, canal: canalDoPedido(numeroLoja, p?.loja?.nome), data: new Date(`${String(p.data || diaSP(now()))}T12:00:00-03:00`).toISOString(),
          numero: numeroLoja, numeroBling: p.numero ? String(p.numero) : null, itens: itens.map((x) => ({ ...x })) });
      }
      const prodBling = await produtos({ skus: vendas.filter((v) => v.id.startsWith('bling:')).flatMap((v) => v.itens.map((x) => x.sku)) });
      for (const v of vendas.filter((x) => x.id.startsWith('bling:'))) v.itens = v.itens.map((x) => item(prodBling.get(`sku:${x.sku}`), x));
    } catch (e) { erros.push(`Bling: ${txt(e?.message || e, 200)}`); }
    vendas.sort((a, b) => a.data.localeCompare(b.data));
    return { mark: MARK, desde: new Date(desde).toISOString(), ate: new Date(now()).toISOString(), vendas, erros };
  }

  function register(fastify, { authorize }) {
    fastify.get('/agent/monitor/vendas/feed', async (req, reply) => {
      if (!authorize(req.headers)) return reply.code(401).send({ error: 'unauthorized' });
      try { reply.header('Cache-Control', 'no-store'); return await feed(req.query || {}); }
      catch (e) { return reply.code(e.statusCode || 500).send({ error: txt(e?.message || e, 300) }); }
    });
  }
  return { feed, register };
}
module.exports = { MARK, createVendasFeed, canalDoPedido, ehCelular };
