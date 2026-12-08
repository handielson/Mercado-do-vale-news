'use strict';

// insumos-envio-v1 (08/12/2026, pedido do dono): insumos e custos de envio no MdV, fonte única para todos os sistemas.
// "Devemos criar esses insumos no cadastro de cada produto: [v] Etiqueta (sempre, custo fixo) · Caixa P/M/G/GG em lista ·
//  [ ] Plástico bolha · [ ] Fita adesiva (valor simbólico). Uma página para criar os insumos, custo da gasolina e os outros
//  custos por envio, sempre com a opção de cadastrar novos." + aprovou: custo por PEDIDO (não por unidade), gasolina por pacote,
//  histórico de custo (vigência), padrão da categoria (o dono marca "usar como padrão da categoria"; os outros produtos aplicam),
//  estoque de insumos com aviso quando acabando, imposto (%) na mesma página.
//
// Regras:
// - Insumo: tipo 'etiqueta' | 'caixa' | 'protecao' | 'outro'. "sempre" = entra em todo envio (etiqueta nasce assim e não sai).
//   Caixa = uma só por pedido (a MAIOR entre os itens, pela ordem P < M < G < GG). Os outros (bolha, fita, novos) = marcados
//   no produto; entram UMA vez no pedido se algum item pede.
// - Envio do produto: regra própria > família (produto pai) > modelo > padrão da categoria > só os "sempre".
//   Trocar o padrão da categoria não mexe em quem tem regra própria (há rota para aplicar a todos, com a lista antes).
// - Gasolina por pacote = custo da viagem ÷ pacotes por viagem. Imposto = % do preço de venda (quem calcula aplica).
// - Custo muda = histórico com data (vigência): custoEm(data) usa o valor da época.
// - Estoque de insumos (opcional por insumo): pedido de marketplace que saiu da loja (depois do início) dá baixa uma vez;
//   chegou no mínimo = aviso no grupo (uma vez até a próxima entrada).
// insumos-envio-v2 (08/12/2026): custo de envio no LUCRO da venda (custoDaVenda/envioDaVenda, mesma regra do custoPedido
//   + imposto % sobre o valor da venda, custo da época pelo histórico) e status de "saiu" conferidos no banco:
//   Shopee SHIPPED/TO_CONFIRM_RECEIVE/COMPLETED/TO_RETURN; TikTok PARTIALLY_SHIPPING/IN_TRANSIT/DELIVERED/COMPLETED;
//   ML: o status do pedido no cache é só paid/cancelled, então vale o shipment_status de mercado_livre_print_jobs
//   (shipped/delivered/not_delivered). Carrinho do ML (pack) = um pacote só (uma baixa).

const TIPOS = ['etiqueta', 'caixa', 'protecao', 'outro'];
const ESCOPOS = ['produto', 'familia', 'modelo', 'categoria'];
const SAIU = /^(SHIPPED|TO_CONFIRM_RECEIVE|COMPLETED|TO_RETURN|PARTIALLY_SHIPPING|IN_TRANSIT|DELIVERED|DELIVERY|NOT_DELIVERED)$/i;
const PADRAO = [
  { nome: 'Etiqueta', tipo: 'etiqueta', sempre: 1, ordem: 1 },
  { nome: 'Caixa P', tipo: 'caixa', sempre: 0, ordem: 10 },
  { nome: 'Caixa M', tipo: 'caixa', sempre: 0, ordem: 11 },
  { nome: 'Caixa G', tipo: 'caixa', sempre: 0, ordem: 12 },
  { nome: 'Caixa GG', tipo: 'caixa', sempre: 0, ordem: 13 },
  { nome: 'Plástico bolha', tipo: 'protecao', sempre: 0, ordem: 20 },
  { nome: 'Fita adesiva', tipo: 'protecao', sempre: 0, ordem: 21 },
];
const CONFIG_KEYS = { imposto_pct: 'pct', gasolina_viagem_cents: 'cents', pacotes_por_viagem: 'int' };

const txt = (v, n = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const fail = (statusCode, message) => { throw Object.assign(new Error(message), { statusCode }); };
const json = (v) => { if (!v) return {}; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return {}; } };
const cents = (v) => { const n = typeof v === 'string' ? Number(v.replace(/\./g, '').replace(',', '.')) : Number(v); return Number.isFinite(n) && n >= 0 && n < 1e6 ? Math.round(n * 100) : null; };
const brl = (c) => `R$ ${(Number(c || 0) / 100).toFixed(2).replace('.', ',')}`;

