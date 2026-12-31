'use strict';
// pausa-prejuizo-v1 (31/12/2026). Dono: "2 sim, temos o agente que vai corrigir automático assim que eu corrigir nas pendências?" / "corrigir nas plataformas e reativar".
// Por quê: anúncio que dá prejuízo com cadastro duvidoso (medida padrão, custo perto do preço) não sobe mais de 60% sozinho e continuava vendendo no prejuízo.
// 1. pausar(): tira do ar o anúncio (Shopee, TikTok, Mercado Livre) só se o cadastro é duvidoso E dá prejuízo pela conta daqui; anota em mdv_pausa_prejuizo.
// 2. retomar() (2 em 2 min): a pessoa corrigiu em Pendências e a correção já foi ao Bling → põe o preço que dá a margem (nunca baixa) → reativa → confere.
// Só volta ao ar o que ESTE serviço pausou. Anúncio na lista "não postar" não volta. 6 falhas = um aviso.
const MARK = 'pausa-prejuizo-v1';
const MARGEM = 20; const AUMENTO_MAX = 2; const MAX_TENTATIVAS = 6;
const fail = (m, statusCode = 400) => Object.assign(new Error(m), { statusCode });
const txt = (v, n = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const json = (v, d) => { if (v == null) return d; if (typeof v !== 'string') return v; try { return JSON.parse(v) ?? d; } catch { return d; } };
const NOME = { ml: 'Mercado Livre', shopee_m: 'Shopee MV', shopee_g: 'Shopee Gláucia', tiktok: 'TikTok' };
const chaveMedidas = (p) => { const d = json(p?.dimensions, {}); return `${Number(d.height_cm) || 0}x${Number(d.width_cm) || 0}x${Number(d.depth_cm) || 0}`; };

/** O que a pessoa confirmou em Pendências e continua valendo: Map id → { medidas, custo }. */
async function conferidos(q, prods) {
  const out = new Map(); const ids = prods.map((p) => String(p.id)); if (!ids.length) return out;
  const ult = new Map(); for (const r of await q("SELECT product_id, campo, depois, reaberto FROM mdv_pendencias WHERE campo IN ('medidas','custo') AND product_id IN (?) ORDER BY id", [ids]).catch(() => [])) if (r?.campo) ult.set(`${r.product_id}:${r.campo}`, Number(r.reaberto) ? null : String(r.depois));
  for (const p of prods) out.set(String(p.id), { medidas: ult.get(`${p.id}:medidas`) === chaveMedidas(p), custo: ult.get(`${p.id}:custo`) === String(Math.round(Number(p.price_cost) || 0)) });
  return out;
}
/** Lucro (centavos) de uma unidade. taxas em R$: { comissao, taxaFixa, frete }. Pura. */
function lucroCents({ precoCents, custoCents, envioCents, impostoPct, taxas }) {
  return Math.round(precoCents - ((Number(taxas.comissao) || 0) + (Number(taxas.taxaFixa) || 0) + (Number(taxas.frete) || 0)) * 100 - precoCents * (Number(impostoPct) || 0) / 100 - envioCents - custoCents);
}
/** Menor preço X,90 >= atual que dá a margem; o atual fica se já dá. null = nem com +200%. taxasEm(precos[]) → [{preco, comissao, taxaFixa, frete}]. */
async function precoCerto(it, taxasEm) {
  const serve = (cents, t) => t && lucroCents({ ...it, precoCents: cents, taxas: t }) >= it.custoCents * MARGEM / 100;
  const [t0] = await taxasEm([it.precoCents / 100]); if (serve(it.precoCents, t0)) return it.precoCents;
  const max = Math.round(it.precoCents * (1 + AUMENTO_MAX)); let c = Math.ceil((it.precoCents + 1 - 90) / 100) * 100 + 90; let lote = [];
  while (c <= max) {
    lote.push(c); c += 100;
    if (lote.length === 12 || c > max) { const ts = await taxasEm(lote.map((x) => x / 100)); for (let i = 0; i < lote.length; i++) if (serve(lote[i], ts[i])) return lote[i]; lote = []; }
  }
  return null;
}

function createPausaPrejuizo({ pool, shopee, tiktok, ml, taxasDoCanal, insumosDe, duvidaCadastro, custosMl, vinculado, mudarPreco, avisar = async () => {}, logger = console, espera = (ms) => new Promise((o) => setTimeout(o, ms)), pausaMs = 400 } = {}) {
  const q = async (sql, p) => { const [r] = await pool.query(sql, p); return r || []; };
  let pronto = null;
  const ensure = () => (pronto ||= q(`CREATE TABLE IF NOT EXISTS mdv_pausa_prejuizo (id BIGINT AUTO_INCREMENT PRIMARY KEY, canal VARCHAR(12) NOT NULL, connection_id VARCHAR(64) NOT NULL DEFAULT '', item_id VARCHAR(40) NOT NULL, product_ids JSON NOT NULL, sku VARCHAR(200) NULL,
    motivo VARCHAR(200) NULL, estado VARCHAR(12) NOT NULL DEFAULT 'pausado', tentativas INT NOT NULL DEFAULT 0, nota VARCHAR(400) NULL, pausado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, voltou_em DATETIME NULL,
    KEY k_item (canal, item_id), KEY k_estado (estado)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { pronto = null; throw e; }));

  /** Anúncio ao vivo: { noAr, pausado, skus: [{ ref, precoCents, promocao }] }. ref = model_id da Shopee ou id do SKU do TikTok. */
  async function ler(canal, conn, itemId) {
    if (canal === 'tiktok') {
      const d = (await tiktok.call({ method: 'GET', pathname: `/product/202309/products/${encodeURIComponent(itemId)}` }))?.data || {};
      return { noAr: d.status === 'ACTIVATE', pausado: d.status === 'SELLER_DEACTIVATED', status: d.status, skus: (d.skus || []).map((s) => ({ ref: String(s.id), sku: txt(s.seller_sku, 120), precoCents: Math.round(Number(s.price?.sale_price ?? s.price?.tax_exclusive_price ?? s.price?.amount) * 100) || 0 })) };
    }
    if (canal === 'ml') {
      const b = await ml.request(`/items/${itemId}?attributes=id,price,status,sub_status,category_id,listing_type_id,variations`); const precos = new Set((b.variations || []).map((v) => Number(v.price))); if (precos.size > 1) throw new Error('variações com preços diferentes');
      return { noAr: b.status === 'active', pausado: b.status === 'paused', status: b.status, categoria: b.category_id, tipo: b.listing_type_id, variacoes: (b.variations || []).map((v) => v.id), skus: [{ ref: '', precoCents: Math.round(Number(b.variations?.[0]?.price ?? b.price) * 100) || 0 }] };
    }
    const r = await shopee.get(conn, '/api/v2/product/get_item_base_info', { item_id_list: itemId }); if (r?.error) throw new Error(`Shopee: ${txt(r.message || r.error, 120)}`);
    const b = r?.response?.item_list?.[0]; if (!b) return { noAr: false, pausado: false, status: 'não encontrado', skus: [] };
    const preco = (x) => { const p = Array.isArray(x?.price_info) ? x.price_info[0] : x?.price_info; return { precoCents: Math.round(Number(p?.original_price) * 100) || 0, promocao: Number(p?.current_price) < Number(p?.original_price) }; };
    let skus = [{ ref: '', ...preco(b) }];
    if (b.has_model === true || Number(b.has_model) === 1) { const m = await shopee.get(conn, '/api/v2/product/get_model_list', { item_id: itemId }); if (m?.error) throw new Error(`Shopee: ${txt(m.message || m.error, 120)}`); skus = (m?.response?.model || []).map((x) => ({ ref: String(x.model_id), ...preco(x) })); }
    return { noAr: b.item_status === 'NORMAL', pausado: b.item_status === 'UNLIST', status: b.item_status, skus };
  }
  async function ligar(canal, conn, itemId, noAr) {
    if (canal === 'tiktok') {
      await tiktok.call({ method: 'POST', pathname: `/product/202309/products/${noAr ? 'activate' : 'deactivate'}`, body: { product_ids: [String(itemId)] } });
      await q('UPDATE tiktok_shop_products SET status = ? WHERE tiktok_product_id = ?', [noAr ? 'ACTIVATE' : 'SELLER_DEACTIVATED', itemId]);
    } else if (canal === 'ml') await ml.request(`/items/${itemId}`, { method: 'PUT', body: JSON.stringify({ status: noAr ? 'active' : 'paused' }) });
    else {
      const u = await shopee.post(conn, '/api/v2/product/unlist_item', { item_list: [{ item_id: Number(itemId), unlist: !noAr }] });
      if (u?.error || (u?.response?.failure_list || []).length) throw new Error(`Shopee: ${txt(u?.message || u?.error || u?.response?.failure_list?.[0]?.failed_reason, 160)}`);
    }
  }
  /** Produtos ligados ao anúncio: [{ id, ref }] (ref vazio = anúncio sem variação). */
  async function ligados(canal, conn, itemId, vivo) {
    if (canal === 'ml') return (await q('SELECT DISTINCT product_id AS id FROM mercado_livre_products WHERE item_id = ?', [itemId])).map((r) => ({ id: String(r.id), ref: '' }));
    if (canal === 'tiktok') {
      const [t] = await q('SELECT product_id AS id FROM tiktok_shop_products WHERE tiktok_product_id = ? LIMIT 1', [itemId]); if (!t) return [];
      const filhos = await q('SELECT id, sku FROM products WHERE parent_id = ?', [t.id]); const por = new Map(filhos.map((f) => [String(f.sku), String(f.id)]));
      return vivo.skus.map((s) => ({ id: por.get(s.sku) || String(t.id), ref: s.ref }));
    }
    const l = (await q(`SELECT product_id AS id, COALESCE(shopee_model_id, 0) AS m FROM shopee_products WHERE shopee_item_id = ? AND ${conn === 'primary' ? "COALESCE(connection_id, '') IN ('', 'primary')" : 'connection_id = ?'}`, conn === 'primary' ? [itemId] : [itemId, conn])).map((r) => ({ id: String(r.id), ref: Number(r.m) > 0 ? String(r.m) : '' }));
    if (vivo.skus.length === 1 && l.length === 1) return [{ id: l[0].id, ref: vivo.skus[0].ref }]; // variação única sem o vínculo da variação
    return l;
  }
  async function conta(canal, vivo, lig) {
    const ids = [...new Set(lig.map((x) => x.id))]; const prods = ids.length ? await q('SELECT id, sku, name, price_cost, price_retail, dimensions, status, is_combo FROM products WHERE id IN (?)', [ids]) : [];
    const env = await insumosDe(ids); const conf = await conferidos(q, prods); const porId = new Map(prods.map((p) => [String(p.id), p])); const regra = canal === 'ml' ? null : await taxasDoCanal(canal);
    const out = [];
    for (const l of lig) {
      const p = porId.get(l.id); const s = vivo.skus.find((x) => x.ref === l.ref) || (l.ref === '' && vivo.skus.length === 1 ? vivo.skus[0] : null); if (!p || !s) continue;
      const e = env.envio[l.id]; const it = { precoCents: s.precoCents, custoCents: Math.round(Number(p.price_cost) || 0), envioCents: Math.max(0, Math.round(Number(e?.custoCents) || 0)), impostoPct: env.impostoPct };
      const taxasEm = canal === 'ml' ? (ps) => custosMl({ categoria: vivo.categoria, listingType: vivo.tipo || 'gold_special', productId: l.id, precos: ps }) : async (ps) => ps.map((x) => regra(x));
      const [t] = s.precoCents > 0 ? await taxasEm([s.precoCents / 100]) : [];
      out.push({ ...l, sku: p.sku, status: p.status, kit: Number(p.is_combo) === 1, promocao: s.promocao, it, taxasEm, duvida: duvidaCadastro(p, e, conf.get(l.id)), lucro: t ? lucroCents({ ...it, taxas: t }) : null });
    }
    return out;
  }
  const emAndamento = new Set();
  async function pausar(b = {}) {
    await ensure(); const canal = String(b.canal || ''); if (!NOME[canal]) throw fail('Canal inválido.');
    const itemId = txt(b.itemId, 40); if (!(canal === 'ml' ? /^MLB\d{1,30}$/ : /^\d{1,30}$/).test(itemId)) throw fail('Anúncio inválido.');
    const conn = canal === 'shopee_m' ? 'primary' : canal === 'shopee_g' ? txt(b.connectionId, 64) : ''; if (canal === 'shopee_g' && (!conn || conn === 'primary')) throw fail('Falta a conta da Shopee.');
    if (!(await vinculado({ canal, itemId, productId: txt(b.productId, 64), connectionId: conn }))) throw fail('Este anúncio não está vinculado a esse produto no MdV.', 404);
    const k = `${canal}|${itemId}`; if (emAndamento.has(k)) throw fail('Já estou neste anúncio.', 409); emAndamento.add(k);
    try {
      const vivo = await ler(canal, conn, itemId); if (!vivo.noAr) return { pausado: false, motivo: `já fora do ar (${vivo.status})` };
      const cs = await conta(canal, vivo, await ligados(canal, conn, itemId, vivo));
      if (!cs.length || cs.length < vivo.skus.length) throw fail('Não reconheci todas as variações do anúncio: não pausei.', 409);
      const semPagina = cs.find((c) => c.status !== 'active' || (c.kit && /custo/.test(c.duvida))); if (semPagina) throw fail(`Não pausei: ${semPagina.sku} não aparece em Pendências para corrigir.`, 409);
      const bom = cs.find((c) => !c.duvida || c.lucro == null || c.lucro >= 0);
      if (bom) throw fail(`Não pausei: ${bom.sku} ${!bom.duvida ? 'tem cadastro confiável' : 'não dá prejuízo'}.`, 409);
      if (b.modo === 'validar') return { pausado: false, validado: true, duvida: cs[0].duvida, lucroCents: Math.min(...cs.map((c) => c.lucro)) };
      await ligar(canal, conn, itemId, false); await espera(pausaMs);
      const d = await ler(canal, conn, itemId); if (d.noAr) throw fail(`${NOME[canal]} não confirmou a pausa.`, 422);
      await q('INSERT INTO mdv_pausa_prejuizo (canal, connection_id, item_id, product_ids, sku, motivo) VALUES (?,?,?,?,?,?)', [canal, conn, itemId, JSON.stringify([...new Set(cs.map((c) => c.id))]), txt(cs.map((c) => c.sku).join(', '), 200), txt(cs[0].duvida, 200)]);
      return { pausado: true, duvida: cs[0].duvida, lucroCents: Math.min(...cs.map((c) => c.lucro)) };
    } finally { emAndamento.delete(k); }
  }
  /** Um anúncio pausado por aqui: devolve null (ainda esperando) ou o que aconteceu. */
  async function voltar(r) {
    const { canal, connection_id: conn, item_id: itemId } = r; const ids = json(r.product_ids, []).map(String);
    if ((await q("SELECT 1 AS x FROM mdv_pendencias WHERE product_id IN (?) AND estado = 'pendente' LIMIT 1", [ids])).length) return null; // a correção ainda está indo ao Bling e aos anúncios
    const prods = await q('SELECT id, sku, price_cost, price_retail, dimensions FROM products WHERE id IN (?)', [ids]); const env = await insumosDe(ids); const conf = await conferidos(q, prods);
    if (prods.length < ids.length || prods.some((p) => duvidaCadastro(p, env.envio[String(p.id)], conf.get(String(p.id))))) return null;
    if ((await q('SELECT 1 AS x FROM marketplace_nao_postar WHERE product_id IN (?) AND liberado = 0 LIMIT 1', [ids])).length) return { estado: 'saiu', nota: 'está na lista "não postar"' };
    const vivo = await ler(canal, conn, itemId); if (!vivo.pausado) return { estado: 'saiu', nota: vivo.noAr ? 'já estava no ar' : `não está mais pausado (${vivo.status})` };
    const cs = await conta(canal, vivo, await ligados(canal, conn, itemId, vivo)); if (!cs.length || cs.length < vivo.skus.length) throw new Error('não reconheci todas as variações');
    const mudou = [];
    for (const c of cs) {
      if (c.promocao) throw new Error('promoção ativa no anúncio: não mudo o preço');
      const novo = await precoCerto(c.it, c.taxasEm); if (novo == null) throw new Error(`${c.sku}: precisaria subir mais de 200% para dar a margem`);
      if (novo > c.it.precoCents) { await mudarPreco({ canal, conn, itemId, ref: c.ref, productId: c.id, sku: c.sku, atual: c.it.precoCents, novo, vivo }); mudou.push(`${(c.it.precoCents / 100).toFixed(2)} → ${(novo / 100).toFixed(2)}`.replace(/\./g, ',')); const s = vivo.skus.find((x) => x.ref === c.ref) || vivo.skus[0]; s.precoCents = novo; }
    }
    await espera(pausaMs); const antes = await ler(canal, conn, itemId);
    for (const c of cs) { const s = antes.skus.find((x) => x.ref === c.ref) || antes.skus[0]; const v = vivo.skus.find((x) => x.ref === c.ref) || vivo.skus[0]; if (s?.precoCents !== v.precoCents) throw new Error('o preço novo não foi confirmado'); }
    await ligar(canal, conn, itemId, true); await espera(pausaMs);
    const d = await ler(canal, conn, itemId); if (d.pausado) throw new Error(`${NOME[canal]} não confirmou a volta`);
    return { estado: 'voltou', nota: mudou.length ? `preço ${mudou.join('; ')}` : 'preço mantido' };
  }
  let rodando = false;
  async function retomar() {
    if (rodando) return { pulou: true }; rodando = true; const res = { voltaram: [], erros: [] };
    try {
      await ensure();
      for (const r of await q("SELECT id, canal, connection_id, item_id, product_ids, sku, tentativas FROM mdv_pausa_prejuizo WHERE estado = 'pausado' ORDER BY id")) {
        try { const x = await voltar(r); if (!x) continue; await q('UPDATE mdv_pausa_prejuizo SET estado = ?, nota = ?, voltou_em = NOW() WHERE id = ?', [x.estado, txt(x.nota, 400), r.id]); if (x.estado === 'voltou') res.voltaram.push({ sku: r.sku, canal: NOME[r.canal], nota: x.nota }); }
        catch (e) {
          const t = Number(r.tentativas) + 1; const acabou = t >= MAX_TENTATIVAS; await q('UPDATE mdv_pausa_prejuizo SET tentativas = ?, nota = ?, estado = ? WHERE id = ?', [t, txt(e?.message, 380), acabou ? 'erro' : 'pausado', r.id]);
          if (acabou) res.erros.push({ sku: r.sku, canal: NOME[r.canal], erro: txt(e?.message, 160) });
        }
        await espera(pausaMs);
      }
      if (res.erros.length) await avisar('precisa', ['📥 *Precisa de você*', '', '⏸️ *Anúncio corrigido que não voltou ao ar*', ...res.erros.slice(0, 10).flatMap((x) => ['', `${x.sku} (${x.canal})`, `Motivo: ${x.erro}`]), '', 'Correção: confira o anúncio na plataforma.']);
      if (res.voltaram.length) logger.log?.(`[${MARK}] voltaram: ${res.voltaram.map((x) => `${x.sku} ${x.canal}`).join('; ')}`);
      return res;
    } finally { rodando = false; }
  }
  async function resumo() { await ensure(); return { itens: await q('SELECT id, canal, item_id, sku, motivo, estado, tentativas, nota, pausado_em, voltou_em FROM mdv_pausa_prejuizo ORDER BY id DESC LIMIT 500') }; }
  function start() { if (process.env.MDV_TESTE || start.on) return; start.on = true; const t = () => retomar().catch((e) => logger.warn?.(`[${MARK}] ${txt(e?.message, 200)}`)); setInterval(t, 120e3).unref?.(); setTimeout(t, 45e3).unref?.(); }
  return { pausar, retomar, resumo, start, ensure };
}
module.exports = { MARK, conferidos, lucroCents, precoCerto, createPausaPrejuizo };
