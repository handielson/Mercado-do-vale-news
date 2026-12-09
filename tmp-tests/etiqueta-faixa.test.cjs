'use strict';
// etiqueta-faixa-v1 (dono, 08/12/2026 20:27): etiqueta original encolhida abaixo de uma faixa de 14 mm com QR, código e logo.
// Lê de verdade: renderiza a 203 dpi (a Zebra), em cinza, binariza e lê TODOS os códigos com o zxing antes e depois.
// Tudo que lia antes tem que ler depois, mais o nosso QR. Roda com etiquetas sintéticas de cada canal (sempre) e com as
// etiquetas reais salvas em "scripts/Etiquetas de envio" (no CCE; MDV_ETIQUETAS_AMOSTRA aponta outra pasta), se existirem.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'etiqueta-faixa-'));
process.env.MDV_CODIGOS_SEPARACAO = path.join(pasta, 'registro.json');
test.after(() => fs.rmSync(pasta, { recursive: true, force: true }));

const { PDFDocument, PDFArray, rgb } = require('pdf-lib');
const sep = require('../scripts/codigo-separacao.cjs');
const MM = 72 / 25.4;
const DPI = 203;

const temGs = spawnSync('gs', ['--version'], { stdio: 'ignore' }).status === 0;
const temPdftoppm = spawnSync('pdftoppm', ['-v'], { stdio: 'ignore' }).status === 0;
const semRender = !temGs && !temPdftoppm && 'sem gs/pdftoppm para renderizar';

/**
 * 1ª página como a Zebra imprime: o agente manda com fit-to-page no rolo de 100 x 150 mm (printer-driver.cjs), então a
 * página entra reduzida (TikTok 105 mm → 95%) e cada mm do PDF vira 203 x fator pontos. Em cinza, binarizada (limiar 128).
 */
async function renderizar(buffer, fase = 1) {
    const pg = (await PDFDocument.load(buffer)).getPage(0).getSize();
    const fator = Math.min(1, 100 / (pg.width / MM), 150 / (pg.height / MM));
    return renderizarDpi(buffer, DPI * fator * fase);
}
function renderizarDpi(buffer, dpi) {
    const dir = fs.mkdtempSync(path.join(pasta, 'r-'));
    const pdf = path.join(dir, 'e.pdf'); fs.writeFileSync(pdf, buffer);
    const saida = path.join(dir, 'p.pgm');
    const r = temGs
        ? spawnSync('gs', ['-q', '-dBATCH', '-dNOPAUSE', '-dSAFER', '-sDEVICE=pgmraw', `-r${dpi.toFixed(2)}`, '-dFirstPage=1', '-dLastPage=1', '-o', saida, pdf])
        : spawnSync('pdftoppm', ['-gray', '-r', dpi.toFixed(2), '-f', '1', '-l', '1', '-singlefile', pdf, path.join(dir, 'p')]);
    assert.equal(r.status, 0, String(r.stderr));
    const pgm = fs.readFileSync(saida);
    const cab = /^P5\s+(?:#.*\s+)*(\d+)\s+(\d+)\s+(\d+)\s/.exec(pgm.toString('latin1', 0, 100));
    const width = Number(cab[1]); const height = Number(cab[2]); const inicio = cab[0].length;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
        const v = pgm[inicio + i] < 128 ? 0 : 255;
        data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
    }
    fs.rmSync(dir, { recursive: true, force: true });
    return { data, width, height, colorSpace: 'srgb' };
}

