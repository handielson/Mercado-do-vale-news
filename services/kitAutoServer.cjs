'use strict';

// kits-auto-v1 (08/12/2026, pedido do dono): leitura do banco + taxas reais para os kits automáticos (núcleo: kitAutoCore.cjs).
// - GET /agent/monitor/kits/sugestoes?limite=5&escada=2:5,3:7,5:10,10:15&margem=20&excluir=<productIds>
//   (chave do monitor x-agent-key) → produtos que podem virar kit hoje, por prioridade (prejuízo primeiro, depois estoque
//   parado), com o preço de cada kit por canal, por unidade, lucro e a comparação com a avulsa. SÓ LEITURA: não cria
//   produto, não mexe em estoque, não publica. Quem pede é o painel do CCE (Sabrina, rotina diária DESLIGADA por padrão).
// - scripts/kits-simulacao.cjs usa a mesma função (todos os produtos) para o CSV de simulação.
// De onde vem cada número (nada fixo aqui):
// - insumos e imposto: mdv_insumos / mdv_insumos_config / mdv_envio_regra (insumosEnvio.cjs). Caixa do kit pelo volume das
//   N unidades (caixaDoKit); sem medidas, a regra do produto/categoria (com aviso).
// - ML: comissão real da categoria pela rota de custos da equipe (listing_prices) — uma consulta por categoria do MdV (cache
//   de 24 h) para não martelar o ML; frete do vendedor (kit a partir de R$ 79) pelo peso e medidas do kit; sem resposta = estimado.
// - Shopee M: tabela oficial + 5% (calibrada com o repasse real). TikTok: channel_fee_settings 'tiktok'.
// - prejuízo: marketplace_sale_profit < 0 nos últimos 90 dias (só os SKUs dos itens; nenhum dado de cliente).
const core = require('./kitAutoCore.cjs');
const { listaNaoPostar } = require('./naoPostar.cjs'); // nao-postar-pilhas-v1: lê marketplace_nao_postar
const { motivoExclusao } = require('./agentMercadoLivreDraft.cjs');
const insumosPuro = require('./insumosEnvio.cjs');

const MARK = 'kits-auto-v1';
const DIA_MS = 86400e3;
const CACHE_ML_MS = DIA_MS;
const PRECOS_SONDA = [9.9, 60]; // R$ 9,90: taxa fixa abaixo de R$ 12,50; R$ 60: comissão pura
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const json = (v, f) => { if (v == null) return f; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return f; } };
const https = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
const centavos = (v) => Math.round(Number(v) || 0); // products guarda centavos em DECIMAL
const mysqlUtc = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

function fotosDe(row) {
  const lista = json(row.images, []);
  const fotos = (Array.isArray(lista) ? lista : []).filter((u) => typeof u === 'string' && https(u));
  if (!fotos.length && https(row.image_url)) fotos.push(row.image_url);
  return fotos;
}

