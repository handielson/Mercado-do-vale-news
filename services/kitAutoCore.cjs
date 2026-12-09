'use strict';

// kits-auto-v1 (08/12/2026, pedido do dono 21:29–21:38): kits automáticos para produtos com estoque acima de 5 unidades.
// Núcleo PURO (sem banco e sem API), testado em tmp-tests/kits-auto.test.cjs. Dinheiro sempre em centavos inteiros.
// Decisões do dono:
// - Entra: estoque > 5; SEM teto de preço por unidade; fora celular, tablet e item com IMEI/serial (mesma regra da equipe de
//   anúncios: agentMercadoLivreDraft.motivoExclusao, aplicada por quem chama).
// - Tamanho pelo estoque, com folga de pelo menos 2 kits: 6–9 → kit 3 (se não der, kit 2); 10–19 → kit 5; 20+ → kit 5 e kit 10.
// - O kit NÃO tem estoque próprio: é combo do MdV (products.is_combo + product_combos, 1 filho, quantidade N), o mesmo mecanismo
//   de 2CCRG6100/KIT5SLNBKUPG: estoque do kit = floor(estoque do avulso ÷ N) pelo comboStockSql do server.js, e é esse número
//   que o envio de estoque manda aos canais (getShopeeStockTargetsForProductIds). Abaixo de N, o kit fica com 0 (anúncio pausa).
// - Lucro no VALOR TOTAL do kit: comissão + taxa fixa (uma vez: o kit é UM item do anúncio) + imposto % + envio (insumos do MdV,
//   um pacote) sobre o custo total (N × custo). Margem mínima = margemMinima da equipe (20% sobre o custo total).
// - Preço: o preço por unidade CAI quando o kit cresce (escada de desconto sobre o preço avulso da loja, configurável).
//   A margem mínima manda: se o desconto da escada não dá a margem, usa o maior desconto que ainda dá (preço mínimo ≥ alvo);
//   o kit maior tem que ficar com preço por unidade ESTRITAMENTE menor que o do kit menor (senão sai, com o motivo);
//   se nem sem desconto (N × preço avulso) dá a margem, o kit não é criado (relatório "não compensa").
const MARK = 'kits-auto-v1';
const MARK_V2 = 'kits-auto-v2'; // 08/12 22:22: "não compensa no ML (frete)" + criação no Bling (kitBlingCreate.cjs)

const CONFIG_PADRAO = Object.freeze({
  estoqueMinimo: 6, // "acima de 5 unidades"
  folgaKits: 2, // pelo menos 2 kits com o estoque de hoje
  faixas: [
    { de: 6, ate: 9, tamanhos: [3, 2], modo: 'primeiro' }, // o primeiro que fecha a conta
    { de: 10, ate: 19, tamanhos: [5], modo: 'todos' },
    { de: 20, ate: null, tamanhos: [5, 10], modo: 'todos' },
  ],
  // desconto por unidade sobre o preço avulso da loja (%). Kit maior = desconto maior.
  escada: { 2: 5, 3: 7, 5: 10, 10: 15 },
  margemMinima: 20, // % sobre o custo total (configAnuncios.margemMinima do painel)
  impostoPct: 6, // insumos do MdV (mdv_insumos_config.imposto_pct); quem chama manda o atual
  envioPacoteCents: 275, // etiqueta + bolha + fita (R$ 0,50 cada) + gasolina R$ 5 ÷ 4 pacotes; quem chama manda o do MdV
  freteMlPadraoCents: 2200, // frete do vendedor no ML (a partir de R$ 79) quando o ML não informa: estimativa, marcada
  custoSuspeitoPct: 3, // custo abaixo de 3% do preço = cadastro suspeito (ex.: R$ 0,01): fica fora e vai para revisão
  porDia: 5, // propostas de kit por dia (igual ao "sempre 5 esperando" da equipe)
});

