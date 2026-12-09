'use strict';

// agent-taxas-v1 (09/12/2026, aprovado pelo dono 08/12 22:28–22:34): rotas do monitor para a Tânia das Taxas (painel do CCE, src/taxas.js).
// Correção: a tabela "Taxas por canal" (channel_fee_settings, a mesma da tela de lucro e do painel) passa a ser conferida todo dia
// e atualizada sozinha pela agente quando a taxa oficial muda, sempre com histórico (antes/depois/fonte/motivo/quem/quando).
// Por quê: a tabela da Shopee estava com 20% + R$ 4 em todas as faixas (errado acima de R$ 80 e sem a regra "abaixo de R$ 9").
// Rotas (chave do monitor no x-agent-key, mesma do resto do /agent/monitor):
// - GET /agent/monitor/taxas                      tabela salva de cada canal + últimas 30 mudanças do histórico.
// - PUT /agent/monitor/taxas/:canal               {config, antesAtualizadoEm, fonte, motivo, quem} → grava com histórico.
//        Confere o formato e os limites (comissão 0–50%, taxa fixa até R$ 200...), junta com o que já estava salvo
//        (imposto/embalagem do dono ficam) e recusa (409) se a tabela mudou depois da leitura da agente.
//        No máximo 6 mudanças por canal por dia (trava contra laço).
// - GET /agent/monitor/taxas/repasses?canal=shopee_m|shopee_g|tiktok&limite=8
//        repasses REAIS das últimas vendas concluídas (Shopee: get_escrow_detail; TikTok: extrato), só números:
//        preço/quantidade de cada item, receita e as linhas de taxa. Sem nome, telefone ou endereço do cliente. Cache 6 h.
// O ML não tem linha nesta tabela: a taxa do ML sai ao vivo da rota de custos (/agent/monitor/ml/custos, listing_prices).

const MARK = 'agent-taxas-v1';
const CANAIS = ['site', 'shopee_m', 'shopee_g', 'mercado_livre', 'tiktok'];
const CANAIS_REPASSE = ['shopee_m', 'shopee_g', 'tiktok'];
const MAX_MUDANCAS_DIA = 6;
const CACHE_REPASSES_MS = 6 * 3600e3;
const SHOPEE_PRIMARY = 'primary';
// linhas de taxa que são da TABELA do canal (comissão + taxa fixa/serviço); frete, afiliados, campanha e ajustes ficam fora
const TAXA_TABELA = {
  shopee: new Set(['commission_fee', 'service_fee', 'seller_transaction_fee', 'seller_order_processing_fee']),
  tiktok: /commission|platform|transaction|service|referral|fixed|sfp|fee_amount/,
  tiktokFora: /shipping|logistic|delivery|affiliate|creator|campaign|promotion|refund|adjust|tax|discount|subsid|rebate/, // desconto/subsídio da plataforma não é taxa
};

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const txt = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const json = (v, f = null) => { if (v == null) return f; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return f; } };
const ms = (v) => { if (v == null || v === '') return null; const t = v instanceof Date ? v.getTime() : Date.parse(v); return Number.isFinite(t) ? t : null; };

// ---------- núcleo puro (tmp-tests/agent-taxas.test.cjs) ----------
const numEntre = (v, min, max) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max; };
const centsOk = (v, max) => Number.isSafeInteger(Number(v)) && Number(v) >= 0 && Number(v) <= max;
const nuloOu = (v, ok) => v === null || v === undefined || v === '' || ok(v);

