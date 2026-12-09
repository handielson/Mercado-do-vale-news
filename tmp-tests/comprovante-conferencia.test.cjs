'use strict';
// codigo-separacao-v1: o registro de códigos dos testes vai para uma pasta temporária (não suja scripts/)
{ const _p = require('node:path').join(require('node:os').tmpdir(), `codigos-teste-${process.pid}.json`);
  if (!process.env.MDV_CODIGOS_SEPARACAO) { process.env.MDV_CODIGOS_SEPARACAO = _p; process.on('exit', () => require('node:fs').rmSync(_p, { force: true })); } }
// comprovante-conferencia-v2 (pedido do dono 04/12/2026): letras maiores, QR grande embaixo e "Embalado por".
// As duas impressoras (Comprovante do Lenovo e ZJ-9200) usam bobina contínua sem corte: um pedaço só, altura do conteúdo.
// Confere: largura/altura da página, QR (tamanho, módulos em pontos inteiros de 203 dpi, leitura), letras >= 10 pt,
// linha de assinatura no fim e, na ZJ, a leitura do QR no bitmap TSPL de verdade (ghostscript; pulado sem o gs).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { PDFDocument, decodePDFRawStream } = require('pdf-lib');
const { createShopeeSeparationSummaryPdf } = require('../scripts/shopee-separation-summary.cjs');
const { createMercadoLivreSummaryPdf, summaryPaperMm } = require('../scripts/mercado-livre-print-core.cjs');
const { DOT, THERMAL_DPI, QR_MIN_MM, QR_MAX_MM, DIVISOR } = require('../scripts/comprovante-conferencia.cjs');
const zj = require('../scripts/zj-comprovantes.cjs');
const { PAPEIS_PADRAO } = require('../scripts/impressao-config.cjs');

const URL_PRODUTO = 'https://mercadodovale.com.br/produto/8177badc-47be-4daa-bf23-d29f05ef54bc';
const MM = 72 / 25.4;
const pedido = (extra = {}) => ({
    marketplaceName: 'SHOPEE M', orderSn: '2612042ATU5R1B', trackingNumber: 'AP844941993BR', buyerName: 'Cliente Teste',
    shippingCarrier: 'Correios', createdAt: 1796381100,
    items: [{ name: 'Kit 5 Peças Suporte Flange para Antena KU 3cm x 2cm Preto', sku: 'SFKU3XK5P', quantity: 3,
        stockLocation: 'Loja Principal / Estoque Geral (0 un.)', stockTotal: 0, productUrl: URL_PRODUTO }],
    ...extra,
});

function pageContent(pdf, index) {
    const contents = pdf.context.lookup(pdf.getPage(index).node.Contents());
    const streams = typeof contents.size === 'function'
        ? Array.from({ length: contents.size() }, (_, i) => pdf.context.lookup(contents.get(i))) : [contents];
    return streams.map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')).join('\n');
}
const hex = (text) => Buffer.from(text, 'latin1').toString('hex').toUpperCase();
const fontSizes = (content) => [...content.matchAll(/\/Helvetica\S* ([\d.]+) Tf/g)].map((m) => Number(m[1]));

// Rasteriza só os retângulos do QR (operador "re") na grade de 203 dpi, pelo centro de cada ponto.
function rasterizeQr(content, pageHeightPt) {
    const rects = [...content.matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re/g)].map((m) => m.slice(1).map(Number));
    assert.ok(rects.length > 50, 'o QR deve ser desenhado em módulos (retângulos), não como imagem escalada');
    const boxes = rects.map(([x, y, w, h]) => ({
        x0: x / DOT, x1: (x + w) / DOT, y0: (pageHeightPt - (y + h)) / DOT, y1: (pageHeightPt - y) / DOT,
    }));
    for (const b of boxes) {
        // Bordas a 0,1 ponto de um ponto inteiro: módulos alinhados à cabeça térmica, sem escala fracionária.
        for (const v of [b.x0 - 0.1, b.x1 + 0.1, b.y0 - 0.1, b.y1 + 0.1]) assert.ok(Math.abs(v - Math.round(v)) < 0.01, `borda fora da grade: ${v}`);
    }
    const minX = Math.floor(Math.min(...boxes.map((b) => b.x0)));
    const minY = Math.floor(Math.min(...boxes.map((b) => b.y0)));
    const maxX = Math.ceil(Math.max(...boxes.map((b) => b.x1)));
    const maxY = Math.ceil(Math.max(...boxes.map((b) => b.y1)));
    const pad = 60;
    const width = maxX - minX + pad * 2;
    const height = maxY - minY + pad * 2;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (const b of boxes) {
        for (let y = Math.ceil(b.y0 - 0.5); y + 0.5 < b.y1; y += 1) {
            for (let x = Math.ceil(b.x0 - 0.5); x + 0.5 < b.x1; x += 1) {
                const i = ((y - minY + pad) * width + (x - minX + pad)) * 4;
                data[i] = 0; data[i + 1] = 0; data[i + 2] = 0;
            }
        }
    }
    return { image: { data, width, height, colorSpace: 'srgb' }, sideDots: Math.max(maxX - minX, maxY - minY) };
}

