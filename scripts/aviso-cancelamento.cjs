'use strict';
// cancel-after-print-v1 (07/12/2026, pedido do dono): "tenho no Mercado Livre 2 pedidos que foram cancelados. Preciso que saia
// nas impressoras e no WhatsApp esses cancelamentos, quando a etiqueta já foi impressa, tanto para não enviar como para voltar o estoque."
// Aviso "CANCELADO — NÃO ENVIAR" na Comprovante (Lenovo, mesmo papel e área útil do comprovante de conferência: página de
// 100 mm, conteúdo de 17 a 83 mm, altura do conteúdo) e a via complementar na ZJ-9200 (zj-comprovantes.cjs, regras dela).
// Conteúdo: o código de separação grande (o MESMO da etiqueta, pelo registro codigos-separacao.json), canal, pedido/envio,
// itens com quantidade e local de estoque, e "Separe o pacote, não envie, devolva os itens à prateleira".
// UMA vez por pedido: diário em cancelamentos_printed/ (gravado ANTES de mandar para a impressora: queda no meio nunca
// imprime de novo, igual aos outros agentes) + confirmação para a API (que libera o aviso da Marta com o código certo).
const fs = require('fs');
const path = require('path');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const { printableText, wrapText } = require('./shopee-separation-summary.cjs');

const MM_TO_PT = 72 / 25.4;
const DOT = 72 / 203;
const DIVISOR = '----------------------------';
const S = { banner: 24, banner2: 18, canal: 13, pedido: 15, body: 10.5, item: 11, local: 11, passo: 12, small: 10, assinatura: 11 };
const INSTRUCOES = ['1. Separe o pacote.', '2. Não envie.', '3. Devolva os itens à prateleira.'];

const quando = (iso) => {
    const t = Date.parse(String(iso || ''));
    return Number.isFinite(t) ? new Date(t).toLocaleString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-';
};
const fit = (text, font, size, min, width) => { let s = size; while (s > min && font.widthOfTextAtSize(text, s) > width) s -= 0.5; return s; };
const semEmoji = (t) => printableText(String(t || '').replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ''));

/** Código de separação do aviso: o do registro (o mesmo carimbado na etiqueta); sem registro, o de reserva da API. */
function codigoDoAviso(a, { codigoSeparacao = require('./codigo-separacao.cjs').codigoSeparacao } = {}) {
    try {
        const c = codigoSeparacao({ canal: a.canal_codigo, pedido: a.pedido_codigo || a.pedido, base: a.codigo_base });
        if (c) return c;
    } catch { /* sem registro: usa o de reserva */ }
    return String(a.codigo_reserva || '');
}

/** Dados do PDF a partir do aviso da API + locais do estoque ({ SKU: { stockLocation, stockTotal } }). */
function dadosDoAviso(a, codigo, locais = {}) {
    const envioRotulo = a.canal === 'tiktok' ? 'Pacote TikTok' : a.canal === 'mercado_livre' ? 'Envio ML' : 'Envio';
    return {
        canalNome: String(a.canal_nome || a.canal || 'MARKETPLACE').toUpperCase(),
        codigo,
        pedido: a.pedido,
        envio: a.envio && a.envio !== a.pedido ? `${envioRotulo}: ${a.envio}` : '',
        etiquetaEm: quando(a.etiqueta_em),
        canceladoEm: quando(a.cancelado_em),
        estoque: (a.estoque?.linhas || []).map(semEmoji).filter(Boolean),
        itens: (a.itens || []).map((i) => {
            const info = locais[String(i.sku || '').toUpperCase()];
            const loc = info && typeof info === 'object' ? info : { stockLocation: info };
            return { name: i.nome || 'Produto', sku: i.sku || '', variacao: i.variacao || '', quantity: Math.max(1, Number(i.qtd) || 1),
                stockLocation: loc.stockLocation || 'Nao consultado', stockTotal: Number.isFinite(Number(loc.stockTotal)) && loc.stockTotal !== null ? Number(loc.stockTotal) : null };
        }),
    };
}