/** Confere a tabela de um canal. Devolve a lista de problemas (vazia = ok). */
function problemasConfig(config) {
  const c = config && typeof config === 'object' && !Array.isArray(config) ? config : null;
  if (!c) return ['config precisa ser um objeto'];
  const p = [];
  if ('commissionPct' in c && !numEntre(c.commissionPct, 0, 50)) p.push('comissão fora de 0–50%');
  if ('otherPct' in c && !numEntre(c.otherPct, 0, 30)) p.push('outras taxas fora de 0–30%');
  if ('taxPct' in c && !numEntre(c.taxPct, 0, 40)) p.push('imposto fora de 0–40%');
  if ('shippingProgramPct' in c && !numEntre(c.shippingProgramPct, 0, 30)) p.push('programa de frete fora de 0–30%');
  if ('fixedFeeCents' in c && !centsOk(c.fixedFeeCents, 20000)) p.push('taxa fixa geral fora de R$ 0–200');
  for (const k of ['commissionCapCents', 'shippingProgramCapCents']) if (k in c && !nuloOu(c[k], (v) => centsOk(v, 1000000))) p.push(`${k} inválido`);
  if ('fixedHalfBelowCents' in c && !nuloOu(c.fixedHalfBelowCents, (v) => centsOk(v, 10000) && Number(v) > 0)) p.push('"metade abaixo de" fora de R$ 0,01–100');
  if ('tiers' in c) {
    if (!Array.isArray(c.tiers) || c.tiers.length > 8) p.push('faixas: de 0 a 8');
    else {
      let ant = 0;
      c.tiers.forEach((t, i) => {
        const ultimo = i === c.tiers.length - 1;
        if (!t || typeof t !== 'object') { p.push(`faixa ${i + 1} inválida`); return; }
        if (t.upToCents == null) { if (!ultimo) p.push(`faixa ${i + 1}: só a última pode ser "sem teto"`); }
        else if (!centsOk(t.upToCents, 100000000) || Number(t.upToCents) <= ant) p.push(`faixa ${i + 1}: teto tem que crescer`);
        else ant = Number(t.upToCents);
        if (!centsOk(t.fixedCents, 20000)) p.push(`faixa ${i + 1}: taxa fixa fora de R$ 0–200`);
        if (!nuloOu(t.commissionPct, (v) => numEntre(v, 0, 50))) p.push(`faixa ${i + 1}: comissão fora de 0–50%`);
      });
    }
  }
  return p;
}

/** Junta a mudança com o que estava salvo (imposto, embalagem e frete do dono continuam). Faixas vêm inteiras. */
function juntarConfig(antes, mudanca) {
  const base = antes && typeof antes === 'object' ? antes : {};
  const out = { ...base, ...mudanca };
  if (Array.isArray(mudanca.tiers)) out.tiers = mudanca.tiers.map((t) => ({ upToCents: t.upToCents == null ? null : Math.round(Number(t.upToCents)), fixedCents: Math.round(Number(t.fixedCents) || 0), commissionPct: t.commissionPct == null || t.commissionPct === '' ? null : Number(t.commissionPct) }));
  return out;
}

/** Canal da venda pela conexão da Shopee: 'primary' = Shopee M (CNPJ); outra = Shopee G (CPF). */
function canalDaVenda(channel, connectionId) {
  if (channel === 'tiktok') return 'tiktok';
  if (channel === 'shopee') return String(connectionId || SHOPEE_PRIMARY) === SHOPEE_PRIMARY ? 'shopee_m' : 'shopee_g';
  return null;
}

/** Repasse real reduzido: itens (preço/qtd), receita e as linhas de taxa da tabela (positivas, em centavos). */
function resumoRepasse(canal, sale, financial) {
  if (!financial || !['final', 'estimated'].includes(financial.state)) return null;
  const itens = (Array.isArray(sale?.details?.items) ? sale.details.items : []).map((i) => ({
    precoUnitCents: Math.round(Number(i?.unit_price_cents) || 0), quantidade: Math.max(1, Number(i?.quantity) || 1) })).filter((i) => i.precoUnitCents > 0);
  if (!itens.length) return null;
  const linhas = (financial.fee_lines || []).map((l) => ({ key: txt(l.key, 60), cents: Math.abs(Math.round(Number(l.amount_cents) || 0)) })).filter((l) => l.cents > 0);
  const daTabela = canal === 'tiktok'
    ? linhas.filter((l) => TAXA_TABELA.tiktok.test(l.key) && !TAXA_TABELA.tiktokFora.test(l.key))
    : linhas.filter((l) => TAXA_TABELA.shopee.has(l.key));
  const receitaCents = Math.round(Number(financial.product_revenue_cents ?? (financial.revenue_lines || []).reduce((s, l) => s + (Number(l.amount_cents) || 0), 0)) || 0);
  return { canal, pedido: txt(sale?.external_id, 64), status: txt(sale?.status, 40), final: financial.state === 'final', em: sale?.occurred_at || null,
    itens, receitaCents, taxaTabelaCents: daTabela.reduce((s, l) => s + l.cents, 0), linhas: linhas.slice(0, 20) };
}

