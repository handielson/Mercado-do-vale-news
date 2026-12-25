'use strict';

// kits-auto-v2 (08/12/2026 22:22, decisões do dono): o kit aprovado é criado no BLING (por causa da nota fiscal), como produto
// com COMPOSIÇÃO, e entra no MdV como combo — o mesmo resultado da importação do Bling que já existe
// (services/blingService.ts importBlingProducts: kit formato 'E' vira combo offer_type 'quantity_kit', shopee_strategy
// 'separate_item', combo_children = componente × quantidade).
// Rotas (chave do monitor, para o painel do CCE; o interruptor fica no painel: anuncios.kits.bling.ligado, DESLIGADO):
// - POST /agent/monitor/kits/criar {productId, n, precoCents, modo: 'validar'|'criar', aprovacao: {por, em, proposta}}
//   'validar' confere tudo e devolve o payload que iria ao Bling (nada é gravado). 'criar' = POST /produtos no Bling + combo no MdV.
// - GET  /agent/monitor/kits/criados?productId=  estado do kit (Bling, MdV, estoque derivado).
// Campos do Bling (API v3, POST /produtos), conferidos nos kits que já existem nesta conta (GET /produtos/{id} de KIT5SLNBKUPG,
// 2CCRG6100 e AT20ABIK10, 08/12/2026): formato 'E'; estrutura { tipoEstoque: 'V' (estoque virtual, calculado pelos componentes:
// a venda do kit baixa o avulso), lancamentoEstoque: '' , componentes: [{ produto: { id }, quantidade: N }] }; unidade, pesos
// (peso = N × avulso, como no AT20ABIK10), dimensões, categoria, marca e tributacao {origem, ncm, cest} copiados do avulso.
// Travas: só com a aprovação do dono registrada; trava ALTA de segurança contra laço (LIMITE_DIA, padrão 50 por dia, fuso de Recife,
// env MDV_KITS_LIMITE_DIA; kits-auto-v3, dono 08/12: "tire esse limite" — quem decide é a aprovação de cada kit); SKU "<avulso>K<N>"
// (padrão AT20ABIK10/CBHDMI15MK5) sem colidir no MdV nem no Bling; celular/tablet/IMEI e combo/pai ficam fora; nunca apaga nada no
// Bling (desfazer = inativar, só com o ok do dono, fora desta rota). Repetir o pedido não duplica: kit já criado volta como está;
// kit que existe no Bling com a mesma composição (ex.: falhou só o MdV) é adotado.
const crypto = require('node:crypto');
const { listaNaoPostar } = require('./naoPostar.cjs'); // nao-postar-pilhas-v1: lê marketplace_nao_postar
const { motivoExclusao } = require('./agentMercadoLivreDraft.cjs');
const { jaEhKit, tituloKit, notaDescricaoKit } = require('./kitAutoCore.cjs');
const { pesoBrutoKit, pesoLiquidoKit } = require('./pesoKit.cjs'); // peso-kit-pelicula-v1

const MARK = 'kits-auto-v2';
const LIMITE_PADRAO = 50; // kits-auto-v3: era 5; agora só segurança contra laço
const LIMITE_DIA = (() => { const n = Number.parseInt(process.env.MDV_KITS_LIMITE_DIA, 10); return n >= 1 && n <= 1000 ? n : LIMITE_PADRAO; })();
const FUSO = 'America/Recife';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const fail = (message, statusCode = 400, extra = {}) => Object.assign(new Error(message), { statusCode, ...extra });
const json = (v, f) => { if (v == null) return f; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return f; } };
const txt = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;
const diaRecife = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const slugify = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 180);

/** SKU do kit: "<SKU do avulso>K<N>" (padrão da loja: AT20ABIK10, CBHDMI15MK5). */
function skuDoKit(sku, n) { return `${String(sku || '').trim()}K${n}`; }

