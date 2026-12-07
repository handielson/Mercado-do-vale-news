'use strict';
// stock-auditor-v1 (02/12/2026): regras do Auditor de Estoque. Funções puras: recebem os dados já lidos do banco
// e devolvem as divergências (findings). Fase 1: só ENXERGAR e PROPOR; nada aqui escreve no banco nem no Bling.
//
// Regras do dono:
// - acessórios/produtos comuns: o estoque manda no BLING (é lá que saem as notas);
// - smartphones/tablets: o MdV manda (aparelho por aparelho, com IMEI, tabela units).

const SERIAL_CATEGORY_IDS = new Set([
  '8b7c4852-c195-4527-8fd7-c3cc2debda42', // Smartphones
  '4397aa39-99c3-48a5-aecf-0b04d9d12016', // Tablets
]);
// Antes desta data a baixa por local (stock_location_movements de venda) ainda não existia.
const LOCAL_MOVEMENTS_SINCE = '2026-06-02T00:00:00Z';
const DAY = 24 * 3600e3;

const TYPES = {
  venda_sem_baixa: { grupo: 'a', titulo: 'Venda sem baixa no estoque local', severidade: 'atencao' },
  venda_sem_saida_bling: { grupo: 'a', titulo: 'Venda sem saída no Bling', severidade: 'erro' },
  venda_em_revisao: { grupo: 'a', titulo: 'Venda em revisão (baixa falhou)', severidade: 'erro' },
  celular_vendido_sem_aparelho: { grupo: 'a', titulo: 'Celular vendido sem aparelho ligado', severidade: 'erro' },
  venda_duplicada: { grupo: 'b', titulo: 'Venda duplicada', severidade: 'erro' },
  aparelho_vendido_sem_venda: { grupo: 'c', titulo: 'Aparelho "vendido" sem venda paga', severidade: 'atencao' },
  aparelho_disponivel_com_venda: { grupo: 'c', titulo: 'Aparelho disponível mas ligado a venda paga', severidade: 'erro' },
  imei_em_duas_vendas: { grupo: 'c', titulo: 'Mesmo IMEI em mais de uma venda paga', severidade: 'erro' },
  aparelho_parado: { grupo: 'c', titulo: 'Aparelho disponível parado (contar)', severidade: 'conferir' },
  estoque_celular_diferente: { grupo: 'c', titulo: 'Estoque do celular ≠ aparelhos disponíveis', severidade: 'atencao' },
  local_diferente_bling: { grupo: 'd', titulo: 'Saldo do MdV ≠ saldo do Bling', severidade: 'atencao' },
  saldo_local_impossivel: { grupo: 'd', titulo: 'Saldo por local negativo ou impossível', severidade: 'erro' },
  locais_diferente_total: { grupo: 'd', titulo: 'Soma dos locais ≠ estoque do produto', severidade: 'atencao' },
  cancelamento_conferir: { grupo: 'e', titulo: 'Cancelamento devolveu ao estoque (conferir)', severidade: 'conferir' },
  celular_bling_diferente: { grupo: 'f', titulo: 'Celular: Bling ≠ aparelhos do MdV', severidade: 'atencao' },
  aviso_bling_parado: { grupo: 'd', titulo: 'Aviso de estoque do Bling não repassado', severidade: 'atencao' },
};

const ms = (v) => (v instanceof Date ? v.getTime() : Date.parse(String(v || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v || '')) ? '' : 'Z')));
const num = (v) => Number(v) || 0;
const day = (v) => (v instanceof Date ? v.toISOString() : String(v || '')).slice(0, 10);
// Antes do rebuild de smartphones (16/06/2026) as vendas de celular não ligavam o aparelho.
const UNITS_LINKED_SINCE = '2026-06-17T00:00:00Z';
const imeiTail = (v) => String(v || '').replace(/\D/g, '').slice(-6);
const PAID = new Set(['paid', 'partial']);
// Períodos em que os avisos de estoque do Bling foram gravados (webhook_logs). Fora deles não dá para provar a saída.
const BLING_EVENTS_COVERAGE = [['2026-06-01T00:00:00Z', '2026-08-27T23:59:59Z'], ['2026-10-06T00:00:00Z', null]];
const BLING_MATCH_BEFORE_MS = 2 * 60e3;
const BLING_MATCH_AFTER_MS = 30 * 60e3;

function inCoverage(at, coverage = BLING_EVENTS_COVERAGE, now = Date.now()) {
  const t = ms(at);
  return coverage.some(([from, to]) => t >= ms(from) && t + BLING_MATCH_AFTER_MS <= (to ? ms(to) : now));
}

