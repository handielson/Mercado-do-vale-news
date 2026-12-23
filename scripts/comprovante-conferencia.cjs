'use strict';
// comprovante-conferencia-v2 (pedido do dono 04/12/2026): comprovante de conferência dos marketplaces
// (Shopee, Mercado Livre, TikTok) na impressora "Comprovante" do Lenovo e na via extra da ZJ-9200.
// - letras maiores (corpo 10-11 pt, pedido 17 pt);
// - QR da página do produto EMBAIXO, centralizado e grande (45-50 mm), desenhado em módulos inteiros
//   de pontos da térmica (203 dpi) e correção de erro M, para sair nítido e ser lido;
// - "Embalado por" e "Data/Hora" para assinatura no fim.
// As duas impressoras usam BOBINA CONTÍNUA sem corte (dono, 04/12 10:53): uma página só, na largura da bobina,
// com a altura acompanhando o conteúdo (heightMm 0) e impressa sem escala (1:1). Com heightMm > 0 (etiqueta com
// tamanho fixo, só na ZJ se o papel ativo for etiqueta) o conteúdo é dividido em páginas do tamanho da etiqueta.
const bwipjs = require('bwip-js');
const { PDFDocument, StandardFonts, rgb, PDFOperator, PDFOperatorNames, PDFNumber,
    pushGraphicsState, popGraphicsState, setFillingGrayscaleColor, fill } = require('pdf-lib');
const { printableText, wrapText, formatOrderDate } = require('./shopee-separation-summary.cjs');

const MM_TO_PT = 72 / 25.4;
const THERMAL_DPI = 203;
const DOT = 72 / THERMAL_DPI; // 1 ponto da cabeça térmica em pt
const QR_MIN_MM = 45;
const QR_MAX_MM = 50;
const QR_QUIET_MODULES = 4;
const QR_ECLEVEL = 'M';
// Bordas de cada trecho 0,1 ponto para dentro: com a borda bem em cima da divisa entre dois pontos o rasterizador
// pinta também o ponto vizinho (módulo de 11 pontos em vez de 10). Ainda cobre o centro de todos os pontos do módulo.
const EDGE_INSET = 0.1;
const PRODUCT_URL = /^https:\/\/(www\.)?mercadodovale\.com\.br\/produto\//;

const SIZES = {
    title: 12,
    page: 11,
    order: 17,
    tracking: 12,
    body: 10.5,
    item: 11,
    location: 11,
    stock: 10,
    small: 10,
    signature: 11,
};

function safeProductUrl(value) {
    const url = String(value || '');
    return PRODUCT_URL.test(url) ? url : '';
}

// Matriz do QR (1 = módulo escuro), linha 0 em cima. Sem margem: a zona de silêncio é desenhada à parte.
function qrMatrix(text, eclevel = QR_ECLEVEL) {
    const [symbol] = bwipjs.raw({ bcid: 'qrcode', text: String(text), eclevel, padding: 0 });
    const size = symbol.pixx;
    if (!size || symbol.pixy !== size || symbol.pixs.length !== size * size) throw new Error('QR inválido');
    const rows = [];
    for (let r = 0; r < size; r += 1) rows.push(Array.from(symbol.pixs.slice(r * size, (r + 1) * size), (v) => (v ? 1 : 0)));
    return rows;
}

// Tamanho do módulo em pontos inteiros da térmica: o maior que caiba em QR_MAX_MM (e na largura útil).
function qrModuleDots(modules, contentWidthPt) {
    const maxDots = Math.floor(Math.min(QR_MAX_MM * MM_TO_PT, contentWidthPt) / DOT);
    return Math.max(1, Math.floor(maxDots / modules));
}

function underline(prefix, font, size, width) {
    let line = prefix;
    while (font.widthOfTextAtSize(`${line}_`, size) <= width) line += '_';
    return line;
}

