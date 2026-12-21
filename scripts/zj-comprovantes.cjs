'use strict';
// zj-comprovantes-v1 (01/12/2026): impressora COMPLEMENTAR do CCE (ZJ-9200). Imprime uma via extra de cada venda
// (PDV, site, marketplaces) e de cada abertura/fechamento de caixa, com o divisor entre uma e outra.
// - Lê GET /print/receipt-feed na API (só leitura, token de aparelho da central de impressão).
// - O que sai e em que papel: itens "copia" de ~/impressoras/config.json (página de impressoras do painel).
// - Não mexe em nada que já roda: Comprovante do Lenovo, PDV e agente de etiquetas continuam iguais.
// - Na primeira vez só marca o ponto de partida (não despeja o histórico). Não repete (refs impressos, 4 dias)
//   e não perde: se a impressão falhar, o cursor não passa daquele evento e tenta de novo.
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIVISOR = '----------------------------';
const TZ = 'America/Recife';
const FORMA = { money: 'Dinheiro', dinheiro: 'Dinheiro', credit: 'Crédito', debit: 'Débito', pix: 'Pix', a_prazo: 'A prazo', online: 'Online' };
const CANAL = { shopee: 'Shopee', mercado_livre: 'Mercado Livre', tiktok: 'TikTok Shop' };
const MOV = { opening_float: 'Fundo de troco', sangria: 'Sangria', suprimento: 'Suprimento', deposito: 'Depósito', retirada: 'Retirada', ajuste: 'Ajuste' };
const FEEDS_VENDA = ['pdv', 'site', 'marketplace', 'caixa']; // o mesmo de impressao-config.cjs
const SOBREPOR_MS = 10 * 60e3; // pede de novo os últimos 10 min (venda que chega atrasada no banco); os refs evitam repetir

const brl = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' ');
const quando = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const forma = (f) => FORMA[String(f || '').toLowerCase()] || String(f || '—');