function createKitAuto({ pool, mlDraft = null, insumos = null, now = () => Date.now(), logger = console } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error(`${MARK}: falta pool`);
  const consulta = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
  const cacheMl = new Map(); // categoria do MdV → { em, v }

  async function contexto(cfg) {
    const rows = await consulta(`SELECT p.id, p.sku, p.name, p.price_retail, p.price_cost, p.stock_quantity, p.status, p.is_parent, p.is_virtual,
        p.is_gift, p.is_combo, p.category_id, p.parent_id, p.model_id, p.images, p.image_url, p.specs, p.weight_kg, p.dimensions
      FROM products p WHERE p.status = 'active' AND COALESCE(p.is_parent, 0) = 0 AND COALESCE(p.is_combo, 0) = 0 AND p.stock_quantity >= ?`, [cfg.estoqueMinimo]);
    const cats = await consulta('SELECT id, name, parent_id FROM categories');
    const uni = await consulta('SELECT product_id, COUNT(*) AS n FROM units GROUP BY product_id');
    const combos = await consulta(`SELECT pc.child_product_id, pc.quantity, k.sku, k.name FROM product_combos pc JOIN products k ON k.id = pc.combo_product_id
      WHERE k.status <> 'archived' AND pc.combo_product_id IN (SELECT combo_product_id FROM product_combos GROUP BY combo_product_id HAVING COUNT(DISTINCT child_product_id) = 1)`);
    const todos = await consulta("SELECT id, sku, name FROM products WHERE status <> 'archived'");
    const porSku = new Map(todos.filter((p) => p.sku).map((p) => [String(p.sku).trim().toUpperCase(), p]));
    const kitsPorNome = todos.filter((p) => /^\s*(kit\b|\d+\s)/i.test(String(p.name || '')) || /\bkit\s*:?\s*\d+/i.test(String(p.name || '')));
    const mapaCombos = new Map();
    for (const c of combos) { const k = String(c.child_product_id); if (!mapaCombos.has(k)) mapaCombos.set(k, []); mapaCombos.get(k).push(c); }
    // prejuízo: só os SKUs dos itens dos pedidos com lucro negativo (sem cliente)
    const neg = await consulta(`SELECT JSON_EXTRACT(c.sale_json, '$.details.items') AS itens FROM marketplace_sale_profit p
      JOIN marketplace_sales_cache c ON c.external_id = p.external_id AND c.connection_id = p.connection_id
        AND c.channel = (CASE WHEN p.channel LIKE 'shopee%' THEN 'shopee' ELSE p.channel END)
      WHERE p.profit_cents < 0 AND c.occurred_at >= ?`, [mysqlUtc(now() - 90 * DIA_MS)]).catch(() => []);
    const prejuizos = new Map();
    for (const r of neg) for (const it of json(r.itens, []) || []) { const s = String(it?.sku || '').trim().toUpperCase(); if (s) prejuizos.set(s, (prejuizos.get(s) || 0) + 1); }
    let tiktok = null;
    try { const [t] = await consulta("SELECT config FROM channel_fee_settings WHERE channel = 'tiktok'"); tiktok = json(t?.config, null); } catch {}
    const np = await listaNaoPostar(consulta); // nao-postar-v1
    return { rows, ctxExclusao: { categorias: new Map(cats.map((c) => [String(c.id), c])), unidades: new Map(uni.map((u) => [String(u.product_id), Number(u.n)])), naoPostar: new Set(np.map((x) => String(x.product_id))) },
      ctxKit: { combos: mapaCombos, porSku, kitsPorNome }, prejuizos, tiktok, categorias: new Map(cats.map((c) => [String(c.id), c])) };
  }

  async function dadosInsumos() {
    if (!insumos) return null;
    const [ins, cfg, rg] = await Promise.all([insumos.insumos(), insumos.config(), insumos.regras()]);
    return { ins, cfg, rg };
  }
  /** Envio de 1 pedido: avulso (regra efetiva do produto) e kit de N (caixa pelo volume do kit; sem medidas, a regra do produto). */
  function envioDe(prod, n, di) {
    if (!di) return { cents: null, resumo: 'insumos do MdV indisponíveis (padrão)', aviso: 'insumos indisponíveis' };
    const { ins, cfg, rg } = di;
    const base = insumosPuro.regraEfetiva(prod, rg, { insumos: ins, folgaCm: cfg.folga_cm, espMaxCm: cfg.envelope_esp_max_cm });
    let regra = base; let aviso = ''; let caixaNome = '';
    if (n > 1) {
      const medidas = insumosPuro.medidasProduto(prod.dimensions);
      const cx = core.caixaDoKit(medidas, n, ins, cfg.folga_cm, insumosPuro, cfg.envelope_esp_max_cm);
      if (cx.caixa) { regra = { ...base, caixaId: Number(cx.caixa.id) }; caixaNome = insumosPuro.nomeComMedidas(cx.caixa); }
      else aviso = `caixa do kit: ${cx.motivo} (usei a regra do produto: ${base.origem})`;
    } else if (base.auto?.caixa) caixaNome = base.auto.caixa;
    const c = insumosPuro.custoPedido([regra], ins, cfg);
    const caixa = c.linhas.find((l) => l.tipo === 'caixa' || l.tipo === 'envelope');
    return { cents: c.cents, resumo: c.linhas.map((l) => l.nome).join(' + '), caixa: caixaNome || caixa?.nome || '', aviso };
  }

  /** Comissão real do ML (clássico e premium) para a categoria do MdV: uma previsão de categoria + 2 consultas, cache 24 h. */
  async function modeloMl(prod, categoriaMdv) {
    if (!mlDraft) return { erro: 'rota de custos do ML indisponível' };
    const chave = String(prod.category_id || prod.id);
    const c = cacheMl.get(chave);
    if (c && now() - c.em < CACHE_ML_MS) return c.v;
    let v;
    try {
      const cat = await mlDraft.categoria({ titulo: String(prod.name || '').slice(0, 120) });
      const sug = (cat?.sugestoes || []).find((s) => !s.bloqueada);
      if (!sug) throw new Error('o ML não sugeriu categoria');
      const tipo = async (listingType) => {
        const r = await mlDraft.custos({ categoria: sug.id, precos: PRECOS_SONDA, listingType });
        const o = Object.fromEntries((r?.opcoes || []).map((x) => [Number(x.preco), x]));
        const p60 = o[60]; const p9 = o[9.9];
        if (!p60 || !(Number(p60.comissao) > 0)) throw new Error('sem comissão do ML');
        return { pct: Math.round((Number(p60.comissao) / 60) * 10000) / 100, fixaAbaixoRazao: p9 && Number(p9.taxaFixa) > 0 ? Number(p9.taxaFixa) / 9.9 : 0.5 };
      };
      v = { categoria: sug.id, categoriaNome: sug.nome, mlClassico: await tipo('gold_special'), mlPremium: await tipo('gold_pro'), categoriaMdv };
    } catch (e) { v = { erro: String(e?.message || e).slice(0, 120) }; }
    cacheMl.set(chave, { em: now(), v });
    return v;
  }
  /** Frete do vendedor no ML para o kit (peso N × unidade, medidas do arranjo). null = não informado. */
  async function freteMl(categoria, listingType, precoCents, prod, n) {
    if (!mlDraft || !categoria) return null;
    try {
      const medidas = insumosPuro.medidasProduto(prod.dimensions);
      const arr = core.arranjosKit(medidas, n).sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]))[0];
      const gramas = Number(prod.weight_kg) > 0 ? Math.ceil(require('./pesoKit.cjs').pesoBrutoKit([{ nome: prod.name, peso: prod.weight_kg, q: n }]) * 1000) : null;
      if (!arr || !gramas) return null;
      const r = await mlDraft.custos({ categoria, precos: [precoCents / 100], listingType, dimensoes: { altura: arr[2], largura: arr[1], comprimento: arr[0] }, peso: gramas });
      const f = r?.opcoes?.[0]?.frete;
      return f == null ? null : Math.round(Number(f) * 100);
    } catch { return null; }
  }

  /**
   * Sugestões de kit. opts: { limite (produtos com kit viável; 0 = todos), escada, margem, excluir: Set, ml: bool, canais }.
   * Devolve { config, itens: [...], naoCompensa: [...], fora: {motivo: n}, total }.
   */
  async function sugestoes(opts = {}) {
    const cfg = core.normConfig({ escada: opts.escada, margemMinima: opts.margem });
    const di = await dadosInsumos();
    if (di?.cfg?.imposto_pct != null) cfg.impostoPct = Number(di.cfg.imposto_pct);
    const ctx = await contexto(cfg);
    const excluir = opts.excluir instanceof Set ? opts.excluir : new Set();
    const canais = Array.isArray(opts.canais) && opts.canais.length ? opts.canais : ['ml_classico', 'ml_premium', 'shopee_m', 'tiktok'];
    const fora = {}; const candidatos = [];
    for (const r of ctx.rows) {
      const m = motivoExclusao(r, ctx.ctxExclusao) || core.motivoForaKit(r, cfg) || (fotosDe(r).length ? '' : 'sem foto') || (excluir.has(String(r.id)) ? 'já proposto' : '');
      if (m) { const k = m.replace(/\s*\(.*$/, ''); fora[k] = (fora[k] || 0) + 1; continue; }
      const tam = core.tamanhosDoKit(Number(r.stock_quantity), cfg);
      if (!tam) { fora['sem tamanho com folga'] = (fora['sem tamanho com folga'] || 0) + 1; continue; }
      const jaExiste = []; const tamanhos = tam.tamanhos.filter((n) => { const k = core.kitExistente(r, n, ctx.ctxKit); if (k) jaExiste.push({ n, ...k }); return !k; });
      if (!tamanhos.length) { fora['kit já existe'] = (fora['kit já existe'] || 0) + 1; continue; }
      candidatos.push({ r, tamanhos, modo: tam.modo, jaExiste, sku: r.sku, prejuizos: ctx.prejuizos.get(String(r.sku || '').trim().toUpperCase()) || 0,
        valorParadoCents: centavos(r.price_cost) * Number(r.stock_quantity) });
    }
    const ordenados = core.ordenarPrioridade(candidatos);
    const limite = Math.max(0, Number(opts.limite) || 0);
    const itens = []; const naoCompensa = [];
    for (const c of ordenados) {
      if (limite && itens.length >= limite) break;
      const r = c.r; const A = centavos(r.price_retail); const custo = centavos(r.price_cost);
      const cat = ctx.categorias.get(String(r.category_id || ''));
      const envioAvulso = envioDe(r, 1, di);
      const envios = new Map(c.tamanhos.map((n) => [n, envioDe(r, n, di)]));
      const modelo = { tiktok: ctx.tiktok };
      let ml = null;
      if (opts.ml !== false && canais.some((x) => x.startsWith('ml_'))) {
        ml = await modeloMl(r, cat?.name || null);
        if (!ml.erro) { modelo.mlClassico = { ...ml.mlClassico }; modelo.mlPremium = { ...ml.mlPremium }; }
      }
      const porCanal = {};
      for (const canal of canais) {
        const args = { canal, precoAvulsoCents: A, custoUnitCents: custo, tamanhos: c.tamanhos, modo: c.modo, modelo, cfg,
          envioAvulsoCents: envioAvulso.cents, envioKitCents: (n) => envios.get(n)?.cents ?? null };
        let res = core.precificarKits(args);
        // ML a partir de R$ 79: o vendedor paga o frete; troca o estimado pelo frete do ML para o peso/medidas do kit e refaz
        if (canal.startsWith('ml_') && ml && !ml.erro && res.kits.some((k) => k.freteEstimado)) {
          const lt = canal === 'ml_classico' ? 'gold_special' : 'gold_pro';
          const fretes = new Map();
          for (const k of res.kits.filter((x) => x.freteEstimado)) fretes.set(k.n, await freteMl(ml.categoria, lt, k.precoCents, r, k.n));
          const chaveModelo = canal === 'ml_classico' ? 'mlClassico' : 'mlPremium';
          const resultados = { kits: [], naoCompensa: [], avulso: res.avulso };
          for (const n of c.tamanhos) {
            const f = fretes.get(n);
            const m2 = { ...modelo, [chaveModelo]: { ...modelo[chaveModelo], ...(f != null ? { freteCents: f } : {}) } };
            const um = core.precificarKits({ ...args, tamanhos: [n], modo: 'todos', modelo: m2 });
            resultados.kits.push(...um.kits); resultados.naoCompensa.push(...um.naoCompensa);
          }
          // a escada (por unidade estritamente menor) vale de novo depois do frete real
          resultados.kits.sort((a, b) => a.n - b.n);
          let ant = Infinity; const ok = [];
          for (const k of resultados.kits) { const u = k.precoCents / k.n; if (u < ant) { ok.push(k); ant = u; } else resultados.naoCompensa.push({ n: k.n, motivo: 'por unidade não fica menor que o do kit menor (frete do ML)' }); }
          if (c.modo === 'primeiro' && ok.length > 1) { const prim = c.tamanhos.find((n) => ok.some((k) => k.n === n)); resultados.kits = ok.filter((k) => k.n === prim); } else resultados.kits = ok;
          res = resultados;
        }
        porCanal[canal] = res;
      }
      // kits-auto-v2 (dono, 08/12 22:22): por enquanto só ML (a equipe só publica lá). O kit vira proposta só quando fecha no ML
      // clássico; Shopee M e TikTok ficam como informação. Kit ≥ R$ 79 que dá menos por unidade que a avulsa (frete) não vira proposta.
      const base = 'ml_classico';
      const kitsOk = (porCanal[base]?.kits || []).map((k) => k.n);
      const item = {
        productId: String(r.id), sku: String(r.sku || ''), nome: String(r.name || ''), categoriaMdv: cat?.name || null,
        estoque: Number(r.stock_quantity), precoAvulsoCents: A, custoCents: custo, prejuizos: c.prejuizos, valorParadoCents: c.valorParadoCents,
        fotos: fotosDe(r), ml: ml ? (ml.erro ? { erro: ml.erro } : { categoria: ml.categoria, categoriaNome: ml.categoriaNome, comissaoClassicoPct: ml.mlClassico.pct, comissaoPremiumPct: ml.mlPremium.pct }) : null,
        envioAvulso, jaExiste: c.jaExiste, base,
        kits: c.tamanhos.filter((n) => kitsOk.includes(n)).map((n) => ({
          n, titulo: core.tituloKit(n, r.name), notaDescricao: core.notaDescricaoKit(n, r.name), estoqueKits: Math.floor(Number(r.stock_quantity) / n),
          envio: envios.get(n), canais: Object.fromEntries(Object.entries(porCanal).map(([k, v]) => [k, v.kits.find((x) => x.n === n) || null])),
        })),
        avulso: Object.fromEntries(Object.entries(porCanal).map(([k, v]) => [k, v.avulso])),
        naoCompensa: Object.fromEntries(Object.entries(porCanal).map(([k, v]) => [k, v.naoCompensa])),
      };
      if (item.kits.length) itens.push(item); else naoCompensa.push(item);
    }
    return { mark: MARK, config: cfg, insumos: di ? { impostoPct: cfg.impostoPct, gasolinaPorPacoteCents: insumosPuro.gasolinaPorPacote(di.cfg) } : null,
      total: candidatos.length, itens, naoCompensa, fora };
  }

  function register(fastify, { authorize }) {
    if (typeof authorize !== 'function') throw new Error(`${MARK}: falta authorize`);
    fastify.get('/agent/monitor/kits/sugestoes', async (req, reply) => {
      if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
      reply.header('Cache-Control', 'no-store');
      try {
        const q = req.query || {};
        const limite = Math.min(20, Math.max(1, Number.parseInt(q.limite, 10) || 5));
        const excluir = new Set(String(q.excluir || '').split(',').map((x) => x.trim()).filter((x) => /^[0-9a-f-]{8,40}$/i.test(x)).slice(0, 500));
        return await sugestoes({ limite, escada: typeof q.escada === 'string' ? q.escada.slice(0, 200) : undefined, margem: q.margem, excluir });
      } catch (error) {
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
        logger.error?.(`[${MARK}] falhou:`, String(error?.message || error).slice(0, 200));
        return reply.code(500).send({ error: 'Falha nas sugestões de kit.' });
      }
    });
  }

  return { sugestoes, register, envioDe, modeloMl };
}

module.exports = { MARK, createKitAuto, fotosDe };
