'use strict';
// codigo-separacao-v1 (pedido do dono 05/12/2026): código curto igual na etiqueta de envio e no comprovante.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'codigo-sep-'));
process.env.MDV_CODIGOS_SEPARACAO = path.join(pasta, 'registro.json');
test.after(() => fs.rmSync(pasta, { recursive: true, force: true }));

const { codigoSeparacao, acharEspaco, carimbarEtiqueta } = require('../scripts/codigo-separacao.cjs');
const env = () => ({ MDV_CODIGOS_SEPARACAO: path.join(pasta, `r-${Math.random().toString(36).slice(2)}.json`) });

test('código por canal: Shopee pelo ID do pedido, ML pelos 5 do envio, TikTok pelo rastreio', () => {
  const e = env();
  assert.equal(codigoSeparacao({ canal: 'shopee-m', pedido: '2612053SWH44NR', base: '2612053SWH44NR', env: e }), 'SM 44NR');
  assert.equal(codigoSeparacao({ canal: 'shopee-g', pedido: '2612054YCHE948', base: '2612054YCHE948', env: e }), 'SG E948');
  assert.equal(codigoSeparacao({ canal: 'mercado-livre', pedido: '2000020003561652', base: '48736169808', env: e }), 'ML 69808');
  assert.equal(codigoSeparacao({ canal: 'tiktok', pedido: '587586166324954214', base: '642191569', env: e }), 'TK 1569');
});

test('mesmo pedido = mesmo código (etiqueta, comprovante e ZJ); outro pedido com o mesmo fim = mais caracteres', () => {
  const e = env();
  const a = codigoSeparacao({ canal: 'tiktok', pedido: 'P1', base: '111111569', env: e });
  assert.equal(a, 'TK 1569');
  assert.equal(codigoSeparacao({ canal: 'tiktok', pedido: 'P1', env: e }), 'TK 1569', 'sem base: o já registrado');
  assert.equal(codigoSeparacao({ canal: 'tiktok', pedido: 'P1', base: 'outra-base-9999', env: e }), 'TK 1569', 'não muda depois de registrado');
  assert.equal(codigoSeparacao({ canal: 'tiktok', pedido: 'P2', base: '222221569', env: e }), 'TK 21569');
  assert.equal(codigoSeparacao({ canal: 'tiktok', pedido: 'P3', env: e }), '', 'ML/TikTok antes da etiqueta: sem código');
  const reg = JSON.parse(fs.readFileSync(e.MDV_CODIGOS_SEPARACAO, 'utf8'));
  assert.deepEqual(Object.keys(reg.pedidos).sort(), ['tiktok:P1', 'tiktok:P2']);
  // registro antigo (mais de 4 dias) é limpo e o código pode voltar a ser usado
  const depois = Date.now() + 5 * 86400000;
  assert.equal(codigoSeparacao({ canal: 'tiktok', pedido: 'P9', base: '999991569', env: e, agora: depois }), 'TK 91569', 'P1 ainda conta na hora de escolher');
  assert.ok(!JSON.parse(fs.readFileSync(e.MDV_CODIGOS_SEPARACAO, 'utf8')).pedidos['tiktok:P1'], 'P1 saiu do registro');
});