/**
 * PDF do aviso. format: { widthMm, heightMm (0 = contínuo), marginXMm, marginYMm, bottomFeedMm, heightRound: 'mm'|'dot', divisor, footerLines }
 * (o mesmo formato do comprovante de conferência: FORMATS.comprovante na Comprovante, formatoConferenciaZj na ZJ).
 */
async function createAvisoCancelamentoPdf(d, format) {
    const pdf = await PDFDocument.create();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const black = rgb(0, 0, 0); const white = rgb(1, 1, 1);
    const W = format.widthMm * MM_TO_PT;
    const mx = format.marginXMm * MM_TO_PT; const my = format.marginYMm * MM_TO_PT;
    const left = mx; const right = W - mx; const cw = right - left;
    const blocks = [];
    const textLines = (lines, font, size, lh, indent = 0) => ({ height: lines.length * lh,
        draw: (page, top) => lines.forEach((line, i) => page.drawText(line, { x: left + indent, y: top - i * lh - size, size, font, color: black })) });

    // 1) faixa preta "CANCELADO / NÃO ENVIAR" com um X de cada lado
    const xBox = 16;
    const t1 = 'CANCELADO'; const t2 = 'NÃO ENVIAR';
    const s1 = fit(t1, bold, S.banner, 14, cw - 2 * xBox - 30);
    const s2 = fit(t2, bold, S.banner2, 12, cw - 2 * xBox - 30);
    const bannerH = s1 + s2 + 22;
    blocks.push({ height: bannerH + 8, draw: (page, top) => {
        const y0 = top - bannerH;
        page.drawRectangle({ x: left, y: y0, width: cw, height: bannerH, color: black });
        for (const cx of [left + 6 + xBox / 2, right - 6 - xBox / 2]) {
            const cy = y0 + bannerH / 2; const h = xBox / 2;
            page.drawLine({ start: { x: cx - h, y: cy - h }, end: { x: cx + h, y: cy + h }, thickness: 3, color: white });
            page.drawLine({ start: { x: cx - h, y: cy + h }, end: { x: cx + h, y: cy - h }, thickness: 3, color: white });
        }
        const w1 = bold.widthOfTextAtSize(t1, s1); const w2 = bold.widthOfTextAtSize(t2, s2);
        page.drawText(t1, { x: left + (cw - w1) / 2, y: top - 8 - s1 * 0.8, size: s1, font: bold, color: white });
        page.drawText(t2, { x: left + (cw - w2) / 2, y: top - 8 - s1 - 6 - s2 * 0.8, size: s2, font: bold, color: white });
    } });

    // 2) código de separação grande (o mesmo da etiqueta)
    const codigo = printableText(d.codigo);
    if (codigo) {
        const [legenda] = wrapText('SEPARAÇÃO - igual na etiqueta', bold, S.small, cw, 1);
        const tam = fit(codigo, bold, 30, 14, cw - 12);
        const caixaH = tam + 14;
        blocks.push({ height: S.small + 4 + caixaH + 6, draw: (page, top) => {
            page.drawText(legenda, { x: left, y: top - S.small, size: S.small, font: bold, color: black });
            const y0 = top - S.small - 4 - caixaH;
            page.drawRectangle({ x: left, y: y0, width: cw, height: caixaH, borderColor: black, borderWidth: 2.2 });
            const tw = bold.widthOfTextAtSize(codigo, tam);
            page.drawText(codigo, { x: left + (cw - tw) / 2, y: y0 + (caixaH - tam * 0.72) / 2, size: tam, font: bold, color: black });
        } });
    }

    // 3) canal, pedido, envio, horários
    blocks.push(textLines(wrapText(d.canalNome, bold, S.canal, cw, 1), bold, S.canal, S.canal + 4));
    const pedidoTxt = `PEDIDO: ${printableText(d.pedido) || '-'}`;
    const ps = fit(pedidoTxt, bold, S.pedido, 11, cw);
    blocks.push(textLines(wrapText(pedidoTxt, bold, ps, cw, 2), bold, ps, ps + 4));
    if (d.envio) blocks.push(textLines(wrapText(d.envio, bold, S.body, cw, 2), bold, S.body, S.body + 3));
    blocks.push(textLines([`Etiqueta impressa: ${d.etiquetaEm}`, `Cancelado: ${d.canceladoEm}`].flatMap((t) => wrapText(t, regular, S.body, cw, 1)), regular, S.body, S.body + 3));
    blocks.push({ height: 8, draw: (page, top) => page.drawLine({ start: { x: left, y: top - 4 }, end: { x: right, y: top - 4 }, thickness: 0.8, color: black }) });

    // 4) itens com quantidade e local do estoque (para onde devolver)
    const itens = d.itens?.length ? d.itens : [{ name: 'Item nao informado', sku: '', quantity: 1, stockLocation: 'Nao consultado', stockTotal: null }];
    const units = itens.reduce((s, i) => s + i.quantity, 0);
    blocks.push(textLines([`DEVOLVER (${units} ${units === 1 ? 'UNIDADE' : 'UNIDADES'})`].flatMap((t) => wrapText(t, bold, S.item, cw, 2)), bold, S.item, S.item + 4));
    for (const it of itens) {
        const nome = wrapText(`${it.quantity}x ${it.name}${it.variacao ? ` (${it.variacao})` : ''}`, bold, S.item, cw, Number.POSITIVE_INFINITY);
        const sku = wrapText(`SKU: ${printableText(it.sku) || '-'}`, regular, S.small, cw - 6, 2);
        const inner = cw - 10;
        const loc = wrapText(`LOCAL: ${it.stockLocation}`, bold, S.local, inner, 6);
        const tot = it.stockTotal === null ? [] : wrapText(`ESTOQUE TOTAL: ${Math.max(0, Math.round(it.stockTotal))} un.`, bold, S.small, inner, 1);
        const nomeH = nome.length * (S.item + 2.5); const skuH = sku.length * (S.small + 2);
        const boxH = loc.length * (S.local + 2.5) + tot.length * (S.small + 2.5) + 8;
        blocks.push({ height: nomeH + skuH + 3 + boxH + 7, draw: (page, top) => {
            let y = top;
            for (const l of nome) { page.drawText(l, { x: left, y: y - S.item, size: S.item, font: bold, color: black }); y -= S.item + 2.5; }
            for (const l of sku) { page.drawText(l, { x: left + 6, y: y - S.small, size: S.small, font: regular, color: black }); y -= S.small + 2; }
            y -= 3;
            page.drawRectangle({ x: left, y: y - boxH, width: cw, height: boxH, borderColor: black, borderWidth: 1.3 });
            y -= 4;
            for (const l of loc) { page.drawText(l, { x: left + 5, y: y - S.local, size: S.local, font: bold, color: black }); y -= S.local + 2.5; }
            for (const l of tot) { page.drawText(l, { x: left + 5, y: y - S.small, size: S.small, font: bold, color: black }); y -= S.small + 2.5; }
        } });
    }

    // 5) o que fazer (quadro grosso)
    const passos = INSTRUCOES.flatMap((t) => wrapText(t, bold, S.passo, cw - 12, 2));
    const passosH = 8 + (S.passo + 4) + passos.length * (S.passo + 4) + 6;
    blocks.push({ height: passosH + 8, draw: (page, top) => {
        page.drawRectangle({ x: left, y: top - passosH, width: cw, height: passosH, borderColor: black, borderWidth: 2.2 });
        let y = top - 8;
        page.drawText('O QUE FAZER', { x: left + 6, y: y - S.passo, size: S.passo, font: bold, color: black }); y -= S.passo + 4;
        for (const l of passos) { page.drawText(l, { x: left + 6, y: y - S.passo, size: S.passo, font: bold, color: black }); y -= S.passo + 4; }
    } });

    // 6) estoque (já voltou no sistema / proposta para o dono)
    const est = d.estoque.flatMap((t) => wrapText(t, bold, S.body, cw, 3));
    if (est.length) blocks.push(textLines(est, bold, S.body, S.body + 3));

    // 7) assinatura de quem devolveu
    const linha = (prefixo) => { let l = prefixo; while (bold.widthOfTextAtSize(`${l}_`, S.assinatura) <= cw) l += '_'; return l; };
    blocks.push({ height: 14 + S.assinatura + 13 + S.small, draw: (page, top) => {
        page.drawText(linha('Devolvido por: '), { x: left, y: top - 14 - S.assinatura, size: S.assinatura, font: bold, color: black });
        page.drawText('Data: ____/____   Hora: ____:____', { x: left, y: top - 14 - S.assinatura - 14, size: S.small, font: regular, color: black });
    } });
    const footer = [...(format.footerLines || []).map((t) => ({ t, font: regular })), ...(format.divisor ? [{ t: DIVISOR, font: bold }] : [])];
    if (footer.length) blocks.push({ height: 8 + footer.length * (S.small + 4), draw: (page, top) => footer.forEach(({ t, font }, i) => {
        const [l] = wrapText(t, font, S.small, cw, 1); const w = font.widthOfTextAtSize(l, S.small);
        page.drawText(l, { x: left + (cw - w) / 2, y: top - 8 - (i + 1) * (S.small + 4) + 4, size: S.small, font, color: black });
    }) });

    // bobina contínua: uma página só, altura do conteúdo (mm inteiro na Comprovante; ponto de 203 dpi na ZJ)
    const contentPt = blocks.reduce((s, b) => s + b.height, 0);
    const totalPt = contentPt + 2 * my + (Number(format.bottomFeedMm) || 0) * MM_TO_PT;
    let H = format.heightRound === 'dot' ? Math.ceil(totalPt / DOT - 1e-6) * DOT : Math.ceil(totalPt / MM_TO_PT - 1e-6) * MM_TO_PT;
    if (Number(format.heightMm) > 0) H = Math.max(H, format.heightMm * MM_TO_PT); // etiqueta: pelo menos a altura dela
    const page = pdf.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: white });
    let y = H - my;
    for (const b of blocks) { b.draw(page, y); y -= b.height; }
    const buffer = Buffer.from(await pdf.save());
    buffer.paper = { widthMm: format.widthMm, heightMm: Math.round((H / MM_TO_PT) * 1000) / 1000 };
    return buffer;
}