/** Mensagem real do Bling (error.description + campos) para o card. */
function motivoBling(resp) {
  const e = resp?.json?.error || resp?.json || {};
  const campos = (Array.isArray(e.fields) ? e.fields : []).map((f) => txt(f?.msg || f?.message || f?.element, 140)).filter(Boolean);
  const base = txt(e.description || e.message || e.type || resp?.text || `Bling respondeu ${resp?.status}`, 300);
  return [base, ...campos].join(' · ').slice(0, 600);
}

/** Payload do POST /produtos (API v3) do kit, a partir do avulso no Bling. Puro (testado). */
function payloadBling(avulso, { n, nome, sku, precoCents, descricaoCurta }) {
  if (!avulso?.id) throw fail('avulso sem id no Bling');
  const trib = avulso.tributacao || {};
  const p = {
    nome: txt(nome, 120), codigo: sku, preco: Math.round(Number(precoCents)) / 100, tipo: 'P', situacao: 'A', formato: 'E',
    unidade: txt(avulso.unidade || 'UN', 6) || 'UN',
    pesoLiquido: pesoLiquidoKit([{ nome: avulso.nome, peso: avulso.pesoLiquido, q: n }]), pesoBruto: pesoBrutoKit([{ nome: avulso.nome, peso: avulso.pesoBruto, q: n }]), volumes: 1, itensPorCaixa: 1,
    descricaoCurta: txt(descricaoCurta, 2000),
    tributacao: { origem: Number.isInteger(Number(trib.origem)) ? Number(trib.origem) : 0, ...(trib.ncm ? { ncm: trib.ncm } : {}), ...(trib.cest ? { cest: trib.cest } : {}) },
    estrutura: { tipoEstoque: 'V', lancamentoEstoque: '', componentes: [{ produto: { id: Number(avulso.id) }, quantidade: n }] },
  };
  if (avulso.marca) p.marca = txt(avulso.marca, 120);
  if (avulso.categoria?.id) p.categoria = { id: Number(avulso.categoria.id) };
  if (avulso.dimensoes && typeof avulso.dimensoes === 'object') p.dimensoes = { ...avulso.dimensoes };
  return p;
}
/** O produto do Bling é o kit certo (formato E, um componente = o avulso, quantidade N)? */
function ehKitCerto(detalhe, blingIdAvulso, n) {
  const c = detalhe?.estrutura?.componentes || [];
  return detalhe?.formato === 'E' && c.length === 1 && String(c[0]?.produto?.id) === String(blingIdAvulso) && Number(c[0]?.quantidade) === Number(n);
}