function paginaPbm(wMm, hMm, tinta, dpi = 50) {
  const px = dpi / 25.4; const W = Math.round(wMm * px); const H = Math.round(hMm * px); const rowBytes = Math.ceil(W / 8);
  const data = Buffer.alloc(rowBytes * H);
  for (const [x0, y0, x1, y1] of tinta) {
    for (let y = Math.round(y0 * px); y < Math.round(y1 * px); y += 1) for (let x = Math.round(x0 * px); x < Math.round(x1 * px); x += 1) data[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
  }
  return { width: W, height: H, rowBytes, data };
}

test('carimbo só em espaço em branco, com folga de 3 mm de qualquer tinta; sem espaço = não carimba', () => {
  // etiqueta 100x150 cheia, com um buraco branco de 50 x 20 mm em (20, 60)
  const tinta = [[0, 0, 100, 60], [0, 80, 100, 150], [0, 60, 20, 80], [70, 60, 100, 80]];
  const e = acharEspaco(paginaPbm(100, 150, tinta));
  assert.ok(e, 'achou');
  assert.ok(e.xMm >= 20 + 3 - 0.6 && e.xMm + e.wMm <= 70 - 3 + 0.6, `x ${e.xMm.toFixed(1)}`);
  assert.ok(e.yMm >= 60 + 3 - 0.6 && e.yMm + e.hMm <= 80 - 3 + 0.6, `y ${e.yMm.toFixed(1)}`);
  assert.deepEqual([e.wMm, e.hMm], [30, 9], 'carimbo padrão 30 x 9 mm (nunca mais 38 x 11)');
  // buraco de 33 x 16 mm: não cabe 30 x 9 com 3 mm de folga dos lados (36 mm), cabe 25 x 8 (31 x 14)
  const p2 = acharEspaco(paginaPbm(100, 150, [[0, 0, 100, 60], [0, 76, 100, 150], [0, 60, 20, 76], [53, 60, 100, 76]]));
  assert.deepEqual([p2.wMm, p2.hMm], [25, 8], 'se não couber, 25 x 8 mm');
  // buraco pequeno demais para qualquer caixa
  assert.equal(acharEspaco(paginaPbm(100, 150, [[0, 0, 100, 60], [0, 70, 100, 150]])), null);
});

const temGs = spawnSync('gs', ['--version'], { stdio: 'ignore' }).status === 0;
test('carimbarEtiqueta: desenha o código no PDF sem mexer no resto; sem gs/erro devolve a etiqueta original', { skip: !temGs && 'sem ghostscript' }, async () => {
  const { PDFDocument, rgb } = require('pdf-lib');
  const doc = await PDFDocument.create();
  const page = doc.addPage([283.46, 425.2]);
  page.drawRectangle({ x: 20, y: 300, width: 240, height: 100, color: rgb(0, 0, 0) }); // "código de barras"
  const original = Buffer.from(await doc.save());
  const r = await carimbarEtiqueta(original, 'ML 69808', { canal: 'mercado-livre' });
  assert.equal(r.carimbado, true);
  assert.ok(r.espaco.yMm + r.espaco.hMm <= 111, 'fora do bloco do destinatário do ML (de 111 mm para baixo)');
  const lido = await PDFDocument.load(r.buffer);
  assert.equal(lido.getPageCount(), 1);
  // fica fora do retângulo preto (que vai de 7 a 42,7 mm do topo) com folga
  assert.ok(r.espaco.yMm > 42.7 + 2.5, `y ${r.espaco.yMm}`);
});

test('carimbarEtiqueta nunca impede a impressão (PDF inválido / sem código)', async () => {
  const lixo = Buffer.from('não é pdf');
  assert.equal((await carimbarEtiqueta(lixo, 'SM 1234', { log: { warn() {} } })).buffer, lixo);
  assert.equal((await carimbarEtiqueta(lixo, '')).buffer, lixo);
});

test('comprovante: código grande no topo e os números da etiqueta do canal', async () => {
  const { PDFDocument, decodePDFRawStream } = require('pdf-lib');
  const { createMercadoLivreSummaryPdf } = require('../scripts/mercado-livre-print-core.cjs');
  const buf = await createMercadoLivreSummaryPdf({ marketplaceName: 'TIKTOK SHOP', orderSn: '587586166324954214', trackingNumber: '642191569',
    separationCode: 'TK 1569', labelIds: ['Pacote: 1221638570189227110'], items: [{ name: 'Capa', sku: 'C1', quantity: 1 }] });
  const pdf = await PDFDocument.load(buf);
  const c = pdf.context.lookup(pdf.getPage(0).node.Contents());
  const txt = (typeof c.size === 'function' ? Array.from({ length: c.size() }, (_, i) => pdf.context.lookup(c.get(i))) : [c])
    .map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')).join('');
  const pos = (t) => txt.indexOf(Buffer.from(t, 'latin1').toString('hex').toUpperCase());
  assert.ok(pos('TK 1569') > 0 && pos('TK 1569') < pos('PEDIDO: 587586166324954214'), 'código antes do pedido');
  const bloco = txt.split('BT').find((b) => b.includes(Buffer.from('TK 1569').toString('hex').toUpperCase()));
  assert.ok(Number(/ ([\d.]+) Tf/.exec(bloco)[1]) >= 24, 'código grande');
  assert.ok(pos('Pacote: 1221638570189227110') > pos('Rastreio: 642191569'));
});

test('ligado nos três caminhos (Shopee M/G, Mercado Livre, TikTok) e na via da ZJ', () => {
  const ler = (f) => fs.readFileSync(path.join(__dirname, '..', 'scripts', f), 'utf8');
  const shopee = ler('shopee-auto-print.cjs');
  assert.match(shopee, /carimbarEtiqueta\(etiqueta, shopeeSeparationCode\(connection, orderSn\), \{ canal: shopeeCanal\(connection\), pedido: orderSn \}\)/); // v3: QR
  assert.equal((shopee.match(/writeShopeeThermalLabel\(\{ pdfBuffer: document\.buffer, connection, labelPath(?:: tempPdfPath)?, orderSn(?:, soEtiqueta)? \}\)/g) || []).length, 2);
  assert.match(shopee, /separationCode: shopeeSeparationCode\(connection, orderSn\)/);
  const ml = ler('mercado-livre-print-agent.cjs');
  assert.match(ml, /carimbarEtiqueta\(buffer, codigoMercadoLivre\(job\), \{ canal: 'mercado-livre', pedido: pedidoMercadoLivre\(job\)/); // v3: QR
  assert.match(ml, /summary\.labelIds = \[`Envio ML: \$\{shipmentId\}`\]/);
  const tk = ler('tiktok-shop-print-agent.cjs');
  assert.match(tk, /carimbarEtiqueta\(pdf, codigo, \{ canal: 'tiktok', pedido: pedidoTikTok\(job\)/); // v3: QR
  assert.match(tk, /labelIds: \[`Pacote: \$\{packageId\}`\]/);
  const zj = require('../scripts/zj-comprovantes.cjs');
  const d = zj.dadosConferenciaZj({ tipo: 'marketplace', canal: 'shopee', conexao: 'primary', pedido: '2612053SWH44NR', itens: [] });
  assert.equal(d.separationCode, 'SM 44NR');
});

// codigo-separacao-v2 (dono, 05/12): carimbo NUNCA no bloco do destinatário, nem com endereço longo.
test('zona do destinatário: endereço longo (6 linhas) não recebe carimbo; carimbo vai para fora da zona ou não sai', { skip: !temGs && 'sem ghostscript' }, async () => {
  const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
  const { LAYOUTS } = require('../scripts/codigo-separacao.cjs');
  const mm = 72 / 25.4;
  const etiqueta = async ({ livreForaDaZona }) => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([101.6 * mm, 152.4 * mm]);
    const H = page.getHeight();
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const faixa = (y0, y1, x0 = 0, x1 = 101.6) => page.drawRectangle({ x: x0 * mm, y: H - y1 * mm, width: (x1 - x0) * mm, height: (y1 - y0) * mm, color: rgb(0, 0, 0) });
    faixa(0, 50); // topo cheio (logo, códigos)
    // bloco do destinatário: endereço longo de 6 linhas à esquerda e BRANCO à direita (onde o carimbo caberia)
    ['Nicolas Marco Pedroza Sales de Albuquerque', 'Rua Professor Dias da Rocha, 711, Apto 1804', 'Cond. Jardim das Flores, Qd 12, Lote 34',
      'Prox. ao Mercado Central, portao azul', 'Meireles - Fortaleza - CE', '60170-310'].forEach((t, i) => page.drawText(t, { x: 4 * mm, y: H - (70 + i * 5) * mm, size: 8, font }));
    if (livreForaDaZona) { faixa(109, 152.4, 0, 50); } else { faixa(109, 152.4); } // embaixo: metade livre ou tudo cheio
    return Buffer.from(await doc.save());
  };
  const [zx0, zy0, zx1, zy1] = LAYOUTS['shopee-m'].proibidas[0];
  const fora = await carimbarEtiqueta(await etiqueta({ livreForaDaZona: true }), 'SM 44NR', { canal: 'shopee-m' });
  assert.equal(fora.carimbado, true);
  const e = fora.espaco;
  assert.ok(!(e.xMm < zx1 && e.xMm + e.wMm > zx0 && e.yMm < zy1 && e.yMm + e.hMm > zy0), `carimbo fora da zona (${e.xMm.toFixed(1)}, ${e.yMm.toFixed(1)})`);
  assert.ok(e.yMm >= 109, 'abaixo do bloco do destinatário');
  const nada = await carimbarEtiqueta(await etiqueta({ livreForaDaZona: false }), 'SM 44NR', { canal: 'shopee-m' });
  assert.equal(nada.carimbado, false, 'só havia branco dentro da zona do destinatário: sai sem carimbo');
});

test('zonas por canal e layout desconhecido sem carimbo', async () => {
  const { LAYOUTS } = require('../scripts/codigo-separacao.cjs');
  assert.deepEqual(Object.keys(LAYOUTS).sort(), ['mercado-livre', 'shopee-g', 'shopee-m', 'tiktok']);
  for (const l of Object.values(LAYOUTS)) assert.ok(l.proibidas.length && l.proibidas.every((z) => z.length === 4 && z[2] > z[0] && z[3] > z[1]));
  const { PDFDocument } = require('pdf-lib');
  const doc = await PDFDocument.create(); doc.addPage([200, 200]); // ~70 x 70 mm: não é a etiqueta conhecida
  const r = await carimbarEtiqueta(Buffer.from(await doc.save()), 'TK 1569', { canal: 'tiktok' });
  assert.equal(r.carimbado, false); assert.match(r.motivo, /layout desconhecido/);
  assert.equal((await carimbarEtiqueta(Buffer.from(await doc.save()), 'XX 1', {})).carimbado, false, 'sem canal: sem carimbo');
});

// codigo-separacao-v3 (dono, 08/12/2026): QR de ~12 mm no carimbo para o celular abrir o pedido (devolução pelo celular).
// "HTTPS://MERCADODOVALE.COM.BR/D/<prefixo><pedido>" em maiúsculas (modo alfanumérico do QR: menor). Carimbo 34 x 12 mm
// (QR + código menor ao lado); se não couber, o carimbo de antes (30 x 9 / 25 x 8, só o código).
const { linkDevolucao, CAIXA_QR_MM } = require('../scripts/codigo-separacao.cjs');
test('v3: link do QR por canal (pedido inteiro, maiúsculas, sem espaço)', () => {
  assert.equal(linkDevolucao('shopee-g', '261126a8r6w7n2'), 'HTTPS://MERCADODOVALE.COM.BR/D/SG261126A8R6W7N2');
  assert.equal(linkDevolucao('shopee-m', '2612053SWH44NR'), 'HTTPS://MERCADODOVALE.COM.BR/D/SM2612053SWH44NR');
  assert.equal(linkDevolucao('mercado-livre', '2000020003561652'), 'HTTPS://MERCADODOVALE.COM.BR/D/ML2000020003561652');
  assert.equal(linkDevolucao('tiktok', '587586166324954214'), 'HTTPS://MERCADODOVALE.COM.BR/D/TK587586166324954214');
  assert.equal(linkDevolucao('outro', 'X1'), ''); assert.equal(linkDevolucao('tiktok', ''), '');
  const QR = require('qrcode');
  for (const l of [linkDevolucao('shopee-g', '261126A8R6W7N2'), linkDevolucao('tiktok', '587586166324954214')]) {
    const q = QR.create(l, { errorCorrectionLevel: 'M' });
    assert.ok(q.modules.size <= 29, `QR versão 3 no máximo (${q.modules.size} módulos) para caber em 11 mm na Zebra 203 dpi`);
  }
  assert.deepEqual(CAIXA_QR_MM, [34, 12]);
});

test('v3: com pedido tenta o carimbo com QR (34 x 12) primeiro; sem espaço para ele, cai para o de antes', () => {
  const caixas = [CAIXA_QR_MM, [30, 9], [25, 8]];
  const largo = acharEspaco(paginaPbm(100, 150, [[0, 0, 100, 60], [0, 80, 100, 150], [0, 60, 20, 80], [70, 60, 100, 80]]), 50, caixas);
  assert.deepEqual([largo.wMm, largo.hMm], [34, 12]);
  const baixo = acharEspaco(paginaPbm(100, 150, [[0, 0, 100, 60], [0, 76, 100, 150], [0, 60, 20, 76], [70, 60, 100, 76]]), 50, caixas);
  assert.deepEqual([baixo.wMm, baixo.hMm], [30, 9], 'buraco de 16 mm de altura: QR não cabe, sai só o código');
});

test('v3: carimbarEtiqueta com pedido desenha o QR (e o código); sem pedido, só o código como antes', { skip: !temGs && 'sem ghostscript' }, async () => {
  const { PDFDocument, rgb } = require('pdf-lib');
  const doc = await PDFDocument.create();
  const page = doc.addPage([288, 432]); // Shopee 101,6 x 152,4
  page.drawRectangle({ x: 20, y: 330, width: 240, height: 80, color: rgb(0, 0, 0) });
  const original = Buffer.from(await doc.save());
  const r = await carimbarEtiqueta(original, 'SG W7N2', { canal: 'shopee-g', pedido: '261126A8R6W7N2' });
  assert.equal(r.carimbado, true); assert.equal(r.qr, true); assert.equal(r.link, 'HTTPS://MERCADODOVALE.COM.BR/D/SG261126A8R6W7N2');
  assert.deepEqual([r.espaco.wMm, r.espaco.hMm], [34, 12]);
  const [px0, py0, px1, py1] = require('../scripts/codigo-separacao.cjs').LAYOUTS['shopee-g'].preferida.zona;
  const naPreferida = r.espaco.xMm >= px0 && r.espaco.xMm + 34 <= px1 && r.espaco.yMm >= py0 && r.espaco.yMm + 12 <= py1;
  assert.ok(r.espaco.yMm + 12 <= 52 || r.espaco.yMm >= 109 || naPreferida, 'fora do destinatário da Shopee (ou no lugar do remetente que o dono escolheu)');
  const s = await carimbarEtiqueta(original, 'SG W7N2', { canal: 'shopee-g' });
  assert.equal(s.carimbado, true); assert.equal(s.qr, false); assert.deepEqual([s.espaco.wMm, s.espaco.hMm], [30, 9]);
});

test('v4 (dono, 08/12): Shopee com QR vai para o branco à direita do REMETENTE; remetente comprido = regra de antes', { skip: !temGs && 'sem ghostscript' }, async () => {
  const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
  const { LAYOUTS } = require('../scripts/codigo-separacao.cjs');
  const mm = 72 / 25.4;
  // medidas da etiqueta real G_2612054YCHE948 (render a 100 dpi): linha 100-101 mm, remetente à esquerda até x 49,
  // número do remetente em x 69-79 / y 117-118, linha em 119, DACE embaixo
  const etiqueta = async ({ remetenteAte }) => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([101.6 * mm, 152.4 * mm]);
    const H = page.getHeight();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const faixa = (x0, y0, x1, y1) => page.drawRectangle({ x: x0 * mm, y: H - y1 * mm, width: (x1 - x0) * mm, height: (y1 - y0) * mm, color: rgb(0, 0, 0) });
    faixa(0, 0, 101.6, 52); faixa(5, 52, 96, 100); // topo e destinatário cheios
    faixa(5, 100, 96, 101); faixa(5, 102, 30, 104); faixa(5, 105, remetenteAte, 108); faixa(5, 113, 16, 119); faixa(69, 117, 79, 119);
    faixa(5, 119, 96, 120); faixa(5, 120, 96, 152.4);
    page.drawText('Remetente', { x: 6 * mm, y: H - 104 * mm, size: 6, font });
    return Buffer.from(await doc.save());
  };
  const [zx0, zy0, zx1, zy1] = LAYOUTS['shopee-g'].preferida.zona;
  const r = await carimbarEtiqueta(await etiqueta({ remetenteAte: 49 }), 'SG W7N2', { canal: 'shopee-g', pedido: '2612054YCHE948' });
  assert.equal(r.carimbado, true); assert.equal(r.qr, true);
  assert.deepEqual([r.espaco.wMm, r.espaco.hMm], [34, 12], 'QR + código');
  const e = r.espaco;
  assert.ok(e.xMm >= zx0 && e.xMm + e.wMm <= zx1 && e.yMm >= zy0 && e.yMm + e.hMm <= zy1, `no remetente (${e.xMm.toFixed(1)}, ${e.yMm.toFixed(1)})`);
  assert.ok(e.xMm >= 49 + 1 && e.yMm + e.hMm <= 117 - 0.9, 'não encosta no endereço nem no número do remetente');
  // remetente ocupa a linha inteira: não cabe → regra de antes (sem branco fora do destinatário aqui = não carimba)
  const cheio = await carimbarEtiqueta(await etiqueta({ remetenteAte: 95 }), 'SG W7N2', { canal: 'shopee-g', pedido: '2612054YCHE948' });
  assert.ok(!cheio.carimbado || !(cheio.espaco.yMm >= zy0 && cheio.espaco.yMm < zy1 && cheio.espaco.xMm >= zx0), 'não carimba em cima do remetente');
});

test('v4: Mercado Livre com QR vai para o branco entre o 2º código de barras e o destinatário', { skip: !temGs && 'sem ghostscript' }, async () => {
  const { PDFDocument, rgb } = require('pdf-lib');
  const { LAYOUTS } = require('../scripts/codigo-separacao.cjs');
  const mm = 72 / 25.4;
  // medidas da etiqueta real ML-48711141438 (J&T): topo até o nº do 2º código de barras em ~98 mm, linha do destinatário em 115,3 mm
  const doc = await PDFDocument.create();
  const page = doc.addPage([100 * mm, 150 * mm]);
  const H = page.getHeight();
  const faixa = (x0, y0, x1, y1) => page.drawRectangle({ x: x0 * mm, y: H - y1 * mm, width: (x1 - x0) * mm, height: (y1 - y0) * mm, color: rgb(0, 0, 0) });
  faixa(3, 3, 97, 98); faixa(3, 115, 97, 116); faixa(3, 117, 97, 147);
  const r = await carimbarEtiqueta(Buffer.from(await doc.save()), 'ML 41438', { canal: 'mercado-livre', pedido: '2000010048711143' });
  assert.equal(r.carimbado, true); assert.equal(r.qr, true); assert.deepEqual([r.espaco.wMm, r.espaco.hMm], [34, 12]);
  const [zx0, zy0, zx1, zy1] = LAYOUTS['mercado-livre'].preferida.zona;
  const e = r.espaco;
  assert.ok(e.xMm >= zx0 && e.xMm + 34 <= zx1 && e.yMm >= zy0 && e.yMm + 12 <= zy1, `entre o código e o destinatário (${e.xMm.toFixed(1)}, ${e.yMm.toFixed(1)})`);
  assert.ok(e.yMm >= 98 + 1.4 && e.yMm + 12 <= 115 - 1.4, 'não encosta no código de barras nem na linha do destinatário');
});