function fitSize(text, font, size, minSize, width) {
    let current = size;
    while (current > minSize && font.widthOfTextAtSize(text, current) > width) current -= 0.5;
    return current;
}

// estoque-vai-ficar-v1 (dono, 09/12/2026): "ESTOQUE TOTAL" confundia. Agora duas linhas: o estoque de agora no sistema e
// quanto vai ficar depois de separar este pedido (atual - quantidade do item). Zero ou menos = ULTIMA PECA.
function stockLinesOf(item) {
    const total = Number(item?.stockTotal);
    if (item?.stockTotal === null || item?.stockTotal === undefined || !Number.isFinite(total)) return ['ESTOQUE ATUAL: -'];
    const atual = Math.max(0, Math.round(total));
    const fica = Math.max(0, atual - Math.max(1, Number(item?.quantity) || 1));
    return [`ESTOQUE ATUAL: ${atual} un.`, `VAI FICAR: ${fica} un.${fica <= 0 ? ' - ULTIMA PECA' : ''}`];
}
const stockLineOf = (item) => stockLinesOf(item).join(' | '); // compatibilidade (uma linha)
// comprovante-organizado-v1 (dono, 09/12/2026: "organize com quebras de linhas, está parecendo uma redação"):
// cada local numa linha ("Loja Principal / Estoque Geral: 5 un."), sem o "|" no meio do texto.
function locationLinesOf(item) {
    const raw = String(item?.stockLocation || '').trim();
    if (!raw) return ['Nao cadastrado'];
    return raw.split(/\s*\|\s*/).filter(Boolean).map((l) => l.replace(/\s*\((\d+\s*un\.)\)\s*$/, ': $1'));
}

/**
 * @param {object} data  { marketplaceName, orderSn, trackingNumber, buyerName, shippingCarrier, createdAt, note, items[] }
 * @param {object} format { widthMm, heightMm (0 = contínuo), marginXMm, marginYMm, showShipping, showTracking,
 *   extraLines: [texto], footerLines: [texto], divisor, bottomFeedMm, heightRound: 'mm' | 'dot' }
 */
