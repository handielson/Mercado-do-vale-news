'use strict';
// cancel-after-print-v1 (07/12/2026): aviso "CANCELADO — NÃO ENVIAR" na Comprovante (80 mm, área útil 17–83 mm) e na ZJ.
{ const _p = require('node:path').join(require('node:os').tmpdir(), `codigos-cancel-${process.pid}.json`);
  if (!process.env.MDV_CODIGOS_SEPARACAO) { process.env.MDV_CODIGOS_SEPARACAO = _p; process.on('exit', () => require('node:fs').rmSync(_p, { force: true })); } }
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { PDFDocument, decodePDFRawStream } = require('pdf-lib');
const av = require('../scripts/aviso-cancelamento.cjs');
const { FORMATS } = require('../scripts/comprovante-conferencia.cjs');
const zj = require('../scripts/zj-comprovantes.cjs');
const { codigoSeparacao } = require('../scripts/codigo-separacao.cjs');

const MM = 72 / 25.4;
const aviso = (extra = {}) => ({ ref: 'cancel:mercado_livre::2000020020394436', canal: 'mercado_livre', conexao: '', canal_nome: 'Mercado Livre', canal_codigo: 'mercado-livre',
  pedido: '2000020020394436', pedido_codigo: '2000020020394436', envio: '48743725652', codigo_base: '48743725652', codigo_reserva: 'ML 25652',
  etiqueta_em: '2026-12-06T08:36:31Z', cancelado_em: '2026-12-06T08:56:49Z',
  itens: [{ nome: 'Adaptador Usb Wifi 6 Bluetooth 5.3 Dongle Ax900 2.4/5ghz Alta Velocidade', sku: 'AX900', variacao: '', qtd: 1 }],
  estoque: { estado: 'voltou', linhas: ['📦 Estoque já voltou no sistema.', 'Bling: pedido 11684 cancelado.'] }, ...extra });
async function conteudo(buffer) {
  const pdf = await PDFDocument.load(buffer);
  const page = pdf.getPage(0);
  const c = pdf.context.lookup(page.node.Contents());
  const streams = typeof c.size === 'function' ? Array.from({ length: c.size() }, (_, i) => pdf.context.lookup(c.get(i))) : [c];
  return { pdf, page, text: streams.map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')).join('\n') };
}
const hex = (t) => Buffer.from(t, 'latin1').toString('hex').toUpperCase();

test('Comprovante: página de 100 mm, altura em mm inteiro, tudo entre 17 e 83 mm, com o conteúdo pedido', async () => {
  const buf = await av.createAvisoCancelamentoPdf(av.dadosDoAviso(aviso(), 'ML 25652', { AX900: { stockLocation: 'Loja Principal / Estoque Geral (2 un.)', stockTotal: 4 } }), FORMATS.comprovante);
  const { pdf, page, text } = await conteudo(buf);
  assert.equal(pdf.getPageCount(), 1);
  assert.ok(Math.abs(page.getWidth() / MM - 100) < 0.01);
  const hMm = page.getHeight() / MM; assert.ok(Math.abs(hMm - Math.round(hMm)) < 1e-6, 'altura em mm inteiro (papel Custom.100xAmm)');
  for (const t of ['CANCELADO', 'NÃO ENVIAR', 'ML 25652', 'MERCADO LIVRE', 'PEDIDO: 2000020020394436', 'Envio ML: 48743725652', 'DEVOLVER (1 UNIDADE)',
    'SKU: AX900', 'LOCAL: Loja Principal / Estoque Geral (2 un.)', 'ESTOQUE TOTAL: 4 un.', '1. Separe o pacote.', '2. Não envie.', '3. Devolva os itens à prateleira.',
    'Estoque já voltou no sistema.', 'Devolvido por: ', '----------------------------']) {
    assert.ok(text.includes(hex(t)) || text.includes(hex(t).slice(0, 20)), `falta: ${t}`);
  }
  assert.ok(text.includes(hex('Etiqueta impressa: 06/12/2026, 05:36')) || text.includes(hex('Etiqueta impressa: 06/12, 05:36')), 'hora de Recife');
  // área útil: todo texto, linha e retângulo entre 17 e 83 mm
  const xs = [...text.matchAll(/1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm/g)].map((m) => Number(m[1]) / MM);
  assert.ok(xs.length > 10 && xs.every((x) => x >= 17 - 0.01 && x <= 83), `texto fora da faixa: ${xs.filter((x) => x < 17 || x > 83)}`);
  const rects = [...text.matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re/g)].map((m) => m.slice(1).map(Number))
    .filter(([x, , w]) => !(x === 0 && Math.abs(w - page.getWidth()) < 0.01)); // o fundo branco da página não conta
  assert.ok(rects.every(([x, , w]) => x / MM >= 16.99 && (x + w) / MM <= 83.01), 'quadros dentro da área útil');
  const sizes = [...text.matchAll(/\/Helvetica\S* ([\d.]+) Tf/g)].map((m) => Number(m[1]));
  assert.ok(sizes.every((s) => s >= 10), 'letras >= 10 pt');
  assert.ok(Math.max(...sizes) >= 24, 'código/faixa grandes');
});