// Shopee (Política de Comissão para CNPJ/CPF, vigente desde 01/10/2026): até R$ 79,99 = 20% + R$ 4,50 POR ITEM; R$ 80–99,99 =
// 14% + R$ 16; R$ 100–199,99 = 14% + R$ 20; R$ 200+ = 14% + R$ 26; abaixo de R$ 9 a parte fixa é metade do preço.
// Conferida com o repasse real (get_escrow_detail, 08/12/2026) da Shopee M (loja principal, CNPJ): a loja paga +5% sobre a faixa
// (261209DF706XPD: 5 × R$ 5,99 → R$ 22,47 de taxa = 20% + 5% + metade do preço; 10,99 → 7,24; 29,00 → 11,75; 79,00 → 24,25;
// 3 × 37,99 → 42,00; 150,00 → 48,50; 199,00 → 57,81). A Shopee G (CPF) paga a tabela pura.
// A taxa fixa é por ITEM: um kit é um item, então paga UMA vez (a vantagem do kit em produto barato).
const SHOPEE_FAIXAS = Object.freeze([
  { ateCents: 7999, pct: 20, fixoCents: 450 },
  { ateCents: 9999, pct: 14, fixoCents: 1600 },
  { ateCents: 19999, pct: 14, fixoCents: 2000 },
  { ateCents: null, pct: 14, fixoCents: 2600 },
]);
const SHOPEE_EXTRA_PCT = Object.freeze({ shopee_m: 5, shopee_g: 0 });
const SHOPEE_METADE_ABAIXO_CENTS = 900;
// TikTok: tabela do canal salva no MdV (channel_fee_settings 'tiktok'); padrão = tabela publicada (desde 15/07/2026).
const TIKTOK_PADRAO = Object.freeze({ commissionPct: 6, fixedFeeCents: 0, tiers: [{ upToCents: 4999, fixedCents: 400, commissionPct: 10 }, { upToCents: null, fixedCents: 600, commissionPct: 6 }], shippingProgramPct: 6, shippingProgramCapCents: 5000 });
// ML (listing_prices, conferido em 08/12/2026): comissão % por categoria e tipo; taxa fixa só abaixo de R$ 12,50 (≈ metade do
// preço); de R$ 79 para cima o vendedor paga o frete (Mercado Envios). Quem chama manda a comissão real da categoria.
const ML_FIXA_ABAIXO_CENTS = 1250;
const ML_FRETE_A_PARTIR_CENTS = 7900;

const CANAIS = Object.freeze({
  ml_classico: 'ML clássico',
  ml_premium: 'ML premium',
  shopee_m: 'Shopee M',
  tiktok: 'TikTok Shop',
});

const int = (v) => Math.round(Number(v) || 0);
const semAcento = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Config efetiva (o que vier inválido fica no padrão). escada aceita objeto {2:5} ou texto "2:5,3:7". */
function normConfig(c0 = {}) {
  const c = c0 && typeof c0 === 'object' ? c0 : {};
  const n = (v, d, min, max) => { const x = Number(v); return Number.isFinite(x) && x >= min && x <= max ? x : d; };
  const escada = { ...CONFIG_PADRAO.escada };
  const fonte = typeof c.escada === 'string'
    ? Object.fromEntries(c.escada.split(',').map((p) => p.split(':').map((x) => x.trim())).filter((p) => p.length === 2))
    : (c.escada && typeof c.escada === 'object' ? c.escada : {});
  for (const [k, v] of Object.entries(fonte)) {
    const tam = Number.parseInt(k, 10); const pct = Number(v);
    if (tam >= 2 && tam <= 50 && Number.isFinite(pct) && pct >= 0 && pct < 60) escada[tam] = pct;
  }
  return {
    estoqueMinimo: Math.round(n(c.estoqueMinimo, CONFIG_PADRAO.estoqueMinimo, 2, 1000)),
    folgaKits: Math.round(n(c.folgaKits, CONFIG_PADRAO.folgaKits, 1, 20)),
    faixas: Array.isArray(c.faixas) && c.faixas.length ? c.faixas : CONFIG_PADRAO.faixas,
    escada,
    margemMinima: n(c.margemMinima, CONFIG_PADRAO.margemMinima, 0, 500),
    impostoPct: n(c.impostoPct, CONFIG_PADRAO.impostoPct, 0, 60),
    envioPacoteCents: Math.round(n(c.envioPacoteCents, CONFIG_PADRAO.envioPacoteCents, 0, 100000)),
    freteMlPadraoCents: Math.round(n(c.freteMlPadraoCents, CONFIG_PADRAO.freteMlPadraoCents, 0, 100000)),
    custoSuspeitoPct: n(c.custoSuspeitoPct, CONFIG_PADRAO.custoSuspeitoPct, 0, 90),
    porDia: Math.round(n(c.porDia, CONFIG_PADRAO.porDia, 0, 50)),
  };
}