async function decode(image) {
    const { readBarcodes, prepareZXingModule } = require('zxing-wasm/reader');
    const wasm = path.join(path.dirname(require.resolve('zxing-wasm/reader')), 'zxing_reader.wasm');
    if (fs.existsSync(wasm)) prepareZXingModule({ overrides: { wasmBinary: fs.readFileSync(wasm) } });
    return readBarcodes(image, { formats: ['QRCode'], tryHarder: true });
}

for (const [nome, gerar] of [
    ['Shopee M', (d) => createShopeeSeparationSummaryPdf(d)],
    ['Mercado Livre / Shopee G / TikTok', (d) => createMercadoLivreSummaryPdf({ ...d, marketplaceName: 'MERCADO LIVRE' })],
]) {
    test(`Comprovante (${nome}): bobina de 80 mm (página de 100 mm, conteúdo de 17 a 83 mm), QR grande embaixo lido a 203 dpi, assinatura no fim`, async () => {
        const buffer = await gerar(pedido());
        const pdf = await PDFDocument.load(buffer);
        assert.equal(pdf.getPageCount(), 1, 'bobina contínua sem corte: um pedaço só');
        const page = pdf.getPage(0);
        assert.ok(Math.abs(page.getWidth() - 100 * MM) < 0.01, 'largura da bobina da Comprovante (100 mm)');
        const alturaMm = page.getHeight() / MM;
        assert.ok(Math.abs(alturaMm - Math.round(alturaMm)) < 0.001, 'altura em mm inteiro (papel "Custom.100xAmm" do Lenovo)');
        assert.deepEqual(await summaryPaperMm(buffer), [100, Math.round(alturaMm)]);

        const content = pageContent(pdf, 0);
        const pedidoBlock = content.split('BT').find((block) => block.includes(hex('PEDIDO: 2612042ATU5R1B')));
        assert.ok(Number(pedidoBlock?.match(/ ([\d.]+) Tf/)?.[1]) >= 14, 'número do pedido grande');
        assert.ok(Math.min(...fontSizes(content)) >= 10, 'nenhum texto menor que 10 pt');
        const pos = (text) => content.indexOf(hex(text));
        assert.ok(pos('CONFERENCIA') > 0 && content.indexOf(' re\n') > pos('CONFERENCIA'), 'QR embaixo, depois da conferência');
        assert.ok(pos('Embalado por: ') > content.lastIndexOf(' re\n'), '"Embalado por" depois do QR');
        assert.ok(pos('Data: ____/____   Hora: ____:____') > pos('Embalado por: '), 'data e hora para preencher');
        assert.ok(pos(DIVISOR) > pos('Embalado por: '), 'divisor entre um comprovante e outro');

        // Área útil real da Comprovante (bobina de 80 mm): tudo entre 17 e 83 mm da página de 100 mm.
        const { StandardFonts } = require('pdf-lib');
        const fontes = { regular: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold) };
        for (const bloco of content.split('BT').slice(1)) {
            const tf = /\/(Helvetica(-Bold)?)\S* ([\d.]+) Tf/.exec(bloco);
            const tm = / ([\d.]+) ([\d.]+) Tm/.exec(bloco);
            const txt = /<([0-9A-F]+)> Tj/.exec(bloco);
            if (!tf || !tm || !txt) continue;
            const texto = Buffer.from(txt[1], 'hex').toString('latin1');
            const x0 = Number(tm[1]) / MM;
            const x1 = (Number(tm[1]) + fontes[tf[2] ? 'bold' : 'regular'].widthOfTextAtSize(texto, Number(tf[3]))) / MM;
            assert.ok(x0 >= 16.99 && x1 <= 83.01, `"${texto}" de ${x0.toFixed(1)} a ${x1.toFixed(1)} mm`);
        }
        const [info] = buffer.qr;
        assert.equal(info.url, URL_PRODUTO);
        assert.ok(Number.isInteger(info.moduleDots), 'módulo em pontos inteiros da térmica');
        assert.ok(info.sideMm >= QR_MIN_MM && info.sideMm <= QR_MAX_MM, `QR com ${info.sideMm.toFixed(1)} mm`);
        const { image, sideDots } = rasterizeQr(content, page.getHeight());
        assert.ok(sideDots * 25.4 / THERMAL_DPI >= QR_MIN_MM, 'QR desenhado com pelo menos 45 mm');
        const results = await decode(image);
        assert.ok(results.some((r) => r.isValid && r.text === URL_PRODUTO && r.ecLevel === 'M'), 'QR lido a 203 dpi (correção M)');
    });
}

