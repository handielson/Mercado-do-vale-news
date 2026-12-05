'use strict';
// codigo-separacao-v1 (pedido do dono 05/12/2026): "na etiqueta do TikTok e no comprovante não consigo identificar de
// quem é a venda". Um CÓDIGO CURTO DE SEPARAÇÃO, igual na etiqueta de envio (carimbado na Zebra) e no comprovante
// de conferência (Comprovante do Lenovo e via da ZJ), para casar os dois papéis com segurança.
//   Shopee M  "SM 44NR"  = fim do "ID pedido" (impresso na etiqueta da Shopee)
//   Shopee G  "SG 948"   = idem, conta G
//   M. Livre  "ML 69808" = os 5 dígitos que o próprio ML destaca em negrito no "Envio: 487361 69808"
//   TikTok    "TK 1569"  = fim do rastreio TikTok (impresso na etiqueta, ao lado do rastreio da transportadora)
// O código fica num registro (codigos-separacao.json, mesma pasta dos marcadores): a etiqueta, o comprovante e a via
// da ZJ do mesmo pedido pegam sempre o MESMO código, e dois pedidos diferentes dos últimos dias nunca recebem o mesmo
// (se o fim colidir, usa mais um caractere).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const os = require('os');

const PREFIXO = { 'shopee-m': 'SM', 'shopee-g': 'SG', 'mercado-livre': 'ML', tiktok: 'TK' };
const DIAS_GUARDADOS = 4;

const caminhoRegistro = (env = process.env) => env.MDV_CODIGOS_SEPARACAO || path.join(__dirname, 'codigos-separacao.json');

function lerRegistro(arquivo) {
    try { const r = JSON.parse(fs.readFileSync(arquivo, 'utf8')); return r && typeof r === 'object' && r.pedidos ? r : { pedidos: {} }; }
    catch { return { pedidos: {} }; }
}

