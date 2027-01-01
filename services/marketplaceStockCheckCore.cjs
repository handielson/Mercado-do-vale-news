'use strict';
// marketplace-stock-check-v1 (02/12/2026): "Miguel do Mercado" — confere se o estoque publicado nos anúncios
// (Shopee MV, Shopee G, Mercado Livre e TikTok Shop) bate com o estoque certo. Fase 1: só ENXERGA e PROPÕE.
// Aqui só tem regra pura (sem banco e sem API), para os testes.
//
// De onde vem o número certo (a MESMA conta do envio de estoque do sistema, nada inventado):
// - "certo" = getShopeeStockTargetsForProductIds do server.js, a função que monta o estoque enviado aos três canais
//   (syncMarketplaceStockFromBlingTargetsVps). Ela já faz: aparelhos disponíveis em `units` quando o produto tem
//   aparelho; kits/combos pelo menor componente; LEAST(combo, stock_quantity); menos o que está reservado por pedido do
//   TikTok ainda não baixado (tiktok_order_stock_events active/shortage); sem controle de estoque = 999.
//   Não existe estoque de segurança no sistema hoje (nenhuma tabela/campo), então o Miguel também não usa.
// - Acessórios e produtos comuns: o estoque fica no Bling e o MdV acompanha. Se o saldo do Bling for diferente do
//   stock_quantity do MdV, o "real" é o certo corrigido por essa diferença (o Bling manda).
// - Celulares e tablets (categorias abaixo ou produto com aparelho em `units`): o MdV é a fonte; o Bling só aparece.
// - Shopee G: as vendas dela viram saída no Bling (shopee_g_stock_moves); saída parada aparece como fila parada.
// marketplace-stock-autofix-v1 (04/12/2026): as lojas vêm do banco (qualquer loja Shopee conectada entra sozinha, com o nome
// cadastrado) e o plano de correção automática (autoFixPlan) diz o que pode ser acertado sem ninguém aprovar:
// - anúncio ligado acima/abaixo, com MdV igual ao Bling (ou aparelho/kit pela conta do sistema) = reenviar pelo caminho normal;
// - anúncio SEM ligação cujo SKU existe no Bling e está publicado acima do saldo do Bling = baixar o anúncio até o saldo
//   (só Shopee, só para BAIXO). O resto continua só proposta.
const { channelLabel, semMeioEmoji, comAgente } = require('./marketplaceSalesGroup.cjs');
const { frases } = require('./agentText.cjs'); // texto-curto-v1

const AGENT_NAME = 'Miguel do Mercado';
const PAGE = 'https://www.mercadodovale.com.br/admin/estoque/auditoria?aba=anuncios';
const SERIAL_CATEGORY_IDS = new Set(['8b7c4852-c195-4527-8fd7-c3cc2debda42', 'fd2b4b01-e8d7-4085-848e-18176aa58a66']);
const RESYNC = 'POST /api/marketplace-stock/resync';

const TYPES = {
  anuncio_acima: { titulo: 'Anúncio com estoque MAIOR que o real (risco de vender sem produto)', severidade: 'erro', ordem: 1 },
  anuncio_abaixo: { titulo: 'Anúncio zerado ou abaixo do estoque (venda perdida)', severidade: 'atencao', ordem: 2 },
  anuncio_produto_inativo: { titulo: 'Anúncio ativo de produto inativo', severidade: 'atencao', ordem: 3 },
  anuncio_sem_cadastro: { titulo: 'Anúncio ativo sem cadastro no MdV', severidade: 'atencao', ordem: 4 },
  anuncio_sem_ligacao_acima: { titulo: 'Anúncio SEM ligação com estoque MAIOR que o saldo do Bling', severidade: 'erro', ordem: 1 },
  fila_parada: { titulo: 'Fila de envio de estoque parada', severidade: 'erro', ordem: 5 },
};
const CANAIS = ['shopee', 'mercado_livre', 'tiktok'];

const int = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : null; };
const ms = (v) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(String(v || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v || '')) ? '' : 'Z')));

