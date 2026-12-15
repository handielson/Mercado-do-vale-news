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
// Regras: nunca mexe em produto ATIVO no Bling nem em EAN que já existe; EAN repetido bloqueia; variação fica para a v2.
const crypto = require('node:crypto');
const { midiaPreservada } = require('./blingMidia.cjs');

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

function createEntradaConferencia({ pool, bling, manualCost, logger = console, pausaMs = 400 } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error(`${MARK}: falta pool`);
  if (!bling || typeof bling.get !== 'function' || typeof bling.put !== 'function') throw new Error(`${MARK}: falta o cliente do Bling`);
  const q = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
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
      product_id CHAR(36) NULL, preco_site_cents INT NOT NULL, taxa_frete DECIMAL(10,6) NOT NULL DEFAULT 0, custo_cents INT NOT NULL,
      preco_venda_cents INT NOT NULL, peso_kg DECIMAL(10,4) NOT NULL, ean VARCHAR(20) NULL, lote_id CHAR(36) NULL, por VARCHAR(120) NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, custo_gravado_em DATETIME NULL, KEY idx_sku (sku)) DEFAULT CHARSET=utf8mb4`);
  })().catch((e) => { pronto = null; throw e; }));

  async function lotes() {
    await ensure();
    const rows = await q('SELECT id,nome,frete_cents,valor_cents,nfs,criado_em FROM entrada_lotes ORDER BY criado_em DESC LIMIT 50');
    return rows.map((r) => { let nfs = r.nfs; if (typeof nfs === 'string') { try { nfs = JSON.parse(nfs); } catch { nfs = []; } }
      return { id: r.id, nome: r.nome, freteCents: Number(r.frete_cents), valorCents: Number(r.valor_cents), nfs: Array.isArray(nfs) ? nfs.map(String) : [], taxaFrete: taxaFrete(r) }; });
  }
  async function criarLote(b = {}) {
    const nome = txt(b.nome, 120); const frete = inteiro(b.freteCents); const valor = inteiro(b.valorCents);
    if (!nome) throw fail('Dê um nome ao lote.');
    if (!(frete >= 0) || !(valor > 0)) throw fail('Informe o frete e o valor total dos produtos do lote.');
    const nfs = (Array.isArray(b.nfs) ? b.nfs : []).map((x) => String(x).replace(/\D/g, '')).filter(Boolean).slice(0, 20);
    await ensure();
    const id = crypto.randomUUID();
    await pool.query('INSERT INTO entrada_lotes (id,nome,frete_cents,valor_cents,nfs) VALUES (?,?,?,?,?)', [id, nome, frete, valor, JSON.stringify(nfs)]);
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
  async function saldoBling(id) {
    const r = await chamar(() => bling.get(`estoques/saldos?idsProdutos[]=${id}`));
    return ok(r) ? Number(r.json?.data?.[0]?.saldoFisicoTotal ?? 0) || 0 : null;
  }

  async function buscar(b = {}) {
    const codigo = txt(b.codigo, 60);
    if (!codigo) throw fail('Bipe ou digite o código.');
    const mdv = await q('SELECT id,sku,name FROM products WHERE UPPER(TRIM(sku))=UPPER(?) OR TRIM(ean)=? LIMIT 1', [codigo, codigo]);
    if (mdv[0]) return { existe: 'mdv', produto: { id: mdv[0].id, sku: mdv[0].sku, nome: mdv[0].name } };
    const d = (await produtoBling(codigo)) || (codigo !== codigo.toUpperCase() ? await produtoBling(codigo.toUpperCase()) : null);
    if (!d) return { existe: 'nenhum' };
    const origem = origemDe(d.observacoes);
    const nfs = nfsDe(origem);
    const lote = (await lotes()).find((l) => l.nfs.some((n) => nfs.includes(n))) || null;
    const [prods, catsRows] = await Promise.all([
      q("SELECT name,category_id FROM products WHERE status='active' AND category_id IS NOT NULL LIMIT 6000"),
      q('SELECT id,name,parent_id FROM categories'),
    ]);
    const cats = new Map(catsRows.map((c) => [c.id, c]));
    const imgs = d.midia?.imagens || {};
    const foto = [...(imgs.internas || []), ...(imgs.imagensURL || []), ...(imgs.externas || [])].map((x) => (typeof x === 'string' ? x : x?.link)).find(Boolean) || null;
    return {
      existe: 'bling',
      produto: {
        blingId: d.id, sku: d.codigo, nome: d.nome, marca: txt(d.marca, 60) || null, ncm: d.tributacao?.ncm || null, foto,
        situacao: d.situacao, preCadastro: /aguardando confer[eê]ncia/i.test(String(d.observacoes || '')), origem,
        formato: d.formato, variacoes: (d.variacoes || []).map((v) => ({ blingId: v.id, sku: v.codigo, nome: v.nome })),
        precoVendaCents: Math.round(Number(d.preco || 0) * 100) || null, pesoKg: Number(d.pesoBruto) || null, ean: d.gtin || null,
        estoqueBling: await saldoBling(d.id),
      },
      lote,
      categoria: { sugerida: sugerirCategoria(d.nome, prods, cats), blingId: d.categoria?.id || null },
    };
  }

  async function concluir(b = {}, por = '') {
    const blingId = inteiro(b.blingId);
    const precoSite = inteiro(b.precoSiteCents); const precoVenda = inteiro(b.precoVendaCents);
    const pesoKg = Number(b.pesoKg); const semEan = b.semEan === true; const ean = semEan ? '' : String(b.ean || '').trim();
    if (!(blingId > 0)) throw fail('Produto do Bling inválido.');
    if (!(precoSite > 0)) throw fail('Informe o preço do site (pedido do fornecedor).');
    if (!(precoVenda > 0)) throw fail('Informe o preço de venda.');
    if (!(pesoKg > 0 && pesoKg < 100)) throw fail('Informe o peso (com embalagem).');
    if (!semEan && !gtinValido(ean)) throw fail('EAN inválido: confira o código da caixa ou marque "sem EAN".');
    await ensure();
    const r0 = await chamar(() => bling.get(`produtos/${blingId}`));
    if (!ok(r0) || !r0.json?.data) throw fail(`Bling: ${erroBling(r0)}`, 502);
    const d = r0.json.data;
    if (d.situacao !== 'I') throw fail('Este produto já está ativo no Bling: use a reposição.', 409);
    if (d.formato === 'V') throw fail('Produto com variação: a conferência por aqui chega na próxima versão.', 409);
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
    const payload = { ...d, preco: precoVenda / 100, pesoBruto: pesoKg, pesoLiquido: pesoKg, gtin: ean, situacao: 'A', observacoes: obs, midia: midiaPreservada(d) };
    delete payload.estoque;
    const r = await chamar(() => bling.put(`produtos/${blingId}`, payload));
    if (!ok(r)) throw fail(`Bling não aceitou: ${erroBling(r)}`, 502);
    await pool.query(`INSERT INTO entrada_conferencias (sku,bling_id,preco_site_cents,taxa_frete,custo_cents,preco_venda_cents,peso_kg,ean,lote_id,por)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, [sku, String(blingId), precoSite, taxa, custo, precoVenda, pesoKg, ean || null, lote?.id || null, txt(por, 120) || null]);
    logger.info?.(`[${MARK}] ${sku} conferido e ativado no Bling (custo ${custo})`);
    return { ok: true, sku, blingId, custoCents: custo, taxaFrete: taxa, estoqueBling: await saldoBling(blingId) };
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
    return { ok: true, custoCents: Number(c.custo_cents), resultado: r || null };
  }

  function register(fastify, { requireAdminBearerToken, getAuth } = {}) {
    const opts = requireAdminBearerToken ? { preHandler: requireAdminBearerToken } : {};
    const quem = async (req) => { try { const a = getAuth ? await getAuth(req) : null; return a?.customerId ? `admin ${a.customerId}` : 'admin'; } catch { return 'admin'; } };
    const responder = (fn) => async (req, reply) => {
      try { reply.header('Cache-Control', 'no-store'); return await fn(req); }
      catch (e) { const st = e?.statusCode || 500; if (st >= 500) logger.error?.(`[${MARK}] ${e?.message || e}`); return reply.code(st).send({ error: st >= 500 && !e?.statusCode ? 'Falha na conferência.' : e.message }); }
    };
    fastify.post('/admin/entrada/conferencia/buscar', opts, responder((req) => buscar(req.body || {})));
    fastify.post('/admin/entrada/conferencia/concluir', opts, responder(async (req) => concluir(req.body || {}, await quem(req))));
    fastify.post('/admin/entrada/conferencia/custo', opts, responder((req) => gravarCusto(req.body || {})));
    fastify.get('/admin/entrada/conferencia/lotes', opts, responder(async () => ({ lotes: await lotes() })));
    fastify.post('/admin/entrada/conferencia/lotes', opts, responder(async (req) => ({ lote: await criarLote(req.body || {}) })));
  }

  return { buscar, concluir, gravarCusto, lotes, criarLote, register };
}

module.exports = { MARK, createEntradaConferencia, custoCents, taxaFrete, gtinValido, sugerirCategoria, tokens, origemDe, nfsDe, IMPOSTO };