async function createConferenciaPdf(data, format) {
    const pdf = await PDFDocument.create();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const black = rgb(0, 0, 0);
    const W = format.widthMm * MM_TO_PT;
    const continuous = !(Number(format.heightMm) > 0);
    let H = continuous ? 0 : format.heightMm * MM_TO_PT; // contínuo: definida depois de medir o conteúdo
    const mx = format.marginXMm * MM_TO_PT;
    const my = format.marginYMm * MM_TO_PT;
    const left = mx;
    const right = W - mx;
    const cw = right - left;
    const available = H - 2 * my;
    const headerH = 26; // quadro do título
    const contHeaderH = headerH + SIZES.tracking + 4; // título + "PEDIDO" nas folhas seguintes
    const signatureH = (top) => top + SIZES.signature + 13 + SIZES.small;
    const footer = [...(format.footerLines || []).flatMap((t) => wrapText(t, regular, SIZES.small, cw, 2).map((line) => ({ t: line, font: regular }))),
        ...(format.divisor ? [{ t: DIVISOR, font: bold }] : [])];
    const footerH = footer.length ? 8 + footer.length * (SIZES.small + 4) : 0;

    const marketplace = printableText(data?.marketplaceName) || 'SHOPEE';
    const orderSn = printableText(data?.orderSn) || '-';
    const tracking = printableText(data?.trackingNumber);
    const items = Array.isArray(data?.items) && data.items.length
        ? data.items
        : [{ name: 'Item nao informado', sku: '', quantity: 1 }];
    const units = items.reduce((sum, item) => sum + Math.max(1, Number(item?.quantity) || 1), 0);

    // ---- blocos (altura medida antes, desenho depois: o total de folhas sai certo no cabeçalho) ----
    const blocks = [];
    const textLines = (lines, font, size, lh, indent = 0) => ({
        height: lines.length * lh,
        draw: (page, top) => lines.forEach((line, i) => page.drawText(line, {
            x: left + indent, y: top - (i * lh) - size, size, font, color: black,
        })),
    });

    // codigo-separacao-v1: o código curto de separação, grande, no topo (é o mesmo carimbado na etiqueta de envio).
    const codigo = printableText(data?.separationCode);
    if (codigo) {
        const legenda = 'SEPARACAO - igual na etiqueta';
        const [legendaLinha] = wrapText(legenda, bold, SIZES.small, cw, 1);
        const tam = fitSize(codigo, bold, 30, 14, cw - 12);
        const caixaH = tam + 14;
        blocks.push({
            height: SIZES.small + 4 + caixaH + 6,
            draw: (page, top) => {
                page.drawText(legendaLinha, { x: left, y: top - SIZES.small, size: SIZES.small, font: bold, color: black });
                const y0 = top - SIZES.small - 4 - caixaH;
                page.drawRectangle({ x: left, y: y0, width: cw, height: caixaH, borderColor: black, borderWidth: 2.2 });
                const tw = bold.widthOfTextAtSize(codigo, tam);
                page.drawText(codigo, { x: left + (cw - tw) / 2, y: y0 + (caixaH - tam * 0.72) / 2, size: tam, font: bold, color: black });
            },
        });
    }
    // shopee-envio-v1 (dono, 22/12/2026): faixa preta com letra branca, para separar a Entrega Direta da Shopee das outras.
    const envio = printableText(data?.envioEspecial);
    if (envio) {
        const tam = fitSize(envio, bold, 24, 12, cw - 12);
        const faixaH = tam + 12;
        blocks.push({
            height: faixaH + 6,
            draw: (page, top) => {
                page.drawRectangle({ x: left, y: top - faixaH, width: cw, height: faixaH, color: black });
                const tw = bold.widthOfTextAtSize(envio, tam);
                page.drawText(envio, { x: left + (cw - tw) / 2, y: top - faixaH + (faixaH - tam * 0.72) / 2, size: tam, font: bold, color: rgb(1, 1, 1) });
            },
        });
    }
    // Pedido, rastreio, cliente (só na 1ª folha).
    const orderText = `PEDIDO: ${orderSn}`;
    const orderSize = fitSize(orderText, bold, SIZES.order, 12, cw);
    blocks.push(textLines(wrapText(orderText, bold, orderSize, cw, 2), bold, orderSize, orderSize + 5));
    const showTracking = format.showTracking !== false;
    if (showTracking) {
        const trackingLines = wrapText(`Rastreio: ${tracking || 'AGUARDANDO GERACAO'}`, bold, SIZES.tracking, cw, 2);
        blocks.push(textLines(trackingLines, bold, SIZES.tracking, SIZES.tracking + 3));
    }
    if (showTracking && tracking) {
        const png = await bwipjs.toBuffer({ bcid: 'code128', text: tracking, scale: 3, height: 10, includetext: false, padding: 0, backgroundcolor: 'FFFFFF' });
        const image = await pdf.embedPng(png);
        const dims = image.scale(1);
        // Barras na mesma largura de antes (leitura), mas mais baixas (22 pt) para sobrar espaço às letras.
        const barWidth = dims.width * Math.min(cw / dims.width, 36 / dims.height);
        const barHeight = 22;
        blocks.push({
            height: barHeight + 6,
            draw: (page, top) => page.drawImage(image, { x: left, y: top - 2 - barHeight, width: barWidth, height: barHeight }),
        });
    }
    // codigo-separacao-v1: outros números que aparecem na etiqueta daquele canal (ex.: envio do ML, pacote do TikTok)
    for (const extra of Array.isArray(data?.labelIds) ? data.labelIds : []) {
        const lines = wrapText(extra, bold, SIZES.body, cw, 2);
        blocks.push(textLines(lines, bold, SIZES.body, SIZES.body + 3));
    }
    blocks.push(textLines(wrapText(`Cliente: ${printableText(data?.buyerName) || `Cliente ${marketplace}`}`, bold, SIZES.body, cw, 2), bold, SIZES.body, SIZES.body + 3));
    if (format.showShipping) {
        blocks.push(textLines(wrapText(`Envio: ${printableText(data?.shippingCarrier) || marketplace}`, regular, SIZES.small, cw, 1), regular, SIZES.small, SIZES.small + 3));
        blocks.push(textLines([`Data: ${formatOrderDate(data?.createdAt)}`], regular, SIZES.small, SIZES.small + 3));
    }
    for (const extra of format.extraLines || []) {
        // comprovante-organizado-v1: data e hora juntas numa linha (a letra diminui um pouco antes de quebrar)
        const sz = fitSize(extra, bold, SIZES.small, SIZES.small - 2, cw);
        const lines = wrapText(extra, bold, sz, cw, 3);
        blocks.push(textLines(lines, bold, sz, sz + 3));
    }
    const note = printableText(data?.note);
    if (note) blocks.push(textLines(wrapText(`Obs.: ${note}`, bold, SIZES.small, cw, 3), bold, SIZES.small, SIZES.small + 3));
    blocks.push({
        height: 6,
        draw: (page, top) => page.drawLine({ start: { x: left, y: top - 3 }, end: { x: right, y: top - 3 }, thickness: 0.8, color: black }),
    });
    blocks.push(textLines([`ITENS (${units} ${units === 1 ? 'UNIDADE' : 'UNIDADES'})`], bold, SIZES.item, SIZES.item + 4));

    // Itens: nome inteiro (sem cortar), SKU/variação e o quadro LOCAL + ESTOQUE TOTAL.
    for (const item of items) {
        const quantity = Math.max(1, Number(item?.quantity) || 1);
        const nameLines = wrapText(`${quantity}x ${item?.name || 'Item'}`, bold, SIZES.item, cw, Number.POSITIVE_INFINITY);
        const sku = printableText(item?.sku);
        const model = printableText(item?.modelName);
        // comprovante-organizado-v1: SKU e variação em linhas separadas; LOCAL em cima e cada local na sua linha
        const detailLines = [...wrapText(`SKU: ${sku || '-'}`, regular, SIZES.small, cw - 6, 2), ...(model ? wrapText(`Var.: ${model}`, regular, SIZES.small, cw - 6, 2) : [])];
        const boxInner = cw - 10;
        // cada local numa linha: a letra diminui um pouco antes de quebrar (a quantidade não fica sozinha na linha de baixo)
        const locSize = Math.min(...locationLinesOf(item).map((l) => fitSize(`- ${l}`, bold, SIZES.location, SIZES.location - 3, boxInner)));
        const locationLines = ['LOCAL:', ...locationLinesOf(item).flatMap((l) => wrapText(`- ${l}`, bold, locSize, boxInner, 2))].slice(0, 9);
        const stockLines = stockLinesOf(item).flatMap((t) => wrapText(t, bold, SIZES.stock, boxInner, 2)); // estoque-vai-ficar-v1
        const nameH = nameLines.length * (SIZES.item + 2.5);
        const detailH = detailLines.length * (SIZES.small + 2);
        const boxH = locationLines.length * (SIZES.location + 2.5) + stockLines.length * (SIZES.stock + 2.5) + 12;
        blocks.push({
            height: nameH + detailH + 3 + boxH + 7,
            draw: (page, top) => {
                let y = top;
                for (const line of nameLines) { page.drawText(line, { x: left, y: y - SIZES.item, size: SIZES.item, font: bold, color: black }); y -= SIZES.item + 2.5; }
                for (const line of detailLines) { page.drawText(line, { x: left + 6, y: y - SIZES.small, size: SIZES.small, font: regular, color: black }); y -= SIZES.small + 2; }
                y -= 3;
                page.drawRectangle({ x: left, y: y - boxH, width: cw, height: boxH, borderColor: black, borderWidth: 1.3 });
                y -= 4;
                for (const line of locationLines) { page.drawText(line, { x: left + 5, y: y - SIZES.location, size: line === 'LOCAL:' ? SIZES.location : locSize, font: bold, color: black }); y -= SIZES.location + 2.5; }
                y -= 2; page.drawLine({ start: { x: left + 5, y: y + 1 }, end: { x: right - 5, y: y + 1 }, thickness: 0.6, color: black }); y -= 2; // separa LOCAL do estoque
                for (const line of stockLines) { page.drawText(line, { x: left + 5, y: y - SIZES.stock, size: SIZES.stock, font: bold, color: black }); y -= SIZES.stock + 2.5; }
            },
        });
    }

    // Conferência.
    // comprovante-organizado-v1: um item por linha
    const checkLines = ['[ ] Produto', '[ ] Quantidade', '[ ] Modelo/Cor', underline('Separado: ', regular, SIZES.small, cw), underline('Conferido: ', regular, SIZES.small, cw)];
    blocks.push({
        height: 6 + (SIZES.item + 3) + checkLines.length * (SIZES.small + 4),
        draw: (page, top) => {
            page.drawLine({ start: { x: left, y: top - 2 }, end: { x: right, y: top - 2 }, thickness: 0.8, color: black });
            page.drawText('CONFERENCIA', { x: left, y: top - 6 - SIZES.item, size: SIZES.item, font: bold, color: black });
            let y = top - 6 - (SIZES.item + 3);
            for (const line of checkLines) { y -= SIZES.small + 4; page.drawText(line, { x: left, y: y + 2, size: SIZES.small, font: regular, color: black }); }
        },
    });

    // QR embaixo: um por produto (links iguais saem uma vez só), centralizado e grande.
    const qrItems = [];
    const seen = new Set();
    for (const item of items) {
        const url = safeProductUrl(item?.productUrl);
        if (!url || seen.has(url)) continue;
        seen.add(url);
        try {
            qrItems.push({ item, url, matrix: qrMatrix(url) });
        } catch { /* sem QR: o restante sai normal */ }
    }
    qrItems.forEach(({ item, matrix }, index) => {
        const n = matrix.length;
        const last = index === qrItems.length - 1;
        const captionGap = 8;
        const label = `${qrItems.length > 1 ? `QR ${index + 1}/${qrItems.length} - ` : 'QR - '}${Math.max(1, Number(item?.quantity) || 1)}x ${printableText(item?.name) || 'Item'}`;
        let [caption] = wrapText(label, bold, SIZES.small, cw, 1);
        let captionH = captionGap + SIZES.small + 2;
        // Cabe numa folha só (com a assinatura, se for o último)? Diminui o módulo até o mínimo de 45 mm;
        // se ainda não couber e for o único QR, tira a legenda (o item já está na 1ª folha).
        const room = available - contHeaderH - (last ? signatureH(4) + footerH : 0);
        const minDots = Math.ceil((QR_MIN_MM * THERMAL_DPI / 25.4) / n);
        const blockH = (mod) => captionH + 2 * QR_QUIET_MODULES * mod * DOT + n * mod * DOT;
        let m = qrModuleDots(n, cw);
        if (!continuous) {
            while (m > minDots && blockH(m) > room) m -= 1;
            if (blockH(m) > room && qrItems.length === 1) { caption = ''; captionH = 0; }
        }
        const sidePt = n * m * DOT;
        const quietPt = QR_QUIET_MODULES * m * DOT;
        blocks.push({
            qr: true,
            height: captionH + quietPt + sidePt + quietPt,
            draw: (page, top) => {
                if (caption) page.drawText(caption, { x: left, y: top - captionGap - SIZES.small, size: SIZES.small, font: bold, color: black });
                // Origem em pontos inteiros a partir do canto de cima/esquerda da folha (grade da térmica).
                const topDots = Math.ceil((H - (top - captionH - quietPt)) / DOT);
                const leftDots = Math.round((left + (cw - sidePt) / 2) / DOT);
                // Um único caminho com um retângulo por trecho escuro de cada linha (PDF leve, sem imagem escalada).
                const ops = [pushGraphicsState(), setFillingGrayscaleColor(0)];
                for (let r = 0; r < n; r += 1) {
                    let c = 0;
                    while (c < n) {
                        if (!matrix[r][c]) { c += 1; continue; }
                        let end = c;
                        while (end < n && matrix[r][end]) end += 1;
                        ops.push(PDFOperator.of(PDFOperatorNames.AppendRectangle, [
                            (leftDots + c * m + EDGE_INSET) * DOT,
                            H - (topDots + (r + 1) * m - EDGE_INSET) * DOT,
                            ((end - c) * m - 2 * EDGE_INSET) * DOT,
                            (m - 2 * EDGE_INSET) * DOT,
                        ].map((v) => PDFNumber.of(Number(v.toFixed(4))))));
                        c = end;
                    }
                }
                ops.push(fill(), popGraphicsState());
                page.pushOperators(...ops);
            },
            qrInfo: { modules: n, moduleDots: m, sideMm: (n * m * 25.4) / THERMAL_DPI, url: safeProductUrl(item?.productUrl) },
        });
    });

    // Assinatura de quem embalou (sempre no fim).
    const signLines = [
        underline('Embalado por: ', bold, SIZES.signature, cw),
        'Data: ____/____   Hora: ____:____',
    ];
    const SIGN_TOP = qrItems.length ? 4 : 14;
    blocks.push({
        signature: true,
        // Depois do QR a zona de silêncio dele já deixa o espaço em branco para assinar; sem QR, sobra 14 pt acima.
        height: signatureH(SIGN_TOP),
        draw: (page, top) => {
            page.drawText(signLines[0], { x: left, y: top - SIGN_TOP - SIZES.signature, size: SIZES.signature, font: bold, color: black });
            page.drawText(signLines[1], { x: left, y: top - SIGN_TOP - SIZES.signature - 13 - 1, size: SIZES.small, font: regular, color: black });
        },
    });
    // Rodapé (ex.: "Via de controle") e o divisor entre um comprovante e outro na bobina.
    if (footer.length) {
        blocks.push({
            footer: true,
            height: footerH,
            draw: (page, top) => footer.forEach(({ t, font }, i) => {
                const [line] = wrapText(t, font, SIZES.small, cw, 1);
                const w = font.widthOfTextAtSize(line, SIZES.small);
                page.drawText(line, { x: left + (cw - w) / 2, y: top - 8 - (i + 1) * (SIZES.small + 4) + 4, size: SIZES.small, font, color: black });
            }),
        });
    }

    // ---- paginação ----
    const pages = [];
    let current = null;
    const newPage = () => {
        current = { blocks: [], used: pages.length ? contHeaderH : headerH };
        pages.push(current);
    };
    newPage();
    if (continuous) {
        // Bobina contínua: tudo num pedaço só; a altura acompanha o conteúdo.
        current.blocks.push(...blocks);
        const contentPt = headerH + blocks.reduce((sum, b) => sum + b.height, 0);
        const totalPt = contentPt + 2 * my + (Number(format.bottomFeedMm) || 0) * MM_TO_PT;
        // 'mm': milímetro inteiro (o Lenovo cria o papel "Custom.LxAmm" só com mm inteiros);
        // 'dot': ponto inteiro de 203 dpi (a ZJ renderiza com o ghostscript, que alinha a grade pelo pé da página).
        H = format.heightRound === 'dot'
            ? Math.ceil(totalPt / DOT - 1e-6) * DOT
            : Math.ceil(totalPt / MM_TO_PT - 1e-6) * MM_TO_PT;
    }
    for (let i = 0; i < (continuous ? 0 : blocks.length); i += 1) {
        const block = blocks[i];
        // QR + assinatura juntos quando é o último QR (a assinatura não fica sozinha numa folha).
        const lastQr = block.qr && !blocks.slice(i + 1).some((b) => b.qr);
        const need = block.height + (lastQr ? blocks.slice(i + 1).reduce((sum, b) => sum + b.height, 0) : 0);
        if (current.blocks.length && current.used + need > available) newPage();
        current.blocks.push(block);
        current.used += block.height;
    }

    pages.forEach((spec, index) => {
        const page = pdf.addPage([W, H]);
        page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(1, 1, 1) });
        const top = H - my;
        page.drawRectangle({ x: left, y: top - 22, width: cw, height: 22, borderColor: black, borderWidth: 1.2 });
        const pageLabel = pages.length > 1 ? `${index + 1}/${pages.length}` : '';
        const pageW = bold.widthOfTextAtSize(pageLabel, SIZES.page);
        const titleRoom = cw - pageW - 16;
        const fullTitle = `${marketplace} - SEPARACAO`;
        const title = bold.widthOfTextAtSize(fullTitle, 10) <= titleRoom ? fullTitle : marketplace;
        const titleSize = fitSize(title, bold, SIZES.title, 10, titleRoom);
        page.drawText(title, { x: left + 4, y: top - 15.5, size: titleSize, font: bold, color: black });
        if (pageLabel) page.drawText(pageLabel, { x: right - 4 - pageW, y: top - 15.5, size: SIZES.page, font: bold, color: black });
        let y = top - headerH;
        if (index > 0) {
            const [orderLine] = wrapText(`PEDIDO: ${orderSn}`, bold, SIZES.tracking, cw, 1);
            page.drawText(orderLine, { x: left, y: y - SIZES.tracking, size: SIZES.tracking, font: bold, color: black });
            y -= SIZES.tracking + 4;
        }
        for (const block of spec.blocks) {
            block.draw(page, y);
            y -= block.height;
        }
    });

    const buffer = Buffer.from(await pdf.save());
    buffer.qr = blocks.filter((b) => b.qr).map((b) => b.qrInfo);
    buffer.paper = { widthMm: format.widthMm, heightMm: Math.round((H / MM_TO_PT) * 1000) / 1000, pages: pages.length };
    return buffer;
}