function lerDiario(arq) { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } }
function gravarDiario(arq, registro) {
    const tmp = `${arq}.tmp`;
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(registro)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, arq);
}
const nomeSeguro = (ref) => String(ref).replace(/[^\w.-]+/g, '_').slice(0, 120);

function createCancelamentoRequest({ apiUrl, syncKey, requestFetch = globalThis.fetch }) {
    const base = new URL(apiUrl);
    if (base.protocol !== 'https:' || base.username || base.password) throw new Error('Origem HTTPS da API invalida.');
    return async (route, { body } = {}) => {
        const res = await requestFetch(`${base.origin}/api/marketplace-cancel${route}`, { method: body ? 'POST' : 'GET', redirect: 'error',
            headers: { 'x-sync-key': syncKey, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error(`Cancelamentos ${route}: HTTP ${res.status}`);
        return res.json();
    };
}

/**
 * Uma rodada da Comprovante. Dependências injetáveis (teste):
 * request(route, {body}); getSettings() → { shopee_printer_a4 }; getStockLocations(skus); print(pdf, opções); prepareSummaryPrinter(impressora, w, h)
 */
async function rodadaCancelamentos({ request, getSettings, getStockLocations, print, prepareSummaryPrinter, directory, journalDirectory,
    codigo = codigoDoAviso, logger = console }) {
    const { avisos = [] } = (await request('/print-feed')) || {};
    fs.mkdirSync(journalDirectory, { recursive: true });
    const out = { impressos: 0, confirmados: 0 };
    let settings = null;
    for (const a of avisos) {
        const arq = path.join(journalDirectory, `${nomeSeguro(a.ref)}.json`);
        let reg = lerDiario(arq);
        if (reg?.status === 'confirmado') continue;
        if (reg?.status === 'enviando') { logger.warn(`[CANCELAMENTO] Conferir impressão: ${a.ref} tem tentativa sem confirmação (não imprime de novo).`); continue; }
        if (!reg) {
            settings ||= await getSettings();
            const impressora = String(settings?.shopee_printer_a4 || '').trim();
            if (!impressora) throw new Error('Configure a impressora de comprovante (Comprovante).');
            const cod = codigo(a);
            let locais = {};
            const skus = (a.itens || []).map((i) => i.sku).filter(Boolean);
            if (skus.length && getStockLocations) { try { locais = await getStockLocations(skus); } catch { logger.warn('[CANCELAMENTO] local do estoque indisponível.'); } }
            const { FORMATS } = require('./comprovante-conferencia.cjs');
            const buffer = await createAvisoCancelamentoPdf(dadosDoAviso(a, cod, locais), FORMATS.comprovante);
            fs.mkdirSync(directory, { recursive: true });
            const pdfFile = path.join(directory, `CANCELADO-${nomeSeguro(`${a.canal}-${a.envio || a.pedido}`)}.pdf`);
            fs.writeFileSync(pdfFile, buffer, { mode: 0o600 });
            reg = { ref: a.ref, codigo: cod, status: 'enviando', em: new Date().toISOString() };
            gravarDiario(arq, reg); // ANTES de imprimir: queda no meio nunca imprime de novo
            const { summaryPaperMm } = require('./mercado-livre-print-core.cjs');
            await print(pdfFile, await prepareSummaryPrinter(impressora, ...(await summaryPaperMm(buffer))));
            reg = { ...reg, status: 'impresso', impressoEm: new Date().toISOString() };
            gravarDiario(arq, reg);
            out.impressos += 1;
            logger.log(`[CANCELAMENTO] aviso impresso na Comprovante: ${a.ref} (${cod || 'sem código'})`);
        }
        await request('/print-ack', { body: { ref: a.ref, codigo: reg.codigo, impressora: 'comprovante', ok: true } });
        gravarDiario(arq, { ...reg, status: 'confirmado' });
        out.confirmados += 1;
    }
    return out;
}

function startCancelamentoPrintAgent({ apiUrl, syncKey, getSettings, getStockLocations,
    directory = path.join(__dirname, 'Etiquetas de envio'), journalDirectory = path.join(__dirname, 'cancelamentos_printed'),
    request = createCancelamentoRequest({ apiUrl, syncKey }), print = (...args) => require('./printer-driver.cjs').print(...args),
    prepareSummaryPrinter = (...args) => require('./mercado-livre-print-agent.cjs').prepareMercadoLivreSummaryPrinter(...args),
    logger = console, intervalMs = 120000 } = {}) {
    if (!syncKey) throw new Error('Chave da API ausente para os avisos de cancelamento.');
    let running = false;
    const tick = async () => {
        if (running) return;
        running = true;
        try { await rodadaCancelamentos({ request, getSettings, getStockLocations, print, prepareSummaryPrinter, directory, journalDirectory, logger }); }
        catch (e) { logger.error('[CANCELAMENTO]', e.message); }
        finally { running = false; }
    };
    logger.log('[CANCELAMENTO] avisos de pedido cancelado com etiqueta impressa: consulta a cada 2 minutos.');
    setTimeout(() => void tick(), 20000);
    const timer = setInterval(() => void tick(), intervalMs);
    return { tick, stop: () => clearInterval(timer) };
}

module.exports = { createAvisoCancelamentoPdf, dadosDoAviso, codigoDoAviso, rodadaCancelamentos, startCancelamentoPrintAgent, createCancelamentoRequest, INSTRUCOES, DIVISOR };