// Casa as saídas do Bling (operação S) com as vendas, na ordem do tempo, sem usar o mesmo aviso duas vezes.
function createBlingOutMatcher(events = []) {
  const byId = indexBy(events.map((e) => ({ ...e, t: ms(e.at), left: num(e.qty) })).sort((a, b) => a.t - b.t), (e) => String(e.bling_id));
  function take(blingId, quantity, at, { before = BLING_MATCH_BEFORE_MS, after = BLING_MATCH_AFTER_MS } = {}) {
    const list = byId.get(String(blingId)) || [];
    const t = ms(at);
    let need = num(quantity);
    let got = 0;
    for (const e of list) {
      if (need <= 0) break;
      if (e.left <= 0 || e.t < t - before || e.t > t + after) continue;
      const use = Math.min(e.left, need);
      e.left -= use; need -= use; got += use;
    }
    return got;
  };
  take.assignNearest = function assignNearest(needs, { before, after }) {
    const byBling = indexBy(needs, (n) => String(n.p.bling_id));
    for (const [blingId, list] of byBling) {
      for (const e of byId.get(blingId) || []) {
        while (e.left > 0) {
          let best = null;
          for (const n of list) {
            const st = ms(n.sale.created_at);
            if (n.got >= n.wanted || st > e.t + after || st < e.t - before) continue;
            if (!best || st > ms(best.sale.created_at)) best = n;
          }
          if (!best) break;
          const use = Math.min(e.left, best.wanted - best.got);
          e.left -= use; best.got += use;
        }
      }
    }
  };
  return take;
}

function isSerialProduct(product, unitsByProduct) {
  if (!product) return false;
  return SERIAL_CATEGORY_IDS.has(String(product.category_id || '')) || (unitsByProduct.get(product.id) || []).length > 0;
}

function finding(type, fields) {
  const meta = TYPES[type];
  const key = [type, fields.sale_id || '', fields.unit_id || '', fields.product_id || '', fields.extra_key || ''].join(':');
  const { extra_key, ...rest } = fields;
  return { key, type, grupo: meta.grupo, titulo: meta.titulo, ...rest, severidade: fields.severidade || meta.severidade };
}

function indexBy(list, keyFn) {
  const map = new Map();
  for (const item of list || []) {
    const k = keyFn(item);
    if (k == null || k === '') continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  }
  return map;
}

function parseJson(v, fallback) { if (v && typeof v === 'object') return v; try { return JSON.parse(v); } catch { return fallback; } }
function hasPaymentMethod(sale) {
  if (sale.payment_method) return true;
  const list = parseJson(sale.payment_methods, []);
  return Array.isArray(list) && list.some((p) => num(p?.amount) > 0);
}
function saleReconciledWithBling(sale, productId) {
  const log = parseJson(sale.finalization_log, null);
  return (log?.stock_reconciliations || []).some((entry) => entry.actor && (entry.evidence || []).some((row) => row.product_id === productId));
}

/**
 * data: { now, products, units, sales, saleItems, saleMovements, locations, walkInCustomerIds,
 *         unitActivity (Map unit_id→ultimo movimento), blingBalances (Map bling_id→saldo | null),
 *         blingInboxFailed, cancelRestores, options }
 */