test('Comprovante: muitos itens continuam na mesma página (cresce), sem link não tem QR mas tem assinatura', async () => {
    const itens = Array.from({ length: 6 }, (_, i) => ({ name: `Produto ${i} com nome comprido para quebrar linha`, sku: `SKU-${i}`,
        quantity: 1, stockLocation: 'Loja / P3', stockTotal: 2, productUrl: `https://mercadodovale.com.br/produto/id-${i}` }));
    const grande = await PDFDocument.load(await createMercadoLivreSummaryPdf(pedido({ items: itens })));
    assert.equal(grande.getPageCount(), 1);
    assert.ok(grande.getPage(0).getHeight() / MM > 600, '6 QR de 45 mm + itens: página longa');
    const semQr = await createMercadoLivreSummaryPdf(pedido({ items: [{ ...pedido().items[0], productUrl: '' }] }));
    assert.deepEqual(semQr.qr, []);
    const content = pageContent(await PDFDocument.load(semQr), 0);
    assert.ok(content.includes(hex('Embalado por: ')));
    assert.ok(!/ re\n/.test(content), 'sem QR');
});

// ---- ZJ-9200 (via extra da venda de marketplace) ----
const vendaMarketplace = {
    tipo: 'marketplace', ref: 'marketplace:shopee:primary:2612042ATU5R1B', canal: 'shopee', conexao: 'primary', pedido: '2612042ATU5R1B',
    criadoEm: '2026-12-04T10:45:00Z', cliente: 'Cliente Teste', total: 8970,
    itens: [{ nome: 'Kit 5 Peças Suporte Flange', variacao: 'Preto', qtd: 3, total: 8970, sku: 'SFKU3XK5P',
        local: 'Loja Principal / Estoque Geral (0 un.)', estoqueTotal: 0, productUrl: URL_PRODUTO }],
};
const temGs = spawnSync('gs', ['--version'], { stdio: 'ignore' }).status === 0;
const pastas = [];
test.after(() => { for (const d of pastas) fs.rmSync(d, { recursive: true, force: true }); });

