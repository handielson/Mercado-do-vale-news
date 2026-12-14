'use strict';
// pre-cadastro-v1 (13/12/2026, dono: "Cadastrar novos produtos no bling, mais só podemos colocar no MDV e nas demais plataformas, quando
// terminarmos o cadastro completo, pq a quantidade, valor, peso, codigo de barras e outras informações so teremos quando os produtos
// chegarem para conferir" / NF 1525: "pode"): produto novo de nota de compra entra no BLING como INATIVO ("aguardando conferência"),
// sem estoque, sem preço, com NCM, marca, unidade e a foto do fornecedor. Inativo = o MdV não publica e os agentes não anunciam.
// Na conferência o dono completa (quantidade pela nota, peso, código de barras, preço) e ativa.
// Rota (chave do monitor):
//   POST /agent/monitor/produtos/pre-cadastro {modo: 'validar'|'criar', origem: 'NF 1525', itens: [...], referenciaSku?}
//   {modo: 'foto', fotos: [{sku, imagem}]}: 1 foto em produto INATIVO e SEM foto (conserto do pré-cadastro); ativo nunca é tocado.
//   Foto: midia.imagens.imagensURL (esta conta guarda as imagens no Bling; link em 'externas' é ignorado por ela).
//   item simples:  {sku, nome, marca, ncm, unidade?, imagem?}
//   item família:  {sku, nome, marca, ncm, unidade?, imagem?, atributo: 'Conector', variacoes: [{sku, valor, imagem?}]}
//   'validar' não grava nada: devolve os payloads, os SKUs que já existem (MdV e Bling) e, com referenciaSku, a forma de um produto
//   que já existe no Bling (para conferir os campos). 'criar' = POST /produtos no Bling, um por vez; SKU que já existe é pulado.
// Nunca apaga nem altera produto que já existe.
const MARK = 'pre-cadastro-v1'; // v4 (13/12): modos 'ler' e 'descricao' (Débora no Bling)
const { midiaPreservada } = require('./blingMidia.cjs'); // bling-midia-v1
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const txt = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const digitos = (v) => String(v || '').replace(/\D/g, '');
const fmtNcm = (v) => { const d = digitos(v); return `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}`; };
const urlOk = (u) => /^https:\/\/[^\s"'<>]+$/i.test(String(u || ''));

/** Payload do POST /produtos (API v3). Puro (testado). */
function payloadProduto(it, { origem = '' } = {}) {
  const sku = txt(it.sku, 60); const nome = txt(it.nome, 120);
  if (!sku || !nome) throw fail(`item sem SKU ou nome (${sku || nome || '?'})`);
  if (digitos(it.ncm).length !== 8) throw fail(`${sku}: NCM precisa de 8 dígitos`);
  const obs = `Aguardando conferência${origem ? ` (${txt(origem, 60)})` : ''}: completar quantidade, peso, código de barras e preço na chegada.`;
  const base = { nome, codigo: sku, tipo: 'P', situacao: 'I', unidade: txt(it.unidade || 'UN', 6), preco: 0, condicao: 0,
    marca: txt(it.marca, 60), observacoes: obs, tributacao: { origem: 0, ncm: fmtNcm(it.ncm) } };
  const img = (u) => (urlOk(u) ? { midia: { imagens: { imagensURL: [{ link: u }] } } } : {});
  const vars = Array.isArray(it.variacoes) ? it.variacoes : [];
  if (!vars.length) return { ...base, formato: 'S', ...img(it.imagem) };
  const atributo = txt(it.atributo || 'Modelo', 30);
  return { ...base, formato: 'V', ...img(it.imagem),
    variacoes: vars.map((v, i) => {
      const vs = txt(v.sku, 60); const valor = txt(v.valor, 40);
      if (!vs || !valor) throw fail(`${sku}: variação sem SKU ou valor`);
      return { nome: `${nome} ${atributo}:${valor}`, codigo: vs, tipo: 'P', situacao: 'I', formato: 'S', unidade: base.unidade, preco: 0, condicao: 0,
        marca: base.marca, tributacao: base.tributacao, ...img(v.imagem || it.imagem), variacao: { nome: `${atributo}:${valor}`, ordem: i + 1, produtoPai: { cloneInfo: false } } };
    }) };
}
const skusDo = (p) => [p.codigo, ...(p.variacoes || []).map((v) => v.codigo)];

function createPreCadastro({ pool, bling, logger = console, pausaMs = 1200 } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error(`${MARK}: falta pool`);
  const q = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
  const okBling = (r) => r && r.status >= 200 && r.status < 300;
  const espera = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
  // o Bling limita ~3 chamadas/s: espera entre chamadas e tenta de novo (até 4x) quando ele responde "limite de requisições" (429)
  const limite = (r) => r?.status === 429 || /limite de requisi/i.test(JSON.stringify(r?.json || ''));
  const chamar = async (fn) => { let r; for (let t = 0; t < 4; t++) { await espera(t ? pausaMs * 2 * t : Math.min(pausaMs, 400)); r = await fn(); if (!limite(r)) return r; } return r; };
  const erroBling = (r) => { const e = r?.json?.error || {}; return txt([e.description || e.message || `Bling respondeu ${r?.status}`, ...(Array.isArray(e.fields) ? e.fields.map((f) => `${f?.element || ''} ${f?.msg || ''}`.trim()) : [])].filter(Boolean).join(' · '), 400); };

  async function existeNoMdv(skus) {
    if (!skus.length) return [];
    const rows = await q(`SELECT sku FROM products WHERE UPPER(TRIM(sku)) IN (${skus.map(() => 'UPPER(?)').join(',')})`, skus);
    return rows.map((r) => r.sku);
  }
  // criterio=5 (todos): sem ele o Bling só devolve os ativos e o pré-cadastro (inativo) passaria como inexistente
  async function existeNoBling(sku) {
    const r = await chamar(() => bling.get(`produtos?codigos[]=${encodeURIComponent(sku)}&criterio=5&limite=5`));
    if (!okBling(r)) throw fail(`Bling: ${erroBling(r)}`, 502);
    return (r.json?.data || []).some((p) => String(p.codigo || '').trim().toUpperCase() === sku.toUpperCase());
  }
  /** id no Bling pelo SKU (inclui inativos). */
  async function idNoBling(sku) {
    const r = await chamar(() => bling.get(`produtos?codigos[]=${encodeURIComponent(sku)}&criterio=5&limite=5`));
    if (!okBling(r)) throw fail(`Bling: ${erroBling(r)}`, 502);
    const p = (r.json?.data || []).find((x) => String(x.codigo || '').trim().toUpperCase() === sku.toUpperCase());
    return p ? p.id : null;
  }
  /** modo 'foto': põe 1 foto (imagensURL: o Bling baixa e guarda) só em produto INATIVO e SEM foto. Nunca mexe em ativo. */
  async function foto(body = {}) {
    if (typeof bling.put !== 'function') throw fail('Bling indisponível nesta API.', 503);
    const lista = (Array.isArray(body.fotos) ? body.fotos : []).slice(0, 60);
    const feitos = []; const pulados = []; const erros = [];
    for (const f of lista) {
      const sku = txt(f?.sku, 60); const u = f?.imagem;
      try {
        if (!urlOk(u)) { pulados.push({ sku, motivo: 'sem link https' }); continue; }
        const id = await idNoBling(sku); if (!id) { pulados.push({ sku, motivo: 'não está no Bling' }); continue; }
        const g = await chamar(() => bling.get(`produtos/${id}`)); if (!okBling(g)) { erros.push({ sku, erro: erroBling(g) }); continue; }
        const d = g.json?.data || {};
        if (d.situacao !== 'I') { pulados.push({ sku, motivo: 'produto ativo: não mexo' }); continue; }
        const im = d.midia?.imagens || {};
        if (body.forcar !== true && [...(im.internas || []), ...(im.externas || []), ...(im.imagensURL || [])].length) { pulados.push({ sku, motivo: 'já tem foto' }); continue; } // v4: forcar = troca a foto (só inativo)
        const payload = { ...d, midia: { ...(d.midia || {}), imagens: { imagensURL: [{ link: u }] } } };
        delete payload.estoque;
        // produto com variações: o Bling exige as variações no PUT; vão como vieram do GET (sem estoque). Sem variações: só a foto deste.
        if (d.formato === 'V' && Array.isArray(d.variacoes)) payload.variacoes = d.variacoes.map((v) => { const c = { ...v, midia: midiaPreservada(v) }; delete c.estoque; return c; }); // bling-midia-v1: cada variação leva a própria foto
        else delete payload.variacoes;
        const r = await chamar(() => bling.put(`produtos/${id}`, payload));
        if (!okBling(r)) { erros.push({ sku, erro: erroBling(r) }); continue; }
        feitos.push({ sku, blingId: id });
      } catch (e) { erros.push({ sku, erro: txt(e?.message || e, 300) }); }
    }
    return { ok: true, modo: 'foto', feitos, pulados, erros };
  }
  /**
   * pre-cadastro-v3 (13/12/2026, dono: "Produção = terceiros ... Crossdocking = 1, Mínimo = 1" + Condição Novo): completa campos do cadastro
   * em produto INATIVO (o pré-cadastro): {modo: 'completar', skus: [...], campos: {tipoProducao, condicao, minimo, crossdocking}, cest?: {sku: 'xx.xxx.xx'}}.
   * Produto com variações: os campos vão no pai e em cada variação, no mesmo PUT (o Bling exige as variações). Ativo nunca é tocado.
   */
  async function completar(body = {}) {
    if (typeof bling.put !== 'function') throw fail('Bling indisponível nesta API.', 503);
    const skus = (Array.isArray(body.skus) ? body.skus : []).map((x) => txt(x, 60)).filter(Boolean).slice(0, 80);
    const c = body.campos || {};
    const cest = body.cest && typeof body.cest === 'object' ? body.cest : {};
    const aplicar = (o, sku) => {
      const x = { ...o };
      x.midia = midiaPreservada(o); // bling-midia-v1: o PUT do Bling troca as fotos; as internas voltam como imagensURL
      if (c.tipoProducao === 'T' || c.tipoProducao === 'P') x.tipoProducao = c.tipoProducao;
      if ([0, 1, 2].includes(c.condicao)) x.condicao = c.condicao;
      if (c.minimo != null || c.crossdocking != null) {
        x.estoque = { ...(o.estoque || {}) };
        delete x.estoque.saldoVirtualTotal; delete x.estoque.saldoFisicoTotal;
        if (c.minimo != null) x.estoque.minimo = Number(c.minimo);
        if (c.crossdocking != null) x.estoque.crossdocking = Number(c.crossdocking);
      } else delete x.estoque;
      const ce = cest[sku] ?? cest[o.codigo];
      if (ce !== undefined) x.tributacao = { ...(o.tributacao || {}), cest: ce ? String(ce) : '' };
      return x;
    };
    const feitos = []; const pulados = []; const erros = [];
    for (const sku of skus) {
      try {
        const id = await idNoBling(sku); if (!id) { pulados.push({ sku, motivo: 'não está no Bling' }); continue; }
        const g = await chamar(() => bling.get(`produtos/${id}`)); if (!okBling(g)) { erros.push({ sku, erro: erroBling(g) }); continue; }
        const d = g.json?.data || {};
        if (d.situacao !== 'I') { pulados.push({ sku, motivo: 'produto ativo: não mexo' }); continue; }
        const payload = aplicar(d, sku);
        if (d.formato === 'V' && Array.isArray(d.variacoes)) payload.variacoes = d.variacoes.map((v) => aplicar(v, v.codigo));
        else delete payload.variacoes;
        const r = await chamar(() => bling.put(`produtos/${id}`, payload));
        if (!okBling(r)) { erros.push({ sku, erro: erroBling(r) }); continue; }
        feitos.push({ sku, blingId: id, variacoes: (payload.variacoes || []).length });
      } catch (e) { erros.push({ sku, erro: txt(e?.message || e, 300) }); }
    }
    return { ok: true, modo: 'completar', feitos, pulados, erros };
  }
  /**
   * pre-cadastro-v4 (13/12/2026, dono: "descrição, vamos colocar o agente que já ajusta as descrições para fazer neles"): a Débora
   * escreve a descrição no Bling do pré-cadastro. Só produto INATIVO.
   *   {modo: 'ler', skus}: o que a Débora usa (nome, marca, NCM, variações, descrição atual, se é pré-cadastro).
   *   {modo: 'descricao', itens: [{sku, descricao}], forcar?}: grava a descrição (pai e variações, no mesmo PUT); com descrição já
   *   escrita só troca com forcar. As fotos voltam no PUT (bling-midia-v1).
   */
  const variacaoNome = (v) => txt(v?.variacao?.nome || v?.nome, 120);
  async function ler(body = {}) {
    const skus = (Array.isArray(body.skus) ? body.skus : []).map((x) => txt(x, 60)).filter(Boolean).slice(0, 20);
    const itens = []; const pulados = []; const erros = [];
    for (const sku of skus) {
      try {
        const id = await idNoBling(sku); if (!id) { pulados.push({ sku, motivo: 'não está no Bling' }); continue; }
        const g = await chamar(() => bling.get(`produtos/${id}`)); if (!okBling(g)) { erros.push({ sku, erro: erroBling(g) }); continue; }
        const d = g.json?.data || {};
        itens.push({ sku, blingId: id, situacao: d.situacao, preCadastro: /aguardando confer[eê]ncia/i.test(String(d.observacoes || '')),
          nome: txt(d.nome, 200), marca: txt(d.marca, 80), ncm: txt(d.tributacao?.ncm, 12), unidade: txt(d.unidade, 10), formato: d.formato,
          descricao: String(d.descricaoCurta || '').slice(0, 6000), fotos: ['internas', 'externas', 'imagensURL'].reduce((n, k) => n + ((d.midia?.imagens || {})[k] || []).length, 0), variacoes: (d.variacoes || []).map((v) => ({ sku: txt(v.codigo, 60), nome: variacaoNome(v) })).slice(0, 40) });
      } catch (e) { erros.push({ sku, erro: txt(e?.message || e, 300) }); }
    }
    return { ok: true, modo: 'ler', itens, pulados, erros };
  }
  async function descricao(body = {}) {
    if (typeof bling.put !== 'function') throw fail('Bling indisponível nesta API.', 503);
    const lista = (Array.isArray(body.itens) ? body.itens : []).slice(0, 10);
    const feitos = []; const pulados = []; const erros = [];
    for (const it of lista) {
      const sku = txt(it?.sku, 60); const texto = String(it?.descricao ?? '').replace(/\r/g, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 6000);
      try {
        if (!sku || texto.length < 30) { pulados.push({ sku, motivo: 'descrição vazia ou curta demais' }); continue; }
        const id = await idNoBling(sku); if (!id) { pulados.push({ sku, motivo: 'não está no Bling' }); continue; }
        const g = await chamar(() => bling.get(`produtos/${id}`)); if (!okBling(g)) { erros.push({ sku, erro: erroBling(g) }); continue; }
        const d = g.json?.data || {};
        if (d.situacao !== 'I') { pulados.push({ sku, motivo: 'produto ativo: não mexo' }); continue; }
        if (body.forcar !== true && String(d.descricaoCurta || '').trim()) { pulados.push({ sku, motivo: 'já tem descrição' }); continue; }
        const payload = { ...d, descricaoCurta: texto, midia: midiaPreservada(d) };
        delete payload.estoque;
        if (d.formato === 'V' && Array.isArray(d.variacoes)) payload.variacoes = d.variacoes.map((v) => { const c = { ...v, descricaoCurta: texto, midia: midiaPreservada(v) }; delete c.estoque; return c; });
        else delete payload.variacoes;
        const r = await chamar(() => bling.put(`produtos/${id}`, payload));
        if (!okBling(r)) { erros.push({ sku, erro: erroBling(r) }); continue; }
        feitos.push({ sku, blingId: id, variacoes: (payload.variacoes || []).length });
      } catch (e) { erros.push({ sku, erro: txt(e?.message || e, 300) }); }
    }
    return { ok: true, modo: 'descricao', feitos, pulados, erros };
  }
  async function forma(sku) {
    const [p] = await q('SELECT bling_id FROM products WHERE UPPER(TRIM(sku)) = UPPER(?) LIMIT 1', [txt(sku, 60)]);
    if (!p?.bling_id) return null;
    const r = await bling.get(`produtos/${p.bling_id}`);
    if (!okBling(r)) return { erro: erroBling(r) };
    const d = r.json?.data || {};
    const v0 = (d.variacoes || [])[0] || null;
    return { chaves: Object.keys(d), formato: d.formato, situacao: d.situacao, midia: d.midia ? JSON.stringify(d.midia).slice(0, 300) : null, tributacao: d.tributacao ? Object.keys(d.tributacao) : null,
      variacao: v0 ? { chaves: Object.keys(v0), variacao: v0.variacao } : null };
  }

  async function preCadastro(body = {}) {
    if (body.modo === 'foto') return foto(body);
    if (body.modo === 'completar') return completar(body);
    if (body.modo === 'ler') return ler(body); // pre-cadastro-v4
    if (body.modo === 'descricao') return descricao(body);
    const modo = body.modo === 'criar' ? 'criar' : 'validar';
    if (!bling || typeof bling.get !== 'function' || typeof bling.post !== 'function') throw fail('Bling indisponível nesta API.', 503);
    const itens = (Array.isArray(body.itens) ? body.itens : []).slice(0, 40);
    if (!itens.length) throw fail('Mande itens.');
    const payloads = itens.map((it) => payloadProduto(it, { origem: body.origem }));
    const todos = payloads.flatMap(skusDo);
    const repetidos = todos.filter((s, i) => todos.indexOf(s) !== i);
    if (repetidos.length) throw fail(`SKU repetido na lista: ${[...new Set(repetidos)].join(', ')}`);
    const noMdv = new Set((await existeNoMdv(todos)).map((s) => s.toUpperCase()));
    if (modo === 'validar') {
      const noBling = [];
      for (const s of todos) { if (await existeNoBling(s)) noBling.push(s); if (pausaMs) await new Promise((r) => setTimeout(r, Math.min(pausaMs, 400))); }
      return { ok: true, modo, total: payloads.length, skus: todos.length, jaNoMdv: [...noMdv], jaNoBling: noBling,
        referencia: body.referenciaSku ? await forma(body.referenciaSku) : null, payloads };
    }
    const feitos = []; const pulados = []; const erros = [];
    for (const [k, p] of payloads.entries()) {
      if (k && pausaMs) await new Promise((r) => setTimeout(r, pausaMs));
      const skus = skusDo(p);
      try {
        const ja = skus.filter((s) => noMdv.has(s.toUpperCase()));
        for (const s of skus) if (!ja.includes(s) && await existeNoBling(s)) ja.push(s);
        if (ja.length) { pulados.push({ sku: p.codigo, motivo: `já existe: ${ja.join(', ')}` }); continue; }
        const r = await chamar(() => bling.post('produtos', p));
        if (!okBling(r)) { erros.push({ sku: p.codigo, erro: erroBling(r) }); continue; }
        feitos.push({ sku: p.codigo, nome: p.nome, blingId: r.json?.data?.id ?? null, variacoes: (p.variacoes || []).map((v) => v.codigo) });
      } catch (e) { erros.push({ sku: p.codigo, erro: txt(e?.message || e, 300) }); }
    }
    if (feitos.length) logger.info?.(`[${MARK}] ${feitos.length} produto(s) criados inativos no Bling (${txt(body.origem, 40)})`);
    return { ok: true, modo, feitos, pulados, erros };
  }

  function register(fastify, { authorize }) {
    const rota = (fn) => async (request, reply) => {
      if (!authorize(request.headers)) return reply.code(401).send({ error: 'unauthorized' });
      try { return await fn(request.body || {}); } catch (e) { return reply.code(e.statusCode || 500).send({ error: txt(e.message, 400) }); }
    };
    fastify.post('/agent/monitor/produtos/pre-cadastro', rota(preCadastro));
  }
  return { preCadastro, register };
}

module.exports = { createPreCadastro, payloadProduto, MARK };