/** Evento do feed → linhas da via: { tipo: 'titulo'|'sub'|'texto'|'par'|'total'|'sep'|'divisor', esq, dir } */
function linhasDe(e, { loja = 'MERCADO DO VALE' } = {}) {
  const L = [];
  const par = (esq, dir) => L.push({ tipo: 'par', esq, dir });
  const texto = (t) => t && L.push({ tipo: 'texto', esq: String(t) });
  L.push({ tipo: 'titulo', esq: loja });
  if (e.tipo === 'caixa') {
    L.push({ tipo: 'sub', esq: e.evento === 'abertura' ? 'ABERTURA DE CAIXA' : 'FECHAMENTO DE CAIXA' });
    texto(`${e.caixa ? `Caixa nº ${e.caixa} · ` : ''}${quando(e.at)}`);
    texto(e.operador && `Operador: ${e.operador}`);
    L.push({ tipo: 'sep' });
    if (e.evento === 'abertura') {
      par('Fundo de troco', brl(e.fundo));
      for (const [k, v] of Object.entries(e.contagemAbertura || {})) if (Number(v)) par(`  ${k}`, `${v}x`);
      texto(e.obsAbertura && `Obs.: ${e.obsAbertura}`);
    } else {
      texto(e.abertoEm && `Aberto em ${quando(e.abertoEm)}`);
      texto(e.fechadoPor && `Fechado por ${e.fechadoPor}`);
      const r = e.resumo || {};
      if (r.vendas != null) par(`Vendas (${r.vendas})`, brl(r.totalVendas));
      const porForma = e.porForma || r.porForma || {};
      if (Object.keys(porForma).length) { L.push({ tipo: 'sep' }); texto('Por forma de pagamento:'); for (const [k, v] of Object.entries(porForma)) par(`  ${forma(k)}`, brl(v)); }
      if (r.estornos) par('Estornos', String(r.estornos));
      const movs = (r.movimentos || []).filter((m) => m.tipo !== 'opening_float');
      if (movs.length) { L.push({ tipo: 'sep' }); for (const m of movs) par(`${MOV[m.tipo] || m.tipo}${m.descricao ? ` (${m.descricao})` : ''}`, `${m.direcao === 'out' ? '-' : '+'}${brl(m.valor)}`); }
      L.push({ tipo: 'sep' });
      par('Fundo de troco', brl(e.fundo));
      par('Esperado em dinheiro', brl(e.esperado));
      par('Contado', brl(e.contado));
      L.push({ tipo: 'total', esq: 'Diferença', dir: `${e.diferenca > 0 ? '+' : ''}${brl(e.diferenca)}` });
      texto(e.justificativa && `Justificativa: ${e.justificativa}`);
    }
  } else {
    const titulo = e.tipo === 'pdv' ? `VENDA PDV${e.caixa ? ` · CAIXA ${e.caixa}` : ''}` : e.tipo === 'site' ? 'VENDA SITE'
      : `VENDA ${(CANAL[e.canal] || e.canal || 'MARKETPLACE').toUpperCase()}${e.canal === 'shopee' && e.conexao && e.conexao !== 'primary' ? ' G' : ''}`;
    L.push({ tipo: 'sub', esq: titulo });
    texto(quando(e.tipo === 'marketplace' ? (e.criadoEm || e.at) : (e.criadoEm || e.at)));
    if (e.tipo === 'marketplace') texto(`Pedido: ${e.pedido}`);
    else if (e.id) texto(`Nº ${String(e.id).slice(0, 8).toUpperCase()}`);
    texto(e.cliente && `Cliente: ${e.cliente}${e.cidade ? ` (${e.cidade})` : ''}`);
    texto(e.vendedor && `Vendedor: ${e.vendedor}`);
    L.push({ tipo: 'sep' });
    for (const i of e.itens || []) {
      texto(`${i.qtd}x ${i.nome || 'Produto'}${i.variacao ? ` (${i.variacao})` : ''}${i.cor ? ` (${i.cor})` : ''}`);
      const det = [i.sku && `SKU ${i.sku}`, i.imei && `IMEI ${i.imei}`, i.garantiaMeses && `Garantia ${i.garantiaMeses}m`].filter(Boolean).join(' · ');
      if (det) L.push({ tipo: 'texto', esq: `  ${det}`, pequeno: true });
      // zj-local-v1: mesmo quadro da Comprovante (local com peças em cada local + estoque total) para separar o pedido
      if (i.local !== undefined) {
        const total = Number.isFinite(i.estoqueTotal) ? `Estoque total: ${Math.max(0, Math.round(i.estoqueTotal))} un.${Math.round(i.estoqueTotal) <= 0 ? ' · ÚLTIMA PEÇA' : ''}` : '';
        L.push({ tipo: 'quadro', esq: `LOCAL: ${i.local || 'Não cadastrado'}`, dir: total });
      }
      par(i.qtd > 1 && i.unitario ? `  ${i.qtd} x ${brl(i.unitario)}` : '', brl(i.total));
      if (i.desconto) par('  desconto', `-${brl(i.desconto * (i.qtd || 1))}`);
    }
    L.push({ tipo: 'sep' });
    if (e.subtotal && e.subtotal !== e.total) par('Subtotal', brl(e.subtotal));
    if (e.desconto) par('Desconto', `-${brl(e.desconto)}`);
    if (e.entrega) par('Entrega', brl(e.entrega));
    L.push({ tipo: 'total', esq: 'TOTAL', dir: brl(e.total) });
    for (const p of e.pagamentos || []) {
      par(`${forma(p.forma)}${p.parcelas > 1 ? ` ${p.parcelas}x` : ''}`, brl(p.recebido || p.valor));
      if (p.troco) par('  Troco', brl(p.troco));
      if (p.vencimento) texto(`  Vence em ${p.vencimento.split('-').reverse().join('/')}`);
    }
    if (e.postarAte) texto(`Postar até ${quando(e.postarAte)}`);
    texto(e.observacao && `Obs.: ${e.observacao}`);
  }
  L.push({ tipo: 'texto', esq: 'Via de controle · não é documento fiscal', pequeno: true, centro: true });
  L.push({ tipo: 'divisor', esq: DIVISOR });
  return L;
}