function labelOf(l, shopeeNames = {}) { return channelLabel(l.canal, l.connection_id, shopeeNames); }
function listingRef(l) {
  return [l.canal, l.connection_id || '', String(l.item_id || ''), String(l.model_id || '')].join(':');
}
function listingText(l) {
  const id = l.canal === 'mercado_livre' ? l.item_id : l.canal === 'tiktok' ? `produto ${l.item_id}` : `item ${l.item_id}`;
  const variacao = l.model_id && String(l.model_id) !== '0' ? ` / variação ${l.model_id}` : '';
  return `${id}${variacao}`;
}

/** É aparelho (celular/tablet)? Categoria ou produto com aparelho cadastrado em `units`. */
function isSerial(product, serialIds) {
  if (!product) return false;
  return SERIAL_CATEGORY_IDS.has(String(product.category_id || '')) || Boolean(serialIds && serialIds.has(String(product.id)));
}

/** Os três números de um produto: certo (conta do sistema), Bling e o real que vale para o anúncio. */
function stockNumbers({ product, target, bling = null, serial = false }) {
  const certo = target && Number.isFinite(Number(target.stock_quantity)) ? Math.max(0, Math.trunc(Number(target.stock_quantity))) : null;
  const semControle = Boolean(product) && Number(product.track_inventory) === 0;
  const combo = Boolean(product) && Number(product.is_combo) === 1;
  const mdv = product ? Math.max(0, int(product.stock_quantity) || 0) : null;
  const out = { certo, real: certo, bling: bling == null ? null : Math.max(0, int(bling) || 0), mdv, fonte: 'mdv', semControle, mdv_diferente_bling: false };
  if (certo == null || semControle) return out;
  if (serial) { out.fonte = 'mdv_aparelhos'; return out; }
  if (combo) { out.fonte = 'mdv_kit'; return out; }
  if (out.bling == null) { out.fonte = 'mdv_sem_bling'; return out; }
  out.fonte = 'bling';
  const diff = mdv - out.bling;
  if (diff !== 0) { out.mdv_diferente_bling = true; out.real = Math.max(0, certo - diff); }
  return out;
}

function proposta(type, l, n, extra = {}) {
  const pid = l.product_id ? ` (produto ${l.sku || l.product_id})` : '';
  const erro = extra.ultimo_erro ? ` Último erro do envio: "${String(extra.ultimo_erro).slice(0, 160)}".` : '';
  const semVar = extra.ligacao_sem_variacao ? ' A ligação está gravada sem a variação: refazer a ligação pela variação (Ligar anúncios automático) antes de reenviar.' : '';
  if (type === 'anuncio_acima' || type === 'anuncio_abaixo') {
    if (n.mdv_diferente_bling) {
      return { acao: 'acertar_mdv_pelo_bling_e_reenviar', texto: `O MdV está com ${n.mdv} e o Bling com ${n.bling}. Primeiro acertar o MdV pelo Bling (conferência de estoque do Bling desse SKU) e depois reenviar o estoque desse anúncio pelo caminho normal${pid} (${RESYNC}). O certo no anúncio é ${n.real}.${semVar}${erro}` };
    }
    return { acao: 'reenviar_estoque', texto: `Reenviar o estoque desse anúncio pelo caminho normal${pid} (${RESYNC}). O certo no anúncio é ${n.real}.${semVar}${erro}` };
  }
  if (type === 'anuncio_produto_inativo') {
    return { acao: 'pausar_anuncio_ou_reativar_produto', texto: `O produto${pid} está inativo no MdV. Pausar ou encerrar o anúncio no marketplace; se o produto ainda é vendido, reativar o cadastro e reenviar o estoque.` };
  }
  if (type === 'anuncio_sem_ligacao_acima') {
    return { acao: 'baixar_anuncio_sem_ligacao', texto: `O SKU ${l.sku} existe no Bling com saldo ${extra.saldo} mas não tem produto ligado no MdV: o estoque desse anúncio nunca é atualizado. Baixar o anúncio para ${extra.saldo} (automático na Shopee) e cadastrar/ligar o produto no MdV para não voltar a acontecer.` };
  }
  if (type === 'anuncio_sem_cadastro') {
    return extra.motivo === 'sem_ligacao'
      ? { acao: 'ligar_anuncio', texto: 'Anúncio sem ligação com produto do MdV: o estoque dele nunca é atualizado. Ligar ao produto certo pelo SKU (o Ligar anúncios automático liga quando o SKU bate com um produto só) ou pausar o anúncio.' }
      : { acao: 'religar_ou_encerrar', texto: 'A ligação aponta para um produto que não existe mais no MdV. Ligar o anúncio ao produto certo (SKU) ou encerrar o anúncio.' };
  }
  return { acao: 'conferir', texto: 'Conferir.' };
}

