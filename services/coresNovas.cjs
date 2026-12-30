'use strict';
// cores-novas-v1 (30/12/2026, capa CSRC855G; dono: "corrija e faça ficar automatico"): cor nova que passou pela Entrada, de uma família que
// JÁ está anunciada, entra sozinha no mesmo anúncio:
//   Shopee (cada conta) → rota da família (services/agentShopeeDraft.cjs), que tira da promoção "leve N", põe a cor e recria a promoção;
//   Mercado Livre       → anúncio irmão: mesmo nome de família, categoria, preço e tipo das cores que já estão lá;
//   TikTok              → SKU novo no mesmo produto, com foto por cor.
// Só entra cor da Entrada (30 dias), ativa, com estoque, custo, foto própria e descrição pronta. Preço = o que o anúncio já usa.
// Custo maior que o das irmãs (mais de 5%) não vai: avisa o dono. 3 falhas seguidas no mesmo canal = 1 aviso e para de tentar por 1 dia.
// Desligar: MDV_CORES_NOVAS=0 no .env da API. Olhar sem publicar: GET /agent/monitor/cores-novas (x-agent-key).
const { motivoExclusao, faltaParaAnunciar, travaSoMl } = require('./agentMercadoLivreDraft.cjs');
const { listaNaoPostar } = require('./naoPostar.cjs');