/** Linhas → PDF (pdfkit, fonte com acento). Largura = área útil do papel; altura = do conteúdo. */
function desenharPdf(linhas, larguraMm, arquivo, { PDFDocument = require('pdfkit') } = {}) {
  const mm = 72 / 25.4;
  const W = larguraMm * mm;
  const fonte = ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'];
  const tem = fonte.every((f) => fs.existsSync(f));
  const [normal, negrito] = tem ? fonte : ['Helvetica', 'Helvetica-Bold'];
  const pt = Math.max(7, Math.min(10, W / 19)); // 48 mm ≈ 7,1 pt
  const desenhar = (doc) => {
    let y = 2;
    const larg = W - 4;
    for (const l of linhas) {
      const tam = l.tipo === 'titulo' ? pt + 3 : l.tipo === 'sub' ? pt + 1 : l.tipo === 'total' ? pt + 1.5 : l.pequeno ? pt - 1 : pt;
      const fnt = ['titulo', 'sub', 'total'].includes(l.tipo) ? negrito : normal;
      doc.font(fnt).fontSize(tam);
      if (l.tipo === 'quadro') {
        doc.font(negrito).fontSize(pt);
        const h1 = doc.heightOfString(l.esq, { width: larg - 6 });
        doc.font(normal).fontSize(pt - 1);
        const h2 = l.dir ? doc.heightOfString(l.dir, { width: larg - 6 }) : 0;
        doc.rect(2, y, larg, h1 + h2 + 5).lineWidth(1).stroke();
        doc.font(negrito).fontSize(pt).text(l.esq, 5, y + 2, { width: larg - 6 });
        if (l.dir) doc.font(normal).fontSize(pt - 1).text(l.dir, 5, y + 2 + h1, { width: larg - 6 });
        y += h1 + h2 + 8; continue;
      }
      if (l.tipo === 'sep') { doc.moveTo(2, y + 2).lineTo(W - 2, y + 2).lineWidth(0.6).dash(2, { space: 1.5 }).stroke().undash(); y += 5; continue; }
      if (l.tipo === 'par' || l.tipo === 'total') {
        const dir = String(l.dir || '');
        const wDir = doc.widthOfString(dir);
        const hEsq = l.esq ? doc.heightOfString(l.esq, { width: larg - wDir - 4 }) : tam;
        if (l.esq) doc.text(l.esq, 2, y, { width: larg - wDir - 4 });
        doc.text(dir, 2, y + Math.max(0, hEsq - doc.currentLineHeight()), { width: larg, align: 'right' });
        y += Math.max(hEsq, doc.currentLineHeight()) + 1;
        continue;
      }
      const centro = l.centro || ['titulo', 'sub', 'divisor'].includes(l.tipo);
      const h = doc.heightOfString(l.esq || ' ', { width: larg, align: centro ? 'center' : 'left' });
      doc.text(l.esq || ' ', 2, y, { width: larg, align: centro ? 'center' : 'left' });
      y += h + (l.tipo === 'titulo' ? 2 : 1);
    }
    return y + 2;
  };
  // 1ª passada mede a altura; a 2ª desenha na página do tamanho certo
  const medida = new PDFDocument({ size: [W, 20000], margin: 0, autoFirstPage: true });
  if (tem) { medida.registerFont(normal, normal); medida.registerFont(negrito, negrito); }
  const H = desenhar(medida);
  medida.end();
  const doc = new PDFDocument({ size: [W, Math.ceil(H)], margin: 0 });
  if (tem) { doc.registerFont(normal, normal); doc.registerFont(negrito, negrito); }
  return new Promise((ok, falha) => {
    const out = fs.createWriteStream(arquivo);
    out.on('finish', () => ok(arquivo)); out.on('error', falha);
    doc.pipe(out); desenhar(doc); doc.end();
  });
}

/**
 * comprovante-conferencia-v2 (dono, 04/12/2026): a via de VENDA DE MARKETPLACE sai no mesmo modelo de conferência
 * da Comprovante (scripts/comprovante-conferencia.cjs): letras >= 10 pt, quadro LOCAL, QR grande do produto
 * embaixo (módulos inteiros de 203 dpi) e "Embalado por" + data/hora. PDV, site e caixa continuam em linhasDe().
 * Papel contínuo (bobina 58/80): um pedaço só, altura do conteúdo. Etiqueta (100x100, 100x150...): páginas do tamanho dela.
 */
const DPI_ZJ = 203;
function formatoConferenciaZj(papel = {}) {
  const largura = Number(papel.largura) || 58;
  const util = Math.min(Number(papel.areaUtil) || largura, largura);
  const continuo = (papel.tipo || 'continuo') === 'continuo' && !(Number(papel.altura) > 0);
  // largura e altura em pontos inteiros da cabeça (o tspl-label não precisa reduzir nada: QR com o tamanho real)
  const emPontos = (mm) => (Math.floor(mm * DPI_ZJ / 25.4) * 25.4) / DPI_ZJ;
  return {
    widthMm: emPontos(util),
    heightMm: continuo ? 0 : emPontos(Number(papel.altura)),
    marginXMm: continuo ? 1.5 : 4,
    marginYMm: continuo ? 2 : 4,
    heightRound: 'dot',
    showTracking: false,
    showShipping: false,
    divisor: continuo, // na bobina separa uma via da outra; etiqueta já sai separada
  };
}