function createKitBling({ pool, bling, now = () => Date.now(), logger = console, limiteDia = LIMITE_DIA } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error(`${MARK}: falta pool`);
  if (!bling || typeof bling.get !== 'function' || typeof bling.post !== 'function') throw new Error(`${MARK}: falta o cliente do Bling`);
  const q = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
  let pronto = null;
  const ensure = () => (pronto ||= pool.query(`CREATE TABLE IF NOT EXISTS mdv_kits_criados (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, product_id CHAR(36) NOT NULL, n INT NOT NULL, sku VARCHAR(100) NOT NULL,
      bling_id VARCHAR(40) NULL, kit_product_id CHAR(36) NULL, preco_cents INT NULL, estado VARCHAR(20) NOT NULL, erro TEXT NULL,
      proposta VARCHAR(40) NULL, aprovado_por VARCHAR(120) NULL, aprovado_em VARCHAR(40) NULL, dia CHAR(10) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_kits_prod (product_id, n), KEY idx_kits_dia (dia)) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { pronto = null; throw e; }));

  async function avulsoDoMdv(productId) {
    const [p] = await q(`SELECT id, sku, name, bling_id, status, is_combo, is_parent, is_virtual, is_gift, stock_quantity, price_retail, price_cost,
        images, image_url, description, category_id, brand, brand_id, model_id, dimensions, weight_kg, ncm, cest, origin, specs, warranty_type, warranty_template_id
      FROM products WHERE id = ?`, [productId]);
    if (!p) throw fail('Produto avulso não encontrado no MdV.', 404);
    if (p.status !== 'active') throw fail('O avulso não está ativo.', 409);
    if (Number(p.is_combo) || Number(p.is_parent) || Number(p.is_virtual) || Number(p.is_gift)) throw fail('O avulso é kit, pai, virtual ou brinde.', 409);
    if (jaEhKit(p.name)) throw fail('O produto já é um kit (não faço kit de kit).', 409);
    if (!String(p.sku || '').trim()) throw fail('O avulso não tem SKU.', 409);
    if (!/^\d+$/.test(String(p.bling_id || ''))) throw fail('O avulso não está ligado ao Bling (sem bling_id).', 409);
    const cats = await q('SELECT id, name, parent_id FROM categories');
    const uni = await q('SELECT COUNT(*) AS n FROM units WHERE product_id = ?', [p.id]);
    const naoPostar = new Set((await listaNaoPostar(q)).map((x) => String(x.product_id))); // nao-postar-v1
    const motivo = motivoExclusao(p, { categorias: new Map(cats.map((c) => [String(c.id), c])), unidades: new Map([[String(p.id), Number(uni[0]?.n) || 0]]), naoPostar });
    if (motivo) throw fail(`Fora dos kits: ${motivo}.`, 409);
    return p;
  }
  async function blingGet(path) {
    const r = await bling.get(path);
    if (!r || r.status === 401) throw fail('O Bling não aceitou o acesso (reconectar o Bling no MdV).', 502);
    return r;
  }

  async function criar(body = {}) {
    await ensure();
    const productId = String(body.productId || '').trim();
    const n = Number.parseInt(body.n, 10);
    const precoCents = Math.round(Number(body.precoCents));
    const modo = body.modo === 'criar' ? 'criar' : 'validar';
    if (!UUID.test(productId)) throw fail('productId inválido.');
    if (!(n >= 2 && n <= 50)) throw fail('Tamanho do kit (n) de 2 a 50.');
    if (!(precoCents > 0 && precoCents < 10000000)) throw fail('precoCents inválido.');
    const ap = body.aprovacao || {};
    if (modo === 'criar' && !(txt(ap.por) && txt(ap.em) && txt(ap.proposta))) throw fail('Criar kit só com a aprovação do dono registrada (por, em, proposta).', 403);
    const av = await avulsoDoMdv(productId);
    if ((Number(av.stock_quantity) || 0) < n) throw fail(`Estoque do avulso (${av.stock_quantity}) menor que o kit (${n}).`, 409);
    const sku = skuDoKit(av.sku, n);
    const nome = tituloKit(n, av.name);
    // já criado por esta rota: devolve como está (idempotente)
    const [feito] = await q("SELECT * FROM mdv_kits_criados WHERE product_id = ? AND n = ? AND estado = 'criado' ORDER BY id DESC LIMIT 1", [productId, n]);
    if (feito) return { ok: true, jaExistia: true, sku: feito.sku, blingId: feito.bling_id, kitProductId: feito.kit_product_id, nome, estoqueKits: Math.floor(Number(av.stock_quantity) / n) };
    const [noMdv] = await q('SELECT id, name, is_combo, bling_id FROM products WHERE UPPER(TRIM(sku)) = UPPER(?) LIMIT 1', [sku]);
    if (noMdv && !Number(noMdv.is_combo)) throw fail(`SKU ${sku} já é usado no MdV por "${txt(noMdv.name, 80)}" (não é kit). Resolver o cadastro antes.`, 409);
    if (modo === 'criar') {
      const [[c]] = await pool.query("SELECT COUNT(*) AS n FROM mdv_kits_criados WHERE dia = ? AND estado IN ('criado', 'mdv-falhou')", [diaRecife(now())]);
      if (Number(c?.n) >= limiteDia) throw fail(`Trava de segurança: ${limiteDia} kits criados hoje (proteção contra laço). Fica para amanhã.`, 429);
    }
    // Bling: o avulso e o SKU do kit
    const det = await blingGet(`produtos/${encodeURIComponent(av.bling_id)}`);
    if (det.status !== 200 || !det.json?.data?.id) throw fail(`Não li o avulso no Bling: ${motivoBling(det)}`, 502);
    const avB = det.json.data;
    if (avB.formato === 'V' || avB.formato === 'E') throw fail(`O avulso no Bling tem formato ${avB.formato} (precisa ser simples ou variação).`, 409);
    const busca = await blingGet(`produtos?codigos%5B%5D=${encodeURIComponent(sku)}`);
    if (busca.status !== 200) throw fail(`Não consegui conferir o SKU ${sku} no Bling: ${motivoBling(busca)}`, 502);
    let blingId = null; let adotado = false;
    const achado = (busca.json?.data || [])[0];
    if (achado?.id) {
      const d2 = await blingGet(`produtos/${encodeURIComponent(achado.id)}`);
      if (!ehKitCerto(d2.json?.data, av.bling_id, n)) throw fail(`SKU ${sku} já existe no Bling ("${txt(achado.nome, 80)}") e não é este kit. Resolver no Bling antes.`, 409);
      blingId = String(achado.id); adotado = true;
    }
    const payload = payloadBling(avB, { n, nome, sku, precoCents, descricaoCurta: notaDescricaoKit(n, av.name) });
    if (modo === 'validar') return { ok: true, validar: true, sku, nome, adotaria: adotado ? blingId : null, payload, jaNoMdv: noMdv ? String(noMdv.id) : null };
    const reg = async (estado, extra = {}) => pool.query(`INSERT INTO mdv_kits_criados (product_id, n, sku, bling_id, kit_product_id, preco_cents, estado, erro, proposta, aprovado_por, aprovado_em, dia)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [productId, n, sku, extra.blingId || null, extra.kitProductId || null, precoCents, estado, extra.erro || null, txt(ap.proposta, 40), txt(ap.por, 120), txt(ap.em, 40), diaRecife(now())]);
    if (!blingId) {
      const r = await bling.post('produtos', payload);
      const id = r?.json?.data?.id;
      if (!(r && (r.status === 200 || r.status === 201) && id)) {
        const motivo = motivoBling(r);
        await reg('bling-falhou', { erro: motivo });
        throw fail(`O Bling recusou o kit: ${motivo}`, 422, { bling: true });
      }
      blingId = String(id);
    }
    // MdV: combo pelo mesmo desenho da importação do Bling (quantity_kit, separate_item, componente × N)
    let kitProductId = noMdv ? String(noMdv.id) : crypto.randomUUID();
    try {
      if (noMdv) {
        await pool.query('UPDATE products SET bling_id = COALESCE(NULLIF(bling_id, \'\'), ?) WHERE id = ?', [blingId, kitProductId]);
      } else {
        const dims = json(av.dimensions, null);
        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();
          await conn.query(`INSERT INTO products (id, name, slug, sku, bling_id, is_combo, combo_discount_type, combo_discount_value, price_retail, price_cost,
              status, track_inventory, images, image_url, category_id, brand, brand_id, description, dimensions, weight_kg, ncm, cest, origin,
              warranty_type, warranty_template_id, offer_type, offer_parent_product_id, offer_visibility, shopee_strategy, stock_quantity)
            VALUES (?,?,?,?,?,1,NULL,0,?,?,'active',1,?,?,?,?,?,?,?,?,?,?,?,?,?,'quantity_kit',?,'visible','separate_item',0)`,
          [kitProductId, nome, `${slugify(nome)}-${slugify(sku)}`, sku, blingId, precoCents, Math.round(Number(av.price_cost) || 0) * n,
            typeof av.images === 'string' ? av.images : JSON.stringify(av.images || []), av.image_url || null, av.category_id || null, av.brand || null, av.brand_id || null,
            [notaDescricaoKit(n, av.name), String(av.description || '')].filter(Boolean).join('\n\n'), dims ? JSON.stringify(dims) : null,
            av.weight_kg == null ? null : pesoBrutoKit([{ nome: av.name, peso: av.weight_kg, q: n }]), av.ncm || null, av.cest || null, av.origin || null, av.warranty_type || null, av.warranty_template_id || null, productId]);
          await conn.query(`INSERT INTO product_combos (id, combo_product_id, child_product_id, quantity, component_type, group_key, parent_product_id, group_label)
            VALUES (?, ?, ?, ?, 'fixed', NULL, NULL, NULL)`, [crypto.randomUUID(), kitProductId, productId, n]);
          await conn.commit();
        } catch (e) { await conn.rollback().catch(() => {}); throw e; } finally { conn.release(); }
      }
    } catch (e) {
      const motivo = `kit criado no Bling (${blingId}) mas não entrou no MdV: ${txt(e?.message || e, 200)}. Repetir adota o do Bling.`;
      await reg('mdv-falhou', { blingId, erro: motivo });
      throw fail(motivo, 502);
    }
    await reg('criado', { blingId, kitProductId });
    logger.info?.(`[${MARK}] kit ${sku} criado (Bling ${blingId}${adotado ? ', adotado' : ''}; MdV ${kitProductId})`);
    return { ok: true, sku, nome, blingId, adotado, kitProductId, estoqueKits: Math.floor(Number(av.stock_quantity) / n) };
  }

  /** Estado dos kits de um produto (ou os últimos): Bling, MdV (combo) e o estoque derivado. */
  async function criados(query = {}) {
    await ensure();
    const id = String(query.productId || '').trim();
    const rows = UUID.test(id)
      ? await q('SELECT product_id, n, sku, bling_id, kit_product_id, estado, erro, proposta, created_at FROM mdv_kits_criados WHERE product_id = ? ORDER BY id DESC LIMIT 20', [id])
      : await q('SELECT product_id, n, sku, bling_id, kit_product_id, estado, erro, proposta, created_at FROM mdv_kits_criados ORDER BY id DESC LIMIT 50');
    const out = [];
    for (const r of rows) {
      let mdv = null;
      if (r.kit_product_id) {
        const [k] = await q(`SELECT k.id, k.is_combo, k.status, k.bling_id, FLOOR(c.stock_quantity / pc.quantity) AS estoque_kits
          FROM products k JOIN product_combos pc ON pc.combo_product_id = k.id JOIN products c ON c.id = pc.child_product_id WHERE k.id = ? LIMIT 1`, [r.kit_product_id]);
        if (k) mdv = { id: k.id, combo: Number(k.is_combo) === 1, status: k.status, blingId: k.bling_id, estoqueKits: Math.max(0, Number(k.estoque_kits) || 0) };
      }
      out.push({ ...r, mdv });
    }
    return { itens: out };
  }

  function register(fastify, { authorize }) {
    if (typeof authorize !== 'function') throw new Error(`${MARK}: falta authorize`);
    const rota = (fn, de) => async (req, reply) => {
      if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
      reply.header('Cache-Control', 'no-store');
      try { return await fn(de === 'body' ? (req.body || {}) : (req.query || {})); } catch (error) {
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message, ...(error.bling ? { bling: true } : {}) });
        logger.error?.(`[${MARK}] falhou:`, txt(error?.message || error, 200));
        return reply.code(500).send({ error: 'Falha ao criar o kit.' });
      }
    };
    fastify.post('/agent/monitor/kits/criar', rota(criar, 'body'));
    fastify.get('/agent/monitor/kits/criados', rota(criados, 'query'));
  }
  return { criar, criados, register, ensure };
}

module.exports = { MARK, LIMITE_DIA, LIMITE_PADRAO, createKitBling, payloadBling, ehKitCerto, skuDoKit, motivoBling };
