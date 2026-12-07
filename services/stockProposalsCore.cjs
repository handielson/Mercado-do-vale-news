'use strict';
// stock-proposals-v1 (02/12/2026): formato único das propostas de correção de estoque (Estela do Estoque e Miguel do Mercado)
// e a LISTA FECHADA de ações que podem ser aplicadas depois da aprovação do dono no painel do servidor de casa.
// Funções puras (sem banco). Formato e regras: docs/propostas-estoque.md.
const crypto = require('node:crypto');
const { linhas } = require('./agentText.cjs'); // texto-curto-v1

const FORMATO = 1;
const AGENTES = { estela: 'Estela do Estoque', miguel: 'Miguel do Mercado' };
const EMOJI = { estela: '📦', miguel: '🔎' }; // mesmos cabeçalhos de marketplaceSalesGroup.cjs (agentes-identificados-v1): não duplica
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (statusCode, message) => { throw Object.assign(new Error(message), { statusCode }); };
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const ref8 = (id) => String(id || '').slice(0, 8).toUpperCase();
const int = (v) => (Number.isSafeInteger(Number(v)) ? Number(v) : NaN);
const uuid = (v, nome) => { const s = String(v || '').trim(); if (!UUID.test(s)) fail(400, `${nome} inválido.`); return s; };
const blingId = (v) => { const s = String(v ?? '').trim(); if (!/^\d{3,20}$/.test(s)) fail(400, 'bling_id inválido.'); return s; };

/** Observação exata do lançamento corretivo no Bling (pedido do dono). */
const observacaoSaida = (saleId) => `Venda #${ref8(saleId)} — PDV Mercado do Vale (lançamento corretivo)`;

