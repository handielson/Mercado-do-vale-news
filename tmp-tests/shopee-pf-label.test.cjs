// shopee-pf-label-v1: etiqueta da Shopee G (vendedor PF) so recorta a 1a pagina.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const { writeShopeeThermalLabel } = require('../scripts/shopee-auto-print.cjs');

async function twoPagePdf() {
  const doc = await PDFDocument.create();
  for (const text of ['ETIQUETA', 'DACE']) doc.addPage([595, 842]).drawText(text, { x: 40, y: 780, size: 20 });
  return Buffer.from(await doc.save());
}
const pages = async file => (await PDFDocument.load(fs.readFileSync(file))).getPageCount();

test('PF: guarda o original e a etiqueta usa so a 1a pagina', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-label-'));
  const labelPath = path.join(dir, 'G_123_etiqueta-10x15.pdf');
  await writeShopeeThermalLabel({ pdfBuffer: await twoPagePdf(), connection: { id: '9', sellerType: 'individual' }, labelPath });
  assert.equal(await pages(path.join(dir, 'G_123_documento-shopee-original.pdf')), 2);
  assert.equal(await pages(labelPath), 1);
});

test('PJ: sem arquivo original e etiqueta como antes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pj-label-'));
  const labelPath = path.join(dir, '123_etiqueta-10x15.pdf');
  await writeShopeeThermalLabel({ pdfBuffer: await twoPagePdf(), connection: { id: 'primary', sellerType: 'business' }, labelPath });
  assert.ok(fs.existsSync(labelPath));
  assert.equal(fs.readdirSync(dir).length, 1);
});

test('fluxos automatico e manual passam pelo helper', () => {
  const src = fs.readFileSync(path.join(__dirname, '../scripts/shopee-auto-print.cjs'), 'utf8');
  assert.equal((src.match(/await writeShopeeThermalLabel\(/g) || []).length, 2);
});

test('Atualizar servico: npm.cmd roda com shell no Windows (evita spawn EINVAL)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../scripts/shopee-auto-print.cjs'), 'utf8');
  const block = src.slice(src.indexOf('async function pullPrinterServiceUpdate'), src.indexOf('function normalizePrinterNames'));
  assert.match(block, /shell: process\.platform === 'win32'/);
  const restart = src.slice(src.indexOf('async function restartPrinterServiceAfterUpdate'), src.indexOf('async function getCompanySettings'));
  assert.equal((restart.match(/shell: process\.platform === 'win32'/g) || []).length, 2);
});

// shopee-entrega-direta-v1 (18/12/2026): Entrega Direta (PJ) imprime só a 1ª página, sem declaração, com o cabeçalho.
const { ehEntregaDireta, shopeeOrderEhEntregaDireta } = require('../scripts/shopee-auto-print.cjs');
test('Entrega Direta: reconhece o canal pelo pedido da Shopee', async () => {
  assert.equal(ehEntregaDireta({ shipping_carrier: 'Entrega Direta' }), true);
  assert.equal(ehEntregaDireta({ checkout_shipping_carrier: 'Entrega direta' }), true);
  assert.equal(ehEntregaDireta({ shipping_carrier: 'Correios' }), false);
  const call = async () => ({ ok: true, status: 200, data: { response: { order_list: [{ shipping_carrier: 'Entrega Direta' }] } } });
  assert.equal(await shopeeOrderEhEntregaDireta({ id: 'primary' }, '26121873C8BS25', call), true);
  assert.equal(await shopeeOrderEhEntregaDireta({ id: 'primary' }, 'X', async () => { throw new Error('fora'); }), false);
});
test('Entrega Direta (PJ): etiqueta só com a 1ª página e o cabeçalho (QR + logomarca)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ed-label-'));
  const antes = { f: process.env.MDV_ETIQUETA_FAIXA, r: process.env.MDV_CODIGOS_SEPARACAO };
  process.env.MDV_ETIQUETA_FAIXA = '1'; process.env.MDV_CODIGOS_SEPARACAO = path.join(dir, 'registro.json');
  try {
    const labelPath = path.join(dir, '26121873C8BS25_etiqueta-10x15.pdf');
    await writeShopeeThermalLabel({ pdfBuffer: await twoPagePdf(), connection: { id: 'primary', sellerType: 'business' }, labelPath, orderSn: '26121873C8BS25', soEtiqueta: true });
    assert.equal(await pages(labelPath), 1);
    const doc = await PDFDocument.load(fs.readFileSync(labelPath));
    const xo = doc.getPage(0).node.Resources().lookup(require('pdf-lib').PDFName.of('XObject'));
    assert.ok(xo && xo.keys().length >= 2, 'etiqueta + logomarca na página (cabeçalho da faixa)');
    // sem Entrega Direta (Correios): as páginas seguem como antes
    const p2 = path.join(dir, 'outro_etiqueta-10x15.pdf');
    await writeShopeeThermalLabel({ pdfBuffer: await twoPagePdf(), connection: { id: 'primary', sellerType: 'business' }, labelPath: p2, orderSn: 'OUTRO1' });
    assert.equal(await pages(p2), 2);
  } finally {
    if (antes.f === undefined) delete process.env.MDV_ETIQUETA_FAIXA; else process.env.MDV_ETIQUETA_FAIXA = antes.f;
    if (antes.r === undefined) delete process.env.MDV_CODIGOS_SEPARACAO; else process.env.MDV_CODIGOS_SEPARACAO = antes.r;
  }
});
