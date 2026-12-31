'use strict';
// entrada-cor-auto-v1 (30/12/2026, dono: "só preciso cadastrar no Bling que roda tudo automático?" → "pode fazer"): cor nova de família que
// JÁ está no MdV pula a tela da Entrada. Com estoque e preço de compra no Bling ela é conferida, ativada e cadastrada sozinha, com o preço de
// venda das outras cores; custo = compra + 10% + frete do lote (se o pedido for achado). Depois seguem sozinhos: descrição (Débora),
// fotos (Vivi) e anúncios (services/coresNovas.cjs). Produto totalmente novo CONTINUA na conferência do dono.
// Descobre pela fila do webhook de estoque ("não está cadastrado no MdV"). Espera 15 min sem mexida no Bling antes de agir.
// Não faz sozinho (avisa 1 vez): sem preço de compra, custo mais de 5% acima das irmãs, irmãs com preços diferentes, cor repetida, EAN de outro produto.
// Desligar: MDV_ENTRADA_COR_AUTO=0. Olhar sem gravar: GET /agent/monitor/entrada/cor-auto (x-agent-key).
const crypto = require('node:crypto');
const { motivoExclusao } = require('./agentMercadoLivreDraft.cjs');
const { travaDeCusto } = require('./coresNovas.cjs');