let zxingPronto = false;
function zxing(modulo) {
    const m = require(`zxing-wasm/${modulo}`);
    if (!zxingPronto) {
        for (const nome of ['reader', 'writer']) {
            const wasm = path.join(path.dirname(require.resolve(`zxing-wasm/${nome}`)), '..', '..', nome, `zxing_${nome}.wasm`); // local, sem CDN
            if (fs.existsSync(wasm)) require(`zxing-wasm/${nome}`).prepareZXingModule({ overrides: { wasmBinary: fs.readFileSync(wasm) } });
        }
        zxingPronto = true;
    }
    return m;
}
async function lerCodigos(buffer, fase = 1) {
    const lidos = await zxing('reader').readBarcodes(await renderizar(buffer, fase), { tryHarder: true, tryRotate: true, maxNumberOfSymbols: 20 });
    return new Set(lidos.filter((r) => r.isValid).map((r) => `${r.format}:${r.text}`));
}
// Código no limite da Zebra (NF-e de 44 dígitos da TikTok: ~2 pontos por barra fina) lê ou não conforme cai na grade de
// pontos, já na etiqueta original (medido: ~55% das posições). Por isso as reais são lidas em 5 posições (dpi ±1,5%):
// cada código que lia antes tem que ler depois (no máximo 1 posição a menos), e a soma de todos não pode cair mais que 1.
const FASES = [0.985, 0.995, 1, 1.005, 1.015];
async function lerCodigosFases(buffer) {
    const vezes = new Map();
    for (const fase of FASES) for (const cod of await lerCodigos(buffer, fase)) vezes.set(cod, (vezes.get(cod) || 0) + 1);
    return vezes;
}

/** Menor distância (mm) entre o quadrado do QR (4..15 x 1,8..12,8 mm) e qualquer tinta fora dele. */
function folgaDoQr(img) {
    const px = DPI / 25.4; const [x0, x1, y0, y1] = [4, 15, 1.8, 12.8].map((v) => Math.round(v * px));
    let menor = Infinity;
    for (let y = 0; y < Math.round(25 * px); y += 1) for (let x = 0; x < Math.round(40 * px); x += 1) {
        if (x >= x0 - 1 && x <= x1 + 1 && y >= y0 - 1 && y <= y1 + 1) continue;
        if (img.data[(y * img.width + x) * 4] !== 0) continue;
        const dx = Math.max(0, x0 - x, x - x1); const dy = Math.max(0, y0 - y, y - y1);
        menor = Math.min(menor, Math.hypot(dx, dy) / px);
    }
    return menor;
}

/** Código gerado pelo zxing (1 pixel = 1 módulo) desenhado em vetor (retângulos), nítido como o do marketplace. */
async function desenharCodigo(page, texto, format, x, yTopo, larguraMm, alturaMm) {
    const r = await zxing('writer').writeBarcode(texto, { format, scale: 1, withHRT: false, withQuietZones: false });
    const img = require('pngjs').PNG.sync.read(Buffer.from(await r.image.arrayBuffer()));
    const info = { width: img.width, height: img.height };
    const data = Uint8Array.from({ length: img.width * img.height }, (_, i) => img.data[i * 4]);
    const mw = larguraMm * MM / info.width; const mh = alturaMm * MM / info.height;
    for (let row = 0; row < info.height; row += 1) {
        for (let col = 0; col < info.width; col += 1) {
            if (data[row * info.width + col] >= 128) continue;
            let fim = col; while (fim + 1 < info.width && data[row * info.width + fim + 1] < 128) fim += 1;
            page.drawRectangle({ x: x + col * mw, y: yTopo - (row + 1) * mh, width: (fim - col + 1) * mw, height: mh + 0.02, color: rgb(0, 0, 0) });
            col = fim;
        }
    }
}

/** Etiqueta sintética do tamanho do canal, com moldura colada no topo e os códigos que o canal usa. */
async function etiquetaSintetica([wMm, hMm], codigos, { paginas = 1 } = {}) {
    const doc = await PDFDocument.create();
    const page = doc.addPage([wMm * MM, hMm * MM]);
    const H = page.getHeight();
    page.drawRectangle({ x: 1 * MM, y: 1 * MM, width: (wMm - 2) * MM, height: (hMm - 2) * MM, borderColor: rgb(0, 0, 0), borderWidth: 1 });
    let y = 6;
    for (const [texto, format, larguraMm, alturaMm] of codigos) {
        await desenharCodigo(page, texto, format, (wMm - larguraMm) / 2 * MM, H - y * MM, larguraMm, alturaMm);
        y += alturaMm + 6;
    }
    for (let i = 1; i < paginas; i += 1) doc.addPage([wMm * MM, hMm * MM]).drawText(`pagina ${i + 1}`, { x: 20, y: 200, size: 20 });
    return Buffer.from(await doc.save());
}

