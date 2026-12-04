'use strict';

// agents-daily-report-v1 (02/12/2026): relatório do dia dos agentes que rodam na API do MdV, para a página de agentes
// do painel do servidor de casa (https://servidor.mercadodovale.com.br/agentes.html).
// - GET /agent/monitor/agents-report?dia=AAAA-MM-DD (padrão: hoje em Recife). SÓ LEITURA, mesma chave do
//   /agent/monitor/snapshot (MDV_MONITOR_KEY no cabeçalho x-agent-key).
// - marta (Marta dos Marketplaces = grupo "🛒 Vendas Marketplaces MdV", services/marketplaceSalesGroup.cjs +
//   services/blingStockWebhookQueue.cjs): vendas avisadas por canal, etiquetas impressas/com falha e avisos do
//   Bling não repassado, contados nas tabelas que eles já gravam (marketplace_group_sent, bling_stock_webhook_inbox).
// - estela (Estela do Estoque, auditor de estoque): opcional. O agente da Estela registra a função dele com
//   setEstelaReport(async ({ dia, inicioMs, fimMs, pool }) => ({ ... })) e o objeto devolvido sai em "estela".
//   Campos que o painel usa: trabalhou (bool), estado ('trabalhando'|'pausado'|'erro'|'construcao'), frase (texto
//   simples do que fez no dia, começando por "Estela ..."), problemas (número), ultima (ms), marcos [{em (ms), nivel
//   ('ok'|'warn'|'err'), texto}], e quaisquer números extras (ex.: vendas_conferidas, divergencias, imei_faltando).
//   Sem função registrada, usa a Estela que já roda no server.js (stockAuditorVps.dailyNumbers(dia), services/
//   stockAuditServer.cjs), passada como getEstela. Sem nenhuma das duas (módulo ainda não publicado), "estela" sai
//   null e o painel mostra "ainda em construção".
// - miguel (Miguel do Mercado, conferência do estoque dos anúncios, marketplace-stock-check-v1): opcional. O próprio
//   Miguel se registra com setMiguel(checker) quando roda no server.js; sem ele, "miguel" sai null. Números: verificacoes
//   (rodadas no dia), anuncios_conferidos (na última rodada), anuncios_por_canal, problemas_por_tipo (abertos agora),
//   novos_no_dia, resolvidos_no_dia, mais frase/estado/problemas/ultima no mesmo formato da Estela.
const { channelLabel } = require('./marketplaceSalesGroup.cjs');

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_MARCOS = 40;
let estelaReport = null;
let miguelSource = null;

function setEstelaReport(fn) { estelaReport = typeof fn === 'function' ? fn : null; }
/** marketplace-stock-check-v1: o Miguel (objeto com dailyNumbers(dia)) se registra aqui. */
function setMiguel(src) { miguelSource = src && typeof src.dailyNumbers === 'function' ? src : null; }

/** Dia de hoje em Recife (AAAA-MM-DD). */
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
const ms = (v) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(String(v).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? '' : 'Z')));

const CANAL_PRINT = { ml: 'mercado_livre', tiktok: 'tiktok', shopee: 'shopee' };

/** Lê uma linha de marketplace_group_sent (ref = sale:canal:conexão:pedido | print:canal:...:printed|intervention|err). */
function lerEnvio(row, nomesShopee = {}) {
  const ref = String(row.ref || '');
  const partes = ref.split(':');
  const em = ms(row.sent_at);
  if (row.kind === 'sale' && partes[0] === 'sale') {
    if (Number(row.ok) !== 1) return null; // ok=0 = só marcado (primeira rodada ou venda velha), não foi avisado
    const [, canal, conexao, ...resto] = partes;
    const label = channelLabel(canal, conexao, nomesShopee);
    return { tipo: 'venda', canal: label, em, texto: `Venda nova ${label} · pedido ${resto.join(':')} avisada no grupo`, nivel: 'ok' };
  }
  if (row.kind === 'print' && partes[0] === 'print') {
    const canalCurto = partes[1];
    const falha = /:(intervention|err)(:|$)/.test(ref);
    const impressa = /:printed$/.test(ref);
    if (!falha && !impressa) return null;
    if (impressa && Number(row.ok) !== 1) return null; // impressa com ok=0 = só marcada na primeira rodada
    const canal = CANAL_PRINT[canalCurto] || canalCurto;
    const label = canal === 'shopee' ? channelLabel('shopee', partes[2], nomesShopee) : channelLabel(canal, '', nomesShopee);
    const pedido = canalCurto === 'shopee' ? partes[3] : partes[2];
    return { tipo: impressa ? 'etiqueta-ok' : 'etiqueta-falha', canal: label, em, nivel: impressa ? 'ok' : 'warn',
      texto: impressa ? `Etiqueta impressa · ${label} · ${pedido}` : `Etiqueta NÃO impressa · ${label} · ${pedido}` };
  }
  return null;
}