/**
 * Confere uma lista de anúncios lidos dos marketplaces.
 * listing: { canal, connection_id, item_id, model_id, sku, titulo, ativo, publicado, product_id, motivo?, ligacao_sem_variacao?, ultimo_erro?, full? }
 * ctx: { products: Map(id→produto), targets: Map(id→{stock_quantity}), blingBalances: Map(bling_id→saldo)|null, serialIds: Set, shopeeNames }
 */
function auditListings(listings, ctx) {
  const findings = [];
  const conferidos = { total: 0, por_canal: {} };
  for (const l of listings || []) {
    if (!l || !l.ativo) continue;
    const label = labelOf(l, ctx.shopeeNames);
    conferidos.total += 1;
    conferidos.por_canal[label] = (conferidos.por_canal[label] || 0) + 1;
    const publicado = int(l.publicado);
    const base = { canal: l.canal, canal_label: label, connection_id: l.connection_id || null, item_id: String(l.item_id), model_id: l.model_id ? String(l.model_id) : null,
      sku: l.sku || null, titulo_anuncio: l.titulo || null, product_id: l.product_id || null, anuncio: listingText(l) };
    const push = (type, prova, prop, severidade) => findings.push({ ...base, key: `${type}:${listingRef(l)}`, type, titulo: TYPES[type].titulo,
      severidade: severidade || TYPES[type].severidade, prova, proposta: prop,
      diz: `${label} · ${listingText(l)}${l.sku ? ` · SKU ${l.sku}` : ''}: ${TYPES[type].titulo.toLowerCase()}` });

    if (!l.product_id) {
      const saldo = l.bling_saldo == null ? null : Math.max(0, int(l.bling_saldo) || 0);
      if (publicado > 0 && saldo != null && publicado > saldo && !l.full) {
        push('anuncio_sem_ligacao_acima', { publicado, real: saldo, saldo_bling: saldo, fonte: 'Bling (SKU sem produto ligado no MdV)', diferenca: publicado - saldo,
          motivo: 'sem ligação com produto do MdV', sku_no_mdv: l.sku_no_mdv || null },
        proposta('anuncio_sem_ligacao_acima', l, null, { saldo }));
      } else if (publicado > 0) {
        push('anuncio_sem_cadastro', { publicado, motivo: 'sem ligação com produto do MdV', ...(saldo != null ? { saldo_bling: saldo } : {}), ...(l.sku_no_mdv ? { sku_no_mdv: l.sku_no_mdv } : {}) },
          proposta('anuncio_sem_cadastro', l, null, { motivo: 'sem_ligacao' }));
      }
      continue;
    }
    const product = ctx.products.get(String(l.product_id));
    if (!product) {
      push('anuncio_sem_cadastro', { publicado, product_id: l.product_id, motivo: 'produto ligado não existe no MdV' }, proposta('anuncio_sem_cadastro', l, null, {}), publicado > 0 ? 'erro' : 'atencao');
      continue;
    }
    base.produto = product.name || null;
    base.sku = base.sku || product.sku || null;
    if (String(product.status || 'active') !== 'active') {
      push('anuncio_produto_inativo', { publicado, status_no_mdv: product.status }, proposta('anuncio_produto_inativo', { ...l, sku: base.sku }, null), publicado > 0 ? 'erro' : 'atencao');
      continue;
    }
    if (publicado == null || l.full) continue; // sem leitura ou estoque do próprio marketplace (Full)
    const serial = isSerial(product, ctx.serialIds);
    const bling = product.bling_id && ctx.blingBalances instanceof Map && ctx.blingBalances.has(String(product.bling_id)) ? ctx.blingBalances.get(String(product.bling_id)) : null;
    const n = stockNumbers({ product, target: ctx.targets.get(String(product.id)), bling, serial });
    if (n.certo == null || n.semControle) continue;
    // ml-teto-v1: anúncio com teto (combos: até 3 por cor) — o certo no anúncio é o menor entre o real e o teto
    if (Number.isInteger(l.teto) && l.teto >= 0 && n.real > l.teto) { n.real = l.teto; n.teto = l.teto; }
    if (publicado === n.real) continue;
    const type = publicado > n.real ? 'anuncio_acima' : 'anuncio_abaixo';
    const prova = { publicado, certo_pela_conta_do_sistema: n.certo, saldo_bling: n.bling, estoque_mdv: n.mdv, real: n.real,
      fonte: n.fonte === 'bling' ? 'Bling (acessório/produto comum)' : n.fonte === 'mdv_aparelhos' ? 'MdV (aparelhos disponíveis)' : n.fonte === 'mdv_kit' ? 'MdV (kit pelo menor componente)' : 'MdV (sem saldo do Bling)',
      diferenca: publicado - n.real, ...(n.teto != null ? { teto_do_anuncio: n.teto } : {}) };
    if (l.ligacao_sem_variacao) prova.ligacao_sem_variacao = true;
    if (l.ultimo_erro) prova.ultimo_erro_envio = String(l.ultimo_erro).slice(0, 200);
    const sev = type === 'anuncio_acima' ? 'erro' : (publicado === 0 ? 'atencao' : 'conferir');
    push(type, prova, proposta(type, { ...l, sku: base.sku }, n, { ultimo_erro: l.ultimo_erro, ligacao_sem_variacao: l.ligacao_sem_variacao }), sev);
  }
  return { findings, conferidos };
}