// ── Lista FECHADA de ações. Cada uma: quem pode propor, se mexe em dinheiro, como desfazer, risco e a validação dos parâmetros.
const ACOES = {
  encerrar_revisao_venda: {
    agentes: ['estela'], dinheiro: false, titulo: 'Encerrar a venda em revisão com a evidência do Bling',
    desfazer: { possivel: false, como: 'Não desfaz sozinho: a conferência fica registrada no log da venda (stock_reconciliations).' },
    risco: { nivel: 'baixo', texto: 'Só fecha a revisão; não mexe em estoque nem no Bling.' },
    validar(p) {
      const sale_id = uuid(p.sale_id, 'sale_id');
      const ev = Array.isArray(p.evidencias) ? p.evidencias : [];
      if (!ev.length || ev.length > 50) fail(400, 'Evidência do Bling obrigatória.');
      const evidencias = ev.map((e) => {
        const q = int(e.quantity);
        if (!(q > 0)) fail(400, 'Quantidade da evidência inválida.');
        const note = clean(e.note, 1000);
        if (note.length < 20) fail(400, 'Evidência sem descrição.');
        if (String(e.reference || '').toUpperCase() !== ref8(sale_id)) fail(400, 'Evidência de outra venda.');
        return { product_id: uuid(e.product_id, 'product_id'), source: 'bling', quantity: q, reference: ref8(sale_id), note };
      });
      return { sale_id, evidencias };
    },
  },
  lancar_saida_bling: {
    agentes: ['estela'], dinheiro: false, titulo: 'Lançar no Bling a saída do acessório vendido no PDV',
    desfazer: { possivel: true, como: 'Lançar no Bling uma ENTRADA (E) da mesma quantidade no mesmo produto.' },
    risco: { nivel: 'medio', texto: 'Tira estoque no Bling; o saldo local segue o Bling sozinho. Antes confere de novo os avisos do Bling.' },
    validar(p) {
      const sale_id = uuid(p.sale_id, 'sale_id');
      const quantidade = int(p.quantidade);
      if (!(quantidade > 0 && quantidade <= 50)) fail(400, 'Quantidade inválida.');
      return { sale_id, product_id: uuid(p.product_id, 'product_id'), bling_id: blingId(p.bling_id), quantidade, observacao: observacaoSaida(sale_id) };
    },
  },
  cancelar_venda_duplicada: {
    agentes: ['estela'], dinheiro: true, titulo: 'Cancelar a venda duplicada (sem devolver aparelho que continua vendido)',
    desfazer: { possivel: false, como: 'Não desfaz sozinho: venda cancelada não volta a paga.' },
    risco: { nivel: 'alto', texto: 'Cancela a venda: lança o estorno no caixa aberto, devolve ao estoque o que ela tirou e manda a entrada ao Bling.' },
    validar(p) {
      const cancelar = uuid(p.cancelar, 'cancelar');
      const manter = uuid(p.manter, 'manter');
      if (cancelar === manter) fail(400, 'A venda que fica não pode ser a cancelada.');
      return { cancelar, manter };
    },
  },
  ajustar_bling_celular: {
    agentes: ['estela'], dinheiro: false, titulo: 'Ajustar o saldo do celular no Bling para igualar o MdV',
    desfazer: { possivel: true, como: 'Fazer um balanço no Bling com o número antigo (está na prova).' },
    risco: { nivel: 'baixo', texto: 'Balanço (valor exato) pela sincronização de celulares; repetir não muda nada. Em simulação, nada vai ao Bling.' },
    validar(p) {
      const de = int(p.de), para = int(p.para);
      if (!(de >= 0) || !(para >= 0)) fail(400, 'Saldo inválido.');
      return { product_id: uuid(p.product_id, 'product_id'), bling_id: blingId(p.bling_id), de, para };
    },
  },
  reenviar_estoque_anuncio: {
    agentes: ['miguel'], dinheiro: false, titulo: 'Reenviar o estoque do anúncio pelo envio normal',
    desfazer: { possivel: false, como: 'Não há volta automática: o número antigo do anúncio fica na prova.' },
    risco: { nivel: 'baixo', texto: 'Grava no anúncio o mesmo número que o envio automático calcula.' },
    validar(p) {
      const ids = Array.isArray(p.product_ids) ? p.product_ids : (p.product_id ? [p.product_id] : []);
      if (!ids.length || ids.length > 20) fail(400, 'Informe de 1 a 20 produtos.');
      return { product_ids: [...new Set(ids.map((x) => uuid(x, 'product_id')))] };
    },
  },
  // cancel-after-print-v1 (07/12/2026): pedido de marketplace cancelado depois da etiqueta impressa e o estoque não voltou sozinho.
  devolver_estoque_cancelamento: {
    agentes: ['estela'], dinheiro: false, titulo: 'Devolver ao estoque os itens do pedido de marketplace cancelado (pacote não enviado)',
    desfazer: { possivel: true, como: 'Acessório: lançar no Bling uma SAÍDA (S) da mesma quantidade. Celular: marcar o aparelho como vendido de novo na tela de Aparelhos.' },
    risco: { nivel: 'medio', texto: 'Põe de volta no estoque: entrada no Bling (acessório) ou aparelho disponível no MdV (celular). Antes confere se já voltou sozinho.' },
    validar(p) {
      const canal = String(p.canal || '');
      if (!['mercado_livre', 'shopee', 'tiktok'].includes(canal)) fail(400, 'Canal inválido.');
      const pedido = String(p.pedido || '').trim();
      if (!/^[\w-]{3,60}$/.test(pedido)) fail(400, 'Pedido inválido.');
      const conexao = clean(p.conexao, 64);
      const itens = Array.isArray(p.itens) ? p.itens : [];
      if (!itens.length || itens.length > 20) fail(400, 'Informe de 1 a 20 itens.');
      return { canal, conexao, pedido, itens: itens.map((i) => {
        const quantidade = int(i.quantidade);
        if (!(quantidade > 0 && quantidade <= 50)) fail(400, 'Quantidade inválida.');
        const item = { product_id: uuid(i.product_id, 'product_id'), quantidade };
        if (i.unit_id) { if (quantidade !== 1) fail(400, 'Aparelho: quantidade 1.'); item.unit_id = uuid(i.unit_id, 'unit_id'); }
        else item.bling_id = blingId(i.bling_id);
        return item;
      }) };
    },
  },
  baixa_aparelho: {
    agentes: ['estela'], dinheiro: false, titulo: 'Baixa administrativa do aparelho (só no MdV)',
    desfazer: { possivel: false, como: 'Não desfaz sozinho: voltar o aparelho para disponível pela tela de Aparelhos.' },
    risco: { nivel: 'medio', texto: 'O aparelho sai do estoque do MdV; a sincronização de celulares espelha no Bling.' },
    validar(p) {
      const kind = clean(p.kind, 20);
      if (!['avaria', 'uso_loja', 'brinde', 'perda', 'outro'].includes(kind)) fail(400, 'Tipo de baixa inválido.');
      const reason = clean(p.reason, 300);
      if (reason.length < 3) fail(400, 'Motivo obrigatório.');
      return { product_id: uuid(p.product_id, 'product_id'), unit_id: uuid(p.unit_id, 'unit_id'), kind, reason };
    },
  },
};

