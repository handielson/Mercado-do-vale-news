'use strict';

// agent-sales-today-v1 (06/12/2026): vendas do dia por canal para o quadro da Sala do Dono
// (escritório dos agentes, painel do servidor de casa).
// - GET /agent/monitor/sales-today?dia=AAAA-MM-DD (padrão: hoje em Recife).
// - SÓ LEITURA, mesma chave do /agent/monitor/agents-report (MDV_MONITOR_KEY no cabeçalho x-agent-key).
// - Resposta: { dia, total:{qtd, valor}, canais:[{canal, qtd, valor}] }, valor em reais (número, 2 casas).
// - Nenhum dado de cliente: as consultas nem leem nome, telefone ou e-mail.
// Critério de "venda válida": base nas telas de vendas, ajustada pelas regras do dono (06/12):
// - Regra do dono (06/12): só conta como venda o que foi efetivamente pago, em todos os canais.
// - loja (PDV, tabela sales): só payment_status 'paid' (pending, partial e cancelled ficam de fora).
//   Valor = getSaleCollectedTotal (utils/salePresentation.ts): soma de total_with_fee ?? amount dos pagamentos;
//   sem pagamentos, o total da venda. Venda com valor 0 não conta (decisão do dono, 06/12).
//   Unidade: sales.total, payment_methods e orders.total guardam CENTAVOS (ex.: 101400.00 = R$ 1.014,00),
//   como total_cents dos marketplaces; tudo soma em centavos e sai em reais.
// - marketplaces (marketplace_sales_cache, a mesma fonte da tela de vendas): normalizeStatus de
//   services/adminMarketplaceSalesService.ts; 'cancelled' (CANCEL), 'refunded' (REFUND|RETURN) e, por decisão do
//   dono (06/12), 'pending' (não pago) não contam. Valor = total_cents do pedido.
// - site (tabela orders, lojas do site): só payment_status 'paid' e pedido não cancelado.
// - venda a prazo (decisão do dono, 06/12): na loja entra só a parte à vista; cada parcela entra em loja_parcelas
//   no dia de customer_debt_payments.data_pagamento, com valor_pago, só de parcela com sale_id; qtd = pagamentos.
//   Baixa manual/ajuste (METODOS_PARCELA_SEM_DINHEIRO) não é dinheiro recebido e não conta.

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
/** Dia de hoje em Recife (AAAA-MM-DD). Igual ao agentsDailyReport.cjs; copiado para este módulo publicar sozinho. */
function hojeRecife(ms = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
/** Início e fim do dia em Recife (UTC-3, sem horário de verão), em ms. */
function limitesDia(dia) {
  if (!RE_DIA.test(String(dia || ''))) throw Object.assign(new Error('Dia inválido (use AAAA-MM-DD).'), { statusCode: 400 });
  const inicioMs = Date.parse(`${dia}T00:00:00-03:00`);
  if (Number.isNaN(inicioMs)) throw Object.assign(new Error('Dia inválido (use AAAA-MM-DD).'), { statusCode: 400 });
  return { inicioMs, fimMs: inicioMs + 86400e3 };
}

const CANAIS = ['loja', 'loja_parcelas', 'site', 'shopee_m', 'shopee_g', 'ml', 'tiktok'];
/** Formas de "pagamento" de parcela que não são dinheiro entrando (baixa administrativa, ajuste). Configurável. */
const METODOS_PARCELA_SEM_DINHEIRO = Object.freeze(['baixa_manual', 'baixa_administrativa', 'baixa', 'ajuste', 'ajuste_manual', 'estorno']);
const PRIMARY_SHOPEE = 'primary';

/** normalizeStatus de adminMarketplaceSalesService.ts: cancelada, estornada/devolvida e (decisão do dono, 06/12)
 *  pendente de pagamento ficam de fora. Ex.: Shopee UNPAID, ML payment_required/payment_in_process/confirmed. */
function vendaValidaMarketplace(status) {
  const s = String(status || '').trim().toUpperCase();
  if (/CANCEL|CANCELED/.test(s)) return false;
  if (/REFUND|RETURN/.test(s)) return false;
  if (/UNPAID|PAYMENT_REQUIRED|PAYMENT_IN_PROCESS|PENDING_PAYMENT|CONFIRMED/.test(s)) return false;
  return true;
}

/** Regra do dono (06/12): só conta o que foi efetivamente pago.
 *  sales.payment_status = enum('pending','paid','cancelled','partial'): só 'paid' conta
 *  (venda a prazo conta quando o sistema a grava como 'paid'). */
function vendaValidaLoja(row) {
  return String(row?.payment_status || '').toLowerCase() === 'paid';
}

/** orders.payment_status = enum('pending','paid','failed','refunded'): só 'paid' conta, e pedido cancelado não conta. */
function vendaValidaSite(row) {
  if (String(row?.status || '').toLowerCase() === 'cancelled') return false;
  return String(row?.payment_status || '').toLowerCase() === 'paid';
}

function canalMarketplace(channel, connectionId) {
  const ch = String(channel || '');
  if (ch === 'mercado_livre') return 'ml';
  if (ch === 'tiktok') return 'tiktok';
  if (ch === 'shopee') return String(connectionId || PRIMARY_SHOPEE) === PRIMARY_SHOPEE ? 'shopee_m' : 'shopee_g';
  return null;
}

const centavos = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n) : 0; };

/** getSaleCollectedTotal (utils/salePresentation.ts), em centavos, SEM a parte a prazo (decisão do dono, 06/12):
 *  a parte a prazo entra em loja_parcelas, no dia em que cada parcela for paga. */