// ---------- núcleo puro (testado) ----------
/** Regra efetiva do produto: { origem, escopo, escopoId, caixaId, extras } ou origem 'nenhuma' (só os "sempre"). */
function regraEfetiva(prod, regras) {
  const r = (escopo, id) => (id ? regras.find((x) => x.escopo === escopo && String(x.escopo_id) === String(id)) : null);
  const ordem = [['produto', prod?.id, 'próprio do produto'], ['familia', prod?.parent_id, 'da família'], ['modelo', prod?.model_id, 'do modelo'],
    ['categoria', prod?.category_id, 'padrão da categoria']];
  for (const [escopo, id, origem] of ordem) {
    const x = r(escopo, id);
    if (x) return { origem, escopo, escopoId: String(id), caixaId: x.caixa_id == null ? null : Number(x.caixa_id), extras: (json(x.extras).ids || x.extras?.ids || []).map(Number) };
  }
  return { origem: 'nenhuma', escopo: null, escopoId: null, caixaId: null, extras: [] };
}
/** Custo de um PEDIDO (vários itens): sempre uma vez, a maior caixa, extras uma vez, gasolina por pacote. Centavos. */
function custoPedido(regrasItens, insumos, config) {
  const ativo = new Map(insumos.filter((i) => Number(i.ativo) !== 0).map((i) => [Number(i.id), i]));
  const linhas = [];
  for (const i of ativo.values()) if (Number(i.sempre) === 1) linhas.push({ id: Number(i.id), nome: i.nome, tipo: i.tipo, cents: Number(i.custo_cents) || 0 });
  const caixas = regrasItens.map((r) => ativo.get(Number(r.caixaId))).filter((c) => c && c.tipo === 'caixa' && Number(c.sempre) !== 1);
  if (caixas.length) { const c = caixas.sort((a, b) => (Number(b.ordem) - Number(a.ordem)) || (Number(b.custo_cents) - Number(a.custo_cents)))[0]; linhas.push({ id: Number(c.id), nome: c.nome, tipo: 'caixa', cents: Number(c.custo_cents) || 0 }); }
  const extras = new Set(regrasItens.flatMap((r) => r.extras || []).map(Number));
  for (const id of extras) { const e = ativo.get(id); if (e && Number(e.sempre) !== 1 && e.tipo !== 'caixa') linhas.push({ id, nome: e.nome, tipo: e.tipo, cents: Number(e.custo_cents) || 0 }); }
  const gas = gasolinaPorPacote(config);
  if (gas > 0) linhas.push({ id: null, nome: 'Gasolina (por pacote)', tipo: 'gasolina', cents: gas });
  return { cents: linhas.reduce((a, l) => a + l.cents, 0), linhas };
}
function gasolinaPorPacote(config = {}) {
  const v = Number(config.gasolina_viagem_cents) || 0; const p = Math.max(1, Number(config.pacotes_por_viagem) || 1);
  return Math.round(v / p);
}
/** Custo vigente numa data a partir do histórico [{custo_cents, desde}] (mais novo <= data). */
function custoEm(historico, atual, data) {
  const t = data ? new Date(data).getTime() : Date.now();
  const h = [...(historico || [])].filter((x) => new Date(x.desde).getTime() <= t).sort((a, b) => new Date(b.desde) - new Date(a.desde))[0];
  return h ? Number(h.custo_cents) : Number(atual) || 0;
}
/** Resumo legível de uma regra ("Etiqueta + Caixa P + Plástico bolha"). */
function resumoRegra(regra, insumos) {
  const m = new Map(insumos.map((i) => [Number(i.id), i]));
  const partes = insumos.filter((i) => Number(i.sempre) === 1 && Number(i.ativo) !== 0).map((i) => i.nome);
  if (regra?.caixaId && m.get(regra.caixaId)) partes.push(m.get(regra.caixaId).nome);
  for (const id of regra?.extras || []) if (m.get(id)) partes.push(m.get(id).nome);
  return partes.join(' + ') || 'nada';
}
/** Custo de envio de uma VENDA: insumos do pedido (custoPedido) + imposto % do valor da venda. Centavos. */
function envioDaVenda(custo, impostoPct, receitaCents) {
  const pct = Number(impostoPct) > 0 ? Number(impostoPct) : 0;
  const receita = Math.max(0, Math.round(Number(receitaCents) || 0));
  const imposto = Math.round((receita * pct) / 100);
  const insumosCents = Math.max(0, Math.round(Number(custo?.cents) || 0));
  return { insumos_cents: insumosCents, linhas: custo?.linhas || [], imposto_pct: pct || null, imposto_cents: imposto, total_cents: insumosCents + imposto };
}
function itensSaidos(sale) {
  const j = json(sale.sale_json); const st = String(sale.status || ''); const ship = String(sale.envio_status || j.shipment_status || j.details?.shipment_status || '');
  if (!SAIU.test(st) && !SAIU.test(ship)) return null;
  const out = new Map();
  for (const it of j.details?.items || j.items || []) { const sku = txt(it.sku, 120); if (sku) out.set(sku, (out.get(sku) || 0) + Math.max(1, Number(it.quantity || 1))); }
  return out;
}