const CANAIS = {
    'shopee-m': { mm: [101.6, 152.4], pedido: '261209DD91G191', codigo: 'SM G191', codigos: [
        ['26261234719515000168550010000009241563191980', 'Code128', 90, 12], ['AP873018959BR', 'Code128', 60, 14], ['55592280', 'Code128', 40, 12],
        ['55592280000005631015000000451AP873018959BR250000000000007533', 'DataMatrix', 20, 20]] },
    'shopee-g': { mm: [101.6, 152.4], pedido: '2612054YCHE948', codigo: 'SG E948', codigos: [
        ['AP816765224BR', 'Code128', 60, 14], ['https://www.fazenda.pr.gov.br/dce/qrcode?chDCe=2926113563582', 'QRCode', 22, 22]] },
    'mercado-livre': { mm: [100, 150], pedido: '2000020003561652', codigo: 'ML 69808', paginas: 2, codigos: [
        ['48736169808', 'Code128', 60, 18], ['888002970757182', 'Code128', 60, 16], ['{"id":"48736169808","t":"lm","tn":"888002970757182"}', 'QRCode', 22, 22]] },
    tiktok: { mm: [105.2, 148.3], pedido: '587586166324954214', codigo: 'TK 1569', codigos: [
        ['13909907191698$001042702150', 'Code128', 80, 14], ['26261134719515000168550010000008831280349860', 'Code128', 90, 12], ['13909907191698', 'QRCode', 18, 18]] },
};

for (const [canal, c] of Object.entries(CANAIS)) {
    test(`faixa ${canal}: escala proporcional, mesmo tamanho, QR/código/logo no topo e todos os códigos ainda leem a 203 dpi`, { skip: semRender, timeout: 120000 }, async () => {
        const original = await etiquetaSintetica(c.mm, c.codigos, { paginas: c.paginas || 1 });
        const antes = await lerCodigos(original);
        assert.equal(antes.size, c.codigos.length, `etiqueta de teste lê tudo antes (${[...antes].join(' | ')})`);
        if (process.env.DEBUG_FAIXA) console.log(canal, [...antes]);
        const r = await sep.carimbarEtiqueta(original, c.codigo, { canal, pedido: c.pedido, formato: 'faixa' });
        assert.equal(r.formato, 'faixa');
        // mais larga que o rolo de 100 mm (TikTok) = página do rolo 100 x 150; senão a mesma página
        const pagina = c.mm[0] > 102 ? [100, 150] : c.mm;
        // escala: a página inteira (s = (H - 14) / H) é o mínimo; aparando o branco em volta (gs bbox) só pode ficar maior, até 100%
        const minima = Math.min(pagina[0] / c.mm[0], (pagina[1] - 14) / c.mm[1]);
        assert.ok(r.escala >= minima - 1e-6 && r.escala <= 1, `escala ${r.escala} (mínima ${minima})`);
        const pdf = await PDFDocument.load(r.buffer);
        assert.equal(pdf.getPageCount(), c.paginas || 1, 'as outras páginas continuam');
        const { width, height } = pdf.getPage(0).getSize();
        assert.ok(Math.abs(width / MM - pagina[0]) < 0.01 && Math.abs(height / MM - pagina[1]) < 0.01, `página ${pagina.join('x')} mm`);
        const depois = await lerCodigos(r.buffer);
        for (const cod of antes) assert.ok(depois.has(cod), `${cod} parou de ler`);
        assert.ok(depois.has(`QRCode:${sep.linkDevolucao(canal, c.pedido)}`), 'nosso QR lê');
        assert.ok(folgaDoQr(renderizarDpi(r.buffer, DPI)) >= 1.45, 'borda branca do QR (4 módulos ≈ 1,5 mm)');
    });
}