/** Desconto da escada para o tamanho N (o mais próximo abaixo, se N não estiver na tabela). */
function descontoDe(n, escada) {
  if (escada[n] != null) return Number(escada[n]);
  const abaixo = Object.keys(escada).map(Number).filter((k) => k <= n).sort((a, b) => b - a)[0];
  return abaixo ? Number(escada[abaixo]) : 0;
}

/** Tamanhos para o estoque (folga: floor(estoque ÷ N) ≥ folgaKits). {tamanhos, modo} ou null (fora das faixas). */
function tamanhosDoKit(estoque, cfg = CONFIG_PADRAO) {
  const e = Math.floor(Number(estoque) || 0);
  if (e < cfg.estoqueMinimo) return null;
  const f = cfg.faixas.find((x) => e >= Number(x.de) && (x.ate == null || e <= Number(x.ate)));
  if (!f) return null;
  const tamanhos = f.tamanhos.map(Number).filter((n) => n >= 2 && Math.floor(e / n) >= cfg.folgaKits);
  return tamanhos.length ? { tamanhos, modo: f.modo === 'primeiro' ? 'primeiro' : 'todos' } : null;
}

/** Maior ,90 que não passa do valor (4.937 → 4.890). Nunca abaixo de 0,90. */
function noventaAbaixo(c) { const v = Math.floor(int(c) / 100) * 100 + 90; return Math.max(90, v <= int(c) ? v : v - 100); }

/** Taxas de UM item do canal ao preço (centavos): { comissao, fixa, frete, freteEstimado }. */
function taxasCanal(canal, precoCents, modelo = {}) {
  const p = int(precoCents);
  if (canal === 'shopee_m' || canal === 'shopee_g') {
    const f = SHOPEE_FAIXAS.find((x) => x.ateCents == null || p <= x.ateCents);
    const comissao = Math.round(p * (f.pct + (SHOPEE_EXTRA_PCT[canal] || 0)) / 100);
    const fixa = p < SHOPEE_METADE_ABAIXO_CENTS ? Math.round(p / 2) : f.fixoCents;
    return { comissao, fixa, frete: 0, freteEstimado: false };
  }
  if (canal === 'tiktok') {
    const t = modelo.tiktok && Array.isArray(modelo.tiktok.tiers) && modelo.tiktok.tiers.length ? modelo.tiktok : TIKTOK_PADRAO;
    const tiers = [...t.tiers].sort((a, b) => (a.upToCents ?? Infinity) - (b.upToCents ?? Infinity));
    const tier = tiers.find((x) => x.upToCents == null || x.upToCents === '' || p <= Number(x.upToCents)) || { fixedCents: 0 };
    const pct = tier.commissionPct == null || tier.commissionPct === '' ? Number(t.commissionPct) || 0 : Number(tier.commissionPct);
    let programa = Math.round(p * (Number(t.shippingProgramPct) || 0) / 100);
    if (Number(t.shippingProgramCapCents) > 0) programa = Math.min(programa, Number(t.shippingProgramCapCents));
    return { comissao: Math.round(p * pct / 100) + programa, fixa: int(tier.fixedCents) + int(t.fixedFeeCents), frete: 0, freteEstimado: false };
  }
  if (canal === 'ml_classico' || canal === 'ml_premium') {
    const m = (canal === 'ml_classico' ? modelo.mlClassico : modelo.mlPremium) || {};
    const pct = Number(m.pct);
    if (!Number.isFinite(pct) || pct <= 0) return null; // sem comissão real da categoria: não calcula ML
    const fixa = p < ML_FIXA_ABAIXO_CENTS ? Math.round(p * (Number(m.fixaAbaixoRazao) || 0.5)) : 0;
    let frete = 0; let freteEstimado = false;
    if (p >= ML_FRETE_A_PARTIR_CENTS) {
      const real = typeof m.frete === 'function' ? m.frete(p) : m.freteCents;
      if (Number.isFinite(Number(real)) && real != null) frete = int(real);
      else { frete = int(modelo.freteMlPadraoCents ?? CONFIG_PADRAO.freteMlPadraoCents); freteEstimado = true; }
    }
    return { comissao: Math.round(p * pct / 100), fixa, frete, freteEstimado };
  }
  return null;
}

