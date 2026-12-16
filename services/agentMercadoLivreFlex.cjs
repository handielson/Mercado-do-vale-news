'use strict';
// ml-flex-conta-v1 (15/12/2026, dono: "temos que colocar um agente para resolver uma equação no mercado livre, a política deles eu pago
// pelo frete, então em alguns casos pode ser que não compense ter esse anúncio no flex, só se for em forma de kit"; entrega Flex = R$ 5,00;
// sobra mínima = 20%, a mesma do Paulo do Preço).
// Para cada anúncio ativo da conta principal do ML (GLAMIR):
//   sobra com Flex  = preço − taxa do ML (listing_prices) − custo − R$ 5 da entrega
//   sobra sem Flex  = preço − taxa do ML − custo − frete grátis do vendedor (só a partir de R$ 79; abaixo o comprador paga)
// Decisão: Flex ≥ 20% → liga; senão, sem Flex ≥ 20% → desliga; senão nenhum passa → fica o melhor dos dois e vai para o Paulo (preço).
// Kit/combo é um anúncio próprio: a entrega de R$ 5 conta uma vez para o pacote, então o kit passa onde o avulso não passa.
// Sem custo no MdV = não mexe. O repasse da tarifa Flex que o ML às vezes paga não entra (conta pelo lado seguro).
// Desligar/ligar o Flex não mexe na página do anúncio (título, preço, fotos), então vale também para anúncio com venda.

const MARK = 'ml-flex-conta-v1';
const PADRAO = { entregaCents: 500, margemMin: 0.20, freteGratisAPartirCents: 7900 };

/** Decisão pura (centavos). */
function decidirFlex({ precoCents, taxaCents, custoCents, freteNormalCents, temFlex }, cfg = PADRAO) {
  const c = { ...PADRAO, ...cfg };
  if (!(custoCents > 0)) return { acao: 'manter', motivo: 'sem-custo' };
  if (!(precoCents > 0)) return { acao: 'manter', motivo: 'sem-preco' };
  // ml-flex-custo-suspeito-v1 (dono, 15/12: "Não há capinha desse valor de custo, o erro está no custo desse produto"): custo igual ou maior
  // que o preço do anúncio é cadastro errado (custo copiado do preço): não mexe e vai na lista para corrigir o custo.
  if (custoCents >= precoCents) return { acao: 'manter', motivo: 'custo-suspeito' };
  const sobraFlex = precoCents - taxaCents - custoCents - c.entregaCents;
  const sobraNormal = freteNormalCents == null ? null : precoCents - taxaCents - custoCents - freteNormalCents;
  const mFlex = sobraFlex / precoCents;
  const mNormal = sobraNormal == null ? null : sobraNormal / precoCents;
  const base = { sobraFlex, sobraNormal, margemFlex: +(mFlex * 100).toFixed(1), margemNormal: mNormal == null ? null : +(mNormal * 100).toFixed(1) };
  if (mFlex >= c.margemMin) return { ...base, acao: temFlex ? 'manter' : 'ligar', motivo: 'flex-passa' };
  if (mNormal != null && mNormal >= c.margemMin) return { ...base, acao: temFlex ? 'desligar' : 'manter', motivo: 'so-sem-flex-passa' };
  // nenhum passa: fica o que sobra mais e o preço vai para o Paulo
  const melhorFlex = mNormal == null || mFlex > mNormal;
  return { ...base, acao: melhorFlex ? (temFlex ? 'manter' : 'ligar') : (temFlex ? 'desligar' : 'manter'), motivo: 'preco-baixo' };
}