/** Filas de envio de estoque: o que está parado há mais de `staleMin` minutos. */
function auditQueues({ tiktokOutbox = [], shopeeGMoves = [], blingInbox = [], blingFailed24h = 0, mlSettings = null, mlErrors = [], tiktokErrors = [], now = Date.now(), staleMin = 30 }) {
  const old = (t) => Number.isFinite(ms(t)) && now - ms(t) > staleMin * 60e3;
  const findings = [];
  const push = (fila, titulo, prova, texto) => findings.push({ key: `fila_parada:${fila}`, type: 'fila_parada', titulo: TYPES.fila_parada.titulo,
    severidade: 'erro', canal: fila, canal_label: titulo, diz: `${titulo}: ${prova.parados} parado(s)`, prova, proposta: { acao: 'destravar_fila', texto } });
  const tk = tiktokOutbox.filter((r) => String(r.status) !== 'done' && (old(r.next_attempt_at || r.updated_at) || Number(r.attempts) >= 3));
  if (tk.length) {
    push('tiktok_outbox', 'Fila de estoque do TikTok (tiktok_stock_sync_outbox)', { parados: tk.length, mais_antigo: tk.map((r) => r.updated_at).sort()[0],
      exemplos: tk.slice(0, 5).map((r) => ({ produto: r.product_id, tentativas: Number(r.attempts) || 0, erro: String(r.last_error || '').slice(0, 140) })) },
    'Ver o erro dos itens parados. Resolvida a causa (token, SKU sem armazém), a fila reenvia sozinha; se não andar, reenviar o estoque desses produtos pelo caminho normal.');
  }
  const sg = shopeeGMoves.filter((r) => (String(r.status) === 'error' || String(r.status) === 'sending') && (old(r.updated_at) || Number(r.attempts) >= 5));
  if (sg.length) {
    push('shopee_g_moves', 'Saída da Shopee G no Bling (shopee_g_stock_moves)', { parados: sg.length,
      exemplos: sg.slice(0, 5).map((r) => ({ pedido: r.order_sn, sku: r.sku, op: r.op === 'E' ? 'entrada' : 'saída', tentativas: Number(r.attempts) || 0, erro: String(r.error || '').slice(0, 140) })) },
    'A venda da Shopee G não baixou (ou não devolveu) no Bling, então o estoque dos anúncios fica maior. Lançar no Bling na mão a saída/entrada desse pedido e SKU, ou corrigir o SKU e deixar a fila tentar de novo.');
  }
  const bi = blingInbox.filter((r) => String(r.status) === 'pending' && old(r.received_at || r.updated_at));
  if (bi.length) {
    push('bling_inbox', 'Fila de estoque do Bling para o MdV (bling_stock_webhook_inbox)', { parados: bi.length, falharam_24h: blingFailed24h, mais_antigo: bi.map((r) => r.received_at).sort()[0] },
      'Os avisos de estoque do Bling não estão sendo processados: o MdV e os anúncios ficam atrasados. Conferir se a API está rodando (pm2 logs mdv-api) e o erro dos itens.');
  }
  if (mlSettings && mlSettings.access_token_ok && Number(mlSettings.stock_sync_enabled) !== 1) {
    push('ml_envio_desligado', 'Envio de estoque ao Mercado Livre', { parados: 1, motivo: 'stock_sync_enabled desligado nas configurações do Mercado Livre' },
      'O envio de estoque ao Mercado Livre está desligado: nenhum anúncio do ML recebe estoque. Religar em Configurações do Mercado Livre (só quem decide é o dono).');
  }
  if (mlErrors.length) {
    push('ml_envio_erro', 'Envio de estoque ao Mercado Livre com erro', { parados: mlErrors.length,
      exemplos: mlErrors.slice(0, 5).map((r) => ({ anuncio: r.item_id, variacao: r.variation_id || null, erro: String(r.last_error || '').slice(0, 140) })) },
    'O último envio de estoque desses anúncios falhou. Ver o erro e reenviar o estoque pelo caminho normal.');
  }
  if (tiktokErrors.length) {
    push('tiktok_envio_erro', 'Envio de estoque ao TikTok Shop com erro', { parados: tiktokErrors.length,
      exemplos: tiktokErrors.slice(0, 5).map((r) => ({ produto: r.product_id, anuncio: r.tiktok_product_id, erro: String(r.last_error || '').slice(0, 140) })) },
    'O último envio de estoque desses produtos ao TikTok falhou. Ver o erro e reenviar o estoque pelo caminho normal.');
  }
  return findings;
}

