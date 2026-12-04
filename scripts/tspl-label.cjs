'use strict';
// tspl-label-v1: converte PDF para TSPL (impressoras de etiqueta tipo ZJiang ZJ-9200, TSC e parecidas, 203 dpi).
// O desenho vai como BITMAP; o tamanho e o tipo do papel (contínuo, etiqueta com espaço, marca preta),
// densidade, velocidade e deslocamento vêm do "perfil de papel" (ver impressao-config.cjs).
// Se o PDF for maior que a área útil do papel, ele é renderizado de novo numa resolução menor para caber
// (nunca aumenta). Em papel contínuo com altura 0, a altura acompanha o conteúdo.
const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parsePbm } = require('./marklife-p50.cjs');

const DPI = 203;
const DOTS_MM = 8; // 203 dpi ≈ 8 pontos por mm

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** Comandos de cabeçalho de uma página, a partir do perfil de papel e da altura usada (mm).
 * tear = false: não avança até a barra de destaque (pedaço do meio de uma via longa, ver encodePage). */
function header(papel, alturaMm, { tear = true } = {}) {
    const largura = num(papel.largura, 58);
    const tipo = papel.tipo || 'continuo';
    const gap = num(papel.gap, tipo === 'continuo' ? 0 : 3);
    const linhas = [`SIZE ${largura} mm,${alturaMm} mm`];
    if (tipo === 'marca') linhas.push(`BLINE ${gap} mm,0 mm`);
    else linhas.push(`GAP ${tipo === 'continuo' ? 0 : gap} mm,0 mm`);
    linhas.push(`DIRECTION ${papel.girar ? 0 : 1},0`, 'REFERENCE 0,0',
        `SPEED ${num(papel.velocidade, 4)}`, `DENSITY ${num(papel.densidade, 8)}`, `SET TEAR ${tear ? 'ON' : 'OFF'}`, 'CLS');
    return linhas.join('\r\n') + '\r\n';
}

/** Área útil em pontos: { w, h } (h = 0 quando a altura acompanha o conteúdo). */
function areaDots(papel) {
    const largura = num(papel.largura, 58);
    const util = num(papel.areaUtil, largura) || largura;
    const continuoLivre = (papel.tipo || 'continuo') === 'continuo' && !num(papel.altura, 0);
    return { w: Math.floor(Math.min(util, largura) * DOTS_MM), h: continuoLivre ? 0 : Math.floor(num(papel.altura, 0) * DOTS_MM) };
}

/** Uma página (PBM: bit 1 = preto) → TSPL. No BITMAP do TSPL o bit 0 imprime (preto), então inverte. */
function encodePage(page, papel) {
    const area = areaDots(papel);
    const larguraDots = Math.floor(num(papel.largura, 58) * DOTS_MM);
    const w = Math.min(page.width, area.w, larguraDots);
    const wb = Math.ceil(w / 8);
    const h = area.h ? Math.min(page.height, area.h) : page.height;
    const bits = Buffer.alloc(wb * h, 0xff);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if ((page.data[y * page.rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1) bits[y * wb + (x >> 3)] &= ~(0x80 >> (x & 7));
        }
    }
    const margemFim = num(papel.margemFim, 0);
    const copias = Math.max(1, num(papel.copias, 1));
    const maxBytes = Math.max(wb * DOTS_MM, num(papel.maxBitmapBytes, MAX_BITMAP_BYTES));
    // Via que já cabe num trabalho só (as do PDV/site/caixa de sempre, até ~39 KB) continua exatamente como era.
    if (!area.h && wb * h > num(papel.maxViaUnicaBytes, MAX_VIA_UNICA_BYTES)) {
        return encodeEmPedacos({ bits, wb, h, papel, larguraDots, w, maxBytes, margemFim, copias });
    }
    const alturaMm = area.h ? num(papel.altura) : Math.ceil(h / DOTS_MM) + margemFim + Math.max(0, num(papel.offsetY, 0));
    const x = Math.max(0, Math.round(num(papel.offsetX, 0) * DOTS_MM) + Math.floor((larguraDots - w) / 2));
    const y = Math.max(0, Math.round(num(papel.offsetY, 0) * DOTS_MM) + (area.h ? Math.floor((area.h - h) / 2) : 0));
    return Buffer.concat([
        Buffer.from(header(papel, alturaMm) + `BITMAP ${x},${y},${wb},${h},0,`, 'latin1'),
        bits,
        Buffer.from(`\r\nPRINT 1,${copias}\r\n`, 'latin1'),
    ]);
}