function auditStock(data) {
  const now = data.now ?? Date.now();
  const opts = { idleDays: 60, dupMinutesCustomer: 15, dupMinutesWalkIn: 3, cancelDays: 60, ...(data.options || {}) };
  const products = new Map((data.products || []).map((p) => [p.id, p]));
  const unitsByProduct = indexBy(data.units, (u) => u.product_id);
  const unitsById = new Map((data.units || []).map((u) => [u.id, u]));
  const unitsByImei = new Map();
  for (const u of data.units || []) for (const i of [u.imei, u.imei_1, u.imei_2]) if (i) unitsByImei.set(String(i).replace(/\D/g, ''), u);
  const sales = new Map((data.sales || []).map((s) => [s.id, s]));
  const itemsBySale = indexBy(data.saleItems, (i) => i.sale_id);
  const movesBySaleProduct = new Map();
  for (const m of data.saleMovements || []) {
    if (m.reference_type !== 'sale' || m.movement_type !== 'sale') continue;
    const k = `${m.reference_id}:${m.product_id}`;
    movesBySaleProduct.set(k, (movesBySaleProduct.get(k) || 0) + num(m.quantity));
  }
  const walkIn = new Set(data.walkInCustomerIds || []);
  const out = [];
  const productInfo = (p) => (p ? { product_id: p.id, sku: p.sku || null, produto: p.name || null } : {});
  const paidSales = [...sales.values()].filter((s) => PAID.has(s.payment_status));

  // ── (a) venda sem baixa / em revisão / celular sem aparelho
  const unitSales = new Map(); // unit_id → [sale ids pagas]
  const imeiSales = new Map(); // imei → [sale ids pagas]
  for (const sale of paidSales) {
    const items = itemsBySale.get(sale.id) || [];
    if (sale.finalization_status === 'needs_review') {
      out.push(finding('venda_em_revisao', {
        sale_id: sale.id, quando: sale.created_at,
        diz: String(sale.finalization_error_summary || 'needs_review').slice(0, 400),
        prova: { venda: sale.id.slice(0, 8).toUpperCase(), itens: items.map((i) => `${i.quantity}x ${i.product_sku || i.product_name}`) },
        proposta: { acao: 'reconciliar_venda', texto: 'Não refazer a baixa local (o local segue o Bling). Garantir a saída no Bling e fechar a revisão pela conferência Bling (saleStockReconciliation).' },
      }));
    }
    for (const item of items) {
      const p = products.get(item.product_id);
      const serial = isSerialProduct(p, unitsByProduct) || Boolean(item.serialized_unit_id) || Boolean(item.imei);
      if (serial) {
        const unit = item.serialized_unit_id ? unitsById.get(item.serialized_unit_id) : (item.imei ? unitsByImei.get(String(item.imei).replace(/\D/g, '')) : null);
        if (unit) {
          if (!unitSales.has(unit.id)) unitSales.set(unit.id, []);
          unitSales.get(unit.id).push(sale.id);
        } else if (p && SERIAL_CATEGORY_IDS.has(String(p.category_id)) && ms(sale.created_at) >= ms(UNITS_LINKED_SINCE)) {
          out.push(finding('celular_vendido_sem_aparelho', {
            ...productInfo(p), sale_id: sale.id, quando: sale.created_at,
            diz: `Venda ${sale.id.slice(0, 8).toUpperCase()} vendeu ${item.quantity}x ${item.product_name || p.name} sem aparelho (IMEI) ligado.`,
            prova: { venda: sale.id.slice(0, 8).toUpperCase(), imei_na_venda: item.imei || null },
            proposta: { acao: 'manual', texto: 'Descobrir qual aparelho saiu e ligar o IMEI à venda; se nenhum saiu, cancelar a venda.' },
          }));
        }
        const im = String(item.imei || unit?.imei_1 || unit?.imei || '').replace(/\D/g, '');
        if (im) { if (!imeiSales.has(im)) imeiSales.set(im, new Set()); imeiSales.get(im).add(sale.id); }
        continue;
      }
      if (!p || !num(p.track_inventory) || num(p.is_combo)) continue;
      if (sale.finalization_status === 'needs_review') continue; // já aparece como "em revisão"
      if (ms(sale.created_at) < ms(LOCAL_MOVEMENTS_SINCE)) continue;
      const applied = movesBySaleProduct.get(`${sale.id}:${item.product_id}`) || 0;
      const wanted = items.filter((i) => i.product_id === item.product_id).reduce((s, i) => s + num(i.quantity), 0);
      if (applied >= wanted || saleReconciledWithBling(sale, item.product_id)) continue;
      if (out.some((f) => f.type === 'venda_sem_baixa' && f.sale_id === sale.id && f.product_id === p.id)) continue;
      out.push(finding('venda_sem_baixa', {
        ...productInfo(p), sale_id: sale.id, quando: sale.created_at,
        diz: `Venda paga com ${wanted}x ${p.sku || p.name}, mas só ${applied} saiu do estoque por local.`,
        prova: { venda: sale.id.slice(0, 8).toUpperCase(), vendido: wanted, baixado_no_local: applied },
        proposta: { acao: 'reconciliar_venda', texto: 'Não refazer a baixa local: o saldo local segue o Bling. Conferir a saída no Bling e fechar pela conferência Bling.' },
      }));
    }
  }

  // ── (a2) venda do PDV sem saída no Bling (o navegador manda a saída item por item, sem registro; a prova é o aviso do Bling)
  if (Array.isArray(data.blingOutEvents)) {
    const take = createBlingOutMatcher(data.blingOutEvents);
    const ordered = [...paidSales].sort((a, b) => ms(a.created_at) - ms(b.created_at));
    const needs = [];
    for (const sale of ordered) {
      if (!inCoverage(sale.created_at, data.blingCoverage || BLING_EVENTS_COVERAGE, now)) continue;
      const wantedByProduct = new Map();
      for (const item of itemsBySale.get(sale.id) || []) {
        const p = products.get(item.product_id);
        if (!p || !p.bling_id || !num(p.track_inventory) || num(p.is_combo)) continue;
        if (isSerialProduct(p, unitsByProduct) || item.serialized_unit_id) continue; // celular: o MdV manda (regra f)
        wantedByProduct.set(p.id, (wantedByProduct.get(p.id) || 0) + num(item.quantity));
      }
      for (const [productId, wanted] of wantedByProduct) needs.push({ sale, p: products.get(productId), wanted, got: 0 });
    }
    // 1ª passada: o aviso que chega logo depois da venda (o PDV manda na hora); 2ª: janela larga para o resto.
    // 1ª passada: cada aviso vai para a venda mais recente feita até 2 min antes dele (o PDV manda logo depois de gravar).
    take.assignNearest(needs, { before: 120e3, after: 5e3 });
    // 2ª passada: janela larga (-2 min, +30 min) para o que sobrou.
    for (const n of needs) if (n.got < n.wanted) n.got += take(n.p.bling_id, n.wanted - n.got, n.sale.created_at);
    for (const { sale, p, wanted, got } of needs) {
      if (got >= wanted || saleReconciledWithBling(sale, p.id)) continue;
      out.push(finding('venda_sem_saida_bling', {
        ...productInfo(p), sale_id: sale.id, quando: sale.created_at,
        severidade: now - ms(sale.created_at) > 60 * DAY ? 'atencao' : 'erro',
        diz: `Venda paga com ${wanted}x ${p.sku || p.name}; o Bling avisou saída de ${got} em até 30 min.`,
        prova: { venda: sale.id.slice(0, 8).toUpperCase(), vendido: wanted, saida_no_bling: got, bling_id: String(p.bling_id),
          obs: 'Sem aviso de saída do Bling. O aviso pode ter se perdido: conferir no Bling a saída "Venda #' + sale.id.slice(0, 8).toUpperCase() + '".' },
        proposta: { acao: 'reconciliar_venda', texto: `Se a saída não existe no Bling, lançar a saída no Bling (o saldo local segue sozinho) e fechar pela conferência Bling.` },
      }));
    }
  }

  // ── (b) venda duplicada: mesmo cliente, mesmo total, mesmos itens, em poucos minutos
  const signature = (sale) => (itemsBySale.get(sale.id) || []).map((i) => `${i.product_id}x${num(i.quantity)}`).sort().join('|');
  const byCustomer = indexBy(paidSales, (s) => s.customer_id || null);
  const dupGroups = [];
  for (const [customerId, list] of byCustomer) {
    const sorted = [...list].sort((a, b) => ms(a.created_at) - ms(b.created_at));
    const windowMs = (walkIn.has(customerId) ? opts.dupMinutesWalkIn : opts.dupMinutesCustomer) * 60e3;
    const used = new Set();
    for (let i = 0; i < sorted.length; i += 1) {
      if (used.has(sorted[i].id)) continue;
      const a = sorted[i];
      const sigA = signature(a);
      if (!sigA) continue;
      const group = [a];
      for (let j = i + 1; j < sorted.length; j += 1) {
        const b = sorted[j];
        const sameDayNoPayment = !walkIn.has(customerId) && day(a.created_at) === day(b.created_at) && !hasPaymentMethod(b);
        if (ms(b.created_at) - ms(group[group.length - 1].created_at) > windowMs && !sameDayNoPayment) continue;
        if (Math.abs(num(b.total) - num(a.total)) > 0.009 || signature(b) !== sigA) continue;
        group.push(b); used.add(b.id);
      }
      if (group.length > 1) dupGroups.push(group);
    }
  }
  for (const group of dupGroups) {
    // A que fica: a primeira com forma de pagamento (ou a primeira).
    const keep = group.find(hasPaymentMethod) || group[0];
    const extras = group.filter((s) => s !== keep);
    const items = itemsBySale.get(keep.id) || [];
    for (const extra of extras) {
      out.push(finding('venda_duplicada', {
        sale_id: extra.id, quando: extra.created_at, extra_key: keep.id,
        diz: `Venda ${extra.id.slice(0, 8).toUpperCase()} repete a ${keep.id.slice(0, 8).toUpperCase()} (mesmo cliente, total e itens, ${Math.round((ms(extra.created_at) - ms(keep.created_at)) / 1000)} s depois).`,
        prova: { fica: keep.id.slice(0, 8).toUpperCase(), duplicada: extra.id.slice(0, 8).toUpperCase(), total: num(extra.total),
          itens: items.map((i) => `${i.quantity}x ${i.product_sku || i.product_name}`), sem_forma_de_pagamento: !hasPaymentMethod(extra), lucro: num(extra.profit) },
        proposta: { acao: 'cancelar_duplicada', manter: keep.id, cancelar: extra.id,
          texto: `Cancelar a ${extra.id.slice(0, 8).toUpperCase()} SEM devolver aparelho que continua vendido na ${keep.id.slice(0, 8).toUpperCase()}. Atenção: o cancelamento do PDV devolve local + Bling e lança estorno no caixa aberto; conferir antes se a duplicada chegou a dar saída no Bling e se teve dinheiro.` },
      }));
    }
  }
  const dupExtras = new Set(out.filter((f) => f.type === 'venda_duplicada').map((f) => f.sale_id));

  // ── (c) aparelhos
  for (const [im, saleIds] of imeiSales) {
    if (saleIds.size < 2) continue;
    const list = [...saleIds].map((id) => sales.get(id)).sort((a, b) => ms(a.created_at) - ms(b.created_at));
    const unit = unitsByImei.get(im);
    const p = unit ? products.get(unit.product_id) : null;
    out.push(finding('imei_em_duas_vendas', {
      ...productInfo(p), unit_id: unit?.id || null, imei: im, extra_key: im, quando: list[list.length - 1].created_at,
      diz: `IMEI final ${imeiTail(im)} aparece em ${list.length} vendas pagas.`,
      prova: { vendas: list.map((s) => `${s.id.slice(0, 8).toUpperCase()} (${day(s.created_at)})`), ja_marcadas_como_duplicadas: list.filter((s) => dupExtras.has(s.id)).length },
      proposta: { acao: 'cancelar_duplicada', manter: list[0].id, cancelar: list.slice(1).map((s) => s.id),
        texto: 'Confirmar qual venda é a verdadeira e cancelar as outras SEM devolver o aparelho ao estoque.' },
    }));
  }
  // Venda a prazo fica "pending" mas é venda de verdade: conta como ligada para o aparelho vendido.
  const unitOpenSales = new Map();
  for (const item of data.saleItems || []) {
    const sale = sales.get(item.sale_id);
    if (!sale || sale.payment_status === 'cancelled') continue;
    const unit = item.serialized_unit_id ? unitsById.get(item.serialized_unit_id) : (item.imei ? unitsByImei.get(String(item.imei).replace(/\D/g, '')) : null);
    if (!unit) continue;
    if (!unitOpenSales.has(unit.id)) unitOpenSales.set(unit.id, []);
    unitOpenSales.get(unit.id).push(sale.id);
  }
  for (const unit of data.units || []) {
    const p = products.get(unit.product_id);
    const linkedPaid = (unitSales.get(unit.id) || []).filter((id) => PAID.has(sales.get(id)?.payment_status));
    const linkedOpen = unitOpenSales.get(unit.id) || [];
    const im = unit.imei_1 || unit.imei || unit.imei_2 || unit.serial || '';
    if (unit.status === 'sold' && !linkedOpen.length && !(unit.sale_id && sales.get(unit.sale_id) && sales.get(unit.sale_id).payment_status !== 'cancelled')) {
      const own = unit.sale_id ? sales.get(unit.sale_id) : null;
      out.push(finding('aparelho_vendido_sem_venda', {
        ...productInfo(p), unit_id: unit.id, imei: im, quando: unit.sold_at || unit.updated_at,
        diz: `Aparelho ${im ? `IMEI/serial final ${imeiTail(im) || im}` : 'sem IMEI'} está "vendido", mas nenhuma venda do PDV aponta para ele.`,
        prova: { sale_id: unit.sale_id || null, situacao_da_venda: own ? own.payment_status : null, order_id: unit.order_id || null, vendido_em: unit.sold_at || null,
          observacao: String(unit.internal_notes || '').split('\n').filter(Boolean).slice(-1)[0]?.slice(0, 160) || null },
        proposta: { acao: 'manual', texto: own?.payment_status === 'cancelled'
          ? 'A venda ligada foi cancelada: se o aparelho está na loja, voltar para disponível; se não está, dar baixa administrativa.'
          : 'Conferir se saiu por marketplace/Bling ou site; se está na loja, voltar para disponível.' },
        severidade: own?.payment_status === 'cancelled' ? 'erro' : undefined,
      }));
    }
    if (unit.status === 'available' && linkedPaid.length) {
      out.push(finding('aparelho_disponivel_com_venda', {
        ...productInfo(p), unit_id: unit.id, imei: im, sale_id: linkedPaid[0],
        diz: `Aparelho IMEI final ${imeiTail(im)} está disponível, mas foi vendido na ${linkedPaid.map((id) => id.slice(0, 8).toUpperCase()).join(', ')}.`,
        prova: { vendas: linkedPaid.map((id) => `${id.slice(0, 8).toUpperCase()} (${day(sales.get(id)?.created_at)})`) },
        proposta: { acao: 'manual', texto: 'Se o aparelho não está na loja: marcar como vendido ligado à venda. Se está: a venda está errada (conferir).' },
      }));
    }
    if (unit.status === 'available') {
      const entered = ms(unit.created_at);
      const last = Math.max(entered, ms(data.unitActivity?.get?.(unit.id)) || 0);
      if (now - entered > opts.idleDays * DAY && now - last > opts.idleDays * DAY) {
        out.push(finding('aparelho_parado', {
          ...productInfo(p), unit_id: unit.id, imei: im, quando: unit.created_at,
          diz: `Disponível desde ${day(unit.created_at)}, sem movimentação há ${Math.floor((now - last) / DAY)} dias.`,
          prova: { entrada: day(unit.created_at), ultima_movimentacao: day(new Date(last).toISOString()), local: unit.location_name || null },
          proposta: { acao: 'contagem', texto: 'Achar o aparelho na contagem física. Se não achar, investigar a venda e só então dar baixa.' },
        }));
      }
    }
  }
  for (const p of products.values()) {
    if (!isSerialProduct(p, unitsByProduct) || num(p.is_parent)) continue;
    const available = (unitsByProduct.get(p.id) || []).filter((u) => u.status === 'available').length;
    if (num(p.stock_quantity) !== available) {
      out.push(finding('estoque_celular_diferente', {
        ...productInfo(p),
        diz: `Produto diz ${num(p.stock_quantity)} em estoque, mas tem ${available} aparelho(s) disponível(is).`,
        prova: { estoque_do_produto: num(p.stock_quantity), aparelhos_disponiveis: available, aparelhos_cadastrados: (unitsByProduct.get(p.id) || []).length, situacao: p.status || null },
        proposta: { acao: 'recalcular_celular', texto: `Recalcular o estoque pelo número de aparelhos (fica ${available}).` },
      }));
    }
  }

  // ── (d) saldos
  const locByProduct = indexBy(data.locations, (l) => l.product_id);
  const blingSerialSeen = new Set();
  for (const p of products.values()) {
    if (num(p.is_combo) || num(p.is_parent)) continue;
    const rows = locByProduct.get(p.id) || [];
    const bad = rows.filter((r) => num(r.quantity) < 0 || num(r.reserved_quantity) < 0 || num(r.reserved_quantity) > num(r.quantity));
    if (bad.length || num(p.stock_quantity) < 0) {
      out.push(finding('saldo_local_impossivel', {
        ...productInfo(p),
        diz: num(p.stock_quantity) < 0 ? `Estoque do produto negativo (${num(p.stock_quantity)}).` : 'Saldo por local negativo ou reservado maior que o saldo.',
        prova: { locais: bad.map((r) => ({ local: r.location_name || r.location_id, saldo: num(r.quantity), reservado: num(r.reserved_quantity) })) },
        proposta: { acao: 'manual', texto: 'Contar o produto e ajustar o local pelo ajuste de estoque (que passa pelo Bling).' },
      }));
    }
    const serial = isSerialProduct(p, unitsByProduct);
    if (!serial && num(p.track_inventory)) {
      const sum = rows.reduce((s, r) => s + num(r.quantity), 0);
      if (rows.length && sum !== num(p.stock_quantity)) {
        out.push(finding('locais_diferente_total', {
          ...productInfo(p),
          diz: `Soma dos locais = ${sum}, estoque do produto = ${num(p.stock_quantity)}.`,
          prova: { soma_dos_locais: sum, estoque_do_produto: num(p.stock_quantity) },
          proposta: { acao: 'manual', texto: 'Redistribuir os locais para bater com o total (que segue o Bling).' },
        }));
      }
    }
    if (!p.bling_id || !(data.blingBalances instanceof Map) || !data.blingBalances.has(String(p.bling_id))) continue;
    const bling = num(data.blingBalances.get(String(p.bling_id)));
    if (serial) {
      // Vários produtos do MdV podem apontar para o mesmo produto do Bling (cópias arquivadas "-ARQ"): soma os aparelhos de todos.
      if (blingSerialSeen.has(String(p.bling_id))) continue;
      blingSerialSeen.add(String(p.bling_id));
      const siblings = [...products.values()].filter((x) => String(x.bling_id || '') === String(p.bling_id) && isSerialProduct(x, unitsByProduct));
      const available = siblings.reduce((sum, x) => sum + (unitsByProduct.get(x.id) || []).filter((u) => u.status === 'available').length, 0);
      const main = siblings.find((x) => x.status === 'active' && !/-ARQ\d*$/i.test(String(x.sku || ''))) || p;
      if (bling !== available) {
        out.push(finding('celular_bling_diferente', {
          ...productInfo(main), extra_key: String(p.bling_id),
          diz: `Bling diz ${bling}, o MdV tem ${available} aparelho(s) disponível(is).`,
          prova: { bling: bling, mdv_aparelhos_disponiveis: available, bling_id: String(p.bling_id),
            produtos_do_mdv: siblings.map((x) => x.sku || x.id) },
          proposta: { acao: 'ajustar_bling_celular', bling_id: String(p.bling_id), de: bling, para: available,
            texto: `O MdV manda nos celulares: ajustar o Bling de ${bling} para ${available} (balanço no depósito da loja).` },
        }));
      }
    } else if (num(p.track_inventory) && bling !== num(p.stock_quantity)) {
      out.push(finding('local_diferente_bling', {
        ...productInfo(p),
        diz: `MdV diz ${num(p.stock_quantity)}, Bling diz ${bling}.`,
        prova: { mdv: num(p.stock_quantity), bling, bling_id: String(p.bling_id) },
        proposta: { acao: 'reconciliar_sku', sku: p.sku, de: num(p.stock_quantity), para: bling,
          texto: `O Bling manda neste produto: trazer o saldo do Bling (${bling}) para o MdV pela reconciliação do SKU.` },
      }));
    }
  }
  for (const row of data.blingInboxFailed || []) {
    const p = row.product_id ? products.get(row.product_id) : null;
    out.push(finding('aviso_bling_parado', {
      ...productInfo(p), extra_key: String(row.bling_id || ''), quando: row.last_received_at,
      diz: `${row.count} aviso(s) de estoque do Bling ${row.bling_id} pararam depois das tentativas.`,
      prova: { bling_id: String(row.bling_id || ''), avisos: num(row.count), erro: String(row.last_error || '').slice(0, 220) },
      proposta: { acao: 'reenfileirar_bling', bling_id: String(row.bling_id || ''), texto: 'Corrigir o motivo e mandar de novo para a fila do Bling.' },
    }));
  }

  // ── (e) cancelamentos que devolveram ao estoque
  for (const row of data.cancelRestores || []) {
    if (now - ms(row.quando) > opts.cancelDays * DAY) continue;
    const p = products.get(row.product_id);
    out.push(finding('cancelamento_conferir', {
      ...productInfo(p), sale_id: row.sale_id || null, unit_id: row.unit_id || null, imei: row.imei || null, quando: row.quando,
      extra_key: row.ref || '',
      diz: `${row.origem}: ${row.quantidade}x voltou ao estoque${row.imei ? ` (IMEI final ${imeiTail(row.imei)})` : ''}.`,
      prova: { origem: row.origem, referencia: row.ref || null, quando: row.quando, local: row.local || null },
      proposta: { acao: 'contagem', texto: 'Confirmar que o produto voltou de verdade para a loja; se não voltou, dar baixa administrativa.' },
    }));
  }
  return out;
}


