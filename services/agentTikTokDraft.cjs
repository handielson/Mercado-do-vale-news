'use strict';

// agent-tiktok-v1 (16/12/2026, dono: "Faça a equipe toda do TikTok ... não poste nada manual ... siga exatamente o que já temos nas
// outras plataformas, caso precise coloque mais agentes"). Rotas que a equipe de anúncios do painel (CCE) usa para o TikTok Shop,
// no mesmo molde da Shopee (agent-shopee-v1). Chave do monitor no x-agent-key.
//   GET  /agent/monitor/tiktok/candidatos?limite=   rascunhos parados e reprovados primeiro; depois produto ativo, com estoque, sem anúncio
//   GET  /agent/monitor/tiktok/base?productId=      cadastro + categoria (mapa da loja ou a recomendada pelo TikTok) + variações/peças
//   GET  /agent/monitor/tiktok/categoria?categoriaId=  atributos da categoria (obrigatórios e opções)
//   POST /agent/monitor/tiktok/publicar {...}       cria o rascunho (rota da loja), troca título/preço/estoque/atributos e manda para revisão
//   GET  /agent/monitor/tiktok/acompanhar           o que a equipe mandou e já saiu da revisão (ativo ou reprovado, com o motivo)
// Regras (as mesmas do ML e da Shopee): celular/tablet/IMEI fora; sem estoque, preço, custo ou foto fora; custo >= preço fora;
// marca proibida fora; publicar exige `aprovacao` {por, em, proposta}.
const { motivoExclusao, faltaParaAnunciar, certificacoesDe, ACCESSORY_CATEGORY_IDS } = require('./agentMercadoLivreDraft.cjs');
const { listaNaoPostar } = require('./naoPostar.cjs'); // nao-postar-pilhas-v1: lê marketplace_nao_postar
const { catalogMeasures, estoqueEfetivo, comboColunasSql } = require('./mercadoLivrePublication.cjs');

const MARK = 'agent-tiktok-v1';
const TITULO_MIN = 25;
const TITULO_MAX = 255;
const LIMITE_PADRAO = 20;
const LIMITE_MAXIMO = 2000; // tiktok-fila-inteira-v1: a equipe tira os travados antes de escolher; com 100 eles escondiam os liberados
const MAX_TENTATIVAS = 3;

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const txt = (v, n = 300) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, n);
const json = (v, d) => { if (v == null) return d; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return d; } };
const reais = (c) => Number((Math.round(Number(c) || 0) / 100).toFixed(2));
const https = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
const fotosDe = (row) => { const l = json(row.images, []); const f = (Array.isArray(l) ? l : []).filter((u) => typeof u === 'string' && https(u)); if (!f.length && https(row.image_url)) f.push(row.image_url); return f; };
const idOk = (v) => /^[0-9a-z-]{1,36}$/i.test(String(v || ''));

const MARCA_SQL = `COALESCE((SELECT b.name FROM brands b WHERE b.id = p.brand_id LIMIT 1),
    (SELECT b.name FROM brands b WHERE CAST(b.id AS CHAR) = p.brand OR b.name = p.brand LIMIT 1), NULLIF(p.brand, '')) AS brand_name`;
const PRODUTO_SQL = `p.id, p.sku, p.name, p.price_retail, p.price_cost, p.stock_quantity, p.status, p.is_parent, p.is_virtual, p.is_gift, p.is_combo,
  ${comboColunasSql('p')}, p.parent_id, p.category_id, p.images, p.image_url, p.specs, p.weight_kg, p.dimensions, ${MARCA_SQL}`;

/** Motivo de reprovação do TikTok em texto (audit_failed_reasons do produto). Pura. */
function motivosReprovacao(remoto = {}) {
  const l = Array.isArray(remoto?.audit_failed_reasons) ? remoto.audit_failed_reasons : [];
  const out = [];
  for (const a of l) {
    const pos = txt(a?.position, 60);
    for (const r of (Array.isArray(a?.reasons) ? a.reasons : [])) out.push(txt(`${pos ? `${pos}: ` : ''}${r}`, 300));
    for (const s of (Array.isArray(a?.suggestions) ? a.suggestions : [])) out.push(txt(`sugestão: ${s}`, 300));
  }
  return [...new Set(out.filter(Boolean))].slice(0, 8);
}

/** Atributos da categoria no formato da equipe. Pura. */
function atributosDaCategoria(attrs = []) {
  return (Array.isArray(attrs) ? attrs : [])
    .filter((a) => a && String(a.type || 'PRODUCT_PROPERTY') !== 'SALES_PROPERTY')
    .map((a) => ({ id: String(a.id), nome: txt(a.name, 120), obrigatorio: a.is_required === true || a.is_requried === true,
      opcoes: (Array.isArray(a.values) ? a.values : []).map((v) => ({ id: String(v.id), nome: txt(v.name, 120) })).slice(0, 300),
      livre: !(Array.isArray(a.values) && a.values.length) || a.is_customizable === true, multiplo: a.is_multiple_selection === true }));
}