/** Lucro de UM pedido com n unidades a precoCents (o kit é um item). null se o canal não tem taxa conhecida. */
function lucroPedido({ canal, precoCents, n = 1, custoUnitCents, modelo = {}, cfg = CONFIG_PADRAO, envioCents = null }) {
  const t = taxasCanal(canal, precoCents, { freteMlPadraoCents: cfg.freteMlPadraoCents, ...modelo });
  if (!t) return null;
  const p = int(precoCents);
  const imposto = Math.round(p * (Number(cfg.impostoPct) || 0) / 100);
  const envio = int(envioCents ?? cfg.envioPacoteCents);
  const custo = int(custoUnitCents) * n;
  const lucro = p - t.comissao - t.fixa - t.frete - imposto - envio - custo;
  return { precoCents: p, n, comissaoCents: t.comissao, fixaCents: t.fixa, freteCents: t.frete, freteEstimado: t.freteEstimado,
    impostoCents: imposto, envioCents: envio, custoCents: custo, lucroCents: lucro,
    margemPct: custo > 0 ? Math.round((lucro / custo) * 1000) / 10 : null,
    unidade: { precoCents: Math.round(p / n), lucroCents: Math.round(lucro / n) } };
}
const atende = (l, cfg) => Boolean(l) && l.custoCents > 0 && l.lucroCents >= Math.ceil(l.custoCents * cfg.margemMinima / 100);

/**
 * Preços dos kits de um produto num canal. tamanhos = [N...] (crescente ou não); modo 'primeiro' = só o primeiro que fecha.
 * Para cada N: alvo = maior ,90 ≤ N × avulso × (1 − desconto da escada); se o alvo não dá a margem, sobe de R$ 1 em R$ 1 (,90)
 * até N × avulso (sem desconto); o primeiro que dá a margem fica. Por unidade tem que ser < a do kit anterior aceito.
 * Devolve { kits: [...], naoCompensa: [{n, motivo, ...}] }.
 */