function summarize(findings = [], conferidos = null) {
  const por_tipo = {}; const por_canal = {};
  for (const f of findings) {
    por_tipo[f.type] = (por_tipo[f.type] || 0) + 1;
    if (f.type !== 'fila_parada') por_canal[f.canal_label] = (por_canal[f.canal_label] || 0) + 1;
  }
  return { total: findings.length, por_tipo, por_canal, conferidos: conferidos || null };
}

const nf = (n) => Number(n || 0).toLocaleString('pt-BR');
function tiposLinhas(por_tipo) {
  return Object.keys(TYPES).filter((t) => por_tipo[t]).map((t) => `• ${TYPES[t].titulo}: ${nf(por_tipo[t])}`);
}
function conferidosLinha(conferidos) {
  if (!conferidos || !conferidos.total) return null;
  // avisos-organizados-v1: uma loja por linha (nada emendado com " · ").
  const partes = Object.entries(conferidos.por_canal || {}).map(([c, n]) => `• ${c}: ${nf(n)}`);
  return [`🔎 Anúncios conferidos: *${nf(conferidos.total)}*`, ...partes].join('\n');
}
// agentes-identificados-v1: toda mensagem do Miguel já sai assinada (o grupo é o da Marta; sem isso sairia como dela).
// divisor-separado-v1: o divisor não vai mais no fim do texto; o envio do grupo (sendWithDivisor) manda ele separado.
function finish(text) { return semMeioEmoji(comAgente('miguel', text)); }

