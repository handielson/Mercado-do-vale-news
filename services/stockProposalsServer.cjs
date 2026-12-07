'use strict';
// stock-proposals-v1 (02/12/2026): propostas de correção de estoque da Estela (auditor) e do Miguel (anúncios) para a aba
// Aprovar do painel do servidor de casa, e a rota de APLICAR, que só funciona com aprovação registrada do dono.
// - GET  /agent/monitor/stock-proposals            só leitura (chave do monitor, x-agent-key)
// - POST /agent/monitor/stock-proposals/aplicar    uma ação da lista fechada, idempotente, com histórico (antes/depois/resultado)
// - POST /agent/monitor/stock-proposals/recusar    a mesma proposta (id + assinatura) não volta
// - GET  /agent/monitor/stock-proposals/historico  últimas decisões
// Cada ação usa o caminho oficial que já existe no MdV (ver docs/propostas-estoque.md). Nada é aplicado sem aprovação.
const crypto = require('node:crypto');
const core = require('./stockProposalsCore.cjs');

const parse = (v, fb) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v); } catch { return fb; } };
const sha = (t) => crypto.createHash('sha1').update(String(t)).digest('hex');
const fail = (statusCode, message, extra = {}) => { throw Object.assign(new Error(message), { statusCode, ...extra }); };
const PAID = ['paid', 'partial'];
const SERIAL_CATEGORY_IDS = new Set(['8b7c4852-c195-4527-8fd7-c3cc2debda42', '4397aa39-99c3-48a5-aecf-0b04d9d12016', 'fd2b4b01-e8d7-4085-848e-18176aa58a66']);
const AUDITORIA_NOVA = new Set(['lancar_saida_bling', 'cancelar_venda_duplicada', 'encerrar_revisao_venda']);
const toSql = (v) => (v instanceof Date ? v.toISOString().slice(0, 19).replace('T', ' ') : v);
const ms = (v) => (v instanceof Date ? v.getTime() : Date.parse(String(v || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v || '')) ? '' : 'Z')));

/** Chave de negócio: a mesma correção não roda duas vezes, mesmo vinda de outra proposta. null = repetível (balanço, reenvio). */
function chaveNegocio(p) {
  const a = p.acao?.parametros || {};
  switch (p.acao?.tipo) {
    case 'lancar_saida_bling': return `lancar_saida_bling:${a.sale_id}:${a.product_id}`;
    case 'cancelar_venda_duplicada': return `cancelar_venda:${a.cancelar}`;
    case 'encerrar_revisao_venda': return `encerrar_revisao:${a.sale_id}`;
    case 'baixa_aparelho': return `baixa_aparelho:${a.unit_id}`;
    case 'devolver_estoque_cancelamento': return `devolver_cancelamento:${a.canal}:${a.pedido}`; // cancel-after-print-v1
    default: return null;
  }
}

/**
 * deps: { pool, authorize(headers), call(method, url, body) → {status, json} (rota oficial do próprio server.js),
 *   getEstela() → stockAuditorVps, getMiguel() → marketplaceStockCheckVps, getPhoneSync() → phoneBlingStockSync,
 *   writeOffs (createStockWriteOffs), resync(productIds, motivo), notify: { estela(text), miguel(text) }, isLocked() }
 */