function precificarKits({ canal, precoAvulsoCents, custoUnitCents, tamanhos, modo = 'todos', modelo = {}, cfg: c0 = CONFIG_PADRAO, envioCents = null, envioAvulsoCents = null, envioKitCents = null }) {
  // envio: do avulso (1 unidade) e do kit (função n → centavos, caixa pelo volume do kit); sem eles, envioCents (ou o padrão).
  const envioDoKit = (n) => (typeof envioKitCents === 'function' ? envioKitCents(n) : envioCents);
  const cfg = c0 === CONFIG_PADRAO ? CONFIG_PADRAO : c0;
  const A = int(precoAvulsoCents);
  const kits = []; const naoCompensa = [];
  const avulso = lucroPedido({ canal, precoCents: A, n: 1, custoUnitCents, modelo, cfg, envioCents: envioAvulsoCents ?? envioCents });
  if (!avulso) return { kits, naoCompensa: [{ n: null, motivo: 'canal sem taxa conhecida' }], avulso: null };
  const ordem = modo === 'primeiro' ? [...tamanhos] : [...tamanhos].sort((a, b) => a - b);
  let anteriorUnit = Infinity;
  for (const n of ordem) {
    const d = descontoDe(n, cfg.escada);
    const teto = A * n;
    const alvo = Math.min(teto, noventaAbaixo(Math.floor(teto * (1 - d / 100))));
    let escolhido = null;
    for (let p = alvo; p <= teto; p = p + 100 > teto && p < teto ? teto : p + 100) {
      const l = lucroPedido({ canal, precoCents: p, n, custoUnitCents, modelo, cfg, envioCents: envioDoKit(n) });
      if (atende(l, cfg)) { escolhido = l; break; }
      if (p === teto) break;
    }
    if (!escolhido) {
      const semDesconto = lucroPedido({ canal, precoCents: teto, n, custoUnitCents, modelo, cfg, envioCents: envioDoKit(n) });
      naoCompensa.push({ n, motivo: `nem sem desconto (${n} × avulso) dá ${cfg.margemMinima}% sobre o custo`, margemSemDescontoPct: semDesconto?.margemPct ?? null, lucroSemDescontoCents: semDesconto?.lucroCents ?? null });
      continue;
    }
    const unit = escolhido.precoCents / n;
    if (!(unit < anteriorUnit)) {
      naoCompensa.push({ n, motivo: `o preço por unidade (${(unit / 100).toFixed(2)}) não fica menor que o do kit anterior (${(anteriorUnit / 100).toFixed(2)}) com a margem mínima` });
      continue;
    }
    // kits-auto-v2 (dono, 08/12 22:22): no ML, kit a partir de R$ 79 paga o frete do vendedor; se o lucro por unidade fica MENOR
    // que o da avulsa, não vira proposta ("não compensa no ML (frete)"). Por quê: em 53 de 172 kits da 1ª simulação o kit
    // dava menos por unidade do que vender avulso (a avulsa abaixo de R$ 79 não paga frete).
    if (String(canal).startsWith('ml_') && escolhido.freteCents > 0 && Math.round(escolhido.lucroCents / n) < avulso.lucroCents) {
      naoCompensa.push({ n, motivo: `não compensa no ML (frete): ${(escolhido.lucroCents / n / 100).toFixed(2)} por unidade no kit contra ${(avulso.lucroCents / 100).toFixed(2)} na avulsa (frete do vendedor ${(escolhido.freteCents / 100).toFixed(2)})`, freteML: true });
      continue;
    }
    anteriorUnit = unit;
    const descontoReal = Math.round((1 - escolhido.precoCents / teto) * 1000) / 10;
    kits.push({ ...escolhido, descontoEscadaPct: d, descontoRealPct: descontoReal, limitadoPelaMargem: escolhido.precoCents > alvo,
      vsAvulsa: { lucroUnitAvulsaCents: avulso.lucroCents, lucroUnitKitCents: Math.round(escolhido.lucroCents / n),
        lucroNPedidosAvulsosCents: avulso.lucroCents * n, ganhoKitCents: escolhido.lucroCents - avulso.lucroCents * n } });
    if (modo === 'primeiro') break;
  }
  return { kits, naoCompensa, avulso };
}