async function consulta(pool, sql, params) {
  try { const [rows] = await pool.query(sql, params); return rows || []; }
  catch (e) { if (/doesn't exist|ER_NO_SUCH_TABLE/i.test(String(e?.message || e?.code))) return []; throw e; }
}

async function relatorioMarta(pool, { inicioMs, fimMs }) {
  const cfgRows = await consulta(pool, 'SELECT k, v FROM marketplace_group_config', []);
  const cfg = Object.fromEntries(cfgRows.map((r) => [r.k, r.v]));
  const nomes = Object.fromEntries((await consulta(pool, 'SELECT id, display_name FROM shopee_shop_connections', []))
    .map((r) => [String(r.id), String(r.display_name || 'Shopee')]));
  const envios = await consulta(pool, `SELECT ref, kind, sent_at, ok FROM marketplace_group_sent
    WHERE sent_at >= FROM_UNIXTIME(?) AND sent_at < FROM_UNIXTIME(?) ORDER BY sent_at LIMIT 2000`, [inicioMs / 1000, fimMs / 1000]);
  const bling = await consulta(pool, `SELECT payload, last_error, updated_at FROM bling_stock_webhook_inbox
    WHERE status IN ('failed','failed_notified') AND updated_at >= FROM_UNIXTIME(?) AND updated_at < FROM_UNIXTIME(?) ORDER BY updated_at LIMIT 500`, [inicioMs / 1000, fimMs / 1000]);
  const ultimaRows = await consulta(pool, 'SELECT MAX(sent_at) AS ultima FROM marketplace_group_sent WHERE ok = 1', []);

  const vendas = {}; const etiquetas = { ok: 0, falha: 0 }; const marcos = [];
  for (const row of envios) {
    const e = lerEnvio(row, nomes);
    if (!e) continue;
    if (e.tipo === 'venda') vendas[e.canal] = (vendas[e.canal] || 0) + 1;
    else if (e.tipo === 'etiqueta-ok') etiquetas.ok += 1;
    else etiquetas.falha += 1;
    marcos.push({ em: e.em, nivel: e.nivel, texto: e.texto });
  }
  const produtos = new Set();
  for (const row of bling) {
    let produto = '?';
    try { const p = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload; produto = String(p?.data?.produto?.id || p?.data?.produto?.codigo || '?'); } catch {}
    produtos.add(produto);
    marcos.push({ em: ms(row.updated_at), nivel: 'warn', texto: `Estoque do Bling não repassado · produto ${produto}: ${String(row.last_error || '').slice(0, 120)}` });
  }
  marcos.sort((a, b) => a.em - b.em);
  const ultima = ultimaRows[0]?.ultima ? ms(ultimaRows[0].ultima) : null;
  return {
    ativo: !!cfg.group_jid && cfg.enabled !== '0',
    ultima: Number.isFinite(ultima) ? ultima : null,
    vendas_por_canal: vendas,
    vendas_total: Object.values(vendas).reduce((s, n) => s + n, 0),
    etiquetas,
    bling_nao_repassado: bling.length,
    bling_produtos: produtos.size,
    marcos: marcos.slice(-MAX_MARCOS),
  };
}

const num = (n) => Number(n || 0).toLocaleString('pt-BR');
const pl = (n, um, varios) => `${num(n)} ${Number(n) === 1 ? um : varios}`;
/** Números da Estela (dailyNumbers do auditor de estoque) → formato do painel (frase, estado, problemas, última). */
function deEstela(n, { hoje = true } = {}) {
  if (!n || typeof n !== 'object') return null;
  const conferidas = Number(n.vendas_conferidas || 0), ok = Number(n.vendas_ok || 0), prob = Number(n.vendas_com_problema || 0);
  const abertas = Number(n.propostas_abertas || 0), resolvidas = Number(n.resolvidas_no_dia || 0), aplicadas = Number(n.propostas_aplicadas || 0);
  const partes = [
    conferidas ? `Estela conferiu ${pl(conferidas, 'venda', 'vendas')} (${num(ok)} ok, ${num(prob)} com problema)` : 'Estela não teve venda nova para conferir',
    resolvidas ? `${pl(resolvidas, 'problema resolvido', 'problemas resolvidos')} no dia` : null,
    aplicadas ? `${pl(aplicadas, 'correção aplicada', 'correções aplicadas')}` : null,
    hoje && abertas ? `${pl(abertas, 'proposta aberta', 'propostas abertas')} agora` : null,
  ].filter(Boolean);
  const ultima = n.ultima_rodada ? ms(n.ultima_rodada) : null;
  return { ...n, trabalhou: conferidas > 0 || resolvidas > 0 || !!ultima, estado: 'trabalhando', frase: `${partes.join('; ')}.`, problemas: prob,
    ultima: Number.isFinite(ultima) ? ultima : null, marcos: Array.isArray(n.marcos) ? n.marcos : [] };
}

const TIPOS_MIGUEL = { anuncio_acima: 'acima do real', anuncio_abaixo: 'abaixo/zerado', anuncio_produto_inativo: 'de produto inativo',
  anuncio_sem_cadastro: 'sem cadastro', anuncio_sem_ligacao_acima: 'sem ligação acima do Bling', fila_parada: 'fila parada' }; // marketplace-stock-autofix-v1
/** Números do Miguel (dailyNumbers do conferente dos anúncios) → formato do painel. */
function deMiguel(n) {
  if (!n || typeof n !== 'object') return null;
  const rodadas = Number(n.verificacoes || 0), conferidos = Number(n.anuncios_conferidos || 0);
  const tipos = n.problemas_por_tipo && typeof n.problemas_por_tipo === 'object' ? n.problemas_por_tipo : {};
  const abertos = Object.values(tipos).reduce((s, v) => s + Number(v || 0), 0);
  const partes = Object.keys(TIPOS_MIGUEL).filter((t) => Number(tipos[t])).map((t) => `${num(tipos[t])} ${TIPOS_MIGUEL[t]}`);
  const frase = rodadas
    ? `Miguel conferiu ${pl(conferidos, 'anúncio', 'anúncios')} em ${pl(rodadas, 'rodada', 'rodadas')}; ${abertos ? `${pl(abertos, 'problema aberto', 'problemas abertos')} (${partes.join(', ')})` : 'nenhum problema aberto'}.`
    : `Miguel não rodou a conferência dos anúncios neste dia${abertos ? `; ${pl(abertos, 'problema aberto', 'problemas abertos')}` : ''}.`;
  const ultima = n.ultima_rodada ? ms(n.ultima_rodada) : null;
  return { ...n, trabalhou: rodadas > 0, estado: 'trabalhando', frase, problemas: abertos, ultima: Number.isFinite(ultima) ? ultima : null, marcos: Array.isArray(n.marcos) ? n.marcos : [] };
}

function createAgentsDailyReport({ pool, now = () => Date.now(), getEstela = null } = {}) {
  async function relatorio(query = {}) {
    const dia = query.dia ? String(query.dia) : hojeRecife(now());
    const lim = limitesDia(dia);
    const marta = await relatorioMarta(pool, lim);
    let estela = null;
    try {
      if (estelaReport) estela = await estelaReport({ dia, ...lim, pool });
      else {
        const auditor = typeof getEstela === 'function' ? getEstela() : null;
        if (auditor && typeof auditor.dailyNumbers === 'function') estela = deEstela(await auditor.dailyNumbers(dia), { hoje: dia === hojeRecife(now()) });
      }
    } catch (e) { estela = { trabalhou: false, estado: 'erro', frase: `Estela: não consegui montar o relatório (${String(e?.message || e).slice(0, 120)}).`, problemas: 0 }; }
    let miguel = null;
    try { if (miguelSource) miguel = deMiguel(await miguelSource.dailyNumbers(dia)); }
    catch (e) { miguel = { trabalhou: false, estado: 'erro', frase: `Miguel: não consegui montar o relatório (${String(e?.message || e).slice(0, 120)}).`, problemas: 0 }; }
    return { dia, gerado_em: now(), marta, estela, miguel };
  }
  return { relatorio };
}

/** Registra a rota só leitura. `authorize` = a mesma checagem de chave do /agent/monitor/snapshot. */
function registerAgentsReportRoutes(fastify, { pool, authorize, now, getEstela } = {}) {
  if (typeof authorize !== 'function') throw new Error('agents-report: falta authorize');
  const api = createAgentsDailyReport({ pool, now, getEstela });
  fastify.get('/agent/monitor/agents-report', async (request, reply) => {
    if (!authorize(request.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try {
      reply.header('Cache-Control', 'no-store');
      return await api.relatorio(request.query || {});
    } catch (error) {
      if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      console.error('[agents-report] falhou:', error?.message || error);
      return reply.code(500).send({ error: 'Falha ao montar o relatório dos agentes.' });
    }
  });
  return api;
}

module.exports = { registerAgentsReportRoutes, createAgentsDailyReport, setEstelaReport, deEstela, setMiguel, deMiguel, lerEnvio, limitesDia, hojeRecife };