function dadosConferenciaZj(e) {
  const nomeCanal = e.canal === 'shopee' ? `SHOPEE ${e.conexao && e.conexao !== 'primary' ? 'G' : 'M'}`
    : String(CANAL[e.canal] || e.canal || 'MARKETPLACE').toUpperCase();
  // codigo-separacao-v1: o mesmo código da etiqueta e da Comprovante. Shopee: sai do próprio pedido (já dá para
  // calcular); ML e TikTok: só depois que a etiqueta for impressa (o código vem do envio/rastreio) — antes disso fica sem.
  const canalCodigo = e.canal === 'shopee' ? (e.conexao && e.conexao !== 'primary' ? 'shopee-g' : 'shopee-m')
    : e.canal === 'mercado_livre' ? 'mercado-livre' : e.canal === 'tiktok' ? 'tiktok' : '';
  let separationCode = '';
  try {
    separationCode = canalCodigo ? require('./codigo-separacao.cjs').codigoSeparacao({ canal: canalCodigo, pedido: e.pedido,
      base: canalCodigo.startsWith('shopee') ? e.pedido : '' }) : '';
  } catch { separationCode = ''; }
  return {
    marketplaceName: nomeCanal,
    separationCode,
    orderSn: e.pedido,
    buyerName: [e.cliente, e.cidade && `(${e.cidade})`].filter(Boolean).join(' '),
    note: e.observacao || '',
    items: (e.itens || []).map((i) => ({
      name: i.nome || 'Produto',
      sku: i.sku || '',
      modelName: [i.variacao, i.cor].filter(Boolean).join(' / '),
      quantity: i.qtd || 1,
      stockLocation: i.local === undefined ? 'Nao consultado' : (i.local || 'Nao cadastrado'),
      stockTotal: Number.isFinite(i.estoqueTotal) ? i.estoqueTotal : null,
      productUrl: i.productUrl || '',
    })),
  };
}

function extrasConferenciaZj(e) {
  return [
    `Data: ${quando(e.criadoEm || e.at)}`,
    `Total: ${brl(e.total)}`,
    e.postarAte && `Postar ate: ${quando(e.postarAte)}`,
  ].filter(Boolean);
}

/** Via da venda de marketplace na ZJ: PDF no modelo de conferência, na largura (e altura, se etiqueta) do papel. */
async function desenharConferenciaZj(evento, papel, arquivo) {
  const { createConferenciaPdf } = require('./comprovante-conferencia.cjs');
  const buffer = await createConferenciaPdf(dadosConferenciaZj(evento), {
    ...formatoConferenciaZj(papel),
    extraLines: extrasConferenciaZj(evento),
    footerLines: formatoConferenciaZj(papel).heightMm ? [] : ['Via de controle - nao e documento fiscal'],
  });
  fs.writeFileSync(arquivo, buffer);
  return { arquivo, qr: buffer.qr, paper: buffer.paper };
}

/** zj-local-v1: acrescenta o local (com peças por local) e o estoque total em cada item de marketplace/site.
 * Mesma ação que a Comprovante usa: POST /api/shopee-actions get_stock_locations (só leitura). Falhou: "indisponível agora". */
async function locaisDoEstoque(evento, { vpsUrl, chave, fetchImpl = globalThis.fetch, log = console }) {
  if (!['marketplace', 'site'].includes(evento.tipo)) return evento;
  const skus = [...new Set((evento.itens || []).map((i) => String(i.sku || '').trim()).filter(Boolean))];
  let mapa = null;
  if (skus.length && vpsUrl && chave) {
    try {
      const res = await fetchImpl(`${vpsUrl}/api/shopee-actions`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-sync-key': chave },
        body: JSON.stringify({ action: 'get_stock_locations', payload: { skus, connection_id: 'primary' } }), signal: AbortSignal.timeout(30000) });
      if (res.ok) { const j = await res.json(); mapa = require('./receipt-stock-location.cjs').receiptStockMap(j?.items || j?.data?.items); }
      else log.warn(`[ZJ] locais do estoque: API respondeu ${res.status}`);
    } catch (e) { log.warn('[ZJ] locais do estoque:', e.message); }
  }
  return { ...evento, itens: (evento.itens || []).map((i) => {
    if (!mapa) return { ...i, local: 'indisponível agora' };
    const info = mapa[String(i.sku || '').trim().toUpperCase()];
    return { ...i, local: info?.stockLocation || '', estoqueTotal: info?.stockTotal ?? null, productUrl: info?.productUrl || '' };
  }) };
}

