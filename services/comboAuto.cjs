'use strict';

// combos-auto-v1 (09/12/2026, dono: "um agente para criar combinações de vendas, como película + capa do mesmo modelo de celular";
// "no Bling isso é uma composição"; "perfeito, pode seguir"). Rotas da chave do monitor, para a Cora dos Combos (painel do CCE):
// - GET  /agent/monitor/combos/sugestoes?limite=5&desconto=7&margem=20&excluir=<chaves>
//   Pares película + capa do MESMO modelo de celular (pelo nome do produto: "para <modelo>", "Compatível com <modelo>"), os dois
//   ativos, com estoque, ligados ao Bling e com SKU. Por modelo: a película e a capa com mais estoque. Preço do combo = soma dos preços
//   da loja − desconto (padrão 7%), nunca abaixo do custo × (1 + margem) ÷ 0,70 (taxas + imposto estimados; o Paulo confere de novo no
//   rascunho do ML com os custos reais). SÓ LEITURA.
// - POST /agent/monitor/combos/criar {itens: [{productId}], precoCents, modo: 'validar'|'criar', aprovacao: {por, em, proposta}}
//   Cria no BLING o produto com COMPOSIÇÃO (formato E, estoque virtual, cada componente × 1; NCM/CEST/origem/unidade da capa) e no MdV
//   o combo (offer_type 'product_combo', o mesmo da importação de kit de vários produtos do Bling; product_combos com cada item × 1).
//   Estoque do combo = o menor dos itens (comboStockSql do server). Só com a aprovação do dono registrada; trava de segurança de 50 por
//   dia; repetir não duplica (adota o do Bling com a mesma composição); nunca apaga nada no Bling.
const { midiaPreservada, temFoto } = require('./blingMidia.cjs'); // bling-midia-v1
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
// combos-foto-v1 (09/12/2026, dono: foto principal montada; "coloca a opção de recusar e upar a minha própria imagem principal"):
// - POST /agent/monitor/combos/foto {itens:[{productId, quantidade?}]}: monta 1200×1200 fundo branco, capa à esquerda, película à direita, "+" no meio,
//   SEM texto (o ML penaliza texto na foto principal). Grava em uploads/combos/<h>/montada-<ts>.jpg (nunca sobrescreve).
// - POST /agent/monitor/combos/foto-dono {itens:[{productId}], imagemBase64}: a foto do dono vira 1200×1200 (contida, fundo branco), mínimo 500 px.
// - criar aceita fotoPrincipal (só URL nossa de /images/combos/): vai em 1º; depois as fotos da capa e da película.
const PUBLIC_BASE = 'https://api.xiaomipetrolina.com.br/images';
const LADO = 1200;
const MIN_PX = 500;
const MAX_BYTES = 15 * 1024 * 1024;

const MARK = 'combos-auto-v1';
const LIMITE_DIA = (() => { const n = Number.parseInt(process.env.MDV_COMBOS_LIMITE_DIA, 10); return n >= 1 && n <= 1000 ? n : 50; })();
const FUSO = 'America/Recife';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const fail = (message, statusCode = 400, extra = {}) => Object.assign(new Error(message), { statusCode, ...extra });
const json = (v, f) => { if (v == null) return f; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return f; } };
const txt = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const semAcento = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;
const diaRecife = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const slugify = (v) => semAcento(v).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 180);
const https = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
const ehPelicula = (p) => /pel[ií]cula/i.test(`${p.name} ${p.cat || ''}`) && !/m[aá]quina|laminadora|plotter|cortadora/i.test(p.name); // ncm-auto-v2: máquina de película não é película
const ehCapa = (p) => !ehPelicula(p) && /\b(capa|capinha|case)\b/i.test(semAcento(`${p.name} ${p.cat || ''}`)) && !/teclado|fone|earbud/i.test(semAcento(p.name)); // ncm-auto-v1: capa com teclado e case de fone não são capa de celular