function bitmapsTspl(bytes) { // TSPL → [{ largura, altura, preto(x, y) }]
    const paginas = []; let i = 0;
    while ((i = bytes.indexOf('SIZE ', i, 'latin1')) >= 0) {
        const [, lMm, aMm] = /SIZE ([\d.]+) mm,([\d.]+) mm/.exec(bytes.slice(i, i + 40).toString('latin1'));
        const b = bytes.indexOf('BITMAP ', i, 'latin1');
        let c = b; for (let n = 0; n < 5; n += 1) c = bytes.indexOf(0x2c, c + 1);
        const [x, y, wb, h] = bytes.slice(b + 7, c).toString('latin1').split(',').map(Number);
        const dados = c + 1;
        const cab = bytes.toString('latin1', i, b);
        paginas.push({ largura: Math.round(lMm * 8), altura: Math.round(aMm * 8), x, y, wb, h, dados, bytes, tear: /SET TEAR ON/.test(cab), dir: Number((/DIRECTION (\d)/.exec(cab) || [])[1]) });
        i = dados + wb * h;
    }
    return paginas;
}
// tspl-pedacos-v1: na bobina contínua os pedaços saem emendados; junta tudo numa imagem só, como sai no papel.
// tspl-ordem-v1: com DIRECTION 1 o pedaço que sai depois fica EM CIMA na leitura (cada um sai girado 180°).
function emendar(lista) {
    const paginas = lista[0].dir === 1 ? [...lista].reverse() : lista;
    const largura = paginas[0].largura;
    const altura = paginas.reduce((soma, p) => soma + p.altura, 0);
    const data = new Uint8ClampedArray(largura * altura * 4).fill(255);
    let topo = 0;
    for (const p of paginas) {
        const img = imagemDaPagina(p);
        data.set(img.data, topo * largura * 4);
        topo += p.altura;
    }
    return { data, width: largura, height: altura, colorSpace: 'srgb' };
}
function imagemDaPagina(p) {
    const data = new Uint8ClampedArray(p.largura * p.altura * 4).fill(255);
    for (let r = 0; r < p.h; r += 1) {
        for (let col = 0; col < p.wb * 8; col += 1) {
            const preto = !((p.bytes[p.dados + r * p.wb + (col >> 3)] >> (7 - (col & 7))) & 1); // TSPL: bit 0 = preto
            const X = p.x + col; const Y = p.y + r;
            if (preto && X < p.largura && Y < p.altura) { const k = (Y * p.largura + X) * 4; data[k] = 0; data[k + 1] = 0; data[k + 2] = 0; }
        }
    }
    return { data, width: p.largura, height: p.altura, colorSpace: 'srgb' };
}

for (const [papelId, qrMinMm] of [['bobina-58', 40], ['bobina-80', 45], ['etiqueta-100x100', 45], ['etiqueta-100x150', 45]]) {
    test(`ZJ-9200 ${papelId}: venda de marketplace no modelo de conferência, QR lido no bitmap TSPL`, { skip: !temGs && 'sem ghostscript' }, async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zj-conf-')); pastas.push(dir);
        const papel = { id: papelId, ...PAPEIS_PADRAO[papelId] };
        const arquivo = path.join(dir, 'via.pdf');
        const r = await zj.desenharConferenciaZj(vendaMarketplace, papel, arquivo);
        const continuo = !papel.altura;
        const pdf = await PDFDocument.load(fs.readFileSync(arquivo));
        if (continuo) assert.equal(pdf.getPageCount(), 1, 'bobina contínua: um pedaço só');
        const all = Array.from({ length: pdf.getPageCount() }, (_, k) => pageContent(pdf, k)).join('\n');
        assert.ok(Math.min(...fontSizes(all)) >= 10, 'letras >= 10 pt');
        assert.ok(all.includes(hex('Embalado por: ')));
        assert.ok(r.qr[0].sideMm >= qrMinMm, `QR com ${r.qr[0].sideMm.toFixed(1)} mm`);

        const bytes = await require('../scripts/tspl-label.cjs').encodePdf(arquivo, papel);
        const paginas = bitmapsTspl(bytes);
        const { MAX_BITMAP_HARD_BYTES } = require('../scripts/tspl-label.cjs');
        if (continuo) {
            assert.match(bytes.toString('latin1', 0, 30), new RegExp(`^SIZE ${papel.largura} mm,`));
            // tspl-pedacos-v1: nenhum BITMAP maior que o limite (a via de 88 KB num pedaço só travou a ZJ em 04/12)
            for (const p of paginas) assert.ok(p.wb * p.h <= MAX_BITMAP_HARD_BYTES, `pedaço de ${p.wb * p.h} bytes`);
            assert.ok(paginas.length > 1, 'via longa sai em pedaços');
            assert.deepEqual(paginas.map((p) => p.tear), paginas.map((_, k) => k === paginas.length - 1), 'só o último avança para destacar');
            assert.equal(paginas[0].altura - Number(papel.margemFim || 0) * 8, Math.ceil(paginas[0].h / 8) * 8, 'margem do fim no 1º a sair (o fim da via, DIRECTION 1)');
            // emendados, os pedaços têm a altura da via (+ margem do fim), sem espaço a mais entre eles
            const alturaVia = Math.round(pdf.getPage(0).getHeight() / DOT);
            const soma = paginas.reduce((t, p) => t + p.altura, 0) - Number(papel.margemFim || 0) * 8;
            assert.ok(soma >= alturaVia && soma <= alturaVia + 8 * paginas.length, `altura emendada ${soma} x via ${alturaVia}`);
            const res = await decode(emendar(paginas));
            const qr = res.find((x) => x.isValid && x.text === URL_PRODUTO);
            assert.ok(qr, 'QR lido na via emendada');
            assert.equal(qr.ecLevel, 'M');
        } else assert.equal(paginas.length, pdf.getPageCount());
        // Sem redução: o bitmap tem a largura da página (pontos inteiros), então o QR mantém módulos inteiros.
        for (const p of paginas) assert.ok(p.wb * 8 >= Math.floor(pdf.getPage(0).getWidth() / DOT));
        let lido = continuo ? { ecLevel: 'M' } : null; // contínuo: já lido na via emendada acima
        for (const p of continuo ? [] : paginas) {
            const res = await decode(imagemDaPagina(p));
            lido = lido || res.find((x) => x.isValid && x.text === URL_PRODUTO);
        }
        assert.ok(lido, 'QR lido no bitmap que vai para a ZJ');
        assert.equal(lido.ecLevel, 'M');
    });
}