// tspl-pedacos-v1 (04/12/2026): a ZJ-9200 travou (erro -32 na escrita USB, derrubou o hub e não imprimiu nada) com
// uma via de 58 x 241 mm num BITMAP só (88 KB). Os trabalhos que ela sempre imprimiu têm até ~39 KB.
// Na bobina contínua, uma via maior que MAX_BITMAP_BYTES sai em pedaços (SIZE/BITMAP/PRINT cada um, GAP 0, um
// emendado no outro): o corte entre pedaços cai numa linha toda branca (de preferência em mm inteiro, para não
// sobrar espaço), e só o último avança até a barra de destaque (SET TEAR ON) com a margem do fim.
// Se até o limite não houver linha branca (ex.: o QR de 46 mm na bobina 80 tem 370 linhas = 26,6 KB), o pedaço pode
// ir até MAX_BITMAP_HARD_BYTES para não cortar o QR no meio; ainda abaixo dos ~39 KB que a ZJ já imprimiu bem.
const MAX_BITMAP_BYTES = 20000;
// Até aqui a via sai como sempre saiu (um BITMAP só): a ZJ imprimiu bem todos os trabalhos de até ~38 KB.
const MAX_VIA_UNICA_BYTES = 36000;
const MAX_BITMAP_HARD_BYTES = 32000;

function linhaBranca(bits, wb, y) {
    for (let i = y * wb; i < (y + 1) * wb; i += 1) if (bits[i] !== 0xff) return false;
    return true;
}

/** Onde cortar os pedaços: [inicio, fim) de cada um, com no máximo maxLinhas linhas. */
function cortes(bits, wb, h, maxLinhas, maxLinhasDuro = maxLinhas) {
    const pedacos = [];
    let s = 0;
    while (s < h) {
        if (h - s <= maxLinhas) { pedacos.push([s, h]); break; }
        const limite = s + maxLinhas;
        const branca = (y) => linhaBranca(bits, wb, y) && linhaBranca(bits, wb, y - 1);
        let r = 0;
        for (let y = limite; y > s + DOTS_MM && !r; y -= DOTS_MM) if (branca(y)) r = y; // mm inteiro e em branco
        for (let y = limite; y > s + DOTS_MM && !r; y -= 1) if (branca(y)) r = y; // em branco
        for (let y = limite + 1; y < Math.min(h, s + maxLinhasDuro) && !r; y += 1) if (branca(y)) r = y; // um pouco além
        pedacos.push([s, r || limite]);
        s = r || limite;
    }
    return pedacos;
}

// tspl-ordem-v1 (04/12/2026, regressão da v1.2.963): com DIRECTION 1 (o padrão; papel.girar = falso) cada PRINT sai
// girado 180°: o fim do pedaço sai primeiro e o começo por último, perto da impressora. Na bobina contínua, então,
// o que foi impresso ANTES fica EMBAIXO na leitura. Mandando os pedaços do 1º para o último, a via saiu invertida
// (venda 6193AFCD, 17:10: o fim em cima, o começo embaixo). Por isso, com DIRECTION 1 os pedaços vão do ÚLTIMO para o
// PRIMEIRO; com DIRECTION 0 (girar = verdadeiro) vão na ordem normal.
// A margem do fim vai no pedaço com o fim da via e o avanço até a barra de destaque (SET TEAR ON) no último a sair.
function encodeEmPedacos({ bits, wb, h, papel, larguraDots, w, maxBytes, margemFim, copias }) {
    const maxLinhas = Math.max(DOTS_MM, Math.floor(maxBytes / wb / DOTS_MM) * DOTS_MM);
    const x = Math.max(0, Math.round(num(papel.offsetX, 0) * DOTS_MM) + Math.floor((larguraDots - w) / 2));
    const offsetY = Math.max(0, Math.round(num(papel.offsetY, 0) * DOTS_MM));
    const lista = cortes(bits, wb, h, maxLinhas, Math.max(maxLinhas, Math.floor(MAX_BITMAP_HARD_BYTES / wb)));
    const girado180 = !papel.girar; // DIRECTION 1 (ver header)
    const ordem = lista.map((_, i) => i);
    if (girado180) ordem.reverse();
    const partes = [];
    ordem.forEach((i, k) => {
        const [ini, fim] = lista[i];
        const fimDaVia = i === lista.length - 1;
        const ultimoASair = k === ordem.length - 1;
        const y = i === 0 ? offsetY : 0;
        const linhas = fim - ini;
        // altura do pedaço em mm inteiro: o que sobra (< 1 mm) é branco, porque o corte caiu numa linha branca
        const alturaMm = Math.ceil((linhas + y) / DOTS_MM) + (fimDaVia ? margemFim : 0);
        partes.push(
            Buffer.from(header(papel, alturaMm, { tear: ultimoASair }) + `BITMAP ${x},${y},${wb},${linhas},0,`, 'latin1'),
            bits.subarray(ini * wb, fim * wb),
            Buffer.from(`\r\nPRINT 1,1\r\n`, 'latin1'),
        );
    });
    const via = Buffer.concat(partes);
    return copias > 1 ? Buffer.concat(Array.from({ length: copias }, () => via)) : via;
}