/** Escolhas da equipe {id: valor} → formato da rota da loja [{id, value_id|value_name}]. Valor fora das opções vira texto só se o
 *  atributo aceita texto. Pura. Devolve {lista, invalidos}. */
function escolhasParaApi(atributos = [], valores = {}) {
  const porId = new Map(atributos.map((a) => [String(a.id), a]));
  const sem = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const lista = []; const invalidos = [];
  for (const [k, bruto] of Object.entries(valores || {})) {
    const a = porId.get(String(k)); const v = txt(Array.isArray(bruto) ? bruto[0] : bruto, 200);
    if (!a || !v) continue;
    const op = a.opcoes.find((o) => sem(o.nome) === sem(v) || o.id === v);
    if (op) lista.push({ id: a.id, value_id: op.id, value_name: op.nome });
    else if (!a.opcoes.length) lista.push({ id: a.id, value_name: v });
    else invalidos.push(a.nome);
  }
  return { lista, invalidos };
}

/** Situação do vínculo para a fila da equipe. Pura. */
function situacaoDoVinculo(link) {
  const st = String(link?.status || '').toUpperCase();
  if (!link || !link.tiktok_product_id) return 'novo';
  if (st === 'DRAFT') return 'rascunho';
  if (st === 'FAILED') return 'reprovado';
  return '';
}

