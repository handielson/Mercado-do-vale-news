'use strict';
// conferencia-celulares-v1 (08/12/2026, pedido do dono): lista de conferência de celulares e tablets
// que a Estela do Estoque imprime toda segunda 08:00 (Recife) na Epson L395 (fila do CUPS do servidor de casa).
// - GET /agent/monitor/estoque/celulares-conferencia            → JSON { dia, geradoEm, total, grupos:[{modelo, total, itens:[{modelo, memoria, cor, imei}]}] }
// - GET /agent/monitor/estoque/celulares-conferencia?formato=pdf → PDF A4 (cabeçalho X-Paginas e X-Total-Aparelhos)
// - SÓ LEITURA, mesma chave do monitor (x-agent-key, MDV_MONITOR_KEY).
// - Mesma fonte e mesma regra do "Relatório para conferência" do admin (Estoque → Imprimir estoque da categoria,
//   utils/inventoryCategoryReport.mjs → buildInventoryCategoryRows): produtos da categoria + unidades da tabela units.
//   Aqui só entram unidades 'available' de produtos das categorias Smartphones / Celulares / Tablets / Tablet
//   (nome exato: "Suporte para Celulares" e afins ficam de fora). Ordem: modelo, memória, cor, IMEI.
// - IMEI: só os 6 últimos dígitos saem daqui (nem no JSON, nem no PDF, nem no log).
const fs = require('node:fs');
const path = require('node:path');

const MARK = 'conferencia-celulares-v1';
const CATEGORIAS = Object.freeze(['Smartphones', 'Celulares', 'Tablets', 'Tablet']);
// Submarcas que já dizem a marca (não precisa "Xiaomi Redmi 15").
const SEM_PREFIXO = /^(redmi|poco|xiaomi|realme|samsung|galaxy|iphone|motorola|moto)\b/i;

function partesRecife(ms = Date.now()) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
}
function diaRecife(ms = Date.now()) { const p = partesRecife(ms); return `${p.year}-${p.month}-${p.day}`; }
function dataBr(ms = Date.now()) { const p = partesRecife(ms); return `${p.day}/${p.month}/${p.year}`; }
function horaBr(ms = Date.now()) { const p = partesRecife(ms); return `${p.hour}:${p.minute}`; }

/** Nome do modelo para a lista: nome do modelo do cadastro (models.name), com a marca na frente quando ajuda
 *  ("Realme Note 80", "Oukitel C17 Plus"); Redmi/Poco/Realme... ficam como estão. Sem modelo: nome do produto até o " - ". */
function modeloExibicao({ modelo, marca, nome } = {}) {
  const m = String(modelo || '').trim() || String(nome || '').split(' - ')[0].trim() || '-';
  const b = String(marca || '').trim();
  if (!b || m === '-' || SEM_PREFIXO.test(m) || m.toLowerCase().startsWith(b.toLowerCase())) return m;
  return `${b} ${m}`;
}

function specsDe(valor) {
  if (valor && typeof valor === 'object') return valor;
  try { return JSON.parse(String(valor || '{}')) || {}; } catch { return {}; }
}

let relatorioMod = null;
async function relatorio() {
  if (!relatorioMod) relatorioMod = await import(path.join(__dirname, '..', 'utils', 'inventoryCategoryReport.mjs'));
  return relatorioMod;
}

/** Monta a lista a partir das linhas do banco (produtos + unidades disponíveis). Puro: usado pela rota e pelos testes. */
async function montarLista(produtos, unidades, categoriaIds, agoraMs = Date.now()) {
  const { buildInventoryCategoryRows, buildPhoneCheckList } = await relatorio();
  const prods = produtos.map((p) => ({ ...p, specs: specsDe(p.specs),
    model_name: modeloExibicao({ modelo: p.model_name_raw, marca: p.brand_name || p.brand, nome: p.name }) }));
  const unids = unidades.filter((u) => u.status === 'available');
  const rows = buildInventoryCategoryRows(prods, unids, categoriaIds);
  const { total, groups } = buildPhoneCheckList(rows);
  return {
    dia: diaRecife(agoraMs), data: dataBr(agoraMs), hora: horaBr(agoraMs), geradoEm: new Date(agoraMs).toISOString(), total,
    grupos: groups.map((g) => ({ modelo: g.model, total: g.total,
      itens: g.items.map((i) => ({ modelo: i.model, memoria: i.memory, cor: i.color, imei: i.imei })) })),
  };
}