/** Estado: { cursor (ISO), impressos: { ref: ms } }. */
function lerEstado(arquivo) { try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return null; } }
function gravarEstado(arquivo, estado, agora = Date.now()) {
  for (const [ref, em] of Object.entries(estado.impressos || {})) if (agora - em > 4 * 24 * 3600e3) delete estado.impressos[ref];
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(estado));
  fs.renameSync(`${arquivo}.tmp`, arquivo);
}

/**
 * Uma rodada. Dependências injetáveis para teste:
 * buscar(sinceIso, feeds) → { agora, eventos }; imprimir(evento, copia) → Promise; config() → cfg (impressao-config)
 */
async function rodada({ estadoArq, buscar, imprimir, config, copiasLigadas, agora = () => Date.now(), log = console }) {
  const estado = lerEstado(estadoArq);
  if (!estado) { // primeira vez: só marca o ponto de partida
    gravarEstado(estadoArq, { cursor: new Date(agora()).toISOString(), inicio: new Date(agora()).toISOString(), impressos: {} }, agora());
    log.log('[ZJ] primeira vez: começando a partir de agora (sem imprimir o histórico).');
    return { impressos: 0, primeira: true };
  }
  const copias = copiasLigadas(config()).filter((c) => FEEDS_VENDA.includes(c.feed)); // zj-avisos-v1: avisos têm rodada própria
  if (!copias.length) { estado.cursor = new Date(agora()).toISOString(); gravarEstado(estadoArq, estado, agora()); return { impressos: 0 }; }
  const porFeed = Object.fromEntries(copias.map((c) => [c.feed, c]));
  const since = new Date(Date.parse(estado.cursor) - SOBREPOR_MS).toISOString();
  const r = await buscar(since, Object.keys(porFeed));
  let impressos = 0; let falhouEm = null;
  for (const e of r.eventos || []) {
    if (estado.impressos[e.ref]) continue;
    const copia = porFeed[e.tipo];
    if (!copia) continue;
    // venda de marketplace reaparece quando muda de status (enviada, entregue...): só vale a criada depois que o serviço começou
    if (e.tipo === 'marketplace' && e.criadoEm && estado.inicio && Date.parse(e.criadoEm) < Date.parse(estado.inicio) - SOBREPOR_MS) { estado.impressos[e.ref] = agora(); continue; }
    try {
      await imprimir(e, copia);
      estado.impressos[e.ref] = agora(); impressos += 1;
      gravarEstado(estadoArq, estado, agora());
      log.log(`[ZJ] via extra impressa: ${e.ref}`);
    } catch (err) {
      log.warn(`[ZJ] não imprimiu ${e.ref}: ${err.message}`);
      falhouEm = falhouEm || e.at;
    }
  }
  // não passa do que falhou (tenta de novo na próxima rodada); senão vai até o "agora" do servidor
  estado.cursor = falhouEm && Date.parse(falhouEm) < Date.parse(r.agora) ? new Date(Date.parse(falhouEm) - 1000).toISOString() : r.agora;
  gravarEstado(estadoArq, estado, agora());
  return { impressos, falhou: !!falhouEm };
}

/**
 * cancel-after-print-v1 (07/12/2026): via complementar do aviso "CANCELADO — NÃO ENVIAR" na ZJ, no mesmo modelo da
 * Comprovante (aviso-cancelamento.cjs) e com as regras da ZJ (driver: trabalhos <= 24 KB, do último para o primeiro, fila zj-pendente).
 * Sai se o item "aviso-cancelamento" estiver ligado (zj-avisos-v1, 20/12/2026: antes dependia da via de venda de
 * marketplace, que o dono desligou); uma vez por pedido (estado.impressos "cancelamento:<ref>").
 * buscarCancelamentos() → { avisos }; imprimir(aviso, copia); ack({ ref, impressora: 'zj' }) (melhor esforço).
 */