/** Modelos de celular citados no nome ("para Redmi Note 13 4G | Poco X6", "Compatível com Redmi 14C"). Normalizados. Puro. */
function modelosDoNome(nome) {
  let t = semAcento(nome).replace(/\bcor\s*:.*$/, ' ').replace(/\s+/g, ' ');
  const m = /(?:\bpara\b|\bcompativel com\b|\bpra\b)\s+(.+)$/.exec(t);
  if (!m) return [];
  t = m[1].replace(/\b(pro|pró)\b/g, 'pro').replace(/["']/g, ' ');
  const partes = t.split(/\s*(?:\||\/|,|;)\s*/).flatMap((x) => {
    // "redmi note 13 4g e 5g" → "redmi note 13 4g" e "redmi note 13 5g"
    const g = /^(.*?)\s+(\d)g\s+e\s+(\d)g$/.exec(x.trim());
    return g ? [`${g[1]} ${g[2]}g`, `${g[1]} ${g[3]}g`] : x.split(/\s+e\s+/);
  });
  const MARCA = /^(iphone|galaxy|redmi note|redmi|poco|moto g|moto e|moto|realme|samsung galaxy|xiaomi)\b/;
  let prefixo = '';
  const limpos = partes.map((x) => x.replace(/[^a-z0-9+ ]+/g, ' ').replace(/\s+/g, ' ').trim()).map((x) => {
    const mm = MARCA.exec(x);
    if (mm) { prefixo = mm[1]; return x; }
    return prefixo && /^\d/.test(x) ? `${prefixo} ${x}` : x; // "iphone 16 pro max / 17 pro max" → "iphone 17 pro max"
  });
  return [...new Set(limpos.filter((x) => x.length >= 3 && /\d|iphone|galaxy|redmi|poco|moto|realme/.test(x)))];
}
/** Preço do combo em centavos: soma − desconto, terminado em ,90; nunca abaixo do piso de margem. Puro. */
function precoCombo(itens, { descontoPct = 7, margemPct = 20 } = {}) {
  const soma = itens.reduce((s, i) => s + Math.round(Number(i.precoCents) || 0), 0);
  const custo = itens.reduce((s, i) => s + Math.round(Number(i.custoCents) || 0), 0);
  const alvo = soma * (1 - descontoPct / 100);
  const piso = custo > 0 ? (custo * (1 + margemPct / 100)) / 0.70 : 0;
  // maior X,90 que não passa do alvo; se isso furar o piso de margem, o menor X,90 acima do piso
  let cents = Math.floor((alvo - 90) / 100) * 100 + 90;
  if (cents < piso) cents = Math.ceil((piso - 90) / 100) * 100 + 90;
  return { precoCents: cents, somaCents: soma, custoCents: custo, descontoReal: soma > 0 ? Math.round((1 - cents / soma) * 1000) / 10 : 0, pisoMargem: cents > alvo, vale: cents < soma };
}
/** "redmi note 13 4g" → "Redmi Note 13 4G"; "iphone 16 pro max" → "iPhone 16 Pro Max". Pura. */
const modeloBonito = (m) => String(m || '').split(' ').filter(Boolean).map((w) => (w === 'iphone' ? 'iPhone' : /\d/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
/** Cor da capa no nome ("Cor:Preto" → "Preto"). Pura. */
const CORES = ['transparente', 'preto', 'preta', 'branco', 'branca', 'azul', 'verde', 'vermelho', 'vermelha', 'rosa', 'pink', 'lilás', 'lilas', 'roxo', 'roxa', 'amarelo', 'laranja', 'cinza', 'marrom', 'vinho', 'dourado', 'prata', 'bege', 'nude', 'grafite', 'salmão'];
const capitaliza = (t) => String(t || '').toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
/** Cor da capa: "Cor:Preto" no nome; sem isso, a 1ª cor conhecida no nome ("Capa Transparente …"). Vazio se não achar. Pura. */
const corDaCapa = (nome) => {
  const m = /\bcor\s*:\s*([^|/,]+)$/i.exec(String(nome || ''));
  if (m) return txt(capitaliza(m[1]), 30);
  const t = semAcento(nome);
  const achou = CORES.find((c) => new RegExp(`\\b${semAcento(c)}\\b`).test(t));
  return achou ? capitaliza(achou) : '';
};
/** Nome do combo: o modelo em comum (não a lista inteira da película) e a cor da capa. Pura. */
const nomeCombo = (modelo, cor = '') => txt(`Kit Película + Capa para ${modeloBonito(modelo)}${cor ? ` · Capa ${cor}` : ''}`, 120);
const skuCombo = (a, b, q = 1) => txt(`CB${q > 1 ? q : ''}-${a}-${b}`, 60).replace(/\s+/g, ''); // combos-cores-v1: CB3- = 3 películas
// combos-cores-v1: a quantidade entra na chave ("<id>x3"); × 1 fica só o id (igual aos combos antigos)
const { pesoBrutoKit, pesoLiquidoKit } = require('./pesoKit.cjs'); // peso-kit-pelicula-v1
const chaveCombo = (ids, qtd = {}) => [...ids].map((id) => `${id}${Number(qtd[id]) > 1 ? `x${Number(qtd[id])}` : ''}`).sort().join('+');

function payloadBling(base, { componentes, nome, sku, precoCents, descricaoCurta, pesoLiquido, pesoBruto }) {
  const trib = base.tributacao || {};
  const p = {
    nome: txt(nome, 120), codigo: sku, preco: Math.round(Number(precoCents)) / 100, tipo: 'P', situacao: 'A', formato: 'E',
    unidade: txt(base.unidade || 'UN', 6) || 'UN', pesoLiquido: r3(pesoLiquido), pesoBruto: r3(pesoBruto), volumes: 1, itensPorCaixa: 1,
    descricaoCurta: txt(descricaoCurta, 2000),
    tributacao: { origem: Number.isInteger(Number(trib.origem)) ? Number(trib.origem) : 0, ...(trib.ncm ? { ncm: trib.ncm } : {}), ...(trib.cest ? { cest: trib.cest } : {}) },
    estrutura: { tipoEstoque: 'V', lancamentoEstoque: '', componentes: componentes.map((c) => ({ produto: { id: Number(c.blingId) }, quantidade: Math.max(1, Math.trunc(Number(c.quantidade) || 1)) })) },
  };
  if (base.categoria?.id) p.categoria = { id: Number(base.categoria.id) };
  if (base.dimensoes && typeof base.dimensoes === 'object') p.dimensoes = { ...base.dimensoes };
  return p;
}
function ehComboCerto(detalhe, blingIds) { // blingIds: ['10', '20'] (× 1) ou [{id, quantidade}]
  const c = detalhe?.estrutura?.componentes || [];
  const a = c.map((x) => `${x?.produto?.id}:${Number(x?.quantidade)}`).sort().join(',');
  const b = blingIds.map((x) => (typeof x === 'object' ? `${x.id}:${Number(x.quantidade) || 1}` : `${x}:1`)).sort().join(',');
  return detalhe?.formato === 'E' && a === b;
}
function motivoBling(resp) {
  const e = resp?.json?.error || resp?.json || {};
  const campos = (Array.isArray(e.fields) ? e.fields : []).map((f) => txt(f?.msg || f?.message || f?.element, 140)).filter(Boolean);
  return [txt(e.description || e.message || e.type || resp?.text || `Bling respondeu ${resp?.status}`, 300), ...campos].join(' · ').slice(0, 600);
}

// combos-ncm-v1 (09/12/2026, dono: "vamos ajustando os NCM dos produtos quando achar algum divergente"): com a nota desmembrada
// (cada peça com o NCM dela), NCM errado vira nota errada. Película: vidro/filme (7003, 7007, 3919, 3920, 3921); capa: plástico,
// estojo ou borracha (3926, 4202, 3920, 3919, 3921, 4016). Fora disso (ex.: 8517.12.32 = celular), a peça fica fora do combo e vai
// para a lista de divergentes, que a Cora mostra ao dono para corrigir no Bling.
const NCM_OK = { pel: ['7003', '7007', '3919', '3920', '3921'], capa: ['3926', '4202', '3920', '3919', '3921', '4016'] };
/** NCM coerente com o tipo da peça? Pura. */
const ncmCoerente = (tipo, ncm) => { const d = String(ncm || '').replace(/\D/g, ''); return d.length === 8 && (NCM_OK[tipo] || []).some((x) => d.startsWith(x)); };

/** Pasta do combo (estável pelos produtos): uploads/combos/<12 hex>. Pura. */
const pastaCombo = (chave) => crypto.createHash('sha1').update(String(chave)).digest('hex').slice(0, 12);
/** A URL é uma foto de combo nossa? Pura. */
const ehFotoCombo = (u, base = PUBLIC_BASE) => typeof u === 'string' && u.startsWith(`${base}/combos/`) && !u.includes('..');
/** SVG do "+" do meio (círculo cinza-claro, sinal cinza-escuro). Puro. */
const svgMais = (lado = LADO) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}">
  <circle cx="${lado / 2}" cy="${lado / 2}" r="${Math.round(lado * 0.045)}" fill="#f1f1f1" stroke="#d0d0d0" stroke-width="3"/>
  <rect x="${lado / 2 - Math.round(lado * 0.025)}" y="${lado / 2 - 5}" width="${Math.round(lado * 0.05)}" height="10" rx="5" fill="#555"/>
  <rect x="${lado / 2 - 5}" y="${lado / 2 - Math.round(lado * 0.025)}" width="10" height="${Math.round(lado * 0.05)}" rx="5" fill="#555"/></svg>`);

function createComboAuto({ pool, bling = null, now = () => Date.now(), logger = console, limiteDia = LIMITE_DIA,
  sharp = null, uploadsDir = null, publicBase = PUBLIC_BASE, fetchImpl = globalThis.fetch, fsImpl = fs } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error(`${MARK}: falta pool`);
  const q = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
  let pronto = null;
  const ensure = () => (pronto ||= pool.query(`CREATE TABLE IF NOT EXISTS mdv_combos_criados (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, chave VARCHAR(200) NOT NULL, sku VARCHAR(100) NOT NULL, bling_id VARCHAR(40) NULL,
      combo_product_id CHAR(36) NULL, preco_cents INT NULL, estado VARCHAR(20) NOT NULL, erro TEXT NULL, proposta VARCHAR(40) NULL,
      aprovado_por VARCHAR(120) NULL, aprovado_em VARCHAR(40) NULL, dia CHAR(10) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_combos_chave (chave), KEY idx_combos_dia (dia)) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { pronto = null; throw e; }));

  /** Combos que já existem no MdV (product_combos de vários filhos): chave dos filhos. */
  async function chavesExistentes() {
    const rows = await q(`SELECT pc.combo_product_id, GROUP_CONCAT(CONCAT(pc.child_product_id, IF(pc.quantity > 1, CONCAT('x', pc.quantity), '')) ORDER BY pc.child_product_id SEPARATOR '+') AS filhos
      FROM product_combos pc JOIN products k ON k.id = pc.combo_product_id WHERE k.status = 'active' GROUP BY pc.combo_product_id`);
    return new Set(rows.map((r) => String(r.filhos || '')));
  }

  /**
   * combos-cores-v1 (09/12/2026, dono: "não dá para fazer para o anúncio pegar todas as cores de capas?"; "3 películas é bom para o usuário
   * comum"): UMA sugestão por celular — N películas (padrão 3) + 1 capa, com TODAS as cores de capa em estoque. Cada cor vira um combo
   * (composição) e um item no ML com o mesmo family_name (o ML junta as cores numa página com o seletor de cor, categoria Capas).
   * Preço igual em todas as cores (pela capa mais cara): soma − desconto, terminando em ,90, nunca abaixo da margem.
   * Estoque de cada cor = min(películas ÷ N, capas da cor); no ML no máximo `maxPorCor` (padrão 3).
   */
  async function sugestoes(query = {}) {
    const limite = Math.min(20, Math.max(1, Number.parseInt(query.limite, 10) || 5));
    const descontoPct = Math.min(30, Math.max(0, Number(query.desconto) || 7));
    const margemPct = Math.min(300, Math.max(0, Number(query.margem) || 20));
    const qtdPel = Math.min(5, Math.max(1, Number.parseInt(query.qtdPelicula, 10) || 3));
    const maxPorCor = Math.min(50, Math.max(1, Number.parseInt(query.maxPorCor, 10) || 3));
    const excluir = new Set(String(query.excluir || '').split(',').map((x) => x.trim()).filter(Boolean));
    const rows = await q(`SELECT p.id, p.sku, p.name, p.stock_quantity, p.price_retail, p.price_cost, p.bling_id, p.images, p.image_url, p.ncm, c.name AS cat
      FROM products p LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.status = 'active' AND COALESCE(p.is_combo,0) = 0 AND COALESCE(p.is_parent,0) = 0 AND COALESCE(p.is_virtual,0) = 0 AND COALESCE(p.is_gift,0) = 0
        AND p.stock_quantity > 0 AND p.price_retail > 0 AND TRIM(COALESCE(p.sku,'')) <> '' AND p.bling_id REGEXP '^[0-9]+$'
        AND (p.name LIKE '%pel%cula%' OR p.name LIKE '%capa%' OR p.name LIKE '%capinha%' OR c.name LIKE '%pel%cula%' OR c.name LIKE '%capa%' OR c.name LIKE '%capinha%')
        AND p.name NOT LIKE 'kit %'`);
    const porModelo = new Map(); // modelo → { pel, capas: Map(id → row) }
    const divergentes = []; // combos-ncm-v1
    for (const r of rows) {
      const tipo = ehPelicula(r) ? 'pel' : ehCapa(r) ? 'capa' : null;
      if (!tipo) continue;
      if (!ncmCoerente(tipo, r.ncm)) { divergentes.push({ productId: String(r.id), sku: txt(r.sku, 60), nome: txt(r.name, 120), tipo: tipo === 'pel' ? 'película' : 'capa', ncm: txt(r.ncm, 20) || '(vazio)', estoque: Number(r.stock_quantity) || 0 }); continue; }
      for (const m of modelosDoNome(r.name)) {
        const e = porModelo.get(m) || { pel: null, capas: new Map() };
        if (tipo === 'pel') { if (Number(r.stock_quantity) >= qtdPel && (!e.pel || Number(r.stock_quantity) > Number(e.pel.stock_quantity))) e.pel = r; }
        else e.capas.set(String(r.id), r);
        porModelo.set(m, e);
      }
    }
    const existentes = await chavesExistentes();
    const item = (r, n = 1) => ({ productId: String(r.id), sku: txt(r.sku, 60), nome: txt(r.name, 160), estoque: Number(r.stock_quantity) || 0, quantidade: n,
      precoCents: Math.round(Number(r.price_retail) || 0), custoCents: Math.round(Number(r.price_cost) || 0),
      fotos: (Array.isArray(json(r.images, [])) ? json(r.images, []) : []).filter((u) => typeof u === 'string' && https(u)).slice(0, 4) });
    const out = [];
    const capasUsadas = new Set(); // uma capa entra em um celular só (o de mais estoque vem primeiro)
    const ordem = [...porModelo].filter(([, e]) => e.pel && e.capas.size).sort((a, b) => Number(b[1].pel.stock_quantity) - Number(a[1].pel.stock_quantity));
    for (const [modelo, e] of ordem) {
      const chave = `familia:${e.pel.id}:${modelo}`;
      if (excluir.has(chave)) continue;
      const pel = item(e.pel, qtdPel);
      const cores = [];
      const vistasCor = new Set();
      for (const c of [...e.capas.values()].sort((a, b) => Number(b.stock_quantity) - Number(a.stock_quantity))) {
        if (capasUsadas.has(String(c.id))) continue;
        const chaveCor = chaveCombo([e.pel.id, c.id], { [e.pel.id]: qtdPel });
        if (existentes.has(chaveCor) || excluir.has(chaveCor)) continue;
        const cor = corDaCapa(c.name);
        if (!cor) continue; // sem cor no nome não dá para o seletor de cor do ML
        if (vistasCor.has(cor.toLowerCase())) continue; // duas capas da mesma cor: fica a de mais estoque
        vistasCor.add(cor.toLowerCase());
        const estoque = Math.min(Math.floor(pel.estoque / qtdPel), Number(c.stock_quantity) || 0);
        if (estoque < 1) continue;
        cores.push({ cor, chave: chaveCor, capa: item(c), estoque, noMl: Math.min(estoque, maxPorCor), sku: skuCombo(e.pel.sku, c.sku, qtdPel) });
        if (cores.length >= 10) break;
      }
      // a película é dividida entre as cores: com K kits de película, entram no máximo K cores e o ML mostra, somado, até K
      const kits = Math.floor(pel.estoque / qtdPel);
      cores.splice(Math.max(1, kits));
      let sobra = kits;
      for (const x of cores) x.noMl = 0;
      for (let volta = 0; sobra > 0 && volta < 100; volta++) for (const x of cores) { if (sobra > 0 && x.noMl < Math.min(x.estoque, maxPorCor)) { x.noMl++; sobra--; } }
      for (const x of cores) x.noMl = Math.max(1, x.noMl);
      if (!cores.length) continue;
      const capaMax = cores.reduce((m, x) => (x.capa.precoCents > m.precoCents ? x.capa : m), cores[0].capa);
      const preco = precoCombo([{ precoCents: pel.precoCents * qtdPel, custoCents: pel.custoCents * qtdPel }, capaMax], { descontoPct, margemPct });
      if (!preco.vale || preco.descontoReal < 3) continue; // com a margem mínima sairia mais caro (ou quase igual) que separado
      for (const x of cores) capasUsadas.add(x.capa.productId);
      const titulo = txt(`Kit ${qtdPel > 1 ? `${qtdPel} Películas` : 'Película'} + Capa para ${modeloBonito(modelo)}`, 120);
      out.push({ chave, modelo, nome: titulo, titulo, qtdPelicula: qtdPel, pelicula: pel, cores, ...preco, estoque: cores.reduce((s, x) => s + x.estoque, 0), maxPorCor });
    }
    out.sort((a, b) => b.cores.length - a.cores.length || b.estoque - a.estoque || a.modelo.localeCompare(b.modelo));
    divergentes.sort((a, b) => b.estoque - a.estoque || a.sku.localeCompare(b.sku));
    return { itens: out.slice(0, limite), total: out.length, descontoPct, margemPct, qtdPelicula: qtdPel, maxPorCor, ncmDivergentes: divergentes.slice(0, 100), ncmDivergentesTotal: divergentes.length };
  }

  async function itemDoMdv(productId) {
    const [p] = await q(`SELECT id, sku, name, bling_id, status, is_combo, is_parent, is_virtual, is_gift, stock_quantity, price_cost, images, image_url,
        description, category_id, brand, brand_id, dimensions, weight_kg, ncm, cest, origin, warranty_type, warranty_template_id FROM products WHERE id = ?`, [productId]);
    if (!p) throw fail('Item do combo não encontrado no MdV.', 404);
    if (p.status !== 'active') throw fail(`"${txt(p.name, 60)}" não está ativo.`, 409);
    if (Number(p.is_combo) || Number(p.is_parent) || Number(p.is_virtual) || Number(p.is_gift)) throw fail(`"${txt(p.name, 60)}" é kit, pai, virtual ou brinde.`, 409);
    if (!String(p.sku || '').trim()) throw fail(`"${txt(p.name, 60)}" não tem SKU.`, 409);
    if (!/^\d+$/.test(String(p.bling_id || ''))) throw fail(`"${txt(p.name, 60)}" não está ligado ao Bling (sem bling_id).`, 409);
    if (!(Number(p.stock_quantity) > 0)) throw fail(`"${txt(p.name, 60)}" está sem estoque.`, 409);
    return p;
  }
  async function blingGet(path) {
    const r = await bling.get(path);
    if (!r || r.status === 401) throw fail('O Bling não aceitou o acesso (reconectar o Bling no MdV).', 502);
    return r;
  }

  // combos-familia-v1 (10/12/2026, dono: "kit de película com 1 capa gera vários cards… pode ser 1 card com as variações de cor" / "faça nos kits
  // e nos combos" / "tem que ter cuidado para não dar anúncio duplicado"): o combo de uma cor nova entra como variação (Cor) do produto pai da
  // família no Bling e no MdV (1 card). Sem pai e com outra cor já criada: nasce o pai com as cores. Falha aqui não desfaz o combo (fica no log).
  const corDoNome = (n) => { const s = String(n || ''); return txt(s.includes(' Cor:') ? s.slice(s.indexOf(' Cor:') + 5) : s.includes(' · ') ? s.slice(s.lastIndexOf(' · ') + 3).replace(/^Capa\s+/i, '') : '', 40); };
  const baseDoNome = (n) => { const s = String(n || ''); return txt(s.includes(' Cor:') ? s.slice(0, s.indexOf(' Cor:')) : s.includes(' · ') ? s.slice(0, s.lastIndexOf(' · ')) : s, 120); };
  async function juntarNaFamilia(comboProductId) {
    if (typeof bling?.put !== 'function') return { familia: 'sem PUT do Bling nesta API' };
    const [k] = await q('SELECT id, sku, name, bling_id, parent_id, specs FROM products WHERE id = ?', [comboProductId]);
    if (!k || k.parent_id || !/^\d+$/.test(String(k.bling_id || ''))) return { familia: k?.parent_id ? 'já está na família' : 'sem bling_id' };
    const base = baseDoNome(k.name);
    if (!base || base === k.name) return { familia: 'nome sem cor' };
    let [pai] = await q("SELECT id, sku, bling_id FROM products WHERE is_parent = 1 AND status = 'active' AND name = ? LIMIT 1", [base]);
    const irmaos = await q(`SELECT id, sku, name, bling_id, specs FROM products WHERE status = 'active' AND COALESCE(is_combo, 0) = 1 AND id <> ?
      AND (name LIKE ? OR name LIKE ?) AND ${pai ? 'parent_id = ?' : 'parent_id IS NULL'}`, [k.id, `${base} · %`, `${base} Cor:%`, ...(pai ? [pai.id] : [])]);
    if (!pai && !irmaos.length) return { familia: 'cor única por enquanto' };
    const membros = [...irmaos, k].filter((x) => /^\d+$/.test(String(x.bling_id || '')));
    const cor = (x) => json(x.specs, {})?.color || corDoNome(x.name) || String(x.sku);
    const filhos = [];
    for (const [i, x] of membros.entries()) {
      const d = await blingGet(`produtos/${encodeURIComponent(x.bling_id)}`);
      if (d.status !== 200 || !d.json?.data?.id) throw new Error(`não li ${x.sku} no Bling: ${motivoBling(d)}`);
      const { variacoes, ...dd } = d.json.data;
      const { estoque: _es, ...semEstoque } = dd;
      filhos.push({ ...semEstoque, midia: midiaPreservada(dd), variacao: { nome: `Cor:${cor(x)}`, ordem: i + 1 } }); // bling-midia-v1: o PUT do pai não apaga a foto de cada cor
    }
    const { id: _i, variacoes: _v, variacao: _va, estrutura: _e, codigo: _c, ...corpoBase } = filhos[0];
    const corpoPai = { ...corpoBase, nome: base, formato: 'V', tipo: 'P', situacao: 'A' };
    let paiBling = pai ? String(pai.bling_id) : null;
    if (paiBling) {
      const atual = await blingGet(`produtos/${encodeURIComponent(paiBling)}`);
      if (atual.status !== 200 || !atual.json?.data?.id) throw new Error(`não li o pai ${pai.sku} no Bling`);
      const fora = (atual.json?.data?.variacoes || []).filter((v) => !filhos.some((f) => String(f.id) === String(v.id)));
      if (fora.length) throw new Error(`o pai ${pai.sku} no Bling tem variação fora do MdV: ${fora.map((v) => v.codigo).join(', ')}`); // sem ela o PUT apagaria
      const r = await bling.put(`produtos/${encodeURIComponent(paiBling)}`, { ...corpoPai, ...(temFoto(atual.json.data) ? { midia: midiaPreservada(atual.json.data) } : {}), codigo: pai.sku, variacoes: filhos });
      if (!(r && r.status === 200)) throw new Error(`o Bling recusou a cor nova no pai: ${motivoBling(r)}`);
    } else {
      const codigo = txt(`${String(k.sku).split('-').slice(0, 2).join('-')}-F${slugify(base).replace(/-/g, '').slice(-8).toUpperCase()}`, 60);
      const r = await bling.post('produtos', { ...corpoPai, codigo, variacoes: filhos });
      paiBling = r?.json?.data?.id ? String(r.json.data.id) : null;
      if (!paiBling) throw new Error(`o Bling recusou o pai da família: ${motivoBling(r)}`);
      const id = crypto.randomUUID();
      await pool.query(`INSERT INTO products (id, name, slug, sku, bling_id, is_parent, is_combo, status, track_inventory, images, image_url, category_id, brand, brand_id, description,
          dimensions, weight_kg, ncm, cest, origin, warranty_type, warranty_template_id, offer_visibility, shopee_strategy, price_retail, price_cost, stock_quantity)
        SELECT ?, ?, ?, ?, ?, 1, 0, 'active', 1, images, image_url, category_id, brand, brand_id, description, dimensions, weight_kg, ncm, cest, origin, warranty_type,
          warranty_template_id, 'visible', 'variation', price_retail, 0, 0 FROM products WHERE id = ?`, [id, base, `${slugify(base)}-familia`, codigo, paiBling, k.id]);
      pai = { id, sku: codigo, bling_id: paiBling };
    }
    for (const x of membros) {
      const sp = { ...json(x.specs, {}), color: cor(x) };
      await pool.query("UPDATE products SET parent_id = ?, bling_parent_id = ?, shopee_strategy = 'variation', specs = ? WHERE id = ?", [pai.id, paiBling, JSON.stringify(sp), x.id]);
    }
    return { familia: 'ok', paiId: pai.id, paiSku: pai.sku, cores: membros.length };
  }

  async function criar(body = {}) {
    if (!bling || typeof bling.get !== 'function' || typeof bling.post !== 'function') throw fail('Bling indisponível nesta API.', 503);
    await ensure();
    const ids = [...new Set((Array.isArray(body.itens) ? body.itens : []).map((i) => String(i?.productId || '').trim()))];
    // combos-cores-v1 (dono 09/12: "3 películas é bom para o usuário comum"): quantidade de cada item (1 a 10)
    const qtd = Object.fromEntries((Array.isArray(body.itens) ? body.itens : []).map((i) => [String(i?.productId || '').trim(), Math.min(10, Math.max(1, Math.trunc(Number(i?.quantidade) || 1)))]));
    const precoCents = Math.round(Number(body.precoCents));
    const modo = body.modo === 'criar' ? 'criar' : 'validar';
    if (ids.length < 2 || ids.length > 5 || !ids.every((x) => UUID.test(x))) throw fail('Combo precisa de 2 a 5 produtos (productId).');
    if (!(precoCents > 0 && precoCents < 10000000)) throw fail('precoCents inválido.');
    const ap = body.aprovacao || {};
    if (modo === 'criar' && !(txt(ap.por) && txt(ap.em) && txt(ap.proposta))) throw fail('Criar combo só com a aprovação do dono registrada (por, em, proposta).', 403);
    const itens = [];
    for (const id of ids) itens.push(await itemDoMdv(id));
    const chave = chaveCombo(ids, qtd);
    const qOf = (it) => qtd[String(it.id)] || 1;
    const pel = itens.find(ehPelicula) || itens[0];
    const capa = itens.find((x) => x !== pel) || itens[1];
    // combos-ncm-v1: a nota sai desmembrada (cada peça com o NCM dela): NCM fora do tipo não entra no combo
    for (const [it, tipo] of [[pel, 'pel'], [capa, 'capa']]) if (!ncmCoerente(tipo, it.ncm)) throw fail(`"${txt(it.name, 60)}" está com NCM ${txt(it.ncm, 20) || 'vazio'}, que não é de ${tipo === 'pel' ? 'película' : 'capa'}: corrija no Bling antes.`, 409);
    const comum = modelosDoNome(pel.name).find((m) => modelosDoNome(capa.name).includes(m)) || modelosDoNome(capa.name)[0] || '';
    const nome = txt(body.nome, 120) || nomeCombo(comum, corDaCapa(capa.name));
    const sku = skuCombo(pel.sku, capa.sku, qOf(pel));
    const [feito] = await q("SELECT * FROM mdv_combos_criados WHERE chave = ? AND estado = 'criado' ORDER BY id DESC LIMIT 1", [chave]);
    const estoque = Math.min(...itens.map((i) => Math.floor((Number(i.stock_quantity) || 0) / qOf(i))));
    if (feito) return { ok: true, jaExistia: true, sku: feito.sku, blingId: feito.bling_id, comboProductId: feito.combo_product_id, nome, estoque };
    if ((await chavesExistentes()).has(chave)) throw fail('Já existe um combo ativo no MdV com estes mesmos produtos.', 409);
    const [noMdv] = await q('SELECT id, name, is_combo FROM products WHERE UPPER(TRIM(sku)) = UPPER(?) LIMIT 1', [sku]);
    if (noMdv && !Number(noMdv.is_combo)) throw fail(`SKU ${sku} já é usado no MdV por "${txt(noMdv.name, 80)}".`, 409);
    if (modo === 'criar') {
      const [[c]] = await pool.query("SELECT COUNT(*) AS n FROM mdv_combos_criados WHERE dia = ? AND estado IN ('criado', 'mdv-falhou')", [diaRecife(now())]);
      if (Number(c?.n) >= limiteDia) throw fail(`Trava de segurança: ${limiteDia} combos criados hoje. Fica para amanhã.`, 429);
    }
    const detalhes = [];
    for (const it of itens) {
      const d = await blingGet(`produtos/${encodeURIComponent(it.bling_id)}`);
      if (d.status !== 200 || !d.json?.data?.id) throw fail(`Não li "${txt(it.name, 60)}" no Bling: ${motivoBling(d)}`, 502);
      if (d.json.data.formato === 'V' || d.json.data.formato === 'E') throw fail(`"${txt(it.name, 60)}" no Bling tem formato ${d.json.data.formato} (precisa ser simples ou variação).`, 409);
      detalhes.push(d.json.data);
    }
    const base = detalhes[itens.indexOf(capa)] || detalhes[0];
    const busca = await blingGet(`produtos?codigos%5B%5D=${encodeURIComponent(sku)}`);
    if (busca.status !== 200) throw fail(`Não consegui conferir o SKU ${sku} no Bling: ${motivoBling(busca)}`, 502);
    let blingId = null; let adotado = false;
    const achado = (busca.json?.data || [])[0];
    if (achado?.id) {
      const d2 = await blingGet(`produtos/${encodeURIComponent(achado.id)}`);
      if (!ehComboCerto(d2.json?.data, itens.map((i) => ({ id: String(i.bling_id), quantidade: qOf(i) })))) throw fail(`SKU ${sku} já existe no Bling ("${txt(achado.nome, 80)}") e não é este combo.`, 409);
      blingId = String(achado.id); adotado = true;
    }
    const descricaoCurta = ['Kit com:', ...itens.map((i) => `- ${qOf(i)}x ${txt(i.name, 150)}`)].join('\n');
    const payload = payloadBling(base, { componentes: itens.map((i) => ({ blingId: i.bling_id, quantidade: qOf(i) })), nome, sku, precoCents, descricaoCurta,
      pesoLiquido: pesoLiquidoKit(itens.map((i, k) => ({ nome: i.name, peso: detalhes[k].pesoLiquido, q: qOf(i) }))), pesoBruto: pesoBrutoKit(itens.map((i, k) => ({ nome: i.name, peso: detalhes[k].pesoBruto, q: qOf(i) }))) });
    if (modo === 'validar') return { ok: true, validar: true, sku, nome, adotaria: adotado ? blingId : null, payload, estoque };
    const reg = (estado, extra = {}) => pool.query(`INSERT INTO mdv_combos_criados (chave, sku, bling_id, combo_product_id, preco_cents, estado, erro, proposta, aprovado_por, aprovado_em, dia)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [chave, sku, extra.blingId || null, extra.comboProductId || null, precoCents, estado, extra.erro || null, txt(ap.proposta, 40), txt(ap.por, 120), txt(ap.em, 40), diaRecife(now())]);
    if (!blingId) {
      const r = await bling.post('produtos', payload);
      const id = r?.json?.data?.id;
      if (!(r && (r.status === 200 || r.status === 201) && id)) { const motivo = motivoBling(r); await reg('bling-falhou', { erro: motivo }); throw fail(`O Bling recusou o combo: ${motivo}`, 422, { bling: true }); }
      blingId = String(id);
    }
    const comboProductId = noMdv ? String(noMdv.id) : crypto.randomUUID();
    try {
      if (noMdv) await pool.query("UPDATE products SET bling_id = COALESCE(NULLIF(bling_id, ''), ?) WHERE id = ?", [blingId, comboProductId]);
      else {
        const principal = ehFotoCombo(body.fotoPrincipal, publicBase) ? [body.fotoPrincipal] : []; // combos-foto-v1: a montada ou a do dono em 1º
        const capaPrimeiro = [capa, ...itens.filter((i) => i !== capa)];
        const fotos = [...principal, ...capaPrimeiro.flatMap((i) => fotosDe(i).slice(0, 3))].filter((u, k, a) => a.indexOf(u) === k).slice(0, 8);
        const dims = json(capa.dimensions, null);
        const peso = pesoBrutoKit(itens.map((i) => ({ nome: i.name, peso: i.weight_kg, q: qOf(i) }))); // peso-kit-pelicula-v1
        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();
          await conn.query(`INSERT INTO products (id, name, slug, sku, bling_id, is_combo, combo_discount_type, combo_discount_value, price_retail, price_cost,
              status, track_inventory, images, image_url, category_id, brand, brand_id, description, dimensions, weight_kg, ncm, cest, origin,
              warranty_type, warranty_template_id, offer_type, offer_parent_product_id, offer_visibility, shopee_strategy, stock_quantity)
            VALUES (?,?,?,?,?,1,NULL,0,?,?,'active',1,?,?,?,?,?,?,?,?,?,?,?,?,?,'product_combo',NULL,'visible','separate_item',0)`,
          [comboProductId, nome, `${slugify(nome)}-${slugify(sku)}`, sku, blingId, precoCents, itens.reduce((s, i) => s + Math.round(Number(i.price_cost) || 0) * qOf(i), 0),
            JSON.stringify(fotos), fotos[0] || capa.image_url || null, capa.category_id || null, capa.brand || null, capa.brand_id || null,
            descricaoCurta, dims ? JSON.stringify(dims) : null, peso ? r3(peso) : null, capa.ncm || null, capa.cest || null, capa.origin || null,
            capa.warranty_type || null, capa.warranty_template_id || null]);
          for (const it of itens) await conn.query(`INSERT INTO product_combos (id, combo_product_id, child_product_id, quantity, component_type, group_key, parent_product_id, group_label)
            VALUES (?, ?, ?, ?, 'fixed', NULL, NULL, NULL)`, [crypto.randomUUID(), comboProductId, it.id, qOf(it)]);
          await conn.commit();
        } catch (e) { await conn.rollback().catch(() => {}); throw e; } finally { conn.release(); }
      }
    } catch (e) {
      const motivo = `combo criado no Bling (${blingId}) mas não entrou no MdV: ${txt(e?.message || e, 200)}. Repetir adota o do Bling.`;
      await reg('mdv-falhou', { blingId, erro: motivo });
      throw fail(motivo, 502);
    }
    await reg('criado', { blingId, comboProductId });
    logger.info?.(`[${MARK}] combo ${sku} criado (Bling ${blingId}${adotado ? ', adotado' : ''}; MdV ${comboProductId})`);
    let familia = null; // combos-familia-v1
    try { familia = await juntarNaFamilia(comboProductId); } catch (e) { familia = { familia: 'falhou', erro: txt(e?.message || e, 200) }; logger.warn?.(`[combos-familia-v1] ${sku}: ${familia.erro}`); }
    return { ok: true, sku, nome, blingId, adotado, comboProductId, estoque, familia };
  }

  const branco = { r: 255, g: 255, b: 255, alpha: 1 };
  /** Bytes da 1ª foto de um produto: do disco se for nossa (/images/), senão baixa (https, até 15 MB). */
  async function bytesDaFoto(url) {
    if (uploadsDir && String(url).startsWith(`${publicBase}/`)) {
      const rel = decodeURIComponent(String(url).slice(publicBase.length + 1).split('?')[0]);
      const p = path.resolve(uploadsDir, rel);
      if (p.startsWith(path.resolve(uploadsDir) + path.sep) && fsImpl.existsSync(p)) return fsImpl.readFileSync(p);
    }
    if (!https(url) || typeof fetchImpl !== 'function') throw fail('Foto do produto fora do ar.', 422);
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw fail(`Não baixei a foto (${r.status}).`, 422);
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length > MAX_BYTES) throw fail('Foto do produto grande demais.', 422);
    return b;
  }
  const fotosDe = (p) => [...(Array.isArray(json(p.images, [])) ? json(p.images, []) : []), p.image_url].filter((u) => typeof u === 'string' && https(u));
  /** Uma metade da foto: o produto recortado (trim do fundo) e contido em larg×alt, fundo branco. */
  async function metade(url, larg, alt) {
    const b = await bytesDaFoto(url);
    let img = sharp(b).flatten({ background: branco });
    try { const t = await img.clone().trim({ threshold: 18 }).toBuffer(); img = sharp(t); } catch { /* sem borda para cortar */ }
    return img.resize(larg, alt, { fit: 'contain', background: branco }).jpeg({ quality: 92 }).toBuffer();
  }
  function gravar(chave, nome, buffer) {
    if (!uploadsDir) throw fail('Pasta de fotos indisponível nesta API.', 503);
    const h = pastaCombo(chave);
    const dir = path.join(uploadsDir, 'combos', h);
    fsImpl.mkdirSync(dir, { recursive: true });
    const arquivo = `${nome}-${now().toString(36)}-${crypto.randomBytes(3).toString('hex')}.jpg`;
    fsImpl.writeFileSync(path.join(dir, arquivo), buffer, { flag: 'wx' }); // nunca sobrescreve
    return `${publicBase}/combos/${h}/${arquivo}`;
  }
  async function itensDaFoto(body) {
    const ids = [...new Set((Array.isArray(body.itens) ? body.itens : []).map((i) => String(i?.productId || '').trim()))];
    if (ids.length < 2 || ids.length > 5 || !ids.every((x) => UUID.test(x))) throw fail('Combo precisa de 2 a 5 produtos (productId).');
    const itens = [];
    for (const id of ids) {
      const [p] = await q('SELECT id, name, images, image_url, category_id FROM products WHERE id = ?', [id]);
      if (!p) throw fail('Item do combo não encontrado no MdV.', 404);
      const [c] = p.category_id ? await q('SELECT name FROM categories WHERE id = ?', [p.category_id]) : [];
      itens.push({ ...p, cat: c?.name || '' });
    }
    return { itens, chave: chaveCombo(ids) };
  }
  async function fotoMontada(body = {}) {
    if (!sharp) throw fail('Leitor de imagem indisponível no servidor.', 503);
    const { itens, chave } = await itensDaFoto(body);
    const capa = itens.find(ehCapa) || itens[0];
    const pel = itens.find((x) => x !== capa && ehPelicula(x)) || itens.find((x) => x !== capa);
    const [uc, up] = [fotosDe(capa)[0], fotosDe(pel)[0]];
    if (!uc || !up) throw fail('Um dos produtos está sem foto.', 422);
    const larg = Math.round(LADO * 0.44), alt = Math.round(LADO * 0.8), y = Math.round((LADO - alt) / 2);
    // combos-cores-v1: a película aparece UMA vez (empilhar 3 ficou confuso: a foto da película costuma ter um celular junto);
    // "3 Películas" vai no título. O dono pode trocar a foto principal pela dele.
    const [a, b] = [await metade(uc, larg, alt), await metade(up, larg, alt)];
    const out = await sharp({ create: { width: LADO, height: LADO, channels: 3, background: branco } })
      .composite([{ input: a, left: Math.round(LADO * 0.04), top: y }, { input: b, left: LADO - larg - Math.round(LADO * 0.04), top: y }, { input: svgMais(LADO), left: 0, top: 0 }])
      .jpeg({ quality: 90 }).toBuffer();
    return { ok: true, url: gravar(chave, 'montada', out), lado: LADO, chave };
  }
  async function fotoDono(body = {}) {
    if (!sharp) throw fail('Leitor de imagem indisponível no servidor.', 503);
    const { chave } = await itensDaFoto(body);
    const b64 = String(body.imagemBase64 || '').replace(/^data:image\/[a-z+]+;base64,/i, '');
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length) throw fail('Imagem vazia.');
    if (buf.length > MAX_BYTES) throw fail('Imagem maior que 15 MB.');
    let meta;
    try { meta = await sharp(buf).metadata(); } catch { throw fail('Não consegui ler a imagem: envie JPG, PNG ou WEBP.'); }
    if (!['jpeg', 'png', 'webp'].includes(meta.format)) throw fail('Envie JPG, PNG ou WEBP.');
    if (Math.min(meta.width || 0, meta.height || 0) < MIN_PX) throw fail(`A imagem precisa ter pelo menos ${MIN_PX} px de cada lado (tem ${meta.width}×${meta.height}).`);
    const out = await sharp(buf).rotate().flatten({ background: branco }).resize(LADO, LADO, { fit: 'contain', background: branco }).jpeg({ quality: 90 }).toBuffer();
    return { ok: true, url: gravar(chave, 'dono', out), lado: LADO, chave, original: { largura: meta.width, altura: meta.height } };
  }

  function register(fastify, { authorize }) {
    if (typeof authorize !== 'function') throw new Error(`${MARK}: falta authorize`);
    const rota = (fn, de) => async (req, reply) => {
      if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
      reply.header('Cache-Control', 'no-store');
      try { return await fn(de === 'body' ? (req.body || {}) : (req.query || {})); } catch (error) {
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message, ...(error.bling ? { bling: true } : {}) });
        logger.error?.(`[${MARK}] falhou:`, txt(error?.message || error, 200));
        return reply.code(500).send({ error: 'Falha na rota de combos.' });
      }
    };
    fastify.get('/agent/monitor/combos/sugestoes', rota(sugestoes, 'query'));
    fastify.post('/agent/monitor/combos/criar', rota(criar, 'body'));
    fastify.post('/agent/monitor/combos/foto', rota(fotoMontada, 'body'));
    fastify.post('/agent/monitor/combos/foto-dono', rota(fotoDono, 'body'));
  }
  return { sugestoes, criar, juntarNaFamilia, fotoMontada, fotoDono, register, ensure };
}

module.exports = { MARK, LIMITE_DIA, ncmCoerente, createComboAuto, modelosDoNome, modeloBonito, corDaCapa, precoCombo, payloadBling, ehComboCerto, skuCombo, chaveCombo, nomeCombo, pastaCombo, ehFotoCombo, svgMais };
