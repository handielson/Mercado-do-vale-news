'use strict';
// kit-custo-v1 (27/12/2026). Dono: "os kits devem pegar o produto e multiplicar pela quantidade ou somar".
// O custo do kit é sempre a soma de (custo da peça × quantidade). Roda a cada 15 min: mudou o custo da peça, o kit acompanha.
// - Kit montado no MdV: peças de product_combos (só composição fixa; kit com escolha fica fora).
// - Kit que só tem composição no Bling (estoque próprio no MdV): peças lidas do Bling 1x por dia para mdv_kit_custo_pecas. Essa tabela serve
//   só para o custo: não vira combo e não mexe em estoque.
// Segura (não grava) quando a conta sairia errada: peça sem custo, custo de até R$ 0,10 (valor de enfeite), custo da peça igual ou maior que o
// preço dela, ou quantidade da composição diferente da que está no nome do kit.
const MARK = 'kit-custo-v1';
const INTERVALO_MS = 15 * 60e3;
const LER_BLING_MS = 24 * 3600e3;
const espera = (ms) => new Promise((o) => setTimeout(o, ms));
const cents = (v) => (v == null ? null : Math.round(Number(v)));

/** Quantidade escrita no nome ("Kit 5 Cabos", "Kit:10 cabos", "Par de"). null = o nome não diz. Pura. */
function quantidadeNoNome(nome) {
  const n = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const m = n.match(/\bkit\s*:\s*(\d+)/) || n.match(/^kit\s+(?:com\s+)?(\d+)\b/);
  if (m) return Number(m[1]);
  return /^par\b/.test(n) ? 2 : null;
}
/** Custo do kit pelas peças [{sku, quantidade, custoCents, precoCents}]. { custoCents } ou { motivo }. Pura. */
function custoDoKit(kit, pecas = []) {
  if (!pecas.length) return { motivo: 'sem composição' };
  for (const p of pecas) {
    const c = cents(p.custoCents); const q = Number(p.quantidade);
    if (!(q > 0)) return { motivo: `quantidade inválida de ${p.sku || 'uma peça'}` };
    if (!p.sku) return { motivo: 'peça não existe no MdV' };
    if (!(c > 0)) return { motivo: `peça ${p.sku} sem custo` };
    if (c <= 10) return { motivo: `peça ${p.sku} com custo de R$ ${(c / 100).toFixed(2).replace('.', ',')}` };
    if (Number(p.precoCents) > 0 && c >= Math.round(Number(p.precoCents))) return { motivo: `peça ${p.sku} com custo igual ou maior que o preço` };
  }
  const n = quantidadeNoNome(kit?.nome);
  if (n && n > 1 && pecas.length === 1 && Number(pecas[0].quantidade) !== n) return { motivo: `o nome diz ${n} e a composição tem ${Number(pecas[0].quantidade)}` };
  return { custoCents: Math.round(pecas.reduce((a, p) => a + Number(p.custoCents) * Number(p.quantidade), 0)) };
}