function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
const sha = (t) => crypto.createHash('sha1').update(String(t)).digest('hex');
/** Hash da ação + parâmetros: muda quando muda o que vai ser feito. Sem ação = hash do aviso. */
function assinatura(p) { return sha(canonical(p.acao ? { t: p.acao.tipo, p: p.acao.parametros } : { aviso: p.aviso || p.resumo || '' })).slice(0, 16); }

/** Valida uma ação contra a lista fechada. Devolve a ação limpa ou { erro }. */
function validarAcao(agente, acao) {
  if (!acao || typeof acao !== 'object') return { erro: 'sem ação' };
  const tipo = String(acao.tipo || '');
  const def = Object.prototype.hasOwnProperty.call(ACOES, tipo) ? ACOES[tipo] : null;
  if (!def) return { erro: `ação fora da lista: ${tipo || '?'}` };
  if (!def.agentes.includes(agente)) return { erro: `ação ${tipo} não é do agente ${agente}` };
  try { return { acao: { tipo, texto: clean(acao.texto || def.titulo, 300), parametros: def.validar(acao.parametros || {}) }, def }; }
  catch (e) { return { erro: e.message }; }
}

/** Qualquer proposta (formato único ou o formato inicial do Miguel) → formato único validado. */
function normalizar(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const agente = String(raw.agente || '').toLowerCase();
  if (!AGENTES[agente]) return null;
  const id = clean(raw.id, 120);
  if (!new RegExp(`^${agente}:[\\w.-]{6,100}$`).test(id)) return null;
  const v = raw.acao ? validarAcao(agente, raw.acao) : { erro: 'sem ação' };
  const def = v.def || null;
  const avisoBase = clean(raw.aviso || (raw.acao && v.erro ? raw.acao.texto : '') || '', 400);
  const riscoRaw = raw.risco;
  const p = {
    formato: FORMATO, id, agente, agente_nome: AGENTES[agente],
    tipo: clean(raw.tipo, 60), severidade: ['erro', 'atencao', 'conferir'].includes(raw.severidade) ? raw.severidade : 'conferir',
    produto: raw.produto && raw.produto.id ? { id: String(raw.produto.id), sku: raw.produto.sku || null, nome: raw.produto.nome || null } : null,
    anuncio: raw.anuncio || undefined,
    resumo: clean(raw.resumo, 500) || 'Sem resumo.',
    prova: raw.prova && typeof raw.prova === 'object' ? raw.prova : {},
    acao: v.acao || null,
    aviso: v.acao ? null : (avisoBase || (v.erro && v.erro !== 'sem ação' ? `Sem botão (${v.erro}).` : 'Só aviso: corrigir à mão.')),
    desfazer: v.acao ? def.desfazer : { possivel: false, como: 'Sem ação automática.' },
    risco: v.acao ? { nivel: def.risco.nivel, texto: (typeof riscoRaw === 'string' && riscoRaw) ? clean(riscoRaw, 300) : (riscoRaw?.texto ? clean(riscoRaw.texto, 300) : def.risco.texto) } : null,
    dinheiro: !!(v.acao && def.dinheiro),
    confirmar_com: v.acao && def.dinheiro ? `#${ref8(v.acao.parametros.cancelar || v.acao.parametros.sale_id || id.split(':')[1])}` : null,
    desde: raw.desde || null,
  };
  if (p.anuncio === undefined) delete p.anuncio;
  p.assinatura = assinatura(p);
  return p;
}

/**
 * Achado da Estela (stock_audit_findings) → proposta no formato único.
 * extra.evidencias: evidência do Bling já conferida (para venda em revisão), ou extra.semEvidencia: motivo.
 */