// ---------- banco + rotas ----------
function createInsumosEnvio({ pool, notify = async () => {}, logger = console, now = () => Date.now(), tickMs = 10 * 60e3 } = {}) {
  let ready = null;
  function ensure() {
    if (!ready) ready = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS mdv_insumos (
        id INT AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(80) NOT NULL, tipo VARCHAR(12) NOT NULL, custo_cents INT NOT NULL DEFAULT 0,
        sempre TINYINT(1) NOT NULL DEFAULT 0, ativo TINYINT(1) NOT NULL DEFAULT 1, ordem INT NOT NULL DEFAULT 50,
        estoque INT NULL, estoque_min INT NULL, alerta_em DATETIME NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query(`CREATE TABLE IF NOT EXISTS mdv_insumos_custo (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, insumo_id INT NOT NULL, custo_cents INT NOT NULL, desde DATETIME NOT NULL, por VARCHAR(120) NULL,
        KEY idx_mdv_insumos_custo (insumo_id, desde)) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query(`CREATE TABLE IF NOT EXISTS mdv_insumos_config (
        k VARCHAR(40) NOT NULL PRIMARY KEY, v VARCHAR(80) NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query(`CREATE TABLE IF NOT EXISTS mdv_insumos_config_hist (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, k VARCHAR(40) NOT NULL, v VARCHAR(80) NULL, desde DATETIME NOT NULL, por VARCHAR(120) NULL,
        KEY idx_mdv_insumos_cfg_hist (k, desde)) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query(`CREATE TABLE IF NOT EXISTS mdv_envio_regra (
        escopo VARCHAR(12) NOT NULL, escopo_id VARCHAR(64) NOT NULL, caixa_id INT NULL, extras JSON NULL, por VARCHAR(120) NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY (escopo, escopo_id)) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query(`CREATE TABLE IF NOT EXISTS mdv_insumos_mov (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, insumo_id INT NOT NULL, qtd INT NOT NULL, motivo VARCHAR(20) NOT NULL, ref VARCHAR(100) NOT NULL DEFAULT '',
        por VARCHAR(120) NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY uq_mdv_insumos_mov (insumo_id, motivo, ref)) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      const [[c]] = await pool.query('SELECT COUNT(*) AS n FROM mdv_insumos');
      if (!Number(c?.n)) for (const p of PADRAO) await pool.query('INSERT INTO mdv_insumos (nome, tipo, sempre, ordem) VALUES (?, ?, ?, ?)', [p.nome, p.tipo, p.sempre, p.ordem]);
      await pool.query("INSERT IGNORE INTO mdv_insumos_config (k, v) VALUES ('estoque_desde', ?)", [new Date(now()).toISOString()]);
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }
  async function insumos({ todos = false } = {}) {
    await ensure();
    const [rows] = await pool.query(`SELECT id, nome, tipo, custo_cents, sempre, ativo, ordem, estoque, estoque_min FROM mdv_insumos ${todos ? '' : 'WHERE ativo = 1'} ORDER BY ordem, id`);
    return rows || [];
  }
  async function config() {
    await ensure();
    const [rows] = await pool.query('SELECT k, v FROM mdv_insumos_config');
    const m = Object.fromEntries((rows || []).map((r) => [r.k, r.v]));
    return { imposto_pct: m.imposto_pct == null || m.imposto_pct === '' ? null : Number(m.imposto_pct), gasolina_viagem_cents: Number(m.gasolina_viagem_cents) || 0,
      pacotes_por_viagem: Math.max(1, Number(m.pacotes_por_viagem) || 1), estoque_desde: m.estoque_desde || null };
  }
  async function regras() {
    await ensure();
    const [rows] = await pool.query('SELECT escopo, escopo_id, caixa_id, extras FROM mdv_envio_regra');
    return rows || [];
  }
  async function produtos(ids) {
    const lista = [...new Set((ids || []).map((x) => txt(x, 64)).filter(Boolean))].slice(0, 500);
    if (!lista.length) return [];
    const [rows] = await pool.query('SELECT id, name, sku, parent_id, model_id, category_id FROM products WHERE id IN (?)', [lista]);
    return rows || [];
  }
  async function nomeCategoria(id) {
    if (!id) return '';
    try { const [[r]] = await pool.query('SELECT name FROM categories WHERE id = ? LIMIT 1', [id]); return txt(r?.name, 120); } catch { return ''; }
  }

  // --- leitura para outros sistemas (painel): custo de envio de um pedido com 1 unidade de cada produto ---
  async function paraProdutos(ids) {
    const [ins, cfg, rg, prods] = await Promise.all([insumos(), config(), regras(), produtos(ids)]);
    const envio = {};
    for (const p of prods) {
      const regra = regraEfetiva(p, rg);
      const c = custoPedido([regra], ins, cfg);
      envio[p.id] = { custoCents: c.cents, linhas: c.linhas, origem: regra.origem, resumo: resumoRegra(regra, ins) };
    }
    return { config: { imposto_pct: cfg.imposto_pct, gasolina_por_pacote_cents: gasolinaPorPacote(cfg) }, envio };
  }

  // --- lucro da venda (financeiro de marketplace): custo de envio do pedido, custo da época ---
  async function custoDaVenda({ productIds = [], receitaCents = 0, data = null } = {}) {
    const [ins0, cfg0, rg, prods] = await Promise.all([insumos(), config(), regras(), produtos(productIds)]);
    let ins = ins0; let cfg = cfg0;
    if (data && Number.isFinite(new Date(data).getTime())) {
      const [hist] = await pool.query('SELECT insumo_id, custo_cents, desde FROM mdv_insumos_custo WHERE desde <= ?', [new Date(data)]);
      const [chist] = await pool.query('SELECT k, v, desde FROM mdv_insumos_config_hist WHERE desde <= ?', [new Date(data)]);
      ins = ins0.map((i) => ({ ...i, custo_cents: custoEm((hist || []).filter((h) => Number(h.insumo_id) === Number(i.id)), i.custo_cents, data) }));
      const daEpoca = (k) => { const h = (chist || []).filter((x) => x.k === k).sort((a, b) => new Date(b.desde) - new Date(a.desde))[0]; return h ? h.v : undefined; };
      cfg = { ...cfg0 };
      for (const k of ['imposto_pct', 'gasolina_viagem_cents', 'pacotes_por_viagem']) { const v = daEpoca(k); if (v !== undefined) cfg[k] = v == null || v === '' ? null : Number(v); }
    }
    const c = custoPedido(prods.map((p) => regraEfetiva(p, rg)), ins, cfg);
    return envioDaVenda(c, cfg.imposto_pct, receitaCents);
  }

  // --- tela do admin ---
  async function painel() {
    const [ins, cfg, rg] = await Promise.all([insumos({ todos: true }), config(), regras()]);
    const cats = rg.filter((r) => r.escopo === 'categoria');
    const nomes = await Promise.all(cats.map((r) => nomeCategoria(r.escopo_id)));
    return { insumos: ins, config: { ...cfg, gasolina_por_pacote_cents: gasolinaPorPacote(cfg) },
      padroesCategoria: cats.map((r, i) => { const re = regraEfetiva({ category_id: r.escopo_id }, [r]); return { categoriaId: r.escopo_id, categoria: nomes[i], resumo: resumoRegra(re, ins), caixaId: re.caixaId, extras: re.extras }; }) };
  }
  async function salvarInsumo(body = {}, auth = {}, id = null) {
    await ensure();
    const nome = txt(body.nome, 80); const tipo = TIPOS.includes(body.tipo) ? body.tipo : null;
    const custo = body.custo == null || body.custo === '' ? null : cents(body.custo);
    if (body.custo != null && body.custo !== '' && custo == null) fail(400, 'Custo inválido.');
    const estoque = body.estoque == null || body.estoque === '' ? null : Number.parseInt(body.estoque, 10);
    const minimo = body.estoque_min == null || body.estoque_min === '' ? null : Number.parseInt(body.estoque_min, 10);
    const por = txt(auth?.user?.name || auth?.user?.email || auth?.name || 'admin', 120);
    if (!id) {
      if (!nome || !tipo) fail(400, 'Informe nome e tipo.');
      if (tipo === 'etiqueta') fail(400, 'Já existe a etiqueta (custo fixo de todo envio).');
      const [r] = await pool.query('INSERT INTO mdv_insumos (nome, tipo, custo_cents, sempre, ordem, estoque, estoque_min) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [nome, tipo, custo || 0, body.sempre ? 1 : 0, Number.parseInt(body.ordem, 10) || (tipo === 'caixa' ? 14 : 30), Number.isFinite(estoque) ? estoque : null, Number.isFinite(minimo) ? minimo : null]);
      await pool.query('INSERT INTO mdv_insumos_custo (insumo_id, custo_cents, desde, por) VALUES (?, ?, ?, ?)', [r.insertId, custo || 0, new Date(now()), por]);
      return { ok: true, id: Number(r.insertId) };
    }
    const [[atual]] = await pool.query('SELECT id, tipo, custo_cents, sempre FROM mdv_insumos WHERE id = ?', [id]);
    if (!atual) fail(404, 'Insumo não encontrado.');
    const mudouCusto = custo != null && custo !== Number(atual.custo_cents);
    const sets = []; const vals = [];
    if (nome) { sets.push('nome = ?'); vals.push(nome); }
    if (mudouCusto) { sets.push('custo_cents = ?'); vals.push(custo); }
    if (body.ativo != null) { if (atual.tipo === 'etiqueta' && !body.ativo) fail(400, 'A etiqueta não sai: é custo de todo envio.'); sets.push('ativo = ?'); vals.push(body.ativo ? 1 : 0); }
    if (body.sempre != null && atual.tipo !== 'etiqueta') { sets.push('sempre = ?'); vals.push(body.sempre ? 1 : 0); }
    if (body.ordem != null && Number.isFinite(Number.parseInt(body.ordem, 10))) { sets.push('ordem = ?'); vals.push(Number.parseInt(body.ordem, 10)); }
    if (body.estoque_min !== undefined) { sets.push('estoque_min = ?'); vals.push(Number.isFinite(minimo) ? minimo : null); }
    if (body.estoque !== undefined && !Number.isFinite(Number(atual.estoque))) { sets.push('estoque = ?'); vals.push(Number.isFinite(estoque) ? estoque : null); }
    if (sets.length) await pool.query(`UPDATE mdv_insumos SET ${sets.join(', ')} WHERE id = ?`, [...vals, id]);
    if (mudouCusto) await pool.query('INSERT INTO mdv_insumos_custo (insumo_id, custo_cents, desde, por) VALUES (?, ?, ?, ?)', [id, custo, new Date(now()), por]);
    return { ok: true, id: Number(id) };
  }
  async function entradaEstoque(id, body = {}, auth = {}) {
    await ensure();
    const q = Number.parseInt(body.quantidade, 10);
    if (!Number.isFinite(q) || q === 0 || Math.abs(q) > 100000) fail(400, 'Quantidade inválida.');
    const [[i]] = await pool.query('SELECT id FROM mdv_insumos WHERE id = ?', [id]);
    if (!i) fail(404, 'Insumo não encontrado.');
    const ref = `manual:${now()}`;
    await pool.query('INSERT INTO mdv_insumos_mov (insumo_id, qtd, motivo, ref, por) VALUES (?, ?, ?, ?, ?)', [id, q, q > 0 ? 'entrada' : 'ajuste', ref, txt(auth?.user?.name || 'admin', 120)]);
    await pool.query('UPDATE mdv_insumos SET estoque = COALESCE(estoque, 0) + ?, alerta_em = IF(? > 0, NULL, alerta_em) WHERE id = ?', [q, q, id]);
    return { ok: true };
  }
  async function salvarConfig(body = {}, auth = {}) {
    await ensure();
    const vals = {};
    if (body.imposto_pct !== undefined) { const v = body.imposto_pct === '' || body.imposto_pct == null ? null : Number(String(body.imposto_pct).replace(',', '.')); if (v != null && !(v >= 0 && v <= 50)) fail(400, 'Imposto deve ser de 0 a 50%.'); vals.imposto_pct = v; }
    if (body.gasolina_viagem !== undefined) { const v = cents(body.gasolina_viagem); if (v == null) fail(400, 'Custo da viagem inválido.'); vals.gasolina_viagem_cents = v; }
    if (body.pacotes_por_viagem !== undefined) { const v = Number.parseInt(body.pacotes_por_viagem, 10); if (!(v >= 1 && v <= 1000)) fail(400, 'Pacotes por viagem: de 1 a 1000.'); vals.pacotes_por_viagem = v; }
    for (const [k, v] of Object.entries(vals)) {
      await pool.query('INSERT INTO mdv_insumos_config (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, v == null ? null : String(v)]);
      await pool.query('INSERT INTO mdv_insumos_config_hist (k, v, desde, por) VALUES (?, ?, ?, ?)', [k, v == null ? null : String(v), new Date(now()), txt(auth?.user?.name || 'admin', 120)]);
    }
    return { ok: true, config: await config() };
  }
  async function envioDoProduto(productId) {
    const [p] = await produtos([productId]);
    if (!p) fail(404, 'Produto não encontrado.');
    const [ins, cfg, rg] = await Promise.all([insumos(), config(), regras()]);
    const regra = regraEfetiva(p, rg);
    const cat = rg.find((r) => r.escopo === 'categoria' && String(r.escopo_id) === String(p.category_id));
    const padraoCat = cat ? regraEfetiva({ category_id: p.category_id }, [cat]) : null;
    const c = custoPedido([regra], ins, cfg);
    return { produto: { id: p.id, nome: p.name, sku: p.sku, categoriaId: p.category_id || null, categoria: await nomeCategoria(p.category_id), familiaId: p.parent_id || null },
      regra, custo: c, insumos: ins, padraoCategoria: padraoCat ? { ...padraoCat, resumo: resumoRegra(padraoCat, ins) } : null,
      imposto_pct: cfg.imposto_pct };
  }
  async function salvarEnvio(body = {}, auth = {}) {
    await ensure();
    const escopo = ESCOPOS.includes(body.escopo) ? body.escopo : 'produto';
    const escopoId = txt(body.escopoId, 64);
    if (!escopoId) fail(400, 'Informe o produto, a família ou a categoria.');
    const ins = await insumos();
    const ids = new Map(ins.map((i) => [Number(i.id), i]));
    const caixaId = body.caixaId == null || body.caixaId === '' ? null : Number(body.caixaId);
    if (caixaId != null && ids.get(caixaId)?.tipo !== 'caixa') fail(400, 'Caixa inválida.');
    const extras = [...new Set((Array.isArray(body.extras) ? body.extras : []).map(Number))].filter((id) => ids.get(id) && ids.get(id).tipo !== 'caixa' && Number(ids.get(id).sempre) !== 1);
    const por = txt(auth?.user?.name || auth?.user?.email || 'admin', 120);
    if (body.remover) { await pool.query('DELETE FROM mdv_envio_regra WHERE escopo = ? AND escopo_id = ?', [escopo, escopoId]); return { ok: true, removido: true }; }
    await pool.query(`INSERT INTO mdv_envio_regra (escopo, escopo_id, caixa_id, extras, por) VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE caixa_id = VALUES(caixa_id), extras = VALUES(extras), por = VALUES(por)`, [escopo, escopoId, caixaId, JSON.stringify({ ids: extras }), por]);
    // "usar como padrão da categoria" (pedido do dono 11:28): grava também o padrão da categoria do produto
    let padrao = null;
    if (escopo === 'produto' && body.padraoCategoria) {
      const [p] = await produtos([escopoId]);
      if (p?.category_id) {
        await pool.query(`INSERT INTO mdv_envio_regra (escopo, escopo_id, caixa_id, extras, por) VALUES ('categoria', ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE caixa_id = VALUES(caixa_id), extras = VALUES(extras), por = VALUES(por)`, [String(p.category_id), caixaId, JSON.stringify({ ids: extras }), por]);
        padrao = String(p.category_id);
      }
    }
    return { ok: true, padraoCategoria: padrao };
  }
  /** Produtos da categoria com envio próprio diferente do padrão (para "aplicar a todos", com a lista antes). */
  async function divergentesDaCategoria(categoriaId) {
    await ensure();
    const id = txt(categoriaId, 64); if (!id) fail(400, 'Categoria inválida.');
    const [rows] = await pool.query(`SELECT p.id, p.name, p.sku FROM mdv_envio_regra r JOIN products p ON p.id COLLATE utf8mb4_unicode_ci = r.escopo_id COLLATE utf8mb4_unicode_ci
      WHERE r.escopo = 'produto' AND p.category_id = ? AND p.status = 'active' ORDER BY p.name LIMIT 500`, [id]);
    return { produtos: rows || [] };
  }
  async function aplicarPadraoATodos(body = {}) {
    await ensure();
    const id = txt(body.categoriaId, 64); if (!id) fail(400, 'Categoria inválida.');
    if (body.confirmar !== true) fail(400, 'Confirme na tela.');
    const ids = (Array.isArray(body.produtos) ? body.produtos : []).map((x) => txt(x, 64)).filter(Boolean).slice(0, 500);
    if (!ids.length) return { ok: true, aplicados: 0 };
    const [r] = await pool.query(`DELETE r FROM mdv_envio_regra r JOIN products p ON p.id COLLATE utf8mb4_unicode_ci = r.escopo_id COLLATE utf8mb4_unicode_ci
      WHERE r.escopo = 'produto' AND p.category_id = ? AND r.escopo_id IN (?)`, [id, ids]);
    return { ok: true, aplicados: Number(r?.affectedRows || 0) };
  }

  // --- estoque: baixa por pedido que saiu da loja (uma vez), aviso no mínimo ---
  let rodando = false;
  async function tick() {
    if (rodando) return null; rodando = true;
    try {
      const cfg = await config();
      const desde = cfg.estoque_desde ? new Date(cfg.estoque_desde) : new Date(now());
      const ins = await insumos();
      if (!ins.some((i) => i.estoque != null)) return { pedidos: 0 };
      const [sales] = await pool.query(`SELECT m.channel, m.external_id, m.status, m.sale_json,
          IF(m.channel = 'mercado_livre', (SELECT j.shipment_status FROM mercado_livre_print_jobs j WHERE j.order_id = m.external_id
            OR (j.pack_id IS NOT NULL AND j.pack_id <> '' AND j.pack_id = JSON_UNQUOTE(JSON_EXTRACT(m.sale_json, '$.details.pack_id')))
            ORDER BY j.updated_at DESC LIMIT 1), NULL) AS envio_status
        FROM marketplace_sales_cache m WHERE m.occurred_at >= ? AND m.occurred_at > NOW() - INTERVAL 20 DAY ORDER BY m.occurred_at LIMIT 2000`, [desde]);
      const rg = await regras();
      // carrinho do ML (pack_id) = um pacote só: junta os itens dos pedidos e dá uma baixa
      const pacotes = new Map();
      for (const s of sales || []) {
        const itens = itensSaidos(s); if (!itens || !itens.size) continue;
        const pack = s.channel === 'mercado_livre' ? txt(json(s.sale_json).details?.pack_id, 40) : '';
        const ref = pack ? `${s.channel}:pack:${pack}` : `${s.channel}:${txt(s.external_id, 80)}`;
        const atual = pacotes.get(ref) || new Map();
        for (const [sku, q] of itens) atual.set(sku, (atual.get(sku) || 0) + q);
        pacotes.set(ref, atual);
      }
      let pedidos = 0;
      for (const [ref, itens] of pacotes) {
        const [[ja]] = await pool.query("SELECT 1 AS x FROM mdv_insumos_mov WHERE motivo = 'envio' AND ref = ? LIMIT 1", [ref]);
        if (ja) continue;
        const [prods] = await pool.query('SELECT id, sku, parent_id, model_id, category_id FROM products WHERE sku IN (?)', [[...itens.keys()]]);
        const c = custoPedido((prods || []).map((p) => regraEfetiva(p, rg)), ins, cfg);
        const usados = c.linhas.filter((l) => l.id != null && ins.find((i) => Number(i.id) === l.id)?.estoque != null);
        if (!usados.length) { await pool.query("INSERT IGNORE INTO mdv_insumos_mov (insumo_id, qtd, motivo, ref) VALUES (0, 0, 'envio', ?)", [ref]); continue; }
        for (const l of usados) {
          const [r] = await pool.query("INSERT IGNORE INTO mdv_insumos_mov (insumo_id, qtd, motivo, ref) VALUES (?, -1, 'envio', ?)", [l.id, ref]);
          if (r?.affectedRows) await pool.query('UPDATE mdv_insumos SET estoque = estoque - 1 WHERE id = ? AND estoque IS NOT NULL', [l.id]);
        }
        pedidos += 1;
      }
      const [baixos] = await pool.query('SELECT id, nome, estoque, estoque_min FROM mdv_insumos WHERE ativo = 1 AND estoque IS NOT NULL AND estoque_min IS NOT NULL AND estoque <= estoque_min AND alerta_em IS NULL');
      for (const b of baixos || []) {
        await notify([`📦 *Insumo acabando: ${b.nome}*`, `Restam: ${b.estoque}`, `Mínimo: ${b.estoque_min}`, '', '➜ Comprar e dar entrada em Insumos e envio (admin).'].join('\n')).catch(() => {});
        await pool.query('UPDATE mdv_insumos SET alerta_em = ? WHERE id = ?', [new Date(now()), b.id]);
      }
      return { pedidos, alertas: (baixos || []).length };
    } catch (e) { logger.warn?.('[insumos] estoque:', e?.message || e); return null; } finally { rodando = false; }
  }
  let timer = null;
  function start() { if (!timer && tickMs > 0) { timer = setInterval(() => { tick().catch(() => {}); }, tickMs); timer.unref?.(); } }

  function register(fastify, { requireAdminBearerToken, getAuth = async () => ({}), authorizeMonitor = null }) {
    const pre = { preHandler: requireAdminBearerToken };
    const handle = (fn) => async (request, reply) => {
      try { reply.header('Cache-Control', 'no-store'); return await fn(request); } catch (error) {
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
        logger.error?.('[insumos]', error?.message || error);
        return reply.code(500).send({ error: 'Falha nos insumos.' });
      }
    };
    const auth = (r) => getAuth(r).catch(() => ({}));
    fastify.get('/admin/insumos', pre, handle(() => painel()));
    fastify.post('/admin/insumos', pre, handle(async (r) => salvarInsumo(r.body || {}, await auth(r))));
    fastify.put('/admin/insumos/:id', pre, handle(async (r) => salvarInsumo(r.body || {}, await auth(r), Number.parseInt(r.params?.id, 10))));
    fastify.post('/admin/insumos/:id/estoque', pre, handle(async (r) => entradaEstoque(Number.parseInt(r.params?.id, 10), r.body || {}, await auth(r))));
    fastify.put('/admin/insumos-config', pre, handle(async (r) => salvarConfig(r.body || {}, await auth(r))));
    fastify.get('/admin/insumos/envio/:productId', pre, handle((r) => envioDoProduto(r.params?.productId)));
    fastify.put('/admin/insumos/envio', pre, handle(async (r) => salvarEnvio(r.body || {}, await auth(r))));
    fastify.get('/admin/insumos/categoria/:id/divergentes', pre, handle((r) => divergentesDaCategoria(r.params?.id)));
    fastify.post('/admin/insumos/categoria/aplicar', pre, handle((r) => aplicarPadraoATodos(r.body || {})));
    if (typeof authorizeMonitor === 'function') {
      fastify.get('/agent/monitor/insumos', async (request, reply) => {
        if (!authorizeMonitor(request.headers)) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
        return handle((r) => paraProdutos(String(r.query?.productIds || '').split(',')))(request, reply);
      });
    }
  }

  return { ensure, insumos, config, regras, custoDaVenda, painel, salvarInsumo, entradaEstoque, salvarConfig, envioDoProduto, salvarEnvio,
    divergentesDaCategoria, aplicarPadraoATodos, paraProdutos, tick, start, register };
}

module.exports = { createInsumosEnvio, regraEfetiva, custoPedido, envioDaVenda, gasolinaPorPacote, custoEm, resumoRegra, itensSaidos, PADRAO, TIPOS, brl };