test('sem aparar (ou sem gs): página inteira, s = (H - 14 mm) / H como na prévia do dono (Shopee 90,8%)', async () => {
    const original = await etiquetaSintetica(CANAIS['shopee-m'].mm, []);
    const r = await sep.etiquetaComFaixa(original, 'SM G191', { canal: 'shopee-m', pedido: '261209DD91G191', aparar: false });
    assert.ok(Math.abs(r.escala - (152.4 - 14) / 152.4) < 1e-9);
    assert.equal(r.escala.toFixed(3), '0.908');
    const t = await sep.etiquetaComFaixa(await etiquetaSintetica(CANAIS.tiktok.mm, []), 'TK 1569', { canal: 'tiktok', pedido: '1', aparar: false });
    assert.deepEqual(t.pagina.map((v) => Math.round(v)), [100, 150], 'TikTok (105 mm) vai na página do rolo 100 x 150');
    const falhou = await sep.etiquetaComFaixa(original, 'SM G191', { canal: 'shopee-m', pedido: 'X', exec: async () => { throw new Error('sem gs'); } });
    assert.ok(Math.abs(falhou.escala - (152.4 - 14) / 152.4) < 1e-9, 'gs falhou: página inteira');
});

test('interruptor: padrão desligado (carimbo antigo); variável e arquivo ligam; formato força', () => {
    const arq = path.join(pasta, 'etiqueta-faixa.json');
    const env = { MDV_CODIGOS_SEPARACAO: path.join(pasta, 'registro.json') };
    assert.equal(sep.arquivoInterruptor(env), arq, 'arquivo na pasta do registro de códigos');
    assert.equal(sep.formatoFaixaLigado({ env }), false, 'sem nada: desligado');
    fs.writeFileSync(arq, '{"ligado": true}');
    assert.equal(sep.formatoFaixaLigado({ env }), true, 'arquivo liga (sem reiniciar)');
    assert.equal(sep.formatoFaixaLigado({ env: { ...env, MDV_ETIQUETA_FAIXA: '0' } }), false, 'variável 0 desliga mesmo com o arquivo');
    fs.writeFileSync(arq, '{"ligado": false}');
    assert.equal(sep.formatoFaixaLigado({ env: { ...env, MDV_ETIQUETA_FAIXA: '1' } }), true, 'variável 1 liga');
    assert.equal(sep.formatoFaixaLigado({ env, formato: 'faixa' }), true);
    assert.equal(sep.formatoFaixaLigado({ env: { ...env, MDV_ETIQUETA_FAIXA: '1' }, formato: 'antigo' }), false);
    fs.rmSync(arq);
});

test('formato com faixa nunca impede a impressão: PDF inválido devolve a etiqueta como veio', async () => {
    const lixo = Buffer.from('não é pdf');
    const r = await sep.carimbarEtiqueta(lixo, 'SM 1234', { canal: 'shopee-m', pedido: 'X1', formato: 'faixa', log: { warn() {} } });
    assert.equal(r.buffer, lixo);
    assert.equal(r.carimbado, false);
});

test('logo P&B guardada junto do agente (só preto e branco, sem buscar da internet)', () => {
    const buf = fs.readFileSync(sep.LOGO_PB);
    assert.equal(buf.readUInt32BE(16), 1435); assert.equal(buf.readUInt32BE(20), 807);
    assert.equal(buf[24], 1, 'PNG de 1 bit (preto e branco)');
});

