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
    // v4 (08/12): ML com QR vai para o branco grande entre o 2º código de barras e a linha do destinatário (115,3 mm)
    'mercado-livre': { paginaMm: [100, 150], proibidas: [[0, 111, 100, 150]], preferida: { zona: [3, 98.5, 97, 114.5], folgas: [2, 1.5] } },
    // Shopee 101,6 x 152,4: recebedor/assinatura (59-67 mm) + DESTINATÁRIO até a linha do remetente (100,6-106,2 mm)
    // codigo-separacao-v4 (dono, 08/12/2026, marcou na etiqueta): QR + código no branco à direita do REMETENTE
    // (entre o endereço do remetente e o nº embaixo dele). Só lá, com folga de 1,5/1 mm; sem espaço, volta para a regra de antes.
    'shopee-m': { paginaMm: [101.6, 152.4], proibidas: [[0, 52, 101.6, 109]], preferida: { zona: [48, 101.5, 99, 119.5], folgas: [1.5, 1] } },
    'shopee-g': { paginaMm: [101.6, 152.4], proibidas: [[0, 52, 101.6, 109]], preferida: { zona: [48, 101.5, 99, 119.5], folgas: [1.5, 1] } },
};
/** Fora da zona preferida = proibido (para o acharEspaco procurar só dentro dela). */
const foraDaZona = ([x0, y0, x1, y1], [W, H]) => [[0, 0, W, y0], [0, y1, W, H], [0, 0, x0, H], [x1, 0, W, H]];
// codigo-separacao-v3 (dono, 08/12/2026): QR de ~11-12 mm para o celular abrir o pedido (devolução: voltar ao estoque ou não).
// Link curto em MAIÚSCULAS (modo alfanumérico do QR = versão 2/3, módulo de ~0,4 mm na Zebra 203 dpi). O nginx manda
// /D/<código> para /admin/devolucao/<código>. Carimbo com QR = 34 x 12 mm (QR + código); se não couber, só o QR em 14 x 14
// (a etiqueta da Shopee não tem outro branco: cabe entre o logo e o QR dela, e o nº do pedido já está impresso);
// se nem isso, o carimbo de antes (só código).
const CAIXA_QR_MM = [34, 12];
const CAIXA_SO_QR_MM = [14, 14];
const LINK_QR = 'HTTPS://MERCADODOVALE.COM.BR/D/';
function linkDevolucao(canal, pedido) {
    const p = PREFIXO[canal]; const id = limpo(pedido);
    return p && id ? `${LINK_QR}${p}${id}` : '';
}
/** Desenha o QR (quadrados pretos, uma faixa por linha de módulos seguidos) com o canto de baixo/esquerda em (x, y). */
function desenharQr(page, texto, x, y, lado, rgb) {
    const q = require('qrcode').create(texto, { errorCorrectionLevel: 'M' });
    const n = q.modules.size; const m = lado / n;
    for (let r = 0; r < n; r += 1) {
        for (let c = 0; c < n; c += 1) {
            if (!q.modules.get(r, c)) continue;
            let fim = c; while (fim + 1 < n && q.modules.get(r, fim + 1)) fim += 1;
            page.drawRectangle({ x: x + c * m, y: y + lado - (r + 1) * m, width: (fim - c + 1) * m + 0.05, height: m + 0.05, color: rgb(0, 0, 0) });
            c = fim;
        }
    }
    return n;
}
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
async function carimbarEtiquetaAntigo(pdfBuffer, codigo, { canal, pedido = '', exec, log = console } = {}) {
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
        const link = linkDevolucao(canal, pedido);
        const pagina = await renderizarPrimeiraPagina(pdfBuffer, { exec });
        // v4: primeiro o lugar que o dono escolheu (QR + código); depois a busca de antes
        const pref = link && layout.preferida ? acharEspaco(pagina, DPI_BUSCA, [CAIXA_QR_MM], layout.preferida.folgas, foraDaZona(layout.preferida.zona, layout.paginaMm)) : null;
        const espaco = pref || acharEspaco(pagina, DPI_BUSCA, link ? [CAIXA_QR_MM, CAIXA_SO_QR_MM, ...CAIXAS_MM] : CAIXAS_MM, FOLGAS_MM, layout.proibidas);
        if (!espaco) return { buffer: pdfBuffer, carimbado: false, motivo: 'sem espaço em branco' };
        const mm = 72 / 25.4;
        const box = page.getMediaBox();
        const x = box.x + espaco.xMm * mm;
        const w = espaco.wMm * mm; const h = espaco.hMm * mm;
        const y = box.y + box.height - espaco.yMm * mm - h;
        const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
        const comQr = Boolean(link) && [CAIXA_QR_MM, CAIXA_SO_QR_MM].some(([cw, ch]) => espaco.wMm === cw && espaco.hMm === ch);
        const soQr = comQr && espaco.wMm === CAIXA_SO_QR_MM[0];
        // v4: com QR o carimbo NÃO tem moldura preta: a moldura colada no QR tirava a zona branca dele e o celular não lia
        // (teste 08/12 na etiqueta real a 203 dpi). Sem moldura, o branco do carimbo + a folga da tinta em volta viram a zona do QR.
        page.drawRectangle({ x, y, width: w, height: h, color: rgb(1, 1, 1), ...(comQr ? {} : { borderColor: rgb(0, 0, 0), borderWidth: 1.5 }) });
        // com QR: QR de 11 mm à esquerda (0,5 mm de branco do próprio carimbo) e o código menor à direita
        const lado = comQr ? h - 1 * mm : 0;
        if (comQr) desenharQr(page, link, x + 0.5 * mm, y + 0.5 * mm, lado, rgb);
        if (!soQr) {
            const tx0 = comQr ? x + lado + 1.5 * mm : x; const tw0 = comQr ? w - lado - 2 * mm : w;
            let size = comQr ? h * 0.5 : h * 0.72;
            while (size > 8 && bold.widthOfTextAtSize(codigo, size) > tw0 - (comQr ? 2 : 6)) size -= 0.5;
            const tw = bold.widthOfTextAtSize(codigo, size);
            page.drawText(codigo, { x: tx0 + (tw0 - tw) / 2, y: y + (h - size * 0.72) / 2, size, font: bold, color: rgb(0, 0, 0) });
        }
        return { buffer: Buffer.from(await pdf.save()), carimbado: true, espaco, qr: comQr, link: comQr ? link : '' };
    } catch (e) {
        log.warn?.(`[CODIGO] etiqueta sem carimbo (${String(e.message).split('\n')[0]})`);
        return { buffer: pdfBuffer, carimbado: false, motivo: 'erro' };
    }
}

