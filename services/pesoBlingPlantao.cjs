'use strict';
const { paraPut } = require('./blingMidia.cjs');

// peso-plantao-v1 (11/12/2026). Dono: "deixe um agente de plantão para quando eu colocar o peso no Bling ele já ajustar onde deve ajustar".
// A cada 20 min: produtos do MdV sem peso e ligados ao Bling → lê o produto no Bling; com peso bruto, grava no MdV (weight_kg) e,
// se o peso líquido do Bling estiver vazio, grava igual ao bruto (regra do dono, 11/12). O rascunho da Shopee parado por "sem peso"
// confere o cadastro de novo na próxima rodada (painel 1.87.0). O que mudou vai para o 📊 Resultados (Telegram).
// Só lê o Bling, e só grava o peso líquido vazio (mesmo padrão do product-update-fiscal: GET + PUT sem o estoque).
const INTERVALO_MS = 20 * 60e3;
const PAUSA_MS = 400;
const espera = (ms) => new Promise((o) => setTimeout(o, ms));

function createPesoPlantao({ pool, getToken, alert, fetchImpl = globalThis.fetch, logger = console, pausaMs = PAUSA_MS } = {}) {
  let rodando = false;
  async function bling(token, metodo, id, corpo) {
    for (let t = 0; t < 3; t++) {
      const r = await fetchImpl(`https://api.bling.com.br/Api/v3/produtos/${encodeURIComponent(String(id))}`, { method: metodo,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
        ...(corpo ? { body: JSON.stringify(corpo) } : {}), signal: AbortSignal.timeout(15000) });
      if (r.status === 429) { await espera(1500); continue; }
      return r;
    }
    return { ok: false, status: 429 };
  }
  async function rodada() {
    if (rodando) return { pulou: true };
    rodando = true;
    try {
      const [rows] = await pool.query('SELECT bling_id, MIN(sku) sku, MIN(name) nome FROM products WHERE (weight_kg IS NULL OR weight_kg <= 0) AND bling_id IS NOT NULL GROUP BY bling_id LIMIT 200');
      if (!rows?.length) return { vistos: 0, feitos: [] };
      const token = await getToken();
      const feitos = [];
      for (const r of rows) {
        await espera(pausaMs);
        const g = await bling(token, 'GET', r.bling_id);
        if (g.status === 401) { logger.warn?.('[peso-plantao] o Bling recusou o token'); break; }
        if (!g.ok) continue;
        const d = (await g.json().catch(() => ({}))).data || {};
        const bruto = Number(d.pesoBruto) || 0;
        if (!(bruto > 0)) continue;
        await pool.query('UPDATE products SET weight_kg = ? WHERE bling_id = ? AND (weight_kg IS NULL OR weight_kg <= 0)', [bruto, r.bling_id]);
        let liquido = false;
        if (!(Number(d.pesoLiquido) > 0)) {
          const corpo = paraPut(d, { pesoLiquido: bruto });
          await espera(pausaMs);
          const u = await bling(token, 'PUT', r.bling_id, corpo);
          liquido = !!u.ok;
        }
        feitos.push({ sku: r.sku, nome: r.nome, peso: bruto, liquido });
      }
      if (feitos.length && typeof alert === 'function') {
        const linhas = feitos.slice(0, 20).map((f) => `• ${f.sku}: ${String(f.peso).replace('.', ',')} kg${f.liquido ? ' (e o líquido no Bling)' : ''}`);
        await alert({ grupo: 'resultados', text: ['⚖️ *Plantão do peso*', 'Peso que você colocou no Bling, já passado para o MdV:', ...linhas, '', 'A Shopee confere de novo na próxima rodada.'].join('\n') }).catch(() => {});
      }
      return { vistos: rows.length, feitos };
    } finally { rodando = false; }
  }
  function iniciar(intervaloMs = INTERVALO_MS) {
    const tic = () => rodada().catch((e) => logger.warn?.('[peso-plantao]', e?.message || e));
    const t1 = setTimeout(tic, 3 * 60e3); t1.unref?.();
    const t2 = setInterval(tic, intervaloMs); t2.unref?.();
    return () => { clearTimeout(t1); clearInterval(t2); };
  }
  return { rodada, iniciar };
}