// ── Conferência de UMA venda (mensagem no grupo do auditor) ─────────────────────────────────────────────
// venda: { canal: 'pdv'|'site'|'marketplace', label, ref, quando, cliente_id, total, itens: [{ product_id?, sku, nome, quantidade,
//          serialized_unit_id?, imei? }] }
// ctx: { products: Map id→produto, productsBySku: Map SKU→produto, unitsById: Map, localMoves: [{product_id, quantity}],
//        take: createBlingOutMatcher(...), serialProductIds: Set, now, waitMs, blingWindow: { before, after } }
const CHANNEL_WINDOWS = { pdv: { before: 2 * 60e3, after: 30 * 60e3 }, site: { before: 10 * 60e3, after: 6 * 3600e3 }, marketplace: { before: 10 * 60e3, after: 6 * 3600e3 } };

function checkSaleStock(venda, ctx) {
  const now = ctx.now ?? Date.now();
  const window = ctx.blingWindow || CHANNEL_WINDOWS[venda.canal] || CHANNEL_WINDOWS.pdv;
  const waitMs = ctx.waitMs ?? window.after;
  const old = now - ms(venda.quando) >= waitMs;
  const linhas = [];
  const problemas = [];
  const propostas = [];
  const kits = []; // bling-kit-composition-v1: peças conferidas de cada kit (prova para o Vítor)
  let pending = false;
  const movedByProduct = new Map();
  for (const m of ctx.localMoves || []) movedByProduct.set(m.product_id, (movedByProduct.get(m.product_id) || 0) + num(m.quantity));
  for (const item of venda.itens || []) {
    const p = (item.product_id && ctx.products.get(item.product_id)) || ctx.productsBySku?.get(String(item.sku || '').trim().toUpperCase()) || null;
    const nome = `${num(item.quantidade) || 1}x ${item.nome || p?.name || 'Produto'}${item.sku || p?.sku ? ` (${item.sku || p?.sku})` : ''}`;
    if (!p) {
      linhas.push(`• ${nome}`, '   ❌ SKU sem produto no MdV');
      problemas.push(`SKU ${item.sku || '?'} não existe no MdV.`);
      propostas.push(`Cadastrar/ligar o SKU ${item.sku || '?'} ao produto certo.`);
      continue;
    }
    const qty = num(item.quantidade) || 1;
    const serial = ctx.serialProductIds?.has(p.id) || Boolean(item.serialized_unit_id);
    if (serial) {
      const unit = item.serialized_unit_id ? ctx.unitsById?.get(item.serialized_unit_id) : null;
      const okUnit = unit && unit.status === 'sold';
      const im = unit ? (unit.imei_1 || unit.imei || unit.imei_2 || unit.serial || '') : (item.imei || '');
      if (okUnit) linhas.push(`• ${nome}`, `   📱 IMEI ✅ final ${imeiTail(im)}`, '   Bling: celular (o MdV manda)'); // avisos-organizados-v1: um dado por linha
      else if (unit) {
        linhas.push(`• ${nome}`, `   📱 IMEI final ${imeiTail(im)} ❌ aparelho ficou "${unit.status}"`);
        problemas.push(`Aparelho IMEI final ${imeiTail(im)} não ficou vendido.`);
        propostas.push('Marcar o aparelho como vendido ligado a esta venda.');
      } else {
        linhas.push(`• ${nome}`, '   📱 ❌ sem aparelho (IMEI) ligado');
        problemas.push(`${p.sku || p.name}: celular sem IMEI ligado.`);
        propostas.push(venda.canal === 'marketplace' ? 'Escolher o aparelho que foi enviado e dar a saída do IMEI no MdV.' : 'Ligar o IMEI do aparelho que saiu a esta venda.');
      }
      continue;
    }
    // bling-kit-composition-v1 (07/12/2026): composição do Bling (formato "E") confere a saída nas PEÇAS (qtd vendida × qtd da peça).
    // Por quê: no kit o Bling dá baixa nos componentes, não no kit; pedir "lançar a saída do kit" tirava as peças duas vezes (caso SFKU3XK2P).
    // ctx.composicao(p): undefined/null = não é kit (ou não lido); { componentes: [{ bling_id, sku, quantidade }] }; { erro } = leitura falhou.
    const comp = typeof ctx.composicao === 'function' && p.bling_id ? ctx.composicao(p) : null;
    const pecas = comp && Array.isArray(comp.componentes) && comp.componentes.length ? comp.componentes : null;
    if (!num(p.track_inventory) || (num(p.is_combo) && !pecas)) { linhas.push(`• ${nome}`, `   ${num(p.is_combo) ? 'kit (baixa nos itens)' : 'sem controle de estoque'}`); continue; }
    let local = '';
    if (venda.canal === 'marketplace') local = 'local segue o Bling';
    else if (num(p.is_combo)) local = 'local: baixa nos itens'; // kit do MdV (is_combo = 1): a baixa local é nas peças
    else {
      const moved = movedByProduct.get(p.id) || 0;
      local = moved >= qty ? 'local ✅' : `local ❌ (${moved} de ${qty})`;
      if (moved < qty) { problemas.push(`${p.sku || p.name}: baixa local ${moved} de ${qty}.`); }
    }
    let bling = '';
    if (pecas) {
      const conta = pecas.map((c) => { const precisa = qty * (num(c.quantidade) || 1); const rotulo = c.sku || `Bling ${c.bling_id}`;
        return { sku: rotulo, bling_id: String(c.bling_id), precisa, saiu: ctx.take ? ctx.take(c.bling_id, precisa, venda.quando, window) : 0 }; });
      kits.push({ sku: p.sku || p.name, componentes: conta });
      const faltam = conta.filter((c) => c.saiu < c.precisa);
      if (!faltam.length) { linhas.push(`• ${nome}`, `   ${local}`, `   Bling ✅ (${conta.map((c) => `${c.precisa}x ${c.sku}`).join(' + ')})`); continue; }
      if (!old) { pending = true; linhas.push(`• ${nome}`, `   ${local}`, `   Bling ⏳ (kit: ${conta.map((c) => `${c.precisa}x ${c.sku}`).join(' + ')})`); continue; }
      linhas.push(`• ${nome}`, `   ${local}`, ...faltam.map((c) => `   Bling ❌ ${c.sku} saída ${c.saiu} de ${c.precisa}`));
      for (const c of faltam) {
        problemas.push(`${p.sku || p.name} é kit no Bling: a saída de ${c.sku} não veio (${c.saiu} de ${c.precisa}).`);
        propostas.push(`Lançar no Bling a saída de ${c.precisa - c.saiu}x ${c.sku} (peça do kit ${p.sku || p.name}); não lançar o kit, ele não tem estoque próprio.`);
      }
      continue;
    }
    if (!p.bling_id) {
      bling = 'Bling ❌ produto sem vínculo';
      problemas.push(`${p.sku || p.name}: produto sem vínculo com o Bling (a nota não sai).`);
      propostas.push(`Ligar ${p.sku || p.name} ao produto do Bling.`);
    } else {
      const got = ctx.take ? ctx.take(p.bling_id, qty, venda.quando, window) : 0;
      if (got >= qty) bling = 'Bling ✅';
      else if (!old) { pending = true; bling = 'Bling ⏳'; }
      else {
        bling = `Bling ❌ saída ${got} de ${qty}`;
        problemas.push(`${p.sku || p.name}: o Bling não avisou a saída (${got} de ${qty}).`);
        if (comp?.erro) problemas.push(`${p.sku || p.name}: composição do Bling não lida (${comp.erro}); se for kit, conferir as peças antes de lançar.`);
        propostas.push(`Lançar no Bling a saída de ${qty - got}x ${p.sku || p.name} (o local segue sozinho).`);
      }
    }
    linhas.push(`• ${nome}`, `   ${local}`, `   ${bling}`); // avisos-organizados-v1: um dado por linha
  }
  if (problemas.some((t) => /baixa local/.test(t)) && !propostas.some((t) => /Bling/.test(t))) propostas.push('Conferir no Bling; se a saída existe, fechar pela conferência Bling (não refazer a baixa local).');
  if (venda.duplicada_de) {
    problemas.push(`Parece repetição da venda #${String(venda.duplicada_de).slice(0, 8).toUpperCase()} (mesmo cliente, total e itens).`);
    propostas.push(`Conferir e cancelar a repetida sem devolver aparelho que continua vendido na outra.`);
  }
  if (pending && !old) return { status: 'pending', linhas, problemas, propostas, kits };
  return { status: problemas.length ? 'problema' : 'ok', linhas, problemas, propostas: [...new Set(propostas)], kits };
}

