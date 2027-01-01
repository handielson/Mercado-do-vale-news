'use strict';
// entrada-conferencia-v1 (15/12/2026). Dono: "não quero fazer por aqui, temos que fazer por lá" (tela Entrada do MdV).
// Produto de nota de compra fica no Bling INATIVO ("Aguardando conferência", pre-cadastro-v1). Na chegada, a Entrada:
//   POST /admin/entrada/conferencia/buscar   {codigo}  → acha o pré-cadastro no Bling (SKU), sugere categoria e lote de frete
//   POST /admin/entrada/conferencia/concluir {blingId, precoSiteCents, precoVendaCents, pesoKg, ean|semEan, loteId?}
//        → completa e ATIVA no Bling (preço, peso, GTIN); guarda o custo calculado (o MdV importa pelo caminho de sempre)
//   POST /admin/entrada/conferencia/custo    {sku, productId} → grava o custo no MdV (serviço do custo manual: histórico)
//   GET/POST /admin/entrada/conferencia/lotes → lotes de frete (frete do lote diluído pelo valor de cada item)
// Custo (dono, 15/12): "tem que vim do pedido do site e colocar 10% de imposto e frete em cima do valor do site";
//   frete diluído pelo valor: custo = site × (1 + 10% + frete_lote ÷ valor_lote).
// Regras: nunca mexe em produto ATIVO no Bling nem em EAN que já existe; EAN repetido bloqueia.
// entrada-conferencia-v2 (15/12/2026, dono: "faça a outra parte para testar tudo"):
//   - produto com variação: cada variação com quantidade, preço do site, venda, peso e EAN; o pai e as variações ativam juntos;
//   - reposição (já no MdV): custo médio = (estoque antes × custo atual + quantidade × custo novo) ÷ total; etiquetas na hora;
//   - categoria: a do Bling entra na sugestão; sem igual no MdV → sugere categoria nova; aprovada → cria no MdV (tela) e no Bling (aqui).
const crypto = require('node:crypto');
const { ehPilhaBateria, garantirTabela: garantirNaoPostar, listaNaoPostar } = require('./naoPostar.cjs'); // nao-postar-pilhas-v1
const { midiaPreservada, semSaldo } = require('./blingMidia.cjs');
const { criarDescricaoAuto, passoCurta, curta: descricaoCurta } = require('./descricaoAuto.cjs'); // descricao-auto-v1

const MARK = 'entrada-conferencia-v1';
const IMPOSTO = 0.10;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const txt = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const sem = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const inteiro = (v) => (Number.isSafeInteger(Number(v)) ? Number(v) : NaN);

function gtinValido(v) {
  const s = String(v || '').trim();
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return false;
  const d = s.split('').map(Number); const c = d.pop();
  const soma = d.reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0);
  return (10 - (soma % 10)) % 10 === c;
}
/** Taxa do frete do lote (fração do valor). Sem lote = 0. */
function taxaFrete(lote) {
  const f = Number(lote?.frete_cents), v = Number(lote?.valor_cents);
  return f > 0 && v > 0 ? f / v : 0;
}
/** custo = site × (1 + imposto + taxa do frete), em centavos. Puro (testado). */
function custoCents(precoSiteCents, taxa = 0) {
  const s = Number(precoSiteCents);
  if (!(s > 0)) throw fail('Informe o preço do site.');
  return Math.round(s * (1 + IMPOSTO + (Number(taxa) || 0)));
}
/** Custo médio da reposição. A entrada do Bling já pode ter entrado no estoque do MdV (o webhook é na hora):
 *  jaEntrou=true → estoque antes = atual − quantidade. Puro (testado). */