test('ZJ: só a venda de marketplace muda; PDV, site e caixa seguem no layout antigo; fila de pendentes própria', () => {
    const src = fs.readFileSync(path.join(__dirname, '../scripts/zj-comprovantes.cjs'), 'utf8');
    assert.match(src, /evento\.tipo === 'marketplace'\s*\n\s*\? \(await desenharConferenciaZj\(evento, papel, path\.join\(dir, nome\)\)\)\.arquivo\s*\n\s*: await desenharPdf\(linhasDe\(evento\)/);
    assert.match(src, /MDV_PRINT_PENDING_DIR: env\.ZJ_PENDENTES \|\| path\.join\(os\.homedir\(\), 'impressoras', 'zj-pendente'\)/);
    const d = zj.dadosConferenciaZj({ ...vendaMarketplace, canal: 'shopee', conexao: 'g1' });
    assert.equal(d.marketplaceName, 'SHOPEE G');
    assert.equal(d.items[0].productUrl, URL_PRODUTO);
    assert.equal(zj.dadosConferenciaZj({ ...vendaMarketplace, canal: 'mercado_livre' }).marketplaceName, 'MERCADO LIVRE');
    const f58 = zj.formatoConferenciaZj(PAPEIS_PADRAO['bobina-58']);
    assert.equal(f58.heightMm, 0);
    assert.ok(f58.widthMm <= 48 && f58.widthMm > 47.8, 'largura útil da bobina 58 (48 mm) em pontos inteiros');
    assert.ok(zj.formatoConferenciaZj(PAPEIS_PADRAO['etiqueta-100x150']).heightMm > 149.8);
});

// estoque-vai-ficar-v1 (dono, 09/12/2026): "Estoque atual" e "Vai ficar" no quadro do item.
test('estoque atual e quanto vai ficar depois de separar (última peça no zero)', () => {
    const { stockLinesOf } = require(require('node:path').join(__dirname, '..', 'scripts', 'comprovante-conferencia.cjs'));
    assert.deepEqual(stockLinesOf({ stockTotal: 7, quantity: 5 }), ['ESTOQUE ATUAL: 7 un.', 'VAI FICAR: 2 un.']);
    assert.deepEqual(stockLinesOf({ stockTotal: 1, quantity: 1 }), ['ESTOQUE ATUAL: 1 un.', 'VAI FICAR: 0 un. - ULTIMA PECA']);
    assert.deepEqual(stockLinesOf({ stockTotal: null, quantity: 1 }), ['ESTOQUE ATUAL: -']);
});

// comprovante-organizado-v1 (dono, 09/12/2026): cada local numa linha, sem "|".
test('locais um por linha: "Local: N un."', () => {
    const { locationLinesOf } = require(require('node:path').join(__dirname, '..', 'scripts', 'comprovante-conferencia.cjs'));
    assert.deepEqual(locationLinesOf({ stockLocation: 'Loja Principal / Estoque Geral (5 un.) | Deposito / Caixa 44 (2 un.)' }), ['Loja Principal / Estoque Geral: 5 un.', 'Deposito / Caixa 44: 2 un.']);
    assert.deepEqual(locationLinesOf({ stockLocation: '' }), ['Nao cadastrado']);
});