const CANAL_LABEL = { pdv: 'PDV', site: 'Site' };
const { linhas } = require('./agentText.cjs'); // texto-curto-v1: uma frase por linha
function saleCheckMessage(venda, result, { link = '' } = {}) {
  const when = new Date(ms(venda.quando)).toLocaleString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const label = venda.label || CANAL_LABEL[venda.canal] || venda.canal;
  // avisos-organizados-v1 (05/12/2026): título · canal / venda / hora; itens (linha em branco entre um e outro); problemas; propostas; link.
  const head = result.status === 'ok' ? `✅ *Venda conferida · ${label}*` : `⚠️ *Venda com problema no estoque · ${label}*`;
  const lines = [head, `🧾 ${venda.canal === 'marketplace' ? 'Pedido' : 'Venda'}: ${venda.ref_label || venda.ref}`, `🕒 ${when}`];
  if (result.linhas.length) lines.push('');
  result.linhas.forEach((l, i) => { if (i && /^• /.test(l)) lines.push(''); lines.push(l); });
  if (result.status !== 'ok') {
    if (result.problemas.length) lines.push('');
    for (const t of result.problemas.slice(0, 5)) lines.push(...linhas('❗ ', t));
    if (result.propostas.length) lines.push('');
    for (const t of result.propostas.slice(0, 4)) lines.push(...linhas('🛠️ ', t));
    if (link) lines.push('', `🔗 ${link}`);
  }
  return lines.join('\n');
}

function sameSaleSignature(a, b) {
  const sig = (v) => (v.itens || []).map((i) => `${i.product_id || i.sku}x${num(i.quantidade)}`).sort().join('|');
  return sig(a) && sig(a) === sig(b) && Math.abs(num(a.total) - num(b.total)) < 0.01;
}

function summarize(findings) {
  const byType = {};
  for (const f of findings) byType[f.type] = (byType[f.type] || 0) + 1;
  return { total: findings.length, por_tipo: byType };
}

module.exports = { checkSaleStock, saleCheckMessage, sameSaleSignature, CHANNEL_WINDOWS, createBlingOutMatcher, inCoverage, BLING_EVENTS_COVERAGE, auditStock, summarize, TYPES, SERIAL_CATEGORY_IDS, LOCAL_MOVEMENTS_SINCE, isSerialProduct, imeiTail, ms };