function deEstela(f, extra = {}) {
  if (!f || !f.type || !f.id) return null;
  const pr = f.proposta || {};
  let acao = null;
  let aviso = pr.texto || null;
  if (f.type === 'venda_sem_saida_bling' && f.sale_id && f.product_id && f.prova?.bling_id) {
    const falta = Number(f.prova.vendido) - Number(f.prova.saida_no_bling || 0);
    if (falta > 0) acao = { tipo: 'lancar_saida_bling', texto: `Lançar no Bling a saída de ${falta}x ${f.sku || f.produto || 'produto'} da venda #${ref8(f.sale_id)}`,
      parametros: { sale_id: f.sale_id, product_id: f.product_id, bling_id: f.prova.bling_id, quantidade: falta } };
  } else if (f.type === 'venda_em_revisao' && f.sale_id) {
    if (Array.isArray(extra.evidencias) && extra.evidencias.length) {
      acao = { tipo: 'encerrar_revisao_venda', texto: `Fechar a revisão da venda #${ref8(f.sale_id)} com a saída confirmada no Bling`,
        parametros: { sale_id: f.sale_id, evidencias: extra.evidencias } };
    } else aviso = `${extra.semEvidencia || 'Sem evidência do Bling para todos os itens.'} Primeiro lançar a saída no Bling; depois a revisão fecha pela conferência.`;
  } else if (f.type === 'venda_duplicada' && pr.acao === 'cancelar_duplicada' && pr.cancelar && pr.manter && !Array.isArray(pr.cancelar)) {
    acao = { tipo: 'cancelar_venda_duplicada', texto: `Cancelar a venda #${ref8(pr.cancelar)} (repete a #${ref8(pr.manter)}) sem devolver aparelho que continua vendido`,
      parametros: { cancelar: pr.cancelar, manter: pr.manter } };
  } else if (f.type === 'celular_bling_diferente' && pr.acao === 'ajustar_bling_celular' && f.product_id) {
    acao = { tipo: 'ajustar_bling_celular', texto: `Ajustar o Bling de ${pr.de} para ${pr.para} pela sincronização de celulares`,
      parametros: { product_id: f.product_id, bling_id: pr.bling_id, de: pr.de, para: pr.para } };
  } else if (pr.acao === 'baixa_aparelho' && f.unit_id && f.product_id) {
    acao = { tipo: 'baixa_aparelho', texto: pr.texto || 'Baixa administrativa do aparelho',
      parametros: { product_id: f.product_id, unit_id: f.unit_id, kind: pr.kind || 'perda', reason: pr.reason || pr.texto || 'Não achado na contagem' } };
  }
  return normalizar({
    id: `estela:${f.id}`, agente: 'estela', tipo: f.type, severidade: f.severidade,
    produto: f.product_id ? { id: f.product_id, sku: f.sku || null, nome: f.produto || null } : null,
    resumo: `${f.titulo || f.type}: ${f.diz || ''}`, prova: f.prova || {}, acao, aviso: acao ? null : aviso, desde: f.first_seen || f.quando || null,
  });
}

/** Aprovação registrada: quem aprovou (admin do painel) e quando (no máximo 15 min atrás). */
function validarAprovacao(body = {}, now = Date.now()) {
  const a = body.aprovacao || {};
  const nome = clean(a.admin?.nome, 120);
  if (nome.length < 2) fail(403, 'Sem aprovação registrada: falta quem aprovou.');
  const t = Date.parse(String(a.aprovado_em || ''));
  if (!Number.isFinite(t)) fail(403, 'Sem aprovação registrada: falta quando aprovou.');
  if (t > now + 2 * 60e3 || now - t > 15 * 60e3) fail(403, 'Aprovação vencida: aprove de novo no painel.');
  return { admin: { nome, id: clean(a.admin?.id, 80) || null, origem: clean(a.origem || 'painel', 40) }, aprovado_em: new Date(t).toISOString() };
}

const ORDEM_SEV = { erro: 0, atencao: 1, conferir: 2 };
function ordenar(lista) {
  return [...lista].sort((a, b) => (ORDEM_SEV[a.severidade] ?? 3) - (ORDEM_SEV[b.severidade] ?? 3)
    || String(b.desde || '').localeCompare(String(a.desde || '')) || a.id.localeCompare(b.id));
}

function mensagemResultado(p, { ok, resultado, erro, aprovacao, repetida = false }) {
  const quem = AGENTES[p.agente] || p.agente;
  const hora = new Date(aprovacao?.aprovado_em || Date.now()).toLocaleString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  // Identificação primeiro (pedido do dono: todo agente se identifica no grupo).
  // avisos-organizados-v1 (05/12/2026): cabeçalho; linha em branco; o que era / o que foi feito; quem aprovou e o resultado.
  const lines = [`${EMOJI[p.agente] || '🤖'} *${quem}*`, '', ok ? '✅ Correção aplicada' : '❌ Correção falhou', ...linhas('📝 ', p.resumo), ...linhas('🛠️ ', p.acao?.texto || p.acao?.tipo || '—'),
    '', `👤 Aprovada por ${aprovacao?.admin?.nome || '?'} (${hora})`];
  if (ok) lines.push(...linhas('📦 Resultado: ', `${clean(resultado, 400) || 'feito'}${repetida ? ' (já estava aplicada)' : ''}`));
  else lines.push(...linhas('⚠️ Motivo: ', clean(erro, 400)), '', 'Nada foi repetido.', 'Veja no painel do servidor (aba Aprovar).');
  return lines.join('\n');
}

module.exports = { FORMATO, AGENTES, ACOES, normalizar, deEstela, validarAcao, validarAprovacao, assinatura, canonical, ordenar, mensagemResultado, observacaoSaida, ref8 };