// kits-auto-v1 (dono, 08/12 21:50): a caixa do KIT é pelo volume das N unidades, não de uma. Com as medidas do produto
// (products.dimensions), estima o kit empilhando (N numa direção, ou em r × s camadas) e pega a embalagem ativa onde
// algum arranjo cabe (mesma regra "cabe" e a mesma escolha — a mais barata — da caixa automática do insumosEnvio.cjs).
// Sem medidas ou nenhuma caixa cabe: quem chama usa a regra do produto/categoria (e avisa).
/** Arranjos do kit: medidas [maior, média, menor] de cada jeito de empilhar N unidades (N numa direção ou r × s). */
function arranjosKit(medidas, n) {
  if (!Array.isArray(medidas) || medidas.length !== 3 || medidas.some((x) => !(Number(x) > 0))) return [];
  const out = []; const vistos = new Set();
  const pares = [];
  for (let r = 1; r <= n; r++) { const s = Math.ceil(n / r); if (r * s >= n) pares.push([r, s]); }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    if (i === j) continue;
    for (const [r, s] of pares) {
      const m = medidas.map(Number); m[i] *= r; m[j] *= s;
      const ord = m.sort((a, b) => b - a); const k = ord.map((x) => x.toFixed(2)).join('x');
      if (!vistos.has(k)) { vistos.add(k); out.push(ord); }
    }
  }
  return out;
}
/** Embalagem do kit: a MAIS BARATA onde algum arranjo cabe (empate: menor área C×L, depois volume) — a mesma escolha da caixa
 *  automática do insumosEnvio.cjs (v1.2.1037: envelope plano que estica, até a espessura máxima). deps = { medidasInsumo, cabe, EMBALAGEM }
 *  do insumosEnvio.cjs. {caixa, medidasKit} ou {caixa: null, motivo}. */
function caixaDoKit(medidasProduto, n, insumos, folgaCm, deps, espMaxCm) {
  const arr = arranjosKit(medidasProduto, n);
  if (!arr.length) return { caixa: null, motivo: 'sem medida' };
  const emb = (insumos || []).filter((i) => deps.EMBALAGEM.has(i.tipo) && Number(i.ativo) !== 0 && Number(i.sempre) !== 1 && deps.medidasInsumo(i));
  if (!emb.length) return { caixa: null, motivo: 'nenhuma caixa com medidas' };
  const area = (i) => { const m = deps.medidasInsumo(i); return m[0] * m[1]; };
  const vol = (i) => { const m = deps.medidasInsumo(i); return m.length === 3 ? m[0] * m[1] * m[2] : 0; };
  const ordem = [...emb].sort((a, b) => ((Number(a.custo_cents) || 0) - (Number(b.custo_cents) || 0)) || (area(a) - area(b)) || (vol(a) - vol(b)));
  for (const cx of ordem) {
    const m = arr.find((a) => deps.cabe(a, cx, folgaCm, espMaxCm));
    if (m) return { caixa: cx, medidasKit: m };
  }
  return { caixa: null, motivo: 'nenhuma caixa cabe o kit' };
}