/** Primeira rodada: um único resumo, sem despejar a lista. */
function firstMessage(summary, { link = PAGE } = {}) {
  // texto-curto-v1: uma ideia por linha
  const lojas = Object.keys(summary?.conferidos?.por_canal || {});
  // avisos-organizados-v1 (05/12/2026): título; o que eu faço; conferidos; problemas; próximos passos; link — blocos separados.
  const lines = [`🧭 *${AGENT_NAME} começou a conferir o estoque dos anúncios*`, '', `• ${lojas.length ? `${lojas.join(', ')}.` : 'Todas as lojas conectadas.'}`,
    '• Acerto sozinho o que tem número certo.', '• O resto eu proponho.', ''];
  const c = conferidosLinha(summary.conferidos); if (c) lines.push(c, '');
  lines.push(`📋 Problemas achados: *${nf(summary.total)}*`, ...tiposLinhas(summary.por_tipo), '', 'Daqui em diante, aviso aqui só quando aparecer coisa nova.', 'E mando um resumo por dia.', '', `🔗 ${link}`);
  return finish(lines.join('\n'));
}

/** Novidade: mensagem curta com até 5 casos. */
function newsMessage(novos, { link = PAGE, max = 5 } = {}) {
  const sorted = [...novos].sort((a, b) => (TYPES[a.type]?.ordem || 9) - (TYPES[b.type]?.ordem || 9));
  // avisos-organizados-v1 (05/12/2026): título; um bloco por caso (números na linha de baixo); link.
  const lines = [`🧭 *${AGENT_NAME} · ${nf(novos.length)} ${novos.length === 1 ? 'novidade' : 'novidades'} no estoque dos anúncios*`];
  for (const f of sorted.slice(0, max)) {
    const emoji = f.type === 'anuncio_acima' || f.type === 'anuncio_sem_ligacao_acima' || f.type === 'fila_parada' ? '🔴' : '🟡';
    lines.push('', ...frases(f.diz).map((t, i) => (i ? `   ${t}` : `${emoji} ${t}`)));
    if (f.prova && f.prova.publicado != null && f.prova.real != null) lines.push(`   Anúncio ${f.prova.publicado}, certo ${f.prova.real}`);
  }
  if (sorted.length > max) lines.push('', `… e mais ${nf(sorted.length - max)} na tela.`);
  lines.push('', `🔗 ${link}`);
  return finish(lines.join('\n'));
}

/** Resumo do dia. */
function dailyMessage(summary, { novos = 0, resolvidos = 0, link = PAGE } = {}) {
  // avisos-organizados-v1 (05/12/2026): título; conferidos; números do dia; por canal; link — blocos separados.
  const lines = [`🌙 *${AGENT_NAME} · resumo do dia dos anúncios*`, ''];
  const c = conferidosLinha(summary.conferidos); if (c) lines.push(c, '');
  lines.push(`🆕 Novos hoje: *${nf(novos)}*`, `✅ Resolvidos hoje: *${nf(resolvidos)}*`, `📋 Abertos agora: *${nf(summary.total)}*`, ...tiposLinhas(summary.por_tipo));
  const canais = Object.entries(summary.por_canal || {}).map(([k, v]) => `${k} ${nf(v)}`);
  if (canais.length) lines.push('', '📦 Por canal:', ...canais.map((c) => `• ${c}`));
  lines.push('', `🔗 ${link}`);
  return finish(lines.join('\n'));
}