// ---------- rotas ----------
function createAgentChannelFees({ pool, loadShopee = null, loadTiktok = null, now = () => Date.now(), logger = console } = {}) {
  if (!pool) throw new Error(`${MARK}: falta pool`);
  const consulta = async (sql, params = []) => (await pool.query(sql, params))[0];
  let pronto = null;
  const ensure = () => (pronto ||= consulta(`CREATE TABLE IF NOT EXISTS channel_fee_history (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, canal VARCHAR(32) NOT NULL, antes JSON NULL, depois JSON NOT NULL,
      fonte VARCHAR(500) NULL, motivo VARCHAR(500) NULL, quem VARCHAR(80) NULL, em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_canal_em (canal, em)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { pronto = null; throw e; }));
  const cache = new Map();

  async function tabela() {
    await ensure();
    const rows = await consulta('SELECT channel, config, updated_at FROM channel_fee_settings');
    const canais = {};
    for (const c of CANAIS) canais[c] = { salvo: false, config: null, atualizadoEm: null };
    for (const r of rows) if (CANAIS.includes(r.channel)) canais[r.channel] = { salvo: true, config: json(r.config, null), atualizadoEm: r.updated_at ? new Date(r.updated_at).toISOString() : null };
    const hist = await consulta('SELECT id, canal, antes, depois, fonte, motivo, quem, em FROM channel_fee_history ORDER BY id DESC LIMIT 30');
    return { canais, historico: hist.map((h) => ({ id: Number(h.id), canal: h.canal, antes: json(h.antes, null), depois: json(h.depois, null), fonte: h.fonte, motivo: h.motivo, quem: h.quem, em: h.em ? new Date(h.em).toISOString() : null })) };
  }

  async function gravar(canal, body = {}) {
    if (!CANAIS.includes(canal)) throw fail('Canal inválido.');
    const mudanca = body.config;
    const prob = problemasConfig(mudanca);
    if (prob.length) throw fail(`Tabela recusada: ${prob.slice(0, 4).join('; ')}.`);
    const fonte = txt(body.fonte, 500); const motivo = txt(body.motivo, 500); const quem = txt(body.quem || 'Tânia das Taxas', 80);
    if (!fonte) throw fail('Informe a fonte (de onde veio a taxa).');
    await ensure();
    const [hoje] = await consulta('SELECT COUNT(*) AS n FROM channel_fee_history WHERE canal = ? AND em > NOW() - INTERVAL 1 DAY', [canal]);
    if (Number(hoje?.n) >= MAX_MUDANCAS_DIA) throw fail(`Já foram ${MAX_MUDANCAS_DIA} mudanças nesta tabela em 24 h: parei para alguém olhar.`, 429);
    const [atual] = await consulta('SELECT config, updated_at FROM channel_fee_settings WHERE channel = ? LIMIT 1', [canal]);
    const antes = atual ? json(atual.config, null) : null;
    const viu = ms(body.antesAtualizadoEm);
    const tem = atual?.updated_at ? ms(atual.updated_at) : null;
    if ((viu == null) !== (tem == null) || (viu != null && Math.abs(viu - tem) > 1000)) throw fail('A tabela mudou depois da sua leitura: leia de novo.', 409);
    const depois = juntarConfig(antes, mudanca);
    const prob2 = problemasConfig(depois);
    if (prob2.length) throw fail(`Tabela recusada: ${prob2.slice(0, 4).join('; ')}.`);
    const s = JSON.stringify(depois);
    if (s.length > 8000) throw fail('Configuração grande demais.');
    if (antes && JSON.stringify(antes) === s) return { ok: true, mudou: false, canal, config: depois };
    await consulta('INSERT INTO channel_fee_settings (channel, config) VALUES (?, CAST(? AS JSON)) ON DUPLICATE KEY UPDATE config = VALUES(config)', [canal, s]);
    await consulta('INSERT INTO channel_fee_history (canal, antes, depois, fonte, motivo, quem) VALUES (?, CAST(? AS JSON), CAST(? AS JSON), ?, ?, ?)',
      [canal, antes ? JSON.stringify(antes) : null, s, fonte, motivo || null, quem]);
    const [novo] = await consulta('SELECT updated_at FROM channel_fee_settings WHERE channel = ? LIMIT 1', [canal]);
    logger.info?.(`[${MARK}] ${canal} atualizado por ${quem}`);
    return { ok: true, mudou: true, canal, antes, config: depois, atualizadoEm: novo?.updated_at ? new Date(novo.updated_at).toISOString() : null };
  }

  async function repasses(query = {}) {
    const canal = String(query.canal || '');
    if (!CANAIS_REPASSE.includes(canal)) throw fail('canal deve ser shopee_m, shopee_g ou tiktok.');
    const limite = Math.min(12, Math.max(1, Number.parseInt(query.limite, 10) || 8));
    const k = `${canal}|${limite}`;
    const c = cache.get(k);
    if (c && now() - c.em < CACHE_REPASSES_MS && query.novo !== '1') return { ...c.v, cache: true };
    const shopee = canal !== 'tiktok';
    const loader = shopee ? loadShopee : loadTiktok;
    if (typeof loader !== 'function') throw fail('Leitura de repasse indisponível neste canal.', 503);
    const cond = shopee ? (canal === 'shopee_m' ? "channel = 'shopee' AND connection_id = 'primary'" : "channel = 'shopee' AND connection_id <> 'primary'") : "channel = 'tiktok'";
    const st = shopee ? "status = 'COMPLETED'" : "status IN ('COMPLETED','DELIVERED')";
    const rows = await consulta(`SELECT channel, connection_id, external_id, status, occurred_at,
        JSON_EXTRACT(sale_json, '$.details.items') AS itens
      FROM marketplace_sales_cache WHERE ${cond} AND ${st} AND occurred_at > NOW() - INTERVAL 45 DAY ORDER BY occurred_at DESC LIMIT ?`, [limite * 2]);
    const out = []; const falhas = [];
    for (const r of rows) {
      if (out.length >= limite) break;
      const itens = (json(r.itens, []) || []).map((i) => ({ unit_price_cents: i?.unit_price_cents, quantity: i?.quantity }));
      const sale = { external_id: r.external_id, status: r.status, occurred_at: r.occurred_at ? new Date(r.occurred_at).toISOString() : null, details: { items: itens } };
      try {
        const fin = shopee ? await loader(sale, r.connection_id || SHOPEE_PRIMARY) : await loader(sale);
        const x = resumoRepasse(canal, sale, fin);
        if (x) out.push(x); else falhas.push(txt(fin?.note || 'sem valores', 120));
      } catch (e) { falhas.push(txt(e?.message || e, 120)); }
    }
    const v = { canal, repasses: out, falhas: [...new Set(falhas)].slice(0, 3), em: new Date(now()).toISOString() };
    cache.set(k, { em: now(), v });
    return v;
  }

  function register(fastify, { authorize }) {
    if (typeof authorize !== 'function') throw new Error(`${MARK}: falta authorize`);
    const rota = (fn) => async (req, reply) => {
      if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
      try { reply.header('Cache-Control', 'no-store'); return await fn(req); }
      catch (error) {
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
        logger.error?.(`[${MARK}]`, txt(error?.message || error, 200));
        return reply.code(500).send({ error: 'Falha nas taxas por canal.' });
      }
    };
    fastify.get('/agent/monitor/taxas', rota(() => tabela()));
    fastify.put('/agent/monitor/taxas/:canal', rota((req) => gravar(String(req.params?.canal || ''), req.body || {})));
    fastify.get('/agent/monitor/taxas/repasses', rota((req) => repasses(req.query || {})));
  }
  return { tabela, gravar, repasses, register, ensure };
}

module.exports = { MARK, CANAIS, CANAIS_REPASSE, MAX_MUDANCAS_DIA, createAgentChannelFees, problemasConfig, juntarConfig, canalDaVenda, resumoRepasse };