test('código: o do registro (o mesmo da etiqueta); sem registro, o de reserva', () => {
  assert.equal(codigoSeparacao({ canal: 'mercado-livre', pedido: '2000020020354110', base: '48743332501' }), 'ML 32501');
  assert.equal(av.codigoDoAviso(aviso({ pedido_codigo: '2000020020354110', codigo_base: '' })), 'ML 32501');
  assert.equal(av.codigoDoAviso(aviso({ pedido_codigo: 'NUNCA', codigo_base: '' })), 'ML 25652');
});

function agente(feedAvisos) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canc-'));
  const st = { prints: [], acks: [], dir, feed: feedAvisos, ackFalha: false };
  st.run = () => av.rodadaCancelamentos({
    request: async (route, { body } = {}) => { if (route === '/print-feed') return { avisos: st.feed }; if (st.ackFalha) throw new Error('rede'); st.acks.push(body); return { ok: true }; },
    getSettings: async () => ({ shopee_printer_a4: 'Comprovante' }), getStockLocations: async () => ({ AX900: { stockLocation: 'Loja', stockTotal: 4 } }),
    print: async (file, opts) => { st.prints.push({ file: path.basename(file), opts }); }, prepareSummaryPrinter: async (p, w, h) => ({ printer: p, media: `Custom.${w}x${h}mm` }),
    directory: path.join(dir, 'pdf'), journalDirectory: path.join(dir, 'cancelamentos_printed'), logger: { log() {}, warn() {}, error() {} } });
  return st;
}

test('agente da Comprovante: imprime uma vez, confirma com o código; confirmação que falhou é refeita sem imprimir de novo', async () => {
  const st = agente([aviso()]);
  st.ackFalha = true;
  await assert.rejects(st.run(), /rede/);
  assert.equal(st.prints.length, 1);
  assert.equal(st.prints[0].opts.printer, 'Comprovante');
  assert.match(st.prints[0].opts.media, /^Custom\.100x\d+mm$/);
  assert.match(st.prints[0].file, /^CANCELADO-mercado_livre-48743725652\.pdf$/);
  st.ackFalha = false;
  await st.run(); await st.run();
  assert.equal(st.prints.length, 1, 'uma vez por pedido');
  assert.deepEqual(st.acks, [{ ref: 'cancel:mercado_livre::2000020020394436', codigo: 'ML 25652', impressora: 'comprovante', ok: true }]);
  fs.rmSync(st.dir, { recursive: true, force: true });
});

test('agente da Comprovante: tentativa sem confirmação (queda no meio) não imprime de novo', async () => {
  const st = agente([aviso()]);
  fs.mkdirSync(path.join(st.dir, 'cancelamentos_printed'), { recursive: true });
  fs.writeFileSync(path.join(st.dir, 'cancelamentos_printed', 'cancel_mercado_livre_2000020020394436.json'), JSON.stringify({ status: 'enviando' }));
  await st.run();
  assert.equal(st.prints.length, 0);
  fs.rmSync(st.dir, { recursive: true, force: true });
});

test('ZJ: via complementar só com a via de marketplace ligada, uma vez por pedido, na largura do papel da ZJ', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zjc-'));
  const estadoArq = path.join(dir, 'estado.json');
  zj.gravarEstado(estadoArq, { cursor: new Date().toISOString(), inicio: new Date().toISOString(), impressos: {} });
  const impressos = []; const acks = [];
  let ligada = false;
  const base = { estadoArq, buscarCancelamentos: async () => ({ avisos: [aviso()] }), imprimir: async (a, c) => impressos.push([a.ref, c.impressora]),
    config: () => ({}), copiasLigadas: () => (ligada ? [{ feed: 'cancelamento', impressora: 'ZJ-9200' }] : []), ack: async (b) => acks.push(b), log: { log() {}, warn() {} } };
  assert.equal((await zj.rodadaCancelamentos(base)).impressos, 0);
  ligada = true;
  assert.equal((await zj.rodadaCancelamentos(base)).impressos, 0, 'desligada na hora: não acumula para depois');
  const outro = { ...aviso(), ref: 'cancel:mercado_livre::2000020020354110' };
  base.buscarCancelamentos = async () => ({ avisos: [aviso(), outro] });
  assert.equal((await zj.rodadaCancelamentos(base)).impressos, 1);
  assert.equal((await zj.rodadaCancelamentos(base)).impressos, 0, 'uma vez por pedido');
  assert.deepEqual(impressos, [['cancel:mercado_livre::2000020020354110', 'ZJ-9200']]);
  assert.deepEqual(acks, [{ ref: 'cancel:mercado_livre::2000020020354110', impressora: 'zj' }]);
  const papel = { largura: 58, areaUtil: 48, tipo: 'continuo', altura: 0 };
  const out = await zj.desenharCancelamentoZj(aviso(), papel, path.join(dir, 'z.pdf'), { locais: { AX900: { stockLocation: 'Loja', stockTotal: 4 } } });
  const { page, text } = await conteudo(fs.readFileSync(out.arquivo));
  assert.ok(Math.abs(page.getWidth() / MM - zj.formatoConferenciaZj(papel).widthMm) < 0.01);
  assert.ok(Math.abs(page.getHeight() / (72 / 203) - Math.round(page.getHeight() / (72 / 203))) < 1e-6, 'altura em ponto inteiro da ZJ');
  assert.ok(text.includes(hex('CANCELADO')) && text.includes(hex('Via de controle')));
  fs.rmSync(dir, { recursive: true, force: true });
});