const MARK = 'entrada-cor-auto-v1';
const CADA_MS = 10 * 60e3, ESPERA_MS = 15 * 60e3, REVER_MS = 60 * 60e3, MAX_TENTATIVAS = 3;
const txt = (v, n = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const json = (v, d) => { if (v == null) return d; if (typeof v !== 'string') return v; try { return JSON.parse(v) ?? d; } catch { return d; } };
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const reais = (c) => `R$ ${(Number(c) / 100).toFixed(2).replace('.', ',')}`;

/** Cor da variação pelo nome do Bling ("Capa X Cor:Rosa Bebê"). Só quando a cor é a ÚNICA coisa que muda. Pura. */
function corDoNome(nome) {
  const m = /\bcor\s*:\s*([^:;]+)$/i.exec(txt(nome)); if (!m || /;/.test(String(nome))) return '';
  return txt(m[1], 40);
}
/** Decide uma cor nova: {ok:true, ...} | {espera} (sem aviso) | {motivo} (avisa). Pura. */
function avaliar(v, irmas, taxa = 0) {
  const estoque = Number(v.estoqueBling) || 0; if (!(estoque > 0)) return { espera: 'sem estoque no Bling' };
  const cor = corDoNome(v.nome); if (!cor) return { motivo: 'a variação não muda só na cor: confira na Entrada' };
  const vivas = irmas.filter((x) => x.status === 'active');
  if (vivas.some((x) => semAcento(json(x.specs, {}).color) === semAcento(cor))) return { motivo: `a cor ${cor} já existe nessa família com outro SKU` };
  const precos = [...new Set(vivas.map((x) => Math.round(Number(x.price_retail) || 0)).filter((x) => x > 0))];
  if (precos.length !== 1) return { motivo: precos.length ? `as outras cores têm preços de venda diferentes (${precos.map(reais).join(', ')})` : 'as outras cores estão sem preço de venda' };
  const compra = Math.round(Number(v.precoSiteCents) || 0);
  if (!(compra > 0) && v.compraNaoLida) return { espera: 'não consegui ler o preço de compra no Bling agora' }; // compra-tela-bling-v1: não é "sem preço"
  if (!(compra > 0)) return { motivo: 'falta o preço de compra no Bling (nem no produto, nem no lançamento de estoque)', semCompra: true };
  const custo = Math.round(compra * (1.1 + (Number(taxa) || 0)));
  const trava = travaDeCusto({ price_cost: custo }, vivas); if (trava) return { motivo: trava };
  const peso = Number(v.pesoKg) > 0 && Number(v.pesoKg) < 100 ? Number(v.pesoKg) : Number(vivas.find((x) => Number(x.weight_kg) > 0)?.weight_kg) || 0;
  if (!(peso > 0)) return { motivo: 'sem peso no Bling e nas outras cores' };
  return { ok: true, cor, compra, custo, venda: precos[0], peso, estoque };
}
/** Linha do cadastro no MdV: ficha da irmã, sem o que é só dela (cor, custo, fotos, vídeo, EAN). Pura. */
function linhaNova(pai, irma, v, a, id = crypto.randomUUID()) {
  const specs = Object.fromEntries(Object.entries({ ...json(pai.specs, {}), ...json(irma.specs, {}) }).filter(([k]) => !/^_acquisition|colou?r|^cor$|imei|serial|^ean|gtin|inmetro_foto/i.test(k)));
  const dim = json(irma.dimensions, null) || json(pai.dimensions, null);
  const corIrma = semAcento(json(irma.specs, {}).color); const limpo = (t) => (t && !(corIrma && semAcento(t).includes(corIrma)) ? t : null);
  const c = (k) => (irma[k] == null || irma[k] === '' ? pai[k] ?? null : irma[k]);
  return { id, name: txt(v.nome), sku: txt(v.sku, 80), ean: v.ean || null, alternative_eans: v.ean ? [v.ean] : [], bling_id: String(v.blingId), bling_parent_id: String(pai.bling_id), parent_id: String(pai.id), is_parent: false,
    description: pai.description || irma.description || null, status: 'active', stock_quantity: a.estoque, track_inventory: true, is_gift: false,
    price_retail: a.venda, price_wholesale: c('price_wholesale') == null ? null : Math.round(Number(c('price_wholesale'))), price_reseller: c('price_reseller') == null ? null : Math.round(Number(c('price_reseller'))),
    category_id: c('category_id'), brand: c('brand'), model_id: c('model_id'), company_id: c('company_id'), slug: irma.slug && irma.slug === pai.slug ? pai.slug : null,
    images: [], specs: { ...specs, color: a.cor, weight_kg: a.peso }, dimensions: dim, weight_kg: a.peso, ncm: c('ncm'), cest: c('cest'), origin: c('origin'),
    warranty_type: c('warranty_type'), warranty_template_id: c('warranty_template_id'), offer_visibility: 'visible', shopee_strategy: 'variation',
    meta_title: limpo(c('meta_title')), meta_description: limpo(c('meta_description')) };
}

function createEntradaCorAuto({ pool, bling, chamar, buscar, concluir, gravarCusto, fetchFn = globalThis.fetch, local, logger = console, now = () => Date.now() } = {}) {
  const q = async (sql, p) => { const [r] = await pool.query(sql, p); return r || []; };
  let pronto = null, rodando = false; const donoDe = new Map(), vistos = new Map();
  const ensure = () => (pronto ||= q(`CREATE TABLE IF NOT EXISTS mdv_entrada_cor_auto (bling_id VARCHAR(30) NOT NULL PRIMARY KEY, sku VARCHAR(80) NULL, product_id VARCHAR(36) NULL, estado VARCHAR(20) NOT NULL,
    tentativas INT NOT NULL DEFAULT 0, detalhe VARCHAR(300) NULL, etiquetas INT NOT NULL DEFAULT 0, etiquetas_em DATETIME NULL, atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)
    DEFAULT CHARSET=utf8mb4`).catch((e) => { pronto = null; throw e; }));

  /** Famílias do MdV com variação nova mexida no Bling: [{pai, ultima}] */
  async function familias() {
    const fila = await q(`SELECT REGEXP_SUBSTR(last_error, '[0-9]{8,}') AS id, MAX(received_at) AS ultima FROM bling_stock_webhook_inbox
      WHERE last_error LIKE '%não está cadastrado no MdV%' AND received_at > NOW() - INTERVAL 60 DAY GROUP BY id`);
    if (!fila.length) return [];
    const tem = new Set((await q('SELECT bling_id FROM products WHERE bling_id IN (?)', [fila.map((x) => String(x.id))])).map((x) => String(x.bling_id)));
    const porPai = new Map();
    for (const x of fila) {
      const id = String(x.id || ''); if (!id || tem.has(id)) continue;
      let d = donoDe.get(id);
      if (!d || now() - d.em > 12 * 3600e3) {
        const r = await chamar(() => bling.get(`produtos/${id}`)); if (r?.status === 404) { donoDe.set(id, { pai: null, em: now() }); continue; }
        if (!(r?.status >= 200 && r.status < 300)) continue;
        d = { pai: r.json?.data?.variacao?.produtoPai?.id ? String(r.json.data.variacao.produtoPai.id) : null, em: now() }; donoDe.set(id, d);
      }
      if (!d.pai) continue;
      const ult = new Date(x.ultima).getTime(); porPai.set(d.pai, Math.max(porPai.get(d.pai) || 0, ult));
    }
    if (!porPai.size) return [];
    const pais = await q("SELECT * FROM products WHERE bling_id IN (?) AND is_parent = 1 AND status = 'active'", [[...porPai.keys()]]);
    return pais.map((pai) => ({ pai, ultima: porPai.get(String(pai.bling_id)) }));
  }
  // compraCents: preço de compra dito pelo dono para esta rodada (só vale onde o Bling não tem; sem frete de lote)
  async function olhar({ pai }, compraCents = 0) {
    const irmas = await q("SELECT * FROM products WHERE parent_id = ? AND COALESCE(is_combo, 0) = 0 ORDER BY (status = 'active') DESC, stock_quantity DESC, created_at DESC", [pai.id]);
    const viva = irmas.find((x) => x.status === 'active'); if (!viva) return { itens: [], irmas };
    const cats = await q('SELECT id, name, parent_id FROM categories');
    const fora = motivoExclusao({ ...viva, brand_name: viva.brand }, { categorias: new Map(cats.map((c) => [String(c.id), c])) });
    if (fora) return { itens: [], irmas, fora }; // celular (IMEI) e o que não é acessório: só pela Entrada
    const r = await buscar({ codigo: pai.sku });
    if (!r?.produto?.familiaNoMdv) return { itens: [], irmas };
    const taxa = Number(r.lote?.taxaFrete) || 0;
    return { irmas, viva, lote: r.lote || null, itens: (r.produto.variacoes || []).map((v0) => {
      const dita = !(Number(v0.precoSiteCents) > 0) && compraCents > 0; const v = dita ? { ...v0, precoSiteCents: compraCents } : v0;
      return { v, dita, a: avaliar(v, irmas, dita ? 0 : taxa) }; }) };
  }
  const guardar = (v, estado, extra = {}) => q(`INSERT INTO mdv_entrada_cor_auto (bling_id, sku, product_id, estado, tentativas, detalhe, etiquetas) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE sku = VALUES(sku), product_id = VALUES(product_id), estado = VALUES(estado), tentativas = VALUES(tentativas), detalhe = VALUES(detalhe), etiquetas = VALUES(etiquetas), atualizado_em = NOW()`,
  [String(v.blingId), txt(v.sku, 80), extra.productId || null, estado, extra.tentativas || 0, txt(extra.detalhe, 300) || null, extra.etiquetas || 0]);

  async function cadastrar(pai, viva, lote, v, a) {
    const [conf] = await q('SELECT id, product_id, por, criado_em FROM entrada_conferencias WHERE bling_id = ? ORDER BY id DESC LIMIT 1', [String(v.blingId)]);
    if (conf && !/autom/i.test(String(conf.por || '')) && now() - new Date(conf.criado_em).getTime() < ESPERA_MS) return { espera: 'o dono está dando entrada agora' };
    if (!(conf && !conf.product_id && /autom/i.test(String(conf.por || '')))) { // parou depois de ativar no Bling: não confere duas vezes
      await concluir({ blingId: v.blingId, precoSiteCents: a.compra, precoVendaCents: a.venda, pesoKg: a.peso, ...(v.ean ? { ean: v.ean } : { semEan: true }), loteId: lote?.id || null }, 'automático (cor nova)');
    }
    const r = await fetchFn(`${local()}/products/batch`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-sync-key': String(process.env.SYNC_SECRET || '') },
      body: JSON.stringify([linhaNova(pai, viva, v, a)]), signal: AbortSignal.timeout(60000) });
    const d = await r.json().catch(() => ({}));
    const [p] = await q('SELECT id, sku, parent_id FROM products WHERE bling_id = ? LIMIT 1', [String(v.blingId)]);
    if (!r.ok || d?.errors?.length || !p) throw new Error(`cadastro no MdV: ${txt(d?.errors?.[0]?.error || d?.error || r.status)}`);
    await gravarCusto({ sku: p.sku, productId: String(p.id) });
    return { productId: String(p.id) };
  }
  const avisar = (grupo, linhas) => fetchFn(`${local()}/agent/monitor/alert`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-agent-key': String(process.env.MDV_MONITOR_KEY || '') },
    body: JSON.stringify({ grupo, text: linhas.join('\n') }), signal: AbortSignal.timeout(20000) }).catch((e) => logger.warn?.(`[${MARK}] aviso: ${txt(e?.message, 120)}`));

  async function rodar({ simular = false, sku = '', compraCents = 0 } = {}) {
    const compra = sku && Number.isSafeInteger(Number(compraCents)) ? Number(compraCents) : 0; // só com a família dita
    if (rodando) return { rodando: true };
    rodando = true;
    try {
      await ensure(); const out = [];
      for (const f of await familias()) {
        if (sku && semAcento(f.pai.sku) !== semAcento(sku)) continue;
        if (!simular) {
          if (now() - f.ultima < ESPERA_MS) continue; // ainda mexendo no Bling
          const ja = vistos.get(String(f.pai.id)); if (!sku && ja && ja.ultima === f.ultima && now() - ja.em < REVER_MS) continue;
          vistos.set(String(f.pai.id), { ultima: f.ultima, em: now() });
        }
        let o; try { o = await olhar(f, compra); } catch (e) { logger.warn?.(`[${MARK}] ${f.pai.sku}: ${txt(e?.message, 160)}`); continue; }
        const res = { sku: f.pai.sku, nome: txt(f.pai.name, 160), ...(o.fora ? { fora: o.fora } : {}), lote: o.lote?.nome || null, feitas: [], paradas: [], esperando: [] };
        for (const { v, a, dita } of o.itens) {
          if (a.espera) { res.esperando.push({ sku: v.sku, motivo: a.espera }); continue; }
          if (simular) { (a.ok ? res.feitas : res.paradas).push({ sku: v.sku, ...a }); continue; }
          const [antes] = await q('SELECT estado, tentativas, detalhe FROM mdv_entrada_cor_auto WHERE bling_id = ?', [String(v.blingId)]);
          if (!a.ok) { if (antes?.detalhe !== txt(a.motivo, 300)) res.paradas.push({ sku: v.sku, blingId: v.blingId, motivo: a.motivo }); await guardar(v, 'parado', { detalhe: a.motivo }); continue; }
          if (antes?.estado === 'erro' && Number(antes.tentativas) >= MAX_TENTATIVAS) continue;
          try {
            const r = await cadastrar(f.pai, o.viva, dita ? null : o.lote, v, a);
            if (r.espera) { res.esperando.push({ sku: v.sku, motivo: r.espera }); continue; }
            await guardar(v, 'feito', { productId: r.productId, etiquetas: a.estoque }); res.feitas.push({ sku: v.sku, ...a });
          } catch (e) {
            const n = (antes?.estado === 'erro' ? Number(antes.tentativas) : 0) + 1; const motivo = txt(e?.message || e, 250); logger.warn?.(`[${MARK}] ${v.sku}: ${motivo}`);
            await guardar(v, 'erro', { tentativas: n, detalhe: motivo }); vistos.delete(String(f.pai.id));
            if (n >= MAX_TENTATIVAS) res.paradas.push({ sku: v.sku, blingId: v.blingId, motivo });
          }
        }
        if (!simular && res.feitas.length) await avisar('resultados', ['🎨 *Cor nova cadastrada sozinha*', '', res.nome, `SKU: ${res.sku}`,
          ...res.feitas.flatMap((x) => ['', `✅ ${x.cor} · ${x.sku}`, `Estoque: ${x.estoque}`, `Custo: ${reais(x.custo)}`, `Venda: ${reais(x.venda)}`]),
          '', o.lote ? `Frete no custo: ${o.lote.nome}` : 'Custo sem frete (não achei o pedido nos lotes).', '', `🏷️ ${res.feitas.reduce((t, x) => t + x.estoque, 0)} etiqueta(s): abra a Entrada e clique em Imprimir.`, 'Fotos, descrição e anúncios seguem sozinhos.']);
        if (!simular && res.paradas.length) await avisar('precisa', ['📥 *Precisa de você*', '', '🎨 *Cor nova que não entrou sozinha*', '', res.nome,
          ...res.paradas.flatMap((x) => ['', `❌ ${x.sku}`, `Por quê: ${x.motivo}`, `🔗 https://app.bling.com.br/produtos/${x.blingId}`]), '', 'O que fazer: corrija no Bling (eu confiro de novo em até 1 hora) ou dê entrada pela tela Entrada.']);
        if (o.itens.length || o.fora) out.push(res);
      }
      return { familias: out };
    } finally { rodando = false; }
  }
  async function etiquetas() {
    await ensure();
    return { itens: (await q("SELECT sku, product_id, etiquetas FROM mdv_entrada_cor_auto WHERE estado = 'feito' AND etiquetas > 0 AND etiquetas_em IS NULL ORDER BY atualizado_em")).map((x) => ({ sku: x.sku, productId: x.product_id, qtd: Number(x.etiquetas) })) };
  }
  async function etiquetasFeitas(b = {}) {
    await ensure(); const skus = (Array.isArray(b.skus) ? b.skus : []).map((x) => txt(x, 80)).filter(Boolean).slice(0, 100);
    if (skus.length) await q('UPDATE mdv_entrada_cor_auto SET etiquetas_em = NOW() WHERE etiquetas_em IS NULL AND sku IN (?)', [skus]);
    return { ok: true };
  }
  function start() {
    if (process.env.MDV_TESTE || process.env.MDV_ENTRADA_COR_AUTO === '0') return;
    const t = setInterval(() => { rodar().catch((e) => logger.error?.(`[${MARK}] ${e?.message || e}`)); }, CADA_MS); t.unref?.();
  }
  return { rodar, etiquetas, etiquetasFeitas, start };
}
module.exports = { MARK, createEntradaCorAuto, corDoNome, avaliar, linhaNova };