// ---------- etiqueta-faixa-v1 (dono, 08/12/2026 20:27): formato fixo com faixa de 14 mm no topo ----------
// Em vez de procurar espaço em branco (falhou na Shopee "PAC/Correios com DANFE simplificado", pedido 261209DD91G191),
// a etiqueta original ENCOLHE proporcionalmente para caber abaixo de uma faixa de 14 mm (página inteira: s = (H - 14 mm) / H,
// Shopee 152,4 mm → 90,8%), centralizada, nada cortado. Antes de encolher sai só o papel em BRANCO em volta (gs bbox + 0,5 mm):
// com a página inteira o código da NF-e (44 dígitos) da TikTok parava de ler a 203 dpi; aparando, Shopee fica ~96%,
// ML 90,9% (já vem sem margem) e TikTok ~95,5% (o que já saía era 95,1%, pelo fit-to-page). Na faixa:
// QR 11 x 11 mm em (4; 1,8) mm (nada desenhado a menos de 1,6 mm = 4 módulos), o código de separação em Helvetica Bold 9 pt
// em x = 19 mm (base em 8,6 mm) e a logomarca P&B (etiqueta-logo-mdv-pb.png, feita do public/brand/mercado-do-vale-logo.png
// com limiar 170) com 11 mm de altura, à direita com 4 mm de margem. Vale para qualquer tamanho de etiqueta (conta pela página).
// TikTok (105,2 mm, mais largo que o rolo de 100 mm): a página nova é o próprio rolo 100 x 150 (faixa em mm de verdade),
// senão o fit-to-page da impressão reduziria mais 5% em cima da faixa e o código da NF-e parava de ler.
// Só a 1ª página muda (ML: a 2ª página segue igual). Interruptor (padrão DESLIGADO = carimbo antigo):
//   MDV_ETIQUETA_FAIXA=1 / 0 no ambiente do serviço (vale depois de reiniciar), ou, sem a variável, o arquivo
//   etiqueta-faixa.json {"ligado": true} na pasta do registro de códigos (lido a cada etiqueta, sem reiniciar).
// Qualquer erro no formato novo = cai no carimbo antigo (e esse, em erro, devolve a etiqueta como veio).
const FAIXA_MM = 14;
const ROLO_MM = [100, 150]; // rolo da Zebra ZD220 (printer-driver.cjs: Custom.100x150mm, fit-to-page)
// etiqueta-pedido-v1 (dono, 09/12/2026): o código de separação sobe um pouco e o número do pedido inteiro vai embaixo dele (achar o pedido sem ler o QR).
const FAIXA = { qr: { x: 4, y: 1.8, lado: 11 }, texto: { x: 19, base: 7.2, size: 9 }, pedido: { base: 10.6, size: 7, min: 5 }, marca: { base: 13.2, size: 4.5 }, logo: { altura: 11, margem: 4, y: 1.8 } };
const LOGO_PB = path.join(__dirname, 'etiqueta-logo-mdv-pb.png');
const SIM = new Set(['1', 'true', 'sim', 'on', 'ligado']);
const NAO = new Set(['0', 'false', 'nao', 'não', 'off', 'desligado']);
const arquivoInterruptor = (env = process.env) => env.MDV_ETIQUETA_FAIXA_ARQUIVO || path.join(path.dirname(caminhoRegistro(env)), 'etiqueta-faixa.json');
/** O formato com faixa está ligado? formato: 'faixa' | 'antigo' força (teste); senão variável de ambiente; senão arquivo. */
function formatoFaixaLigado({ formato, env = process.env } = {}) {
    if (formato === 'faixa') return true;
    if (formato === 'antigo') return false;
    const v = String(env.MDV_ETIQUETA_FAIXA ?? '').trim().toLowerCase();
    if (SIM.has(v)) return true;
    if (NAO.has(v)) return false;
    try { return JSON.parse(fs.readFileSync(arquivoInterruptor(env), 'utf8'))?.ligado === true; } catch { return false; }
}