async function carregar(pool, agoraMs = Date.now()) {
  const [cats] = await pool.query('SELECT id FROM categories WHERE name IN (?)', [CATEGORIAS]);
  const ids = (cats || []).map((c) => c.id);
  if (!ids.length) return montarLista([], [], [], agoraMs);
  const [produtos] = await pool.query(
    `SELECT p.id, p.name, p.sku, p.category_id, p.is_parent, p.specs, p.stock_quantity, p.price_cost, p.price_retail, p.brand,
            m.name AS model_name_raw, b.name AS brand_name
       FROM products p LEFT JOIN models m ON m.id = p.model_id LEFT JOIN brands b ON b.id = p.brand_id
      WHERE p.category_id IN (?)`, [ids]);
  const [unidades] = await pool.query(
    `SELECT u.product_id, u.status, u.imei_1, u.imei_2, u.imei, u.serial
       FROM units u JOIN products p ON p.id = u.product_id
      WHERE u.status = 'available' AND p.category_id IN (?)`, [ids]);
  return montarLista(produtos || [], unidades || [], ids, agoraMs);
}

// ---------- PDF (A4, mesmo jeito do relatório do admin: tabela com borda cinza, cabeçalho #eee, quadrado para marcar) ----------
const FONTES = {
  normal: ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'], negrito: ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'],
  mono: ['/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'],
};
function fonte(doc, tipo) {
  const arq = (FONTES[tipo] || []).find((f) => { try { return fs.existsSync(f); } catch { return false; } });
  if (arq) { doc.registerFont(tipo, arq); return tipo; }
  return tipo === 'negrito' ? 'Helvetica-Bold' : tipo === 'mono' ? 'Courier-Bold' : 'Helvetica';
}