function custoMedioCents({ estoqueAtual, custoAtualCents, quantidade, custoNovoCents, jaEntrou }) {
  const q = Math.max(0, Math.floor(Number(quantidade) || 0)); const atual = Math.max(0, Math.floor(Number(estoqueAtual) || 0));
  if (!(q > 0)) throw fail('Informe a quantidade que chegou.');
  if (!(Number(custoNovoCents) > 0)) throw fail('Informe o preço do site.');
  const antes = jaEntrou ? Math.max(0, atual - q) : atual;
  const ca = Number(custoAtualCents) > 0 ? Number(custoAtualCents) : null;
  if (!ca || antes === 0) return { antes, custoMedioCents: Math.round(Number(custoNovoCents)), base: ca ? 'estoque zerado: vale o custo novo' : 'sem custo anterior: vale o custo novo' };
  return { antes, custoMedioCents: Math.round((antes * ca + q * Number(custoNovoCents)) / (antes + q)), base: 'média ponderada' };
}
/** Preço do site do item do pedido: mesmo SKU, ou o nome do item começa com o SKU ("LEY-28 - Mouse…"). Puro (testado). */
function precoSiteDoLote(lote, sku) {
  const s = String(sku || '').trim().toUpperCase(); if (!s || !lote?.itens?.length) return null;
  const re = new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|-|$)`, 'i');
  const it = lote.itens.find((x) => String(x.sku || '').trim().toUpperCase() === s) || lote.itens.find((x) => re.test(String(x.nome || '').trim()));
  return it ? it.unitCents : null;
}
const origemDe = (obs) => { const m = /\(([^)]*)\)/.exec(String(obs || '')); return m ? txt(m[1], 80) : null; };
const nfsDe = (origem) => [...String(origem || '').matchAll(/NF\s*(\d{3,9})/gi)].map((m) => m[1]);

const STOP = new Set(['para', 'com', 'sem', 'tipo', 'kit', 'cabo', 'preto', 'branco', 'azul', 'vermelho', 'rosa', 'verde', 'cinza', 'unidade', 'original', 'novo', 'nova']);
function tokens(nome) {
  return [...new Set(sem(nome).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((t) => t.length >= 4 && !STOP.has(t) && !/^\d+[a-z]*$/.test(t)))].slice(0, 10);
}
function caminho(cats, id) {
  const partes = []; let c = cats.get(id); let n = 0;
  while (c && n++ < 5) { partes.unshift(c.name); c = c.parent_id ? cats.get(c.parent_id) : null; }
  return partes.join(' › ');
}
/** Categoria mais comum entre os produtos do MdV com nome parecido (≥ 2 palavras em comum, ou 1 se o nome é curto). Puro (testado). */
function sugerirCategoria(nome, produtos, cats) {
  const alvo = tokens(nome);
  if (!alvo.length) return null;
  const minimo = alvo.length >= 3 ? 2 : 1;
  const placar = new Map();
  for (const p of produtos) {
    if (!p.category_id || !cats.has(p.category_id)) continue;
    const t = new Set(tokens(p.name));
    const comum = alvo.filter((x) => t.has(x)).length;
    if (comum < minimo) continue;
    const s = placar.get(p.category_id) || { pontos: 0, produtos: 0 };
    s.pontos += comum; s.produtos += 1; placar.set(p.category_id, s);
  }
  let melhor = null;
  for (const [id, s] of placar) if (!melhor || s.pontos > melhor.pontos) melhor = { id, ...s };
  if (!melhor) return null;
  return { id: melhor.id, caminho: caminho(cats, melhor.id), motivo: `${melhor.produtos} produto(s) parecido(s) no MdV estão nessa categoria` };
}

function createEntradaConferencia({ pool, bling, manualCost, logger = console, pausaMs = 400, fetchFn = globalThis.fetch } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error(`${MARK}: falta pool`);
  if (!bling || typeof bling.get !== 'function' || typeof bling.put !== 'function') throw new Error(`${MARK}: falta o cliente do Bling`);
  const q = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
  const auto = criarDescricaoAuto({ pool, logger, montar: (itens) => montarDescricaoComposta(itens) }); // descricao-auto-v1
  const bling_ = bling;
  const espera = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
  const limite = (r) => r?.status === 429 || /limite de requisi/i.test(JSON.stringify(r?.json || ''));
  const chamar = async (fn) => { let r; for (let t = 0; t < 4; t++) { await espera(t ? pausaMs * 2 * t : 0); r = await fn(); if (!limite(r)) return r; } return r; };
  const ok = (r) => r && r.status >= 200 && r.status < 300;
  const erroBling = (r) => { const e = r?.json?.error || {}; return txt([e.description || e.message || `Bling respondeu ${r?.status}`, ...(Array.isArray(e.fields) ? e.fields.map((f) => `${f?.element || ''} ${f?.msg || ''}`.trim()) : [])].filter(Boolean).join(' · '), 300); };

  let pronto = null;
  const ensure = () => (pronto ||= (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS entrada_lotes (id CHAR(36) PRIMARY KEY, nome VARCHAR(120) NOT NULL,
      frete_cents INT NOT NULL DEFAULT 0, valor_cents INT NOT NULL DEFAULT 0, nfs JSON NULL, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4`);
    await pool.query(`CREATE TABLE IF NOT EXISTS entrada_conferencias (id BIGINT AUTO_INCREMENT PRIMARY KEY, sku VARCHAR(80) NOT NULL, bling_id VARCHAR(30) NOT NULL,
      product_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL, preco_site_cents INT NOT NULL, taxa_frete DECIMAL(10,6) NOT NULL DEFAULT 0, custo_cents INT NOT NULL,
      preco_venda_cents INT NOT NULL, peso_kg DECIMAL(10,4) NOT NULL, ean VARCHAR(20) NULL, lote_id CHAR(36) NULL, por VARCHAR(120) NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, custo_gravado_em DATETIME NULL, KEY idx_sku (sku)) DEFAULT CHARSET=utf8mb4`);
    // v2: itens dos pedidos do site no lote (preço do site já preenchido na tela)
    const [cols] = await pool.query("SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='entrada_lotes' AND COLUMN_NAME='itens'");
    if (!cols?.length) await pool.query('ALTER TABLE entrada_lotes ADD COLUMN itens JSON NULL');
    // v3 (entrada-descricao-v1): a Débora reescreve a descrição do MdV depois da conferência (antes de ir para os marketplaces)
    const [c2] = await pool.query("SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='entrada_conferencias' AND COLUMN_NAME='descricao_mdv_em'");
    // a junção com products.id (utf8mb4_unicode_ci) precisa da mesma collation (15/12: "Illegal mix of collations" derrubou os candidatos)
    const [c3] = await pool.query("SELECT COLLATION_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='entrada_conferencias' AND COLUMN_NAME='product_id'");
    if (c3?.[0]?.c && c3[0].c !== 'utf8mb4_unicode_ci') await pool.query('ALTER TABLE entrada_conferencias MODIFY product_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL');
    if (!c2?.length) await pool.query('ALTER TABLE entrada_conferencias ADD COLUMN descricao_mdv_em DATETIME NULL, ADD COLUMN descricao_antes MEDIUMTEXT NULL, ADD COLUMN descricao_nota VARCHAR(160) NULL');
  })().catch((e) => { pronto = null; throw e; }));

  async function lotes() {
    await ensure();
    const rows = await q('SELECT id,nome,frete_cents,valor_cents,nfs,itens,criado_em FROM entrada_lotes ORDER BY criado_em DESC LIMIT 50');
    const js = (v, def) => { if (typeof v === 'string') { try { return JSON.parse(v); } catch { return def; } } return v ?? def; };
    return rows.map((r) => { const nfs = js(r.nfs, []); const itens = js(r.itens, []);
      return { id: r.id, nome: r.nome, freteCents: Number(r.frete_cents), valorCents: Number(r.valor_cents), nfs: Array.isArray(nfs) ? nfs.map(String) : [],
        taxaFrete: taxaFrete(r), itens: Array.isArray(itens) ? itens : [] }; });
  }
  async function criarLote(b = {}) {
    const nome = txt(b.nome, 120); const frete = inteiro(b.freteCents); const valor = inteiro(b.valorCents);
    if (!nome) throw fail('Dê um nome ao lote.');
    if (!(frete >= 0) || !(valor > 0)) throw fail('Informe o frete e o valor total dos produtos do lote.');
    const nfs = (Array.isArray(b.nfs) ? b.nfs : []).map((x) => String(x).replace(/\D/g, '')).filter(Boolean).slice(0, 20);
    await ensure();
    const id = crypto.randomUUID();
    const itens = (Array.isArray(b.itens) ? b.itens : []).slice(0, 500).map((x) => ({ sku: txt(x?.sku, 60), nome: txt(x?.nome, 160), unitCents: inteiro(x?.unitCents) || 0, qtd: inteiro(x?.qtd) || 0 })).filter((x) => x.unitCents > 0);
    await pool.query('INSERT INTO entrada_lotes (id,nome,frete_cents,valor_cents,nfs,itens) VALUES (?,?,?,?,?,?)', [id, nome, frete, valor, JSON.stringify(nfs), JSON.stringify(itens)]);
    return (await lotes()).find((l) => l.id === id);
  }

  async function produtoBling(codigo) {
    const r = await chamar(() => bling.get(`produtos?codigos[]=${encodeURIComponent(codigo)}&criterio=5&limite=5`)); // criterio=5: inclui inativos
    if (!ok(r)) throw fail(`Bling: ${erroBling(r)}`, 502);
    const p = (r.json?.data || []).find((x) => String(x.codigo || '').trim().toUpperCase() === codigo.toUpperCase());
    if (!p) return null;
    const d = await chamar(() => bling.get(`produtos/${p.id}`));
    if (!ok(d) || !d.json?.data) throw fail(`Bling: ${erroBling(d)}`, 502);
    return d.json.data;
  }
  // entrada-ean-v1 (dono, 16/12/2026: "coloca para buscar pelo ean"): o código bipado também é procurado como GTIN no Bling
  // (produto, embalagem e variações). Só aceita o produto cujo detalhe tem esse GTIN (o filtro da lista pode ser ignorado pelo Bling).
  async function produtoBlingPorEan(ean) {
    if (!/^\d{8,14}$/.test(ean)) return null;
    for (const url of [`produtos?gtins[]=${ean}&criterio=5&limite=20`, `produtos?gtin=${ean}&criterio=5&limite=20`]) {
      const r = await chamar(() => bling.get(url));
      if (!ok(r)) continue;
      const lista = Array.isArray(r.json?.data) ? r.json.data : [];
      if (!lista.length || lista.length >= 20) continue; // lista cheia = o Bling ignorou o filtro
      for (const p of lista.slice(0, 5)) {
        const d = await chamar(() => bling.get(`produtos/${p.id}`));
        const x = ok(d) ? d.json?.data : null; if (!x) continue;
        const v = (x.variacoes || []).find((y) => String(y.gtin || '').trim() === ean || String(y.gtinEmbalagem || '').trim() === ean);
        if (String(x.gtin || '').trim() === ean || String(x.gtinEmbalagem || '').trim() === ean || v) return { ...x, variacaoEan: v ? v.codigo : null };
      }
    }
    return null;
  }
  // entrada-bling-ativo-v1: produtos que tiveram estoque mexido no Bling (webhook) e não estão no MdV. Lista só os ATIVOS no Bling
  // (o pré-cadastro inativo esperando a chegada é normal). Cache de 10 min.
  let cacheFora = null;
  async function foraDoMdv() {
    if (cacheFora && Date.now() - cacheFora.em < 10 * 60e3) return cacheFora.v;
    let ids = [];
    try {
      ids = (await q(`SELECT DISTINCT REGEXP_SUBSTR(last_error, '[0-9]{8,}') AS id FROM bling_stock_webhook_inbox
        WHERE last_error LIKE '%não está cadastrado no MdV%' AND received_at > NOW() - INTERVAL 60 DAY`)).map((r) => String(r.id || '')).filter(Boolean);
    } catch { ids = []; }
    if (ids.length) {
      const tem = new Set((await q(`SELECT bling_id FROM products WHERE bling_id IN (${ids.map(() => '?').join(',')})`, ids)).map((r) => String(r.bling_id)));
      ids = ids.filter((i) => !tem.has(i));
    }
    const itens = [];
    for (const id of ids.slice(0, 40)) {
      const r = await chamar(() => bling.get(`produtos/${id}`));
      const d = ok(r) ? r.json?.data : null;
      if (!d) continue;
      const pai = d.variacao?.produtoPai?.id ? String(d.variacao.produtoPai.id) : null;
      if (d.situacao !== 'A') continue;
      // fora-mdv-pai-v1 (dono 16/12: "nesse produto não aparece o pai para trazer para o Bling e seguir, só aparece uma variação"):
      // variação → a linha mostra o PAI (SKU e nome do pai); o clique confere a família inteira.
      if (pai) {
        if (itens.some((x) => x.blingId === pai)) continue;
        const rp = await chamar(() => bling.get(`produtos/${pai}`));
        const dp = ok(rp) ? rp.json?.data : null;
        if (dp) { const fam = await soVariacoesNovas(dp); itens.push({ blingId: pai, sku: txt(dp.codigo, 60), nome: txt(dp.nome, 160), pai: null, variacoes: Array.isArray(dp.variacoes) ? (fam || dp).variacoes.length : null, ...(fam ? { familiaNoMdv: true } : {}) }); continue; }
      }
      itens.push({ blingId: String(d.id), sku: txt(d.codigo, 60), nome: txt(d.nome, 160), pai });
    }
    const v = { itens: itens.filter((x, i, l) => l.findIndex((y) => (y.pai || y.blingId) === (x.pai || x.blingId)) === i) }; // família: uma linha
    cacheFora = { em: Date.now(), v };
    return v;
  }
  /** entrada-precos-v1 (dono: "coloque preço de compra, mais esse preço está no bling"; "coloque o preço de compra, pois o de custo ...
   *  estou colocando lá com os 10% do imposto"): só o PREÇO DE COMPRA do fornecedor no Bling (nunca o preço de custo), em centavos.
   *  Vem do detalhe (fornecedor.precoCompra) ou do vínculo produto × fornecedor (GET produtos/fornecedores?idProduto=; o padrão primeiro). */
  const compraDe = (f) => (Number(f?.precoCompra) > 0 ? Math.round(Number(f.precoCompra) * 100) : null);
  async function compraBling(x) {
    if (!x?.id) return null;
    const doDetalhe = compraDe(x.fornecedor) || compraDe(x); if (doDetalhe) return doDetalhe;
    const r = await chamar(() => bling.get(`produtos/fornecedores?idProduto=${encodeURIComponent(x.id)}`));
    const l = ok(r) && Array.isArray(r.json?.data) ? r.json.data : [];
    const doFornecedor = compraDe(l.find((f) => f?.padrao && compraDe(f))) || compraDe(l.find((f) => compraDe(f))); if (doFornecedor) return doFornecedor;
    // compra-tela-bling-v1: digitado no saldo inicial, o preço só existe no lançamento de estoque (a API não mostra)
    if (x.formato === 'V') return null; // o pai não tem lançamento: o preço está em cada variação
    const t = await compraTela.ler(x.id); if (t.lido) compraNaoLida.delete(String(x.id)); else compraNaoLida.add(String(x.id));
    return t.cents || null;
  }
  const compraNaoLida = new Set();
  const compraTela = require('./compraTelaBling.cjs').createCompraTelaBling({ painel: () => PAINEL(), fetchFn, logger });
  async function saldoBling(id) {
    const r = await chamar(() => bling.get(`estoques/saldos?idsProdutos[]=${id}`));
    return ok(r) ? Number(r.json?.data?.[0]?.saldoFisicoTotal ?? 0) || 0 : null;
  }

  /** cores-novas-v1: produto pai do Bling cuja família já está no MdV → o mesmo produto só com as variações que faltam no MdV. null = família nova. */
  async function soVariacoesNovas(d) {
    const vars = Array.isArray(d?.variacoes) ? d.variacoes : [];
    if (!d || d.formato !== 'V' || !vars.length) return null;
    const ids = [d.id, ...vars.map((v) => v.id)].map(String); const skus = vars.map((v) => String(v.codigo || '').trim().toUpperCase()).filter(Boolean);
    const tem = await q(`SELECT sku, bling_id FROM products WHERE bling_id IN (${ids.map(() => '?').join(',')})${skus.length ? ` OR UPPER(TRIM(sku)) IN (${skus.map(() => '?').join(',')})` : ''}`, [...ids, ...skus]);
    const blings = new Set(tem.map((x) => String(x.bling_id || ''))); const noMdv = new Set(tem.map((x) => String(x.sku || '').trim().toUpperCase()));
    if (!blings.has(String(d.id))) return null;
    const novas = vars.filter((v) => !blings.has(String(v.id)) && !noMdv.has(String(v.codigo || '').trim().toUpperCase()));
    return { ...d, variacoes: novas, familiaNoMdv: true, coresNoMdv: vars.length - novas.length };
  }
  async function buscar(b = {}) {
    const codigo = txt(b.codigo, 60);
    if (!codigo) throw fail('Bipe ou digite o código.');
    const mdv = await q(`SELECT id,sku,name,stock_quantity,price_cost,ean,is_parent,bling_id FROM products WHERE UPPER(TRIM(sku))=UPPER(?) OR TRIM(ean)=?
      OR (? REGEXP '^[0-9]{8,14}$' AND JSON_VALID(alternative_eans) AND JSON_CONTAINS(alternative_eans, JSON_QUOTE(?))) ORDER BY (UPPER(TRIM(sku))=UPPER(?)) DESC, (TRIM(ean)=?) DESC LIMIT 1`, [codigo, codigo, codigo, codigo, codigo, codigo]); // entrada-ean-v1: EAN alternativo também
    // cores-novas-v1 (30/12/2026, capa CSRC855G): o pai já está no MdV, mas o Bling ganhou cores novas → a tela mostra só as novas
    let d = null;
    if (mdv[0] && Number(mdv[0].is_parent) === 1 && mdv[0].bling_id) {
      const rp = await chamar(() => bling.get(`produtos/${mdv[0].bling_id}`));
      const novas = ok(rp) ? await soVariacoesNovas(rp.json?.data) : null;
      if (novas?.variacoes?.length) d = novas;
    }
    if (mdv[0] && !d) {
      return { existe: 'mdv', produto: { id: mdv[0].id, sku: mdv[0].sku, nome: mdv[0].name, estoqueMdv: Number(mdv[0].stock_quantity) || 0,
        custoAtualCents: mdv[0].price_cost == null ? null : Math.round(Number(mdv[0].price_cost)), ean: mdv[0].ean || null } };
    }
    d = d || (await produtoBling(codigo)) || (codigo !== codigo.toUpperCase() ? await produtoBling(codigo.toUpperCase()) : null) || (await produtoBlingPorEan(codigo)); // entrada-ean-v1
    if (!d) return { existe: 'nenhum', ean: /^\d{8,14}$/.test(codigo) };
    if (d.formato === 'V' && !d.familiaNoMdv) d = (await soVariacoesNovas(d)) || d; // EAN de cor nova devolve o pai: também só as novas
    const origem = origemDe(d.observacoes);
    const nfs = nfsDe(origem);
    const todosLotes = await lotes();
    // entrada-precos-v2 (dono, 16/12: "vamos pegar la do orçamento das lojas que ficaram gravados"): sem NF no Bling (produto ativado
    // direto), procura o SKU nos itens dos pedidos gravados nos lotes (o mais novo primeiro). Ex.: LEY-181F no pedido Xnamai 94324 a R$ 9,03.
    const lote = todosLotes.find((l) => l.nfs.some((n) => nfs.includes(n)))
      || todosLotes.find((l) => precoSiteDoLote(l, d.codigo) || (d.variacoes || []).some((v) => precoSiteDoLote(l, v.codigo))) || null;
    const [prods, catsRows] = await Promise.all([
      q("SELECT name,category_id FROM products WHERE status='active' AND category_id IS NOT NULL LIMIT 6000"),
      q('SELECT id,name,parent_id FROM categories'),
    ]);
    const cats = new Map(catsRows.map((c) => [c.id, c]));
    const categoria = await categoriaSugerida(d, prods, cats);
    const imgs = d.midia?.imagens || {};
    const foto = [...(imgs.internas || []), ...(imgs.imagensURL || []), ...(imgs.externas || [])].map((x) => (typeof x === 'string' ? x : x?.link)).find(Boolean) || null;
    return {
      existe: 'bling',
      produto: {
        blingId: d.id, sku: d.codigo, nome: d.nome, marca: txt(d.marca, 60) || null, ncm: d.tributacao?.ncm || null, foto,
        situacao: d.situacao, preCadastro: /aguardando confer[eê]ncia/i.test(String(d.observacoes || '')), origem,
        // entrada-variacao-dados-v1 (dono 16/12, LEY-180: "estoque e outras informações vieram 0"): a lista de variações do pai não traz
        // estoque, EAN nem fornecedor; lê o detalhe de cada variação e o saldo dela no Bling.
        formato: d.formato, ...(d.familiaNoMdv ? { familiaNoMdv: true, coresNoMdv: d.coresNoMdv } : {}), variacoes: await Promise.all((d.variacoes || []).map(async (v) => {
          const rv = await chamar(() => bling.get(`produtos/${v.id}`));
          const dv = ok(rv) ? rv.json?.data || v : v;
          return { blingId: v.id, sku: v.codigo, nome: v.nome, precoSiteCents: precoSiteDoLote(lote, v.codigo) || (await compraBling(dv)) || precoSiteDoLote(lote, d.codigo) || null, ...(compraNaoLida.has(String(v.id)) ? { compraNaoLida: true } : {}), // o pedido pode trazer só o SKU do pai
            estoqueBling: await saldoBling(v.id), ean: String(dv.gtin || '').trim() || null, pesoKg: Number(dv.pesoBruto) || null,
            precoVendaCents: Math.round(Number(dv.preco || 0) * 100) || null };
        })),
        precoVendaCents: Math.round(Number(d.preco || 0) * 100) || null, pesoKg: Number(d.pesoBruto) || null, ean: d.gtin || null,
        precoSiteCents: precoSiteDoLote(lote, d.codigo) || (await compraBling(d)), // entrada-precos-v1: sem o lote, o preço de compra do Bling
        estoqueBling: await saldoBling(d.id),
        ...(d.variacaoEan ? { variacaoEan: d.variacaoEan } : {}), // entrada-ean-v1: a variação dona do EAN
      },
      lote,
      categoria,
    };
  }

  /** Bling × MdV: a do Bling (pelo nome) e a dos produtos parecidos; sem nenhuma no MdV → sugere uma nova (nome da do Bling). */
  async function categoriaSugerida(d, prods, cats) {
    const porNome = (nome) => [...cats.values()].find((c) => sem(c.name).trim() === sem(nome).trim());
    let bling = null;
    if (d.categoria?.id) {
      const r = await chamar(() => bling_.get(`categorias/produtos/${d.categoria.id}`));
      const c = ok(r) ? r.json?.data : null;
      if (c?.descricao) {
        let pai = null;
        if (c.categoriaPai?.id) { const rp = await chamar(() => bling_.get(`categorias/produtos/${c.categoriaPai.id}`)); pai = ok(rp) ? txt(rp.json?.data?.descricao, 80) || null : null; }
        bling = { id: d.categoria.id, nome: txt(c.descricao, 80), pai };
      }
    }
    const parecidos = sugerirCategoria(d.nome, prods, cats);
    const igualBling = bling ? porNome(bling.nome) : null;
    let sugerida = parecidos;
    if (igualBling && (!parecidos || parecidos.id === igualBling.id)) sugerida = { id: igualBling.id, caminho: caminho(cats, igualBling.id), motivo: parecidos ? `${parecidos.motivo} e é a mesma do Bling` : 'é a mesma categoria do Bling' };
    const diferente = !!(igualBling && parecidos && igualBling.id !== parecidos.id);
    let nova = null;
    if (!sugerida && bling) {
      const paiMdv = bling.pai ? porNome(bling.pai) : null;
      nova = { nome: bling.nome, parentId: paiMdv?.id || null, caminho: [paiMdv ? caminho(cats, paiMdv.id) : bling.pai, bling.nome].filter(Boolean).join(' › '), motivo: 'não existe no MdV uma categoria parecida; esta é a do Bling' };
    }
    return { sugerida, blingId: d.categoria?.id || null, bling: bling ? { ...bling, mdvId: igualBling?.id || null, caminho: igualBling ? caminho(cats, igualBling.id) : null } : null, diferente, nova };
  }

  /** Categoria aprovada na tela: a tela cria no MdV; aqui cria a mesma no Bling (sob o pai de mesmo nome, se existir). Não duplica. */
  async function criarCategoriaBling(b = {}) {
    const nome = txt(b.nome, 80); const paiNome = txt(b.paiNome, 80);
    if (!nome) throw fail('Falta o nome da categoria.');
    const todas = [];
    for (let pg = 1; pg <= 10; pg++) {
      const r = await chamar(() => bling_.get(`categorias/produtos?pagina=${pg}&limite=100`));
      if (!ok(r)) throw fail(`Bling: ${erroBling(r)}`, 502);
      const l = r.json?.data || []; todas.push(...l); if (l.length < 100) break;
    }
    const pai = paiNome ? todas.find((c) => sem(c.descricao).trim() === sem(paiNome).trim()) : null;
    const existe = todas.find((c) => sem(c.descricao).trim() === sem(nome).trim() && (!pai || Number(c.categoriaPai?.id || 0) === Number(pai.id)));
    if (existe) return { ok: true, blingId: existe.id, jaExistia: true };
    const r = await chamar(() => bling_.post('categorias/produtos', { descricao: nome, ...(pai ? { categoriaPai: { id: pai.id } } : {}) }));
    if (!ok(r)) throw fail(`Bling não criou a categoria: ${erroBling(r)}`, 502);
    return { ok: true, blingId: r.json?.data?.id || null, jaExistia: false };
  }

  async function reposicaoPrevia(b = {}) {
    const productId = txt(b.productId, 36);
    const [p] = await q('SELECT id,sku,name,stock_quantity,price_cost FROM products WHERE id=? LIMIT 1', [productId]);
    if (!p) throw fail('Produto não encontrado.', 404);
    const lote = b.loteId ? (await lotes()).find((l) => l.id === b.loteId) : null;
    const custoNovo = custoCents(inteiro(b.precoSiteCents), lote ? lote.taxaFrete : 0);
    const cAtual = p.price_cost == null ? null : Math.round(Number(p.price_cost));
    const m = custoMedioCents({ estoqueAtual: p.stock_quantity, custoAtualCents: cAtual, quantidade: b.quantidade, custoNovoCents: custoNovo, jaEntrou: b.jaEntrou !== false });
    return { produto: { id: p.id, sku: p.sku, nome: p.name }, estoqueAtual: Number(p.stock_quantity) || 0, custoAtualCents: cAtual, custoNovoCents: custoNovo,
      taxaFrete: lote ? lote.taxaFrete : 0, ...m };
  }
  async function reposicao(b = {}, por = '') {
    if (!manualCost || typeof manualCost.updateCost !== 'function') throw fail('Serviço de custo indisponível.', 503);
    await ensure();
    const v = await reposicaoPrevia(b);
    if (await custoMedio.jaContou(v.produto.id, Math.floor(Number(b.quantidade))).catch(() => false)) return { ok: true, ...v, custoMedioCents: v.custoAtualCents, base: 'esta entrada já entrou na média sozinha' }; // custo-medio-auto-v1
    const note = `Reposição: ${Math.floor(Number(b.quantidade))} un. a R$ ${(v.custoNovoCents / 100).toFixed(2)} (site + 10% + frete ${(v.taxaFrete * 100).toFixed(2)}%) · ${v.base}`;
    await manualCost.updateCost(v.produto.id, { cost_cents: v.custoMedioCents, expected_cost_cents: v.custoAtualCents, note }, { customerId: null, context: 'entrada_reposicao' });
    await pool.query(`INSERT INTO entrada_conferencias (sku,bling_id,product_id,preco_site_cents,taxa_frete,custo_cents,preco_venda_cents,peso_kg,ean,lote_id,por,custo_gravado_em)
      VALUES (?,?,?,?,?,?,0,0,NULL,?,?,NOW())`, [v.produto.sku, '', v.produto.id, inteiro(b.precoSiteCents), v.taxaFrete, v.custoMedioCents, b.loteId || null, txt(`reposição ${por}`, 120)]);
    return { ok: true, ...v };
  }

  // entrada-inativo-v1: a observação do Bling só é trocada quando é a do pré-cadastro ("Aguardando conferência"); senão soma a da conferência
  const guardaObs = (atual, obs) => (String(atual || '').trim() && !/aguardando confer[eê]ncia/i.test(String(atual)) ? `${atual}\n${obs}` : obs);
  async function concluir(b = {}, por = '') {
    const blingId = inteiro(b.blingId);
    const precoSite = inteiro(b.precoSiteCents); const precoVenda = inteiro(b.precoVendaCents);
    const pesoKg = Number(b.pesoKg); const semEan = b.semEan === true; const ean = semEan ? '' : String(b.ean || '').trim();
    if (!(blingId > 0)) throw fail('Produto do Bling inválido.');
    await ensure();
    const r0 = await chamar(() => bling.get(`produtos/${blingId}`));
    if (!ok(r0) || !r0.json?.data) throw fail(`Bling: ${erroBling(r0)}`, 502);
    const d = r0.json.data;
    // entrada-bling-ativo-v1 (dono, 16/12/2026: "ele está ativo no bling, não deveria pegar?"): produto criado/ativado direto no Bling e que
    // ainda não está no MdV também passa pela conferência (antes só o pré-cadastro inativo; a reposição só serve para quem já está no MdV).
    // cores-novas-v1: família que já está no MdV → confere cada cor nova sozinha (nada das cores antigas nem do pai é regravado no Bling)
    if (d.formato === 'V') {
      const fam = await soVariacoesNovas(d);
      if (fam) {
        const pedidas = Array.isArray(b.variacoes) ? b.variacoes : [];
        const novas = new Set(fam.variacoes.map((v) => Number(v.id)));
        if (!novas.size) throw fail(`Todas as variações de ${d.codigo} já estão no MdV: use a reposição.`, 409);
        const minhas = pedidas.filter((x) => novas.has(Number(x.blingId)));
        if (!minhas.length) throw fail('Preencha as variações novas.');
        const feitas = [];
        for (const x of minhas) { const r1 = await concluir({ ...x, loteId: b.loteId }, por); feitas.push({ sku: r1.sku, custoCents: r1.custoCents, taxa: r1.taxaFrete }); }
        return { ok: true, sku: d.codigo, blingId: d.id, familiaNoMdv: true, variacoes: feitas.map(({ sku, custoCents }) => ({ sku, custoCents })), taxaFrete: feitas[0].taxa };
      }
    }
    if (d.situacao !== 'I') {
      const noMdv = await q('SELECT sku FROM products WHERE bling_id = ? OR UPPER(TRIM(sku)) = UPPER(?) LIMIT 1', [String(blingId), String(d.codigo || '').trim()]);
      if (noMdv[0]) throw fail(`Este produto já está no MdV (${noMdv[0].sku}): use a reposição.`, 409);
    }
    if (d.formato === 'V') return concluirVariacoes(d, b, por);
    if (!(precoSite > 0)) throw fail('Informe o preço do site (pedido do fornecedor).');
    if (!(precoVenda > 0)) throw fail('Informe o preço de venda.');
    if (!(pesoKg > 0 && pesoKg < 100)) throw fail('Informe o peso (com embalagem).');
    if (!semEan && !gtinValido(ean)) throw fail('EAN inválido: confira o código da caixa ou marque "sem EAN".');
    const sku = String(d.codigo || '').trim();
    if ((await q('SELECT id FROM products WHERE UPPER(TRIM(sku))=UPPER(?) LIMIT 1', [sku]))[0]) throw fail(`O SKU ${sku} já existe no MdV.`, 409);
    if (ean) {
      const dup = await q("SELECT sku FROM products WHERE TRIM(ean)=? OR JSON_CONTAINS(COALESCE(alternative_eans,JSON_ARRAY()),JSON_QUOTE(?)) LIMIT 1", [ean, ean]);
      if (dup[0]) throw fail(`O EAN ${ean} já está no produto ${dup[0].sku}.`, 409);
    }
    const lote = b.loteId ? (await lotes()).find((l) => l.id === b.loteId) : null;
    if (b.loteId && !lote) throw fail('Lote de frete não encontrado.');
    const taxa = lote ? lote.taxaFrete : 0;
    const custo = custoCents(precoSite, taxa);
    const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const obs = `Conferido na Entrada do MdV em ${hoje}${lote ? ` (lote ${lote.nome})` : ''}: custo R$ ${(custo / 100).toFixed(2).replace('.', ',')} = site + 10% imposto + frete ${(taxa * 100).toFixed(2).replace('.', ',')}%.`;
    const payload = { ...d, preco: precoVenda / 100, pesoBruto: pesoKg, pesoLiquido: pesoKg, gtin: ean, situacao: 'A', observacoes: guardaObs(d.observacoes, obs), midia: midiaPreservada(d) }; // ativo: guarda a observação que já tinha
    semSaldo(payload); // bling-estoque-minimo-v1
    const r = await chamar(() => bling.put(`produtos/${blingId}`, payload));
    if (!ok(r)) throw fail(`Bling não aceitou: ${erroBling(r)}`, 502);
    await pool.query(`INSERT INTO entrada_conferencias (sku,bling_id,preco_site_cents,taxa_frete,custo_cents,preco_venda_cents,peso_kg,ean,lote_id,por)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, [sku, String(blingId), precoSite, taxa, custo, precoVenda, pesoKg, ean || null, lote?.id || null, txt(por, 120) || null]);
    logger.info?.(`[${MARK}] ${sku} conferido e ativado no Bling (custo ${custo})`);
    return { ok: true, sku, blingId, custoCents: custo, taxaFrete: taxa, estoqueBling: await saldoBling(blingId) };
  }

  /** Produto com variação (v2): cada variação {blingId, precoSiteCents, precoVendaCents, pesoKg, ean|semEan, quantidade}; pai e variações ativam juntos. */
  async function concluirVariacoes(d, b, por) {
    const lista = Array.isArray(b.variacoes) ? b.variacoes : [];
    const vars = Array.isArray(d.variacoes) ? d.variacoes : [];
    if (!lista.length) throw fail('Preencha as variações.');
    const lote = b.loteId ? (await lotes()).find((l) => l.id === b.loteId) : null;
    if (b.loteId && !lote) throw fail('Lote de frete não encontrado.');
    const taxa = lote ? lote.taxaFrete : 0;
    const skus = [String(d.codigo || '').trim(), ...vars.map((v) => String(v.codigo || '').trim())];
    const ja = await q(`SELECT sku FROM products WHERE UPPER(TRIM(sku)) IN (${skus.map(() => 'UPPER(?)').join(',')})`, skus);
    if (ja.length) throw fail(`Já existe no MdV: ${ja.map((x) => x.sku).join(', ')}.`, 409);
    const porId = new Map(lista.map((x) => [Number(x.blingId), x]));
    const eans = [];
    const linhas = vars.map((v) => {
      const x = porId.get(Number(v.id));
      if (!x) throw fail(`Falta preencher a variação ${v.codigo}.`);
      const site = inteiro(x.precoSiteCents), venda = inteiro(x.precoVendaCents), peso = Number(x.pesoKg), ean = x.semEan === true ? '' : String(x.ean || '').trim();
      if (!(site > 0) || !(venda > 0)) throw fail(`${v.codigo}: informe o preço do site e o de venda.`);
      if (!(peso > 0 && peso < 100)) throw fail(`${v.codigo}: informe o peso.`);
      if (x.semEan !== true && !gtinValido(ean)) throw fail(`${v.codigo}: EAN inválido (ou marque "sem EAN").`);
      if (ean) { if (eans.includes(ean)) throw fail(`O EAN ${ean} está em duas variações.`); eans.push(ean); }
      return { v, site, venda, peso, ean, custo: custoCents(site, taxa) };
    });
    for (const ean of eans) {
      const dup = await q("SELECT sku FROM products WHERE TRIM(ean)=? OR JSON_CONTAINS(COALESCE(alternative_eans,JSON_ARRAY()),JSON_QUOTE(?)) LIMIT 1", [ean, ean]);
      if (dup[0]) throw fail(`O EAN ${ean} já está no produto ${dup[0].sku}.`, 409);
    }
    const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const obs = `Conferido na Entrada do MdV em ${hoje}${lote ? ` (lote ${lote.nome})` : ''}: custo = site + 10% imposto + frete ${(taxa * 100).toFixed(2).replace('.', ',')}%.`;
    const payload = { ...d, situacao: 'A', observacoes: guardaObs(d.observacoes, obs), midia: midiaPreservada(d), preco: Math.max(...linhas.map((l) => l.venda)) / 100,
      variacoes: linhas.map((l) => { const c = { ...l.v, preco: l.venda / 100, pesoBruto: l.peso, pesoLiquido: l.peso, gtin: l.ean, situacao: 'A', midia: midiaPreservada(l.v) }; return semSaldo(c); }) };
    semSaldo(payload); // bling-estoque-minimo-v1
    const r = await chamar(() => bling.put(`produtos/${d.id}`, payload));
    if (!ok(r)) throw fail(`Bling não aceitou: ${erroBling(r)}`, 502);
    for (const l of linhas) await pool.query(`INSERT INTO entrada_conferencias (sku,bling_id,preco_site_cents,taxa_frete,custo_cents,preco_venda_cents,peso_kg,ean,lote_id,por)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, [String(l.v.codigo).trim(), String(l.v.id), l.site, taxa, l.custo, l.venda, l.peso, l.ean || null, lote?.id || null, txt(por, 120) || null]);
    logger.info?.(`[${MARK}] ${d.codigo} (${linhas.length} variações) conferido e ativado no Bling`);
    return { ok: true, sku: d.codigo, blingId: d.id, variacoes: linhas.map((l) => ({ sku: String(l.v.codigo).trim(), custoCents: l.custo })), taxaFrete: taxa };
  }

  async function gravarCusto(b = {}) {
    const sku = txt(b.sku, 80); const productId = txt(b.productId, 36);
    if (!sku || !productId) throw fail('Falta o produto.');
    if (!manualCost || typeof manualCost.updateCost !== 'function') throw fail('Serviço de custo indisponível.', 503);
    await ensure();
    const [c] = await q('SELECT * FROM entrada_conferencias WHERE sku=? ORDER BY id DESC LIMIT 1', [sku]);
    if (!c) throw fail('Esse produto não passou pela conferência.', 404);
    const [p] = await q('SELECT id,sku,price_cost FROM products WHERE id=? LIMIT 1', [productId]);
    if (!p || String(p.sku).toUpperCase() !== sku.toUpperCase()) throw fail('Produto não confere com o SKU.', 409);
    const atual = p.price_cost == null ? null : Math.round(Number(p.price_cost));
    const note = `Entrada: site R$ ${(c.preco_site_cents / 100).toFixed(2)} + 10% imposto + frete ${(Number(c.taxa_frete) * 100).toFixed(2)}%`;
    const r = await manualCost.updateCost(productId, { cost_cents: Number(c.custo_cents), expected_cost_cents: atual, note }, { customerId: null, context: 'entrada_conferencia' });
    await pool.query('UPDATE entrada_conferencias SET product_id=?, custo_gravado_em=NOW() WHERE id=?', [productId, c.id]);
    avisarDebora(); // entrada-descricao-v1
    cacheFora = null; fotosDaFamilia(productId); // cores-novas-v1
    return { ok: true, custoCents: Number(c.custo_cents), resultado: r || null };
  }

  // ---------- entrada-descricao-v1 (15/12/2026, dono: "antes de importar para os marketplaces, já deve corrigir a descrição";
  // "já corrige e deixa completa"). A Débora (painel do CCE) lê os produtos conferidos com a descrição ainda do fornecedor e grava a dela.
  // Sem aprovação do dono (melhoria de descrição não precisa dele). Guarda a descrição de antes na própria conferência.
  // Enquanto não grava (até 1 dia), os candidatos do ML e da Shopee deixam o produto de fora (SQL_DESCRICAO_PENDENTE).
  async function descricoesPendentes(qry = {}) {
    await ensure();
    const lim = Math.min(20, Math.max(1, inteiro(qry.limite) || 5));
    const rows = await q(`SELECT c.id conferencia_id, c.product_id, p.sku, p.name, p.description, p.ean, p.weight_kg, p.parent_id, p.category_id,
        b.name brand_name, cat.name categoria
      FROM entrada_conferencias c JOIN products p ON p.id = c.product_id
      LEFT JOIN brands b ON b.id = p.brand_id LEFT JOIN categories cat ON cat.id = p.category_id
      WHERE c.product_id IS NOT NULL AND c.descricao_mdv_em IS NULL AND c.criado_em > NOW() - INTERVAL 3 DAY
      ORDER BY c.id LIMIT ${lim}`);
    return rows.map((r) => ({ conferenciaId: Number(r.conferencia_id), productId: String(r.product_id), sku: String(r.sku), nome: txt(r.name, 300),
      marca: txt(r.brand_name, 120) || null, categoria: txt(r.categoria, 120) || null, ean: r.ean || null, pesoKg: r.weight_kg == null ? null : Number(r.weight_kg),
      descricaoAtual: String(r.description || '').slice(0, 12000) }));
  }
  function htmlValido(v) {
    const html = String(v || '').trim();
    if (html.length < 80 || html.length > 20000) throw fail('Descrição fora do tamanho (80 a 20.000).');
    if (/<\s*(script|iframe|style|object|embed)\b|\son\w+\s*=|javascript:/i.test(html)) throw fail('Descrição com código não permitido.');
    return html;
  }
  async function gravarDescricao(b = {}) {
    await ensure();
    const id = inteiro(b.conferenciaId); const productId = txt(b.productId, 36);
    if (b.auto === true) { // descricao-auto-v1: item da fila automática (sem conferência)
      if (!productId) throw fail('Informe o productId.');
      if (b.modo === 'pular') { await auto.pular(productId, txt(b.motivo, 150)); return { ok: true, pulada: true }; }
      return auto.gravar({ productId, html: htmlValido(b.html), nota: txt(b.nota, 160) });
    }
    const [c] = await q('SELECT id, product_id, descricao_mdv_em FROM entrada_conferencias WHERE id=? LIMIT 1', [id]);
    if (!c || String(c.product_id) !== productId) throw fail('Conferência não confere com o produto.', 409);
    if (c.descricao_mdv_em) return { ok: true, jaFeita: true };
    if (b.modo === 'pular') {
      await pool.query('UPDATE entrada_conferencias SET descricao_mdv_em=NOW(), descricao_nota=? WHERE id=?', [txt(`pulada: ${b.motivo || ''}`, 160), id]);
      return { ok: true, pulada: true };
    }
    const html = htmlValido(b.html);
    const [p] = await q('SELECT description FROM products WHERE id=? LIMIT 1', [productId]);
    if (!p) throw fail('Produto não encontrado.', 404);
    const antes = String(p.description || '');
    await pool.query('UPDATE products SET description=? WHERE id=?', [html, productId]);
    await pool.query('UPDATE entrada_conferencias SET descricao_mdv_em=NOW(), descricao_antes=?, descricao_nota=? WHERE id=?', [antes, txt(b.nota, 160) || null, id]);
    try { await refazerKits({ productId }); } catch {} // kit-descricao-v1: os kits/combos deste produto seguem a descrição nova
    return { ok: true };
  }
  // ---------- entrada-midia-v1 (15/12/2026, dono: "no MdV só apareceu uma foto; no Canva tem mais fotos desse produto; era para ter
  // puxado todas as fotos e o vídeo, se tiver"). A Vivi (painel do CCE, app "Vivi MdV" do Canva) exporta o design com o SKU no fim do nome:
  // PNG de todas as páginas (página 1 = principal) e o MP4 do design com "vídeo" no nome. Aqui as fotos viram as fotos do produto no MdV
  // (rota de upload de imagem do produto) e o vídeo vai para o Synology como <SKU>.mp4 (o upload já liga o video_url pelo SKU).
  // Sem design: nada muda (fica a foto do Bling). Vídeo nunca trava nada.
  const PAINEL = () => String(process.env.PAINEL_URL || 'https://servidor.mercadodovale.com.br').replace(/\/+$/, '');
  const LOCAL = () => `http://127.0.0.1:${process.env.PORT || 4000}`;
  const HOST_CANVA = /(^|\.)(canva\.com|canva-export\.com|amazonaws\.com|cloudfront\.net)$/i;
  async function baixar(url, max) {
    let u; try { u = new URL(String(url)); } catch { throw fail('endereço do Canva inválido', 502); }
    if (u.protocol !== 'https:' || !HOST_CANVA.test(u.hostname)) throw fail('endereço fora do Canva', 502);
    const r = await fetchFn(u.href, { signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw fail(`o Canva não entregou o arquivo (${r.status})`, 502);
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > max) throw fail('arquivo do Canva vazio ou grande demais', 502);
    return buf;
  }
  async function enviarArquivo(caminho, nome, tipo, buf) {
    const fd = new FormData(); fd.append('file', new Blob([buf], { type: tipo }), nome);
    const r = await fetchFn(`${LOCAL()}${caminho}`, { method: 'POST', headers: { 'x-sync-key': String(process.env.SYNC_SECRET || '') }, body: fd, signal: AbortSignal.timeout(170000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(`upload recusado (${r.status}${d?.error ? `: ${d.error}` : ''})`, 502);
    return d;
  }
  // vivi-so-video-v1 (16/12/2026, plano de vídeos): b.so = 'video' só traz o vídeo (não troca a galeria de fotos); 'fotos' só as fotos.
  // O vídeo novo grava o link no cadastro (video_url) quando ele está vazio, para o card, o site e os marketplaces verem.
  // card-canva-v1: um por vez em cada produto (a vigia e o botão do card ao mesmo tempo misturariam os números das fotos).
  // b.trocarVideo = o vídeo do Canva entra no lugar do que está no cadastro (só o botão do card manda isso).
  // canva-olhar-v1 (28/12/2026, dono: "as fotos estão se misturando nas variações?"): o que muda na variação, para a IA da Vivi reconhecer na foto.
  // Cor primeiro; sem cor (CA39 muda no conector), o atributo do cadastro. Mesma lista de pages/store/productVariantAttribute.js.
  const ATRIBUTOS_VARIACAO = ['conector', 'kit', 'size', 'tamanho', 'comprimento', 'medida', 'chip', 'operadora', 'memoria', 'capacity', 'capacidade', 'mah', 'voltagem', 'tensao', 'potencia', 'aro'];
  function rotuloVariacao(specs) {
    let o = specs; if (typeof o === 'string') { try { o = JSON.parse(o); } catch { o = {}; } }
    const vals = Object.entries(o && typeof o === 'object' ? o : {}).map(([k, v]) => [String(k).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(), v])
      .filter(([, v]) => (typeof v === 'string' && v.trim()) || typeof v === 'number');
    const cor = vals.find(([k]) => k === 'color' || k === 'cor');
    const partes = cor ? [`cor: ${String(cor[1]).trim()}`] : [];
    for (const a of ATRIBUTOS_VARIACAO) { const v = vals.find(([k]) => k === a); if (v) partes.push(`${a}: ${String(v[1]).trim()}`); }
    return partes.join(', ').slice(0, 80);
  }
  // cores-novas-v1: cor nova sem foto própria → a Vivi procura no design da família logo depois da Entrada (junta as cores: espera 1 min parada).
  const esperaFamilia = new Map();
  function fotosDaFamilia(productId) {
    if (process.env.MDV_TESTE || typeof setTimeout !== 'function') return;
    (async () => {
      const [f] = await q('SELECT parent_id, COALESCE(JSON_LENGTH(images), 0) AS fotos FROM products WHERE id = ? LIMIT 1', [productId]);
      if (!f?.parent_id || Number(f.fotos) > 0) return;
      const pai = String(f.parent_id);
      clearTimeout(esperaFamilia.get(pai));
      const t = setTimeout(() => { esperaFamilia.delete(pai); midiaCanva({ productId: pai, so: 'fotos' }).then((m) => logger.info?.(`[${MARK}] cores novas: ${JSON.stringify({ sku: m.sku, design: m.design, variacoes: m.variacoes })}`)).catch((e) => logger.error?.(`[${MARK}] cores novas: ${e?.message || e}`)); }, 60 * 1000);
      t.unref?.(); esperaFamilia.set(pai, t);
    })().catch(() => {});
  }
  const midiaEmCurso = new Set();
  async function midiaCanva(b = {}) {
    const id = txt(b.productId, 36);
    if (midiaEmCurso.has(id)) throw fail('A Vivi já está atualizando este produto. Espere terminar.', 409);
    midiaEmCurso.add(id);
    try { return await puxarMidiaCanva(b); } finally { midiaEmCurso.delete(id); }
  }
  async function puxarMidiaCanva(b = {}) {
    const productId = txt(b.productId, 36);
    const so = b.so === 'video' || b.so === 'fotos' ? b.so : null;
    const [p] = await q('SELECT id, sku, name, images, video_url FROM products WHERE id=? LIMIT 1', [productId]);
    if (!p) throw fail('Produto não encontrado.', 404);
    // canva-variacoes-v1 (21/12/2026, dono: "a primeira do design a do pai, sendo a primeira de cada variação a principal"): o design tem o SKU
    // do pai; as variações ativas vão junto com a cor do cadastro (specs.color) e a Vivi diz quais páginas são de cada uma.
    let filhos = [];
    if (so !== 'video') {
      try {
        filhos = (await q("SELECT id, sku, JSON_UNQUOTE(JSON_EXTRACT(specs, '$.color')) AS cor, specs FROM products WHERE parent_id = ? AND status = 'active'", [productId]))
          .filter((f) => f.sku).map((f) => ({ id: String(f.id), sku: String(f.sku), cor: f.cor && f.cor !== 'null' ? String(f.cor) : '', rotulo: rotuloVariacao(f.specs) }));
      } catch { filhos = []; }
    }
    const r = await fetchFn(`${PAINEL()}/api/vivi/midia`, { method: 'POST', headers: { 'x-agent-key': String(process.env.MDV_MONITOR_KEY || ''), 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: p.sku, nome: p.name || '', ...(filhos.length ? { filhos: filhos.map((f) => ({ sku: f.sku, cor: f.cor })), separaDepois: true } : {}) }), signal: AbortSignal.timeout(170000) });
    const m = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(`Canva: ${m?.erro || r.status}`, 502);
    const out = { sku: p.sku, design: m.designFoto?.titulo || null, fotos: 0, video: m.designVideo ? 'enviando' : 'nao-encontrado', videoDesign: m.designVideo?.titulo || null };
    // canva-variacoes-v1: o pai fica com até 15; páginas de variação depois da 15ª também sobem (KA-611: 17 páginas, cinza nas 14-17), até 40
    let pfVar = m.variacoes?.porFilho && typeof m.variacoes.porFilho === 'object' ? m.variacoes.porFilho : null;
    const ultimaVar = pfVar ? Math.max(-1, ...Object.values(pfVar).flat().map(Number).filter((n) => Number.isInteger(n) && n >= 0)) : -1;
    const fotos = so === 'video' ? [] : Array.isArray(m.fotos) ? m.fotos.slice(0, Math.min(40, m.variacoes?.duvida && filhos.length ? 40 : Math.max(15, ultimaVar + 1))) : [];
    if (fotos.length) {
      const urls = []; const porPagina = [];
      for (let i = 0; i < fotos.length; i++) {
        const buf = await baixar(fotos[i], 25 * 1024 * 1024);
        const d = await enviarArquivo(`/products/${encodeURIComponent(productId)}/upload-image`, `canva-${i + 1}.png`, 'image/png', buf);
        if (d?.url && i < 15) urls.push(String(d.url));
        porPagina.push(d?.url ? String(d.url) : null);
      }
      if (urls.length) {
        await pool.query('UPDATE products SET images=?, image_url=? WHERE id=?', [JSON.stringify(urls), urls[0], productId]);
        out.fotos = urls.length;
        try { await refazerKits({ productId }); } catch {}
      }
      // canva-variacoes-v1: cada variação fica com as páginas dela (a 1ª = principal); a página 1 do design é só do pai
      // canva-olhar-v1: a cor não separou (conector, kit, foto da família no meio): a IA da Vivi olha as fotos já guardadas. Falhou = fica como antes.
      if (m.variacoes?.duvida && filhos.length && porPagina.length > 1 && porPagina.every(Boolean)) {
        try {
          const s = await fetchFn(`${PAINEL()}/api/vivi/separar`, { method: 'POST', headers: { 'x-agent-key': String(process.env.MDV_MONITOR_KEY || ''), 'Content-Type': 'application/json' },
            body: JSON.stringify({ sku: p.sku, design: out.design, fotos: porPagina, filhos: filhos.map((f) => ({ sku: f.sku, rotulo: f.rotulo })), temReserva: !!m.variacoes.porCor }), signal: AbortSignal.timeout(150000) });
          const d = await s.json().catch(() => ({}));
          if (s.ok && d?.porFilho && typeof d.porFilho === 'object') { pfVar = d.porFilho; if (d.faltam?.length) out.variacoesSemFoto = d.faltam.map(String).slice(0, 30); }
          else m.variacoes.duvida = d?.duvida || d?.erro || m.variacoes.duvida;
        } catch (e) { logger.error?.(`[${MARK}] canva-olhar ${p.sku}: ${e.message}`); }
      }
      // canva-olhar-v2: a IA olha sempre; se ela falhar ou deixar variação sem foto, vale o que a cor separou (reserva do painel)
      const porCor = m.variacoes?.porCor && typeof m.variacoes.porCor === 'object' ? m.variacoes.porCor : null;
      if (porCor) {
        pfVar = { ...porCor, ...(pfVar || {}) }; m.variacoes.duvida = null;
        if (out.variacoesSemFoto) { out.variacoesSemFoto = out.variacoesSemFoto.filter((x) => !porCor[x]); if (!out.variacoesSemFoto.length) delete out.variacoesSemFoto; }
      }
      const pf = pfVar;
      if (pf && filhos.length) {
        out.variacoes = {};
        for (const f of filhos) {
          const us = (Array.isArray(pf[f.sku]) ? pf[f.sku] : []).map((i) => porPagina[Number(i)]).filter(Boolean);
          if (!us.length) continue;
          await pool.query('UPDATE products SET images=?, image_url=? WHERE id=?', [JSON.stringify(us), us[0], f.id]);
          out.variacoes[f.sku] = us.length;
        }
      } else if (m.variacoes?.duvida) out.variacoesDuvida = String(m.variacoes.duvida).slice(0, 300);
    }
    if (so === 'fotos') out.video = 'nao-pedido';
    else if (m.video) {
      try {
        const buf = await baixar(m.video, 300 * 1024 * 1024);
        const d = await enviarArquivo('/synology/upload?folder=videos', `${String(p.sku).replace(/\s+/g, '')}.mp4`, 'video/mp4', buf);
        out.video = 'ok';
        if (d?.url && b.trocarVideo === true) { await pool.query('UPDATE products SET video_url=? WHERE id=?', [String(d.url), productId]); out.videoUrl = String(d.url); } // card-canva-v1
        else if (d?.url && !String(p.video_url || '').trim()) { await pool.query("UPDATE products SET video_url=? WHERE id=? AND COALESCE(video_url,'')=''", [String(d.url), productId]); out.videoUrl = String(d.url); }
      } catch (e) { out.video = 'erro'; out.videoErro = e.message; }
    }
    return out;
  }
  // card-canva-v1 (21/12/2026, dono: "colocar um botão para atualizar fotos e video no canva nos cards dos produtos, assim podemos ajustar
  // ou editar alguma foto e a vivi atualiza"): roda em segundo plano (produto com muitas páginas passa dos 100 s do Cloudflare) e o card
  // pergunta como está. Variação sem design próprio usa o design do pai.
  const cardCanva = new Map(); // productId → { estado: 'rodando'|'pronto'|'erro', em, resultado, erro }
  async function atualizarCanva(b = {}) {
    const productId = txt(b.productId, 36);
    const [p] = await q('SELECT id, sku, parent_id FROM products WHERE id=? LIMIT 1', [productId]);
    if (!p) throw fail('Produto não encontrado.', 404);
    if (cardCanva.get(productId)?.estado === 'rodando') return { estado: 'rodando' };
    for (const [k, v] of cardCanva) if (v.estado !== 'rodando' && Date.now() - v.em > 60 * 60 * 1000) cardCanva.delete(k);
    const job = { estado: 'rodando', em: Date.now() }; cardCanva.set(productId, job);
    job.fim = (async () => {
      try {
        let m = await midiaCanva({ productId, trocarVideo: true });
        if (!m.design && !m.videoDesign && p.parent_id) m = { ...(await midiaCanva({ productId: String(p.parent_id), trocarVideo: true })), doPai: true };
        const [d] = await q('SELECT images, video_url FROM products WHERE id=? LIMIT 1', [productId]);
        let images = []; try { images = typeof d?.images === 'string' ? JSON.parse(d.images) : d?.images || []; } catch {}
        job.resultado = { ...m, images: Array.isArray(images) ? images : [], videoAtual: d?.video_url || null }; job.estado = 'pronto';
      } catch (e) { job.estado = 'erro'; job.erro = e.message; logger.error?.(`[${MARK}] card-canva ${p.sku}: ${e.message}`); }
      job.em = Date.now();
    })();
    return { estado: 'rodando' };
  }
  function situacaoCanva(b = {}) {
    const j = cardCanva.get(txt(b.productId, 36));
    return j ? { estado: j.estado, resultado: j.resultado || null, erro: j.erro || null } : { estado: 'nenhum' };
  }
  // vivi-video-economico-v1 (16/12/2026, dono: "começe" o modo econômico do plano de vídeos): produto ativo sem vídeo → a Vivi (painel,
  // servidor de casa) monta 20 s só com as fotos reais e as vantagens da descrição e manda aqui. Nunca troca um vídeo que já existe.
  // kit-video-produto-v1 (dono, 16/12/2026: "o kit deve conter o video do produto"): kit de UM produto só usa o vídeo do produto
  // (mesma regra do ML, kit-video-inherit-v1). Devolve Map(kitId → {id, sku, video}) só para os kits de um produto.
  async function kitsDeUmProduto(ids) {
    const out = new Map();
    if (!ids.length) return out;
    let ks = [];
    try {
      ks = await q(`SELECT combo_product_id AS kit, MIN(child_product_id) AS filho FROM product_combos WHERE combo_product_id IN (${ids.map(() => '?').join(',')})
        GROUP BY combo_product_id HAVING COUNT(DISTINCT child_product_id) = 1`, ids);
    } catch { return out; }
    if (!ks.length) return out;
    const fs2 = await q(`SELECT id, sku, video_url, marketing_video_url FROM products WHERE id IN (${ks.map(() => '?').join(',')})`, ks.map((k) => String(k.filho)));
    const porId = new Map(fs2.map((f) => [String(f.id), f]));
    for (const k of ks) {
      const f = porId.get(String(k.filho)); if (!f) continue;
      const v = [f.marketing_video_url, f.video_url].map((u) => String(u || '').trim()).find((u) => /^https:\/\//.test(u)) || null;
      out.set(String(k.kit), { id: String(f.id), sku: String(f.sku || ''), video: v });
    }
    return out;
  }
  async function videosPendentes(query = {}) {
    const limite = Math.min(Math.max(Number.parseInt(query.limite, 10) || 10, 1), 50);
    const rows = await q(`SELECT p.id, p.sku, p.name, p.images, p.image_url, p.description, p.stock_quantity,
        (SELECT b.name FROM brands b WHERE b.id = p.brand_id LIMIT 1) AS marca,
        (SELECT COUNT(*) FROM shopee_products sp WHERE sp.product_id = p.id) + (SELECT COUNT(*) FROM mercado_livre_products ml WHERE ml.product_id = p.id COLLATE utf8mb4_unicode_ci) AS anuncios,
        EXISTS(SELECT 1 FROM entrada_conferencias ec WHERE ec.product_id = p.id) AS entrada
      FROM products p WHERE p.status = 'active' AND p.parent_id IS NULL AND COALESCE(p.is_parent, 0) = 0 AND COALESCE(p.is_virtual, 0) = 0
        AND COALESCE(p.video_url, '') = '' AND COALESCE(p.marketing_video_url, '') = '' AND p.sku IS NOT NULL AND p.sku <> ''
        AND NOT (COALESCE(p.is_combo, 0) = 1 AND (SELECT COUNT(DISTINCT pc.child_product_id) FROM product_combos pc WHERE pc.combo_product_id = p.id) = 1) -- kit-video-produto-v1
      ORDER BY (p.stock_quantity > 0) DESC, anuncios DESC, p.stock_quantity DESC LIMIT ?`, [limite * 3]);
    const out = [];
    for (const r of rows) {
      const fotos = lista(r.images).filter((u) => typeof u === 'string' && /^https:\/\//.test(u) && !/\/bling-/.test(u));
      if (fotos.length < 2) continue; // foto só do fornecedor ou uma foto só: espera o Canva
      // vivi-canva-antes-v1: entrada = chegou pela Entrada (o dono faz o vídeo no Canva); a Vivi procura no Canva antes de gerar
      out.push({ productId: String(r.id), sku: String(r.sku), nome: txt(r.name, 120), marca: txt(r.marca, 60) || null, fotos: fotos.slice(0, 4), destaques: destaquesDe(r.description), estoque: Number(r.stock_quantity) || 0, entrada: !!Number(r.entrada) });
      if (out.length >= limite) break;
    }
    return { itens: out };
  }
  async function gravarVideoEconomico(b = {}) {
    const productId = txt(b.productId, 36);
    const [p] = await q('SELECT id, sku, video_url, marketing_video_url FROM products WHERE id=? LIMIT 1', [productId]);
    if (!p) throw fail('Produto não encontrado.', 404);
    if (String(p.video_url || p.marketing_video_url || '').trim()) return { ok: false, motivo: 'o produto já tem vídeo (não troco)' };
    const buf = Buffer.from(String(b.base64 || ''), 'base64');
    if (buf.length < 50 * 1024 || buf.length > 60 * 1024 * 1024 || buf.subarray(4, 8).toString('latin1') !== 'ftyp') throw fail('vídeo inválido (precisa ser MP4 de 50 KB a 60 MB)');
    const d = await enviarArquivo('/synology/upload?folder=videos', `${String(p.sku).replace(/\s+/g, '')}.mp4`, 'video/mp4', buf);
    if (!d?.url) throw fail('o upload não devolveu o link', 502);
    await pool.query("UPDATE products SET video_url=? WHERE id=? AND COALESCE(video_url,'')='' AND COALESCE(marketing_video_url,'')=''", [String(d.url), productId]);
    return { ok: true, url: String(d.url) };
  }
  /** Avisa o painel que a conferência gravou: a Débora corrige a descrição do MdV na hora. Nunca trava a Entrada. */
  function avisarDebora() {
    fetchFn(`${PAINEL()}/api/debora/entrada`, { method: 'POST', headers: { 'x-agent-key': String(process.env.MDV_MONITOR_KEY || '') }, signal: AbortSignal.timeout(10000) }).catch(() => {});
  }

  // ---------- produto-status-v1 (15/12/2026, dono: ícone no card que muda de cor — verde completo, amarelo faltando, vermelho erro,
  // azul processando; ao clicar, a lista do progresso com o porquê e o log copiável; vale para todos os produtos).
  // Também conserta os selos G e M do card (antes o card lia ~4.000 vínculos em 20 pedidos e um pedido com falha apagava todos).
  const MSG = {
    bling: 'sem vínculo com o Bling', custo: 'sem custo: a equipe de anúncios não publica sem custo',
    semFoto: 'sem foto', soBling: 'só a foto do fornecedor (Bling): crie no Canva o design com o SKU no fim do nome e clique em "Puxar fotos e vídeo"',
    video: 'na fila: a Vivi da Vitrine monta o vídeo com as fotos reais (6 a cada 30 min); para usar outro vídeo, crie no Canva o design "Vídeo … SKU"',
    videoSemFoto: 'a Vivi precisa de 2 fotos que não sejam só a do Bling para montar o vídeo (puxe as fotos do Canva)',
  };
  const lista = (v) => { if (Array.isArray(v)) return v; try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
  /** Lojas de cada produto (Shopee M/G pelos vínculos e vínculos extras; ML pelos vínculos), com as variações somadas no pai. */
  async function lojasDe(ids) {
    const fam = ids.length ? await q(`SELECT id, parent_id FROM products WHERE id IN (${ids.map(() => '?').join(',')}) OR parent_id IN (${ids.map(() => '?').join(',')})`, [...ids, ...ids]) : [];
    const todos = [...new Set(fam.map((r) => String(r.id)))];
    const dono = new Map(fam.map((r) => [String(r.id), ids.includes(String(r.id)) ? String(r.id) : String(r.parent_id)]));
    const out = new Map(ids.map((id) => [id, { M: false, G: false, ML: false, mlErro: null }]));
    if (!todos.length) return out;
    const ph = todos.map(() => '?').join(',');
    const sp = await q(`SELECT product_id, connection_id FROM shopee_products WHERE shopee_item_id > 0 AND COALESCE(status,'') <> 'deleted' AND product_id IN (${ph})`, todos);
    let ex = []; try { ex = await q(`SELECT product_id, connection_id FROM shopee_stock_extra_links WHERE product_id IN (${ph})`, todos); } catch {}
    const ml = await q(`SELECT product_id, last_error FROM mercado_livre_products WHERE product_id IN (${ph})`, todos);
    for (const r of [...sp, ...ex]) { const o = out.get(dono.get(String(r.product_id))); if (o) o[String(r.connection_id || 'primary') === 'primary' ? 'M' : 'G'] = true; }
    for (const r of ml) { const o = out.get(dono.get(String(r.product_id))); if (!o) continue; o.ML = true; if (r.last_error && String(r.last_error).trim()) o.mlErro = String(r.last_error).slice(0, 2000); }
    return out;
  }
  // video-plataformas-v1 (dono, 16/12/2026: "em cada plataforma coloque o status do video e no mercado livre, coloque o link para postar"):
  // POST /admin/produtos/videos {productId} → vídeo em cada anúncio (Shopee M/G, ML, TikTok). Lê pelas rotas da equipe (inject, só GET).
  // O ML não aceita vídeo pela API: o link abre o envio do clip do anúncio na Central de vendedores, e o outro baixa o vídeo do cadastro.
  let appRef = null;
  async function interno(url, body = null) {
    if (!appRef) return null;
    try {
      const r = await appRef.inject({ method: body ? 'POST' : 'GET', url, headers: { 'x-agent-key': String(process.env.MDV_MONITOR_KEY || ''), ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { payload: JSON.stringify(body) } : {}) });
      if (body) { let d = {}; try { d = JSON.parse(r.body || '{}'); } catch {} return { status: r.statusCode, ...d }; }
      return r.statusCode === 200 ? JSON.parse(r.body) : null;
    } catch (e) { return body ? { status: 500, error: txt(e?.message || e, 200) } : null; }
  }
  // tiktok-video-v1 + video-plataformas-v1 (dono: "não vi a opção de poder upar o video no anuncio"): botão "enviar o vídeo" da janela.
  // POST /admin/produtos/videos/enviar {productId, plataforma: shopee_m | shopee_g | tiktok}. O ML não aceita pela API: lá é o link.
  async function enviarVideoPlataforma(b = {}) {
    const id = txt(b.productId, 36); const pl = String(b.plataforma || '');
    if (!id || !['shopee_m', 'shopee_g', 'tiktok'].includes(pl)) throw Object.assign(new Error('Informe o productId e a plataforma.'), { statusCode: 400 });
    if (pl === 'tiktok') {
      const r = await interno('/agent/monitor/tiktok/video', { productId: id });
      if (r?.status !== 200) throw Object.assign(new Error(r?.error || 'O TikTok não aceitou o vídeo.'), { statusCode: 422 });
      return r.ok ? { ok: true, mensagem: 'Vídeo enviado ao TikTok: o anúncio volta para a análise do TikTok.' } : { ok: false, mensagem: r.motivo };
    }
    const contas = (await q(`SELECT DISTINCT connection_id FROM shopee_products WHERE product_id = ? AND shopee_item_id > 0 AND COALESCE(status,'') <> 'deleted'`, [id]))
      .map((r) => String(r.connection_id || 'primary')).filter((c) => (pl === 'shopee_m') === (c === 'primary'));
    if (!contas.length) return { ok: false, mensagem: 'Este produto não tem anúncio nesta conta da Shopee.' };
    const r = await interno('/agent/monitor/shopee/video', { productId: id, contas });
    if (r?.status !== 200) throw Object.assign(new Error(r?.error || 'A Shopee não aceitou o vídeo.'), { statusCode: 422 });
    if (!r.video) return { ok: false, mensagem: 'O produto não tem vídeo no cadastro.' };
    if ((r.erros || []).length) return { ok: false, mensagem: `A Shopee recusou: ${r.erros.map((e) => e.motivo).join('; ')}` };
    return { ok: true, mensagem: `Vídeo enviado para ${r.atualizados.length} anúncio(s) da Shopee.` };
  }
  const linkClipMl = (itemId) => `https://vendedores.mercadolivre.com.br/video/creator/upload?item_id=${encodeURIComponent(itemId)}`;
  function videoDaShopee(lista, res, videoMdv) {
    if (!lista.length) return null;
    const v = lista.map((k) => res?.[k]);
    if (v.some((x) => x === true)) return { estado: 'ok', det: 'tem vídeo' };
    if (v.every((x) => x === false)) return videoMdv ? { estado: 'aviso', det: 'sem vídeo (o vídeo do cadastro ainda não foi para este anúncio)', enviar: true } : { estado: 'aviso', det: 'sem vídeo (o cadastro também não tem: envie no card ou espere a Vivi)' };
    return { estado: 'fazendo', det: 'não consegui conferir agora' };
  }
  function videoDoMl(itens, clips, videoMdv) {
    const baixar = videoMdv ? [{ texto: 'baixar o vídeo', url: videoMdv }] : [];
    if (!itens.length) return { estado: 'fazendo', det: 'o anúncio ainda não está no ML: o link para postar o vídeo aparece aqui quando ele sair (o ML não aceita vídeo pela API)' };
    const c = itens.map((i) => ({ itemId: i, ...(clips[i] || {}) }));
    if (c.some((x) => x.estado === 'tem')) return { estado: 'ok', det: 'tem vídeo' };
    const alvo = c[0].itemId; const links = [{ texto: 'postar o vídeo no ML', url: linkClipMl(alvo) }, ...baixar];
    const rec = c.find((x) => x.estado === 'recusado');
    if (rec) return { estado: 'erro', det: `o ML recusou o vídeo: ${txt(rec.motivo, 200) || 'sem motivo'}`, links: [{ texto: 'postar outro vídeo', url: linkClipMl(rec.itemId) }, ...baixar] };
    if (c.every((x) => x.estado === 'nao-tem')) return { estado: 'aviso', det: videoMdv ? 'sem vídeo: poste pelo link (o ML só aceita pela Central de vendedores)' : 'sem vídeo (o cadastro também não tem)', links };
    return { estado: 'fazendo', det: 'não consegui conferir agora (o ML demora até 48 h para mostrar o vídeo novo)', links };
  }
  async function videosPlataformas(b = {}) {
    const id = txt(b.productId, 36);
    if (!id) throw Object.assign(new Error('Informe o productId.'), { statusCode: 400 });
    const fam = await q('SELECT id, video_url, marketing_video_url FROM products WHERE id = ? OR parent_id = ?', [id, id]);
    const ids = fam.map((r) => String(r.id));
    if (!ids.length) return { video: null };
    const ph = ids.map(() => '?').join(',');
    const videoMdv = fam.map((r) => String(r.video_url || r.marketing_video_url || '').trim()).find((u) => /^https:\/\//.test(u)) || (await kitsDeUmProduto([id])).get(id)?.video || null; // kit-video-produto-v1
    const sp = await q(`SELECT connection_id, shopee_item_id FROM shopee_products WHERE shopee_item_id > 0 AND COALESCE(status,'') <> 'deleted' AND product_id IN (${ph})`, ids);
    const ml = await q(`SELECT DISTINCT item_id FROM mercado_livre_products WHERE product_id IN (${ph}) AND item_id LIKE 'MLB%'`, ids);
    let tk = []; try { tk = await q(`SELECT DISTINCT tiktok_product_id FROM tiktok_shop_products WHERE product_id IN (${ph}) AND status IN ('ACTIVATE','PENDING') AND tiktok_product_id <> ''`, ids); } catch {}
    const chave = (r) => `${String(r.connection_id || 'primary')}:${r.shopee_item_id}`;
    const M = [...new Set(sp.filter((r) => String(r.connection_id || 'primary') === 'primary').map(chave))];
    const G = [...new Set(sp.filter((r) => String(r.connection_id || 'primary') !== 'primary').map(chave))];
    const mlIds = ml.map((r) => String(r.item_id)).slice(0, 3);
    const tkIds = tk.map((r) => String(r.tiktok_product_id)).slice(0, 5);
    const [shop, tik, ...clips] = await Promise.all([
      M.length || G.length ? interno(`/agent/monitor/shopee/videos?itens=${encodeURIComponent([...M, ...G].join(','))}`) : null,
      tkIds.length ? interno(`/agent/monitor/tiktok/videos?ids=${encodeURIComponent(tkIds.join(','))}`) : null,
      ...mlIds.map((i) => interno(`/agent/monitor/ml/clip?itemId=${encodeURIComponent(i)}`)),
    ]);
    const naoPostado = { estado: 'fazendo', det: videoMdv ? 'vai junto quando o anúncio sair' : 'o cadastro ainda não tem vídeo (a Vivi monta)' };
    const tkV = tik?.itens || {};
    return { video: {
      shopee_m: videoDaShopee(M, shop?.itens, videoMdv) || naoPostado,
      shopee_g: videoDaShopee(G, shop?.itens, videoMdv) || naoPostado,
      ml: videoDoMl(mlIds, Object.fromEntries(mlIds.map((i, n) => [i, clips[n] || {}])), videoMdv),
      tiktok: !tkIds.length ? naoPostado
        : tkIds.some((i) => tkV[i] === true) ? { estado: 'ok', det: 'tem vídeo' }
        : tkIds.every((i) => tkV[i] === false) ? (videoMdv ? { estado: 'aviso', det: 'sem vídeo no TikTok', enviar: true } : { estado: 'aviso', det: 'sem vídeo (o cadastro também não tem: envie no card ou espere a Vivi)' }) : { estado: 'fazendo', det: 'não consegui conferir agora' },
    } };
  }
  async function lojas(b = {}) {
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map((x) => txt(x, 36)).filter(Boolean))].slice(0, 400);
    const m = await lojasDe(ids);
    return { itens: Object.fromEntries([...m].map(([id, o]) => [id, [o.M && 'M', o.G && 'G'].filter(Boolean)])) };
  }
  /** Passos de cada produto e a cor do ícone. Pura a partir das linhas (testada). */
  function passosDoProduto(p, { lojas: l = {}, conf = null, filhos = [], seo = null, equipe = null, kit = null, desc = null } = {}) {
    const P = [];
    const add = (id, texto, estado, det = '', log = '') => P.push({ id, texto, estado, ...(det ? { det } : {}), ...(log ? { log } : {}) });
    add('bling', 'Bling', p.bling_id ? 'ok' : 'aviso', p.bling_id ? `id ${p.bling_id}` : MSG.bling);
    add('mdv', 'Cadastro no MdV', 'ok', p.status === 'active' ? 'ativo' : String(p.status || ''));
    const custoOk = Number(p.price_cost) > 0 || (Number(p.is_parent) === 1 && filhos.length && filhos.every((f) => Number(f.price_cost) > 0));
    add('custo', 'Custo', custoOk ? 'ok' : 'aviso', custoOk ? '' : MSG.custo);
    const fotos = [...lista(p.images), ...filhos.flatMap((f) => lista(f.images))].filter((u) => typeof u === 'string' && u);
    if (!fotos.length && !p.image_url) add('fotos', 'Fotos', 'aviso', MSG.semFoto);
    else if (fotos.length && fotos.every((u) => /\/bling-/.test(u))) add('fotos', 'Fotos', 'aviso', MSG.soBling);
    else add('fotos', 'Fotos', 'ok', `${fotos.length || 1} foto(s)`);
    const video = [p, ...filhos].some((x) => String(x.video_url || x.marketing_video_url || '').trim());
    { // situacao-equipe-v1: sem vídeo, a Vivi faz sozinha (azul); só fica amarelo se faltar foto para ela
      const fotosVivi = [...lista(p.images)].filter((u) => typeof u === 'string' && /^https:\/\//.test(u) && !/\/bling-/.test(u)).length;
      if (!video && kit) add('video', 'Vídeo', kit.video ? 'ok' : 'fazendo', kit.video ? `usa o vídeo do produto ${kit.sku}` : `usa o vídeo do produto ${kit.sku} (a Vivi monta o vídeo dele)`); // kit-video-produto-v1
      else add('video', 'Vídeo', video ? 'ok' : Number(p.is_parent) || fotosVivi >= 2 ? 'fazendo' : 'aviso', video ? '' : Number(p.is_parent) || fotosVivi >= 2 ? MSG.video : MSG.videoSemFoto);
    }
    const nota = String(conf?.descricao_nota || '');
    if (conf && !conf.descricao_mdv_em && conf.recente) add('descricao', 'Descrição (Débora)', 'fazendo', 'a Débora está corrigindo');
    else if (descricaoCurta(desc ? desc.descricao : p.description)) add('descricao', 'Descrição (Débora)', ...passoCurta(desc)); // descricao-auto-v1: entra sozinha na fila
    else if (/^pulada:/.test(nota)) add('descricao', 'Descrição (Débora)', 'erro', 'a Débora não conseguiu escrever', nota.replace(/^pulada:\s*/, ''));
    else add('descricao', 'Descrição (Débora)', 'ok', /^Débora/.test(nota) ? nota : desc?.doPai ? 'usa a descrição do produto principal' : desc?.reg?.estado === 'feita' ? String(desc.reg.nota || '') : '');
    // card-agentes-v1 (dono: "as plataformas deveria ficar azul, pois quem vai fazer é o agente"): sem anúncio e com o que os agentes
    // precisam (ativo, estoque e custo) = azul com quem vai postar; faltando algo = amarelo com o motivo.
    const estoque = Number(p.stock_quantity) > 0 || filhos.some((f) => Number(f.stock_quantity) > 0);
    const trava = p.status !== 'active' ? 'produto inativo' : !custoOk ? 'sem custo' : !estoque ? 'sem estoque' : '';
    const FILA = ' (ainda não chegou a vez: a fila vai pelos mais vendidos)';
    // situacao-equipe-v1: o que a equipe sabe (proposta esperando, erro, fora por margem/Anatel) ganha da mensagem genérica
    const vai = (quem, plat) => {
      if (trava) return ['aviso', `não postado: ${trava} (os agentes só postam produto ativo, com estoque e custo)`];
      const e = equipe?.[plat];
      if (e?.det) return [['ok', 'aviso', 'erro', 'fazendo'].includes(e.estado) ? e.estado : 'fazendo', e.det, e.log || ''];
      return ['fazendo', `na fila: ${quem}${FILA}`];
    };
    add('shopee_m', 'Shopee M', ...(l.M ? ['ok', 'postado'] : vai('a equipe da Shopee vai postar na M', 'shopee')));
    add('shopee_g', 'Shopee G', ...(l.G ? ['ok', 'postado'] : vai('a equipe da Shopee vai postar na G', 'shopee')));
    if (l.mlErro) add('ml', 'Mercado Livre', 'erro', 'o anúncio vinculado deu erro na sincronização', l.mlErro);
    else add('ml', 'Mercado Livre', ...(l.ML ? ['ok', 'postado'] : vai('a Sabrina da Seleção escolhe e a Lia do Lançamento publica', 'ml')));
    if (equipe?.tiktok?.det) add('tiktok', 'TikTok', equipe.tiktok.estado || 'fazendo', equipe.tiktok.det, equipe.tiktok.log || '');
    { // seo-nota-v1: 85+ = ok; abaixo = a Rafa reescreve título e descrição (azul, o agente faz); sem nota = ainda não auditado
      const s = passoSeo(seo, p.status === 'active');
      if (s) P.push(s);
    }
    const cor = P.some((x) => x.estado === 'erro') ? 'vermelho' : P.some((x) => x.estado === 'aviso') ? 'amarelo' : P.some((x) => x.estado === 'fazendo') ? 'azul' : 'verde';
    return { cor, passos: P };
  }
  // seo-nota-v1 (16/12/2026, dono: "todos anuncios do mdv devem ganhar uma nota baseada no SEO"): a Ana da Auditoria (painel) lê as
  // páginas do site 1×/dia e manda a nota de cada /produto/<slug> (0 a 100) e os problemas; aqui fica a nota de cada produto.
  let seoPronto = null;
  const ensureSeo = () => (seoPronto ||= q(`CREATE TABLE IF NOT EXISTS mdv_seo_notas (product_id VARCHAR(64) NOT NULL PRIMARY KEY, slug VARCHAR(255) NULL,
      nota TINYINT UNSIGNED NOT NULL, problemas JSON NULL, dia DATE NULL, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4`)
    .catch((e) => { seoPronto = null; throw e; }));
  async function gravarNotasSeo(b = {}) {
    await ensureSeo();
    const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(b.dia || '')) ? String(b.dia) : null;
    const itens = (Array.isArray(b.itens) ? b.itens : []).slice(0, 3000)
      .map((x) => ({ slug: txt(x?.slug, 255), nota: Math.max(0, Math.min(100, Math.round(Number(x?.nota)))), problemas: (Array.isArray(x?.problemas) ? x.problemas : []).map((y) => txt(y, 40)).filter(Boolean).slice(0, 20) }))
      .filter((x) => x.slug && Number.isFinite(x.nota));
    if (!itens.length) return { gravados: 0, semProduto: 0 };
    const porSlug = new Map();
    for (let i = 0; i < itens.length; i += 500) {
      const parte = itens.slice(i, i + 500);
      for (const r of await q(`SELECT id, slug FROM products WHERE slug IN (${parte.map(() => '?').join(',')})`, parte.map((x) => x.slug))) porSlug.set(String(r.slug), String(r.id));
    }
    let gravados = 0; const semProduto = [];
    for (const x of itens) {
      const id = porSlug.get(x.slug);
      if (!id) { semProduto.push(x.slug); continue; }
      await q(`INSERT INTO mdv_seo_notas (product_id, slug, nota, problemas, dia) VALUES (?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE slug = VALUES(slug), nota = VALUES(nota), problemas = VALUES(problemas), dia = VALUES(dia)`, [id, x.slug, x.nota, JSON.stringify(x.problemas), dia]);
      gravados++;
    }
    return { gravados, semProduto: semProduto.length, exemplosSemProduto: semProduto.slice(0, 5) };
  }
  async function notasSeoDe(ids) {
    try { await ensureSeo(); } catch { return new Map(); }
    if (!ids.length) return new Map();
    const rows = await q(`SELECT product_id, nota, problemas, dia FROM mdv_seo_notas WHERE product_id IN (${ids.map(() => '?').join(',')})`, ids).catch(() => []);
    return new Map(rows.map((r) => [String(r.product_id), { nota: Number(r.nota), problemas: lista(r.problemas), dia: r.dia ? new Date(r.dia).toISOString().slice(0, 10) : null }]));
  }
  async function statusProdutos(b = {}) {
    await ensure();
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map((x) => txt(x, 36)).filter(Boolean))].slice(0, 200);
    if (!ids.length) return { itens: {} };
    const ph = ids.map(() => '?').join(',');
    const rows = await q(`SELECT id, sku, name, status, bling_id, price_cost, stock_quantity, images, image_url, video_url, marketing_video_url, description, is_parent, parent_id FROM products WHERE id IN (${ph})`, ids);
    const filhos = await q(`SELECT id, parent_id, price_cost, stock_quantity, images, video_url, marketing_video_url FROM products WHERE parent_id IN (${ph}) AND status = 'active'`, ids);
    const confs = await q(`SELECT c.product_id, c.descricao_mdv_em, c.descricao_nota, (c.criado_em > NOW() - INTERVAL 1 DAY) recente FROM entrada_conferencias c
      JOIN (SELECT product_id, MAX(id) mid FROM entrada_conferencias WHERE product_id IN (${ph}) GROUP BY product_id) u ON u.mid = c.id`, ids);
    const conf = new Map(confs.map((c) => [String(c.product_id), { ...c, recente: Number(c.recente) === 1 }]));
    const lj = await lojasDe(ids);
    const kits = await kitsDeUmProduto(ids); // kit-video-produto-v1
    const seo = await notasSeoDe(ids);
    const descs = await auto.situacao(ids).catch(() => new Map()); // descricao-auto-v1
    // card-kit-estoque-v1 (dono 16/12, LEY-28K3: "que erro é esse se o produto foi criado e postado, o erro está só no kit?"): kit/combo
    // não tem estoque próprio no MdV (0); quantos kits dá para montar = menor (estoque do componente ÷ quantidade no kit).
    const estoqueKit = new Map();
    try {
      const comps = await q(`SELECT pc.combo_product_id kit, pc.quantity qtd, ch.stock_quantity est FROM product_combos pc JOIN products ch ON ch.id = pc.child_product_id
        WHERE pc.combo_product_id IN (${ph}) AND COALESCE(pc.component_type, 'fixed') = 'fixed'`, ids);
      for (const c of comps) {
        const n = Math.floor((Number(c.est) || 0) / Math.max(1, Number(c.qtd) || 1));
        const k = String(c.kit); estoqueKit.set(k, estoqueKit.has(k) ? Math.min(estoqueKit.get(k), n) : n);
      }
    } catch {}
    let equipe = {}; // situacao-equipe-v1: o painel diz por que ainda não postou (fora do ar = só a mensagem genérica)
    try {
      const r = await fetchFn(`${PAINEL()}/api/equipe/situacao`, { method: 'POST', headers: { 'x-agent-key': String(process.env.MDV_MONITOR_KEY || ''), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }), signal: AbortSignal.timeout(5000) });
      if (r.ok) equipe = (await r.json()).itens || {};
    } catch {}
    const itens = {};
    for (const p of rows) itens[p.id] = { sku: p.sku, ...passosDoProduto(estoqueKit.has(String(p.id)) ? { ...p, stock_quantity: Math.max(Number(p.stock_quantity) || 0, estoqueKit.get(String(p.id))) } : p, { lojas: lj.get(String(p.id)), conf: conf.get(String(p.id)) || null, filhos: filhos.filter((f) => String(f.parent_id) === String(p.id)), seo: seo.get(String(p.id)) || null, desc: descs.get(String(p.id)) || null, equipe: equipe[String(p.id)] || null, kit: kits.get(String(p.id)) || null }) };
    return { itens };
  }
  /** Botões do progresso: "Ajustar descrição" (a Débora refaz agora) e "Puxar fotos e vídeo" (a Vivi exporta do Canva). */
  async function acaoProduto(b = {}, por = '') {
    await ensure();
    const productId = txt(b.productId, 36);
    const [p] = await q('SELECT id, sku FROM products WHERE id=? LIMIT 1', [productId]);
    if (!p) throw fail('Produto não encontrado.', 404);
    if (b.acao === 'descricao') {
      // descricao-auto-v1: kit é montado das peças, na hora e sem IA
      const [k] = await q('SELECT COUNT(*) n FROM product_combos WHERE combo_product_id=?', [productId]);
      if (Number(k?.n) > 0) { await refazerDescricaoKit(productId); return { ok: true, acao: 'descricao', kit: true }; }
      await pool.query(`INSERT INTO entrada_conferencias (sku,bling_id,product_id,preco_site_cents,taxa_frete,custo_cents,preco_venda_cents,peso_kg,ean,lote_id,por)
        VALUES (?,'',?,0,0,0,0,0,NULL,NULL,?)`, [p.sku, productId, txt(`ajuste da descrição pelo card · ${por}`, 120)]);
      avisarDebora();
      return { ok: true, acao: 'descricao' };
    }
    if (b.acao === 'midia') return { ok: true, acao: 'midia', ...(await midiaCanva({ productId })) };
    throw fail('Ação desconhecida.');
  }

  // ---------- rolo-p50-loja-v1 (15/12/2026, dono: "antes de mandar imprimir tem que ver se tem a quantidade de etiqueta para imprimir").
  // A P50 da loja ("P50 Printer", impressão central pelo Lenovo) não tinha contador. Conta = soma das páginas (1 página = 1 etiqueta)
  // dos trabalhos enviados à impressora depois da última troca/ajuste do rolo (tabela central_print_rolls). Sem troca registrada = desconhecido.
  const ROLO_PADRAO = 320;
  async function ensureRolo() {
    await pool.query(`CREATE TABLE IF NOT EXISTS central_print_rolls (id BIGINT AUTO_INCREMENT PRIMARY KEY, printer_name VARCHAR(120) NOT NULL,
      capacidade INT NOT NULL, trocado_em DATETIME NOT NULL, por VARCHAR(120) NULL, KEY idx_printer (printer_name, trocado_em)) DEFAULT CHARSET=utf8mb4`);
  }
  // rolo-painel-v1 (16/12/2026, dono: "a contagem das etiquetas se perdeu? já estávamos com ela ativa"): a contagem de verdade é a do
  // 🏷️ Edu das Etiquetas no painel do servidor (conta tudo que sai na P50 pela fila do CUPS). A Entrada lê e troca o rolo por lá;
  // a tabela central_print_rolls só fica de reserva se o painel não responder.
  async function roloPainel(caminho, corpo) {
    const chave = String(process.env.MDV_MONITOR_KEY || '');
    if (!chave) return null;
    try {
      const r = await fetchFn(`${PAINEL()}${caminho}`, { method: corpo ? 'POST' : 'GET', headers: { 'x-agent-key': chave, ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(8000) });
      if (!r.ok) return null;
      const e = await r.json();
      if (!e || e.capacidade == null) return null;
      return { printer: 'P50 Printer', conhecido: true, capacidade: Number(e.capacidade), usadas: Number(e.usadas) || 0, restantes: Number(e.restantes) || 0,
        trocadoEm: e.trocadoEm ? new Date(e.trocadoEm).toISOString() : null, padrao: Number(e.padrao) || ROLO_PADRAO, nivel: e.nivel || null, fonte: 'painel' };
    } catch { return null; }
  }
  async function rolo(qry = {}) {
    const doPainel = await roloPainel('/api/agente/rolo-p50');
    if (doPainel) return doPainel;
    await ensureRolo();
    const printer = txt(qry.printer, 120) || 'P50 Printer';
    const [r] = await q('SELECT capacidade, trocado_em FROM central_print_rolls WHERE printer_name=? ORDER BY trocado_em DESC, id DESC LIMIT 1', [printer]);
    if (!r) return { printer, conhecido: false, padrao: ROLO_PADRAO };
    const [u] = await q(`SELECT COALESCE(SUM(pages),0) usadas FROM central_print_jobs WHERE printer_name=? AND created_at >= ? AND status IN ('queued','reserved','sending','submitted','uncertain')`, [printer, r.trocado_em]);
    const usadas = Number(u?.usadas) || 0; const capacidade = Number(r.capacidade);
    return { printer, conhecido: true, capacidade, usadas, restantes: Math.max(0, capacidade - usadas), trocadoEm: r.trocado_em, padrao: ROLO_PADRAO };
  }
  /** "Troquei o rolo" (capacidade, padrão 320) ou "Ajustar: restam N" (restantes). Conta de novo a partir de agora. */
  async function trocarRolo(b = {}, por = '') {
    await ensureRolo();
    const printer = txt(b.printer, 120) || 'P50 Printer';
    const n = inteiro(b.restantes ?? b.capacidade ?? ROLO_PADRAO);
    if (!(n >= 0 && n <= 10000)) throw fail('Quantidade do rolo inválida (0 a 10.000).');
    const doPainel = await roloPainel('/api/agente/rolo-p50/trocar', { capacidade: n, por: txt(por, 120) || 'Entrada do MdV' });
    if (doPainel) return doPainel;
    await pool.query('INSERT INTO central_print_rolls (printer_name, capacidade, trocado_em, por) VALUES (?,?,NOW(),?)', [printer, n, txt(por, 120) || null]);
    return rolo({ printer });
  }
  // ---------- kit-descricao-v1 (15/12/2026, dono: "LEY-28K3 ... 2 descrições diferentes ... no kit só muda a quantidade, e de combo deve juntar
  // as 2 descrições separadas por produto"). A descrição do kit/combo é montada a partir da descrição ATUAL de cada produto:
  // kit de 1 produto = nota "Kit com N unidades" + a descrição do produto; combo = lista do que vem + a descrição de cada produto com o nome.
  // Refeita sozinha quando a Débora grava a descrição de um produto (todos os kits/combos que o contêm). Só o MdV muda.
  const escH = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function montarDescricaoComposta(itens) {
    if (!itens.length) return null;
    if (itens.length === 1) {
      const [i] = itens; const n = Math.max(1, Math.round(Number(i.quantity) || 1));
      return [`<p>Kit com ${n} ${n === 1 ? 'unidade' : 'unidades'}.<br>Cada unidade: ${escH(i.name)}.<br>Você recebe ${n} ${n === 1 ? 'peça' : 'peças iguais'} em um só pacote.</p>`, String(i.description || '').trim()].filter(Boolean).join('\n');
    }
    const lista = `<p>Kit com:</p>\n<ul>\n${itens.map((i) => `<li>${Math.max(1, Math.round(Number(i.quantity) || 1))}x ${escH(i.name)}</li>`).join('\n')}\n</ul>`;
    return [lista, ...itens.map((i) => [`<h2>${Math.max(1, Math.round(Number(i.quantity) || 1))}x ${escH(i.name)}</h2>`, String(i.description || '').trim()].filter(Boolean).join('\n'))].join('\n');
  }
  // kit-fotos-v1 (dono: "a foto do kit é a mesma ... faça como você faz nas plataformas"): kit sem foto própria (só a do fornecedor/Bling
  // ou nenhuma) usa as fotos dos produtos dele: kit de 1 produto = as fotos do produto; combo = as 3 primeiras de cada produto.
  // Se um dia o dono criar no Canva um design com o SKU do kit, a Vivi grava as fotos próprias e elas passam a valer.
  const soFornecedor = (fs) => !fs.length || fs.every((u) => /\/bling-/.test(String(u)));
  function fotosDoKit(itens) {
    const por = itens.map((i) => lista(i.images).filter((u) => typeof u === 'string' && u && !/\/bling-/.test(u)));
    if (por.some((f) => !f.length)) return [];
    return (itens.length === 1 ? por[0] : por.flatMap((f) => f.slice(0, 3))).slice(0, 15);
  }
  async function refazerFotosKit(comboId) {
    const [k] = await q('SELECT images FROM products WHERE id=? LIMIT 1', [comboId]);
    if (!k || !soFornecedor(lista(k.images))) return false;
    const itens = await q(`SELECT p.images FROM product_combos pc JOIN products p ON p.id = pc.child_product_id
      WHERE pc.combo_product_id = ? AND COALESCE(pc.component_type, 'fixed') = 'fixed' ORDER BY pc.created_at, p.name`, [comboId]);
    const fs = fotosDoKit(itens);
    if (!fs.length) return false;
    await pool.query('UPDATE products SET images=?, image_url=? WHERE id=?', [JSON.stringify(fs), fs[0], comboId]);
    return true;
  }
  async function refazerDescricaoKit(comboId) {
    try { await refazerFotosKit(comboId); } catch (e) { logger.error?.(`[${MARK}] fotos do kit ${comboId}: ${e?.message || e}`); }
    const itens = (await q(`SELECT pc.quantity, p.name, p.description, pp.description AS desc_pai FROM product_combos pc JOIN products p ON p.id = pc.child_product_id
      LEFT JOIN products pp ON pp.id = p.parent_id WHERE pc.combo_product_id = ? AND COALESCE(pc.component_type, 'fixed') = 'fixed' ORDER BY pc.created_at, p.name`, [comboId])).map((i) => (descricaoCurta(i.description) && !descricaoCurta(i.desc_pai) ? { ...i, description: i.desc_pai } : i));
    const html = montarDescricaoComposta(itens);
    if (!html) return false;
    const [k] = await q('SELECT description FROM products WHERE id=? LIMIT 1', [comboId]);
    if (!k || String(k.description || '') === html) return false;
    await pool.query('UPDATE products SET description=? WHERE id=?', [html, comboId]);
    return true;
  }
  /** Kits/combos que contêm o produto (ou todos, com { todos: true }). Devolve quantos mudaram. */
  async function refazerKits(b = {}) {
    const ids = b.todos ? (await q(`SELECT DISTINCT combo_product_id id FROM product_combos`)).map((r) => r.id)
      : (await q('SELECT DISTINCT combo_product_id id FROM product_combos WHERE child_product_id=?', [txt(b.productId, 36)])).map((r) => r.id);
    let mudou = 0;
    for (const id of ids) { try { if (await refazerDescricaoKit(String(id))) mudou++; } catch (e) { logger.error?.(`[${MARK}] kit ${id}: ${e?.message || e}`); } }
    return { kits: ids.length, mudou };
  }
  // fila-marketplaces-v1 (dono 16/12: "um popup para eu ver como anda essa fila de postagem em tempo real nos marketplaces")
  async function filaMarketplaces() {
    // fila-ocultar-v1 (dono 17/12/2026: a fila seguia mostrando os erros do KP-BT9V da lista "não postar"): o painel esconde esses SKUs
    let ocultar = [];
    try { ocultar = (await naoPostarLista()).itens.map((x) => x.sku).filter(Boolean); } catch {}
    const qs = ocultar.length ? `?ocultar=${encodeURIComponent(ocultar.slice(0, 500).join(','))}` : '';
    const r = await fetchFn(`${PAINEL()}/api/agente/fila-marketplaces${qs}`, { headers: { 'x-agent-key': String(process.env.MDV_MONITOR_KEY || '') }, signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(`painel: ${d?.erro || r.status}`, 502);
    return nomearFora(d);
  }
  // fila-botoes-v1 (dono 25/12: "coloque esses para virar botões que levam a eles"): o painel só tem o id do que está fora; aqui entram SKU e nome.
  // O que já está na lista "não postar" ou saiu do cadastro não conta como fora.
  async function nomearFora(d) {
    // erro de produto que foi para a lista "não postar" não é mais erro: ele não volta para a fila.
    const npSku = new Set((await q('SELECT sku FROM marketplace_nao_postar WHERE liberado = 0').catch(() => [])).map((x) => String(x.sku || '').trim().toUpperCase()).filter(Boolean));
    for (const p of d?.plataformas || []) {
      if (!Array.isArray(p.erros)) continue;
      const fica = p.erros.filter((x) => !npSku.has(String(x.sku || '').trim().toUpperCase()));
      if (p.totais?.erros) p.totais.erros = Math.max(0, p.totais.erros - (p.erros.length - fica.length));
      p.erros = fica;
    }
    const ids = [...new Set((d?.plataformas || []).flatMap((p) => (p.foraLista || []).map((x) => String(x.productId))))].slice(0, 900);
    if (!ids.length) return d;
    const nomes = new Map((await q("SELECT id, sku, name FROM products WHERE id IN (?) AND status = 'active'", [ids])).map((x) => [String(x.id), x]));
    const np = new Set((await q('SELECT product_id FROM marketplace_nao_postar WHERE liberado = 0').catch(() => [])).map((x) => String(x.product_id)));
    for (const p of d.plataformas) {
      if (!Array.isArray(p.foraLista)) continue;
      p.foraLista = p.foraLista.filter((x) => nomes.has(String(x.productId)) && !np.has(String(x.productId)))
        .map((x) => ({ ...x, sku: txt(nomes.get(String(x.productId)).sku, 60), nome: txt(nomes.get(String(x.productId)).name, 120) }));
      p.fora = p.foraLista.length;
    }
    return d;
  }
  // proposta-no-admin-v1 (dono 25/12: "quero que abra a notificação para corrigir"): lê e resolve a proposta #N do painel dos agentes.
  async function painelProposta(num, corpo = null) {
    const n = Number(num); if (!Number.isInteger(n) || n < 1) throw fail('Informe o número da proposta.');
    const r = await fetchFn(`${PAINEL()}/api/agente/proposta${corpo ? '' : `?num=${n}`}`, { method: corpo ? 'POST' : 'GET',
      headers: { 'x-agent-key': String(process.env.MDV_MONITOR_KEY || ''), ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
      body: corpo ? JSON.stringify({ ...corpo, num: n }) : undefined, signal: AbortSignal.timeout(corpo ? 110000 : 15000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(d?.erro || `o painel respondeu ${r.status}`, r.status === 400 ? 409 : 502);
    return d;
  }
  async function resolverProposta(b = {}) {
    if (!['valor', 'conferir', 'aprovar', 'recusar', 'nao-postar'].includes(b.acao)) throw fail('Ação inválida.');
    if (b.acao !== 'nao-postar') return painelProposta(b.num, { acao: b.acao, valor: txt(b.valor, 400), motivo: txt(b.motivo, 280) });
    const { proposta } = await painelProposta(b.num);
    if (!proposta?.produto?.id) throw fail('Essa proposta não tem produto.', 409);
    const r = await naoPostarAdd({ productId: proposta.produto.id, motivo: `dono: não enviar (#${proposta.num})`, por: b.por });
    if (proposta.status === 'pendente') await painelProposta(b.num, { acao: 'nao-anunciar', motivo: 'Dono: não enviar para as plataformas' });
    return { ok: true, proposta: null, resposta: `${r.sku} não vai mais para os marketplaces${r.kits.length ? ` (nem os kits: ${r.kits.join(', ')})` : ''}.` };
  }
  // nao-postar-v1 (dono 17/12/2026, #1014/#1017/#1020/#1024/#1027 KP-BT9V: "não vamos postar, quero que coloque na lista que não vai
  // postar nos marketplaces"): lista do dono. As equipes (ML, Shopee, TikTok, kits) leem marketplace_nao_postar no motivoExclusao.
  // Entrar na lista leva junto os kits/combos feitos com o produto. Não mexe em anúncio que já existe.
  async function ensureNaoPostar() {
    await garantirNaoPostar(q);
  }
  async function naoPostarLista() {
    await ensureNaoPostar();
    await listaNaoPostar(q); // pilha/bateria nova entra antes de listar
    return { itens: await q('SELECT product_id productId, sku, motivo, por, origem, criado_em criadoEm FROM marketplace_nao_postar WHERE liberado = 0 ORDER BY criado_em DESC') };
  }
  async function naoPostarAdd(b = {}) {
    await ensureNaoPostar();
    const chave = txt(b.productId || b.sku, 100);
    if (!chave) throw fail('Informe o productId ou o sku.');
    const [p] = await q('SELECT id, sku FROM products WHERE id = ? OR UPPER(TRIM(sku)) = UPPER(?) LIMIT 1', [chave, chave]);
    if (!p) throw fail('Produto não encontrado.', 404);
    const motivo = txt(b.motivo, 300) || 'dono: não postar nos marketplaces'; const por = txt(b.por, 120) || 'dono';
    const kits = await q("SELECT DISTINCT k.id, k.sku FROM product_combos pc JOIN products k ON k.id = pc.combo_product_id WHERE pc.child_product_id = ?", [p.id]);
    for (const x of [{ id: p.id, sku: p.sku, origem: null }, ...kits.map((k) => ({ id: k.id, sku: k.sku, origem: p.id }))]) {
      await pool.query('INSERT INTO marketplace_nao_postar (product_id, sku, motivo, por, origem) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE motivo = VALUES(motivo), por = VALUES(por), liberado = 0',
        [String(x.id), x.sku || null, x.origem ? `kit de ${p.sku}: ${motivo}`.slice(0, 300) : motivo, por, x.origem]);
    }
    return { ok: true, sku: p.sku, productId: String(p.id), kits: kits.map((k) => k.sku) };
  }
  async function naoPostarRemover(b = {}) {
    await ensureNaoPostar();
    const chave = txt(b.productId || b.sku, 100); if (!chave) throw fail('Informe o productId ou o sku.');
    const [p] = await q('SELECT id, name FROM products WHERE id = ? OR UPPER(TRIM(sku)) = UPPER(?) LIMIT 1', [chave, chave]);
    if (!p) throw fail('Produto não encontrado.', 404);
    if (ehPilhaBateria(p.name)) { // pilha/bateria: fica marcada como liberada (com os kits dela), senão a regra põe de volta
      await listaNaoPostar(q);
      const ids = [p.id, ...(await q('SELECT DISTINCT combo_product_id id FROM product_combos WHERE child_product_id = ?', [p.id])).map((x) => x.id)].map(String);
      const [u] = await pool.query('UPDATE marketplace_nao_postar SET liberado = 1 WHERE product_id IN (?) OR origem = ?', [ids, String(p.id)]);
      return { ok: true, removidos: u.affectedRows, liberado: true };
    }
    const [r] = await pool.query('DELETE FROM marketplace_nao_postar WHERE product_id = ? OR origem = ?', [String(p.id), String(p.id)]);
    return { ok: true, removidos: r.affectedRows };
  }
  function chaveAgente(req) {
    const certa = Buffer.from(String(process.env.MDV_MONITOR_KEY || ''));
    const veio = Buffer.from(String(req.headers['x-agent-key'] || ''));
    return certa.length > 0 && veio.length === certa.length && require('node:crypto').timingSafeEqual(veio, certa);
  }

  // vivi-vigia-v1 (dono: "um agente que fique pesquisando: quando o vídeo entrar no Canva, ele já faz o processo"): a cada 30 min pede
  // ao painel os designs alterados no Canva; para cada um com SKU de produto ativo, puxa fotos e vídeo (midiaCanva). Nunca trava nada.
  let vigiaDesde = Date.now() - 35 * 60 * 1000; let vigiando = false; const tentouNovo = new Map(); // canva-variacoes-v1
  async function viviVigia() {
    if (vigiando) return { pulou: true }; vigiando = true;
    const inicio = Date.now(); const feitos = [];
    try {
      const r = await fetchFn(`${PAINEL()}/api/vivi/recentes`, { headers: { 'x-agent-key': String(process.env.MDV_MONITOR_KEY || '') }, signal: AbortSignal.timeout(60000) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.erro || `painel ${r.status}`);
      // vivi-so-video-v1: só o vídeo mudou = não troca as fotos (e vice-versa); mais de 20 SKUs mudados = os outros ficam para a próxima
      const mudou = new Map();
      for (const x of (d.designs || []).filter((y) => y.sku && y.alteradoEm && Date.parse(y.alteradoEm) > vigiaDesde)
        .sort((a, c) => Date.parse(a.alteradoEm) - Date.parse(c.alteradoEm))) {
        const sku = String(x.sku).toUpperCase(); const k = mudou.get(sku) || { foto: false, video: false, em: 0 };
        k[x.video ? 'video' : 'foto'] = true; k.em = Math.max(k.em, Date.parse(x.alteradoEm)); mudou.set(sku, k);
      }
      const fila = [...mudou.entries()].sort((a, c) => a[1].em - c[1].em);
      const lote = fila.slice(0, 20);
      for (const [sku, k] of lote) {
        const [p] = await q("SELECT id FROM products WHERE UPPER(sku)=? AND status='active' LIMIT 1", [sku]);
        if (!p) continue;
        try { const m = await midiaCanva({ productId: p.id, so: k.foto && k.video ? null : k.video ? 'video' : 'fotos' }); feitos.push({ sku, fotos: m.fotos, video: m.video }); }
        catch (e) { feitos.push({ sku, erro: e.message }); }
      }
      vigiaDesde = fila.length > lote.length ? lote[lote.length - 1][1].em : inicio - 60 * 1000;
      // canva-variacoes-v1 (KA-611, 21/12: o design ficou pronto às 10:29 e o produto entrou às 16:42; a vigia só olha o que mudou na
      // última meia hora): produto cadastrado nos últimos 3 dias sem fotos do Canva (ou com variação sem foto própria) é conferido de
      // hora em hora, até 5 por rodada.
      try {
        const novos = await q(`SELECT p.id, p.sku FROM products p
          WHERE p.status = 'active' AND p.parent_id IS NULL AND COALESCE(p.is_virtual, 0) = 0 AND p.sku IS NOT NULL AND p.sku <> ''
            AND (p.created_at > NOW() - INTERVAL 3 DAY OR EXISTS (SELECT 1 FROM entrada_conferencias ec WHERE ec.product_id = p.id AND ec.criado_em > NOW() - INTERVAL 3 DAY)
              OR EXISTS (SELECT 1 FROM products f2 JOIN entrada_conferencias ec2 ON ec2.product_id = f2.id WHERE f2.parent_id = p.id AND ec2.criado_em > NOW() - INTERVAL 3 DAY))
            AND (COALESCE(JSON_LENGTH(p.images), 0) < 2
              OR EXISTS (SELECT 1 FROM products f WHERE f.parent_id = p.id AND f.status = 'active'
                AND (COALESCE(JSON_LENGTH(f.images), 0) = 0 OR f.images NOT LIKE CONCAT('%/images/products/', p.id, '/%'))))
          ORDER BY p.created_at DESC LIMIT 20`, []);
        let feitosNovos = 0;
        for (const n of novos) {
          if (feitosNovos >= 5) break;
          const sku = String(n.sku).toUpperCase();
          if (mudou.has(sku) || Date.now() - (tentouNovo.get(n.id) || 0) < 55 * 60 * 1000) continue;
          tentouNovo.set(n.id, Date.now()); feitosNovos++;
          try {
            const m = await midiaCanva({ productId: n.id, so: 'fotos' });
            // achou o design: não tenta de novo (mudança no design a vigia normal pega); sem design: tenta de novo daqui a 1 h
            if (m.fotos) tentouNovo.set(n.id, Date.now() + 3 * 24 * 60 * 60 * 1000);
            if (m.fotos || m.variacoes) feitos.push({ sku, fotos: m.fotos, variacoes: m.variacoes, duvida: m.variacoesDuvida, novo: true });
          }
          catch (e) { feitos.push({ sku, erro: e.message, novo: true }); }
        }
      } catch (e) { logger.error?.(`[${MARK}] Vivi novos: ${e?.message || e}`); }
      try { for (const x of await variacoesSemFoto()) feitos.push(x); } catch (e) { logger.error?.(`[${MARK}] fotos-sem-mistura: ${e?.message || e}`); }
      if (feitos.length) logger.info?.(`[${MARK}] Vivi: ${JSON.stringify(feitos)}`);
      return { feitos };
    } catch (e) { logger.error?.(`[${MARK}] Vivi vigia: ${e?.message || e}`); return { erro: e.message }; }
    finally { vigiando = false; }
  }
  // fotos-sem-mistura-v1 (dono, 28/12/2026: "isso está acontecendo direto"): a vigia só olhava produto dos últimos 3 dias; família antiga
  // (LE-0239) ficava sem foto por variação para sempre. Variação ativa com estoque e sem foto própria → a Vivi separa de novo.
  // Uma família por rodada; a mesma volta só depois de 7 dias (guardado em arquivo: reinício da API não repete). Design mudou = vigia normal.
  const ARQ_SEM_FOTO = process.env.MDV_VIVI_SEM_FOTO || require('node:path').join(__dirname, '..', 'data', 'vivi-variacoes-sem-foto.json');
  async function variacoesSemFoto() {
    const fs = require('node:fs');
    let ja = {}; try { ja = JSON.parse(fs.readFileSync(ARQ_SEM_FOTO, 'utf8')); } catch { ja = {}; }
    const fam = await q(`SELECT p.id, p.sku, GROUP_CONCAT(f.sku ORDER BY f.sku) AS faltam FROM products p JOIN products f ON f.parent_id = p.id
      WHERE p.status = 'active' AND p.sku IS NOT NULL AND p.sku <> '' AND f.status = 'active' AND f.stock_quantity > 0
        AND COALESCE(JSON_LENGTH(f.images), 0) = 0 GROUP BY p.id, p.sku ORDER BY p.sku`, []);
    const n = fam.find((x) => Date.now() - (Number(ja[x.id]?.em) || 0) > 7 * 24 * 60 * 60 * 1000);
    if (!n) return [];
    ja[n.id] = { sku: n.sku, em: Date.now(), faltam: n.faltam };
    fs.mkdirSync(require('node:path').dirname(ARQ_SEM_FOTO), { recursive: true }); fs.writeFileSync(ARQ_SEM_FOTO, JSON.stringify(ja, null, 1));
    try { const m = await midiaCanva({ productId: n.id, so: 'fotos' }); return [{ sku: n.sku, semFoto: n.faltam, fotos: m.fotos, variacoes: m.variacoes, aindaSem: m.variacoesSemFoto, duvida: m.variacoesDuvida }]; }
    catch (e) { return [{ sku: n.sku, semFoto: n.faltam, erro: e.message }]; }
  }
  // entrada-cor-auto-v1: cor nova de família que já está no MdV entra sozinha (services/entradaCorAuto.cjs)
  const corAuto = require('./entradaCorAuto.cjs').createEntradaCorAuto({ pool, bling, chamar, buscar, concluir, gravarCusto, fetchFn, local: LOCAL, logger });
  // custo-medio-auto-v1: entrada lançada direto no Bling atualiza o custo médio do MdV (services/custoMedioAuto.cjs)
  const custoMedio = require('./custoMedioAuto.cjs').createCustoMedioAuto({ pool, manualCost, logger, lerLancamentos: (id) => compraTela.lancamentos(id),
    taxaFreteDe: async (sku, compraCents) => (await lotes()).find((l) => Math.abs((precoSiteDoLote(l, sku) || 0) - compraCents) <= 2)?.taxaFrete || 0, // só o lote em que o item custou o mesmo
    avisar: (grupo, linhas) => fetchFn(`${LOCAL()}/agent/monitor/alert`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-agent-key': String(process.env.MDV_MONITOR_KEY || '') }, body: JSON.stringify({ grupo, text: linhas.join('\n') }) }).catch(() => {}) });
  function register(fastify, { requireAdminBearerToken, getAuth } = {}) {
    corAuto.start(); custoMedio.start();
    if (!process.env.MDV_TESTE && !register.descricoes) { // descricao-auto-v1: kit que nasce é montado sozinho em até 15 min
      const cuidar = () => auto.montarKits().catch((e) => logger.error?.(`[descricao-auto-v1] ${e?.message || e}`));
      register.descricoes = setInterval(cuidar, 15 * 60 * 1000); register.descricoes.unref?.(); setTimeout(cuidar, 90 * 1000).unref?.();
    }
    if (!process.env.MDV_TESTE && !register.vigia) { register.vigia = setInterval(() => { viviVigia().catch(() => {}); }, 30 * 60 * 1000); register.vigia.unref?.(); }
    appRef = fastify; // video-plataformas-v1
    // pendencias-cadastro-v1: página de pendências (mesmo cliente do Bling, custo manual e envio de arquivo daqui)
    if (requireAdminBearerToken) require('./pendenciasCadastro.cjs').createPendencias({ pool, bling, manualCost, enviarArquivo, logger, fetchFn,
      avisar: (grupo, linhas) => fetchFn(`${LOCAL()}/agent/monitor/alert`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-agent-key': String(process.env.MDV_MONITOR_KEY || '') }, body: JSON.stringify({ grupo, text: linhas.join('\n') }) }).catch(() => {}) }).register(fastify, { requireAdminBearerToken });
    const opts = requireAdminBearerToken ? { preHandler: requireAdminBearerToken } : {};
    const quem = async (req) => { try { const a = getAuth ? await getAuth(req) : null; return a?.customerId ? `admin ${a.customerId}` : 'admin'; } catch { return 'admin'; } };
    const responder = (fn) => async (req, reply) => {
      try { reply.header('Cache-Control', 'no-store'); return await fn(req); }
      catch (e) { const st = e?.statusCode || 500; if (st >= 500) logger.error?.(`[${MARK}] ${e?.message || e}`); return reply.code(st).send({ error: st >= 500 && !e?.statusCode ? 'Falha na conferência.' : e.message }); }
    };
    fastify.post('/admin/entrada/conferencia/buscar', opts, responder((req) => buscar(req.body || {})));
    fastify.post('/admin/entrada/conferencia/concluir', opts, responder(async (req) => concluir(req.body || {}, await quem(req))));
    fastify.post('/admin/entrada/conferencia/custo', opts, responder((req) => gravarCusto(req.body || {})));
    fastify.post('/admin/entrada/conferencia/reposicao/previa', opts, responder((req) => reposicaoPrevia(req.body || {})));
    fastify.post('/admin/entrada/conferencia/reposicao', opts, responder(async (req) => reposicao(req.body || {}, await quem(req))));
    fastify.post('/admin/entrada/conferencia/categoria-bling', opts, responder((req) => criarCategoriaBling(req.body || {})));
    fastify.get('/admin/entrada/conferencia/lotes', opts, responder(async () => ({ lotes: await lotes() })));
    fastify.get('/admin/entrada/conferencia/fora-do-mdv', opts, responder(() => foraDoMdv())); // entrada-bling-ativo-v1
    fastify.get('/admin/marketplaces/fila', opts, responder(() => filaMarketplaces())); // fila-marketplaces-v1
    fastify.get('/admin/marketplaces/proposta', opts, responder((req) => painelProposta(req.query?.num))); // proposta-no-admin-v1
    fastify.post('/admin/marketplaces/proposta', opts, responder(async (req) => resolverProposta({ ...(req.body || {}), por: await quem(req) })));
    fastify.get('/admin/marketplaces/nao-postar', opts, responder(() => naoPostarLista())); // nao-postar-v1
    fastify.post('/admin/marketplaces/nao-postar', opts, responder(async (req) => naoPostarAdd({ ...(req.body || {}), por: await quem(req) })));
    fastify.post('/admin/marketplaces/nao-postar/remover', opts, responder((req) => naoPostarRemover(req.body || {})));
    fastify.post('/admin/entrada/conferencia/lotes', opts, responder(async (req) => ({ lote: await criarLote(req.body || {}) })));
    fastify.post('/admin/entrada/conferencia/midia', opts, responder((req) => midiaCanva(req.body || {})));
    fastify.post('/admin/produtos/canva', opts, responder((req) => atualizarCanva(req.body || {}))); // card-canva-v1
    fastify.get('/admin/produtos/canva', opts, responder(async (req) => situacaoCanva(req.query || {})));
    fastify.post('/admin/produtos/status', opts, responder((req) => statusProdutos(req.body || {})));
    fastify.post('/admin/produtos/lojas', opts, responder((req) => lojas(req.body || {})));
    fastify.post('/admin/produtos/videos', opts, responder((req) => videosPlataformas(req.body || {}))); // video-plataformas-v1
    fastify.post('/admin/produtos/videos/enviar', opts, responder((req) => enviarVideoPlataforma(req.body || {}))); // tiktok-video-v1
    fastify.post('/admin/produtos/acao', opts, responder(async (req) => acaoProduto(req.body || {}, await quem(req))));
    fastify.post('/admin/produtos/kits/descricoes', opts, responder((req) => refazerKits(req.body || {})));
    fastify.get('/admin/entrada/etiquetas-cor-nova', opts, responder(() => corAuto.etiquetas())); // entrada-cor-auto-v1
    fastify.post('/admin/entrada/etiquetas-cor-nova', opts, responder((req) => corAuto.etiquetasFeitas(req.body || {})));
    fastify.get('/admin/entrada/rolo', opts, responder((req) => rolo(req.query || {})));
    fastify.post('/admin/entrada/rolo', opts, responder(async (req) => trocarRolo(req.body || {}, await quem(req))));
    const agente = (fn) => responder(async (req) => { if (!chaveAgente(req)) throw fail('chave inválida', 401); return fn(req); });
    fastify.get('/agent/monitor/entrada/descricoes', agente(async (req) => {
      const itens = await descricoesPendentes(req.query || {});
      const n = inteiro((req.query || {}).auto); if (!(n > 0)) return { itens };
      const a = await auto.pendentes(Math.max(0, n - itens.length)); // descricao-auto-v1: a Entrada vem primeiro, a fila completa a rodada
      return { itens: [...itens, ...a.itens], filaAuto: a.fila };
    }));
    fastify.get('/agent/monitor/entrada/cor-auto', agente((req) => corAuto.rodar({ simular: true, sku: (req.query || {}).sku || '' }))); // entrada-cor-auto-v1
    fastify.post('/agent/monitor/entrada/cor-auto', agente((req) => corAuto.rodar({ sku: (req.body || {}).sku || '', compraCents: (req.body || {}).compraCents, simular: (req.body || {}).simular === true })));
    fastify.post('/agent/monitor/descricoes/kits', agente(() => auto.montarKits())); // descricao-auto-v1
    fastify.post('/agent/monitor/entrada/descricao', agente((req) => gravarDescricao(req.body || {})));
    fastify.post('/agent/monitor/seo/notas', agente((req) => gravarNotasSeo(req.body || {}))); // seo-nota-v1
    fastify.get('/agent/monitor/video/pendentes', agente((req) => videosPendentes(req.query || {}))); // vivi-video-economico-v1
    fastify.get('/agent/monitor/entrada/buscar', agente((req) => buscar(req.query || {}))); // entrada-ean-v1: a mesma busca para os agentes
    fastify.post('/agent/monitor/video/produto', agente((req) => gravarVideoEconomico(req.body || {}))); // vivi-video-economico-v1
    // vivi-canva-antes-v1 (dono 16/12: "antes de gerar o vídeo, veja se no Canva tem, pois estou fazendo manualmente todos")
    fastify.get('/agent/monitor/nao-postar', agente(() => naoPostarLista())); // nao-postar-v1
    fastify.post('/agent/monitor/nao-postar', agente((req) => naoPostarAdd(req.body || {})));
    fastify.post('/agent/monitor/nao-postar/remover', agente((req) => naoPostarRemover(req.body || {})));
    fastify.post('/agent/monitor/video/canva', agente((req) => midiaCanva({ productId: (req.body || {}).productId, so: 'video' })));
  }

  return { resolverProposta, painelProposta, naoPostarAdd, naoPostarLista, naoPostarRemover, filaMarketplaces, foraDoMdv, buscar, concluir, gravarCusto, lotes, criarLote, reposicaoPrevia, reposicao, criarCategoriaBling, descricoesPendentes, gravarDescricao, rolo, trocarRolo, variacoesSemFoto, midiaCanva, atualizarCanva, situacaoCanva, statusProdutos, lojas, acaoProduto, passosDoProduto, videosPlataformas, enviarVideoPlataforma, montarDescricaoComposta, refazerKits, fotosDoKit, viviVigia, register };
}

// vivi-video-economico-v1: até 3 vantagens da descrição (lista depois de "Vantagens"/"Destaques"; senão as 3 primeiras da lista). Pura.
function destaquesDe(html) {
  const h = String(html || '');
  const limpar = (x) => x.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().replace(/[.;:]$/, '');
  const i = h.search(/<h\d[^>]*>\s*(vantagens|destaques|principais caracter[ií]sticas)/i);
  const trecho = i >= 0 ? h.slice(i) : h;
  const ul = (trecho.match(/<ul[^>]*>([\s\S]*?)<\/ul>/i) || [])[1] || '';
  return [...ul.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => limpar(m[1])).filter((x) => x.length >= 4 && x.length <= 48 && !/garantia|https?:|whats/i.test(x) && !/^(marca|modelo|descri[cç][aã]o|c[oó]digo|sku|ean|gtin|fabricante|refer[eê]ncia)\s*:/i.test(x)).slice(0, 3);
}
// seo-nota-v1: nome de cada problema da auditoria no card (uma ideia por linha). Puro.
const SEO_PROBLEMA = { status: 'a página não abre', noindex: 'escondida do Google (noindex)', 'produto-sem-dados': 'sem os dados de preço e estoque para o Google',
  canonical: 'link canônico faltando', 'titulo-cor': 'título com "Cor:"', 'titulo-repetido': 'título igual ao de outra página', 'titulo-longo': 'título com mais de 70 letras',
  'titulo-curto': 'título com menos de 30 letras', 'sem-h1': 'sem título principal (H1)', 'descricao-repetida': 'descrição igual à de outra página',
  'descricao-curta': 'descrição do Google com menos de 70 letras', 'descricao-longa': 'descrição do Google com mais de 160 letras', 'img-sem-alt': 'foto sem texto alternativo' };
function passoSeo(seo, ativo = true) {
  if (!ativo) return null;
  if (!seo) return null; // página fora do sitemap (sem nota) não muda a cor do card
  const probs = (seo.problemas || []).map((x) => SEO_PROBLEMA[x] || x);
  if (seo.nota >= 85) return { id: 'seo', texto: 'SEO (Google)', estado: 'ok', nota: seo.nota, det: `nota ${seo.nota}${probs.length ? ` · ${probs.join('; ')}` : ''}` };
  return { id: 'seo', texto: 'SEO (Google)', estado: 'fazendo', nota: seo.nota, det: `nota ${seo.nota}: a Rafa do SEO reescreve título e descrição`, log: probs.join('\n') };
}
/** Produtos com a descrição da Entrada ainda por fazer (até 1 dia): os candidatos do ML e da Shopee esperam a Débora. */
const SQL_DESCRICAO_PENDENTE = `NOT EXISTS (SELECT 1 FROM entrada_conferencias ec WHERE ec.product_id = p.id AND ec.descricao_mdv_em IS NULL AND ec.criado_em > NOW() - INTERVAL 1 DAY)`;
module.exports = { MARK, SQL_DESCRICAO_PENDENTE, passoSeo, destaquesDe, SEO_PROBLEMA, createEntradaConferencia, precoSiteDoLote, custoCents, custoMedioCents, taxaFrete, gtinValido, sugerirCategoria, tokens, origemDe, nfsDe, IMPOSTO };