/** Quanto precisa encolher para todas as páginas caberem na área (1 = não encolhe). */
function escala(paginas, papel) {
    const area = areaDots(papel);
    let s = 1;
    for (const p of paginas) {
        if (p.width > area.w) s = Math.min(s, area.w / p.width);
        if (area.h && p.height > area.h) s = Math.min(s, area.h / p.height);
    }
    return s;
}

async function render(pdfPath, dpi, exec) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tspl-'));
    try {
        await exec('gs', ['-q', '-dBATCH', '-dNOPAUSE', '-dSAFER', '-sDEVICE=pbmraw', `-r${dpi}`, '-o', path.join(dir, 'p%03d.pbm'), pdfPath], { timeout: 60000 });
        const files = fs.readdirSync(dir).filter((f) => f.endsWith('.pbm')).sort();
        if (!files.length) throw new Error('PDF sem páginas');
        return files.map((f) => parsePbm(fs.readFileSync(path.join(dir, f))));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** PDF → bytes TSPL prontos para mandar "raw". */
async function encodePdf(pdfPath, papel, { exec = promisify(execFile) } = {}) {
    let paginas = await render(pdfPath, DPI, exec);
    const s = escala(paginas, papel);
    if (s < 0.999) paginas = await render(pdfPath, Math.max(40, Math.floor(DPI * s)), exec);
    return Buffer.concat(paginas.map((p) => encodePage(p, papel)));
}

/**
 * tspl-trabalhos-v1 (04/12/2026): o problema da ZJ não era o tamanho de cada BITMAP, e sim o TRABALHO inteiro: o CUPS
 * manda tudo pelo USB de uma vez e, acima de ~40 KB, a memória da ZJ enche, ela trava (erro -32) e não imprime nada
 * (jobs 130 e 131, 88 KB, mesmo dividido em 6 pedaços). Aqui os pedaços (SIZE ... PRINT) são agrupados em trabalhos
 * de até maxBytes; um pedaço maior que isso vai sozinho. Cada trabalho traz a altura (mm) e a velocidade, para o
 * driver esperar a ZJ imprimir antes de mandar o próximo (printer-driver.cjs).
 */
function dividirTrabalhos(bytes, maxBytes = MAX_TRABALHO_BYTES) {
    const txt = bytes.toString('latin1');
    const pedacos = [];
    let i = txt.indexOf('SIZE ');
    while (i >= 0) {
        const b = txt.indexOf('BITMAP ', i);
        if (b < 0) break;
        const m = /^BITMAP (\d+),(\d+),(\d+),(\d+),(\d+),/.exec(txt.slice(b, b + 60));
        if (!m) break;
        const fimDados = b + m[0].length + Number(m[3]) * Number(m[4]);
        const p = txt.indexOf('PRINT ', fimDados);
        const fim = p < 0 ? txt.length : txt.indexOf('\r\n', p) + 2;
        const cab = txt.slice(i, b);
        const alturaMm = Number((/SIZE [\d.]+ mm,([\d.]+) mm/.exec(cab) || [])[1]) || 0;
        const velocidade = Number((/SPEED ([\d.]+)/.exec(cab) || [])[1]) || 4;
        const copias = Number((/PRINT \d+,(\d+)/.exec(txt.slice(p, fim)) || [])[1]) || 1;
        pedacos.push({ ini: i, fim, alturaMm: alturaMm * copias, velocidade });
        i = txt.indexOf('SIZE ', fim);
    }
    if (pedacos.length < 2) return [{ bytes, alturaMm: pedacos[0]?.alturaMm || 0, velocidade: pedacos[0]?.velocidade || 4 }];
    const grupos = [];
    for (const p of pedacos) {
        const g = grupos[grupos.length - 1];
        if (g && (p.fim - g.ini) <= maxBytes) { g.fim = p.fim; g.alturaMm += p.alturaMm; }
        else grupos.push({ ...p });
    }
    return grupos.map((g) => ({ bytes: bytes.subarray(g.ini, g.fim), alturaMm: g.alturaMm, velocidade: g.velocidade }));
}
const MAX_TRABALHO_BYTES = 24000;

module.exports = { dividirTrabalhos, MAX_TRABALHO_BYTES, MAX_VIA_UNICA_BYTES, encodePdf, encodePage, header, areaDots, escala, cortes, DPI, DOTS_MM, MAX_BITMAP_BYTES, MAX_BITMAP_HARD_BYTES };