function gerarPdf(lista, { PDFDocument } = {}) {
  const PDF = PDFDocument || require('pdfkit');
  return new Promise((resolve, reject) => {
    const M = 36; // ~12,7 mm
    const doc = new PDF({ size: 'A4', margin: M, bufferPages: true, info: { Title: `Conferência de celulares — ${lista.data}`, Author: 'Mercado do Vale · Estela do Estoque' } });
    const partes = []; doc.on('data', (b) => partes.push(b)); doc.on('error', reject);
    const F = { n: fonte(doc, 'normal'), b: fonte(doc, 'negrito'), m: fonte(doc, 'mono') };
    const W = doc.page.width - 2 * M;
    const COLS = [{ t: 'Modelo', w: 0.38 }, { t: 'Memória', w: 0.2 }, { t: 'Cor', w: 0.18 }, { t: 'IMEI (final)', w: 0.15 }, { t: 'OK', w: 0.09 }]
      .map((c) => ({ ...c, w: Math.round(c.w * W) }));
    COLS[COLS.length - 1].w = W - COLS.slice(0, -1).reduce((s, c) => s + c.w, 0);
    const RODAPE = 24, H = 19, HG = 20;
    const limite = () => doc.page.height - M - RODAPE;
    let y = M;
    const celula = (x, w, h, texto, { f = F.n, s = 10.5, cor = '#111', fundo = null, alinhar = 'left' } = {}) => {
      if (fundo) doc.save().rect(x, y, w, h).fill(fundo).restore();
      doc.save().lineWidth(0.6).strokeColor('#9ca3af').rect(x, y, w, h).stroke().restore();
      if (texto != null) doc.font(f).fontSize(s).fillColor(cor).text(String(texto), x + 5, y + (h - s) / 2 - 1, { width: w - 10, align: alinhar, lineBreak: false, ellipsis: true });
    };
    const cabecalhoTabela = () => {
      let x = M; for (const c of COLS) { celula(x, c.w, H, c.t, { f: F.b, s: 9, fundo: '#eeeeee', alinhar: c.t === 'OK' ? 'center' : 'left' }); x += c.w; }
      y += H;
    };
    const novaPagina = () => { doc.addPage(); y = M; cabecalhoTabela(); };

    // Cabeçalho do documento
    doc.font(F.b).fontSize(19).fillColor('#111').text(`Conferência de celulares — ${lista.data}`, M, y); y = doc.y + 2;
    doc.font(F.n).fontSize(9.5).fillColor('#444').text(`Mercado do Vale · Estela do Estoque · gerado em ${lista.data} às ${lista.hora}`, M, y); y = doc.y + 6;
    doc.font(F.b).fontSize(14).fillColor('#111').text(`Total: ${lista.total} aparelho${lista.total === 1 ? '' : 's'}`, M, y); y = doc.y + 3;
    doc.font(F.n).fontSize(9.5).fillColor('#333').text('Somente celulares e tablets com unidade disponível em estoque. Cada aparelho ocupa uma linha: marque o quadrado de cada um conferido.', M, y, { width: W });
    y = doc.y + 8;
    cabecalhoTabela();

    if (!lista.grupos.length) { doc.font(F.n).fontSize(11).fillColor('#111').text('Nenhum aparelho disponível em estoque.', M, y + 6); y = doc.y + 6; }
    for (const g of lista.grupos) {
      if (y + HG + H > limite()) novaPagina();
      celula(M, W, HG, `${g.modelo} · ${g.total} aparelho${g.total === 1 ? '' : 's'}`, { f: F.b, s: 10.5, fundo: '#f3f4f6' }); y += HG;
      for (const i of g.itens) {
        if (y + H > limite()) novaPagina();
        let x = M;
        celula(x, COLS[0].w, H, i.modelo); x += COLS[0].w;
        celula(x, COLS[1].w, H, i.memoria); x += COLS[1].w;
        celula(x, COLS[2].w, H, i.cor); x += COLS[2].w;
        celula(x, COLS[3].w, H, i.imei, { f: F.m, s: 11.5 }); x += COLS[3].w;
        celula(x, COLS[4].w, H, null);
        const q = 11; doc.save().lineWidth(1).strokeColor('#333').rect(x + (COLS[4].w - q) / 2, y + (H - q) / 2, q, q).stroke().restore();
        y += H;
      }
    }

    // Totais por modelo (em duas colunas) + total geral + assinatura: o bloco inteiro fica junto na mesma página.
    const HT = 17, GAP = 14, colW = (W - GAP) / 2, colQ = 52, colM = colW - colQ;
    const linhasTot = Math.ceil(lista.grupos.length / 2);
    const altura = 22 + HT + linhasTot * HT + 8 + (HT + 2) + 40 + 16;
    if (y + 16 + altura > limite()) { doc.addPage(); y = M; } else y += 16;
    doc.font(F.b).fontSize(12).fillColor('#111').text('Total por modelo', M, y); y = doc.y + 4;
    for (let c = 0; c < 2; c++) {
      const x0 = M + c * (colW + GAP);
      celula(x0, colM, HT, 'Modelo', { f: F.b, s: 9, fundo: '#eeeeee' });
      celula(x0 + colM, colQ, HT, 'Qtd.', { f: F.b, s: 9, fundo: '#eeeeee', alinhar: 'right' });
    }
    y += HT;
    const y0 = y;
    lista.grupos.forEach((g, i) => {
      const c = i < linhasTot ? 0 : 1, x0 = M + c * (colW + GAP);
      y = y0 + (i % linhasTot) * HT;
      celula(x0, colM, HT, g.modelo, { s: 10 }); celula(x0 + colM, colQ, HT, g.total, { s: 10, alinhar: 'right' });
    });
    y = y0 + linhasTot * HT + 8;
    celula(M, colM, HT + 2, 'Total geral', { f: F.b, s: 10.5, fundo: '#f3f4f6' }); celula(M + colM, colQ, HT + 2, lista.total, { f: F.b, s: 10.5, fundo: '#f3f4f6', alinhar: 'right' }); y += HT + 2;
    y += 30;
    doc.font(F.n).fontSize(11.5).fillColor('#111').text('Conferido por: ________________________________________     Data: ____/____/________', M, y, { width: W, lineBreak: false });

    // Rodapé com página x de y
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const yb = doc.page.height - M - 10;
      doc.font(F.n).fontSize(8).fillColor('#666').text(`Conferência de celulares — ${lista.data} · Página ${i - range.start + 1} de ${range.count}`, M, yb, { width: W, align: 'center', lineBreak: false });
    }
    const paginas = range.count;
    doc.on('end', () => resolve({ pdf: Buffer.concat(partes), paginas }));
    doc.end();
  });
}

function registerConferenciaCelularesRoutes(fastify, { pool, authorize, now = () => Date.now(), logger = console } = {}) {
  if (typeof authorize !== 'function') throw new Error(`${MARK}: authorize obrigatório`);
  fastify.get('/agent/monitor/estoque/celulares-conferencia', async (request, reply) => {
    if (!authorize(request.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try {
      const lista = await carregar(pool, now());
      reply.header('Cache-Control', 'no-store');
      if (String(request.query?.formato || '').toLowerCase() === 'pdf') {
        const { pdf, paginas } = await gerarPdf(lista);
        return reply.header('Content-Type', 'application/pdf')
          .header('Content-Disposition', `inline; filename="conferencia-celulares-${lista.dia}.pdf"`)
          .header('X-Paginas', String(paginas)).header('X-Total-Aparelhos', String(lista.total)).send(pdf);
      }
      return lista;
    } catch (error) {
      logger?.error?.(`[${MARK}] falha: ${error?.message || error}`);
      return reply.code(500).send({ error: 'Falha ao montar a lista de conferência de celulares.' });
    }
  });
}

module.exports = { MARK, CATEGORIAS, registerConferenciaCelularesRoutes, carregar, montarLista, gerarPdf, modeloExibicao, diaRecife, dataBr };