function createAgentTikTok({ pool, insumos = null, tiktok, subirVideo = null, armazens, listagem, comAtributos, inject = null, resync = async () => null, logger = console, now = () => Date.now(),
  acessorios = ACCESSORY_CATEGORY_IDS } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error(`${MARK}: falta pool`);
  for (const [n, f] of Object.entries({ tiktok, armazens, listagem, comAtributos })) if (typeof f !== 'function') throw new Error(`${MARK}: falta ${n}`);
  const q = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
  let app = null;
  let pronto = null;
  const ensure = () => (pronto ||= q(`CREATE TABLE IF NOT EXISTS mdv_tiktok_publicacoes (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, product_id VARCHAR(64) NOT NULL, sku VARCHAR(80) NULL, tiktok_product_id VARCHAR(80) NULL,
      preco DECIMAL(10,2) NULL, titulo VARCHAR(300) NULL, estado VARCHAR(20) NOT NULL, erro VARCHAR(1000) NULL, aprovacao JSON NULL,
      avisado TINYINT NOT NULL DEFAULT 0, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NULL,
      INDEX idx_mtp_prod (product_id), INDEX idx_mtp_estado (estado)) DEFAULT CHARSET=utf8mb4`).catch((e) => { pronto = null; throw e; }));

  async function contexto() {
    const cats = await q('SELECT id, name, parent_id FROM categories');
    const uni = await q('SELECT product_id, COUNT(*) AS n FROM units GROUP BY product_id');
    const np = await listaNaoPostar(q); // nao-postar-v1
    return { acessorios: new Set([...acessorios].map(String)), categorias: new Map(cats.map((c) => [String(c.id), c])), unidades: new Map(uni.map((u) => [String(u.product_id), Number(u.n)])), naoPostar: new Set(np.map((x) => String(x.product_id))) };
  }
  async function vinculos() {
    const l = await q('SELECT product_id, tiktok_product_id, status, last_error FROM tiktok_shop_products');
    return new Map(l.map((x) => [String(x.product_id), x]));
  }
  /** Família (pai) com as cores vendáveis: o rascunho da loja manda todas as cores de uma vez. */
  async function coresDaFamilia(paiId, ctx) {
    const filhos = await q(`SELECT ${PRODUTO_SQL} FROM products p WHERE p.parent_id = ? AND COALESCE(p.is_parent, 0) = 0 ORDER BY p.sku`, [String(paiId)]);
    return filhos.map((f) => ({ f, motivo: motivoExclusao(f, ctx) || faltaParaAnunciar(f), cor: txt(json(f.specs, {})?.color || json(f.specs, {})?.cor, 60) }));
  }

  async function candidatos(query = {}) {
    const pedido = Number.parseInt(query.limite, 10);
    const limite = Number.isFinite(pedido) && pedido > 0 ? Math.min(pedido, LIMITE_MAXIMO) : LIMITE_PADRAO;
    const ctx = await contexto(); const links = await vinculos();
    const vendas = await q(`SELECT si.product_id, SUM(si.quantity) AS qtd FROM sale_items si JOIN sales s ON s.id = si.sale_id
      WHERE s.created_at >= ? AND s.payment_status = 'paid' GROUP BY si.product_id`, [new Date(now() - 30 * 86400e3).toISOString().slice(0, 19).replace('T', ' ')]);
    const vendidos = new Map(vendas.map((v) => [String(v.product_id), Math.max(0, Math.round(Number(v.qtd) || 0))]));
    // produto simples, kit/combo fixo (peças com estoque) e família (pai com cores): o mesmo que a equipe já faz no ML e na Shopee
    const rows = await q(`SELECT ${PRODUTO_SQL} FROM products p WHERE p.status = 'active' AND p.parent_id IS NULL AND COALESCE(p.is_virtual, 0) = 0
      AND NOT EXISTS (SELECT 1 FROM entrada_conferencias ec WHERE ec.product_id = p.id AND ec.descricao_mdv_em IS NULL AND ec.criado_em > NOW() - INTERVAL 1 DAY)`); // espera a Débora corrigir a descrição do MdV
    const tentativas = new Map((await q(`SELECT product_id, COUNT(*) AS n FROM mdv_tiktok_publicacoes WHERE estado IN ('erro','reprovado') AND created_at > NOW() - INTERVAL 30 DAY GROUP BY product_id`).catch(() => []))
      .map((x) => [String(x.product_id), Number(x.n)]));
    const out = [];
    for (const r of rows) {
      const link = links.get(String(r.id));
      const situacao = situacaoDoVinculo(link);
      if (!situacao) continue; // já ativo, em revisão ou apagado
      if ((tentativas.get(String(r.id)) || 0) >= MAX_TENTATIVAS) continue; // o Tiago já mandou para o dono
      if (motivoExclusao(r, ctx)) continue;
      let familia = null;
      if (Number(r.is_parent)) {
        const cores = (await coresDaFamilia(r.id, ctx)).filter((x) => !x.motivo && x.cor);
        if (!cores.length) continue;
        familia = cores.length;
      } else if (faltaParaAnunciar(r)) continue;
      const m = catalogMeasures(r);
      out.push({ productId: String(r.id), sku: String(r.sku), nome: txt(r.name, 300), marca: txt(r.brand_name, 120) || null, situacao,
        motivoReprovacao: situacao === 'reprovado' ? txt(link?.last_error, 300) || null : null, familia, kit: Number(r.is_combo) === 1,
        preco: reais(r.price_retail), custo: reais(r.price_cost), estoque: Number(r.is_parent) ? null : estoqueEfetivo(r), fotos: fotosDe(r).length,
        semMedidas: !(m.grams && m.height), vendas30d: vendidos.get(String(r.id)) || 0 });
    }
    const ordem = { reprovado: 0, rascunho: 1, novo: 2 };
    // novos-primeiro-v1 (dono 16/12, LEY-28K3: "continua sem postar"): o que entrou pela Entrada nos últimos 7 dias (e os kits dele) passa na frente
    const novos = new Set((await q(`SELECT ec.product_id AS id FROM entrada_conferencias ec WHERE ec.criado_em > NOW() - INTERVAL 7 DAY
      UNION SELECT pc.combo_product_id FROM product_combos pc JOIN entrada_conferencias ec ON ec.product_id = pc.child_product_id WHERE ec.criado_em > NOW() - INTERVAL 7 DAY`).catch(() => [])).map((x) => String(x.id)));
    return out.sort((a, b) => (Number(novos.has(b.productId)) - Number(novos.has(a.productId))) || (ordem[a.situacao] - ordem[b.situacao]) || (Number(a.semMedidas) - Number(b.semMedidas)) || (b.vendas30d - a.vendas30d) || String(a.sku).localeCompare(String(b.sku)))
      .slice(0, limite);
  }

  // categoria: o mapa da loja (categoria do MdV → TikTok) primeiro; sem mapa, a recomendada pelo TikTok para o nome
  async function categoriaDoProduto(row) {
    const ctx = await contexto();
    let atual = ctx.categorias.get(String(row.category_id || '')); const vistos = new Set();
    while (atual && !vistos.has(String(atual.id))) {
      vistos.add(String(atual.id));
      const [m] = await q('SELECT tiktok_category_id AS id, tiktok_category_name AS nome FROM tiktok_shop_category_mappings WHERE local_category_id = ? LIMIT 1', [String(atual.id)]);
      if (m?.id) return { id: String(m.id), nome: txt(m.nome, 255), fonte: 'mapa da loja' };
      atual = atual.parent_id ? ctx.categorias.get(String(atual.parent_id)) : null;
    }
    try {
      const d = await tiktok({ method: 'POST', pathname: '/product/202309/categories/recommend', body: { product_title: txt(row.name, 255), category_version: 'v1' } });
      const lista = Array.isArray(d?.data?.categories) ? d.data.categories : [];
      const folha = lista.find((c) => c?.is_leaf) || lista.at(-1);
      const id = String(d?.data?.leaf_category_id || folha?.id || '');
      if (/^\d{3,30}$/.test(id)) return { id, nome: txt(lista.map((c) => c?.name).filter(Boolean).join(' > ') || folha?.name || id, 255), fonte: 'recomendada pelo TikTok' };
    } catch (e) { logger.warn?.(`[${MARK}] recomendação de categoria:`, txt(e?.message || e, 160)); }
    return null;
  }

  async function produto(productId) {
    if (!idOk(productId)) throw fail('Informe o productId.');
    const rows = await q(`SELECT ${PRODUTO_SQL}, p.description, p.video_url, p.marketing_video_url FROM products p WHERE p.id = ?`, [String(productId)]);
    if (!rows.length) throw fail('Produto não encontrado.', 404);
    const row = rows[0]; const ctx = await contexto();
    const motivo = motivoExclusao(row, ctx);
    if (motivo) throw fail(`Produto fora da equipe de anúncios: ${motivo} (celular, tablet e IMEI não são publicados).`, 409);
    if (row.parent_id) throw fail('É uma cor de família: o anúncio sai pelo pai (todas as cores juntas).', 409);
    if (!Number(row.is_parent)) { const f = faltaParaAnunciar(row); if (f) throw fail(`Produto ainda não pode virar anúncio: ${f}.`, 409); }
    return { row, ctx };
  }

  async function base(query = {}) {
    const { row, ctx } = await produto(query.productId);
    const link = (await vinculos()).get(String(row.id)) || null;
    let variacoes = [];
    if (Number(row.is_parent)) {
      variacoes = (await coresDaFamilia(row.id, ctx)).map(({ f, motivo, cor }) => ({ productId: String(f.id), sku: String(f.sku), cor: cor || null, motivo: motivo || (cor ? '' : 'sem cor no cadastro'),
        preco: reais(f.price_retail), custo: reais(f.price_cost), estoque: estoqueEfetivo(f) }));
      if (!variacoes.some((v) => !v.motivo)) throw fail('Nenhuma cor da família pode ser anunciada (sem estoque, custo, foto ou cor).', 409);
    }
    let pecas = [];
    if (Number(row.is_combo)) pecas = (await q(`SELECT c.sku, c.name, pc.quantity FROM product_combos pc JOIN products c ON c.id = pc.child_product_id WHERE pc.combo_product_id = ?`, [String(row.id)]).catch(() => []))
      .map((x) => ({ sku: String(x.sku), nome: txt(x.name, 200), quantidade: Number(x.quantity) || 1 }));
    const m = catalogMeasures(row);
    // tiktok-preco-completo-v1 (27/12/2026, dono "4 sim"): imposto e embalagem entram no preço do anúncio novo; sem a leitura, não monta (nada sai no prejuízo)
    let impostoPct = 0; let envioCents = 0;
    if (insumos?.paraProdutos) {
      const env = await insumos.paraProdutos([String(row.id), ...variacoes.map((v) => v.productId)]);
      const { envioParaPreco } = require('./insumosEnvio.cjs');
      impostoPct = Number(env?.config?.imposto_pct) || 0; envioCents = envioParaPreco(env?.envio?.[String(row.id)]);
      for (const v of variacoes) v.envioCents = envioParaPreco(env?.envio?.[v.productId]);
    }
    let motivoReprovacao = [];
    if (situacaoDoVinculo(link) === 'reprovado') {
      try { const d = await tiktok({ method: 'GET', pathname: `/product/202309/products/${encodeURIComponent(link.tiktok_product_id)}`, query: { locale: 'pt-BR' } }); motivoReprovacao = motivosReprovacao(d?.data); }
      catch (e) { motivoReprovacao = [txt(e?.message || e, 200)]; }
    }
    return { impostoPct, envioCents, productId: String(row.id), sku: String(row.sku), nome: txt(row.name, 300), marca: txt(row.brand_name, 120) || null, descricao: String(row.description || '').slice(0, 9000),
      specs: json(row.specs, {}) || {}, preco: reais(row.price_retail), custo: reais(row.price_cost), estoque: Number(row.is_parent) ? null : estoqueEfetivo(row),
      fotos: fotosDe(row), pesoKg: m.grams ? m.grams / 1000 : null, temMedidas: Boolean(m.height), categoriaMdv: txt(ctx.categorias.get(String(row.category_id || ''))?.name, 80) || null,
      categoria: await categoriaDoProduto(row), situacao: situacaoDoVinculo(link), motivoReprovacao, certificacoes: certificacoesDe(row), kit: Number(row.is_combo) === 1, pecas, variacoes };
  }

  async function categoria(query = {}) {
    const id = String(query.categoriaId || '').trim();
    if (!/^\d{3,30}$/.test(id)) throw fail('categoriaId inválido.');
    const d = await tiktok({ method: 'GET', pathname: `/product/202309/categories/${encodeURIComponent(id)}/attributes`, query: { category_version: 'v1', locale: 'pt-BR' } });
    const atributos = atributosDaCategoria(d?.data?.attributes);
    return { categoriaId: id, atributos, obrigatorios: atributos.filter((a) => a.obrigatorio).map((a) => a.id) };
  }

  async function criarRascunho(productId, cat) {
    if (!app?.inject) throw new Error('criação de rascunho indisponível');
    const chave = process.env.SYNC_SECRET || '';
    if (!chave) throw new Error('criação de rascunho sem chave');
    const lista = await armazens();
    const arm = lista.find((w) => w.effect_status === 'ENABLED' && (!w.type || w.type === 'SALES_WAREHOUSE') && w.is_default) || lista.find((w) => w.effect_status === 'ENABLED' && (!w.type || w.type === 'SALES_WAREHOUSE'));
    if (!arm) throw new Error('nenhum armazém do TikTok habilitado para venda');
    const res = await app.inject({ method: 'POST', url: '/api/tiktok-shop/products/drafts', headers: { 'x-sync-key': chave, 'content-type': 'application/json' },
      payload: JSON.stringify({ product_id: productId, category_id: cat.id, category_name: cat.nome || cat.id, warehouse_id: arm.id }) });
    let d = {}; try { d = JSON.parse(res.body || '{}'); } catch {}
    if (res.statusCode >= 300 || !d.tiktok_product_id) throw new Error(txt(d.detail || d.error || `HTTP ${res.statusCode}`, 400));
    return String(d.tiktok_product_id);
  }

  async function registrar(r) {
    await ensure();
    await q(`INSERT INTO mdv_tiktok_publicacoes (product_id, sku, tiktok_product_id, preco, titulo, estado, erro, aprovacao, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [r.productId, r.sku || null, r.tiktokProductId || null, r.preco ?? null, txt(r.titulo, 300) || null, r.estado, r.erro ? txt(r.erro, 1000) : null, r.aprovacao ? JSON.stringify(r.aprovacao) : null])
      .catch((e) => logger.warn?.(`[${MARK}] registro:`, txt(e?.message || e, 120)));
  }

  const emAndamento = new Set();
  async function publicar(body = {}) {
    const id = String(body.productId || '').trim();
    const ap = body.aprovacao || {};
    if (!txt(ap.por, 120) || !txt(ap.em, 40)) throw fail('Publicar exige a aprovação registrada (por, em, proposta).', 403);
    const titulo = txt(body.titulo, TITULO_MAX);
    if (titulo.length < TITULO_MIN) throw fail(`Título com ${titulo.length} letras (o TikTok pede de ${TITULO_MIN} a ${TITULO_MAX}).`);
    const cat = { id: String(body.categoriaId || '').trim(), nome: txt(body.categoriaNome, 255) };
    if (!/^\d{3,30}$/.test(cat.id)) throw fail('categoriaId inválido.');
    if (emAndamento.has(id)) throw fail('Este produto já está sendo publicado agora.', 409);
    emAndamento.add(id);
    const { row, ctx } = await produto(id).catch((e) => { emAndamento.delete(id); throw e; });
    const reg = { productId: id, sku: row.sku, titulo, aprovacao: ap };
    try {
      // preço por SKU: {sku: reais}; produto simples/kit pode mandar só `preco`
      const precos = new Map(Object.entries(body.precos || {}).map(([k, v]) => [String(k), Number(v)]));
      if (!precos.size && Number(body.preco) > 0) precos.set(String(row.sku), Number(body.preco));
      const estoques = new Map([[String(row.sku), estoqueEfetivo(row)]]);
      if (Number(row.is_parent)) for (const { f } of await coresDaFamilia(row.id, ctx)) estoques.set(String(f.sku), estoqueEfetivo(f));
      // 1) rascunho (a rota da loja sobe fotos, vídeo, medidas e as cores); rascunho velho apagado no TikTok é refeito uma vez
      let link = (await vinculos()).get(id);
      if (link?.tiktok_product_id && String(link.tiktok_category_id || cat.id) !== cat.id && situacaoDoVinculo(link)) {
        await q('DELETE FROM tiktok_shop_products WHERE product_id = ? AND status IN (\'DRAFT\',\'FAILED\')', [id]); link = null; // categoria trocada: rascunho novo
      }
      let remotoId = link?.tiktok_product_id ? String(link.tiktok_product_id) : await criarRascunho(id, cat);
      let remoto;
      const ler = async (rid) => (await tiktok({ method: 'GET', pathname: `/product/202309/products/${encodeURIComponent(rid)}`, query: { locale: 'pt-BR', return_draft_version: 'true' } }))?.data;
      try { remoto = await ler(remotoId); }
      catch (e) {
        if (Number(e?.tiktokCode) === 12052901) { try { remoto = (await tiktok({ method: 'GET', pathname: `/product/202309/products/${encodeURIComponent(remotoId)}`, query: { locale: 'pt-BR' } }))?.data; } catch {} }
        if (!remoto) {
          if (!link?.tiktok_product_id) throw e;
          logger.warn?.(`[${MARK}] rascunho ${remotoId} de ${row.sku} sumiu no TikTok: refazendo`);
          await q('DELETE FROM tiktok_shop_products WHERE product_id = ? AND status IN (\'DRAFT\',\'FAILED\')', [id]);
          remotoId = await criarRascunho(id, cat); remoto = await ler(remotoId);
        }
      }
      reg.tiktokProductId = remotoId;
      // 2) o que a equipe decidiu por cima do rascunho: título, descrição, categoria, preço e estoque de cada SKU, atributos
      const payload = listagem(remoto, cat.id);
      payload.title = titulo;
      payload.category_id = cat.id;
      if (txt(body.descricao, 20)) payload.description = String(body.descricao).slice(0, 10000);
      payload.skus = (payload.skus || []).map((s) => {
        const sku = String(s.seller_sku || '');
        const p = precos.get(sku) ?? (payload.skus.length === 1 ? [...precos.values()][0] : undefined);
        if (!(p > 0)) throw fail(`Sem preço para o SKU ${sku}.`);
        const est = estoques.get(sku);
        return { ...s, price: { amount: Number(p).toFixed(2), currency: 'BRL' },
          ...(est != null && Array.isArray(s.inventory) && s.inventory.length ? { inventory: s.inventory.map((i) => ({ ...i, quantity: Math.max(0, Math.floor(est)) })) } : {}) };
      });
      const lista = Array.isArray(body.atributos) ? body.atributos : escolhasParaApi((await categoria({ categoriaId: cat.id })).atributos, body.atributos || {}).lista;
      if (!payload.video?.id && typeof subirVideo === 'function') { // tiktok-video-v1: rascunho sem vídeo (kit, ou vídeo que chegou depois) sobe o do cadastro
        try { const url = await videoDoCadastro(row); if (url) payload.video = { id: String((await subirVideo(url)).id) }; }
        catch (e) { logger.warn?.(`[${MARK}] vídeo de ${row.sku} ficou de fora:`, txt(e?.message || e, 120)); }
      }
      const final = await comAtributos(payload, lista);
      const d = await tiktok({ method: 'PUT', pathname: `/product/202509/products/${encodeURIComponent(remotoId)}`, body: final });
      const erros = Array.isArray(d?.data?.errors) ? d.data.errors : [];
      if (erros.length) throw fail(`O TikTok recusou: ${erros.slice(0, 5).map((x) => `${x?.code ?? ''} ${x?.message || ''}`.trim()).join('; ')}`, 422);
      await q(`UPDATE tiktok_shop_products SET status = 'PENDING', tiktok_category_id = ?, tiktok_category_name = ?, last_synced_at = CURRENT_TIMESTAMP, last_error = NULL WHERE product_id = ?`,
        [cat.id, cat.nome || null, id]);
      reg.estado = 'enviado'; reg.preco = [...precos.values()][0] ?? null;
      await registrar(reg);
      try { await resync([id]); } catch {}
      return { productId: id, tiktokProductId: remotoId, estado: 'em revisão no TikTok', link: `https://shop.tiktok.com/view/product/${remotoId}?region=BR` };
    } catch (e) {
      reg.estado = 'erro'; reg.erro = e?.message || String(e);
      await registrar(reg);
      await q('UPDATE tiktok_shop_products SET last_error = ? WHERE product_id = ?', [txt(reg.erro, 1000), id]).catch(() => {});
      throw e;
    } finally { emAndamento.delete(id); }
  }

  /** O que a equipe mandou para revisão e já saiu dela (ativo ou reprovado). Confere no TikTok o que está em revisão há mais de 10 min. */
  async function acompanhar(query = {}) {
    await ensure();
    const lista = await q(`SELECT m.id, m.product_id, m.sku, m.tiktok_product_id, m.titulo, m.preco, m.created_at, t.status
      FROM mdv_tiktok_publicacoes m LEFT JOIN tiktok_shop_products t ON t.product_id = m.product_id COLLATE utf8mb4_unicode_ci
      WHERE m.estado = 'enviado' AND m.avisado = 0 ORDER BY m.id LIMIT ?`, [Math.min(Number(query.limite) || 30, 60)]);
    const ativos = []; const reprovados = []; let emRevisao = 0;
    for (const x of lista) {
      let st = String(x.status || '').toUpperCase(); let motivos = [];
      if (['PENDING', 'DRAFT', 'FAILED', ''].includes(st) && now() - new Date(x.created_at).getTime() > 10 * 60e3) {
        try {
          const d = (await tiktok({ method: 'GET', pathname: `/product/202309/products/${encodeURIComponent(x.tiktok_product_id)}`, query: { locale: 'pt-BR' } }))?.data || {};
          st = String(d.status || st).toUpperCase(); motivos = motivosReprovacao(d);
          await q('UPDATE tiktok_shop_products SET status = ?, last_synced_at = CURRENT_TIMESTAMP, last_error = ? WHERE product_id = ?', [st, st === 'FAILED' ? txt(motivos.join(' | '), 1000) || 'reprovado sem motivo' : null, String(x.product_id)]);
        } catch (e) { logger.warn?.(`[${MARK}] acompanhar ${x.sku}:`, txt(e?.message || e, 120)); }
      }
      const base = { productId: String(x.product_id), sku: x.sku, titulo: x.titulo, preco: x.preco == null ? null : Number(x.preco), tiktokProductId: String(x.tiktok_product_id || ''),
        link: x.tiktok_product_id ? `https://shop.tiktok.com/view/product/${x.tiktok_product_id}?region=BR` : null };
      if (st === 'ACTIVATE') { ativos.push(base); await q("UPDATE mdv_tiktok_publicacoes SET avisado = 1, estado = 'ativo', updated_at = NOW() WHERE id = ?", [x.id]); }
      else if (st === 'FAILED') { reprovados.push({ ...base, motivos }); await q("UPDATE mdv_tiktok_publicacoes SET avisado = 1, estado = 'reprovado', erro = ?, updated_at = NOW() WHERE id = ?", [txt(motivos.join(' | '), 1000), x.id]); }
      else emRevisao++;
    }
    return { ativos, reprovados, emRevisao };
  }

  // video-plataformas-v1: o produto tem vídeo no TikTok? GET /agent/monitor/tiktok/videos?ids=<tiktok_product_id>,... (só leitura, cache 6 h)
  const cacheVideoTk = new Map();
  async function videos(query = {}) {
    const ids = [...new Set(String(query.ids || '').split(',').map((s) => s.trim()).filter((s) => /^\d{5,25}$/.test(s)))].slice(0, 20);
    const out = {};
    await Promise.all(ids.map(async (id) => {
      const c = cacheVideoTk.get(id);
      if (c && now() - c.em < 6 * 3600e3) { out[id] = c.v; return; }
      try {
        const d = (await tiktok({ method: 'GET', pathname: `/product/202309/products/${encodeURIComponent(id)}`, query: { locale: 'pt-BR' } }))?.data || {};
        const v = !!(d.video && (d.video.id || d.video.url)); cacheVideoTk.set(id, { em: now(), v }); out[id] = v;
      } catch { out[id] = null; }
    }));
    return { itens: out };
  }

  /** Vídeo do cadastro: marketing, próprio, da família; kit de um produto só usa o do produto (kit-video-produto-v1). */
  async function videoDoCadastro(p) {
    const ok = (u) => /^https:\/\//.test(String(u || '').trim()) ? String(u).trim() : '';
    let url = ok(p.marketing_video_url) || ok(p.video_url);
    if (!url) { const f = await q('SELECT video_url FROM products WHERE (parent_id = ? OR id = ?) AND video_url LIKE \'https://%\' ORDER BY sku LIMIT 1', [String(p.is_parent ? p.id : p.parent_id || p.id), String(p.parent_id || p.id)]); url = ok(f[0]?.video_url); }
    if (!url) {
      const f = await q(`SELECT p.video_url, p.marketing_video_url FROM products p WHERE p.id = (SELECT MIN(c.child_product_id) FROM product_combos c WHERE c.combo_product_id = ?
        HAVING COUNT(DISTINCT c.child_product_id) = 1)`, [String(p.id)]).catch(() => []);
      url = ok(f[0]?.marketing_video_url) || ok(f[0]?.video_url);
    }
    return url;
  }
  // tiktok-video-v1: põe o vídeo do cadastro num anúncio que já está no TikTok sem vídeo. POST /agent/monitor/tiktok/video {productId}
  // O TikTok manda o anúncio de volta para a análise depois da edição.
  async function videoNoAnuncio(body = {}) {
    const id = txt(body.productId, 36);
    if (!/^[0-9a-z-]{1,36}$/i.test(id)) throw fail('Informe o productId.');
    if (typeof subirVideo !== 'function') throw fail('O envio de vídeo do TikTok não está ligado no servidor.', 503);
    const [p] = await q('SELECT id, sku, video_url, marketing_video_url, parent_id, is_parent FROM products WHERE id = ?', [id]);
    if (!p) throw fail('Produto não encontrado.', 404);
    const url = await videoDoCadastro(p);
    if (!url) return { ok: false, motivo: 'o produto não tem vídeo no cadastro' };
    const [link] = await q('SELECT tiktok_product_id FROM tiktok_shop_products WHERE product_id = ? AND tiktok_product_id <> \'\' LIMIT 1', [id]);
    if (!link) return { ok: false, motivo: 'o produto ainda não tem anúncio no TikTok (o vídeo vai junto quando a equipe publicar)' };
    const rid = String(link.tiktok_product_id);
    const remoto = (await tiktok({ method: 'GET', pathname: `/product/202309/products/${encodeURIComponent(rid)}`, query: { locale: 'pt-BR', return_draft_version: 'true' } }))?.data || {};
    const vid = await subirVideo(url);
    const payload = listagem(remoto, remoto.category_chains?.at?.(-1)?.id || remoto.category_id || '');
    payload.video = { id: String(vid.id) };
    const d = await tiktok({ method: 'PUT', pathname: `/product/202509/products/${encodeURIComponent(rid)}`, body: payload });
    const erros = Array.isArray(d?.data?.errors) ? d.data.errors : [];
    if (erros.length) throw fail(`O TikTok recusou: ${erros.slice(0, 3).map((x) => `${x?.code ?? ''} ${x?.message || ''}`.trim()).join('; ')}`, 422);
    cacheVideoTk.delete(rid);
    return { ok: true, tiktokProductId: rid, video: url };
  }

  // tiktok-suspensos-v1 (dono, 16/12/2026: "no tiktok varios anuncios ficaram suspensos, devemos colocar para corrigir"):
  // GET /agent/monitor/tiktok/suspensos → anúncios desativados pelo TikTok / reprovados / congelados, com o motivo de cada um (só leitura).
  async function suspensos(query = {}) {
    const status = ['PLATFORM_DEACTIVATED', 'FREEZE', 'FAILED'];
    const out = [];
    for (const st of status) {
      let token = ''; let voltas = 0;
      do {
        const d = (await tiktok({ method: 'POST', pathname: '/product/202309/products/search', query: { page_size: '100', ...(token ? { page_token: token } : {}) }, body: { status: st } }))?.data || {};
        for (const x of Array.isArray(d.products) ? d.products : []) out.push({ tiktokProductId: String(x.id), titulo: txt(x.title, 200), status: String(x.status || st), skus: (x.skus || []).map((k) => String(k.seller_sku || '')).filter(Boolean) });
        token = d.next_page_token || '';
      } while (token && ++voltas < 10);
    }
    const detalhe = String(query.detalhe || '1') !== '0';
    if (detalhe) {
      const ligados = new Map((await q('SELECT product_id, tiktok_product_id FROM tiktok_shop_products')).map((r) => [String(r.tiktok_product_id), String(r.product_id)]));
      let i = 0;
      await Promise.all(Array.from({ length: 4 }, async () => { while (i < out.length) { const x = out[i++];
        x.productId = ligados.get(x.tiktokProductId) || null;
        try { const d = (await tiktok({ method: 'GET', pathname: `/product/202309/products/${encodeURIComponent(x.tiktokProductId)}`, query: { locale: 'pt-BR' } }))?.data || {};
          x.motivos = motivosReprovacao(d); x.temVideo = !!(d.video && (d.video.id || d.video.url)); x.bruto = JSON.stringify(d.audit_failed_reasons || d.audit || null).slice(0, 1500); } catch (e) { x.erro = txt(e?.message || e, 200); }
      } }));
    }
    return { total: out.length, porStatus: Object.fromEntries(status.map((st) => [st, out.filter((x) => x.status === st).length])), itens: out };
  }

  async function resumo() {
    const st = await q('SELECT status, COUNT(*) AS n FROM tiktok_shop_products GROUP BY status');
    return { porStatus: Object.fromEntries(st.map((x) => [String(x.status || 'SEM'), Number(x.n)])) };
  }

  function register(fastify, { authorize }) {
    app = fastify;
    const rota = (fn, de) => async (req, reply) => {
      if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
      reply.header('Cache-Control', 'no-store');
      try { return await fn(de === 'body' ? (req.body || {}) : (req.query || {})); } catch (error) {
        // tiktok-motivo-visivel-v1 (31/12/2026): a Cloudflare troca o corpo de todo 502/504 pela página dela e a equipe só via "a API respondeu 502"
        // (59 anúncios sem o motivo real: a loja no limite de 1.000). Erro que veio do TikTok sai como 422, com o motivo.
        if (error?.tiktokCode != null || [502, 504].includes(Number(error?.statusCode))) return reply.code(422).send({ error: txt(error.message, 300), tiktokCode: error.tiktokCode ?? null });
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
        logger.error?.(`[${MARK}] falhou:`, txt(error?.message || error, 200));
        return reply.code(500).send({ error: `Falha na rota do TikTok da equipe: ${txt(error?.message || error, 200)}` });
      }
    };
    fastify.get('/agent/monitor/tiktok/candidatos', rota(async (x) => ({ itens: await candidatos(x) }), 'query'));
    fastify.get('/agent/monitor/tiktok/base', rota(base, 'query'));
    fastify.get('/agent/monitor/tiktok/categoria', rota(categoria, 'query'));
    fastify.post('/agent/monitor/tiktok/publicar', rota(publicar, 'body'));
    fastify.get('/agent/monitor/tiktok/acompanhar', rota(acompanhar, 'query'));
    fastify.get('/agent/monitor/tiktok/resumo', rota(resumo, 'query'));
    fastify.get('/agent/monitor/tiktok/videos', rota(videos, 'query')); // video-plataformas-v1
    fastify.post('/agent/monitor/tiktok/video', rota(videoNoAnuncio, 'body')); // tiktok-video-v1
    fastify.get('/agent/monitor/tiktok/suspensos', rota(suspensos, 'query')); // tiktok-suspensos-v1
    ensure().catch((e) => logger.warn?.(`[${MARK}] tabela:`, txt(e?.message || e, 120)));
  }
  return { candidatos, base, categoria, publicar, acompanhar, resumo, videos, videoNoAnuncio, suspensos, register, ensure };
}

module.exports = { MARK, createAgentTikTok, motivosReprovacao, atributosDaCategoria, escolhasParaApi, situacaoDoVinculo };