function createKitCusto({ pool, manualCost, getToken = null, fetchImpl = globalThis.fetch, logger = console, now = () => Date.now(), pausaMs = 400 } = {}) {
  const q = async (sql, params) => { const [r] = await pool.query(sql, params); return r || []; };
  let rodando = false; let leuBling = 0; let pronto = null; let ultimo = null;
  const ensure = () => (pronto ||= q(`CREATE TABLE IF NOT EXISTS mdv_kit_custo_pecas (kit_id CHAR(36) NOT NULL, bling_peca_id VARCHAR(40) NOT NULL, quantidade DECIMAL(12,4) NOT NULL,
      lido_em DATETIME NOT NULL, PRIMARY KEY (kit_id, bling_peca_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { pronto = null; throw e; }));

  /** Composição no Bling dos kits que não são combo no MdV. Leitura que falhou mantém a composição já guardada. */
  async function lerDoBling() {
    if (!getToken) return 0;
    const kits = await q(`SELECT id, bling_id FROM products WHERE status = 'active' AND COALESCE(is_combo, 0) = 0 AND COALESCE(is_parent, 0) = 0 AND bling_id IS NOT NULL AND bling_id <> ''
      AND (name REGEXP '^(kit|par|conjunto)[[:space:]]')`);
    const token = await getToken(); let lidos = 0;
    for (const k of kits) {
      await espera(pausaMs);
      let r;
      try { r = await fetchImpl(`https://api.bling.com.br/Api/v3/produtos/${encodeURIComponent(String(k.bling_id))}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) }); }
      catch { continue; }
      if (r.status === 429) { await espera(pausaMs * 5); continue; }
      if (!r.ok) continue;
      const comp = (await r.json().catch(() => null))?.data?.estrutura?.componentes;
      if (!Array.isArray(comp)) continue;
      const pecas = comp.filter((c) => c?.produto?.id && Number(c.quantidade) > 0);
      await q('DELETE FROM mdv_kit_custo_pecas WHERE kit_id = ?', [k.id]);
      for (const c of pecas) await q('INSERT INTO mdv_kit_custo_pecas (kit_id, bling_peca_id, quantidade, lido_em) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE quantidade = VALUES(quantidade)', [k.id, String(c.produto.id), Number(c.quantidade), new Date(now())]);
      lidos++;
    }
    return lidos;
  }
  async function kits() {
    const linhas = [
      ...await q(`SELECT k.id, k.sku, k.name AS nome, k.price_cost AS custo, pc.quantity AS quantidade, pc.component_type AS tipo, p.sku AS peca, p.price_cost AS custo_peca, p.price_retail AS preco_peca
        FROM products k JOIN product_combos pc ON pc.combo_product_id = k.id LEFT JOIN products p ON p.id = pc.child_product_id WHERE k.is_combo = 1 AND k.status = 'active'`),
      ...await q(`SELECT k.id, k.sku, k.name AS nome, k.price_cost AS custo, c.quantidade, 'fixed' AS tipo, p.sku AS peca, p.price_cost AS custo_peca, p.price_retail AS preco_peca
        FROM mdv_kit_custo_pecas c JOIN products k ON k.id = c.kit_id COLLATE utf8mb4_unicode_ci LEFT JOIN products p ON p.bling_id = c.bling_peca_id COLLATE utf8mb4_unicode_ci
        WHERE COALESCE(k.is_combo, 0) = 0 AND k.status = 'active'`),
    ];
    const m = new Map();
    for (const l of linhas) {
      if (!m.has(l.id)) m.set(l.id, { id: String(l.id), sku: l.sku, nome: l.nome, custo: cents(l.custo), escolha: false, pecas: [] });
      const k = m.get(l.id);
      if (String(l.tipo || 'fixed') !== 'fixed') k.escolha = true;
      k.pecas.push({ sku: l.peca, quantidade: Number(l.quantidade), custoCents: l.custo_peca, precoCents: l.preco_peca });
    }
    return [...m.values()].filter((k) => !k.escolha);
  }
  async function rodada({ aplicar = true, bling = null } = {}) {
    if (rodando) return { pulou: true };
    rodando = true;
    try {
      await ensure();
      if (bling === true || (bling !== false && now() - leuBling >= LER_BLING_MS)) { leuBling = now(); try { await lerDoBling(); } catch (e) { logger.warn?.(`[${MARK}] Bling:`, e?.message || e); } }
      const res = { vistos: 0, certos: 0, gravados: [], segurados: [], erros: [] };
      for (const k of await kits()) {
        res.vistos++;
        const c = custoDoKit(k, k.pecas);
        if (c.motivo) { res.segurados.push({ sku: k.sku, custoHoje: k.custo, motivo: c.motivo }); continue; }
        if (k.custo != null && Math.abs(k.custo - c.custoCents) <= 1) { res.certos++; continue; }
        if (aplicar) {
          try { await manualCost.updateCost(k.id, { cost_cents: c.custoCents, expected_cost_cents: k.custo, note: `Soma das peças: ${k.pecas.map((p) => `${p.quantidade}x ${p.sku}`).join(' + ')}` }, { context: MARK }); }
          catch (e) { res.erros.push({ sku: k.sku, erro: e?.message || String(e) }); continue; }
        }
        res.gravados.push({ sku: k.sku, de: k.custo, para: c.custoCents });
      }
      ultimo = { em: now(), ...res };
      if (aplicar && res.gravados.length) logger.log?.(`[${MARK}] ${res.gravados.length} custo(s) de kit atualizado(s)`);
      return res;
    } finally { rodando = false; }
  }
  function iniciar() {
    const tic = () => rodada().catch((e) => logger.warn?.(`[${MARK}]`, e?.message || e));
    const a = setTimeout(tic, 2 * 60e3); a.unref?.(); const b = setInterval(tic, INTERVALO_MS); b.unref?.();
    return () => { clearTimeout(a); clearInterval(b); };
  }
  return { rodada, lerDoBling, iniciar, estado: () => ultimo };
}
module.exports = { MARK, createKitCusto, custoDoKit, quantidadeNoNome };