function valorPdvCentavos(row) {
  let pagamentos = [];
  try { const p = typeof row.payment_methods === 'string' ? JSON.parse(row.payment_methods) : row.payment_methods; if (Array.isArray(p)) pagamentos = p; } catch {}
  if (pagamentos.length) {
    return pagamentos.filter((p) => String(p?.method || '') !== 'a_prazo')
      .reduce((s, p) => s + centavos(p?.total_with_fee ?? p?.amount ?? 0), 0);
  }
  if (String(row.payment_method || '').split(',').map((x) => x.trim()).includes('a_prazo')) return 0; // venda antiga sem payment_methods
  return centavos(row.total || 0);
}

/** Pagamento de parcela que conta em loja_parcelas: de venda a prazo (sale_id), com valor, e que é dinheiro de verdade. */
function recebimentoDeParcelaConta(row, metodosSemDinheiro = METODOS_PARCELA_SEM_DINHEIRO) {
  if (!String(row?.sale_id || '').trim()) return false;
  if (!(centavos(row?.valor_pago) > 0)) return false;
  const metodo = String(row?.metodo_pagamento || '').trim().toLowerCase();
  return !metodosSemDinheiro.map((m) => String(m).trim().toLowerCase()).includes(metodo);
}

/** Data UTC no formato do MySQL (as colunas guardam UTC). */
const mysqlUtc = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

async function consulta(pool, sql, params) {
  try { const [rows] = await pool.query(sql, params); return rows || []; }
  catch (e) { if (/doesn't exist|ER_NO_SUCH_TABLE/i.test(String(e?.message || e?.code))) return []; throw e; }
}

function createSalesToday({ pool, now = () => Date.now(), metodosParcelaSemDinheiro = METODOS_PARCELA_SEM_DINHEIRO } = {}) {
  async function vendas(query = {}) {
    const dia = query.dia ? String(query.dia) : hojeRecife(now());
    const { inicioMs, fimMs } = limitesDia(dia);
    const faixa = [mysqlUtc(inicioMs), mysqlUtc(fimMs)];
    const soma = Object.fromEntries(CANAIS.map((c) => [c, { qtd: 0, centavos: 0 }]));
    const conta = (canal, valor) => { if (!soma[canal]) return; soma[canal].qtd += 1; soma[canal].centavos += valor; };

    const loja = await consulta(pool, 'SELECT total, payment_methods, payment_method, payment_status FROM sales WHERE created_at >= ? AND created_at < ?', faixa);
    for (const row of loja) {
      if (!vendaValidaLoja(row)) continue;
      const valor = valorPdvCentavos(row);
      if (valor > 0) conta('loja', valor); // decisão do dono (06/12): venda do PDV com valor 0 não conta
    }

    // loja_parcelas: pagamento de parcela de venda a prazo, no dia do pagamento (data_pagamento é DATE, já no dia local).
    const parcelas = await consulta(pool, `SELECT p.valor_pago, p.metodo_pagamento, d.sale_id FROM customer_debt_payments p
      JOIN customer_debts d ON d.id = p.debt_id WHERE p.data_pagamento = ?`, [dia]);
    for (const row of parcelas) if (recebimentoDeParcelaConta(row, metodosParcelaSemDinheiro)) conta('loja_parcelas', centavos(row.valor_pago));

    const site = await consulta(pool, 'SELECT total, status, payment_status FROM orders WHERE created_at >= ? AND created_at < ?', faixa);
    for (const row of site) if (vendaValidaSite(row)) conta('site', centavos(row.total));

    const mkt = await consulta(pool, `SELECT channel, connection_id, status, JSON_UNQUOTE(JSON_EXTRACT(sale_json, '$.total_cents')) AS total_cents
      FROM marketplace_sales_cache WHERE occurred_at >= ? AND occurred_at < ?`, faixa);
    for (const row of mkt) {
      if (!vendaValidaMarketplace(row.status)) continue;
      conta(canalMarketplace(row.channel, row.connection_id), centavos(row.total_cents));
    }

    const reais = (c) => Number((c / 100).toFixed(2));
    const canais = CANAIS.map((canal) => ({ canal, qtd: soma[canal].qtd, valor: reais(soma[canal].centavos) }));
    const totalCentavos = CANAIS.reduce((s, c) => s + soma[c].centavos, 0);
    return { dia, total: { qtd: canais.reduce((s, c) => s + c.qtd, 0), valor: reais(totalCentavos) }, canais };
  }
  return { vendas };
}

/** Registra a rota só leitura. `authorize` = a mesma checagem de chave do agents-report. */
function registerSalesTodayRoutes(fastify, { pool, authorize, now, metodosParcelaSemDinheiro } = {}) {
  if (typeof authorize !== 'function') throw new Error('sales-today: falta authorize');
  const api = createSalesToday({ pool, now, metodosParcelaSemDinheiro });
  fastify.get('/agent/monitor/sales-today', async (request, reply) => {
    if (!authorize(request.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try {
      reply.header('Cache-Control', 'no-store');
      return await api.vendas(request.query || {});
    } catch (error) {
      if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      console.error('[sales-today] falhou:', error?.message || error);
      return reply.code(500).send({ error: 'Falha ao somar as vendas do dia.' });
    }
  });
  return api;
}

module.exports = { recebimentoDeParcelaConta, METODOS_PARCELA_SEM_DINHEIRO, registerSalesTodayRoutes, hojeRecife, limitesDia, createSalesToday, vendaValidaMarketplace, vendaValidaLoja, vendaValidaSite, valorPdvCentavos, canalMarketplace, CANAIS };