const MARGEM_TINTA_MM = 0.5; // >= 0,45 mm: a tinta da etiqueta fica a >= 1,6 mm do QR (4 módulos)
/** Retângulo com tinta da 1ª página (pontos, a partir do canto de baixo/esquerda da página), pelo gs -sDEVICE=bbox. */
async function areaComTinta(pdfBuffer, { exec = promisify(execFile) } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'faixa-'));
    try {
        const entrada = path.join(dir, 'e.pdf');
        fs.writeFileSync(entrada, pdfBuffer);
        const r = await exec('gs', ['-q', '-dBATCH', '-dNOPAUSE', '-dSAFER', '-sDEVICE=bbox', '-dFirstPage=1', '-dLastPage=1', entrada], { timeout: 30000 });
        const m = /%%HiResBoundingBox:\s*([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)/.exec(`${r?.stderr || ''}\n${r?.stdout || ''}`);
        if (!m) return null;
        const [x0, y0, x1, y1] = m.slice(1).map(Number);
        return x1 - x0 > 50 && y1 - y0 > 50 ? { x0, y0, x1, y1 } : null;
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Monta a 1ª página no formato com faixa. Retorna { buffer, carimbado: true, formato: 'faixa', escala, link }. Lança em erro. */
async function etiquetaComFaixa(pdfBuffer, codigo, opcoes = {}) {
    const { canal, pedido = '', marca = '' } = opcoes;
    const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
    const mm = 72 / 25.4;
    const pdf = await PDFDocument.load(pdfBuffer);
    const original = pdf.getPage(0);
    if ((original.getRotation().angle || 0) % 360 !== 0) throw new Error('página girada');
    const caixa = original.getCropBox();
    const w0 = caixa.width; const h0 = caixa.height;
    if (!(w0 > 100 && h0 > FAIXA_MM * mm * 3)) throw new Error(`página de ${Math.round(w0 / mm)}x${Math.round(h0 / mm)} mm`);
    // Etiqueta mais larga que o rolo da Zebra (TikTok/Jadlog 105,2 x 148,3): a página nova já é o rolo (100 x 150 mm),
    // senão o fit-to-page da impressão encolheria tudo de novo (95%) e o código de barras da NF-e (44 dígitos) não leria.
    const noRolo = w0 / mm > ROLO_MM[0] + 2;
    const W = noRolo ? ROLO_MM[0] * mm : w0; const H = noRolo ? ROLO_MM[1] * mm : h0;
    // Só o papel em branco em volta sai (o que tem tinta, + 0,5 mm, fica inteiro): a etiqueta encolhe menos e os
    // códigos de barras continuam do tamanho que liam. Sem gs (ou erro), usa a página inteira (s = (H - 14 mm) / H).
    let area = { x0: 0, y0: 0, x1: w0, y1: h0 };
    if (opcoes.aparar !== false) {
        try {
            const t = await areaComTinta(pdfBuffer, opcoes);
            if (t) {
                const m = MARGEM_TINTA_MM * mm;
                area = { x0: Math.max(0, t.x0 - m), y0: Math.max(0, t.y0 - m), x1: Math.min(w0, t.x1 + m), y1: Math.min(h0, t.y1 + m) };
            }
        } catch { /* página inteira */ }
    }
    const aw = area.x1 - area.x0; const ah = area.y1 - area.y0;
    const s = Math.min(1, W / aw, (H - FAIXA_MM * mm) / ah);
    const embutida = await pdf.embedPage(original, { left: caixa.x + area.x0, bottom: caixa.y + area.y0, right: caixa.x + area.x1, top: caixa.y + area.y1 });
    const page = pdf.insertPage(0, [W, H]);
    pdf.removePage(1);
    page.drawPage(embutida, { x: (W - aw * s) / 2, y: (H - FAIXA_MM * mm - ah * s) / 2, xScale: s, yScale: s });
    const link = linkDevolucao(canal, pedido);
    if (link) desenharQr(page, link, FAIXA.qr.x * mm, H - (FAIXA.qr.y + FAIXA.qr.lado) * mm, FAIXA.qr.lado * mm, rgb);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const logo = await pdf.embedPng(fs.readFileSync(LOGO_PB));
    const lh = FAIXA.logo.altura * mm; const lw = lh * logo.width / logo.height;
    page.drawText(codigo, { x: FAIXA.texto.x * mm, y: H - FAIXA.texto.base * mm, size: FAIXA.texto.size, font: bold, color: rgb(0, 0, 0) });
    // etiqueta-pedido-v1: pedido inteiro; diminui a letra até caber antes da logomarca (mínimo 5 pt; ainda maior, corta no fim)
    const ped = String(pedido || '').replace(/\s+/g, ' ').trim();
    if (ped) {
        const livre = W - FAIXA.logo.margem * mm - lw - 2 * mm - FAIXA.texto.x * mm;
        let sz = FAIXA.pedido.size; let t = `Pedido ${ped}`;
        while (sz > FAIXA.pedido.min && bold.widthOfTextAtSize(t, sz) > livre) sz -= 0.5;
        while (t.length > 8 && bold.widthOfTextAtSize(t, sz) > livre) t = t.slice(0, -1);
        page.drawText(t, { x: FAIXA.texto.x * mm, y: H - FAIXA.pedido.base * mm, size: sz, font: bold, color: rgb(0, 0, 0) });
    }
    if (marca) page.drawText(marca, { x: FAIXA.texto.x * mm, y: H - FAIXA.marca.base * mm, size: FAIXA.marca.size, font: bold, color: rgb(0, 0, 0) });
    page.drawImage(logo, { x: W - FAIXA.logo.margem * mm - lw, y: H - FAIXA.logo.y * mm - lh, width: lw, height: lh });
    return { buffer: Buffer.from(await pdf.save()), carimbado: true, formato: 'faixa', escala: s, pagina: [W / mm, H / mm], area, qr: Boolean(link), link };
}

/**
 * Entrada única dos agentes (Shopee M/G, Mercado Livre, TikTok): formato com faixa se ligado, senão o carimbo antigo.
 * Mesmo contrato de sempre: retorna { buffer, carimbado, ... } e nunca lança.
 */
async function carimbarEtiqueta(pdfBuffer, codigo, opcoes = {}) {
    if (codigo && formatoFaixaLigado(opcoes)) {
        try { return await etiquetaComFaixa(pdfBuffer, codigo, opcoes); }
        catch (e) { (opcoes.log || console).warn?.(`[CODIGO] formato com faixa falhou, vai o carimbo antigo (${String(e.message).split('\n')[0]})`); }
    }
    return carimbarEtiquetaAntigo(pdfBuffer, codigo, opcoes);
}

// codigo-no-aviso-v1 (dono, 08/12/2026): o aviso do grupo de marketplaces mostra o MESMO código da etiqueta.
// ML/TikTok: o aviso sai pela fila da API, então o agente manda o código já calculado para POST /api/marketplace-group/codigo.
// Nunca lança erro e tem tempo curto: o aviso nunca atrapalha a impressão.
function criarAvisoCodigo({ apiUrl, syncKey, requestFetch = global.fetch, logger = console } = {}) {
    let origem = '';
    try { const u = new URL(String(apiUrl || '')); if (u.protocol === 'https:') origem = u.origin; } catch { /* sem API: não avisa */ }
    return async ({ channel, order, ids = [], codigo } = {}) => {
        if (!origem || !syncKey || !codigo || !order || typeof requestFetch !== 'function') return false;
        try {
            const r = await requestFetch(`${origem}/api/marketplace-group/codigo`, {
                method: 'POST', redirect: 'error', headers: { 'x-sync-key': syncKey, 'Content-Type': 'application/json' },
                body: JSON.stringify({ channel, order: String(order), ids: ids.map((x) => String(x || '')).filter(Boolean), codigo }),
                signal: AbortSignal.timeout(15000),
            });
            return Boolean(r && r.ok);
        } catch (e) { logger.warn?.(`[GRUPO VENDAS] Código não enviado (${order}): ${e.message || e}`); return false; }
    };
}

module.exports = { criarAvisoCodigo, codigoSeparacao, carimbarEtiqueta, acharEspaco, caminhoRegistro, PREFIXO, CAIXAS_MM, FOLGA_MM, FOLGAS_MM, LAYOUTS,
    linkDevolucao, CAIXA_QR_MM, CAIXA_SO_QR_MM, LINK_QR, // codigo-separacao-v3
    carimbarEtiquetaAntigo, etiquetaComFaixa, formatoFaixaLigado, arquivoInterruptor, FAIXA_MM, FAIXA, LOGO_PB, ROLO_MM, areaComTinta }; // etiqueta-faixa-v1