async function rodadaCancelamentos({ estadoArq, buscarCancelamentos, imprimir, config, copiasLigadas, ack = async () => {}, agora = () => Date.now(), log = console }) {
  const estado = lerEstado(estadoArq);
  if (!estado) return { impressos: 0 };
  const copia = copiasLigadas(config()).find((c) => c.feed === 'cancelamento');
  const { avisos = [] } = (await buscarCancelamentos()) || {};
  let impressos = 0;
  for (const a of avisos) {
    const chave = `cancelamento:${a.ref}`;
    if (estado.impressos[chave]) continue;
    if (!copia) { estado.impressos[chave] = agora(); continue; } // item desligado: não acumula para depois
    try {
      await imprimir(a, copia);
      estado.impressos[chave] = agora(); impressos += 1;
      gravarEstado(estadoArq, estado, agora());
      log.log(`[ZJ] aviso de cancelamento impresso: ${a.ref}`);
      await ack({ ref: a.ref, impressora: 'zj' }).catch(() => {});
    } catch (err) { log.warn(`[ZJ] não imprimiu o cancelamento ${a.ref}: ${err.message}`); }
  }
  gravarEstado(estadoArq, estado, agora());
  return { impressos };
}

/**
 * zj-avisos-v1 (20/12/2026, dono: "tem que trazer o erro para a gente corrigir"): via na ZJ do aviso "INTERVENÇÃO
 * NECESSÁRIA" da Shopee (erro na NF-e do Bling, preparar envio, etiqueta...). O shopee-auto-print (impressao-mdv) grava
 * cada aviso em ~/impressoras/zj-avisos/<ref>.json na hora em que manda o mesmo aviso para a Comprovante do Lenovo;
 * esta rodada imprime e apaga. Uma vez por aviso (estado.impressos "intervencao:<ref>"); item desligado = descarta.
 */
function linhasIntervencao(a, { loja = 'MERCADO DO VALE' } = {}) {
  const L = [];
  const texto = (t, extra = {}) => t && L.push({ tipo: 'texto', esq: String(t), ...extra });
  L.push({ tipo: 'titulo', esq: loja });
  L.push({ tipo: 'sub', esq: 'INTERVENÇÃO NECESSÁRIA' });
  L.push({ tipo: 'sub', esq: `${(CANAL[a.canal] || a.canal || 'SHOPEE').toUpperCase()}${a.canal === 'shopee' && a.conexao && a.conexao !== 'primary' ? ' G' : ''}` });
  texto(`Pedido: ${a.pedido || '-'}`);
  texto(a.etapa && `Etapa: ${a.etapa}`);
  texto(a.detectadoEm && `Detectado: ${quando(a.detectadoEm)}`);
  texto(a.cliente && `Cliente: ${a.cliente}`);
  L.push({ tipo: 'sep' });
  L.push({ tipo: 'quadro', esq: `ERRO: ${a.codigoErro || 'erro_nao_identificado'}`, dir: a.mensagem || 'O pedido precisa de verificação manual.' });
  L.push({ tipo: 'sub', esq: 'O QUE FAZER' });
  texto(a.instrucoes || 'Abra o pedido, corrija o problema informado e retome o fluxo.');
  if ((a.itens || []).length) {
    L.push({ tipo: 'sep' });
    texto('Itens da venda:');
    for (const i of a.itens) {
      texto(`${i.qtd || 1}x ${i.nome || 'Item'}`);
      const det = [i.sku && `SKU ${i.sku}`, i.local && `Local: ${i.local}`].filter(Boolean).join(' · ');
      texto(det && `  ${det}`, { pequeno: true });
    }
  }
  L.push({ tipo: 'sep' });
  L.push({ tipo: 'total', esq: 'NÃO DESPACHAR ATÉ CORRIGIR', dir: '' });
  texto('[  ] Corrigido por: ______________');
  L.push({ tipo: 'divisor', esq: DIVISOR });
  return L;
}

