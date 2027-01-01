'use strict';

// agent-shopee-v1 (09/12/2026, dono: "tudo que temos no mercado livre agora vamos fazer para shopee, so que seguindo as regras e
// valores da shopee"; "tudo nas duas" contas; preço "mesma regra do ML"; fase 2 = produtos simples, sem variação).
// A mesma equipe de anúncios do painel (CCE) monta o rascunho; aqui ficam as rotas que ela usa (chave do monitor):
//   GET  /agent/monitor/shopee/contas                      contas conectadas (MV = primary, e as outras de shopee_shop_connections)
//   GET  /agent/monitor/shopee/candidatos?limite=          produtos simples, ativos, com estoque, sem anúncio em alguma conta
//   GET  /agent/monitor/shopee/base?productId=             cadastro + modelo de anúncio (shopee_templates) + categoria sugerida pela Shopee
//   GET  /agent/monitor/shopee/categoria?categoriaId=      atributos da categoria (obrigatórios e opções)
//   POST /agent/monitor/shopee/custos {preco}              taxa da Shopee para CNPJ (tabela de 01/10/2026)
//   POST /agent/monitor/shopee/publicar {...}              publica nas contas que faltam e liga o anúncio ao produto
// Regras (as mesmas do ML, sem inventar): celular/tablet/IMEI fora; sem estoque, preço, custo ou foto fora; custo >= preço fora;
// produto que já tem anúncio na conta é pulado (vínculo em shopee_products ou shopee_stock_extra_links).
// Publicar exige `aprovacao` {por, em, proposta}: só o dono (ou a aprovação automática do painel) publica.
const crypto = require('node:crypto');
const { listaNaoPostar } = require('./naoPostar.cjs'); // nao-postar-pilhas-v1: lê marketplace_nao_postar
const { motivoExclusao, faltaParaAnunciar, validGtin, ACCESSORY_CATEGORY_IDS } = require('./agentMercadoLivreDraft.cjs');
const { catalogMeasures, estoqueEfetivo, comboColunasSql } = require('./mercadoLivrePublication.cjs');

const MARK = 'agent-shopee-v1';
const PRIMARY = 'primary';
const TITULO_MIN = 10;
const TITULO_MAX = 120;
const DESCRICAO_MIN = 25;
const DESCRICAO_MAX = 3000;
const MAX_FOTOS = 9;
const LIMITE_PADRAO = 20;
const LIMITE_MAXIMO = 100;

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const txt = (v, n = 300) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, n);
const json = (v, d) => { if (v == null) return d; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return d; } };
const reais = (c) => Number((Math.round(Number(c) || 0) / 100).toFixed(2));
const r2 = (v) => Math.round(Number(v) * 100) / 100;
const https = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
// shopee-video-v1 (09/12, dono: "na shopee podemos mandar o video"): vídeo do produto vai junto no anúncio (10–60 s, até 30 MB).
const SEM_GTIN = 'SEM GTIN';
const ehFaltaGtin = (msg) => /gtin/i.test(String(msg || '')) && /mandatory|obrigat/i.test(String(msg || ''));
const VIDEO_MAX_BYTES = 30 * 1024 * 1024;
const VIDEO_HOSTS = /(^|\.)(mercadodovale\.com\.br|xiaomipetrolina\.com\.br)$/i;
/** Endereços possíveis do vídeo do produto, na ordem: vídeo de marketing, vídeo do cadastro, vídeo pelo SKU. Pura. */
function videosCandidatos(row = {}) {
  const l = [row.marketing_video_url, row.video_url];
  const sku = String(row.sku || '').trim().replace(/\s+/g, '');
  if (sku) l.push(`https://videos.mercadodovale.com.br/${encodeURIComponent(sku)}.mp4`);
  return [...new Set(l.map((u) => String(u || '').trim()).filter((u) => { try { const x = new URL(u); return x.protocol === 'https:' && VIDEO_HOSTS.test(x.hostname); } catch { return false; } }))];
}
const semAcento = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// shopee-trava-fone-apple-v1 (dono 17/12/2026 00:34, "Faça os 2"): a Shopee removeu os 2 anúncios do kit FOIPBRAK3 (fone Lightning
// "compatível com iPhone") por "[110] suspeita de irregularidades". Fone de ouvido com Lightning/iPhone/Apple não vai mais para a Shopee
// (avulso, kit e família). ML e TikTok continuam como estão.
function travaShopee(row) {
  const n = semAcento(`${row?.name || ''} ${row?.sku || ''}`);
  if (/\b(fone|fones|earphone|earpod|headset|auricular)/.test(n) && /(lightning|iphone|apple|\bios\b)/.test(n)) return 'fone com Lightning/iPhone: a Shopee removeu o kit FOIPBRAK3 por suspeita de irregularidade (trava do dono 17/12)';
  return '';
}

/** Taxa da Shopee para vendedor CNPJ (Política de Comissão, atualizada em 01/10/2026). Pura. preco em reais.
 *  até R$ 79,99: 20% + R$ 4,50 (abaixo de R$ 9: a parte fixa vira metade do preço); R$ 80–99,99: 14% + R$ 16;
 *  R$ 100–199,99: 14% + R$ 20; R$ 200 ou mais: 14% + R$ 26. */
function taxaShopee(preco) {
  const p = r2(preco);
  if (!(p > 0)) return { comissao: 0, taxaFixa: 0, total: 0, liquido: 0, faixa: 'sem preço' };
  let pct; let fixa; let faixa;
  if (p < 80) { pct = 0.2; fixa = p < 9 ? r2(p / 2) : 4.5; faixa = p < 9 ? 'abaixo de R$ 9' : 'até R$ 79,99'; }
  else if (p < 100) { pct = 0.14; fixa = 16; faixa = 'R$ 80 a 99,99'; }
  else if (p < 200) { pct = 0.14; fixa = 20; faixa = 'R$ 100 a 199,99'; }
  else { pct = 0.14; fixa = 26; faixa = 'R$ 200 ou mais'; }
  const comissao = r2(p * pct);
  const total = r2(comissao + fixa);
  return { comissao, taxaFixa: fixa, total, liquido: r2(p - total), percentual: pct * 100, faixa };
}

/** Problemas do rascunho que a Shopee recusaria (ou que as regras da loja não deixam). Pura. Devolve [{campo, motivo}]. */
function problemasRascunho(r = {}) {
  const out = [];
  const titulo = txt(r.titulo, 500);
  if (titulo.length < TITULO_MIN) out.push({ campo: 'titulo', motivo: `título com menos de ${TITULO_MIN} letras` });
  if (titulo.length > TITULO_MAX) out.push({ campo: 'titulo', motivo: `título com mais de ${TITULO_MAX} letras (${titulo.length})` });
  if (/\b(original|oficial)\b/i.test(titulo)) out.push({ campo: 'titulo', motivo: '"original"/"oficial" no título (a Shopee derruba sem comprovação)' });
  const desc = String(r.descricao || '').trim();
  if (desc.length < DESCRICAO_MIN) out.push({ campo: 'descricao', motivo: `descrição com menos de ${DESCRICAO_MIN} letras` });
  if (desc.length > DESCRICAO_MAX) out.push({ campo: 'descricao', motivo: `descrição com mais de ${DESCRICAO_MAX} letras (${desc.length})` });
  if (/<[a-z][^>]*>/i.test(desc)) out.push({ campo: 'descricao', motivo: 'descrição com HTML (a Shopee aceita só texto)' });
  if (/https?:\/\/|www\./i.test(desc)) out.push({ campo: 'descricao', motivo: 'link na descrição (a Shopee proíbe)' });
  if (!(Number(r.preco) > 0)) out.push({ campo: 'preco', motivo: 'sem preço' });
  if (!(Number(r.categoriaId) > 0)) out.push({ campo: 'categoriaId', motivo: 'sem categoria da Shopee' });
  if (!(Array.isArray(r.fotos) && r.fotos.some(https))) out.push({ campo: 'fotos', motivo: 'sem foto' });
  if (!(Number(r.pesoKg) > 0)) out.push({ campo: 'pesoKg', motivo: 'sem peso' });
  return out;
}

/** Atributos da árvore da Shopee (get_attribute_tree) em lista simples, com os filhos. Pura. */
function atributosDaArvore(resp) {
  const lista = resp?.response?.list?.[0]?.attribute_tree || resp?.list?.[0]?.attribute_tree || [];
  const nomePt = (x) => (Array.isArray(x?.multi_lang) ? x.multi_lang.find((l) => /pt/i.test(l.language))?.value : '') || x?.display_attribute_name || x?.name || '';
  const out = [];
  const visitar = (a, pai = null) => {
    if (!a?.attribute_id) return;
    const opcoes = (a.attribute_value_list || []).map((v) => ({ valueId: Number(v.value_id), nome: txt(v.name, 120), nomePt: txt(nomePt(v), 120) }));
    out.push({ attributeId: Number(a.attribute_id), nome: txt(a.name, 120), nomePt: txt(nomePt(a), 120), obrigatorio: a.mandatory === true || a.is_mandatory === true,
      tipoEntrada: Number(a.attribute_info?.input_type) || 0, opcoes, ...(pai ? { pai } : {}),
      // shopee-attr-unit-v1: format_type 2 = número + unidade (value_unit separado); validação 1 = inteiro, 3 = decimal
      formato: Number(a.attribute_info?.format_type) || 1, validacao: Number(a.attribute_info?.input_validation_type) || 0,
      unidades: (a.attribute_info?.attribute_unit_list || []).map(String) });
    for (const v of a.attribute_value_list || []) for (const f of v.child_attribute_list || []) visitar(f, { attributeId: Number(a.attribute_id), valueId: Number(v.value_id) });
  };
  for (const a of lista) visitar(a);
  return out;
}

/** Um valor (texto do modelo de anúncio ou da IA) para o formato do add_item. Pura.
 *  Com opções: a opção cujo nome (inglês ou português) bate; sem opção que bata e entrada livre aceita: valor próprio; senão null. */
function valorDoAtributo(attr, valor) {
  const bruto = Array.isArray(valor) ? valor[0] : valor;
  const v = txt(bruto, 200);
  if (!attr || !v) return null;
  const alvo = semAcento(v);
  const op = (attr.opcoes || []).find((o) => semAcento(o.nome) === alvo || semAcento(o.nomePt) === alvo);
  if (op) return { attribute_id: attr.attributeId, attribute_value_list: [{ value_id: op.valueId }] };
  // input_type 1 = só lista; 2 = lista ou texto; 3 = texto livre; 4/5 = múltipla
  const livre = [2, 3, 5].includes(attr.tipoEntrada) || !(attr.opcoes || []).length;
  if (!livre) return null;
  // shopee-attr-unit-v1 (09/12, #356 recusado: "Your attribute info is invalid"): número e unidade vão separados
  if (attr.formato === 2 && (attr.unidades || []).length) {
    const m = String(v).replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
    if (!m) return null;
    const un = attr.unidades.find((u) => semAcento(u) === semAcento(m[2])) || (m[2] ? null : attr.unidades.find((u) => /^piece$/i.test(u)) || attr.unidades[0]);
    if (!un) return null;
    return { attribute_id: attr.attributeId, attribute_value_list: [{ value_id: 0, original_value_name: m[1], value_unit: un }] };
  }
  if (attr.validacao === 1 || attr.validacao === 3) {
    const n = String(v).replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0];
    if (!n) return null;
    return { attribute_id: attr.attributeId, attribute_value_list: [{ value_id: 0, original_value_name: attr.validacao === 1 ? String(Math.round(Number(n))) : n }] };
  }
  return { attribute_id: attr.attributeId, attribute_value_list: [{ value_id: 0, original_value_name: v }] };
  return null;
}

/** Monta attribute_list: o que o rascunho trouxe ({attributeId: valor}) e, por baixo, os padrões do modelo. Pura.
 *  Devolve { lista, faltando: [nomes obrigatórios sem valor] }. Atributo filho só entra se o pai tiver a opção dele. */
function montarAtributos(arvore = [], valores = {}, padroes = {}) {
  const lista = []; const escolhido = new Map();
  for (const a of arvore.filter((x) => !x.pai)) {
    const v = valores[a.attributeId] ?? valores[String(a.attributeId)] ?? padroes[a.attributeId] ?? padroes[String(a.attributeId)];
    const item = valorDoAtributo(a, v);
    if (item) { lista.push(item); escolhido.set(a.attributeId, item.attribute_value_list[0].value_id); }
  }
  for (const a of arvore.filter((x) => x.pai)) {
    if (escolhido.get(a.pai.attributeId) !== a.pai.valueId) continue;
    const v = valores[a.attributeId] ?? valores[String(a.attributeId)] ?? padroes[a.attributeId] ?? padroes[String(a.attributeId)];
    const item = valorDoAtributo(a, v);
    if (item) { lista.push(item); escolhido.set(a.attributeId, item.attribute_value_list[0].value_id); }
  }
  const faltando = arvore.filter((a) => a.obrigatorio && !escolhido.has(a.attributeId) && (!a.pai || escolhido.get(a.pai.attributeId) === a.pai.valueId))
    .map((a) => a.nomePt || a.nome);
  return { lista, faltando };
}

/** Modelo de anúncio que vale para o produto (o de maior prioridade cujas regras batem; "Defaults universais" não tem regra). Pura. */
function modeloDoProduto(modelos = [], produto = {}) {
  const nome = semAcento(produto.nome); const sku = semAcento(produto.sku);
  const bate = (m) => {
    const r = json(m.rules, {}) || {};
    const tem = (lista, alvo) => !Array.isArray(lista) || !lista.length || lista.some((t) => alvo.includes(semAcento(t)));
    if (r.categoryId && String(r.categoryId) !== String(produto.categoriaMdvId || '')) return false;
    return tem(r.nameIncludes, nome) || (Array.isArray(r.skuIncludes) && r.skuIncludes.length && tem(r.skuIncludes, sku));
  };
  const ativos = modelos.filter((m) => Number(m.active) === 1 || m.active === true).sort((a, b) => Number(b.priority) - Number(a.priority));
  const universais = ativos.filter((m) => !Object.keys(json(m.rules, {}) || {}).length);
  const especifico = ativos.find((m) => Object.keys(json(m.rules, {}) || {}).length && bate(m)) || null;
  const padroes = {};
  for (const m of [...universais].reverse()) Object.assign(padroes, json(m.attribute_defaults, {}) || {});
  if (especifico) Object.assign(padroes, json(especifico.attribute_defaults, {}) || {});
  const termos = [...ativos.flatMap((m) => json(m.dangerous_terms, []) || [])].filter((t) => t && t.active !== false);
  const preencher = (t) => String(t || '').replace(/\{sku\}/g, produto.sku || '').replace(/\{nome\}/g, produto.nome || '');
  for (const k of Object.keys(padroes)) padroes[k] = Array.isArray(padroes[k]) ? padroes[k].map(preencher) : preencher(padroes[k]);
  return { nome: especifico?.name || universais[0]?.name || null, categoriaId: Number(especifico?.shopee_category_id) || null, padroes, termos };
}