const DIVISOR = '----------------------------';

const FORMATS = {
    // "Comprovante" do Lenovo (driver LABEL, 203 dpi): bobina contínua de 80 mm (medida pelo dono em 04/12).
    // A página continua com 100 mm de largura, que é o papel "Custom.100xAmm" já testado no Lenovo: no teste de
    // 04/12 11:29 o QR (centrado em 50 mm) saiu inteiro e o texto só apareceu de ~13 mm até ~86 mm da página
    // (sumiu a 1ª letra com margem de 10 mm e o fim das linhas perto de 87 mm). Então o conteúdo fica na faixa
    // central de 17 a 83 mm (66 mm, com ~3-4 mm de folga de cada lado da área que imprimiu), centrada em 50 mm.
    // Altura em mm inteiro (o comprovante-entrada só aceita "Custom.LxAmm" com mm inteiros) e 10 mm a mais no fim.
    comprovante: { widthMm: 100, heightMm: 0, marginXMm: 17, marginYMm: 4, bottomFeedMm: 10, heightRound: 'mm', showShipping: true, divisor: true },
};

module.exports = { stockLinesOf, locationLinesOf, createConferenciaPdf, qrMatrix, qrModuleDots, safeProductUrl, FORMATS, DIVISOR,
    THERMAL_DPI, DOT, QR_MIN_MM, QR_MAX_MM, QR_ECLEVEL, QR_QUIET_MODULES };