async function rodadaIntervencoes({ dir, estadoArq, imprimir, config, copiasLigadas, agora = () => Date.now(), log = console }) {
  if (!dir || !fs.existsSync(dir)) return { impressos: 0 };
  const estado = lerEstado(estadoArq);
  if (!estado) return { impressos: 0 };
  const copia = copiasLigadas(config()).find((c) => c.feed === 'intervencao');
  let impressos = 0;
  for (const nome of fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
    const arq = path.join(dir, nome);
    let a;
    try { a = JSON.parse(fs.readFileSync(arq, 'utf8')); } catch (err) { log.warn(`[ZJ] aviso ilegível ${nome}: ${err.message}`); fs.rmSync(arq, { force: true }); continue; }
    const chave = `intervencao:${a.ref || nome}`;
    if (estado.impressos[chave] || !copia) { if (!estado.impressos[chave]) estado.impressos[chave] = agora(); fs.rmSync(arq, { force: true }); continue; }
    try {
      await imprimir(a, copia);
      estado.impressos[chave] = agora(); impressos += 1;
      gravarEstado(estadoArq, estado, agora());
      fs.rmSync(arq, { force: true });
      log.log(`[ZJ] aviso de intervenção impresso: ${a.ref || nome}`);
    } catch (err) { log.warn(`[ZJ] não imprimiu a intervenção ${a.ref || nome}: ${err.message}`); } // fica o arquivo: tenta de novo
  }
  gravarEstado(estadoArq, estado, agora());
  return { impressos };
}

/** Aviso de cancelamento na ZJ: o mesmo PDF da Comprovante, na largura (área útil) do papel da ZJ. */
async function desenharCancelamentoZj(aviso, papel, arquivo, { locais = {} } = {}) {
  const av = require('./aviso-cancelamento.cjs');
  const formato = formatoConferenciaZj(papel);
  const buffer = await av.createAvisoCancelamentoPdf(av.dadosDoAviso(aviso, av.codigoDoAviso(aviso), locais),
    { ...formato, footerLines: formato.heightMm ? [] : ['Via de controle'] });
  fs.writeFileSync(arquivo, buffer);
  return { arquivo, paper: buffer.paper };
}