// ── Propostas para a aba Aprovar do painel (formato único de proposta; ver docs/propostas-estoque.md quando existir) ──
// Fase 1: o Miguel só GERA as propostas. Quem aplica (e a rota de aplicar) é outro módulo.
// Só vira ação (com botão) o "reenviar o estoque do anúncio pelo caminho normal" quando isso resolve sozinho:
// anúncio acima/abaixo, produto ligado e MdV igual ao Bling. O resto sai como aviso (acao = null).
const ACAO_REENVIAR = 'reenviar_estoque_anuncio';
function propostaDe(f) {
  if (!f || !f.type) return null;
  const id = String(f.id || require('node:crypto').createHash('sha1').update(String(f.key)).digest('hex'));
  const reenviar = (f.type === 'anuncio_acima' || f.type === 'anuncio_abaixo') && f.product_id && f.proposta?.acao === 'reenviar_estoque' && !f.prova?.ligacao_sem_variacao;
  const anuncio = f.type === 'fila_parada' ? null : { canal: f.canal || null, canal_label: f.canal_label || null, connection_id: f.connection_id || null,
    item_id: f.item_id || null, model_id: f.model_id || null, titulo: f.titulo_anuncio || null };
  const nums = f.prova && f.prova.publicado != null && f.prova.real != null ? ` (anúncio ${f.prova.publicado}, certo ${f.prova.real})` : '';
  return {
    id: `miguel:${id}`,
    agente: 'miguel',
    tipo: f.type,
    severidade: f.severidade || TYPES[f.type]?.severidade || 'conferir',
    produto: f.product_id ? { id: String(f.product_id), sku: f.sku || null, nome: f.produto || null } : null,
    anuncio,
    resumo: `${f.diz}${nums}`,
    prova: f.prova || {},
    acao: reenviar ? { tipo: ACAO_REENVIAR, texto: 'Reenviar o estoque do anúncio pelo caminho normal de sincronização',
      parametros: { product_ids: [String(f.product_id)], caminho: RESYNC, valor_certo: f.prova?.real ?? null } } : null,
    aviso: reenviar ? null : (f.proposta?.texto || null),
    // Reenviar grava no anúncio o valor que o próprio sistema calcula (igual ao envio automático). Não há "voltar ao
    // número antigo" automático; o número antigo fica na prova (publicado).
    desfazivel: false,
    risco: reenviar ? (f.type === 'anuncio_acima' ? 'baixo: só reduz o anúncio ao estoque certo' : 'baixo: aumenta o anúncio até o estoque certo (conferido com o Bling)') : null,
    confirmado: f.confirmado !== false,
    desde: f.first_seen || null,
  };
}
// ── Correção automática (marketplace-stock-autofix-v1) ──
/** Pode reenviar sozinho? Mesma regra do botão "reenviar" da aba Aprovar. */
function podeReenviar(f) {
  return (f.type === 'anuncio_acima' || f.type === 'anuncio_abaixo') && Boolean(f.product_id) && f.proposta?.acao === 'reenviar_estoque'
    && !f.prova?.ligacao_sem_variacao && f.confirmado !== false;
}
/** Pode baixar o anúncio sem ligação? Só Shopee, só para baixo, número do Bling lido nesta rodada e confirmado na releitura. */
function podeBaixarSemLigacao(f) {
  const pub = int(f.prova?.publicado); const real = int(f.prova?.real);
  return f.type === 'anuncio_sem_ligacao_acima' && f.canal === 'shopee' && !f.product_id && f.confirmado !== false
    && pub != null && real != null && real >= 0 && real < pub && f.item_id != null;
}
/**
 * O que a rodada pode acertar sozinha. Nada aqui chama API: quem executa é o marketplaceStockAutoFix.cjs.
 * resync: product_ids para o envio normal (vale para TODAS as lojas/canais ligados ao produto de uma vez).
 * baixar: anúncios Shopee sem ligação → estoque do Bling. propor: o resto (fica para o dono aprovar).
 */