const MARK = 'cores-novas-v1';
const CADA_MS = 10 * 60e3;
const FOLGA_CUSTO = 1.05;
const MAX_TENTATIVAS = 3;
const txt = (v, n = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const json = (v, d) => { if (v == null) return d; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return d; } };
const fotosDe = (p) => json(p.images, []).filter((u) => typeof u === 'string' && /^https:\/\//.test(u));
const corDe = (p) => txt(json(p.specs, {})?.color, 40);

/** Custo da cor nova em relação às irmãs anunciadas: null = pode; texto = motivo. Pura. */
function travaDeCusto(nova, irmas) {
  const custos = irmas.map((x) => Number(x.price_cost) || 0).filter((x) => x > 0);
  if (!custos.length) return 'as cores antigas estão sem custo: não dá para conferir a margem';
  const maior = Math.max(...custos);
  return Number(nova.price_cost) > maior * FOLGA_CUSTO
    ? `custo de R$ ${(Number(nova.price_cost) / 100).toFixed(2)} é maior que o das outras cores (R$ ${(maior / 100).toFixed(2)}): o preço do anúncio pode não dar margem` : null;
}

const ATRIBUTOS_DA_COR = new Set(['COLOR', 'GTIN', 'SELLER_SKU', 'ITEM_CONDITION', 'EMPTY_GTIN_REASON', 'MAIN_COLOR', 'DETAILED_MODEL', 'ALPHANUMERIC_MODEL', 'MPN']);
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Tira do nome da família as cores das irmãs (anúncio antigo: "… Usb Azul" viraria "… Usb Azul Preto"). Pura. */
function nomeSemCor(nome, cores = []) {
  const palavras = txt(nome, 200).split(' '); let mudou = true;
  while (mudou) {
    mudou = false;
    for (const cor of cores) {
      const c = semAcento(cor).split(' ').filter(Boolean); if (!c.length || c.length >= palavras.length) continue;
      const i = palavras.findIndex((_, k) => c.every((x, j) => semAcento(palavras[k + j]) === x));
      if (i >= 0) { palavras.splice(i, c.length); mudou = true; }
    }
  }
  return palavras.join(' ').replace(/[\s,|\-–]+$/, '');
}
/** Anúncio irmão no ML a partir de uma cor que já está lá. Pura. */
function anuncioIrmaoMl(item, p, { cores = [], skus = [], skuPai = '' } = {}) {
  if (!item?.family_name) return { motivo: 'o anúncio das outras cores não é do modelo de família do ML' };
  if (item.catalog_listing === true) return { motivo: 'o anúncio das outras cores é de catálogo' };
  if ((item.variations || []).length) return { motivo: 'o anúncio das outras cores usa variações antigas do ML' };
  const cor = corDe(p); if (!cor) return { motivo: 'a variação não tem cor no cadastro' };
  const fotos = fotosDe(p).slice(0, 10); if (!fotos.length) return { motivo: 'sem foto' };
  const ean = String(p.ean || '').trim();
  const attributes = (item.attributes || []).filter((a) => !ATRIBUTOS_DA_COR.has(a.id) && (a.value_name != null || a.value_id === '-1') && !cores.some((k) => semAcento(k) === semAcento(a.value_name)))
    .map((a) => (skus.some((k) => semAcento(k) === semAcento(a.value_name)) // SKU da irmã gravado no "modelo"
      ? (skuPai ? { id: a.id, value_name: skuPai } : null) : { id: a.id, ...(a.value_id ? { value_id: a.value_id } : {}), value_name: a.value_name })).filter(Boolean);
  attributes.push({ id: 'COLOR', value_name: cor }, { id: 'SELLER_SKU', value_name: String(p.sku) }, /^\d{8,14}$/.test(ean) ? { id: 'GTIN', value_name: ean } : { id: 'EMPTY_GTIN_REASON', value_id: '17055160' });
  return { corpo: { family_name: nomeSemCor(item.family_name, cores), category_id: item.category_id, price: Number(item.price), currency_id: item.currency_id || 'BRL', available_quantity: Math.trunc(Number(p.stock_quantity)),
    buying_mode: 'buy_it_now', condition: item.condition || 'new', listing_type_id: item.listing_type_id, ...(item.channels?.length ? { channels: item.channels } : {}),
    pictures: fotos.map((source) => ({ source })),
    shipping: { mode: item.shipping?.mode || 'me2', local_pick_up: item.shipping?.local_pick_up === true, free_shipping: item.shipping?.free_shipping === true },
    sale_terms: (item.sale_terms || []).filter((t) => /^WARRANTY_/.test(t.id)).map((t) => (t.value_id ? { id: t.id, value_id: t.value_id } : { id: t.id, value_name: t.value_name })), attributes } };
}

/** SKUs do produto do TikTok com as cores novas no fim. A API pede a lista inteira. Pura. */
function skusTikTok(remoto, novas, fotoDe) {
  const atuais = remoto?.skus || [];
  if (!atuais.length || atuais.some((s) => (s.sales_attributes || []).length !== 1 || !/^cor$|^color$/i.test(String(s.sales_attributes[0].name || '')))) return { motivo: 'o produto do TikTok não varia só por cor' };
  const preco = (s) => String(s.price?.sale_price ?? s.price?.tax_exclusive_price ?? s.price?.amount ?? '');
  const modelo = atuais.reduce((m, s) => (Number(preco(s)) > Number(preco(m)) ? s : m), atuais[0]);
  if (!(Number(preco(modelo)) > 0)) return { motivo: 'não li o preço no TikTok' };
  const atributo = modelo.sales_attributes[0];
  const foto = (sku, atual) => { const uri = fotoDe(sku) || atual?.uri; return uri ? { sku_img: { uri } } : {}; };
  const fisico = (s) => ({ ...(s.sku_weight ? { sku_weight: s.sku_weight } : {}), ...(s.sku_dimensions ? { sku_dimensions: s.sku_dimensions } : {}) });
  const comFoto = atuais.every((s) => fotoDe(s.seller_sku) || s.sales_attributes[0].sku_img?.uri) && novas.every((p) => fotoDe(p.sku)); // em todas ou em nenhuma
  const f = (sku, atual) => (comFoto ? foto(sku, atual) : {});
  return { skus: [
    ...atuais.map((s) => ({ id: s.id, seller_sku: s.seller_sku, price: { amount: preco(s), currency: s.price?.currency || 'BRL' }, inventory: (s.inventory || []).map((i) => ({ warehouse_id: i.warehouse_id, quantity: Number(i.quantity) || 0 })),
      sales_attributes: [{ id: s.sales_attributes[0].id, value_id: s.sales_attributes[0].value_id, value_name: s.sales_attributes[0].value_name, ...f(s.seller_sku, s.sales_attributes[0].sku_img) }], ...fisico(s) })),
    ...novas.map((p) => ({ seller_sku: String(p.sku), price: { amount: preco(modelo), currency: modelo.price?.currency || 'BRL' }, inventory: (modelo.inventory || []).slice(0, 1).map((i) => ({ warehouse_id: i.warehouse_id, quantity: Math.max(0, Math.trunc(Number(p.stock_quantity))) })),
      sales_attributes: [{ id: atributo.id, name: atributo.name, value_name: corDe(p), ...f(p.sku) }], ...fisico(modelo) })),
  ] };
}

function createCoresNovas({ pool, ml, tiktok, fotoTikTok, resync = async () => null, logger = console, now = () => Date.now() } = {}) {
  if (!pool || typeof ml !== 'function' || typeof tiktok !== 'function') throw new Error(`${MARK}: falta pool, ml ou tiktok`);
  const q = async (sql, p) => { const [r] = await pool.query(sql, p); return r || []; };
  let app = null, pronto = null, rodando = false;
  const ensure = () => (pronto ||= q(`CREATE TABLE IF NOT EXISTS mdv_cores_novas (product_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL, canal VARCHAR(60) NOT NULL,
    estado VARCHAR(20) NOT NULL, tentativas INT NOT NULL DEFAULT 0, detalhe VARCHAR(400) NULL, atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (product_id, canal)) DEFAULT CHARSET=utf8mb4`).catch((e) => { pronto = null; throw e; }));
  const COLS = 'p.id, p.sku, p.name, p.ean, p.parent_id, p.status, p.stock_quantity, p.price_cost, p.price_retail, p.category_id, p.images, p.image_url, p.specs, p.description, p.is_parent, p.is_combo, p.is_virtual, p.is_gift, COALESCE((SELECT b.name FROM brands b WHERE b.id = p.brand_id LIMIT 1), p.brand) AS brand_name';

  async function contexto() {
    const cats = await q('SELECT id, name, parent_id FROM categories');
    return { categorias: new Map(cats.map((c) => [String(c.id), c])), naoPostar: new Set((await listaNaoPostar(q)).map((x) => String(x.product_id))) }; // sem a lista do dono não publica nada
  }
  /** Famílias com cor nova da Entrada pronta para anunciar e o que falta em cada canal onde as irmãs já estão. Só leitura. */
  async function pendentes({ parentId = null } = {}) {
    await ensure();
    const novas = await q(`SELECT ${COLS} FROM products p WHERE p.parent_id IS NOT NULL AND p.status = 'active' AND COALESCE(p.is_combo, 0) = 0 AND p.stock_quantity > 0 AND p.price_cost > 0
      AND COALESCE(JSON_LENGTH(p.images), 0) > 0 ${parentId ? 'AND p.parent_id = ?' : ''}
      AND EXISTS (SELECT 1 FROM entrada_conferencias ec WHERE ec.product_id = p.id AND ec.criado_em > NOW() - INTERVAL 30 DAY)
      AND NOT EXISTS (SELECT 1 FROM entrada_conferencias ec WHERE ec.product_id = p.id AND ec.descricao_mdv_em IS NULL AND ec.criado_em > NOW() - INTERVAL 1 DAY)
      ORDER BY p.parent_id, p.sku`, parentId ? [parentId] : []);
    if (!novas.length) return [];
    const ctx = await contexto(); const porPai = new Map();
    for (const p of novas) { if (faltaParaAnunciar(p) || motivoExclusao(p, ctx) || !corDe(p)) continue; const k = String(p.parent_id); if (!porPai.has(k)) porPai.set(k, []); porPai.get(k).push(p); }
    const out = [];
    for (const [pai, lista] of porPai) {
      const familia = await q(`SELECT ${COLS} FROM products p WHERE p.parent_id = ? OR p.id = ?`, [pai, pai]);
      const ids = familia.map((x) => String(x.id));
      const sh = await q("SELECT product_id, connection_id, shopee_item_id FROM shopee_products WHERE product_id IN (?) AND shopee_item_id IS NOT NULL AND COALESCE(status, 'active') NOT IN ('deleted', 'removido')", [ids]);
      const mls = await q('SELECT product_id, item_id FROM mercado_livre_products WHERE product_id IN (?)', [ids]);
      const [tt] = await q("SELECT tiktok_product_id, status FROM tiktok_shop_products WHERE product_id = ? AND tiktok_product_id IS NOT NULL LIMIT 1", [pai]);
      const feito = new Map((await q('SELECT product_id, canal, estado, tentativas, atualizado_em FROM mdv_cores_novas WHERE product_id IN (?)', [lista.map((x) => String(x.id))])).map((x) => [`${x.product_id}|${x.canal}`, x]));
      const livre = (p, canal) => { const e = feito.get(`${p.id}|${canal}`); return !e || (e.estado === 'erro' && (Number(e.tentativas) < MAX_TENTATIVAS || now() - new Date(e.atualizado_em).getTime() > 86400e3)) || e.estado === 'espera'; };
      const canais = [];
      const por = (lig, campo, valor) => new Set(lig.filter((x) => String(x[campo]) === valor).map((x) => String(x.product_id)));
      for (const conta of [...new Set(sh.map((x) => String(x.connection_id)))]) {
        const na = por(sh, 'connection_id', conta); const faltam = lista.filter((p) => !na.has(String(p.id)) && livre(p, `shopee:${conta}`));
        if (faltam.length && [...na].some((id) => id !== pai)) canais.push({ canal: `shopee:${conta}`, conta, faltam, irmas: familia.filter((x) => na.has(String(x.id)) && String(x.id) !== pai) });
      }
      { const na = new Set(mls.map((x) => String(x.product_id))); const faltam = lista.filter((p) => !na.has(String(p.id)) && livre(p, 'ml') && !travaSoMl(p));
        if (faltam.length && na.size) canais.push({ canal: 'ml', faltam, irmas: familia.filter((x) => na.has(String(x.id))), itens: mls.map((x) => String(x.item_id)) }); }
      if (tt && String(tt.status).toUpperCase() === 'ACTIVATE') { const faltam = lista.filter((p) => livre(p, 'tiktok')); if (faltam.length) canais.push({ canal: 'tiktok', faltam, produto: String(tt.tiktok_product_id) }); }
      const p0 = familia.find((x) => String(x.id) === pai);
      if (canais.length) out.push({ parentId: pai, sku: String(p0?.sku || ''), nome: txt(p0?.name, 160), canais, familia });
    }
    return out;
  }
  async function marcar(p, canal, estado, detalhe = '') {
    await q(`INSERT INTO mdv_cores_novas (product_id, canal, estado, tentativas, detalhe) VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE estado = VALUES(estado), tentativas = IF(VALUES(estado) = 'erro', IF(tentativas >= ${MAX_TENTATIVAS}, 1, tentativas + 1), 0), detalhe = VALUES(detalhe), atualizado_em = NOW()`, [String(p.id), canal, estado, estado === 'erro' ? 1 : 0, txt(detalhe, 400)]);
    if (estado !== 'erro') return 0;
    return Number((await q('SELECT tentativas FROM mdv_cores_novas WHERE product_id = ? AND canal = ?', [String(p.id), canal]))[0]?.tentativas) || 1;
  }
  const chamar = async (method, url, corpo) => {
    const r = await app.inject({ method, url, headers: { 'x-agent-key': process.env.MDV_MONITOR_KEY || '', 'content-type': 'application/json' }, ...(corpo ? { payload: JSON.stringify(corpo) } : {}) });
    let d = {}; try { d = JSON.parse(r.body || '{}'); } catch {}
    if (r.statusCode >= 300) throw new Error(txt(d.error || `HTTP ${r.statusCode}`)); return d;
  };
  const aprovacao = () => ({ por: 'Dono: cores novas no automático (30/12/2026)', em: new Date(now()).toISOString(), proposta: MARK });

  async function naShopee(fam, c, novas) {
    const r = await chamar('POST', '/agent/monitor/shopee/kit/familia/publicar', { parentId: fam.parentId, tipo: 'variacao', manterPreco: true, contas: [c.conta], aprovacao: aprovacao() });
    const lig = new Set((await q('SELECT product_id FROM shopee_products WHERE connection_id = ? AND product_id IN (?) AND shopee_item_id IS NOT NULL', [c.conta, novas.map((p) => String(p.id))])).map((x) => String(x.product_id)));
    const motivo = (r.erros || [])[0]?.motivo || (r.pulados || []).find((x) => !x.conta || x.conta === c.conta)?.motivo || 'a Shopee não confirmou';
    const espera = /promoção|falta foto|sendo publicado/i.test(motivo) && !(r.erros || []).length;
    const link = (r.atualizados || [])[0]?.link || null;
    return { ok: novas.filter((p) => lig.has(String(p.id))), falhou: novas.filter((p) => !lig.has(String(p.id))).map((p) => ({ p, motivo, espera })), link, aviso: (r.erros || []).map((x) => x.motivo).find((x) => /não voltou/.test(x || '')) };
  }
  async function noMl(fam, c, novas) {
    const json1 = async (path, opt) => (await ml(path, opt)).json();
    const cores = c.irmas.map(corDe).filter(Boolean); const skus = c.irmas.map((x) => String(x.sku));
    const modelos = new Map();
    for (const id of c.itens) { let it; try { it = await json1(`/items/${id}`); } catch { continue; } if (!['active', 'paused'].includes(it.status)) continue;
      const limpo = nomeSemCor(it.family_name, cores) === txt(it.family_name, 200); const atual = modelos.get(it.listing_type_id);
      if (!atual || (limpo && !atual.limpo)) modelos.set(it.listing_type_id, { it, limpo }); } // prefere a irmã sem cor no nome: a nova cai na mesma família
    if (!modelos.size) return { ok: [], falhou: novas.map((p) => ({ p, motivo: 'nenhuma cor antiga com anúncio ativo no ML' })) };
    const eu = (await json1('/users/me')).id; const ok = [], falhou = []; let link = null;
    for (const p of novas) {
      try {
        // nunca cria outro: se a tentativa anterior criou e a resposta se perdeu, acha pelo SKU e só liga
        const vivos = []; // a busca traz também os encerrados: esses não contam
        for (const id of (await json1(`/users/${eu}/items/search?seller_sku=${encodeURIComponent(p.sku)}`)).results || []) { const x = await json1(`/items/${id}`); if (!['closed', 'inactive'].includes(x.status)) vivos.push(id); }
        const criados = [];
        if (vivos.length) criados.push(...vivos);
        else for (const { it } of modelos.values()) {
          const { corpo, motivo } = anuncioIrmaoMl(it, p, { cores, skus, skuPai: fam.sku }); if (motivo) throw new Error(motivo);
          const novo = await json1('/items', { method: 'POST', body: JSON.stringify(corpo) });
          if (!/^MLB\d+$/.test(String(novo?.id || ''))) throw new Error('o ML não devolveu o anúncio');
          criados.push(novo.id); link ||= novo.permalink || null;
          await q("INSERT IGNORE INTO mercado_livre_products (product_id, item_id, variation_id, seller_sku) VALUES (?, ?, '', ?)", [String(p.id), novo.id, String(p.sku)]);
          await ml(`/items/${novo.id}/description`, { method: 'POST', body: JSON.stringify({ plain_text: textoPuro(p.description) }) }).catch((e) => logger.warn?.(`[${MARK}] descrição ${novo.id}: ${txt(e?.message, 160)}`));
        }
        for (const id of criados) await q("INSERT IGNORE INTO mercado_livre_products (product_id, item_id, variation_id, seller_sku) VALUES (?, ?, '', ?)", [String(p.id), id, String(p.sku)]);
        ok.push(p);
      } catch (e) { falhou.push({ p, motivo: txt(e?.message || e, 250) }); }
    }
    return { ok, falhou, link };
  }
  async function noTikTok(fam, c, novas) {
    const caminho = `/product/202309/products/${encodeURIComponent(c.produto)}`;
    const d = (await tiktok({ method: 'GET', pathname: caminho, query: { locale: 'pt-BR' } }))?.data;
    if (String(d?.audit?.status || '').toUpperCase() === 'AUDITING') { // já em análise: pode ser a nossa edição
      return { ok: [], falhou: novas.map((p) => ({ p, motivo: 'o TikTok está analisando o produto', espera: true })) };
    }
    const tem = new Set((d?.skus || []).map((s) => String(s.seller_sku || '').toUpperCase()));
    const ja = novas.filter((p) => tem.has(String(p.sku).toUpperCase())); const faltam = novas.filter((p) => !tem.has(String(p.sku).toUpperCase()));
    if (!faltam.length) return { ok: ja, falhou: [], silencio: true };
    // no TikTok o vínculo é do produto: quem são as irmãs só se sabe lendo o anúncio
    const irmas = fam.familia.filter((x) => tem.has(String(x.sku).toUpperCase())); const parados = []; const podem = [];
    for (const p of faltam) { const t = travaDeCusto(p, irmas); if (t) parados.push({ p, motivo: t, parado: true }); else podem.push(p); }
    if (!podem.length) return { ok: ja, falhou: parados, silencio: true };
    faltam.splice(0, faltam.length, ...podem);
    const uris = new Map(); const porSku = new Map(fam.familia.map((x) => [String(x.sku).toUpperCase(), x]));
    const precisa = [...(d.skus || []).filter((s) => !s.sales_attributes?.[0]?.sku_img?.uri).map((s) => String(s.seller_sku)), ...faltam.map((p) => String(p.sku))];
    for (const sku of precisa) { const u = fotosDe(porSku.get(sku.toUpperCase()) || {})[0]; if (u) { try { uris.set(sku.toUpperCase(), await fotoTikTok(u)); } catch (e) { logger.warn?.(`[${MARK}] foto TikTok ${sku}: ${txt(e?.message, 120)}`); } } }
    const { skus, motivo } = skusTikTok(d, faltam, (sku) => uris.get(String(sku).toUpperCase()));
    if (motivo) return { ok: ja, falhou: [...parados, ...faltam.map((p) => ({ p, motivo }))], silencio: true };
    const r = await tiktok({ method: 'POST', pathname: `${caminho}/partial_edit`, body: { skus } });
    const aceitos = new Set((r?.data?.skus || []).map((s) => String(s.seller_sku || '').toUpperCase()));
    return { ok: [...ja, ...faltam.filter((p) => aceitos.has(String(p.sku).toUpperCase()))], falhou: [...parados, ...faltam.filter((p) => !aceitos.has(String(p.sku).toUpperCase())).map((p) => ({ p, motivo: 'o TikTok não confirmou a cor' }))] };
  }
  const NOME = (canal) => (canal === 'ml' ? 'Mercado Livre' : canal === 'tiktok' ? 'TikTok (em análise)' : canal === 'shopee:primary' ? 'Shopee Mercado do Vale' : 'Shopee Gláucia');

  async function rodarFamilia(fam) {
    const feitas = [], problemas = [], idsOk = new Set();
    for (const c of fam.canais) {
      const novas = [];
      for (const p of c.faltam) { const t = c.canal === 'tiktok' ? null : travaDeCusto(p, c.irmas); if (t) { await marcar(p, c.canal, 'parado', t); problemas.push({ canal: c.canal, sku: p.sku, motivo: t }); } else novas.push(p); }
      if (!novas.length) continue;
      let r;
      try { r = await (c.canal === 'ml' ? noMl : c.canal === 'tiktok' ? noTikTok : naShopee)(fam, c, novas); }
      catch (e) { r = { ok: [], falhou: novas.map((p) => ({ p, motivo: txt(e?.message || e, 250) })) }; }
      for (const p of r.ok) { await marcar(p, c.canal, 'publicado', r.link || ''); idsOk.add(String(p.id)); }
      if (r.ok.length && !r.silencio) feitas.push({ canal: c.canal, cores: r.ok.map(corDe), link: r.link || null });
      for (const f of r.falhou) { const n = await marcar(f.p, c.canal, f.parado ? 'parado' : f.espera ? 'espera' : 'erro', f.motivo); if (f.parado || n >= MAX_TENTATIVAS) problemas.push({ canal: c.canal, sku: f.p.sku, motivo: f.motivo }); }
      if (r.aviso) problemas.push({ canal: c.canal, sku: fam.sku, motivo: r.aviso });
    }
    if (idsOk.size) { try { await resync([...idsOk]); } catch (e) { logger.warn?.(`[${MARK}] resync: ${txt(e?.message, 120)}`); } }
    if (feitas.length) await avisar('resultados', ['🆕 *Cores novas no anúncio*', '', fam.nome, `SKU: ${fam.sku}`, ...feitas.flatMap((f) => ['', `✅ ${NOME(f.canal)}`, f.cores.join(', '), ...(f.link ? [`🔗 ${f.link}`] : [])])]);
    if (problemas.length) await avisar('precisa', ['📥 *Precisa de você*', '', '🎨 *Cor nova que não entrou no anúncio*', '', fam.nome, ...problemas.flatMap((x) => ['', `❌ ${NOME(x.canal)} · ${x.sku}`, `Por quê: ${x.motivo}`]), '', 'O que fazer: confira o motivo. As outras cores seguem normais.']);
    return { parentId: fam.parentId, sku: fam.sku, feitas, problemas };
  }
  const avisar = (grupo, linhas) => chamar('POST', '/agent/monitor/alert', { grupo, text: linhas.join('\n') }).catch((e) => logger.warn?.(`[${MARK}] aviso: ${txt(e?.message, 120)}`));

  async function rodar({ parentId = null, max = 5 } = {}) {
    if (rodando) return { rodando: true };
    rodando = true;
    try {
      await chamar('POST', '/agent/monitor/shopee/promocoes/voltar', {}).catch((e) => logger.warn?.(`[${MARK}] promoções: ${txt(e?.message, 120)}`));
      const out = []; for (const fam of (await pendentes({ parentId })).slice(0, max)) out.push(await rodarFamilia(fam));
      if (out.some((x) => x.feitas.length || x.problemas.length)) logger.info?.(`[${MARK}] ${JSON.stringify(out).slice(0, 1500)}`);
      return { familias: out };
    } finally { rodando = false; }
  }
  function register(fastify, { authorize }) {
    app = fastify;
    const rota = (fn) => async (req, reply) => {
      if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
      reply.header('Cache-Control', 'no-store');
      try { return await fn(req); } catch (e) { logger.error?.(`[${MARK}] ${e?.message || e}`); return reply.code(500).send({ error: 'Falha nas cores novas.' }); }
    };
    fastify.get('/agent/monitor/cores-novas', rota(async (req) => ({ familias: (await pendentes({ parentId: req.query?.parentId || null })).map((f) => ({ parentId: f.parentId, sku: f.sku, nome: f.nome, canais: f.canais.map((c) => ({ canal: c.canal, cores: c.faltam.map((p) => p.sku) })) })) })));
    fastify.post('/agent/monitor/cores-novas/rodar', rota((req) => rodar({ parentId: req.body?.parentId || null })));
    if (process.env.MDV_CORES_NOVAS !== '0' && !process.env.MDV_TESTE) {
      const t = setInterval(() => { rodar().catch((e) => logger.error?.(`[${MARK}] ${e?.message || e}`)); }, CADA_MS); t.unref?.();
    }
  }
  return { pendentes, rodar, register };
}
function textoPuro(h) {
  return String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '\n• ').replace(/<\/(p|h\d|ul|ol|div|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
module.exports = { MARK, createCoresNovas, travaDeCusto, anuncioIrmaoMl, nomeSemCor, skusTikTok, textoPuro };