function gravarRegistro(arquivo, registro, agora) {
    for (const [chave, item] of Object.entries(registro.pedidos)) {
        if (agora - Number(item.em || 0) > DIAS_GUARDADOS * 86400000) delete registro.pedidos[chave];
    }
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    const tmp = `${arquivo}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(registro));
    fs.renameSync(tmp, arquivo);
}

/** Só letras e números, maiúsculos (o que aparece impresso na etiqueta). */
const limpo = (v) => String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '');

/**
 * Código de separação do pedido. canal: 'shopee-m' | 'shopee-g' | 'mercado-livre' | 'tiktok'.
 * pedido: nº do pedido (chave do registro). base: o número impresso na etiqueta de onde sai o fim
 * (Shopee: o próprio pedido; ML: nº do envio; TikTok: rastreio). minimo: quantos caracteres do fim (padrão 4; ML 5).
 * Sem base, devolve o código já registrado para o pedido (ex.: via da ZJ antes da etiqueta) ou ''.
 */
function codigoSeparacao({ canal, pedido, base, minimo, env = process.env, agora = Date.now() }) {
    const prefixo = PREFIXO[canal];
    const chave = `${canal}:${limpo(pedido)}`;
    if (!prefixo || !limpo(pedido)) return '';
    const arquivo = caminhoRegistro(env);
    const registro = lerRegistro(arquivo);
    const ja = registro.pedidos[chave];
    if (ja?.codigo) return ja.codigo;
    const fonte = limpo(base);
    if (!fonte) return '';
    const usados = new Set(Object.entries(registro.pedidos).filter(([k]) => k !== chave).map(([, v]) => v.codigo));
    const inicio = Math.min(fonte.length, Math.max(3, Number(minimo) || (canal === 'mercado-livre' ? 5 : 4)));
    let codigo = '';
    for (let n = inicio; n <= fonte.length; n += 1) {
        codigo = `${prefixo} ${fonte.slice(-n)}`;
        if (!usados.has(codigo)) break;
    }
    if (usados.has(codigo)) codigo = `${prefixo} ${fonte}`; // fonte inteira (não deveria acontecer)
    registro.pedidos[chave] = { codigo, em: agora };
    try { gravarRegistro(arquivo, registro, agora); } catch { /* sem registro o código ainda sai igual nos dois papéis do mesmo processo */ }
    return codigo;
}

// ---------- carimbo na etiqueta de envio ----------
// Só num espaço EM BRANCO da etiqueta: renderiza a 1ª página, procura um retângulo sem nada impresso com 3 mm de
// folga de qualquer tinta (zona de silêncio dos códigos de barras) e 3 mm das bordas, e carimba ali. Se não houver
// espaço (ou der qualquer erro), a etiqueta sai exatamente como veio: o carimbo nunca impede a impressão.
// codigo-separacao-v2 (dono, 05/12): carimbo menor (30 x 9 mm; se não couber, 25 x 8) e NUNCA no bloco do destinatário.
const CAIXAS_MM = [[30, 9], [25, 8]];
// Zona proibida por canal, em mm a partir do canto de cima/esquerda da etiqueta (medida nas etiquetas reais de 04-05/12),
// cobrindo o bloco do destinatário inteiro (endereço longo de 4-5 linhas, linhas de recebedor/assinatura) com ~3 mm de margem.
// Etiqueta de outro tamanho (outro layout/transportadora) = sem carimbo, porque a zona não vale para ela.
const LAYOUTS = {
    // Jadlog/TikTok 105 x 148: células do destinatário (nome/endereço/recebedor e nome+QR) de 15,5 a 58,4 mm, até x = 66 mm
    tiktok: { paginaMm: [105.2, 148.3], proibidas: [[0, 12, 70, 61]] },
    // Mercado Livre 100 x 150: bloco do destinatário embaixo, da linha de 115,3 mm até o fim (nome, endereço, CEP, cidade, QR)
    'mercado-livre': { paginaMm: [100, 150], proibidas: [[0, 111, 100, 150]] },
    // Shopee 101,6 x 152,4: recebedor/assinatura (59-67 mm) + DESTINATÁRIO até a linha do remetente (100,6-106,2 mm)
    'shopee-m': { paginaMm: [101.6, 152.4], proibidas: [[0, 52, 101.6, 109]] },
    'shopee-g': { paginaMm: [101.6, 152.4], proibidas: [[0, 52, 101.6, 109]] },
};
const FOLGAS_MM = [6, 3]; // tenta longe de tudo; se não couber, com a folga mínima (zona de silêncio)
const FOLGA_MM = FOLGAS_MM[FOLGAS_MM.length - 1];
const BORDA_MM = 3;
const DPI_BUSCA = 50;

async function renderizarPrimeiraPagina(pdfBuffer, { exec = promisify(execFile) } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carimbo-'));
    try {
        const entrada = path.join(dir, 'e.pdf');
        fs.writeFileSync(entrada, pdfBuffer);
        await exec('gs', ['-q', '-dBATCH', '-dNOPAUSE', '-dSAFER', '-sDEVICE=pbmraw', `-r${DPI_BUSCA}`, '-dFirstPage=1', '-dLastPage=1',
            '-o', path.join(dir, 'p.pbm'), entrada], { timeout: 30000 });
        return require('./marklife-p50.cjs').parsePbm(fs.readFileSync(path.join(dir, 'p.pbm')));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Primeiro lugar (de cima para baixo, da esquerda para a direita) onde cabe a caixa: { xMm, yMm, wMm, hMm } ou null. */
function acharEspaco(pagina, dpi = DPI_BUSCA, caixas = CAIXAS_MM, folgas = FOLGAS_MM, proibidas = []) {
    const px = dpi / 25.4;
    const { width: W, height: H, rowBytes, data } = pagina;
    const borda = Math.round(BORDA_MM * px);
    // ocupado = tinta dilatada pela folga (quadrado) → livre = soma 2D
    const tinta = new Uint8Array(W * H);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if ((data[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1) tinta[y * W + x] = 1;
    const somaTinta = new Int32Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
        somaTinta[(y + 1) * (W + 1) + x + 1] = tinta[y * W + x] + somaTinta[y * (W + 1) + x + 1] + somaTinta[(y + 1) * (W + 1) + x] - somaTinta[y * (W + 1) + x];
    }
    const temTinta = (x0, y0, x1, y1) => { // [x0,x1) x [y0,y1), recortado na página
        x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
        if (x1 <= x0 || y1 <= y0) return false;
        return somaTinta[y1 * (W + 1) + x1] - somaTinta[y0 * (W + 1) + x1] - somaTinta[y1 * (W + 1) + x0] + somaTinta[y0 * (W + 1) + x0] > 0;
    };
    for (const [wMm, hMm] of caixas) for (const folgaMm of folgas) { // caixa maior primeiro; dentro dela, mais folga primeiro
        const folga = Math.round(folgaMm * px);
        const w = Math.ceil(wMm * px); const h = Math.ceil(hMm * px);
        for (let y = borda; y + h <= H - borda; y += 1) {
            for (let x = borda; x + w <= W - borda; x += 1) {
                const [bx0, by0, bx1, by1] = [x / px, y / px, x / px + wMm, y / px + hMm];
                if (proibidas.some(([zx0, zy0, zx1, zy1]) => bx0 < zx1 && bx1 > zx0 && by0 < zy1 && by1 > zy0)) continue;
                if (!temTinta(x - folga, y - folga, x + w + folga, y + h + folga)) return { xMm: bx0, yMm: by0, wMm, hMm, folgaMm };
            }
        }
    }
    return null;
}

/**
 * Carimba o código na 1ª página da etiqueta (PDF do marketplace já pronto para a Zebra).
 * Retorna { buffer, carimbado, espaco }. Nunca lança: em qualquer problema devolve a etiqueta original.
 */
async function carimbarEtiqueta(pdfBuffer, codigo, { canal, exec, log = console } = {}) {
    if (!codigo) return { buffer: pdfBuffer, carimbado: false };
    const layout = LAYOUTS[canal];
    if (!layout) return { buffer: pdfBuffer, carimbado: false, motivo: 'canal sem zona do destinatário definida' };
    try {
        const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
        const pdf = await PDFDocument.load(pdfBuffer);
        const page = pdf.getPage(0);
        if ((page.getRotation().angle || 0) % 360 !== 0) return { buffer: pdfBuffer, carimbado: false, motivo: 'página girada' };
        const mmPorPt = 25.4 / 72;
        const { width: wPt, height: hPt } = page.getSize();
        if (Math.abs(wPt * mmPorPt - layout.paginaMm[0]) > 3 || Math.abs(hPt * mmPorPt - layout.paginaMm[1]) > 3) {
            return { buffer: pdfBuffer, carimbado: false, motivo: `etiqueta ${Math.round(wPt * mmPorPt)}x${Math.round(hPt * mmPorPt)} mm: layout desconhecido` };
        }
        const espaco = acharEspaco(await renderizarPrimeiraPagina(pdfBuffer, { exec }), DPI_BUSCA, CAIXAS_MM, FOLGAS_MM, layout.proibidas);
        if (!espaco) return { buffer: pdfBuffer, carimbado: false, motivo: 'sem espaço em branco' };
        const mm = 72 / 25.4;
        const box = page.getMediaBox();
        const x = box.x + espaco.xMm * mm;
        const w = espaco.wMm * mm; const h = espaco.hMm * mm;
        const y = box.y + box.height - espaco.yMm * mm - h;
        const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
        let size = h * 0.72;
        while (size > 8 && bold.widthOfTextAtSize(codigo, size) > w - 6) size -= 0.5;
        page.drawRectangle({ x, y, width: w, height: h, color: rgb(1, 1, 1), borderColor: rgb(0, 0, 0), borderWidth: 1.5 });
        const tw = bold.widthOfTextAtSize(codigo, size);
        page.drawText(codigo, { x: x + (w - tw) / 2, y: y + (h - size * 0.72) / 2, size, font: bold, color: rgb(0, 0, 0) });
        return { buffer: Buffer.from(await pdf.save()), carimbado: true, espaco };
    } catch (e) {
        log.warn?.(`[CODIGO] etiqueta sem carimbo (${String(e.message).split('\n')[0]})`);
        return { buffer: pdfBuffer, carimbado: false, motivo: 'erro' };
    }
}

module.exports = { codigoSeparacao, carimbarEtiqueta, acharEspaco, caminhoRegistro, PREFIXO, CAIXAS_MM, FOLGA_MM, FOLGAS_MM, LAYOUTS };