/** Normaliza nome para comparar (sem acento, sem "kit N", plural simples). */
function tokensNome(nome) {
  return semAcento(nome).replace(/\bkit\b\s*:?\s*\d*\s*(x\b)?/g, ' ').replace(/^\s*\d+\s*(x\b)?/, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
    .split(/\s+/).filter((t) => t.length > 1).map((t) => (t.length > 4 && /es$/.test(t) ? t.slice(0, -2) : t.length > 3 && /s$/.test(t) ? t.slice(0, -1) : t));
}
function parecido(a, b) {
  const x = new Set(tokensNome(a)); const y = new Set(tokensNome(b));
  if (!x.size || !y.size) return 0;
  let comum = 0; for (const t of x) if (y.has(t)) comum++;
  return comum / Math.min(x.size, y.size);
}
/** Produto que já é kit (nome "Kit …" ou "Kit:N"): não vira kit de kit. */
function jaEhKit(nome) { return /^\s*kit\b/i.test(String(nome || '')) || /\bkit\s*:?\s*\d+/i.test(String(nome || '')); }
/** Kit de N deste produto que já existe: combo (filho único, mesma quantidade), SKU no padrão ou nome "Kit N" parecido. */
function kitExistente(prod, n, ctx = {}) {
  const sku = String(prod.sku || '').trim().toUpperCase();
  for (const c of ctx.combos?.get(String(prod.id)) || []) if (Number(c.quantity) === n) return { sku: c.sku, nome: c.name, como: 'combo do MdV' };
  if (sku) for (const s of [`${sku}K${n}`, `K${n}${sku}`, `KIT${n}${sku}`, `${n}${sku}`, `K${n}-${sku}`, `${sku}-K${n}`]) {
    const p = ctx.porSku?.get(s);
    if (p) return { sku: p.sku, nome: p.name, como: 'SKU de kit' };
  }
  const re = new RegExp(`^\\s*(kit\\s*(com\\s*)?${n}\\b|${n}\\s*(x\\s*)?\\b)`, 'i');
  for (const k of ctx.kitsPorNome || []) {
    if (!re.test(semAcento(k.name)) && !new RegExp(`\\bkit\\s*:?\\s*${n}\\b`, 'i').test(semAcento(k.name))) continue;
    if (String(k.id) === String(prod.id)) continue;
    if (parecido(k.name, prod.name) >= 0.8) return { sku: k.sku, nome: k.name, como: 'nome parecido' };
  }
  return null;
}

/** Título do kit: "Kit N <produto>" (tira um "Kit" do começo do nome para não repetir). */
function tituloKit(n, nome) { return `Kit ${n} ${String(nome || '').replace(/^\s*kit\s*(\d+\s*)?/i, '').replace(/\s+/g, ' ').trim()}`.trim(); }
/** Nota para a descrição (a Débora usa; diz a quantidade). */
function notaDescricaoKit(n, nome) { return [`Kit com ${n} unidades.`, `Cada unidade: ${String(nome || '').trim()}.`, `Você recebe ${n} peças iguais em um só pacote.`].join('\n'); }

/** Motivo do produto ficar fora (além do motivoExclusao de celular/IMEI, que quem chama aplica) ou ''. */
function motivoForaKit(row, cfg = CONFIG_PADRAO) {
  if (String(row.status || '') !== 'active') return 'inativo';
  if (Number(row.is_parent) || Number(row.is_virtual) || Number(row.is_gift) || Number(row.is_combo)) return 'pai, virtual, brinde ou kit';
  if (jaEhKit(row.name)) return 'já é kit (cadastro com estoque próprio)';
  const estoque = Number(row.stock_quantity) || 0;
  if (estoque < cfg.estoqueMinimo) return `estoque ${estoque} (precisa de ${cfg.estoqueMinimo} ou mais)`;
  const preco = int(Number(row.price_retail)); const custo = int(Number(row.price_cost));
  if (!(preco > 0)) return 'sem preço';
  if (!(custo > 0)) return 'sem custo';
  if (custo >= preco) return 'custo igual ou maior que o preço';
  if (custo < preco * cfg.custoSuspeitoPct / 100) return `custo suspeito (${(custo / 100).toFixed(2)} para preço ${(preco / 100).toFixed(2)})`;
  return '';
}

/** Ordem da rodada: primeiro quem já deu prejuízo (mais vendas negativas), depois o maior estoque parado (estoque × custo). */
function ordenarPrioridade(lista) {
  return [...lista].sort((a, b) => (Number(b.prejuizos) || 0) - (Number(a.prejuizos) || 0)
    || (Number(b.valorParadoCents) || 0) - (Number(a.valorParadoCents) || 0)
    || String(a.sku || '').localeCompare(String(b.sku || '')));
}

module.exports = { MARK, MARK_V2, CONFIG_PADRAO, SHOPEE_FAIXAS, SHOPEE_EXTRA_PCT, TIKTOK_PADRAO, CANAIS, ML_FRETE_A_PARTIR_CENTS, ML_FIXA_ABAIXO_CENTS,
  normConfig, descontoDe, tamanhosDoKit, noventaAbaixo, taxasCanal, lucroPedido, precificarKits, tokensNome, parecido, jaEhKit,
  kitExistente, arranjosKit, caixaDoKit, tituloKit, notaDescricaoKit, motivoForaKit, ordenarPrioridade };