function createMlFlex({ pool, request, cfg = {} } = {}) {
  if (!pool || typeof request !== 'function') throw new Error(`${MARK}: falta pool/request`);
  const C = { ...PADRAO, ...cfg };
  const q = async (sql, p) => { const [r] = await pool.query(sql, p); return r || []; };
  const seguro = async (fn) => { try { return await fn(); } catch { return null; } };
  let rodando = false;

  async function rodar(b = {}) {
    if (rodando) return { ocupado: true };
    rodando = true;
    try {
      const aplicar = b.aplicar === true || b.aplicar === 'true';
      const limite = Math.min(2000, Math.max(1, Number(b.limite) || 2000));
      const [st] = await q('SELECT user_id FROM mercado_livre_settings WHERE id = 1 LIMIT 1');
      const u = String(st?.user_id || '');
      if (!/^\d+$/.test(u)) throw Object.assign(new Error('Conecte a conta principal do Mercado Livre.'), { statusCode: 409 });
      const ids = []; let off = 0;
      for (;;) {
        const s = await request(`/users/${u}/items/search?status=active&limit=100&offset=${off}`);
        ids.push(...(s?.results || [])); off += 100;
        if (!s?.paging || off >= s.paging.total || off >= 1000 || ids.length >= limite) break;
      }
      const lista = ids.slice(0, limite);
      const links = lista.length ? await q(`SELECT m.item_id, p.id, p.sku, p.price_cost, p.weight_kg, p.dimensions FROM mercado_livre_products m
        JOIN products p ON p.id = m.product_id COLLATE utf8mb4_unicode_ci WHERE m.item_id IN (?)`, [lista]) : [];
      const L = new Map(); for (const l of links) if (!L.has(l.item_id)) L.set(l.item_id, l);
      const kits = await q(`SELECT pc.combo_product_id id, SUM(pc.quantity * ch.price_cost) custo FROM product_combos pc
        JOIN products ch ON ch.id = pc.child_product_id WHERE COALESCE(pc.component_type, 'fixed') = 'fixed' GROUP BY pc.combo_product_id`);
      const K = new Map(kits.map((k) => [String(k.id), Number(k.custo) || 0]));
      const fee = new Map(); const frete = new Map();
      const out = { total: lista.length, ligou: [], desligou: [], manteveCom: 0, manteveSem: 0, semCusto: [], custoSuspeito: [], precoBaixo: [], erros: [] };
      const um = async (id) => {
        const it = await seguro(() => request(`/items/${id}?attributes=id,title,price,category_id,listing_type_id,shipping,sold_quantity,sale_terms`));
        if (!it?.id) return;
        if (it.shipping?.mode !== 'me2') return; // a combinar: fora do Flex
        if ((it.sale_terms || []).some((t) => t.id === 'MANUFACTURING_TIME' && Number(t.value_struct?.number) > 0)) return; // prazo de produção: dono deixou fora
        const f = await seguro(() => request(`/flex/sites/MLB/items/${id}/v2`));
        const temFlex = Boolean(f?.has_flex);
        const l = L.get(id);
        let custoCents = l ? Number(l.price_cost) || 0 : 0;
        if (l && !(custoCents > 0) && K.has(String(l.id))) custoCents = K.get(String(l.id));
        const precoCents = Math.round(Number(it.price) * 100);
        const kf = `${precoCents}|${it.listing_type_id}|${it.category_id}`;
        if (!fee.has(kf)) {
          const lp = await seguro(() => request(`/sites/MLB/listing_prices?price=${(precoCents / 100).toFixed(2)}&listing_type_id=${it.listing_type_id}&category_id=${it.category_id}`));
          const linha = (Array.isArray(lp) ? lp : [lp]).find((x) => x && x.listing_type_id === it.listing_type_id) || lp || {};
          fee.set(kf, Math.round(Number(linha.sale_fee_amount || 0) * 100));
        }
        let freteNormalCents = 0;
        if (precoCents >= C.freteGratisAPartirCents) {
          const fk = `${id}`;
          if (!frete.has(fk)) {
            const fr = await seguro(() => request(`/items/${id}/shipping_options/free`));
            const v = Number(fr?.coverage?.all_country?.list_cost);
            frete.set(fk, Number.isFinite(v) ? Math.round(v * 100) : null);
          }
          freteNormalCents = frete.get(fk);
        }
        const d = decidirFlex({ precoCents, taxaCents: fee.get(kf), custoCents, freteNormalCents, temFlex }, C);
        const linha = { id, sku: l?.sku || '', titulo: String(it.title || '').slice(0, 60), preco: precoCents / 100, margemFlex: d.margemFlex, margemNormal: d.margemNormal, vendas: it.sold_quantity || 0 };
        if (d.motivo === 'sem-custo') { out.semCusto.push(linha); return; }
        if (d.motivo === 'custo-suspeito') { out.custoSuspeito.push({ ...linha, custo: custoCents / 100 }); return; }
        if (d.motivo === 'preco-baixo') out.precoBaixo.push(linha);
        if (d.acao === 'manter') { if (temFlex) out.manteveCom++; else out.manteveSem++; return; }
        if (aplicar) {
          try {
            const r = await request(`/flex/sites/MLB/items/${id}/v2`, { method: d.acao === 'ligar' ? 'POST' : 'DELETE' });
            if (r && (r.error || r.code)) throw new Error(String(r.message || r.error || r.code));
          } catch (e) { out.erros.push({ ...linha, acao: d.acao, erro: String(e?.message || e).slice(0, 120) }); return; }
        }
        (d.acao === 'ligar' ? out.ligou : out.desligou).push(linha);
      };
      for (let i = 0; i < lista.length; i += 12) await Promise.all(lista.slice(i, i + 12).map((id) => um(id).catch((e) => out.erros.push({ id, erro: String(e?.message || e).slice(0, 120) }))));
      out.aplicado = aplicar;
      out.regra = { entrega: C.entregaCents / 100, margemMin: C.margemMin * 100 };
      return out;
    } finally { rodando = false; }
  }
  return { rodar };
}

module.exports = { MARK, PADRAO, decidirFlex, createMlFlex };