function registerPesoPlantao({ pool, getToken, monitor, logger = console } = {}) {
  const p = createPesoPlantao({ pool, getToken, logger, alert: (b) => monitor.alert(b) });
  p.iniciar();
  require('./kitPesoAuto.cjs').createKitPesoAuto({ pool, logger, alert: (b) => monitor.alert(b) }).iniciar(); // kit-peso-auto-v1: mudou a peça, o kit e os anúncios acompanham
  return p;
}

// custo-bling-v1 (12/12/2026). Dono: "quando encontrar um produto sem custo, manda no Telegram o produto com o link do Bling para
// eu colocar o custo e o anúncio seguir". GET /agent/monitor/ml/custo?productId= → o custo do MdV; sem custo no MdV e com custo no Bling
// (fornecedor.precoCusto), grava no MdV (price_cost, centavos) e devolve. O painel pergunta de hora em hora pelos anúncios parados sem custo.
// Só lê o Bling; no MdV só grava o custo que está vazio (nunca troca um custo que já existe).
const LINK_BLING = (id) => `https://app.bling.com.br/produtos/${encodeURIComponent(String(id))}`;
function createCustoBling({ pool, getToken, fetchImpl = globalThis.fetch, logger = console, now = () => Date.now() } = {}) {
  const lidoEm = new Map();
  async function custo(q = {}) {
    const id = String(q.productId || '').trim();
    if (!/^[0-9a-z-]{1,36}$/i.test(id)) { const e = new Error('Informe o productId.'); e.statusCode = 400; throw e; }
    const [rows] = await pool.query('SELECT id, sku, name, price_cost, bling_id FROM products WHERE id = ?', [id]);
    const r = rows?.[0];
    if (!r) { const e = new Error('Produto não encontrado.'); e.statusCode = 404; throw e; }
    const blingId = r.bling_id ? String(r.bling_id) : null;
    const base = { productId: String(r.id), sku: String(r.sku || ''), nome: String(r.name || '').slice(0, 200), blingId, linkBling: blingId ? LINK_BLING(blingId) : null };
    let cent = Math.round(Number(r.price_cost) || 0);
    if (cent > 0) return { ...base, custo: cent / 100, de: 'mdv' };
    if (!blingId || typeof getToken !== 'function') return { ...base, custo: 0, de: null };
    if (now() - (lidoEm.get(blingId) || 0) < 10 * 60e3) return { ...base, custo: 0, de: null, lidoBling: true };
    lidoEm.set(blingId, now());
    try {
      const token = await getToken();
      const g = await fetchImpl(`https://api.bling.com.br/Api/v3/produtos/${encodeURIComponent(blingId)}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      if (!g.ok) return { ...base, custo: 0, de: null, erroBling: g.status };
      const d = (await g.json().catch(() => ({}))).data || {};
      const reais = Number(d.fornecedor?.precoCusto) || Number(d.precoCusto) || 0;
      if (!(reais > 0)) return { ...base, custo: 0, de: null };
      cent = Math.round(reais * 100);
      await pool.query('UPDATE products SET price_cost = ? WHERE id = ? AND (price_cost IS NULL OR price_cost <= 0)', [cent, r.id]);
      return { ...base, custo: cent / 100, de: 'bling' };
    } catch (e) { logger.warn?.('[custo-bling]', String(e?.message || e).slice(0, 160)); return { ...base, custo: 0, de: null }; }
  }
  return { custo };
}
function registerCustoBling(fastify, { pool, getToken, authorize, logger = console } = {}) {
  const c = createCustoBling({ pool, getToken, logger });
  fastify.get('/agent/monitor/ml/custo', async (req, reply) => {
    if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try { reply.header('Cache-Control', 'no-store'); return await c.custo(req.query || {}); }
    catch (e) { return reply.code(e?.statusCode || 500).send({ error: e?.statusCode ? e.message : 'Falha no custo.' }); }
  });
  return c;
}

module.exports = { createPesoPlantao, registerPesoPlantao, INTERVALO_MS, createCustoBling, registerCustoBling, LINK_BLING };
