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

/** Comandos de cabeçalho de uma página, a partir do perfil de papel e da altura usada (mm). */
function header(papel, alturaMm) {
    const largura = num(papel.largura, 58);
    const tipo = papel.tipo || 'continuo';
    const gap = num(papel.gap, tipo === 'continuo' ? 0 : 3);
    const linhas = [`SIZE ${largura} mm,${alturaMm} mm`];
    if (tipo === 'marca') linhas.push(`BLINE ${gap} mm,0 mm`);
    else linhas.push(`GAP ${tipo === 'continuo' ? 0 : gap} mm,0 mm`);
    linhas.push(`DIRECTION ${papel.girar ? 0 : 1},0`, 'REFERENCE 0,0',
        `SPEED ${num(papel.velocidade, 4)}`, `DENSITY ${num(papel.densidade, 8)}`, 'SET TEAR ON', 'CLS');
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
    const alturaMm = area.h ? num(papel.altura) : Math.ceil(h / DOTS_MM) + margemFim + Math.max(0, num(papel.offsetY, 0));
    const x = Math.max(0, Math.round(num(papel.offsetX, 0) * DOTS_MM) + Math.floor((larguraDots - w) / 2));
    const y = Math.max(0, Math.round(num(papel.offsetY, 0) * DOTS_MM) + (area.h ? Math.floor((area.h - h) / 2) : 0));
    return Buffer.concat([
        Buffer.from(header(papel, alturaMm) + `BITMAP ${x},${y},${wb},${h},0,`, 'latin1'),
        bits,
        Buffer.from(`\r\nPRINT 1,${Math.max(1, num(papel.copias, 1))}\r\n`, 'latin1'),
    ]);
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

module.exports = { encodePdf, encodePage, header, areaDots, escala, DPI, DOTS_MM };