// Etiquetas reais (dados de clientes: ficam só na pasta do agente, nunca no git).
const pastaAmostras = process.env.MDV_ETIQUETAS_AMOSTRA || path.join(__dirname, '..', 'scripts', 'Etiquetas de envio');
const amostras = fs.existsSync(pastaAmostras) ? fs.readdirSync(pastaAmostras) : [];
const POR_CANAL = Number(process.env.MDV_ETIQUETAS_POR_CANAL) || 3; // 0 ou vazio = 3 mais recentes
const reais = [
    ['shopee-m', (f) => /^[0-9A-Z]{14}_etiqueta-10x15\.pdf$/.test(f), (f) => f.slice(0, 14), 'SM'],
    ['shopee-g', (f) => /^G_[0-9A-Z]{14}_etiqueta-10x15\.pdf$/.test(f), (f) => f.slice(2, 16), 'SG'],
    ['mercado-livre', (f) => /^ML-\d+_etiqueta-10x15\.pdf$/.test(f), (f) => f.slice(3).split('_')[0], 'ML'],
    ['tiktok', (f) => /^TIKTOK-\d+-label\.pdf$/.test(f), (f) => f.split('-')[1], 'TK'],
];
for (const [canal, filtro, pedidoDe, prefixo] of reais) {
    const arquivos = amostras.filter(filtro).sort().slice(-POR_CANAL);
    test(`etiquetas reais ${canal} (${arquivos.length}): tudo que lia antes lê depois`, { skip: (semRender || (!arquivos.length && 'sem amostras')), timeout: 300000 }, async () => {
        for (const arquivo of arquivos) {
            let original = fs.readFileSync(path.join(pastaAmostras, arquivo));
            // amostra salva já carimbada (carimbo antigo = último content stream do pdf-lib): tira o carimbo
            const doc = await PDFDocument.load(original);
            const conteudo = doc.getPage(0).node.Contents();
            if (conteudo instanceof PDFArray && conteudo.size() === 4) { conteudo.remove(3); original = Buffer.from(await doc.save()); }
            const antes = await lerCodigosFases(original);
            assert.ok(antes.size >= 2, `${arquivo}: lia ${antes.size} códigos antes`);
            const pedido = pedidoDe(arquivo);
            const r = await sep.carimbarEtiqueta(original, `${prefixo} ${pedido.slice(-4)}`, { canal, pedido, formato: 'faixa' });
            assert.equal(r.formato, 'faixa', arquivo);
            const depois = await lerCodigosFases(r.buffer);
            for (const [cod, n] of antes) {
                assert.ok(depois.has(cod), `${arquivo}: ${cod} parou de ler`);
                assert.ok(depois.get(cod) >= n - 1, `${arquivo}: ${cod} lia em ${n} de ${FASES.length} posições e agora em ${depois.get(cod)}`);
            }
            const soma = (m) => [...m.values()].reduce((a, b) => a + b, 0);
            assert.ok(soma(depois) - (depois.get(`QRCode:${sep.linkDevolucao(canal, pedido)}`) || 0) >= soma(antes) - 1, `${arquivo}: lê menos vezes que antes`);
            assert.equal(depois.get(`QRCode:${sep.linkDevolucao(canal, pedido)}`), FASES.length, `${arquivo}: nosso QR lê sempre`);
            if (process.env.DEBUG_FAIXA) console.log(arquivo, (r.escala * 100).toFixed(1) + '%', [...antes].map(([c, n]) => `${c.slice(0, 20)} ${n}->${depois.get(c) || 0}`).join(' | '));
        }
    });
}

// etiqueta-pedido-v1 (dono, 09/12/2026): o número do pedido inteiro vai embaixo do código, sem invadir a logomarca.
const temPdftotext = spawnSync('pdftotext', ['-v'], { stdio: 'ignore' }).status === 0;
test('pedido inteiro na faixa, embaixo do código; pedido longo diminui a letra e não invade a logo', { skip: !temPdftotext && 'sem pdftotext' }, async () => {
    const doc = await PDFDocument.create(); doc.addPage([100 * MM, 150 * MM]).drawRectangle({ x: 20, y: 20, width: 200, height: 300, color: rgb(0, 0, 0) });
    const original = Buffer.from(await doc.save());
    const ler = (buf) => { const f = path.join(pasta, `t${Date.now()}${Math.random()}.pdf`); fs.writeFileSync(f, buf); return spawnSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }).stdout; };
    const r = await sep.etiquetaComFaixa(original, 'SM G191', { canal: 'shopee-m', pedido: '261209DD91G191', aparar: false });
    const t = ler(r.buffer);
    assert.match(t, /SM G191/); assert.match(t, /Pedido 261209DD91G191/);
    const longo = await sep.etiquetaComFaixa(original, 'ML 1234', { canal: 'mercado-livre', pedido: '2000012345678901234567890', aparar: false });
    assert.match(ler(longo.buffer), /Pedido 2000012345678/);
});