function createStockProposals(deps = {}) {
  const { pool, now = () => Date.now(), logger = console } = deps;
  const getEstela = deps.getEstela || (() => null);
  const getMiguel = deps.getMiguel || (() => null);
  let ready = null;
  let cache = null;
  // cancel-after-print-v1: outras fontes de propostas da Estela (ex.: pedido de marketplace cancelado depois da etiqueta impressa).
  // fonte: { propostas() → [proposta crua], estoqueDoPedido(canal, conexao, pedido), marcarDevolvido(canal, pedido) }
  const fontesExtras = new Map();
  function addFonte(nome, fonte) { if (fonte && typeof fonte.propostas === 'function') { fontesExtras.set(String(nome), fonte); cache = null; } }

  function ensure() {
    if (!ready) ready = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS stock_proposal_state (
        chave CHAR(40) PRIMARY KEY, proposta_id VARCHAR(120) NOT NULL, assinatura VARCHAR(20) NOT NULL, agente VARCHAR(20) NOT NULL,
        acao VARCHAR(40) NULL, chave_negocio VARCHAR(200) NULL, status VARCHAR(12) NOT NULL, proposta JSON NULL, resultado JSON NULL,
        decidido_por VARCHAR(120) NULL, aprovado_em DATETIME NULL, erro TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_sps_id (proposta_id), INDEX idx_sps_negocio (chave_negocio, status)
      ) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query(`CREATE TABLE IF NOT EXISTS stock_proposal_log (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, chave CHAR(40) NOT NULL, proposta_id VARCHAR(120) NOT NULL, agente VARCHAR(20) NOT NULL,
        acao VARCHAR(40) NULL, evento VARCHAR(12) NOT NULL, quem VARCHAR(120) NULL, aprovado_em DATETIME NULL,
        antes JSON NULL, depois JSON NULL, resultado VARCHAR(20) NOT NULL, detalhe TEXT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_spl_created (created_at), INDEX idx_spl_proposta (proposta_id)
      ) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }
  const chaveDe = (p) => sha(`${p.id}|${p.assinatura}`);

  // ── Evidência do Bling para fechar a venda em revisão ──
  async function evidenciaRevisao(saleId, abertasSemSaida) {
    let report;
    try { ({ report } = await require('./saleStockReconciliation.cjs').loadReport(pool, saleId)); }
    catch (e) { return { semEvidencia: e.message }; }
    if (report.some((r) => r.conflict)) return { semEvidencia: 'Movimentos parciais ou duplicados: precisa investigar.' };
    const missing = report.filter((r) => !r.confirmed);
    if (!missing.length) return { semEvidencia: 'Nada sem baixa local.' };
    const [[sale]] = await pool.query('SELECT id, created_at FROM sales WHERE id = ?', [saleId]);
    const t = ms(sale?.created_at);
    const evidencias = [];
    for (const item of missing) {
      const [[prod]] = await pool.query('SELECT bling_id FROM products WHERE id = ?', [item.product_id]);
      const [applied] = await pool.query(`SELECT proposta_id, updated_at, resultado FROM stock_proposal_state WHERE chave_negocio = ? AND status = 'aplicada' LIMIT 1`,
        [`lancar_saida_bling:${saleId}:${item.product_id}`]);
      if (applied[0] && Number(parse(applied[0].resultado, {})?.quantidade) === Number(item.quantity)) {
        evidencias.push({ product_id: item.product_id, source: 'bling', quantity: item.quantity, reference: core.ref8(saleId),
          note: `Saída lançada no Bling pela proposta aprovada ${applied[0].proposta_id} (lançamento corretivo).` });
        continue;
      }
      if (!prod?.bling_id) return { semEvidencia: `Produto ${item.sku || item.product_id} sem vínculo com o Bling.` };
      if (abertasSemSaida.has(`${saleId}:${item.product_id}`)) return { semEvidencia: `A Estela não achou a saída de ${item.sku || 'um item'} no Bling.` };
      const [ev] = await pool.query(`SELECT JSON_UNQUOTE(JSON_EXTRACT(payload,'$.eventId')) AS event_id, JSON_EXTRACT(payload,'$.data.quantidade') AS qty, MIN(received_at) AS at
        FROM webhook_logs WHERE source = 'bling-webhook' AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.data.operacao')) = 'S'
          AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.data.produto.id')) = ? AND received_at BETWEEN ? AND ?
        GROUP BY event_id, qty ORDER BY at`, [String(prod.bling_id), toSql(new Date(t - 2 * 60e3)), toSql(new Date(t + 30 * 60e3))]);
      const total = ev.reduce((s, r) => s + (Number(r.qty) || 0), 0);
      if (total < Number(item.quantity)) return { semEvidencia: `Sem aviso de saída do Bling para ${item.sku || 'um item'} perto da hora da venda.` };
      const hora = new Date(ms(ev[0].at)).toLocaleString('pt-BR', { timeZone: 'America/Recife' });
      evidencias.push({ product_id: item.product_id, source: 'bling', quantity: item.quantity, reference: core.ref8(saleId),
        note: `Aviso de saída do Bling (operação S) de ${total} un. recebido em ${hora}, até 30 min depois da venda.` });
    }
    return { evidencias };
  }

  // ── Montar a lista (Estela + Miguel) ──
  async function montar() {
    await ensure();
    const fontes = {};
    const todas = [];
    const estela = getEstela();
    if (estela && typeof estela.list === 'function') {
      try {
        const findings = await estela.list();
        const abertasSemSaida = new Set(findings.filter((f) => f.type === 'venda_sem_saida_bling').map((f) => `${f.sale_id}:${f.product_id}`));
        for (const f of findings) {
          const extra = f.type === 'venda_em_revisao' && f.sale_id ? await evidenciaRevisao(f.sale_id, abertasSemSaida) : {};
          const p = core.deEstela(f, extra);
          if (p) todas.push(p);
        }
        fontes.estela = { ok: true, achados: findings.length };
      } catch (e) { fontes.estela = { ok: false, erro: e.message }; }
    } else fontes.estela = { ok: false, erro: 'Estela não está no ar' };
    const miguel = getMiguel();
    if (miguel && typeof miguel.propostas === 'function') {
      try {
        const lista = await miguel.propostas();
        for (const raw of lista || []) { const p = core.normalizar({ ...raw, agente: 'miguel' }); if (p) todas.push(p); }
        fontes.miguel = { ok: true, achados: (lista || []).length };
      } catch (e) { fontes.miguel = { ok: false, erro: e.message }; }
    } else fontes.miguel = { ok: false, erro: 'Miguel não está no ar' };
    for (const [nome, fonte] of fontesExtras) {
      try {
        const lista = await fonte.propostas();
        for (const raw of lista || []) { const p = core.normalizar(raw); if (p) todas.push(p); }
        fontes[nome] = { ok: true, achados: (lista || []).length };
      } catch (e) { fontes[nome] = { ok: false, erro: e.message }; }
    }
    // decididas (aplicada, recusada, aplicando) com a MESMA assinatura não voltam; falhou e simulada voltam com o motivo.
    const [rows] = await pool.query(`SELECT chave, status, erro, resultado, updated_at FROM stock_proposal_state`);
    const st = new Map(rows.map((r) => [r.chave, r]));
    const abertas = [];
    for (const p of todas) {
      const s = st.get(chaveDe(p));
      if (s && ['aplicada', 'recusada', 'aplicando'].includes(s.status)) continue;
      if (s?.status === 'falhou') p.ultima_tentativa = { status: 'falhou', erro: String(s.erro || '').slice(0, 300), em: toSql(s.updated_at) };
      if (s?.status === 'simulada') p.ultima_tentativa = { status: 'simulada', erro: 'Sincronização de celulares em simulação: nada foi ao Bling.', em: toSql(s.updated_at) };
      abertas.push(p);
    }
    // Falhou no meio (já fez algum passo): continua aparecendo para terminar, mesmo que o problema tenha saído da lista.
    const ids = new Set(abertas.map((p) => `${p.id}|${p.assinatura}`));
    for (const s of rows.filter((r) => r.status === 'falhou')) {
      const passos = parse(s.resultado, {})?.passos || {};
      if (!Object.keys(passos).length) continue;
      const [[full]] = await pool.query('SELECT proposta FROM stock_proposal_state WHERE chave = ?', [s.chave]);
      const p = parse(full?.proposta, null);
      if (!p || ids.has(`${p.id}|${p.assinatura}`)) continue;
      abertas.push({ ...p, ultima_tentativa: { status: 'falhou', parcial: true, passos_feitos: Object.keys(passos), erro: String(s.erro || '').slice(0, 300), em: toSql(s.updated_at) } });
    }
    const ord = core.ordenar(abertas);
    return { gerado_em: new Date(now()).toISOString(), propostas: ord.filter((p) => p.acao), avisos: ord.filter((p) => !p.acao), fontes };
  }
  async function lista({ novo = false } = {}) {
    if (!novo && cache && now() - cache.em < 60e3) return cache.dados;
    const dados = await montar();
    cache = { em: now(), dados };
    return dados;
  }
  async function listar(query = {}) {
    const d = await lista({ novo: String(query.novo || '') === '1' });
    const porAgente = {};
    for (const p of [...d.propostas, ...d.avisos]) {
      porAgente[p.agente] ||= { propostas: 0, avisos: 0 };
      porAgente[p.agente][p.acao ? 'propostas' : 'avisos'] += 1;
    }
    const limite = Math.min(Math.max(Number(query.limite) || 300, 1), 1000);
    return { formato: core.FORMATO, gerado_em: d.gerado_em, fontes: d.fontes,
      totais: { propostas: d.propostas.length, avisos: d.avisos.length, por_agente: porAgente },
      acoes: Object.fromEntries(Object.entries(core.ACOES).map(([k, v]) => [k, { titulo: v.titulo, agentes: v.agentes, dinheiro: v.dinheiro, risco: v.risco.nivel }])),
      propostas: d.propostas.slice(0, limite), avisos: d.avisos.slice(0, limite) };
  }

  // Auditoria nova antes de mexer (confere de novo vendas, avisos do Bling e aparelhos).
  async function auditoriaNova() {
    const estela = getEstela();
    if (!estela?.run) fail(503, 'A Estela não está no ar.');
    const t0 = now();
    const r = await estela.run();
    if (!r?.skipped) return;
    for (let i = 0; i < 20; i += 1) { // no máx. ~60 s: a chamada do painel passa pelo Cloudflare (limite ~100 s)
      await new Promise((res) => setTimeout(res, 3000));
      const last = parse((await estela.config?.())?.last_run, null);
      if (last?.at && Date.parse(last.at) >= t0) return;
    }
    fail(503, 'A auditoria está ocupada; tente de novo em 1 minuto.');
  }

  async function chamar(method, url, body) {
    if (typeof deps.call !== 'function') fail(503, 'Caminho interno do MdV indisponível.');
    const r = await deps.call(method, url, body);
    if (!r || r.status >= 400) fail(502, `${method} ${url.split('?')[0]} respondeu ${r?.status}: ${String(r?.json?.error || r?.text || '').slice(0, 200)}`);
    return r.json;
  }

  // ── Executores (um por ação da lista fechada) ──
  const EXEC = {
    async encerrar_revisao_venda(a, ctx) {
      const { reconcileStock, loadReport } = require('./saleStockReconciliation.cjs');
      const antes = (await loadReport(pool, a.sale_id)).report;
      const r = await reconcileStock(pool, a.sale_id, a.evidencias, `${ctx.quem} (aprovado no painel; proposta da Estela)`);
      return { antes: { produtos: antes }, depois: { status: r.status }, resultado: `Revisão da venda #${core.ref8(a.sale_id)} ${r.status === 'success' ? 'fechada' : 'atualizada (ainda tem outro problema)'}.` };
    },
    async lancar_saida_bling(a) {
      const [[sale]] = await pool.query('SELECT id, payment_status FROM sales WHERE id = ?', [a.sale_id]);
      if (!sale || !PAID.includes(sale.payment_status)) fail(409, 'A venda não está paga.');
      const [[p]] = await pool.query('SELECT id, sku, bling_id, is_combo, track_inventory, category_id FROM products WHERE id = ?', [a.product_id]);
      if (!p || String(p.bling_id) !== a.bling_id) fail(409, 'O vínculo do produto com o Bling mudou.');
      if (Number(p.is_combo) || !Number(p.track_inventory)) fail(409, 'Kit ou produto sem controle de estoque.');
      const [[u]] = await pool.query('SELECT COUNT(*) AS n FROM units WHERE product_id = ?', [a.product_id]);
      if (SERIAL_CATEGORY_IDS.has(String(p.category_id)) || Number(u?.n)) fail(409, 'Celular/tablet: o estoque é do MdV (não lança saída no Bling).');
      const [[fila]] = await pool.query(`SELECT COUNT(*) AS n FROM bling_stock_webhook_inbox WHERE status IN ('pending','processing')
        AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.data.produto.id')) = ?`, [a.bling_id]).catch(() => [[{ n: 0 }]]);
      if (Number(fila?.n)) fail(409, `Ainda há ${fila.n} aviso(s) do Bling na fila para este produto: espere processar e tente de novo.`);
      const r = await chamar('POST', '/api/bling?resource=stock-sync', { blingId: p.bling_id, quantity: a.quantidade, notes: a.observacao, operation: 'S' });
      return { antes: { bling_id: a.bling_id }, depois: { operacao: 'S', quantidade: a.quantidade, deposito: r?.depositoNome || r?.depositoId || null, observacao: a.observacao },
        quantidade: a.quantidade, resultado: `Saída de ${a.quantidade}x ${p.sku || 'produto'} lançada no Bling ("${a.observacao}").` };
    },
    async cancelar_venda_duplicada(a, ctx) {
      const passos = ctx.passos;
      const [[dup]] = await pool.query('SELECT id, customer_id, total, payment_status, return_status, refund_cash_session_id FROM sales WHERE id = ?', [a.cancelar]);
      const [[keep]] = await pool.query('SELECT id, customer_id, total, payment_status FROM sales WHERE id = ?', [a.manter]);
      if (!dup || !keep) fail(404, 'Venda não encontrada.');
      if (!PAID.includes(keep.payment_status)) fail(409, 'A venda que fica não está paga: confira à mão.');
      if (dup.return_status) fail(409, 'A venda repetida tem devolução registrada: use Devolver itens.');
      if (!passos.status && !PAID.includes(dup.payment_status)) fail(409, 'A venda repetida já não está paga.');
      const [dupItems] = await pool.query('SELECT si.product_id, si.quantity, si.serialized_unit_id, si.imei, p.is_combo, p.bling_id, p.category_id FROM sale_items si LEFT JOIN products p ON p.id = si.product_id WHERE si.sale_id = ?', [dup.id]);
      const [keepItems] = await pool.query('SELECT product_id, quantity, serialized_unit_id, imei FROM sale_items WHERE sale_id = ?', [keep.id]);
      const sig = (xs) => xs.map((i) => `${i.product_id}x${Number(i.quantity)}`).sort().join('|');
      if (String(dup.customer_id || '') !== String(keep.customer_id || '') || Math.abs(Number(dup.total) - Number(keep.total)) > 0.009 || sig(dupItems) !== sig(keepItems))
        fail(409, 'As duas vendas não são mais iguais (cliente, total ou itens): confira à mão.');
      if (dupItems.some((i) => Number(i.is_combo))) fail(409, 'Venda com kit: cancelar pela tela de vendas (o kit precisa da escolha dos itens).');
      const [coins] = await pool.query(`SELECT COUNT(*) AS n FROM coin_transactions WHERE reference_id = ? AND type = 'earn_referral' AND status = 'completed' AND amount > 0`, [dup.id]).catch(() => [[{ n: 0 }]]);
      if (Number(coins[0]?.n)) fail(409, 'A venda repetida deu moedas de indicação: cancelar pela tela de vendas.');
      const antes = { venda: { id: dup.id, status: dup.payment_status, total: Number(dup.total) } };
      const reason = `Cancelamento PDV #${core.ref8(dup.id)} (venda duplicada da #${core.ref8(keep.id)}; aprovado no painel)`;
      // 1) status cancelado + caixa do estorno (a mesma rota do PDV: grava o evento de cancelamento no caixa)
      if (!passos.status) {
        let caixa = null;
        if (dup.payment_status !== 'cancelled') {
          const [open] = await pool.query(`SELECT id, operator_name FROM pdv_cash_sessions WHERE status = 'open'`);
          if (open.length > 1) fail(409, 'Há mais de um caixa aberto: cancele pela tela de vendas no caixa certo.');
          caixa = open[0] || null;
          await chamar('PATCH', `/table-data/sales/${encodeURIComponent(dup.id)}?pk=id`, { payment_status: 'cancelled', refund_cash_session_id: caixa?.id || null });
        }
        await ctx.salvarPasso('status', { caixa: caixa ? { id: caixa.id, operador: caixa.operator_name || null } : null });
      }
      // 2) devolução por local (só o que esta venda tirou; repetir não devolve de novo)
      if (!passos.restauro) {
        const rows = await chamar('POST', '/stock-locations/sale-restores', { sale_id: dup.id, reason, notes: 'Devolucao automatica pelo fluxo de venda PDV.' });
        await ctx.salvarPasso('restauro', (Array.isArray(rows) ? rows : []).map((r) => ({ product_id: r.product_id, q: Number(r.quantity_restored) || 0 })));
      }
      // 3) aparelhos: o que continua vendido na outra venda NÃO volta (só passa a apontar para ela)
      if (!passos.aparelhos) {
        const feitos = [];
        for (const it of dupItems.filter((i) => i.serialized_unit_id)) {
          const [[u]] = await pool.query('SELECT id, status, sale_id FROM units WHERE id = ?', [it.serialized_unit_id]);
          if (!u) continue;
          const naOutra = keepItems.some((k) => k.serialized_unit_id === u.id || (k.imei && it.imei && String(k.imei) === String(it.imei)));
          if (naOutra) {
            if (u.sale_id === dup.id) { await chamar('PUT', `/units/${encodeURIComponent(u.id)}`, { sale_id: keep.id }); feitos.push({ unit_id: u.id, ficou: 'vendido', venda: keep.id }); }
            else feitos.push({ unit_id: u.id, ficou: 'vendido (sem mudança)' });
            continue;
          }
          if (u.sale_id !== dup.id || !['sold', 'reserved'].includes(u.status)) continue;
          await chamar('PUT', `/units/${encodeURIComponent(u.id)}`, { status: 'available', order_id: null, sale_id: null, reserved_at: null, sold_at: null });
          feitos.push({ unit_id: u.id, ficou: 'disponível' });
        }
        await ctx.salvarPasso('aparelhos', feitos);
      }
      // 4) Bling: entrada do que voltou por local (acessórios; celular é espelhado pela sincronização de celulares)
      if (!passos.bling) {
        const serial = new Set(dupItems.filter((i) => i.serialized_unit_id || i.imei || SERIAL_CATEGORY_IDS.has(String(i.category_id))).map((i) => i.product_id));
        const porProduto = new Map();
        for (const r of ctx.passosAtual.restauro || []) if (r.q > 0 && !serial.has(r.product_id)) porProduto.set(r.product_id, (porProduto.get(r.product_id) || 0) + r.q);
        const enviados = [];
        for (const [productId, q] of porProduto) {
          const it = dupItems.find((i) => i.product_id === productId);
          if (!it?.bling_id) continue;
          await chamar('POST', '/api/bling?resource=stock-sync', { blingId: it.bling_id, quantity: q, notes: reason, operation: 'E' });
          enviados.push({ product_id: productId, q });
        }
        await ctx.salvarPasso('bling', enviados);
      }
      // 5) créditos de entrega da venda repetida
      if (!passos.entregas) {
        const [cr] = await pool.query(`SELECT id FROM delivery_credits WHERE sale_id = ? AND status <> 'cancelled'`, [dup.id]);
        for (const c of cr) await chamar('PATCH', `/table-data/delivery_credits/${encodeURIComponent(c.id)}?pk=id`, { status: 'cancelled', updated_at: new Date(now()).toISOString().slice(0, 19).replace('T', ' ') });
        await ctx.salvarPasso('entregas', cr.length);
      }
      const p = ctx.passosAtual;
      return { antes, depois: { venda: { id: dup.id, status: 'cancelled' }, caixa: p.status?.caixa || null, devolvido: p.restauro, aparelhos: p.aparelhos, bling_entrada: p.bling, creditos_entrega: p.entregas },
        resultado: `Venda #${core.ref8(dup.id)} cancelada${p.status?.caixa ? ` (estorno no caixa de ${p.status.caixa.operador || 'aberto'})` : ' (sem caixa aberto: sem estorno lançado)'}; aparelho da #${core.ref8(keep.id)} continua vendido.` };
    },
    async ajustar_bling_celular(a, ctx) {
      const sync = deps.getPhoneSync?.();
      if (!sync?.syncProduct) fail(503, 'Sincronização de celulares indisponível.');
      const r = await sync.syncProduct(a.product_id, `proposta aprovada (Estela) por ${ctx.quem}`);
      const plan = r.plan || {};
      const antes = { bling: plan.bling_deposit ?? a.de }, depois = { mdv: plan.target ?? a.para };
      if (r.state === 'dry_run') return { simulada: true, antes, depois, resultado: `Simulação: o Bling iria de ${antes.bling} para ${depois.mdv}, mas a sincronização está em simulação (nada enviado).` };
      if (r.state === 'ok') return { antes, depois, resultado: 'O Bling já estava igual ao MdV.' };
      if (r.state !== 'applied') fail(409, `Sincronização respondeu: ${r.state}`);
      return { antes, depois, resultado: `Bling ajustado de ${antes.bling} para ${depois.mdv} (balanço).` };
    },
    async reenviar_estoque_anuncio(a) {
      if (typeof deps.resync !== 'function') fail(503, 'Envio de estoque aos anúncios indisponível.');
      const r = await deps.resync(a.product_ids, 'agent_proposal_miguel');
      return { antes: null, depois: r ?? null, resultado: `Estoque reenviado aos anúncios de ${a.product_ids.length} produto(s) pelo envio normal.` };
    },
    // cancel-after-print-v1 (07/12/2026): pacote não enviado → os itens voltam ao estoque pelo caminho oficial de cada tipo.
    async devolver_estoque_cancelamento(a, ctx) {
      const fonte = fontesExtras.get('cancelamentos');
      const label = { mercado_livre: 'Mercado Livre', tiktok: 'TikTok Shop', shopee: a.conexao && a.conexao !== 'primary' ? 'Shopee G' : 'Shopee MV' }[a.canal] || a.canal;
      const antes = { canal: a.canal, pedido: a.pedido, itens: a.itens };
      if (!ctx.passos.conferido) {
        const st = await fonte?.estoqueDoPedido?.(a.canal, a.conexao, a.pedido);
        if (st?.estado === 'voltou') return { antes, depois: { estoque: 'já tinha voltado' }, resultado: 'O estoque já tinha voltado sozinho: nada lançado.' };
        await ctx.salvarPasso('conferido', true);
      }
      const notes = `Devolução do pedido ${label} ${a.pedido} cancelado (pacote não enviado)`;
      for (const [n, it] of a.itens.entries()) {
        const passo = `item${n}`;
        if (ctx.passosAtual[passo]) continue;
        if (it.unit_id) {
          const [[u]] = await pool.query('SELECT id, status, sale_id, product_id, order_id FROM units WHERE id = ?', [it.unit_id]);
          if (!u || u.product_id !== it.product_id) fail(409, 'Aparelho não encontrado nesse produto.');
          if (!['sold', 'reserved'].includes(u.status)) { await ctx.salvarPasso(passo, { unit_id: u.id, ficou: `${u.status} (sem mudança)` }); continue; }
          await chamar('PUT', `/units/${encodeURIComponent(u.id)}`, { status: 'available', order_id: null, sale_id: null, reserved_at: null, sold_at: null });
          await ctx.salvarPasso(passo, { unit_id: u.id, ficou: 'disponível' });
        } else {
          const [[p]] = await pool.query('SELECT id, sku, bling_id, is_combo, track_inventory, category_id FROM products WHERE id = ?', [it.product_id]);
          if (!p || String(p.bling_id) !== String(it.bling_id)) fail(409, 'O vínculo do produto com o Bling mudou.');
          const [[un]] = await pool.query('SELECT COUNT(*) AS n FROM units WHERE product_id = ?', [it.product_id]);
          if (SERIAL_CATEGORY_IDS.has(String(p.category_id)) || Number(un?.n)) fail(409, 'Celular/tablet: o estoque é do MdV (não lança entrada no Bling).');
          await chamar('POST', '/api/bling?resource=stock-sync', { blingId: String(p.bling_id), quantity: it.quantidade, notes, operation: 'E' });
          await ctx.salvarPasso(passo, { product_id: p.id, sku: p.sku, entrada: it.quantidade });
        }
      }
      await fonte?.marcarDevolvido?.(a.canal, a.pedido);
      const feitos = a.itens.map((_, n) => ctx.passosAtual[`item${n}`]);
      return { antes, depois: { itens: feitos, observacao: notes },
        resultado: feitos.map((f) => (f.unit_id ? `aparelho ${f.ficou}` : `entrada de ${f.entrada}x ${f.sku || 'produto'} no Bling`)).join('; ') + '.' };
    },
    async baixa_aparelho(a, ctx) {
      if (!deps.writeOffs?.create) fail(503, 'Baixa de estoque indisponível.');
      const r = await deps.writeOffs.create({ kind: a.kind, reason: a.reason, responsible: ctx.quem, product_id: a.product_id, unit_id: a.unit_id }, { createdBy: 'agente-estela' });
      return { antes: { unit_id: a.unit_id, status: 'available' }, depois: { status: 'written_off', baixa_id: r.id }, resultado: `Baixa do aparelho ${r.imei ? `IMEI final ${String(r.imei).slice(-6)}` : ''} gravada no MdV.` };
    },
  };

  async function lerEstado(chave) { const [[s]] = await pool.query('SELECT * FROM stock_proposal_state WHERE chave = ?', [chave]); return s || null; }
  async function registrar(row) {
    await pool.query(`INSERT INTO stock_proposal_log (chave, proposta_id, agente, acao, evento, quem, aprovado_em, antes, depois, resultado, detalhe) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [row.chave, row.proposta_id, row.agente, row.acao || null, row.evento, row.quem || null, row.aprovado_em ? toSql(new Date(row.aprovado_em)) : null,
        row.antes == null ? null : JSON.stringify(row.antes), row.depois == null ? null : JSON.stringify(row.depois), row.resultado, row.detalhe ? String(row.detalhe).slice(0, 4000) : null]);
  }
  async function avisar(p, info) {
    const fn = deps.notify?.[p.agente];
    if (typeof fn !== 'function') return false;
    try { await fn(core.mensagemResultado(p, info)); return true; } catch (e) { logger.warn?.(`[stock-proposals] aviso no grupo falhou: ${e.message}`); return false; }
  }

  async function aplicar(body = {}) {
    await ensure();
    if (typeof deps.isLocked === 'function' && await deps.isLocked()) fail(423, 'Emergência ligada: nada é aplicado até destravar.');
    const aprovacao = core.validarAprovacao(body, now());
    const id = String(body.id || '');
    const assin = String(body.assinatura || '');
    if (!id || !assin) fail(400, 'Informe id e assinatura da proposta.');
    const chave = sha(`${id}|${assin}`);
    const anterior = await lerEstado(chave);
    if (anterior?.status === 'aplicada') return { ok: true, repetida: true, status: 'aplicada', resultado: parse(anterior.resultado, {})?.resultado || 'já aplicada' };
    if (anterior?.status === 'aplicando') fail(409, 'Esta proposta já está sendo aplicada.');
    if (anterior?.status === 'recusada') fail(409, 'Esta proposta foi recusada.');
    const prevPassos = parse(anterior?.resultado, {})?.passos || {};
    let p = null;
    if (anterior?.status === 'falhou' && Object.keys(prevPassos).length) {
      // Falhou no meio: continua de onde parou com a proposta que foi aprovada (o problema pode já ter sumido da lista).
      p = parse(anterior.proposta, null);
    } else {
      // Proposta atual (lista nova). Ações que mexem em venda/Bling rodam antes uma auditoria nova.
      p = (await lista()).propostas.find((x) => x.id === id) || null;
      if (!p && (await lista()).avisos.some((x) => x.id === id)) fail(400, 'Isto é só um aviso: não tem ação para aplicar.');
      if (p && p.agente === 'estela' && AUDITORIA_NOVA.has(p.acao.tipo)) await auditoriaNova();
      p = (await lista({ novo: true })).propostas.find((x) => x.id === id) || null;
    }
    if (!p) fail(409, 'A proposta não está mais aberta (o problema pode ter sido resolvido). Atualize a lista.');
    if (!p.acao || !core.ACOES[p.acao.tipo]) fail(400, 'Ação fora da lista permitida.');
    if (p.assinatura !== assin) fail(409, 'A proposta mudou desde que você viu. Atualize e aprove de novo.');
    if (p.dinheiro && String(body.confirmacao_dinheiro || '').trim().toUpperCase() !== String(p.confirmar_com).toUpperCase())
      fail(428, `Ação com dinheiro/caixa: confirme digitando ${p.confirmar_com}.`, { confirmar_com: p.confirmar_com });
    const negocio = chaveNegocio(p);
    if (negocio) {
      const [[ja]] = await pool.query(`SELECT proposta_id FROM stock_proposal_state WHERE chave_negocio = ? AND status = 'aplicada' AND chave <> ? LIMIT 1`, [negocio, chave]);
      if (ja) fail(409, `Esta correção já foi aplicada antes (proposta ${ja.proposta_id}).`);
    }
    await pool.query(`INSERT IGNORE INTO stock_proposal_state (chave, proposta_id, assinatura, agente, acao, chave_negocio, status, proposta) VALUES (?,?,?,?,?,?, 'nova', ?)`,
      [chave, p.id, p.assinatura, p.agente, p.acao.tipo, negocio, JSON.stringify(p)]);
    const [claim] = await pool.query(`UPDATE stock_proposal_state SET status = 'aplicando', erro = NULL, decidido_por = ?, aprovado_em = ? WHERE chave = ? AND status IN ('nova','falhou','simulada')`,
      [aprovacao.admin.nome, toSql(new Date(aprovacao.aprovado_em)), chave]);
    if (!claim.affectedRows) {
      const s = await lerEstado(chave);
      if (s?.status === 'aplicada') return { ok: true, repetida: true, status: 'aplicada', resultado: parse(s.resultado, {})?.resultado || 'já aplicada' };
      fail(409, `Proposta em estado ${s?.status || '?'}: não aplicada de novo.`);
    }
    cache = null;
    const passosAtual = { ...prevPassos };
    const ctx = {
      quem: aprovacao.admin.nome, aprovacao, passos: { ...passosAtual }, passosAtual,
      async salvarPasso(nome, dados) {
        passosAtual[nome] = dados;
        await pool.query('UPDATE stock_proposal_state SET resultado = ? WHERE chave = ?', [JSON.stringify({ passos: passosAtual }), chave]);
      },
    };
    const base = { chave, proposta_id: p.id, agente: p.agente, acao: p.acao.tipo, quem: aprovacao.admin.nome, aprovado_em: aprovacao.aprovado_em };
    try {
      const r = await EXEC[p.acao.tipo](p.acao.parametros, ctx);
      const status = r.simulada ? 'simulada' : 'aplicada';
      await pool.query('UPDATE stock_proposal_state SET status = ?, resultado = ? WHERE chave = ?',
        [status, JSON.stringify({ resultado: r.resultado, quantidade: r.quantidade ?? null, passos: passosAtual, antes: r.antes, depois: r.depois }), chave]);
      await registrar({ ...base, evento: 'aplicar', antes: r.antes, depois: r.depois, resultado: status, detalhe: r.resultado });
      if (status === 'aplicada') await avisar(p, { ok: true, resultado: r.resultado, aprovacao });
      return { ok: status === 'aplicada', status, resultado: r.resultado, antes: r.antes, depois: r.depois };
    } catch (e) {
      const erro = String(e?.message || e).slice(0, 1000);
      await pool.query(`UPDATE stock_proposal_state SET status = 'falhou', erro = ?, resultado = ? WHERE chave = ?`, [erro, JSON.stringify({ passos: passosAtual }), chave]).catch(() => {});
      await registrar({ ...base, evento: 'aplicar', antes: null, depois: Object.keys(passosAtual).length ? { passos_feitos: passosAtual } : null, resultado: 'falhou', detalhe: erro }).catch(() => {});
      await avisar(p, { ok: false, erro, aprovacao });
      logger.warn?.(`[stock-proposals] ${p.id} falhou: ${erro}`);
      return { ok: false, status: 'falhou', erro };
    }
  }

  async function recusar(body = {}) {
    await ensure();
    const id = String(body.id || ''), assin = String(body.assinatura || '');
    const quem = String(body.recusado_por || '').trim().slice(0, 120);
    if (!id || !assin) fail(400, 'Informe id e assinatura da proposta.');
    if (quem.length < 2) fail(403, 'Falta quem recusou.');
    const d = await lista();
    const p = [...d.propostas, ...d.avisos].find((x) => x.id === id && x.assinatura === assin);
    if (!p) fail(409, 'A proposta não está mais aberta ou mudou. Atualize a lista.');
    const chave = sha(`${id}|${assin}`);
    await pool.query(`INSERT IGNORE INTO stock_proposal_state (chave, proposta_id, assinatura, agente, acao, chave_negocio, status, proposta) VALUES (?,?,?,?,?,?, 'nova', ?)`,
      [chave, p.id, p.assinatura, p.agente, p.acao?.tipo || null, chaveNegocio(p), JSON.stringify(p)]);
    const [r] = await pool.query(`UPDATE stock_proposal_state SET status = 'recusada', decidido_por = ?, erro = ? WHERE chave = ? AND status IN ('nova','falhou','simulada')`,
      [quem, String(body.motivo || '').slice(0, 500) || null, chave]);
    if (!r.affectedRows) fail(409, 'Esta proposta já foi decidida.');
    await registrar({ chave, proposta_id: p.id, agente: p.agente, acao: p.acao?.tipo, evento: 'recusar', quem, resultado: 'recusada', detalhe: body.motivo || null });
    cache = null;
    return { ok: true, status: 'recusada' };
  }

  async function historico(query = {}) {
    await ensure();
    const lim = Math.min(Math.max(Number(query.limite) || 50, 1), 200);
    const [rows] = await pool.query(`SELECT proposta_id, agente, acao, evento, quem, aprovado_em, antes, depois, resultado, detalhe, created_at FROM stock_proposal_log ORDER BY id DESC LIMIT ${lim}`);
    return rows.map((r) => ({ ...r, antes: parse(r.antes, null), depois: parse(r.depois, null), aprovado_em: toSql(r.aprovado_em), created_at: toSql(r.created_at) }));
  }

  /** Quantas propostas o agente aplicou no dia (para o relatório diário). */
  async function aplicadasNoDia(agente, dia) {
    await ensure();
    const [[r]] = await pool.query(`SELECT COUNT(*) AS n FROM stock_proposal_log WHERE agente = ? AND evento = 'aplicar' AND resultado = 'aplicada' AND DATE(created_at) = ?`, [agente, dia]);
    return Number(r?.n || 0);
  }

  function register(fastify) {
    if (typeof deps.authorize !== 'function') throw new Error('stock-proposals: falta authorize');
    const route = (method, url, fn) => fastify[method](url, async (request, reply) => {
      if (!deps.authorize(request.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
      try { reply.header('Cache-Control', 'no-store'); return await fn(method === 'get' ? request.query || {} : request.body || {}); }
      catch (error) {
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message, ...(error.confirmar_com ? { confirmar_com: error.confirmar_com } : {}) });
        logger.error?.('[stock-proposals] falhou:', error?.message || error);
        return reply.code(500).send({ error: 'Falha nas propostas de estoque.' });
      }
    });
    route('get', '/agent/monitor/stock-proposals', listar);
    route('get', '/agent/monitor/stock-proposals/historico', historico);
    route('post', '/agent/monitor/stock-proposals/aplicar', aplicar);
    route('post', '/agent/monitor/stock-proposals/recusar', recusar);
  }

  return { listar, aplicar, recusar, historico, aplicadasNoDia, register, ensure, addFonte, EXEC, _montar: montar };
}

module.exports = { createStockProposals, chaveNegocio };