function autoFixPlan(findings = [], { max = 150 } = {}) {
  const resync = []; const baixar = []; const propor = []; const vistos = new Set();
  const ordenados = [...(findings || [])].sort((a, b) => (TYPES[a.type]?.ordem || 9) - (TYPES[b.type]?.ordem || 9));
  for (const f of ordenados) {
    if (!f || f.resolved_at) continue;
    if (podeReenviar(f)) {
      const id = String(f.product_id);
      if (vistos.has(id)) continue;
      if (resync.length + baixar.length >= max) { propor.push(f); continue; }
      vistos.add(id); resync.push(id);
    } else if (podeBaixarSemLigacao(f)) {
      if (resync.length + baixar.length >= max) { propor.push(f); continue; }
      baixar.push({ canal: 'shopee', connection_id: f.connection_id || 'primary', canal_label: f.canal_label || null, item_id: String(f.item_id),
        model_id: f.model_id && String(f.model_id) !== 'null' ? String(f.model_id) : '0', sku: f.sku || null, de: int(f.prova.publicado), para: int(f.prova.real) });
    } else propor.push(f);
  }
  return { resync, baixar, propor };
}
/** Aviso curto do que foi acertado sozinho (uma ideia por linha). */
// miguel-diz-o-que-fez-v1 (01/01/2027, dono: "informando que ele acertou o estoque sozinho de um produto, o que é isso?"): diz o produto, a loja, o antes e o depois.
function autoFixMessage({ reenviados = [], baixados = [], erros = [], detalhes = [] } = {}, { link = PAGE, max = 5 } = {}) {
  // avisos-organizados-v1 (05/12/2026): título; reenviados; um bloco por anúncio baixado; erros; link.
  const lines = [`🛠️ *${AGENT_NAME} acertou sozinho o estoque de anúncios*`];
  if (reenviados.length && !detalhes.length) lines.push('', `🔁 Reenviados pelo caminho normal: *${nf(reenviados.length)}* produto(s)`);
  if (detalhes.length) lines.push('', 'O anúncio mostrava um número diferente do estoque de verdade. Já corrigi.');
  for (const d of detalhes.slice(0, max)) { lines.push('', `📦 ${d.nome || d.sku}`, `   SKU ${d.sku || '—'}`); for (const a of d.anuncios) lines.push(`   ${a.canal}: ${a.de} → ${a.para}`); }
  if (detalhes.length > max) lines.push('', `… e mais ${nf(detalhes.length - max)} produto(s).`);
  for (const b of baixados.slice(0, max)) lines.push('', `⬇️ ${b.canal_label || 'Shopee'}`, `   SKU ${b.sku || b.item_id}: ${b.de} → ${b.para}`);
  if (baixados.length > max) lines.push('', `… e mais ${nf(baixados.length - max)} anúncio(s) sem ligação baixados.`);
  if (erros.length) lines.push('', `⚠️ Não consegui acertar: *${nf(erros.length)}* (ver na tela)`);
  else if (detalhes.length || baixados.length) lines.push('', 'Você não precisa fazer nada.');
  lines.push('', `🔗 ${link}`);
  return finish(lines.join('\n'));
}

/** O que foi reenviado, por produto: [{ sku, nome, anuncios: [{ canal, de, para }] }]. Pura. */
function detalhesReenvio(findings = [], ids = []) {
  const quer = new Set(ids.map(String)); const g = new Map();
  for (const f of findings || []) {
    const id = String(f?.product_id || ''); if (!quer.has(id) || f.resolved_at || !podeReenviar(f)) continue;
    if (!g.has(id)) g.set(id, { sku: f.sku || null, nome: f.produto || null, anuncios: [] });
    const a = { canal: f.canal_label || CANAIS?.[f.canal] || f.canal, de: int(f.prova?.publicado), para: int(f.prova?.real) }; const l = g.get(id).anuncios;
    if (a.de != null && a.para != null && !l.some((x) => x.canal === a.canal && x.de === a.de && x.para === a.para)) l.push(a);
  }
  return [...g.values()].filter((x) => x.anuncios.length);
}

/** Lista de achados (abertos) → propostas no formato único. */
function propostas(findings = []) { return (findings || []).filter((f) => !f.resolved_at).map(propostaDe).filter(Boolean); }

module.exports = { detalhesReenvio, autoFixPlan, autoFixMessage, podeReenviar, podeBaixarSemLigacao, propostas, propostaDe, ACAO_REENVIAR, AGENT_NAME, PAGE, TYPES, CANAIS, SERIAL_CATEGORY_IDS, isSerial, stockNumbers, auditListings, auditQueues, summarize,
  firstMessage, newsMessage, dailyMessage, listingRef, proposta, ms };