function criarServico({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const cfgMod = require('./impressao-config.cjs');
  const estadoArq = env.ZJ_ESTADO || path.join(os.homedir(), 'impressoras', 'zj-comprovantes.json');
  const api = String(env.MDV_PRINT_API_URL || '').replace(/\/+$/, '');
  const token = env.MDV_PRINT_DEVICE_TOKEN;
  if (!api || !token) throw new Error('faltou MDV_PRINT_API_URL / MDV_PRINT_DEVICE_TOKEN no .env.local');
  // Fila de pendentes própria: este serviço não mexe na fila da Comprovante do Lenovo (impressao_pendente), que é do
  // impressao-mdv (antes, a cada via, ele tentava mandar aqueles PDFs para um "Comprovante" do CUPS que não existe).
  const driver = require('./printer-driver.cjs').createPrinterDriver({
    env: { ...env, MDV_PRINT_PENDING_DIR: env.ZJ_PENDENTES || path.join(os.homedir(), 'impressoras', 'zj-pendente') },
  });
  const buscar = async (since, feeds) => {
    const url = `${api}/print/receipt-feed?since=${encodeURIComponent(since)}&tipos=${encodeURIComponent(feeds.join(','))}`;
    const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`feed respondeu ${res.status}`);
    return res.json();
  };
  // zj-local-v1: locais do estoque pela mesma ação que a Comprovante usa (POST /api/shopee-actions get_stock_locations, só leitura)
  const vpsUrl = String(env.VITE_VPS_URL || env.MDV_PRINT_API_URL || '').replace(/\/+$/, '');
  const chave = env.VITE_VPS_SYNC_KEY || env.VPS_SYNC_KEY || '';
  const comLocais = (evento) => locaisDoEstoque(evento, { vpsUrl, chave, fetchImpl });
  const imprimir = async (eventoFeed, copia) => {
    const evento = await comLocais(eventoFeed);
    const cfg = cfgMod.carregar(env);
    const papel = cfgMod.papelDe(cfg, copia.impressora, copia.papel);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zj-'));
    try {
      const nome = `VIA-${evento.ref.replace(/[^\w.-]+/g, '_').slice(0, 80)}.pdf`;
      const pdf = evento.tipo === 'marketplace'
        ? (await desenharConferenciaZj(evento, papel, path.join(dir, nome))).arquivo
        : await desenharPdf(linhasDe(evento), Number(papel.areaUtil || papel.largura || 48), path.join(dir, nome));
      await driver.print(pdf, { printer: copia.impressora, papel: papel.id, semRota: true });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  };
  // cancel-after-print-v1: avisos de pedido cancelado com etiqueta impressa (API pela chave de sincronização, só leitura + confirmação)
  let ultimaCancelamentos = 0; // a cada ~2 min (a rodada das vias é a cada 30 s)
  const pedirCancelamentos = async (rota, body) => {
    const res = await fetchImpl(`${vpsUrl}/api/marketplace-cancel${rota}`, { method: body ? 'POST' : 'GET',
      headers: { 'x-sync-key': chave, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`cancelamentos respondeu ${res.status}`);
    return res.json();
  };
  const imprimirCancelamento = async (aviso, copia) => {
    const comLoc = await comLocais({ tipo: 'marketplace', itens: aviso.itens || [] });
    const locais = Object.fromEntries((comLoc.itens || []).map((i) => [String(i.sku || '').toUpperCase(), { stockLocation: i.local || 'Nao cadastrado', stockTotal: i.estoqueTotal ?? null }]));
    const cfg = cfgMod.carregar(env);
    const papel = cfgMod.papelDe(cfg, copia.impressora, copia.papel);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zj-'));
    try {
      const pdf = (await desenharCancelamentoZj(aviso, papel, path.join(dir, `CANCELADO-${String(aviso.ref).replace(/[^\w.-]+/g, '_').slice(0, 80)}.pdf`), { locais })).arquivo;
      await driver.print(pdf, { printer: copia.impressora, papel: papel.id, semRota: true });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  };
  const dirAvisos = env.MDV_ZJ_AVISOS_DIR || path.join(os.homedir(), 'impressoras', 'zj-avisos');
  const imprimirIntervencao = async (aviso, copia) => {
    const cfg = cfgMod.carregar(env);
    const papel = cfgMod.papelDe(cfg, copia.impressora, copia.papel);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zj-'));
    try {
      const nome = `INTERVENCAO-${String(aviso.ref || 'aviso').replace(/[^\w.-]+/g, '_').slice(0, 80)}.pdf`;
      const pdf = await desenharPdf(linhasIntervencao(aviso), Number(papel.areaUtil || papel.largura || 48), path.join(dir, nome));
      await driver.print(pdf, { printer: copia.impressora, papel: papel.id, semRota: true });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  };
  return {
    rodadaIntervencoes: () => rodadaIntervencoes({ dir: dirAvisos, estadoArq, imprimir: imprimirIntervencao, config: () => cfgMod.carregar(env), copiasLigadas: cfgMod.copiasLigadas }),
    rodada: () => rodada({ estadoArq, buscar, imprimir, config: () => cfgMod.carregar(env), copiasLigadas: cfgMod.copiasLigadas }),
    rodadaCancelamentos: () => (chave && vpsUrl && Date.now() - ultimaCancelamentos >= 110000 && (ultimaCancelamentos = Date.now()) ? rodadaCancelamentos({ estadoArq, buscarCancelamentos: () => pedirCancelamentos('/print-feed'), imprimir: imprimirCancelamento,
      config: () => cfgMod.carregar(env), copiasLigadas: cfgMod.copiasLigadas, ack: (b) => pedirCancelamentos('/print-ack', b) }) : Promise.resolve({ impressos: 0 })),
  };
}

if (require.main === module) {
  try { require('dotenv').config({ path: path.join(__dirname, '..', '.env.local') }); } catch {}
  const s = criarServico();
  const cada = Number(process.env.ZJ_INTERVALO_MS || 30000);
  let rodando = false;
  const tick = async () => {
    if (rodando) return; rodando = true;
    try { await s.rodada(); } catch (e) { console.warn('[ZJ] rodada:', e.message); }
    try { await s.rodadaCancelamentos(); } catch (e) { console.warn('[ZJ] cancelamentos:', e.message); } // cancel-after-print-v1
    try { await s.rodadaIntervencoes(); } catch (e) { console.warn('[ZJ] intervenções:', e.message); } // zj-avisos-v1
    finally { rodando = false; }
  };
  console.log(`[ZJ] vias extras da ZJ-9200: consulta a cada ${cada / 1000} s.`);
  tick(); setInterval(tick, cada);
}

module.exports = { linhasDe, desenharPdf, desenharConferenciaZj, formatoConferenciaZj, dadosConferenciaZj, rodada, locaisDoEstoque, lerEstado, gravarEstado, criarServico, DIVISOR, SOBREPOR_MS,
  rodadaCancelamentos, desenharCancelamentoZj, linhasIntervencao, rodadaIntervencoes, FEEDS_VENDA };