const PRODUTO_SQL = `p.id, p.sku, p.name, p.ean, p.price_retail, p.price_cost, p.stock_quantity, p.status, p.is_parent, p.is_virtual,
  p.is_gift, p.is_combo, ${comboColunasSql('p')}, p.category_id, p.parent_id, p.images, p.image_url, p.specs, p.company_id,
  COALESCE((SELECT b.name FROM brands b WHERE b.id = p.brand_id LIMIT 1), NULLIF(p.brand, '')) AS brand_name`;

function createAgentShopee({ pool, shopee, uploadImages, resync = async () => null, fetchImpl = globalThis.fetch, logger = console, now = () => Date.now(), pausaPromoMs = 5000, pausaVariacaoMs = 3000, acessorios = ACCESSORY_CATEGORY_IDS,
  mlGet = async (path) => (await require('./mercadoLivreServer.cjs').mlRequest(pool, path)).json() } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error(`${MARK}: falta pool`);
  if (typeof shopee !== 'function') throw new Error(`${MARK}: falta o cliente da Shopee`);
  const q = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
  let pronto = null;
  const ensure = () => (pronto ||= q(`CREATE TABLE IF NOT EXISTS mdv_shopee_publicacoes (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, product_id VARCHAR(64) NOT NULL, sku VARCHAR(80) NULL, connection_id VARCHAR(80) NOT NULL,
      shopee_item_id BIGINT NULL, preco DECIMAL(10,2) NULL, titulo VARCHAR(200) NULL, estado VARCHAR(20) NOT NULL, erro VARCHAR(500) NULL,
      aprovacao JSON NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_msp_prod (product_id)) DEFAULT CHARSET=utf8mb4`).catch((e) => { pronto = null; throw e; }));

  // shopee-medidas-v1 (13/12/2026, Nº 1682: "Parcel size is required" na #721, película sem medidas no cadastro): como o peso (#628),
  // sem medidas no cadastro usa as de um produto parecido (mesma categoria, mesmo começo do nome) e grava no cadastro (só se estiver vazio).
  async function medidasDoProduto(row) {
    const m = catalogMeasures(row);
    if (m.height || !row?.id) return m;
    const prefixo = String(row.name || '').trim().split(/\s+/).slice(0, 3).join(' ');
    const cand = await q(`SELECT p.id, p.name, p.dimensions FROM products p WHERE p.id <> ? AND p.category_id <=> ? AND p.dimensions IS NOT NULL
      ORDER BY (p.name LIKE ?) DESC LIMIT 30`, [String(row.id), row.category_id ?? null, `${prefixo}%`]).catch(() => []);
    const achado = cand.map((c) => ({ c, x: catalogMeasures({ dimensions: c.dimensions }) })).find((y) => y.x.height);
    if (!achado) return m;
    const d = typeof achado.c.dimensions === 'string' ? json(achado.c.dimensions, null) : achado.c.dimensions;
    await q("UPDATE products SET dimensions = ? WHERE id = ? AND (dimensions IS NULL OR JSON_TYPE(dimensions) <> 'OBJECT')", [JSON.stringify(d), String(row.id)]).catch((e) => logger.warn?.(`[${MARK}] medidas:`, txt(e?.message || e, 120)));
    logger.info?.(`[${MARK}] medidas de ${row.sku} copiadas de "${txt(achado.c.name, 80)}"`);
    return { ...m, height: achado.x.height, width: achado.x.width, length: achado.x.length, copiadoDe: txt(achado.c.name, 120) };
  }
  async function contas() {
    let outras = [];
    try { outras = await q("SELECT id, COALESCE(NULLIF(display_name,''), id) AS nome FROM shopee_shop_connections WHERE COALESCE(active, 1) = 1"); }
    catch { try { outras = await q('SELECT DISTINCT connection_id AS id, connection_id AS nome FROM shopee_products WHERE connection_id <> ?', [PRIMARY]); } catch { outras = []; } }
    return [{ id: PRIMARY, nome: 'Shopee MV' }, ...outras.filter((c) => c.id && c.id !== PRIMARY).map((c) => ({ id: String(c.id), nome: txt(c.nome, 80) }))];
  }
  async function contexto() {
    const cats = await q('SELECT id, name, parent_id FROM categories');
    const uni = await q('SELECT product_id, COUNT(*) AS n FROM units GROUP BY product_id');
    const np = await listaNaoPostar(q); // nao-postar-v1
    return { acessorios: new Set([...acessorios].map(String)), categorias: new Map(cats.map((c) => [String(c.id), c])), unidades: new Map(uni.map((u) => [String(u.product_id), Number(u.n)])), naoPostar: new Set(np.map((x) => String(x.product_id))) };
  }
  async function vinculos() {
    const a = await q('SELECT product_id, connection_id FROM shopee_products');
    let b = []; try { b = await q('SELECT product_id, connection_id FROM shopee_stock_extra_links'); } catch {}
    const m = new Map();
    for (const r of [...a, ...b]) { const k = String(r.product_id); if (!m.has(k)) m.set(k, new Set()); m.get(k).add(String(r.connection_id || PRIMARY)); }
    return m;
  }
  const fotosDe = (row) => { const l = json(row.images, []); const f = (Array.isArray(l) ? l : []).filter((u) => typeof u === 'string' && https(u)); if (!f.length && https(row.image_url)) f.push(row.image_url); return f; };

  const emAndamento = new Set(); // shopee-kit-v1 (09/12, kits repetidos): mesmo produto + conta não publica duas vezes ao mesmo tempo
  let app = null; // fastify (register): o envio do vídeo usa a rota do catálogo (/api/shopee-catalog?action=upload_video), que já parte e espera a Shopee processar
  /** Primeiro vídeo do produto que existe (HEAD 200, video/*, até 30 MB); '' se não tiver. */
  async function videoDoProduto(row) {
    for (const u of videosCandidatos(row)) {
      try {
        const r = await fetchImpl(u, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(8000) });
        const tam = Number(r.headers.get('content-length')) || 0;
        if (r.ok && /^video\//i.test(r.headers.get('content-type') || '') && (!tam || tam <= VIDEO_MAX_BYTES)) return u;
      } catch {}
    }
    return '';
  }
  /** Sobe o vídeo na conta e devolve o video_upload_id (já processado pela Shopee). Erro = motivo em texto. */
  async function subirVideo(conta, url) {
    if (!app?.inject) throw new Error('envio de vídeo indisponível');
    const chave = process.env.SYNC_SECRET || '';
    if (!chave) throw new Error('envio de vídeo sem chave');
    const res = await app.inject({ method: 'POST', url: `/api/shopee-catalog?action=upload_video${conta === PRIMARY ? '' : `&connection_id=${encodeURIComponent(conta)}`}`,
      headers: { 'x-sync-key': chave, 'content-type': 'application/json' }, payload: JSON.stringify({ video_url: url }) });
    let d = {}; try { d = JSON.parse(res.body || '{}'); } catch {}
    const id = d?.response?.video_upload_id;
    if (res.statusCode !== 200 || d.error || !id) throw new Error(txt(d.message || d.error || `HTTP ${res.statusCode}`, 200));
    return String(id);
  }
  /** shopee-video-v1: põe o vídeo do produto nos anúncios dele que já existem (todas as contas ou as pedidas). */
  async function videoEmAnuncios(body = {}) {
    const id = String(body.productId || '').trim();
    if (!/^[0-9a-z-]{1,36}$/i.test(id)) throw fail('Informe o productId.');
    const rows = await q('SELECT id, sku, video_url, marketing_video_url FROM products WHERE id = ?', [id]);
    if (!rows.length) throw fail('Produto não encontrado.', 404);
    let url = await videoDoProduto(rows[0]);
    if (!url) { // kit-video-produto-v1: kit de um produto só usa o vídeo do produto
      const f = await q(`SELECT p.id, p.sku, p.video_url, p.marketing_video_url FROM products p WHERE p.id = (SELECT MIN(c.child_product_id) FROM product_combos c WHERE c.combo_product_id = ?
        HAVING COUNT(DISTINCT c.child_product_id) = 1)`, [id]).catch(() => []);
      if (f[0]) url = await videoDoProduto(f[0]);
    }
    if (!url) return { productId: id, video: '', atualizados: [], erros: [], motivo: 'produto sem vídeo' };
    const pedidas = Array.isArray(body.contas) && body.contas.length ? new Set(body.contas.map(String)) : null;
    const itens = (await q('SELECT DISTINCT connection_id, shopee_item_id FROM shopee_products WHERE product_id = ? AND shopee_item_id IS NOT NULL', [id]))
      .map((x) => ({ conta: String(x.connection_id || PRIMARY), itemId: Number(x.shopee_item_id) })).filter((x) => x.itemId && (!pedidas || pedidas.has(x.conta)));
    const out = { productId: id, video: url, atualizados: [], erros: [] };
    for (const x of itens) {
      try {
        const vid = await subirVideo(x.conta, url);
        const resp = await shopee(x.conta, 'POST', '/api/v2/product/update_item', { item_id: x.itemId, video_upload_id: [vid] });
        if (resp?.error && ehFaltaGtin(resp.message)) {
          // shopee-sem-gtin-v1: a Shopee não deixa editar anúncio sem GTIN; marca "SEM GTIN" (no anúncio e nas variações) pela rota do catálogo
          const res = await app.inject({ method: 'POST', url: `/api/shopee-catalog?action=update_item${x.conta === PRIMARY ? '' : `&connection_id=${encodeURIComponent(x.conta)}`}`,
            headers: { 'x-sync-key': process.env.SYNC_SECRET || '', 'content-type': 'application/json' }, payload: JSON.stringify({ item_id: x.itemId, video_upload_id: [vid], gtin_code: SEM_GTIN }) });
          let d = {}; try { d = JSON.parse(res.body || '{}'); } catch {}
          const dd = d?.data && !d.response ? d.data : d;
          if (res.statusCode !== 200 || dd?.error) throw new Error(txt(dd?.message || dd?.error || `HTTP ${res.statusCode}`, 200));
          x.semGtin = true;
        } else if (resp?.error) throw new Error(txt(resp.message || resp.error, 200));
        out.atualizados.push(x);
        cacheVideoItem.delete(`${x.conta}:${x.itemId}`); // video-plataformas-v1: a janela confere de novo
      } catch (e) { out.erros.push({ ...x, motivo: txt(e?.message || e, 200) }); }
    }
    return out;
  }

  /** grupo-resultado-fica-v1: link público do anúncio (https://shopee.com.br/product/<loja>/<item>); '' sem o id da loja. */
  const lojas = new Map();
  async function linkDoAnuncio(conta, itemId) {
    if (!lojas.has(conta)) {
      const rows = await (conta === PRIMARY
        ? q("SELECT shopee_shop_id FROM company_settings WHERE shopee_shop_id IS NOT NULL AND shopee_shop_id <> '' LIMIT 1")
        : q('SELECT shopee_shop_id FROM shopee_shop_connections WHERE id = ? LIMIT 1', [conta])).catch(() => []);
      lojas.set(conta, String(rows[0]?.shopee_shop_id || ''));
    }
    const loja = lojas.get(conta);
    return /^\d+$/.test(loja) && /^\d+$/.test(String(itemId)) ? `https://shopee.com.br/product/${loja}/${itemId}` : '';
  }

  async function candidatos(query = {}) {
    const pedido = Number.parseInt(query.limite, 10);
    const limite = Number.isFinite(pedido) && pedido > 0 ? Math.min(pedido, LIMITE_MAXIMO) : LIMITE_PADRAO;
    const ctx = await contexto(); const links = await vinculos(); const todas = (await contas()).map((c) => c.id);
    const vendas = await q(`SELECT si.product_id, SUM(si.quantity) AS qtd FROM sale_items si JOIN sales s ON s.id = si.sale_id
      WHERE s.created_at >= ? AND s.payment_status = 'paid' GROUP BY si.product_id`, [new Date(now() - 30 * 86400e3).toISOString().slice(0, 19).replace('T', ' ')]);
    const vendidos = new Map(vendas.map((v) => [String(v.product_id), Math.max(0, Math.round(Number(v.qtd) || 0))]));
    // fase 2 (dono): só produto simples — sem pai e sem ser variação de uma família; combo fica para a fase 3 (kits)
    const rows = await q(`SELECT ${PRODUTO_SQL} FROM products p WHERE p.status = 'active' AND COALESCE(p.is_parent, 0) = 0
      AND p.parent_id IS NULL AND COALESCE(p.is_combo, 0) = 0 AND p.stock_quantity > 0
      AND NOT EXISTS (SELECT 1 FROM entrada_conferencias ec WHERE ec.product_id = p.id AND ec.descricao_mdv_em IS NULL AND ec.criado_em > NOW() - INTERVAL 1 DAY)`); // entrada-descricao-v1: espera a Débora corrigir a descrição do MdV
    // shopee-kit-v1: peça de kit/combo primeiro (sem ela o kit não nasce na conta)
    const pecasKit = new Set((await q(`SELECT DISTINCT pc.child_product_id AS id FROM product_combos pc JOIN products k ON k.id = pc.combo_product_id
      WHERE k.status = 'active' AND COALESCE(pc.component_type, 'fixed') = 'fixed'`).catch(() => [])).map((x) => String(x.id)));
    // novos-primeiro-v1 (dono 16/12, LEY-28K3: "continua sem postar"): o que entrou pela Entrada nos últimos 7 dias (e os kits dele) passa na frente
    const novos = new Set((await q(`SELECT ec.product_id AS id FROM entrada_conferencias ec WHERE ec.criado_em > NOW() - INTERVAL 7 DAY
      UNION SELECT pc.combo_product_id FROM product_combos pc JOIN entrada_conferencias ec ON ec.product_id = pc.child_product_id WHERE ec.criado_em > NOW() - INTERVAL 7 DAY`).catch(() => [])).map((x) => String(x.id)));
    return rows.filter((r) => !faltaParaAnunciar(r) && !motivoExclusao(r, ctx) && !travaShopee(r))
      .map((r) => ({ r, faltam: todas.filter((c) => !(links.get(String(r.id)) || new Set()).has(c)), vendas30d: vendidos.get(String(r.id)) || 0, peca: pecasKit.has(String(r.id)) }))
      .filter((x) => x.faltam.length)
      .sort((a, b) => (Number(novos.has(String(b.r.id))) - Number(novos.has(String(a.r.id)))) || (Number(b.peca) - Number(a.peca)) || (b.vendas30d - a.vendas30d) || (Number(b.r.stock_quantity) - Number(a.r.stock_quantity)) || String(a.r.sku).localeCompare(String(b.r.sku)))
      .slice(0, limite)
      .map(({ r, faltam, vendas30d, peca }) => ({ pecaDeKit: peca, productId: String(r.id), sku: String(r.sku), nome: txt(r.name, 300), marca: txt(r.brand_name, 120) || null,
        preco: reais(r.price_retail), custo: reais(r.price_cost), estoque: estoqueEfetivo(r), fotos: fotosDe(r), vendas30d, contasFaltando: faltam,
        categoriaMdv: txt(ctx.categorias.get(String(r.category_id || ''))?.name, 80) || null }));
  }

  async function produto(productId, { kit = false, variacao = false } = {}) {
    const id = String(productId || '').trim();
    if (!/^[0-9a-z-]{1,36}$/i.test(id)) throw fail('Informe o productId.');
    const rows = await q(`SELECT ${PRODUTO_SQL}, p.description, p.weight_kg, p.dimensions, p.video_url, p.marketing_video_url FROM products p WHERE p.id = ?`, [id]);
    if (!rows.length) throw fail('Produto não encontrado.', 404);
    const row = rows[0];
    const motivo = motivoExclusao(row, await contexto());
    if (motivo) throw fail(`Produto fora da equipe de anúncios: ${motivo} (celular, tablet e IMEI não são publicados).`, 409);
    { const t = travaShopee(row); if (t) throw fail(`Produto travado na Shopee: ${t}.`, 409); } // shopee-trava-fone-apple-v1
    const falta = faltaParaAnunciar(row);
    if (falta) throw fail(`Produto ainda não pode virar anúncio: ${falta}.`, 409);
    if (kit && !Number(row.is_combo)) throw fail('Produto não é kit/combo.', 409);
    if (variacao && (!row.parent_id || Number(row.is_combo))) throw fail('Não é uma cor de família (variação).', 409); // shopee-familia-capa-v1
    if (!kit && !variacao && (row.parent_id || Number(row.is_combo))) throw fail('Variação ou kit: use a rota do kit (kit/publicar) ou fica para a próxima fase.', 409);
    return row;
  }

  // shopee-categoria-folha-v1 (13/12/2026, Nº 1839 "Invalid category: should use leaf category"): a Shopee só aceita a última categoria
  // da árvore. Árvore em cache (12 h); categoria com filhas vira a recomendada pelo nome que fica debaixo dela (ou a 1ª recomendada).
  let arvCache = null;
  async function arvoreCategorias() {
    if (arvCache && Date.now() - arvCache.em < 12 * 3600e3) return arvCache.m;
    const r = await shopee(PRIMARY, 'GET', '/api/v2/product/get_category', { language: 'pt-br' });
    const m = new Map((r?.response?.category_list || []).map((c) => [Number(c.category_id), { pai: Number(c.parent_category_id) || 0, filhas: !!c.has_children }]));
    if (m.size) arvCache = { em: Date.now(), m };
    return m;
  }
  async function ehFolha(id) { try { const m = await arvoreCategorias(); const c = m.get(Number(id)); return c ? !c.filhas : true; } catch { return true; } }
  async function folha(id, nome) {
    id = Number(id) || 0;
    let m; try { m = await arvoreCategorias(); } catch { return id || null; }
    if (id && !(m.get(id)?.filhas)) return id;
    let recs = [];
    try { const r = await shopee(PRIMARY, 'GET', '/api/v2/product/category_recommend', { item_name: String(nome || '').slice(0, TITULO_MAX) }); recs = (r?.response?.category_id || []).map(Number).filter((x) => x > 0 && !m.get(x)?.filhas); } catch {}
    const debaixo = (c) => { for (let x = c, n = 0; x && n < 10; x = m.get(x)?.pai, n++) if (x === id) return true; return false; };
    return recs.find(debaixo) || recs[0] || id || null;
  }
  async function exigirFolha(id) {
    if (await ehFolha(id)) return;
    throw fail(`A categoria ${id} da Shopee não é a última da árvore ("should use leaf category"): o Caio precisa escolher a categoria final.`, 422);
  }

  async function categoria(query = {}) {
    const id = Number(query.categoriaId);
    if (!(id > 0)) throw fail('Informe a categoriaId da Shopee.');
    const r = await shopee(PRIMARY, 'GET', '/api/v2/product/get_attribute_tree', { category_id_list: id, language: 'pt-BR' });
    if (r?.error) throw fail(`Shopee: ${txt(r.message || r.error, 200)}`, 502);
    const atributos = atributosDaArvore(r);
    return { categoriaId: id, atributos, obrigatorios: atributos.filter((a) => a.obrigatorio && !a.pai).map((a) => a.nomePt || a.nome) };
  }

  async function base(query = {}) {
    const row = await produto(query.productId, { variacao: String(query.variacao || '') === '1' }); // shopee-familia-capa-v1: cor de família (Caio monta categoria/atributos)
    const links = (await vinculos()).get(String(row.id)) || new Set();
    const todas = await contas();
    const modelos = await q('SELECT name, priority, active, rules, attribute_defaults, shopee_category_id, dangerous_terms FROM shopee_templates').catch(() => []);
    const p = { nome: txt(row.name, 300), sku: String(row.sku), categoriaMdvId: row.category_id };
    const modelo = modeloDoProduto(modelos, p);
    let sugeridas = [];
    try {
      const r = await shopee(PRIMARY, 'GET', '/api/v2/product/category_recommend', { item_name: p.nome.slice(0, TITULO_MAX) });
      sugeridas = (r?.response?.category_id || []).map(Number).filter((x) => x > 0).slice(0, 5);
    } catch (e) { logger.warn?.(`[${MARK}] category_recommend:`, txt(e?.message || e, 120)); }
    const medidas = await medidasDoProduto(row);
    return {
      productId: String(row.id), sku: p.sku, nome: p.nome, descricao: typeof row.description === 'string' ? row.description : '',
      marca: txt(row.brand_name, 120) || null, gtin: validGtin(row.ean) ? String(row.ean).trim() : null,
      preco: reais(row.price_retail), custo: reais(row.price_cost), estoque: estoqueEfetivo(row), fotos: fotosDe(row).slice(0, MAX_FOTOS),
      pesoKg: Number(row.weight_kg) > 0 ? Number(row.weight_kg) : null,
      medidas: medidas.height ? { comprimento: medidas.length, largura: medidas.width, altura: medidas.height } : null,
      specs: json(row.specs, {}) || {},
      modelo: { nome: modelo.nome, padroes: modelo.padroes, termos: modelo.termos },
      categoriaSugerida: await folha(modelo.categoriaId || sugeridas[0] || 0, p.nome), categoriasSugeridas: sugeridas, // shopee-categoria-folha-v1
      contas: todas.map((c) => ({ ...c, temAnuncio: links.has(c.id) })),
    };
  }

  async function canais(conta) {
    const r = await shopee(conta, 'GET', '/api/v2/logistics/get_channel_list', {});
    const lista = (r?.response?.logistics_channel_list || []).filter((c) => c.enabled === true && !Number(c.mask_channel_id));
    if (!lista.length) throw fail(`A conta ${conta} não tem canal de envio ativo na Shopee.`, 409);
    return lista.map((c) => ({ logistic_id: Number(c.logistics_channel_id), enabled: true }));
  }

  /** Publica nas contas pedidas que ainda não têm anúncio do produto. Cada conta é independente (uma falha não para a outra). */
  async function publicar(body = {}) {
    await ensure();
    const ap = body.aprovacao || {};
    if (!txt(ap.por, 120) || !txt(ap.em, 40)) throw fail('Publicar exige a aprovação registrada (por, em, proposta).', 403);
    const row = await produto(body.productId);
    const r = { titulo: txt(body.titulo, 500), descricao: String(body.descricao || '').trim(), preco: r2(body.preco), categoriaId: Number(body.categoriaId),
      fotos: (Array.isArray(body.fotos) && body.fotos.length ? body.fotos : fotosDe(row)).filter(https).slice(0, MAX_FOTOS),
      pesoKg: Number(body.pesoKg) > 0 ? Number(body.pesoKg) : Number(row.weight_kg) };
    const probs = problemasRascunho(r);
    if (probs.length) throw fail(`Rascunho com problema: ${probs.map((x) => x.motivo).join('; ')}.`, 422);
    // shopee-abaixo-loja-v1 (12/12/2026, dono: "pode vender abaixo da loja sim, não pode vender fora da margem"): só a conta do custo trava
    const t = taxaShopee(r.preco); const custo = reais(row.price_cost);
    if (t.liquido - custo <= 0) throw fail('Preço não cobre o custo e a taxa da Shopee.', 422);
    await exigirFolha(r.categoriaId); // shopee-categoria-folha-v1
    const arv = (await categoria({ categoriaId: r.categoriaId })).atributos;
    const modelos = await q('SELECT name, priority, active, rules, attribute_defaults, shopee_category_id, dangerous_terms FROM shopee_templates').catch(() => []);
    const padroes = modeloDoProduto(modelos, { nome: txt(row.name, 300), sku: String(row.sku), categoriaMdvId: row.category_id }).padroes;
    const { lista, faltando } = montarAtributos(arv, body.atributos || {}, padroes);
    if (faltando.length) throw fail(`Faltam atributos obrigatórios da categoria: ${faltando.join(', ')}.`, 422);
    const links = (await vinculos()).get(String(row.id)) || new Set();
    const pedidas = (Array.isArray(body.contas) && body.contas.length ? body.contas : (await contas()).map((c) => c.id)).map(String);
    const medidas = await medidasDoProduto(row);
    const estoque = estoqueEfetivo(row);
    const resultado = { productId: String(row.id), sku: String(row.sku), publicados: [], pulados: [], erros: [], semVideo: [], taxa: t };
    const video = body.semVideo ? '' : await videoDoProduto(row);
    resultado.video = video;
    for (const conta of pedidas) {
      if (links.has(conta)) { resultado.pulados.push({ conta, motivo: 'já tem anúncio nessa conta' }); continue; }
      const trava = `${row.id}|${conta}`;
      if (emAndamento.has(trava)) { resultado.pulados.push({ conta, motivo: 'já está sendo publicado agora' }); continue; }
      emAndamento.add(trava);
      try {
        const imagens = await uploadImages({ images: r.fotos }, conta);
        if (!imagens.length) throw new Error('nenhuma foto subiu para a Shopee');
        const payload = {
          item_name: r.titulo, description: r.descricao.slice(0, DESCRICAO_MAX), original_price: r.preco, seller_stock: [{ stock: estoque }],
          weight: r.pesoKg > 0.01 ? r2(r.pesoKg) : 0.1, item_status: 'NORMAL', category_id: r.categoriaId,
          image: { image_id_list: imagens.slice(0, MAX_FOTOS) }, brand: { brand_id: Number(body.marcaId) || 0, original_brand_name: txt(body.marca, 80) || 'NoBrand' },
          logistic_info: await canais(conta), attribute_list: lista, item_sku: String(row.sku).slice(0, 100), condition: 'NEW',
          ...(medidas.height ? { dimension: { package_length: medidas.length, package_width: medidas.width, package_height: medidas.height } } : {}),
          gtin_code: validGtin(row.ean) ? String(row.ean).trim() : SEM_GTIN, // shopee-sem-gtin-v1 (dono, 09/12: "marca sempre sem GTIN")
        };
        if (video) {
          try { payload.video_upload_id = [await subirVideo(conta, video)]; }
          catch (e) { resultado.semVideo.push({ conta, motivo: txt(e?.message || e, 200) }); } // vídeo recusado (ex.: fora de 10–60 s): publica sem
        }
        const resp = await shopee(conta, 'POST', '/api/v2/product/add_item', payload);
        const itemId = Number(resp?.response?.item_id);
        if (resp?.error || !itemId) throw new Error(txt(resp?.message || resp?.error || 'a Shopee não devolveu o item', 300));
        await q(`INSERT INTO shopee_products (id, company_id, connection_id, product_id, shopee_item_id, shopee_model_id, shopee_category_id, shopee_price, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'active', NOW(), NOW())
          ON DUPLICATE KEY UPDATE shopee_item_id = VALUES(shopee_item_id), shopee_model_id = NULL, shopee_category_id = VALUES(shopee_category_id), shopee_price = VALUES(shopee_price), status = 'active', updated_at = NOW()`,
          [crypto.randomUUID(), row.company_id || null, conta, String(row.id), itemId, r.categoriaId, r.preco]);
        await q('INSERT INTO mdv_shopee_publicacoes (product_id, sku, connection_id, shopee_item_id, preco, titulo, estado, aprovacao) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [String(row.id), String(row.sku), conta, itemId, r.preco, r.titulo.slice(0, 200), 'publicado', JSON.stringify(ap)]);
        resultado.publicados.push({ conta, itemId, link: await linkDoAnuncio(conta, itemId), ...(payload.video_upload_id ? { video: true } : {}) });
      } catch (e) {
        const msg = txt(e?.message || e, 400);
        resultado.erros.push({ conta, motivo: msg });
        await q('INSERT INTO mdv_shopee_publicacoes (product_id, sku, connection_id, preco, titulo, estado, erro, aprovacao) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [String(row.id), String(row.sku), conta, r.preco, r.titulo.slice(0, 200), 'erro', msg, JSON.stringify(ap)]).catch(() => {});
      } finally { emAndamento.delete(trava); }
    }
    if (resultado.publicados.length) { try { await resync([String(row.id)]); } catch (e) { logger.warn?.(`[${MARK}] resync:`, txt(e?.message || e, 120)); } }
    return resultado;
  }

  // ---------- shopee-kit-v1 (09/12/2026, dono: kits e combos do ML também na Shopee) ----------
  // Kit nativo da Shopee (add_kit_item): cada peça precisa estar anunciada e ligada NA MESMA CONTA; a Shopee calcula o estoque
  // do kit pelas peças (estoque da peça ÷ quantidade) e puxa categoria/atributos da peça principal.
  async function pecasDoKit(productId) {
    const rows = await q(`SELECT pc.child_product_id AS id, pc.quantity AS qtd, COALESCE(pc.component_type, 'fixed') AS tipo, p.sku, p.name, p.price_retail
      FROM product_combos pc JOIN products p ON p.id = pc.child_product_id WHERE pc.combo_product_id = ?`, [String(productId)]);
    if (!rows.length) throw fail('Produto não é kit/combo (sem peças).', 409);
    if (rows.some((r) => r.tipo !== 'fixed')) throw fail('Combo com escolha não vira kit da Shopee.', 409);
    return rows.map((r) => ({ id: String(r.id), qtd: Math.max(1, Number(r.qtd) || 1), sku: String(r.sku), nome: txt(r.name, 120), preco: reais(r.price_retail) }));
  }
  /** ligacao-com-variacao-v1 (01/01/2027, Nº 7205): Map(sku → model_id) do anúncio recém-criado. Usa a resposta da criação; se faltar cor, lê a lista
   *  até 4 vezes (a Shopee leva alguns segundos para mostrar variação nova). Não achou: log, e a Marta completa na rodada dela (6 h). Nunca lança. */
  async function variacoesDoAnuncio(conta, itemId, skus, resposta) {
    const chave = (x) => String(x || '').trim().toUpperCase(); const achados = new Map();
    const ler = (lista) => { for (const sku of skus) { if (achados.has(sku)) continue;
      const m = (lista || []).find((x) => chave(x.model_sku) === chave(sku)) || (skus.length === 1 && lista?.length === 1 && !chave(lista[0].model_sku) ? lista[0] : null);
      if (Number(m?.model_id) > 0) achados.set(sku, Number(m.model_id)); } };
    ler(resposta?.response?.model);
    for (let v = 0; v < 4 && achados.size < skus.length; v++) {
      if (v) await new Promise((ok) => setTimeout(ok, pausaVariacaoMs));
      try { ler((await shopee(conta, 'GET', '/api/v2/product/get_model_list', { item_id: itemId }))?.response?.model); } catch { /* tenta de novo */ }
    }
    const faltam = skus.filter((x) => !achados.has(x));
    if (faltam.length) logger.warn?.(`[${MARK}] anúncio ${itemId} (${conta}) ligado sem a variação: ${faltam.join(', ')}`);
    return achados;
  }
  /** Peças do kit na conta: [{...peça, itemId, modelId}] e as que faltam anunciar nessa conta. */
  async function pecasNaConta(pecas, conta) {
    const out = []; const faltam = [];
    for (const pc of pecas) {
      const [l] = await q('SELECT shopee_item_id, shopee_model_id FROM shopee_products WHERE product_id = ? AND connection_id = ? AND shopee_item_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1', [pc.id, conta]);
      if (!l) { faltam.push(pc); continue; }
      let modelId = Number(l.shopee_model_id) || 0;
      if (!modelId) { // vínculo sem model: item sem variação (um model escondido) ou com variações (acha pelo SKU da peça)
        const m = await shopee(conta, 'GET', '/api/v2/product/get_model_list', { item_id: Number(l.shopee_item_id) }).catch(() => ({}));
        const lista = m?.response?.model || [];
        // shopee-kit-peca-model-v1 (10/12): antes pegava o 1º model; num item de capas com cores, todas as cores do kit caíam na mesma capa
        const certo = lista.length === 1 ? lista[0] : lista.find((x) => String(x.model_sku || '').trim().toUpperCase() === String(pc.sku).trim().toUpperCase());
        if (lista.length > 1 && !certo) { faltam.push({ ...pc, motivo: 'variação da peça não achada pelo SKU' }); continue; }
        modelId = Number(certo?.model_id) || 0;
      }
      out.push({ ...pc, itemId: Number(l.shopee_item_id), modelId });
    }
    return { pecas: out, faltam };
  }
  /** Anúncio da peça sem atributo obrigatório novo da categoria: completa o que tem valor seguro e salva (o resto da lista fica igual).
   *  Seguro hoje: Tipo de Conexão = "Com fio, Sem conexão ou Outros" (capa, película, suporte, cabo). Devolve [nomes que ainda faltam]. */
  const RE_COM_RADIO = /\b(fones?|headset|earbuds?|airdots?|caixa de som|speaker|rel[oó]gio|smartwatch|smartband|pulseira inteligente|controle|joystick|gamepad|bluetooth|wi-?fi|wireless|sem fio|roteador|repetidor|transmissor|receptor|r[aá]dio|walkie|c[aâ]mera|rastreador|tv ?box|smart|alexa|echo|tablet|celular|smartphone)\b/i;
  const RE_SEM_RADIO = /\b(cabos?|capas?|capinhas?|cases?|pel[ií]culas?|suportes?|carregador(?:es)? de parede|fontes?|extensor|adaptador (?:otg|usb|tipo)|hub usb|protetor|pop ?socket|anel|term[oô]metros?|conversor(?:es)?|adaptador(?:es)? (?:conversor )?(?:hdmi|vga|p2|rca|av)|usb|usb-?c|tipo-?c|cooler|base refrigerada|ventilador|acendedor(?:es)?|isqueiros?|lanternas?|hotends?|nozzles?|bicos? (?:de |para )?(?:impressora|lat[aã]o|a[cç]o)|extrusor(?:a|as|es)?|placas? pei|filamentos?)\b/i; // (+ 13/12, Nº 1909 "é um hotend de impressora": peças de impressora 3D; a impressora em si NÃO, tem Wi-Fi) (+ 13/12, Nº 1835: acendedor/isqueiro/lanterna) shopee-sem-radio-v1 (+ 12/12: termômetro, conversor, HDMI/VGA) (+ 13/12, Nº 1683 "usb não é bluetooth": USB, cooler; com bluetooth/sem fio/wi-fi no nome continua com o dono)
  // shopee-sem-radio-v2 (16/12/2026, Nº 2376, dono: "não contém nada, é só um produto 3d"): o que vem depois de "compatível com" é o
  // aparelho de quem usa (Echo Dot, celular...), não o produto: só a parte de antes conta para "tem rádio". Produto impresso em 3D, ferramenta
  // manual (estilete, broca, alicate) e adaptador/benjamin de tomada também não têm rádio.
  const RE_SEM_RADIO_2 = /\b(impress[aã]o 3d|impresso em 3d|3d petg|pla|petg|estiletes?|brocas?|alicates?|chaves? de fenda|benjamin|adaptador(?:es)? (?:de )?tomada|plugue?s? adaptador|filtro de linha|diplex|misturador(?:es)? de sinal|divisor(?:es)? de sinal|splitter|conector(?:es)? f|cabos? coaxia(?:l|is)|plugs? coaxia(?:l|is))\b/i; // Nº 2990 (dono 18/12: diplex/coaxial passivo não tem rádio)
  const semRadio = (nome) => { const n = String(nome || ''); const produto = n.replace(/\b(compat[ií]vel com|compat[ií]veis com)\b[\s\S]*$/i, '');
    return (RE_SEM_RADIO.test(n) || RE_SEM_RADIO_2.test(n)) && !RE_COM_RADIO.test(produto); };
  // shopee-inmetro-na-balanca-v1 (13/12/2026, Nº 1865, dono escolheu a opção 1): balança de COZINHA (uso em casa, a pilha) não tem registro
  // obrigatório no Inmetro (a exigência é da balança comercial). Só nela, "Número de registro INMETRO" = "N/A – NBR não aplicável".
  // Balança comercial/plataforma/industrial e qualquer outro produto continuam travados com o dono.
  const inmetroNaoAplica = (nome) => /\bbalan[çc]as?\b[^|]*\bcozinha\b|\bbalan[çc]as? de cozinha\b/i.test(String(nome || '')) && !/comercial|plataforma|industrial|contadora|com selo/i.test(String(nome || ''));
  const opcaoInmetroNA = (a, nome) => (inmetroNaoAplica(nome) && /inmetro/i.test(`${a.nomePt || ''} ${a.nome || ''}`)
    ? (a.opcoes || []).find((o) => /^n\/?a\b|n[aã]o aplic/i.test(String(o.nomePt || o.nome || '').trim())) || null : null);
  async function corrigirPeca(conta, itemId) {
    const info = await shopee(conta, 'GET', '/api/v2/product/get_item_base_info', { item_id_list: itemId });
    const it = info?.response?.item_list?.[0];
    if (!it?.category_id) return ['anúncio da peça não encontrado'];
    const arv = (await categoria({ categoriaId: it.category_id })).atributos || [];
    const tem = new Set((it.attribute_list || []).map((a) => Number(a.attribute_id)));
    const faltam = arv.filter((a) => a.obrigatorio && !a.pai && !tem.has(a.attributeId));
    if (!faltam.length) return [];
    const novos = []; const resto = [];
    for (const a of faltam) {
      let op = a.attributeId === 100408 ? (a.opcoes || []).find((o) => /^wired$/i.test(o.nome)) : null;
      // shopee-sem-radio-v1 (12/12/2026, dono "sim"): "Contém Bluetooth, Wi-fi e/ou Tecnologia de Radio Frequência?" = "Não" em acessório sem
      // rádio (cabo, capa, película, suporte, carregador com fio). Fone, caixa de som, relógio, controle e afins continuam com o dono.
      if (!op && semRadio(it.item_name) && /bluetooth|wi-?fi|r[aá]dio\s*frequ|radio frequency/i.test(`${a.nomePt || ''} ${a.nome || ''}`)) {
        op = (a.opcoes || []).find((o) => /^(n[aã]o|no)$/i.test(String(o.nomePt || o.nome || '').trim())) || null;
      }
      if (!op) op = opcaoInmetroNA(a, it.item_name); // shopee-inmetro-na-balanca-v1
      if (op) novos.push({ attribute_id: a.attributeId, attribute_value_list: [{ value_id: op.valueId }] }); else resto.push(a.nomePt || a.nome);
    }
    if (!novos.length) return resto;
    const atual = (it.attribute_list || []).map((a) => ({ attribute_id: a.attribute_id, attribute_value_list: (a.attribute_value_list || []).map((v) => (Number(v.value_id)
      ? { value_id: Number(v.value_id) } : { value_id: 0, original_value_name: v.original_value_name, ...(v.value_unit ? { value_unit: v.value_unit } : {}) })) }));
    if (!app?.inject) return resto.concat(novos.map((x) => String(x.attribute_id)));
    const res = await app.inject({ method: 'POST', url: `/api/shopee-catalog?action=update_item${conta === PRIMARY ? '' : `&connection_id=${encodeURIComponent(conta)}`}`,
      headers: { 'x-sync-key': process.env.SYNC_SECRET || '', 'content-type': 'application/json' }, payload: JSON.stringify({ item_id: Number(itemId), attribute_list: [...atual, ...novos] }) });
    let d = {}; try { d = JSON.parse(res.body || '{}'); } catch {}
    const dd = d?.data && !d.response ? d.data : d;
    if (res.statusCode !== 200 || dd?.error) return [`não salvou a peça: ${txt(dd?.message || dd?.error || res.statusCode, 120)}`, ...resto];
    return resto;
  }
  /** Kits/combos ativos (peças fixas, com estoque) que faltam em alguma conta da Shopee, com o que falta em cada uma. */
  async function kitCandidatos(query = {}) {
    const limite = Math.min(Number.parseInt(query.limite, 10) || 20, 100);
    // shopee-kit-so-kits-v1 (12/12/2026, dono: "quero liberar os kits na shopee" / combos esperam): só kit solto. Combo da Cora (SKU CB…) e
    // kit de cor de uma família (tem pai) ficam de fora: no kit nativo cada cor viraria um anúncio (vão pelo anúncio de família, quando o dono liberar)
    // novos-primeiro-v1 (dono 16/12, LEY-28K3: "continua sem postar"): o que entrou pela Entrada nos últimos 7 dias (e os kits dele) passa na frente; os kits mais novos depois
    const novosKit = new Set((await q(`SELECT ec.product_id AS id FROM entrada_conferencias ec WHERE ec.criado_em > NOW() - INTERVAL 7 DAY
      UNION SELECT pc.combo_product_id FROM product_combos pc JOIN entrada_conferencias ec ON ec.product_id = pc.child_product_id WHERE ec.criado_em > NOW() - INTERVAL 7 DAY`).catch(() => [])).map((x) => String(x.id)));
    const ids = (await q(`SELECT pc.combo_product_id AS id, MAX(k.created_at) AS criado FROM product_combos pc JOIN products k ON k.id = pc.combo_product_id
      WHERE k.status = 'active' AND k.parent_id IS NULL AND k.sku NOT LIKE 'CB%' GROUP BY pc.combo_product_id`))
      .sort((a, b) => (Number(novosKit.has(String(b.id))) - Number(novosKit.has(String(a.id)))) || (Date.parse(b.criado || 0) - Date.parse(a.criado || 0)))
      .map((x) => String(x.id));
    const links = await vinculos(); const todas = await contas(); const out = []; let ctxKit = null;
    for (const id of ids) {
      if (out.length >= limite) break;
      const ja = links.get(id) || new Set();
      if (todas.every((c) => ja.has(c.id))) continue;
      let pecas; try { pecas = await pecasDoKit(id); } catch { continue; }
      const [row] = await q(`SELECT ${PRODUTO_SQL} FROM products p WHERE p.id = ?`, [id]);
      if (!row || faltaParaAnunciar(row) || !(estoqueEfetivo(row) > 0) || travaShopee(row)) continue; // shopee-trava-fone-apple-v1
      if (motivoExclusao(row, ctxKit || (ctxKit = await contexto()))) continue; // nao-postar-v1: kit na lista do dono
      const porConta = [];
      for (const c of todas) { if (ja.has(c.id)) continue; const { faltam } = await pecasNaConta(pecas, c.id); porConta.push({ id: c.id, nome: c.nome, pronta: !faltam.length, faltamPecas: faltam.map((x) => x.sku) }); }
      out.push({ productId: id, sku: String(row.sku), nome: txt(row.name, 200), estoque: estoqueEfetivo(row), pecas: pecas.map((x) => `${x.qtd}x ${x.sku}`), contas: porConta });
    }
    return out;
  }
  /** shopee-familia-candidatos-v1 (12/12/2026, dono: combos na Shopee + cor nova no anúncio já publicado): famílias (pai com combos ativos)
   *  que faltam em alguma conta: 'nova' (nenhuma cor na conta) ou 'cores' (cores novas para entrar no anúncio da família). Só leitura. */
  // shopee-familia-capa-v1 (12/12/2026, dono "sim": capas com cor na Shopee): tipo=variacao → famílias de cores sem combo (capas, fones, cabos…);
  // celular/tablet ficam de fora (motivoExclusao). temBase = alguma cor já está na Shopee (categoria e atributos vêm dela).
  async function familiaCandidatos(query = {}) {
    await ensure();
    const limite = Math.min(Number.parseInt(query.limite, 10) || 20, 60);
    const variacao = String(query.tipo || '') === 'variacao'; const combo = variacao ? 0 : 1;
    const ctx = variacao ? await contexto() : null;
    const pais = await q(`SELECT DISTINCT pai.id, pai.sku, pai.name FROM products pai JOIN products f ON f.parent_id = pai.id
      WHERE pai.is_parent = 1 AND f.status = 'active' AND COALESCE(f.is_combo, 0) = ? ORDER BY pai.sku LIMIT 600`, [combo]);
    const pular = new Set(String(query.pular || '').split(',').map((x) => x.trim()).filter(Boolean));
    const todas = await contas(); const out = [];
    for (const pai of pais) {
      if (out.length >= limite) break;
      if (pular.has(String(pai.id))) continue;
      const filhos = await q(`SELECT ${PRODUTO_SQL} FROM products p WHERE p.parent_id = ? AND p.status = 'active' AND COALESCE(p.is_combo, 0) = ? ORDER BY p.sku`, [String(pai.id), combo]);
      const cores = filhos.filter((r) => !faltaParaAnunciar(r) && estoqueEfetivo(r) > 0 && !(variacao && motivoExclusao(r, ctx)) && !travaShopee(r) && !travaShopee(pai)); // shopee-trava-fone-apple-v1
      if (!cores.length) continue;
      const lig = await q(`SELECT product_id, connection_id FROM shopee_products WHERE product_id IN (?) AND shopee_item_id IS NOT NULL AND COALESCE(status, 'active') NOT IN ('deleted', 'removido')`, [(variacao ? filhos : cores).map((r) => String(r.id))]);
      const porConta = [];
      for (const c of todas) {
        const na = new Set(lig.filter((x) => String(x.connection_id || PRIMARY) === c.id).map((x) => String(x.product_id)));
        const faltam = cores.filter((r) => !na.has(String(r.id)));
        if (faltam.length) porConta.push({ id: c.id, nome: c.nome, estado: na.size ? 'cores' : 'nova', faltam: faltam.map((r) => String(r.sku)) });
      }
      if (!porConta.length) continue;
      out.push({ parentId: String(pai.id), sku: String(pai.sku), nome: txt(pai.name, 200), ...(variacao ? { tipo: 'variacao', temBase: lig.length > 0 } : {}), cores: cores.map((r) => ({ productId: String(r.id), sku: String(r.sku), nome: txt(r.name, 160), preco: reais(r.price_retail), custo: reais(r.price_cost), estoque: estoqueEfetivo(r) })), contas: porConta });
    }
    return out;
  }
  async function kitBase(query = {}) {
    const row = await produto(query.productId, { kit: true });
    const pecas = await pecasDoKit(row.id);
    const links = (await vinculos()).get(String(row.id)) || new Set();
    const contasKit = [];
    for (const c of await contas()) {
      const { faltam } = await pecasNaConta(pecas, c.id);
      contasKit.push({ ...c, temAnuncio: links.has(c.id), faltamPecas: faltam.map((x) => ({ productId: x.id, sku: x.sku, nome: x.nome })) });
    }
    return { productId: String(row.id), sku: String(row.sku), nome: txt(row.name, 200), preco: reais(row.price_retail), custo: reais(row.price_cost), estoque: estoqueEfetivo(row),
      fotos: fotosDe(row), pesoKg: Number(row.weight_kg) || 0, descricao: String(row.description || ''), pecas, contas: contasKit };
  }
  async function publicarKit(body = {}) {
    await ensure();
    const ap = body.aprovacao || {};
    if (!txt(ap.por, 120) || !txt(ap.em, 40)) throw fail('Publicar exige a aprovação registrada (por, em, proposta).', 403);
    const row = await produto(body.productId, { kit: true });
    const pecas = await pecasDoKit(row.id);
    const r = { titulo: txt(body.titulo, 500), descricao: String(body.descricao || '').trim(), preco: r2(body.preco), categoriaId: 1,
      fotos: (Array.isArray(body.fotos) && body.fotos.length ? body.fotos : fotosDe(row)).filter(https).slice(0, MAX_FOTOS),
      pesoKg: Number(body.pesoKg) > 0 ? Number(body.pesoKg) : Number(row.weight_kg) };
    const probs = problemasRascunho(r);
    if (probs.length) throw fail(`Rascunho com problema: ${probs.map((x) => x.motivo).join('; ')}.`, 422);
    // shopee-abaixo-loja-v1 (12/12/2026, dono: "pode vender abaixo da loja sim, não pode vender fora da margem"): só a conta do custo trava
    const t = taxaShopee(r.preco);
    if (t.liquido - reais(row.price_cost) <= 0) throw fail('Preço não cobre o custo e a taxa da Shopee.', 422);
    const links = (await vinculos()).get(String(row.id)) || new Set();
    const pedidas = (Array.isArray(body.contas) && body.contas.length ? body.contas : (await contas()).map((c) => c.id)).map(String);
    const medidas = await medidasDoProduto(row);
    const ordemPrincipal = [...pecas].sort((a, b) => b.preco - a.preco).map((x) => x.id); // a peça principal dá a categoria e os atributos: a mais cara primeiro
    const resultado = { productId: String(row.id), sku: String(row.sku), publicados: [], pulados: [], erros: [], taxa: t };
    for (const conta of pedidas) {
      if (links.has(conta)) { resultado.pulados.push({ conta, motivo: 'já tem anúncio nessa conta' }); continue; }
      const trava = `${row.id}|${conta}`;
      if (emAndamento.has(trava)) { resultado.pulados.push({ conta, motivo: 'já está sendo publicado agora' }); continue; }
      emAndamento.add(trava); // antes de qualquer await: a outra chamada já vê a trava
      try {
      const linkAgora = (await q('SELECT shopee_item_id FROM shopee_products WHERE product_id = ? AND connection_id = ? AND shopee_item_id IS NOT NULL LIMIT 1', [String(row.id), conta]))[0];
      if (linkAgora) { resultado.pulados.push({ conta, motivo: 'já tem anúncio nessa conta' }); continue; }
      // shopee-kit-sku-v1 (12/12/2026, dono: "já temos segurança em fazer? sem virar duplicados?"): o vínculo do MdV pode ter se perdido
      // (repetido de 09/12) → antes de criar, busca na própria Shopee pelo SKU do kit. Achou vivo: não cria e grava o vínculo que faltava.
      // A busca falhou: não cria (melhor esperar a próxima rodada que arriscar um repetido).
      let vivo;
      try { vivo = await vivoNaShopee(conta, String(row.sku)); }
      catch (e) { resultado.pulados.push({ conta, motivo: `não consegui conferir o SKU na Shopee (${txt(e?.message || e, 100)}): tento na próxima rodada` }); continue; }
      if (vivo) {
        await q(`INSERT INTO shopee_products (id, company_id, connection_id, product_id, shopee_item_id, shopee_model_id, shopee_category_id, shopee_price, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 'active', NOW(), NOW())
          ON DUPLICATE KEY UPDATE shopee_item_id = VALUES(shopee_item_id), shopee_model_id = VALUES(shopee_model_id), status = 'active', updated_at = NOW()`, [crypto.randomUUID(), row.company_id || null, conta, String(row.id), vivo,
          (await variacoesDoAnuncio(conta, vivo, [String(row.sku)])).get(String(row.sku)) || null]).catch(() => {});
        resultado.pulados.push({ conta, motivo: 'já tem anúncio na Shopee com esse SKU (achado na busca): gravei o vínculo, não criei outro', itemId: vivo });
        continue;
      }
      const naConta = await pecasNaConta(pecas, conta);
      if (naConta.faltam.length) { resultado.pulados.push({ conta, motivo: `falta anunciar a peça nessa conta: ${naConta.faltam.map((x) => x.sku).join(', ')}`, faltamPecas: naConta.faltam.map((x) => x.id) }); continue; }
      try {
        const imagens = await uploadImages({ images: r.fotos }, conta);
        if (!imagens.length) throw new Error('nenhuma foto subiu para a Shopee');
        const logistica = await canais(conta);
        const montar = (principal) => ({
          sync_setting: { auto_sync_dts: true },
          item_setting: {
            item_name: r.titulo, description: r.descricao.slice(0, DESCRICAO_MAX), description_type: 'normal', images: { image_id_list: imagens.slice(0, MAX_FOTOS) },
            logistic_info: logistica, weight: r.pesoKg > 0.01 ? r2(r.pesoKg) : 0.1, item_sku: String(row.sku).slice(0, 100), condition: 'NEW', unlisted: false,
            ...(medidas.height ? { dimension: { package_length: medidas.length, package_width: medidas.width, package_height: medidas.height } } : {}),
            tier_variation_list: [{ name: 'Kit', option_list: [{ option: 'Kit' }] }],
            model_list: [{ tier_index: [0], original_price: r.preco, model_sku: String(row.sku).slice(0, 100),
              component_list: naConta.pecas.map((pc) => ({ component_item_id: pc.itemId, ...(pc.modelId > 0 ? { component_model_id: pc.modelId } : {}), quantity: pc.qtd, main_component: pc.id === principal })) }], // model 0 é recusado: omite
          },
        });
        // anúncio da peça principal com atributo que a Shopee não aceita mais ("The attribute of ... is incorrect"): tenta a próxima peça como principal
        let resp; const corrigidas = new Set();
        for (let volta = 0; volta < 3; volta++) {
          resp = await shopee(conta, 'POST', '/api/v2/product/add_kit_item', montar(ordemPrincipal[0]));
          const m = /attribute of "(.+)" is incorrect/i.exec(String(resp?.message || ''));
          if (!(resp?.error && m)) break;
          // anúncio de uma peça sem atributo obrigatório novo: corrige a peça (o resto dos atributos fica) e tenta de novo
          const peca = naConta.pecas.find((pc) => !corrigidas.has(pc.itemId) && txt(m[1], 60).toLowerCase().includes(txt(pc.nome, 25).toLowerCase().slice(0, 15)))
            || naConta.pecas.find((pc) => !corrigidas.has(pc.itemId));
          if (!peca) break;
          corrigidas.add(peca.itemId);
          const resto = await corrigirPeca(conta, peca.itemId);
          if (resto.length) { resp = { error: 'peca', message: `o anúncio da peça ${peca.sku} precisa de: ${resto.join(', ')}` }; break; }
          resultado.pecasCorrigidas = [...(resultado.pecasCorrigidas || []), { conta, sku: peca.sku }];
        }
        const itemId = Number(resp?.response?.item_id);
        if (resp?.error || !itemId) throw new Error(txt(`${resp?.error || ''} ${resp?.message || ''}`.trim() || 'a Shopee não devolveu o item', 400));
        await q(`INSERT INTO shopee_products (id, company_id, connection_id, product_id, shopee_item_id, shopee_model_id, shopee_category_id, shopee_price, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 'active', NOW(), NOW())
          ON DUPLICATE KEY UPDATE shopee_item_id = VALUES(shopee_item_id), shopee_model_id = VALUES(shopee_model_id), shopee_price = VALUES(shopee_price), status = 'active', updated_at = NOW()`,
          [crypto.randomUUID(), row.company_id || null, conta, String(row.id), itemId, (await variacoesDoAnuncio(conta, itemId, [String(row.sku)], resp)).get(String(row.sku)) || null, r.preco]); // linha antiga do produto sem anúncio: atualiza (não duplica o kit)
        await q('INSERT INTO mdv_shopee_publicacoes (product_id, sku, connection_id, shopee_item_id, preco, titulo, estado, aprovacao) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [String(row.id), String(row.sku), conta, itemId, r.preco, r.titulo.slice(0, 200), 'publicado', JSON.stringify(ap)]);
        resultado.publicados.push({ conta, itemId, link: await linkDoAnuncio(conta, itemId), kit: true });
      } catch (e) {
        const msg = txt(e?.message || e, 400);
        resultado.erros.push({ conta, motivo: msg });
        await q('INSERT INTO mdv_shopee_publicacoes (product_id, sku, connection_id, preco, titulo, estado, erro, aprovacao) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [String(row.id), String(row.sku), conta, r.preco, r.titulo.slice(0, 200), 'erro', msg, JSON.stringify(ap)]).catch(() => {});
      }
      } finally { emAndamento.delete(trava); }
    }
    return resultado;
  }

  // cores-novas-v1 (30/12/2026): a Shopee responde error_cannt_init_tier_in_promotion para cor nova em anúncio com "leve N" (bundle deal).
  // Guarda a promoção na tabela ANTES de encerrar: se a API cair no meio, a próxima rodada recria. Outro tipo de promoção (oferta relâmpago,
  // desconto) ou promoção com vários anúncios não é mexida: a cor espera.
  let promoPronta = null;
  const promoTabela = () => (promoPronta ||= q(`CREATE TABLE IF NOT EXISTS mdv_shopee_promo_pausada (id BIGINT AUTO_INCREMENT PRIMARY KEY, connection_id VARCHAR(60) NOT NULL,
    item_id BIGINT NOT NULL, dados JSON NOT NULL, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, resolvida_em DATETIME NULL, resultado VARCHAR(300) NULL) DEFAULT CHARSET=utf8mb4`)
    .catch((e) => { promoPronta = null; throw e; }));
  const semErro = (r, oque) => { if (r?.error) throw new Error(`${oque}: ${txt(r.message || r.error, 200)}`); return r; };
  async function tirarDaPromocao(conta, itemId) {
    const r = await shopee(conta, 'GET', '/api/v2/product/get_item_promotion', { item_id_list: itemId });
    const promos = (r?.response?.success_list || []).find((x) => Number(x.item_id) === Number(itemId))?.promotion || [];
    if (!promos.length) return { linhas: [] };
    const outra = promos.find((x) => !/bundle/i.test(String(x.promotion_type || '')));
    if (outra) return { motivo: `o anúncio está na promoção "${txt(outra.promotion_type, 60)}" da Shopee: a cor nova entra quando ela acabar` };
    const guardar = [];
    for (const x of promos) {
      const d = semErro(await shopee(conta, 'GET', '/api/v2/bundle_deal/get_bundle_deal', { bundle_deal_id: x.promotion_id }), 'ler a promoção')?.response;
      const l = semErro(await shopee(conta, 'GET', '/api/v2/bundle_deal/get_bundle_deal_item', { bundle_deal_id: x.promotion_id }), 'ler os anúncios da promoção')?.response;
      const ids = (l?.item_list || []).map((y) => Number(y?.item_id ?? y)).filter(Boolean);
      if (!d?.bundle_deal_rule || ids.some((y) => y !== Number(itemId))) return { motivo: 'o anúncio divide a promoção com outros anúncios: a cor nova entra quando ela acabar' };
      guardar.push({ d, futura: String(x.promotion_staging || '') === 'upcoming' });
    }
    await promoTabela();
    const linhas = [];
    for (const { d, futura } of guardar) {
      const ins = await pool.query('INSERT INTO mdv_shopee_promo_pausada (connection_id, item_id, dados) VALUES (?, ?, ?)', [conta, itemId, JSON.stringify(d)]);
      const linha = { id: ins?.[0]?.insertId, conta, itemId, d };
      try { semErro(await shopee(conta, 'POST', `/api/v2/bundle_deal/${futura ? 'delete' : 'end'}_bundle_deal`, { bundle_deal_id: Number(d.bundle_deal_id) }), 'encerrar a promoção'); }
      catch (e) { // não encerrou: nada a recriar desta; as que já encerraram voltam
        await q('UPDATE mdv_shopee_promo_pausada SET resolvida_em = NOW(), resultado = ? WHERE id = ?', ['não foi encerrada', linha.id]);
        if (linhas.length) await voltarPromocoes(linhas);
        throw e;
      }
      linhas.push(linha);
    }
    return { linhas };
  }
  const regraDaPromocao = (r = {}) => ({ min_amount: Number(r.min_amount), ...(Number(r.rule_type) === 2 ? { discount_percentage: Number(r.discount_percentage) } : Number(r.rule_type) === 3 ? { discount_value: Number(r.discount_value) } : { fix_price: Number(r.fix_price) }) });
  async function voltarPromocoes(linhas) {
    const erros = [];
    for (const { id, conta, itemId, d } of linhas) {
      try {
        const agora = Math.floor(now() / 1000); const inicio = Math.max(agora + 3720, Number(d.start_time) || 0); const fim = Number(d.end_time) || 0;
        if (fim - inicio < 3700) { await q('UPDATE mdv_shopee_promo_pausada SET resolvida_em = NOW(), resultado = ? WHERE id = ?', ['já estava no fim: não recriei', id]); continue; }
        const regra = d.bundle_deal_rule || {};
        const n = semErro(await shopee(conta, 'POST', '/api/v2/bundle_deal/add_bundle_deal', { rule_type: Number(regra.rule_type) || 1, ...regraDaPromocao(regra),
          ...((regra.additional_tiers || []).length ? { additional_tiers: regra.additional_tiers.map((t) => regraDaPromocao({ ...t, rule_type: regra.rule_type })) } : {}),
          start_time: inicio, end_time: fim, purchase_limit: Number(d.purchase_limit) || 10, name: txt(d.name, 25) || 'Leve mais' }), 'criar a promoção')?.response?.bundle_deal_id;
        if (!n) throw new Error('a Shopee não devolveu a promoção nova');
        const i = semErro(await shopee(conta, 'POST', '/api/v2/bundle_deal/add_bundle_deal_item', { bundle_deal_id: n, item_list: [{ item_id: Number(itemId), status: 1 }] }), 'pôr o anúncio na promoção');
        if ((i?.response?.failed_list || []).length) { await shopee(conta, 'POST', '/api/v2/bundle_deal/delete_bundle_deal', { bundle_deal_id: n }).catch(() => null); throw new Error(`anúncio recusado: ${txt(i.response.failed_list[0]?.fail_message || '', 150)}`); }
        await q('UPDATE mdv_shopee_promo_pausada SET resolvida_em = NOW(), resultado = ? WHERE id = ?', [`recriada ${n}`, id]);
        try { // a renovação mensal das capas (tarefa do dia 25) lê a lista daqui
          const fs = require('node:fs'); const arq = process.env.MDV_PROMO_CAPAS || '/root/promocoes-capas-leve23.json';
          const lista = JSON.parse(fs.readFileSync(arq, 'utf8')); const e = lista.find((y) => Number(y.item) === Number(itemId)); if (e) { e.bundle = n; fs.writeFileSync(arq, JSON.stringify(lista)); }
        } catch {}
      } catch (e) { erros.push(txt(e?.message || e, 200)); await q('UPDATE mdv_shopee_promo_pausada SET resultado = ? WHERE id = ?', [erros[erros.length - 1], id]).catch(() => null); }
    }
    return { erro: erros[0] || null };
  }
  /** Promoção que ficou encerrada (API reiniciou ou a Shopee falhou): tenta recriar. */
  async function promocoesPendentes() {
    await promoTabela();
    const rows = await q('SELECT id, connection_id, item_id, dados FROM mdv_shopee_promo_pausada WHERE resolvida_em IS NULL AND criado_em < NOW() - INTERVAL 5 MINUTE ORDER BY id LIMIT 20');
    if (!rows.length) return { pendentes: 0 };
    const v = await voltarPromocoes(rows.map((r) => ({ id: r.id, conta: String(r.connection_id), itemId: Number(r.item_id), d: typeof r.dados === 'string' ? JSON.parse(r.dados) : r.dados })));
    return { pendentes: rows.length, erro: v.erro };
  }
  /** shopee-familia-variacao-v1 (10/12/2026, dono: "A Shopee não aceita um card com variações de cor?" / "Pode"): os kits de cor de uma
   *  família (pai no MdV/Bling) viram UM anúncio comum na Shopee com a variação Cor (add_item + init_tier_variation), como o Kit Mi A3.
   *  O kit nativo da Shopee (add_kit_item) recusa várias cores com a mesma película ("multiple main sku", 10/12).
   *  Categoria, marca e atributos: os do anúncio da peça principal (a capa) que já está na Shopee. Estoque de cada cor = estoque do kit no MdV.
   *  Trava contra duplicado: se alguma cor já tem anúncio na conta, a conta é pulada. Falhou ao criar as variações: o item novo é apagado. */
  async function publicarKitFamilia(body = {}) {
    await ensure();
    const ap = body.aprovacao || {};
    if (!txt(ap.por, 120) || !txt(ap.em, 40)) throw fail('Publicar exige a aprovação registrada (por, em, proposta).', 403);
    const paiId = String(body.parentId || '').trim();
    if (!/^[0-9a-z-]{1,36}$/i.test(paiId)) throw fail('Informe o parentId.');
    const [pai] = await q('SELECT id, sku, name, is_parent FROM products WHERE id = ?', [paiId]);
    if (!pai || !Number(pai.is_parent)) throw fail('O produto não é pai de uma família.', 409);
    const variacao = String(body.tipo || '') === 'variacao'; // shopee-familia-capa-v1: família de cores sem combo (capa etc.)
    const filhosIds = (await q("SELECT id FROM products WHERE parent_id = ? AND status = 'active' AND COALESCE(is_combo, 0) = ? ORDER BY sku", [paiId, variacao ? 0 : 1])).map((x) => String(x.id));
    const resultado = { parentId: paiId, sku: String(pai.sku), publicados: [], pulados: [], erros: [], cores: [] };
    const cores = [];
    for (const id of filhosIds) {
      try {
        const row = await produto(id, variacao ? { variacao: true } : { kit: true });
        if (variacao && estoqueEfetivo(row) <= 0) continue; // cor sem estoque não entra (entra depois, como cor nova)
        let sp = {}; try { sp = typeof row.specs === 'string' ? JSON.parse(row.specs) : (row.specs || {}); } catch {}
        const nome = String(row.name || '');
        const cor = txt(sp.color || (nome.includes(' Cor:') ? nome.slice(nome.indexOf(' Cor:') + 5) : nome.slice(nome.lastIndexOf('·') + 1).replace(/^\s*Capa\s+/i, '')), 20) || String(row.sku);
        // shopee-familia-preco-v1 (10/12, dono "Sim" a R$ 20,90 no combo Redmi A1): preço só da Shopee (precoShopee), nunca abaixo do da loja
        const precoLoja = reais(row.price_retail);
        const pedido = r2(body.precoShopee);
        const preco = pedido > 0 ? pedido : precoLoja;
        if (body.manterPreco !== true && taxaShopee(preco).liquido - reais(row.price_cost) <= 0) { resultado.pulados.push({ sku: row.sku, motivo: 'preço não cobre o custo e a taxa da Shopee' }); continue; }
        cores.push({ row, cor, preco, estoque: Math.max(0, estoqueEfetivo(row)), pecas: variacao ? [] : await pecasDoKit(row.id) });
      } catch (e) { if (!(variacao && /sem estoque/.test(String(e?.message)))) resultado.pulados.push({ productId: id, motivo: txt(e?.message || e, 200) }); }
    }
    if (!cores.length) throw fail(`Nenhuma cor da família pode ser publicada: ${resultado.pulados.map((x) => x.motivo).join('; ').slice(0, 300)}`, 409);
    if (new Set(cores.map((x) => x.cor.toLowerCase())).size !== cores.length) throw fail('Duas cores com o mesmo nome na família.', 409);
    // a peça principal (a que muda de cor: a capa) já anunciada em alguma conta dá categoria, marca e atributos
    const contaDe = async (pcId) => (await q("SELECT connection_id, shopee_item_id FROM shopee_products WHERE product_id = ? AND shopee_item_id IS NOT NULL AND COALESCE(status, 'active') NOT IN ('deleted', 'removido') ORDER BY connection_id = 'primary' DESC, updated_at DESC LIMIT 1", [pcId]))[0];
    let base = null;
    const vezes = (id) => cores.filter((x) => x.pecas.some((pc) => pc.id === id)).length;
    for (const c of (variacao ? filhosIds.map((id) => ({ id })) : cores)) {
      const principal = variacao ? c : [...c.pecas].sort((a, b) => (vezes(a.id) - vezes(b.id)) || (b.preco - a.preco))[0];
      const l = await contaDe(principal.id); if (!l) continue;
      const info = await shopee(l.connection_id, 'GET', '/api/v2/product/get_item_base_info', { item_id_list: Number(l.shopee_item_id) }).catch(() => ({}));
      const it = info?.response?.item_list?.[0];
      if (it?.category_id) { base = it; break; }
    }
    let atributosNovos = null;
    // shopee-familia-parecido-v1 (13/12/2026, dono: "ainda não vi nenhum combo na shopee"): sem cor nenhuma na Shopee e sem a categoria do Caio,
    // copia categoria, marca e atributos de um produto PARECIDO já anunciado (mesma categoria do MdV, mesmo começo do nome) — como as medidas.
    if (!base && !(Number(body.categoriaId) > 0)) {
      const ref = variacao ? cores[0].row : (cores[0].pecas.find((pc) => /capa|case/i.test(String(pc.nome || ''))) || cores[0].pecas[0]);
      const refRow = variacao ? ref : (await q('SELECT id, name, category_id FROM products WHERE id = ?', [String(ref.id)]))[0];
      const prefixo = String(refRow?.name || '').replace(/\s+Cor:.*$/i, '').trim().split(/\s+/).slice(0, 3).join(' ');
      const pares = refRow ? await q(`SELECT s.connection_id, s.shopee_item_id FROM shopee_products s JOIN products p ON p.id = s.product_id
        WHERE p.category_id <=> ? AND p.name LIKE ? AND s.shopee_item_id IS NOT NULL AND COALESCE(s.status, 'active') NOT IN ('deleted', 'removido')
        ORDER BY s.connection_id = 'primary' DESC, s.updated_at DESC LIMIT 5`, [refRow.category_id ?? null, `${prefixo}%`]).catch(() => []) : [];
      for (const l of pares) {
        const info = await shopee(l.connection_id, 'GET', '/api/v2/product/get_item_base_info', { item_id_list: Number(l.shopee_item_id) }).catch(() => ({}));
        const it = info?.response?.item_list?.[0];
        if (it?.category_id && await ehFolha(it.category_id)) { base = it; resultado.baseDe = { itemId: Number(l.shopee_item_id), nome: txt(it.item_name, 120) }; break; } // parecido em categoria que deixou de ser folha não serve
      }
    }
    if (!base && variacao) { // família nova: categoria e atributos do Caio (como no produto simples)
      const categoriaId = Number(body.categoriaId);
      if (!(categoriaId > 0)) throw fail('Nenhuma cor da família está na Shopee: mande a categoriaId e os atributos (Caio).', 409);
      await exigirFolha(categoriaId); // shopee-categoria-folha-v1
      const arv = (await categoria({ categoriaId })).atributos;
      const modelos = await q('SELECT name, priority, active, rules, attribute_defaults, shopee_category_id, dangerous_terms FROM shopee_templates').catch(() => []);
      const padroes = modeloDoProduto(modelos, { nome: txt(cores[0].row.name, 300), sku: String(cores[0].row.sku), categoriaMdvId: cores[0].row.category_id }).padroes;
      const { lista, faltando } = montarAtributos(arv, body.atributos || {}, padroes);
      if (faltando.length) throw fail(`Faltam atributos obrigatórios da categoria: ${faltando.join(', ')}.`, 422);
      atributosNovos = lista;
      base = { category_id: categoriaId, brand: { brand_id: Number(body.marcaId) || 0, original_brand_name: txt(body.marca, 80) || 'NoBrand' }, attribute_list: [] };
    }
    if (!base) throw fail('Nenhuma capa da família está anunciada na Shopee (preciso dela para a categoria e os atributos).', 409);
    const atributos = atributosNovos || (base.attribute_list || []).map((a) => ({ attribute_id: a.attribute_id, attribute_value_list: (a.attribute_value_list || []).map((v) => (Number(v.value_id)
      ? { value_id: Number(v.value_id) } : { value_id: 0, original_value_name: v.original_value_name, ...(v.value_unit ? { value_unit: v.value_unit } : {}) })) }));
    // anúncio da capa sem atributo obrigatório novo da categoria: completa o que tem valor seguro (Tipo de Conexão = "Com fio, Sem conexão ou Outros")
    try {
      const arv = atributosNovos ? [] : (await categoria({ categoriaId: Number(base.category_id) })).atributos || [];
      const tem = new Set(atributos.map((a) => Number(a.attribute_id)));
      for (const a of arv.filter((x) => x.obrigatorio && !x.pai && !tem.has(x.attributeId))) {
        let op = a.attributeId === 100408 ? (a.opcoes || []).find((o) => /^wired$/i.test(o.nome)) : null;
        // shopee-familia-capa-v1: rádio = "Não" em acessório sem rádio (a mesma regra das peças dos kits)
        if (!op && semRadio(pai.name) && /bluetooth|wi-?fi|r[aá]dio\s*frequ|radio frequency/i.test(`${a.nomePt || ''} ${a.nome || ''}`)) op = (a.opcoes || []).find((o) => /^(n[aã]o|no)$/i.test(String(o.nomePt || o.nome || '').trim())) || null;
        if (!op) op = opcaoInmetroNA(a, pai.name); // shopee-inmetro-na-balanca-v1
        if (op) atributos.push({ attribute_id: a.attributeId, attribute_value_list: [{ value_id: op.valueId }] });
      }
    } catch (e) { logger.warn?.(`[${MARK}] atributos da família:`, txt(e?.message || e, 120)); }
    const titulo = txt(body.titulo || pai.name, 120);
    let descricao = String(body.descricao || cores[0].row.description || '').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    if (descricao.length < 25) descricao = `${titulo}.\nCores disponíveis: ${cores.map((x) => x.cor).join(', ')}.\nEscolha a cor na variação do anúncio.`; // shopee-familia-capa-v1: cadastro sem descrição (só o que se sabe)
    const fotos = [...new Set(cores.flatMap((x, i) => fotosDe(x.row).filter(https).slice(0, i ? 1 : MAX_FOTOS)))].slice(0, MAX_FOTOS);
    const probs = problemasRascunho({ titulo, descricao, preco: cores[0].preco, categoriaId: Number(base.category_id), fotos, pesoKg: Number(cores[0].row.weight_kg) || 0.1 });
    if (probs.length) throw fail(`Rascunho com problema: ${probs.map((x) => x.motivo).join('; ')}.`, 422);
    const pedidas = (Array.isArray(body.contas) && body.contas.length ? body.contas : (await contas()).map((c) => c.id)).map(String);
    const medidas = await medidasDoProduto(cores[0].row);
    const fotoDaCor = async (c, conta) => { const u = fotosDe(c.row).filter(https)[0]; if (!u) return null; try { return (await uploadImages({ images: [u] }, conta))[0] || null; } catch { return null; } };
    const gravarCor = async (c, conta, itemId, porSku, categoriaId, tituloAnuncio) => {
      await q(`INSERT INTO shopee_products (id, company_id, connection_id, product_id, shopee_item_id, shopee_model_id, shopee_model_sku, shopee_category_id, shopee_price, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NOW(), NOW())
        ON DUPLICATE KEY UPDATE shopee_item_id = VALUES(shopee_item_id), shopee_model_id = VALUES(shopee_model_id), shopee_model_sku = VALUES(shopee_model_sku), shopee_category_id = VALUES(shopee_category_id), shopee_price = VALUES(shopee_price), status = 'active', updated_at = NOW()`,
        [crypto.randomUUID(), c.row.company_id || null, conta, String(c.row.id), itemId, porSku.get(String(c.row.sku)) || null, String(c.row.sku), Number(categoriaId) || null, c.preco]);
      await q('INSERT INTO mdv_shopee_publicacoes (product_id, sku, connection_id, shopee_item_id, preco, titulo, estado, aprovacao) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [String(c.row.id), String(c.row.sku), conta, itemId, c.preco, String(tituloAnuncio).slice(0, 200), 'publicado', JSON.stringify(ap)]);
    };
    for (const conta of pedidas) {
      const trava = `familia|${paiId}|${conta}`;
      if (emAndamento.has(trava)) { resultado.pulados.push({ conta, motivo: 'já está sendo publicado agora' }); continue; }
      emAndamento.add(trava);
      let itemId = 0;
      try {
        const ja = await q(`SELECT DISTINCT p.sku, s.shopee_item_id, s.product_id FROM shopee_products s JOIN products p ON p.id = s.product_id WHERE s.connection_id = ? AND s.shopee_item_id IS NOT NULL
          AND COALESCE(s.status, 'active') NOT IN ('deleted', 'removido') AND s.product_id IN (?)`, [conta, filhosIds]); // shopee-familia-capa-v1: todas as cores (até as sem estoque) contam
        if (ja.length) {
          // shopee-familia-cor-nova-v1 (12/12/2026, dono: "quando entrar uma nova variação de um anúncio já publicado?"): as cores que já estão
          // na conta são do MESMO anúncio de família (com a variação Cor) → as cores novas entram nele (update_tier_variation + add_model).
          // Cor solta (anúncio próprio) ou cores em anúncios diferentes → como antes: pula, para não duplicar.
          const itens = [...new Set(ja.map((x) => Number(x.shopee_item_id)).filter(Boolean))];
          let ml = null;
          if (itens.length === 1) ml = await shopee(conta, 'GET', '/api/v2/product/get_model_list', { item_id: itens[0] }).catch(() => null);
          const tvAtual = ml?.response?.tier_variation?.[0];
          if (itens.length !== 1 || !tvAtual || (ml?.response?.tier_variation || []).length > 1 || !(ml?.response?.model || []).length) { resultado.pulados.push({ conta, motivo: `já tem anúncio de cor nessa conta (${ja.map((x) => x.sku).join(', ')}): apague o solto antes, para não duplicar` }); continue; }
          const ligados = new Set(ja.map((x) => String(x.product_id)));
          // cores-novas-v1 (30/12/2026, capa CSRC855G; dono: "corrija e faça ficar automatico"): a rodada anterior criou as opções e parou no
          // add_model (a Shopee recusa cor nova em anúncio com promoção). A opção existia, então a família parecia completa. Agora vale o MODELO:
          // opção sem modelo é cor que falta. E a cor nova entra pelo preço que o anúncio já usa, não pelo da conta da rodada.
          const modelosAtuais = ml?.response?.model || [];
          const comModelo = new Set(modelosAtuais.map((x) => String(x.model_sku || '')).filter(Boolean));
          const temIndice = modelosAtuais.every((x) => Array.isArray(x.tier_index));
          const indiceDaCor = (cor) => (tvAtual.option_list || []).findIndex((o) => String(o.option || '').toLowerCase() === cor.toLowerCase());
          const opcaoVazia = (i) => i >= 0 && temIndice && !modelosAtuais.some((x) => Number(x.tier_index[0]) === i);
          const semVinculo = cores.filter((c) => !ligados.has(String(c.row.id)) && comModelo.has(String(c.row.sku)));
          if (semVinculo.length) { const m0 = new Map(modelosAtuais.map((x) => [String(x.model_sku || ''), Number(x.model_id) || null])); for (const c of semVinculo) await gravarCor(c, conta, itens[0], m0, base?.category_id, titulo); }
          const novas = cores.filter((c) => { if (ligados.has(String(c.row.id)) || comModelo.has(String(c.row.sku))) return false; const i = indiceDaCor(c.cor); return i < 0 || opcaoVazia(i); });
          const precoAnuncio = Math.max(0, ...modelosAtuais.map((x) => Number(x.price_info?.[0]?.original_price) || 0));
          for (let k = novas.length - 1; k >= 0; k--) {
            const c = novas[k]; if (precoAnuncio > 0) { novas[k] = { ...c, preco: precoAnuncio }; }
            if (taxaShopee(novas[k].preco).liquido - reais(c.row.price_cost) <= 0) { resultado.pulados.push({ conta, sku: c.row.sku, motivo: `o preço do anúncio (R$ ${novas[k].preco.toFixed(2)}) não cobre o custo da cor ${c.cor}` }); novas.splice(k, 1); }
          }
          const opcoes = (tvAtual.option_list || []).map((o) => ({ option: String(o.option || ''), ...(o.image?.image_id ? { image: { image_id: o.image.image_id } } : {}) }));
          // opção antiga sem foto: põe a foto da cor (a mesma melhoria das famílias novas)
          let fotoNova = false;
          for (const o of opcoes) { if (o.image) continue; const c = cores.find((x) => x.cor.toLowerCase() === o.option.toLowerCase()); const id = c ? await fotoDaCor(c, conta) : null; if (id) { o.image = { image_id: id }; fotoNova = true; } }
          if (!novas.length && !fotoNova) { resultado.pulados.push({ conta, motivo: 'família completa nessa conta' }); continue; }
          // shopee-familia-foto-cor-v1 (16/12/2026, Nº 2415: "Please add image for all options in the first variation or leave them all empty"): a
          // Shopee quer foto em TODAS as cores ou em nenhuma. Cores antigas todas com foto → só entram as cores novas que têm foto; as sem foto
          // esperam (1 aviso: falta foto da cor X). Cores antigas sem foto → nenhuma opção leva foto (o anúncio sai igual, sem travar).
          const fotoNovas = [];
          for (const c of novas) { const i = indiceDaCor(c.cor); fotoNovas.push((i >= 0 && opcoes[i].image?.image_id) || await fotoDaCor(c, conta)); }
          const antigasComFoto = opcoes.every((o) => o.image);
          const semFoto = antigasComFoto ? novas.filter((_c, k) => !fotoNovas[k]) : [];
          if (semFoto.length) resultado.pulados.push({ conta, motivo: `falta foto da cor ${semFoto.map((x) => x.cor).join(', ')} (entra quando a foto chegar)`, faltaFoto: semFoto.map((x) => x.row.sku) });
          for (let k = novas.length - 1; k >= 0; k--) if (semFoto.includes(novas[k])) { novas.splice(k, 1); fotoNovas.splice(k, 1); }
          let opcaoNova = false; const posicao = [];
          novas.forEach((c, k) => { const i = indiceDaCor(c.cor); if (i >= 0) { posicao.push(i); return; } opcoes.push({ option: c.cor, ...(fotoNovas[k] ? { image: { image_id: fotoNovas[k] } } : {}) }); posicao.push(opcoes.length - 1); opcaoNova = true; });
          if (!opcoes.every((o) => o.image)) for (const o of opcoes) delete o.image;
          if (!novas.length && !fotoNova) continue;
          const tvNova = { item_id: itens[0], tier_variation: [{ name: String(tvAtual.name || 'Cor'), option_list: opcoes }] };
          // cores-novas-v1: tira da promoção "leve N" antes e recria igual depois (mesmo com erro no meio)
          let pausa = null;
          if (novas.length) { pausa = await tirarDaPromocao(conta, itens[0]); if (pausa.motivo) { resultado.pulados.push({ conta, motivo: pausa.motivo }); continue; } }
          try {
          let up = opcaoNova || fotoNova ? await shopee(conta, 'POST', '/api/v2/product/update_tier_variation', tvNova) : {};
          // shopee-gtin-modelo-v1 (13/12/2026, capa C85: "The GTIN code is mandatory"): modelo antigo sem GTIN → põe SEM GTIN (regra do dono, 09/12) e tenta de novo
          if (up?.error && /gtin/i.test(String(up?.message || up?.error))) {
            const mods = (ml?.response?.model || []).map((x) => ({ model_id: Number(x.model_id), gtin_code: SEM_GTIN })).filter((x) => x.model_id);
            if (mods.length) await shopee(conta, 'POST', '/api/v2/product/update_model', { item_id: itens[0], model: mods }).catch(() => null);
            up = await shopee(conta, 'POST', '/api/v2/product/update_tier_variation', tvNova);
          }
          if (up?.error) throw new Error(`cores novas (variação): ${txt(up?.message || up?.error, 300)}`);
          if (novas.length) {
            const pedidoModelos = { item_id: itens[0], model_list: novas.map((c, k) => ({ tier_index: [posicao[k]], original_price: c.preco, model_sku: String(c.row.sku).slice(0, 100), seller_stock: [{ stock: c.estoque }], gtin_code: SEM_GTIN })) };
            let am;
            for (let v = 0; v < 6; v++) { // a promoção encerrada leva alguns segundos para soltar o anúncio
              am = await shopee(conta, 'POST', '/api/v2/product/add_model', pedidoModelos);
              if (!/promotion/i.test(`${am?.error || ''} ${am?.message || ''}`)) break;
              await new Promise((ok) => setTimeout(ok, pausaPromoMs));
            }
            if (am?.error) throw new Error(`cores novas (modelos): ${txt(am?.message || am?.error, 300)}`);
            const porSku2 = await variacoesDoAnuncio(conta, itens[0], novas.map((c) => String(c.row.sku)), am);
            for (const c of novas) await gravarCor(c, conta, itens[0], porSku2, base?.category_id, titulo);
          }
          } finally { if (pausa?.linhas?.length) { const v = await voltarPromocoes(pausa.linhas); if (v.erro) resultado.erros.push({ conta, motivo: `a promoção "leve 2" do anúncio ${itens[0]} não voltou: ${v.erro}. Tento de novo sozinho na próxima rodada` }); } }
          resultado.atualizados = [...(resultado.atualizados || []), { conta, itemId: itens[0], link: await linkDoAnuncio(conta, itens[0]), coresNovas: novas.map((x) => x.cor), fotosNasCores: true }];
          continue;
        }
        // shopee-familia-capa-v1: antes de criar, procura na Shopee um anúncio vivo com o SKU da família ou de uma cor (anúncio antigo sem vínculo)
        let vivo = null;
        try { for (const s of [String(pai.sku), ...cores.map((x) => String(x.row.sku))]) { const id = await vivoNaShopee(conta, s); if (id) { vivo = { s, id }; break; } } }
        catch (e) { resultado.pulados.push({ conta, motivo: `não consegui conferir na Shopee se o anúncio já existe (${txt(e?.message || e, 100)}): não criei, para não duplicar` }); continue; }
        if (vivo) { resultado.pulados.push({ conta, motivo: `já existe anúncio vivo com o SKU ${vivo.s} (item ${vivo.id}) sem vínculo no MdV: não criei, para não duplicar`, itemId: vivo.id, link: await linkDoAnuncio(conta, vivo.id) }); continue; }
        const imagens = await uploadImages({ images: fotos }, conta);
        if (!imagens.length) throw new Error('nenhuma foto subiu para a Shopee');
        const resp = await shopee(conta, 'POST', '/api/v2/product/add_item', {
          item_name: titulo, description: descricao.slice(0, DESCRICAO_MAX), original_price: Math.min(...cores.map((x) => x.preco)),
          seller_stock: [{ stock: cores.reduce((s, x) => s + x.estoque, 0) }], weight: Number(cores[0].row.weight_kg) > 0.01 ? r2(Number(cores[0].row.weight_kg)) : 0.1,
          item_status: 'NORMAL', category_id: Number(base.category_id), image: { image_id_list: imagens.slice(0, MAX_FOTOS) },
          brand: { brand_id: Number(base.brand?.brand_id) || 0, original_brand_name: txt(base.brand?.original_brand_name, 80) || 'NoBrand' },
          logistic_info: await canais(conta), attribute_list: atributos, item_sku: String(pai.sku).slice(0, 100), condition: 'NEW', gtin_code: SEM_GTIN,
          ...(medidas.height ? { dimension: { package_length: medidas.length, package_width: medidas.width, package_height: medidas.height } } : {}),
        });
        itemId = Number(resp?.response?.item_id);
        if (resp?.error || !itemId) throw new Error(txt(resp?.message || resp?.error || 'a Shopee não devolveu o item', 300));
        // shopee-familia-cor-nova-v1: cada opção de cor com a foto da capa daquela cor (o cliente toca na cor e vê o que vai receber)
        const fotosCor = []; for (const c of cores) fotosCor.push(await fotoDaCor(c, conta));
        if (!fotosCor.every(Boolean)) fotosCor.fill(null); // shopee-familia-foto-cor-v1: foto em todas as cores ou em nenhuma (regra da Shopee)
        const tv = await shopee(conta, 'POST', '/api/v2/product/init_tier_variation', {
          item_id: itemId, tier_variation: [{ name: 'Cor', option_list: cores.map((x, i) => ({ option: x.cor, ...(fotosCor[i] ? { image: { image_id: fotosCor[i] } } : {}) })) }],
          model: cores.map((x, i) => ({ tier_index: [i], original_price: x.preco, model_sku: String(x.row.sku).slice(0, 100), seller_stock: [{ stock: x.estoque }], gtin_code: SEM_GTIN })), // shopee-gtin-modelo-v1
        });
        if (tv?.error) throw new Error(`variações: ${txt(tv?.message || tv?.error, 300)}`);
        const porSku = await variacoesDoAnuncio(conta, itemId, cores.map((x) => String(x.row.sku)), tv);
        for (const c of cores) await gravarCor(c, conta, itemId, porSku, base.category_id, titulo);
        resultado.publicados.push({ conta, itemId, link: await linkDoAnuncio(conta, itemId), cores: cores.map((x) => x.cor) });
      } catch (e) {
        resultado.erros.push({ conta, motivo: txt(e?.message || e, 400) });
        if (itemId) { // item sem as variações não fica no ar (seria um anúncio solto e errado)
          const d = await shopee(conta, 'POST', '/api/v2/product/delete_item', { item_id: itemId }).catch(() => null);
          if (d?.error) resultado.erros.push({ conta, motivo: `o item ${itemId} ficou sem variações e não consegui apagar: apague na Shopee` });
        }
      } finally { emAndamento.delete(trava); }
    }
    if (resultado.publicados.length || (resultado.atualizados || []).length) { try { await resync(cores.map((x) => String(x.row.id))); } catch (e) { logger.warn?.(`[${MARK}] resync:`, txt(e?.message || e, 120)); } }
    resultado.cores = cores.map((x) => ({ sku: String(x.row.sku), cor: x.cor, preco: x.preco, estoque: x.estoque }));
    return resultado;
  }

  /** shopee-sku-vivo-v1 (10/12/2026, dono "1": a Elisa confere antes de avisar "anúncio apagado"): anúncios vivos de um SKU em cada conta.
   *  Junta a busca da Shopee pelo SKU do anúncio (pega o repetido que não ficou gravado, como o de 09/12) com os vínculos do MdV.
   *  repetido = conta com mais de 1 anúncio vivo desse SKU. Só leitura. */
  /** shopee-kit-sku-v1: anúncio vivo (NORMAL/UNLIST/REVIEWING) com esse item_sku na conta; null se não tem. Erro na busca = lança. */
  async function vivoNaShopee(conta, sku) {
    const r = await shopee(conta, 'GET', '/api/v2/product/search_item', { offset: 0, page_size: 50, item_sku: String(sku).slice(0, 100) });
    if (r?.error) throw new Error(txt(r.message || r.error, 120));
    const ids = (r?.response?.item_id_list || []).map(Number).filter((n) => n > 0);
    if (!ids.length) return null;
    const b = await shopee(conta, 'GET', '/api/v2/product/get_item_base_info', { item_id_list: ids.slice(0, 50).join(',') });
    if (b?.error) throw new Error(txt(b.message || b.error, 120));
    const it = (b?.response?.item_list || []).find((x) => ['NORMAL', 'UNLIST', 'REVIEWING'].includes(String(x.item_status)));
    return it ? Number(it.item_id) : null;
  }
  // marca-proibida-v1 (12/12/2026): limpeza das marcas de receptor pirata — vendas do item e excluir SÓ sem venda (com venda: o dono decide)
  async function itemSituacao(query = {}) {
    const conta = String(query.conta || PRIMARY); const itemId = Number(query.itemId);
    if (!(itemId > 0)) throw fail('Informe o itemId.');
    const [b, x] = await Promise.all([shopee(conta, 'GET', '/api/v2/product/get_item_base_info', { item_id_list: itemId }), shopee(conta, 'GET', '/api/v2/product/get_item_extra_info', { item_id_list: itemId })]);
    if (b?.error || x?.error) throw fail(`Shopee: ${txt(b?.message || b?.error || x?.message || x?.error, 200)}`, 502);
    const it = b?.response?.item_list?.[0]; const ex = x?.response?.item_list?.[0];
    if (!it) return { conta, itemId, existe: false, vendas: 0 };
    return { conta, itemId, existe: true, titulo: it.item_name || '', status: it.item_status || '', vendas: Number(ex?.sale) || 0, link: await linkDoAnuncio(conta, itemId) };
  }
  async function itemExcluir(body = {}) {
    const ap = body.aprovacao || {};
    if (!txt(ap.por, 120) || !txt(ap.em, 40)) throw fail('Excluir exige a aprovação registrada (por, em).', 403);
    const s = await itemSituacao(body);
    if (s.existe && s.vendas > 0 && !(body.comVenda === true && String(ap.proposta || '').includes(String(s.itemId)))) throw fail(`O anúncio ${s.itemId} tem ${s.vendas} venda(s): página com venda não se mexe (o dono decide).`, 409);
    if (s.existe) {
      const d = await shopee(s.conta, 'POST', '/api/v2/product/delete_item', { item_id: s.itemId });
      if (d?.error) {
        // shopee-ocultar-peca-kit-v1: peça de kit nativo não pode ser excluída ("Cannot delete component SKU of a Kit"): o anúncio fica oculto
        if (/component sku of a kit/i.test(String(d.message || d.error))) {
          const u = await shopee(s.conta, 'POST', '/api/v2/product/unlist_item', { item_list: [{ item_id: s.itemId, unlist: true }] });
          if (u?.error || (u?.response?.failure_list || []).length) throw fail(`Shopee (ocultar): ${txt(u?.message || u?.error || JSON.stringify(u?.response?.failure_list), 200)}`, 502);
          await q("UPDATE shopee_products SET status = 'unlisted', updated_at = NOW() WHERE connection_id = ? AND shopee_item_id = ?", [s.conta, s.itemId]);
          return { ...s, excluido: false, oculto: true, motivo: txt(body.motivo, 200), porque: 'a Shopee não deixa excluir a peça de um kit: o anúncio ficou oculto' };
        }
        throw fail(`Shopee: ${txt(d.message || d.error, 200)}`, 502);
      }
    }
    await q("UPDATE shopee_products SET status = 'deleted', updated_at = NOW() WHERE connection_id = ? AND shopee_item_id = ?", [s.conta, s.itemId]);
    return { ...s, excluido: true, motivo: txt(body.motivo, 200) };
  }
  async function skuVivo(query = {}) {
    await ensure();
    const sku = txt(query.sku, 100);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,99}$/.test(sku)) throw fail('Informe o sku.');
    const VIVO = new Set(['NORMAL', 'UNLIST', 'REVIEWING']);
    const out = { sku, contas: [], repetidos: [], buscaFalhou: [] };
    for (const c of await contas()) {
      const ids = new Set();
      try {
        const r = await shopee(c.id, 'GET', '/api/v2/product/search_item', { offset: 0, page_size: 50, item_sku: sku });
        if (r?.error) throw new Error(txt(r.message || r.error, 120));
        for (const id of r?.response?.item_id_list || []) ids.add(Number(id));
      } catch (e) { out.buscaFalhou.push({ conta: c.id, motivo: txt(e?.message || e, 120) }); }
      const db = await q(`SELECT DISTINCT s.shopee_item_id FROM shopee_products s JOIN products p ON p.id = s.product_id
        WHERE p.sku = ? AND s.connection_id = ? AND s.shopee_item_id IS NOT NULL`, [sku, c.id]);
      for (const x of db) ids.add(Number(x.shopee_item_id));
      const anuncios = [];
      const lista = [...ids].filter((n) => n > 0);
      for (let i = 0; i < lista.length; i += 50) {
        const r = await shopee(c.id, 'GET', '/api/v2/product/get_item_base_info', { item_id_list: lista.slice(i, i + 50).join(',') }).catch(() => ({}));
        for (const it of r?.response?.item_list || []) {
          if (!VIVO.has(String(it.item_status))) continue;
          anuncios.push({ itemId: Number(it.item_id), status: String(it.item_status), itemSku: txt(it.item_sku, 100), nome: txt(it.item_name, 120),
            tipo: String(it.item_sku || '') === sku ? 'solto' : 'variação', link: await linkDoAnuncio(c.id, Number(it.item_id)) });
        }
      }
      out.contas.push({ conta: c.id, nome: c.nome, anuncios });
      if (anuncios.length > 1) out.repetidos.push({ conta: c.id, nome: c.nome, itens: anuncios.map((a) => a.itemId) });
    }
    return out;
  }

  /** plataformas-comunicados-v1 (10/12/2026, dono "1": mudanças na plataforma em geral vão para o agente da área analisar):
   *  comunicados que as plataformas mandam ao vendedor, para o painel (Elisa, leitura diária). Só leitura.
   *  ML: GET /communications/notices (novidades, políticas, oportunidades vigentes). Shopee: notificações da Central do Vendedor
   *  de cada conta (get_shop_notification) a partir de `desde` (unix), sem as de pedido (o painel filtra o resto com a IA).
   *  Fica aqui porque este módulo já tem a Shopee das duas contas e o pool (o ML vem do mercadoLivreServer). */
  const RE_NOTIF_PEDIDO = /^(novo pedido|prossiga para enviar|pedido (cancelado|conclu|entregue|enviado)|reivindica|devolu|reembolso|avalia|mensagem|pagamento (do pedido|confirmado))/i;
  async function comunicados(query = {}) {
    const desde = Math.max(0, Number(query.desde) || Math.floor(now() / 1000) - 7 * 86400);
    const semHtml = (t) => String(t || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const out = { desde, itens: [], erros: [] };
    try {
      const j = await mlGet('/communications/notices?limit=50&offset=0');
      if (j?.error) throw new Error(txt(j.message || j.error, 120));
      for (const n of j?.results || []) out.itens.push({ plataforma: 'Mercado Livre', conta: 'ml', id: `ml:${n.id}`, titulo: txt(n.label, 200), texto: txt(semHtml(n.description), 1500),
        categoria: txt([n.category, n.sub_category].filter(Boolean).join('/'), 80), tags: (n.tags || []).map((t) => txt(t.label, 40)).filter(Boolean).slice(0, 6),
        links: (n.actions || []).map((a) => txt(a.link, 300)).filter((u) => /^https:\/\//.test(u)).slice(0, 3) });
    } catch (e) { out.erros.push({ fonte: 'Mercado Livre', motivo: txt(e?.message || e, 160) }); }
    for (const c of await contas()) {
      try {
        let cursor = ''; let voltas = 0;
        do {
          const j = await shopee(c.id, 'GET', '/api/v2/shop/get_shop_notification', { page_size: 50, ...(cursor ? { cursor } : {}) });
          if (j?.error) throw new Error(txt(j.message || j.error, 120));
          const lista = j?.data || j?.response?.data || [];
          for (const n of lista) {
            if (Number(n.create_time) < desde) { cursor = ''; break; }
            if (RE_NOTIF_PEDIDO.test(String(n.title || '').trim())) continue;
            out.itens.push({ plataforma: 'Shopee', conta: c.id, contaNome: c.nome, id: `shopee:${c.id}:${n.notification_id}`, titulo: txt(n.title, 200), texto: txt(semHtml(n.content), 1500),
              em: Number(n.create_time) || null, links: /^https?:\/\//.test(String(n.url || '')) ? [txt(String(n.url).replace(/^http:/, 'https:'), 300)] : [] });
          }
          const ultimo = lista[lista.length - 1];
          cursor = lista.length && Number(ultimo?.create_time) >= desde && j?.cursor ? String(j.cursor) : '';
        } while (cursor && ++voltas < 6);
      } catch (e) { out.erros.push({ fonte: `Shopee ${c.nome}`, motivo: txt(e?.message || e, 160) }); }
    }
    return out;
  }

  /** shopee-publicacoes-v1 (09/12, #363: o Cloudflare corta em ~100 s e a publicação continua): o que saiu do produto nas últimas 3 h. */
  async function publicacoes(query = {}) {
    const id = String(query.productId || '').trim();
    if (!/^[0-9a-z-]{1,36}$/i.test(id)) throw fail('Informe o productId.');
    await ensure();
    const rows = await q(`SELECT connection_id, shopee_item_id, estado, erro, created_at FROM mdv_shopee_publicacoes WHERE product_id = ? AND created_at > NOW() - INTERVAL 3 HOUR ORDER BY id`, [id]);
    const publicados = []; const erros = [];
    for (const r of rows) {
      if (r.estado === 'publicado' && r.shopee_item_id) publicados.push({ conta: String(r.connection_id), itemId: Number(r.shopee_item_id), link: await linkDoAnuncio(String(r.connection_id), Number(r.shopee_item_id)) });
      else if (r.estado === 'erro') erros.push({ conta: String(r.connection_id), motivo: txt(r.erro, 300) });
    }
    const ok = new Set(publicados.map((x) => x.conta));
    return { productId: id, publicados, erros: erros.filter((x) => !ok.has(x.conta)), pulados: [], semVideo: [] };
  }

  // video-plataformas-v1 (dono, 16/12/2026: "em cada plataforma coloque o status do video"): o anúncio tem vídeo na Shopee?
  // GET /agent/monitor/shopee/videos?itens=conta:itemId,... → { itens: { 'conta:itemId': true | false | null } } (só leitura, cache 6 h)
  const cacheVideoItem = new Map();
  async function videosDosItens(query = {}) {
    const pares = [...new Set(String(query.itens || '').split(',').map((s) => s.trim()).filter((s) => /^[\w-]{1,60}:\d{3,20}$/.test(s)))].slice(0, 60);
    const out = {}; const falta = new Map();
    for (const k of pares) {
      const c = cacheVideoItem.get(k);
      if (c && now() - c.em < 6 * 3600e3) { out[k] = c.v; continue; }
      const [conta, item] = k.split(':');
      if (!falta.has(conta)) falta.set(conta, []);
      falta.get(conta).push(item);
    }
    for (const [conta, ids] of falta) {
      for (let i = 0; i < ids.length; i += 50) {
        const parte = ids.slice(i, i + 50); let lista = [];
        try { lista = (await shopee(conta, 'GET', '/api/v2/product/get_item_base_info', { item_id_list: parte.join(',') }))?.response?.item_list || []; } catch {}
        for (const it of lista) {
          const k = `${conta}:${it.item_id}`; const v = Array.isArray(it.video_info) && it.video_info.length > 0;
          cacheVideoItem.set(k, { em: now(), v }); out[k] = v;
        }
        for (const id of parte) if (!(`${conta}:${id}` in out)) out[`${conta}:${id}`] = null;
      }
    }
    if (cacheVideoItem.size > 5000) cacheVideoItem.delete(cacheVideoItem.keys().next().value);
    return { itens: out };
  }

  function register(fastify, { authorize }) {
    app = fastify;
    const rota = (fn, de) => async (req, reply) => {
      if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
      reply.header('Cache-Control', 'no-store');
      try { return await fn(de === 'body' ? (req.body || {}) : (req.query || {})); } catch (error) {
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
        logger.error?.(`[${MARK}] falhou:`, txt(error?.message || error, 200));
        return reply.code(500).send({ error: 'Falha na rota da Shopee da equipe.' });
      }
    };
    fastify.get('/agent/monitor/shopee/contas', rota(async () => ({ contas: await contas() }), 'query'));
    fastify.get('/agent/monitor/shopee/candidatos', rota(async (x) => ({ itens: await candidatos(x) }), 'query'));
    fastify.get('/agent/monitor/shopee/base', rota(base, 'query'));
    fastify.get('/agent/monitor/shopee/categoria', rota(categoria, 'query'));
    fastify.post('/agent/monitor/shopee/custos', rota(async (b) => taxaShopee(b.preco), 'body'));
    fastify.post('/agent/monitor/shopee/publicar', rota(publicar, 'body'));
    fastify.get('/agent/monitor/shopee/publicacoes', rota(publicacoes, 'query'));
    fastify.post('/agent/monitor/shopee/video', rota(videoEmAnuncios, 'body'));
    fastify.get('/agent/monitor/shopee/videos', rota(videosDosItens, 'query')); // video-plataformas-v1
    fastify.get('/agent/monitor/shopee/kit/base', rota(kitBase, 'query'));
    fastify.get('/agent/monitor/shopee/kit/candidatos', rota(async (x) => ({ itens: await kitCandidatos(x) }), 'query'));
    fastify.post('/agent/monitor/shopee/kit/publicar', rota(publicarKit, 'body'));
    fastify.post('/agent/monitor/shopee/kit/familia/publicar', rota(publicarKitFamilia, 'body')); // shopee-kit-familia-v1
    fastify.post('/agent/monitor/shopee/promocoes/voltar', rota(promocoesPendentes, 'body')); // cores-novas-v1
    fastify.get('/agent/monitor/shopee/item/situacao', rota(itemSituacao, 'query')); // marca-proibida-v1
    fastify.post('/agent/monitor/shopee/item/excluir', rota(itemExcluir, 'body')); // marca-proibida-v1
    fastify.get('/agent/monitor/shopee/kit/familia/candidatos', rota(async (x) => ({ itens: await familiaCandidatos(x) }), 'query')); // shopee-familia-candidatos-v1
    fastify.get('/agent/monitor/shopee/sku-vivo', rota(skuVivo, 'query')); // shopee-sku-vivo-v1
    fastify.get('/agent/monitor/plataformas/comunicados', rota(comunicados, 'query')); // plataformas-comunicados-v1
  }
  return { videosDosItens, contas, candidatos, base, categoria, folha, ehFolha, inmetroNaoAplica, opcaoInmetroNA, publicar, kitBase, kitCandidatos, publicarKit, publicarKitFamilia, promocoesPendentes, skuVivo, comunicados, corrigirPeca, semRadio, familiaCandidatos, itemSituacao, itemExcluir, register, ensure };
}

module.exports = { travaShopee, MARK, createAgentShopee, videosCandidatos, ehFaltaGtin, taxaShopee, problemasRascunho, atributosDaArvore, valorDoAtributo, montarAtributos, modeloDoProduto };
