'use strict';
// custo-medio-auto-v1 (01/01/2027). Dono: "me gerou uma dúvida sobre o custo médio, como irá ficar" → "sim" para ficar automático.
// Por quê: ele lança a quantidade e o preço direto no Bling, e o custo no MdV só mudava pela Reposição da tela Entrada.
// A cada 5 min: produto com lançamento de entrada/balanço novo no Bling, parado há 15 min → lê os lançamentos na tela (bling-web, pelo painel) e, para cada
// COMPRA desde que isto foi ligado: custo novo = compra + 10% + frete do lote (se o pedido for achado pelo mesmo preço) → média pela quantidade no MdV.
// - Preço posto depois no mesmo lançamento: entra quando aparecer. Preço corrigido: refaz a conta. Lançamento apagado: desfaz. (Só se o custo não mudou por fora.)
// - 24 h sem preço, custo perto/acima do preço da loja, ou muito diferente do atual: não grava, vai para Pendências.
// - Não conta: estorno, devolução, transferência, balanço para menos ou sem preço, kit, família (pai), aparelho com IMEI, e o que já foi calculado na Entrada
//   ou digitado em Pendências. Nunca mexe no Bling, no estoque nem no preço de venda.
// Desligar: MDV_CUSTO_MEDIO_AUTO=0.
const MARK = 'custo-medio-auto-v1';
const CADA_MS = 5 * 60e3; const QUIETO_MS = 15 * 60e3; const SEM_PRECO_MS = 24 * 3600e3; const MAX_TENTATIVAS = 6; const POR_RODADA = 25;
const txt = (v, n = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const json = (v, d) => { if (v == null) return d; if (typeof v !== 'string') return v; try { return JSON.parse(v) ?? d; } catch { return d; } };
const reais = (c) => `R$ ${(Number(c) / 100).toFixed(2).replace('.', ',')}`;
const dia = (ms) => new Date(ms).toLocaleDateString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit' });

/** Lançamentos da tela → compras [{ em, quantidade, compraCents|null, antes|null }], da mais velha para a mais nova. Pura. */
function comprasDe(lancamentos = []) {
  const out = [];
  for (const l of lancamentos) {
    const em = Number(l.em) || 0; if (!em || l.compra == null) continue; // "-" na tela = movimento do sistema (venda, estorno)
    // estorno de venda vem como entrada com o preço de VENDA na coluna da compra (LJH074: 59,00)
    const obs = `${l.obs || ''} ${l.origem || ''}`; if (/estorn|cancel|devolu|transfer|\bvenda\b/i.test(obs)) continue;
    const compraCents = Number(l.compra) > 0 ? Math.round(Number(l.compra) * 100) : null;
    if (l.saldo != null) { // balanço: só conta o que aumentou, e só com preço
      const q = Number(l.saldo) - (Number(l.saldoAntes) || 0); if (!(q > 0) || !compraCents) continue;
      out.push({ em, quantidade: q, compraCents, antes: Math.max(0, Number(l.saldoAntes) || 0) });
    } else if (Number(l.entrada) > 0) out.push({ em, quantidade: Number(l.entrada), compraCents, antes: null });
  }
  return out.sort((a, b) => a.em - b.em);
}
/** Média pela quantidade. Sem custo ou sem estoque antes: vale o custo novo. Pura. */
function media({ antes, custoAntes, quantidade, custoNovo }) {
  const a = Math.max(0, Number(antes) || 0); const c = Number(custoAntes) > 0 ? Number(custoAntes) : 0;
  return !a || !c ? Math.round(custoNovo) : Math.round((a * c + quantidade * custoNovo) / (a + quantidade));
}
/** Por que não gravar este custo sem conferir; '' = pode. Pura. */
function suspeito({ custoNovo, custoAntes, precoLoja }) {
  if (precoLoja > 0 && custoNovo >= precoLoja * 0.9) return `a compra com os 10% dá ${reais(custoNovo)}, perto ou acima do preço da loja (${reais(precoLoja)})`;
  if (custoAntes > 0 && (custoNovo > custoAntes * 3 || custoNovo < custoAntes / 3)) return `o custo passaria de ${reais(custoAntes)} para ${reais(custoNovo)} a unidade`;
  return '';
}

function createCustoMedioAuto({ pool, manualCost, lerLancamentos, taxaFreteDe = async () => 0, avisar = async () => {}, logger = console, now = () => Date.now() } = {}) {
  const q = async (sql, p) => { const [r] = await pool.query(sql, p); return r || []; };
  const T = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'; let pronto = null; let rodando = false;
  const ensure = () => (pronto ||= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS mdv_custo_medio (id BIGINT AUTO_INCREMENT PRIMARY KEY, product_id CHAR(36) NOT NULL, bling_id VARCHAR(30) NOT NULL, sku VARCHAR(100) NULL, lanc_ms BIGINT NOT NULL, quantidade DECIMAL(12,3) NOT NULL,
      compra_cents INT NULL, custo_novo INT NULL, antes DECIMAL(12,3) NULL, custo_antes INT NULL, custo_depois INT NULL, estado VARCHAR(16) NOT NULL, nota VARCHAR(300) NULL, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, UNIQUE KEY u_lanc (bling_id, lanc_ms, quantidade), KEY k_prod (product_id, criado_em), KEY k_estado (estado)) ${T}`);
    await q(`CREATE TABLE IF NOT EXISTS mdv_custo_medio_visto (bling_id VARCHAR(30) NOT NULL PRIMARY KEY, ate_ms BIGINT NOT NULL, tentativas INT NOT NULL DEFAULT 0, nota VARCHAR(300) NULL) ${T}`);
    await q("INSERT IGNORE INTO mdv_custo_medio_visto (bling_id, ate_ms) VALUES ('inicio', ?)", [now()]);
  })().catch((e) => { pronto = null; throw e; }));

  /** Produtos com entrada/balanço novo no Bling: Map blingId → { ultimo, eventos: [{ em, q, saldo }] } */
  async function pendentes(inicio) {
    const g = new Map();
    for (const r of await q('SELECT payload, received_at FROM bling_stock_webhook_inbox WHERE received_at > ? ORDER BY received_at', [new Date(Math.max(inicio, now() - 10 * 864e5))])) {
      const p = json(r.payload, {}); const d = p.data || {}; const id = String(d.produto?.id || ''); const em = new Date(r.received_at).getTime();
      if (!id || !(['E', 'B'].includes(d.operacao) || p.event === 'stock.deleted')) continue;
      if (!g.has(id)) g.set(id, { ultimo: 0, eventos: [] }); const x = g.get(id); x.ultimo = Math.max(x.ultimo, em);
      if (d.operacao === 'E') x.eventos.push({ em: Date.parse(p.date) || em, q: Number(d.quantidade) || 0, saldo: Number(d.saldoFisicoTotal) });
    }
    const visto = new Map((await q('SELECT bling_id, ate_ms, tentativas FROM mdv_custo_medio_visto')).map((r) => [String(r.bling_id), r]));
    for (const r of await q("SELECT DISTINCT bling_id FROM mdv_custo_medio WHERE estado = 'sem_preco' AND lanc_ms < ?", [now() - SEM_PRECO_MS])) { const id = String(r.bling_id); if (!g.has(id)) g.set(id, { ultimo: 0, eventos: [] }); g.get(id).vencido = true; }
    for (const [id, x] of g) { const v = visto.get(id); if (!x.vencido && v && x.ultimo <= Number(v.ate_ms)) g.delete(id); else { x.tentativas = Number(v?.tentativas) || 0; x.ate = Number(v?.ate_ms) || 0; } }
    return g;
  }
  const marcar = (id, ate, tentativas = 0, nota = null) => q('INSERT INTO mdv_custo_medio_visto (bling_id, ate_ms, tentativas, nota) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE ate_ms = VALUES(ate_ms), tentativas = VALUES(tentativas), nota = VALUES(nota)', [id, ate, tentativas, nota]);
  const guardar = (p, c, x) => q(`INSERT INTO mdv_custo_medio (product_id, bling_id, sku, lanc_ms, quantidade, compra_cents, custo_novo, antes, custo_antes, custo_depois, estado, nota) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE compra_cents = VALUES(compra_cents), custo_novo = VALUES(custo_novo), antes = VALUES(antes), custo_antes = VALUES(custo_antes), custo_depois = VALUES(custo_depois), estado = VALUES(estado), nota = VALUES(nota)`,
  [p.id, String(p.bling_id), p.sku, c.em, c.quantidade, c.compraCents ?? null, x.custoNovo ?? null, x.antes ?? null, x.custoAntes ?? null, x.custoDepois ?? null, x.estado, txt(x.nota) || null]);
  async function pendencia(p, texto) {
    if ((await q("SELECT id FROM mdv_pendencias_avisos WHERE product_id = ? AND campo = 'custo' AND feito_em IS NULL LIMIT 1", [p.id])).length) await q("UPDATE mdv_pendencias_avisos SET texto = ? WHERE product_id = ? AND campo = 'custo' AND feito_em IS NULL", [txt(texto), p.id]);
    else await q("INSERT INTO mdv_pendencias_avisos (product_id, campo, texto) VALUES (?, 'custo', ?)", [p.id, txt(texto)]);
  }
  const gravar = (p, de, para, nota) => manualCost.updateCost(p.id, { cost_cents: para, expected_cost_cents: de, note: txt(nota) }, { customerId: null, context: 'custo_medio_auto' });
  /** Alguém já cuidou do custo desta entrada? (Entrada/Reposição, Pendências, ou produto cadastrado depois dela) */
  async function jaCuidado(p, em) {
    if (Number(p.price_cost) > 0 && new Date(p.created_at).getTime() > em) return 'o produto foi cadastrado depois, com o custo da Entrada';
    if ((await q('SELECT id FROM entrada_conferencias WHERE (product_id = ? OR bling_id = ?) AND criado_em >= ? LIMIT 1', [p.id, String(p.bling_id), new Date(em - 12 * 3600e3)])).length) return 'custo calculado na tela Entrada';
    if ((await q("SELECT id FROM mdv_pendencias WHERE product_id = ? AND campo = 'custo' AND criado_em >= ? LIMIT 1", [p.id, new Date(em)])).length) return 'custo digitado em Pendências';
    return '';
  }
  async function produto(blingId) {
    const [p] = await q(`SELECT p.id, p.sku, p.name, p.bling_id, p.price_cost, p.price_retail, p.stock_quantity, p.created_at, p.is_parent, p.is_combo, p.custom_fields, c.name AS categoria, (SELECT COUNT(*) FROM units u WHERE u.product_id = p.id) AS unidades
      FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.bling_id = ? AND p.status = 'active' LIMIT 1`, [blingId]);
    if (!p || Number(p.is_parent) || Number(p.is_combo) || Number(p.unidades) || /^(smartphones?|tablets?)$/i.test(String(p.categoria || '')) || json(p.custom_fields, {})?.inherit_parent_cost === true) return null;
    if ((await q('SELECT kit_id FROM mdv_kit_custo_pecas WHERE kit_id = ? LIMIT 1', [p.id]).catch(() => [])).length) return null; // kit do Bling: custo vem das peças
    return p;
  }
  async function cuidar(p, ev, inicio, res) {
    const tela = await lerLancamentos(String(p.bling_id)); // lança se não conseguiu ler
    const compras = comprasDe(tela).filter((c) => c.em >= inicio); const feitos = await q('SELECT * FROM mdv_custo_medio WHERE bling_id = ? ORDER BY lanc_ms', [String(p.bling_id)]);
    const chave = (em, qt) => `${Number(em)}|${Number(qt)}`; const por = new Map(feitos.map((f) => [chave(f.lanc_ms, f.quantidade), f]));
    let atual = Number(p.price_cost) > 0 ? Math.round(Number(p.price_cost)) : null; const esperado = () => (atual == null && p.price_cost != null ? Math.round(Number(p.price_cost)) : atual);
    const vivos = new Set(compras.map((c) => chave(c.em, c.quantidade)));
    const maisVelho = tela.length ? Math.min(...tela.map((l) => Number(l.em) || Infinity)) : Infinity; // a tela mostra só os últimos: o que saiu dela por idade não foi apagado
    for (const f of [...feitos].reverse()) { // apagado no Bling
      if (vivos.has(chave(f.lanc_ms, f.quantidade))) continue;
      if (f.estado === 'sem_preco') { await q("UPDATE mdv_custo_medio SET estado = 'apagado', nota = 'não está mais na tela do Bling' WHERE id = ?", [f.id]); continue; }
      if (f.estado !== 'aplicado' || Number(f.lanc_ms) < maisVelho) continue;
      if (atual !== Number(f.custo_depois) || !(Number(f.custo_antes) > 0)) { await q("UPDATE mdv_custo_medio SET estado = 'apagado', nota = 'lançamento apagado no Bling; o custo já tinha mudado e ficou' WHERE id = ?", [f.id]); continue; }
      await gravar(p, atual, Number(f.custo_antes), 'Lançamento apagado no Bling: custo de antes'); res.feitos.push({ sku: p.sku, nome: p.name, de: atual, para: Number(f.custo_antes), nota: 'lançamento apagado no Bling' });
      atual = Number(f.custo_antes); p.price_cost = atual; await q("UPDATE mdv_custo_medio SET estado = 'apagado', nota = 'desfeito: lançamento apagado no Bling' WHERE id = ?", [f.id]);
    }
    for (const c of compras) {
      const f = por.get(chave(c.em, c.quantidade));
      if (f && f.estado !== 'sem_preco' && Number(f.compra_cents) === c.compraCents) continue;
      if (f && ['cuidado', 'apagado'].includes(f.estado)) continue;
      if (!c.compraCents) {
        if (f?.estado === 'aplicado' || f?.estado === 'avisado') continue;
        const venceu = now() - c.em >= SEM_PRECO_MS; const ja = venceu ? await jaCuidado(p, c.em) : '';
        if (venceu && !ja) { await pendencia(p, `entrada de ${c.quantidade} em ${dia(c.em)} sem preço de compra no Bling`); res.semPreco.push({ sku: p.sku, nome: p.name, quantidade: c.quantidade, em: c.em }); }
        await guardar(p, c, { estado: ja ? 'cuidado' : venceu ? 'avisado' : 'sem_preco', nota: ja || 'sem preço de compra no lançamento' }); continue;
      }
      const ja = f?.estado === 'aplicado' ? '' : await jaCuidado(p, c.em); if (ja) { await guardar(p, c, { estado: 'cuidado', nota: ja }); continue; }
      const custoNovo = Math.round(c.compraCents * (1.1 + (Number(await taxaFreteDe(p.sku, c.compraCents)) || 0)));
      let antes = c.antes; let base = atual;
      if (f?.estado === 'aplicado') { // o preço do lançamento foi corrigido: refaz a partir do custo de antes
        if (atual !== Number(f.custo_depois)) { await pendencia(p, `o preço da entrada de ${dia(c.em)} mudou no Bling para ${reais(c.compraCents)}: confira o custo`); await guardar(p, c, { ...f, custoNovo, antes: f.antes, custoAntes: f.custo_antes, custoDepois: f.custo_depois, estado: 'conferir', nota: 'preço mudou no Bling depois de o custo mudar por fora' }); continue; }
        antes = Number(f.antes); base = Number(f.custo_antes) > 0 ? Number(f.custo_antes) : null;
      } else if (antes == null) {
        const e = ev.eventos.filter((x) => x.q === c.quantidade && Math.abs(x.em - c.em) < 5 * 60e3 && Number.isFinite(x.saldo)).sort((x, y) => Math.abs(x.em - c.em) - Math.abs(y.em - c.em))[0]; // várias iguais no mesmo minuto: a mais perto
        antes = Math.max(0, e ? e.saldo - c.quantidade : (Number(p.stock_quantity) || 0) - c.quantidade);
      }
      const motivo = suspeito({ custoNovo, custoAntes: base, precoLoja: Math.round(Number(p.price_retail) || 0) });
      if (motivo) { await pendencia(p, `entrada de ${c.quantidade} em ${dia(c.em)}: ${motivo}`); res.conferir.push({ sku: p.sku, nome: p.name, motivo }); await guardar(p, c, { custoNovo, antes, custoAntes: base, estado: 'conferir', nota: motivo }); continue; }
      const para = media({ antes, custoAntes: base, quantidade: c.quantidade, custoNovo });
      if (para !== atual) { await gravar(p, esperado(), para, `Entrada de ${c.quantidade} a ${reais(c.compraCents)} (${reais(custoNovo)} com os 10%${custoNovo > Math.round(c.compraCents * 1.1) ? ' e o frete' : ''}); antes: ${antes} a ${base ? reais(base) : 'sem custo'}`); res.feitos.push({ sku: p.sku, nome: p.name, de: atual, para, quantidade: c.quantidade, compra: c.compraCents }); }
      await guardar(p, c, { custoNovo, antes, custoAntes: base, custoDepois: para, estado: 'aplicado' }); atual = para; p.price_cost = para;
    }
  }
  async function rodada() {
    if (rodando) return { pulou: true }; rodando = true; const res = { vistos: 0, feitos: [], semPreco: [], conferir: [], erros: [] };
    try {
      await ensure(); const [i] = await q("SELECT ate_ms FROM mdv_custo_medio_visto WHERE bling_id = 'inicio'"); const inicio = Number(i?.ate_ms) || now();
      for (const [id, ev] of await pendentes(inicio)) {
        if (res.vistos >= POR_RODADA) break; if (now() - ev.ultimo < QUIETO_MS) continue; // ele ainda está lançando
        const p = await produto(id); if (!p) { if (ev.ultimo) await marcar(id, ev.ultimo); continue; } // fora do MdV, kit, celular
        res.vistos++;
        try { await cuidar(p, ev, inicio, res); await marcar(id, Math.max(ev.ultimo, ev.ate || 0)); }
        catch (e) { const n = (ev.tentativas || 0) + 1; const fim = n >= MAX_TENTATIVAS; logger.warn?.(`[${MARK}] ${p.sku} (${n} de ${MAX_TENTATIVAS}): ${txt(e?.message, 160)}`); await marcar(id, fim ? Math.max(ev.ultimo, ev.ate || 0) : 0, fim ? 0 : n, txt(e?.message)); if (fim) { await pendencia(p, 'entrada nova no Bling: não consegui ler o preço de compra'); res.erros.push({ sku: p.sku, nome: p.name, erro: txt(e?.message, 120) }); } }
      }
      if (res.feitos.length) await avisar('resultados', ['💰 *Custo médio atualizado*', ...res.feitos.slice(0, 15).flatMap((x) => ['', x.nome, `SKU: ${x.sku}`, ...(x.quantidade ? [`Entrou: ${x.quantidade} a ${reais(x.compra)}`] : [x.nota]), `Custo: ${x.de ? reais(x.de) : 'sem custo'} → ${reais(x.para)}`]), ...(res.feitos.length > 15 ? ['', `… e mais ${res.feitos.length - 15}.`] : [])]);
      const ver = [...res.semPreco.map((x) => [x, `Entrada de ${x.quantidade} em ${dia(x.em)} sem preço de compra`]), ...res.conferir.map((x) => [x, x.motivo]), ...res.erros.map((x) => [x, 'Não consegui ler o lançamento no Bling'])];
      if (ver.length) await avisar('precisa', ['📥 *Precisa de você*', '', '💰 *Custo de entrada para conferir*', ...ver.slice(0, 10).flatMap(([x, m]) => ['', x.nome, `SKU: ${x.sku}`, `Por quê: ${m}`]), ...(ver.length > 10 ? ['', `… e mais ${ver.length - 10}.`] : []), '', 'O custo no MdV não mudou.', 'O que fazer: ponha o preço no lançamento do Bling, ou o custo em Pendências.', '🔗 https://www.mercadodovale.com.br/admin/pendencias']);
      return res;
    } finally { rodando = false; }
  }
  /** A Reposição da Entrada não conta duas vezes a mesma entrada. */
  async function jaContou(productId, quantidade) { await ensure(); return (await q("SELECT id FROM mdv_custo_medio WHERE product_id = ? AND quantidade = ? AND estado = 'aplicado' AND criado_em > NOW() - INTERVAL 48 HOUR LIMIT 1", [productId, Number(quantidade) || 0])).length > 0; }
  function start() { if (process.env.MDV_TESTE || process.env.MDV_CUSTO_MEDIO_AUTO === '0' || start.on) return; start.on = true; const t = () => rodada().catch((e) => logger.warn?.(`[${MARK}] ${txt(e?.message, 200)}`)); setInterval(t, CADA_MS).unref?.(); setTimeout(t, 60e3).unref?.(); }
  return { rodada, jaContou, start, ensure };
}
module.exports = { MARK, comprasDe, media, suspeito, createCustoMedioAuto };
