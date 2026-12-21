// printer-driver-v1
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPrinterDriver, lpArgs, parseLpstat } = require('../scripts/printer-driver.cjs');

test('Windows continua usando o pdf-to-printer com as mesmas opções', async () => {
    const calls = [];
    const fake = { print: async (...a) => calls.push(a), getPrinters: async () => [{ name: 'ZDesigner' }], getDefaultPrinter: async () => null };
    const d = createPrinterDriver({ platform: 'win32', windowsDriver: () => fake });
    await d.print('x.pdf', { printer: 'ZDesigner', paperSize: '4x6', scale: 'fit' });
    assert.deepEqual(calls, [['x.pdf', { printer: 'ZDesigner', paperSize: '4x6', scale: 'fit' }]]);
    assert.deepEqual(await d.getPrinters(), [{ name: 'ZDesigner' }]);
});

test('Linux manda para o CUPS (lp) com papel 4x6 e ajuste', async () => {
    const calls = [];
    const d = createPrinterDriver({ platform: 'linux', exec: async (cmd, args) => { calls.push([cmd, args]); return { stdout: 'Zebra\nEpson_P50\n' }; } });
    await d.print('/tmp/et.pdf', { printer: 'Zebra', paperSize: '4x6', scale: 'fit' });
    assert.deepEqual(calls[0], ['lp', ['-d', 'Zebra', '-o', 'media=Custom.100x150mm', '-o', 'fit-to-page', '--', '/tmp/et.pdf']]);
    assert.deepEqual(await d.getPrinters(), [{ deviceId: 'Zebra', name: 'Zebra' }, { deviceId: 'Epson_P50', name: 'Epson_P50' }]);
});

test('opções do comprovante do ML (tamanho personalizado, sem escala)', () => {
    assert.deepEqual(lpArgs('r.pdf', { printer: 'Epson_P50', media: 'Custom.80x150mm', scale: 'noscale', orientation: 'portrait' }),
        ['-d', 'Epson_P50', '-o', 'media=Custom.80x150mm', '-o', 'print-scaling=none', '--', 'r.pdf']);
    assert.deepEqual(lpArgs('a.pdf', { printer: 'A4', scale: 'shrink' }), ['-d', 'A4', '-o', 'fit-to-page', '--', 'a.pdf']);
    assert.deepEqual(parseLpstat('\n'), []);
});

test('printer-driver-v2: nome do Windows vira fila do CUPS; Marklife vai raw convertida', async () => {
    const calls = [];
    const env = { MDV_CUPS_PRINTERS: 'P50 Printer=P50:marklife;ZDesigner ZD220-203dpi ZPL=Zebra' };
    const exec = async (cmd, args) => { calls.push([cmd, args]); return { stdout: 'Zebra\nP50\nOutra\n' }; };
    const d = createPrinterDriver({ platform: 'linux', exec, env, encodeMarklife: async () => Buffer.from('p50') });
    await d.print('/tmp/x.pdf', { printer: 'ZDesigner ZD220-203dpi ZPL', paperSize: '4x6', scale: 'fit' });
    assert.deepEqual(calls[0], ['lp', ['-d', 'Zebra', '-o', 'media=Custom.100x150mm', '-o', 'fit-to-page', '--', '/tmp/x.pdf']]);
    await d.print('/tmp/y.pdf', { printer: 'P50 Printer', orientation: 'landscape', scale: 'noscale' });
    assert.deepEqual(calls[1], ['lp', ['-d', 'P50', '-o', 'raw', '--', '/tmp/y.pdf.p50.bin']]);
    assert.deepEqual((await d.getPrinters()).map((p) => p.name), ['P50 Printer', 'ZDesigner ZD220-203dpi ZPL', 'Outra']);
});

test('marklife-p50-v1: girada 180° e encostada à direita, com início/fim do driver do Windows', () => {
    const { encodePage, parsePbm } = require('../scripts/marklife-p50.cjs');
    // 16 x 2 pontos: só o primeiro ponto (canto de cima à esquerda) preto
    const pbm = Buffer.concat([Buffer.from('P4\n16 2\n'), Buffer.from([0x80, 0, 0, 0])]);
    const out = encodePage(parsePbm(pbm));
    assert.equal(out.slice(0, 7).toString('hex'), '1f70010a1f1151');
    assert.equal(out.slice(7, 15).toString('hex'), '1d76300030000200');
    const img = out.slice(15, 15 + 96);
    assert.equal(img[48 + 47], 0x01); // vira o último ponto da última linha (canto oposto, lado direito)
    assert.equal(img.reduce((a, b) => a + b, 0), 1);
    assert.equal(out.slice(-5).toString('hex'), '1d0c1f1150');
});

test('printer-driver-v3: impressora adiada guarda o trabalho e imprime quando ganha fila', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { createPrinterDriver } = require('../scripts/printer-driver.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pend-'));
  const pdf = path.join(dir, 'resumo.pdf'); fs.writeFileSync(pdf, '%PDF-1.4 teste');
  const calls = [];
  const env = { MDV_CUPS_PRINTERS: 'ZDesigner ZD220-203dpi ZPL=Zebra', MDV_CUPS_DEFER: 'Comprovante', MDV_PRINT_PENDING_DIR: path.join(dir, 'pend') };
  const exec = async (cmd, args) => { calls.push([cmd, ...args]); return { stdout: cmd === 'lpstat' ? 'Zebra\nP50\n' : '' }; };
  const d = createPrinterDriver({ platform: 'linux', exec, env });
  assert.ok((await d.getPrinters()).some((p) => p.name === 'Comprovante'));
  await d.print(pdf, { printer: 'Comprovante', media: 'Custom.80x120mm' });
  assert.strictEqual(calls.filter((c) => c[0] === 'lp').length, 0);
  assert.strictEqual(fs.readdirSync(env.MDV_PRINT_PENDING_DIR).length, 2);
  env.MDV_CUPS_PRINTERS += ';Comprovante=Recibo';
  await d.getPrinters();
  const lp = calls.filter((c) => c[0] === 'lp');
  assert.strictEqual(lp.length, 1);
  assert.deepStrictEqual(lp[0].slice(1, 5), ['-d', 'Recibo', '-o', 'media=Custom.80x120mm']);
  assert.strictEqual(fs.readdirSync(env.MDV_PRINT_PENDING_DIR).length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('printer-driver-v4: impressora remota manda PDF e depois o .json por scp; sem conexão guarda e reenvia', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { createPrinterDriver } = require('../scripts/printer-driver.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rem-'));
  const pdf = path.join(dir, 'resumo.pdf'); fs.writeFileSync(pdf, '%PDF-1.4 teste');
  const calls = []; let offline = true;
  const env = { MDV_CUPS_PRINTERS: 'ZDesigner ZD220-203dpi ZPL=Zebra', MDV_REMOTE_PRINTERS: 'Comprovante=Lenovo@192.168.1.30:C:/ProgramData/MercadoDoVale/comprovante-entrada',
    MDV_REMOTE_PRINT_KEY: '/k', MDV_PRINT_PENDING_DIR: path.join(dir, 'pend') };
  const exec = async (cmd, args) => { calls.push([cmd, ...args]); if (cmd === 'scp' && offline) throw new Error('ssh: connect timed out'); return { stdout: cmd === 'lpstat' ? 'Zebra\n' : '' }; };
  const d = createPrinterDriver({ platform: 'linux', exec, env });
  assert.ok((await d.getPrinters()).some((p) => p.name === 'Comprovante'));
  await d.print(pdf, { printer: 'Comprovante', media: 'Custom.90x100mm' });
  assert.strictEqual(fs.readdirSync(env.MDV_PRINT_PENDING_DIR).length, 2);
  offline = false; calls.length = 0;
  await d.getPrinters();
  const scp = calls.filter((c) => c[0] === 'scp');
  assert.strictEqual(scp.length, 2);
  assert.match(scp[0].at(-1), /^Lenovo@192\.168\.1\.30:C:\/ProgramData\/MercadoDoVale\/comprovante-entrada\/.+\.pdf$/);
  assert.match(scp[1].at(-1), /\.json$/);
  assert.ok(scp[0].includes('/k'));
  assert.strictEqual(fs.readdirSync(env.MDV_PRINT_PENDING_DIR).length, 0);
  assert.strictEqual(calls.filter((c) => c[0] === 'lp').length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('printer-driver-v5/config-v2: a Comprovante NUNCA é desviada (nem com item antigo salvo); etiqueta de produto ligada vai pra ZJ com papel ativo', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { createPrinterDriver } = require('../scripts/printer-driver.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rota-'));
  const pdf = path.join(dir, 'resumo.pdf'); fs.writeFileSync(pdf, '%PDF-1.4 teste');
  const cfgFile = path.join(dir, 'config.json');
  fs.writeFileSync(cfgFile, JSON.stringify({
    impressoras: { 'ZJ-9200': { fila: 'ZJ9200', driver: 'tspl', papelAtivo: 'bobina-58' } },
    rotas: { 'comprovante-marketplace': { ligado: true, nomeSistema: 'Comprovante', para: 'ZJ-9200' }, 'venda-marketplace': { ligado: true }, 'etiqueta-produto': { ligado: true } },
  }));
  const calls = []; const papeis = [];
  const env = { MDV_CUPS_PRINTERS: 'P50 Printer=P50:marklife', MDV_IMPRESSORAS_CONFIG: cfgFile, MDV_PRINT_PENDING_DIR: path.join(dir, 'pend'),
    MDV_REMOTE_PRINTERS: 'Comprovante=Lenovo@192.168.1.30:C:/x' };
  const exec = async (cmd, args) => { calls.push([cmd, ...args]); return { stdout: cmd === 'lpstat' ? 'P50\nZJ9200\n' : '' }; };
  const d = createPrinterDriver({ platform: 'linux', exec, env, encodeTspl: async (f, papel) => { papeis.push(papel); return Buffer.from('tspl'); } });
  await d.print(pdf, { printer: 'Comprovante', media: 'Custom.90x100mm' });
  assert.strictEqual(calls.filter((c) => c[0] === 'lp').length, 0);
  assert.strictEqual(calls.filter((c) => c[0] === 'scp').length, 2); // continua indo pro Lenovo
  calls.length = 0;
  await d.print(pdf, { printer: 'P50 Printer' });
  const lp = calls.filter((c) => c[0] === 'lp');
  assert.deepStrictEqual(lp[0].slice(1, 5), ['-d', 'ZJ9200', '-o', 'raw']);
  assert.strictEqual(papeis[0].id, 'bobina-58');
  await d.print(pdf, { printer: 'ZJ-9200', papel: 'etiqueta-40x30', semRota: true });
  assert.strictEqual(papeis[1].id, 'etiqueta-40x30');
  assert.deepStrictEqual((await d.getPrinters()).map((p) => p.name).filter((n) => /ZJ/.test(n)), ['ZJ-9200']);
  const cfg = require('../scripts/impressao-config.cjs');
  const carregada = cfg.carregar(env);
  assert.ok(!carregada.rotas['comprovante-marketplace']);
  assert.deepStrictEqual(cfg.copiasLigadas(carregada).map((c) => c.feed), ['pdv', 'site', 'marketplace', 'caixa', 'cancelamento', 'intervencao']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('printer-driver-v5: sem o arquivo de config nada muda (P50 continua indo pra P50)', async () => {
  const { createPrinterDriver } = require('../scripts/printer-driver.cjs');
  const calls = [];
  const env = { MDV_CUPS_PRINTERS: 'P50 Printer=P50:marklife', MDV_IMPRESSORAS_CONFIG: '/nao/existe.json' };
  const d = createPrinterDriver({ platform: 'linux', env, exec: async (c, a) => { calls.push([c, ...a]); return { stdout: '' }; }, encodeMarklife: async () => Buffer.from('p') });
  await d.print('/tmp/q.pdf', { printer: 'P50 Printer' });
  assert.deepStrictEqual(calls[0].slice(0, 3), ['lp', '-d', 'P50']);
});

// tspl-trabalhos-v1 (04/12/2026): via longa da ZJ em vários trabalhos, um de cada vez, esperando imprimir.
test('tspl-trabalhos-v1: ZJ recebe a via longa em trabalhos <= 24 KB, um por vez; para no 1º que falhar', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { createPrinterDriver } = require('../scripts/printer-driver.cjs');
  const { encodePage } = require('../scripts/tspl-label.cjs');
  const { PAPEIS_PADRAO } = require('../scripts/impressao-config.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zjtrab-'));
  try {
    const pdf = path.join(dir, 'via.pdf'); fs.writeFileSync(pdf, '%PDF-1.4 teste');
    const cfgFile = path.join(dir, 'config.json');
    fs.writeFileSync(cfgFile, JSON.stringify({ impressoras: { 'ZJ-9200': { fila: 'ZJ9200', driver: 'tspl', papelAtivo: 'bobina-58' } } }));
    const rows = 1928; const rowBytes = 48; const data = Buffer.alloc(rowBytes * rows);
    for (let y = 0; y < rows; y += 1) if (y % 100 < 60) data.fill(0x55, y * rowBytes, (y + 1) * rowBytes);
    const via = encodePage({ width: 384, height: rows, rowBytes, data }, PAPEIS_PADRAO['bobina-58']);
    const montar = (falharNo = 0) => {
      const eventos = []; let proximo = 200; const naFila = new Map(); const enviados = [];
      const exec = async (cmd, args) => {
        if (cmd === 'lp') {
          const id = `ZJ9200-${proximo++}`;
          enviados.push({ id, bytes: fs.readFileSync(args[args.length - 1]), titulo: args[args.indexOf('-t') + 1] });
          naFila.set(id, 2); // aparece na fila em 2 consultas
          eventos.push(`lp ${id}`);
          return { stdout: `id de requisição é ${id} (1 arquivo(s))` };
        }
        if (cmd === 'lpstat') {
          const linhas = [...naFila.entries()].filter(([, n]) => n > 0).map(([id]) => `${id}   cotacao   20480   sex 04 dez 2026 12:00:00`);
          for (const [id, n] of naFila) naFila.set(id, n - 1);
          eventos.push('lpstat');
          return { stdout: linhas.join('\n') };
        }
        return { stdout: '' };
      };
      const d = createPrinterDriver({ platform: 'linux', exec, env: { MDV_IMPRESSORAS_CONFIG: cfgFile, MDV_PRINT_PENDING_DIR: path.join(dir, 'pend') },
        encodeTspl: async () => via,
        sleep: async (ms) => { eventos.push(`espera ${ms}`); },
        lerErrosCups: (numero) => Number(numero) === falharNo });
      return { d, eventos, enviados };
    };
    const ok = montar();
    await ok.d.print(pdf, { printer: 'ZJ-9200', semRota: true });
    assert.ok(ok.enviados.length >= 4, `${ok.enviados.length} trabalhos`);
    for (const e of ok.enviados) assert.ok(e.bytes.length <= 24000, `${e.bytes.length} bytes`);
    assert.deepEqual(Buffer.concat(ok.enviados.map((e) => e.bytes)), via, 'a via inteira, na ordem');
    assert.match(ok.enviados[0].titulo, /via\.pdf \[bobina-58\] \(1\/\d+\)/);
    // o 2º só vai depois que o 1º saiu da fila e da espera de impressão (altura / 100 mm/s + 1,5 s)
    const i1 = ok.eventos.indexOf(`lp ${ok.enviados[0].id}`); const i2 = ok.eventos.indexOf(`lp ${ok.enviados[1].id}`);
    const entre = ok.eventos.slice(i1 + 1, i2);
    assert.ok(entre.filter((e) => e === 'lpstat').length >= 3, 'esperou sair da fila');
    assert.ok(entre.some((e) => /^espera (\d+)$/.test(e) && Number(e.split(' ')[1]) >= 1500), 'esperou imprimir');
    assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith('.bin')), 'não deixa arquivo .bin para trás');

    const falha = montar(201); // o 2º trabalho dá "Input/output error"
    await assert.rejects(falha.d.print(pdf, { printer: 'ZJ-9200', semRota: true }), /ZJ9200-201 \(2\/\d+\).*Input\/output error/);
    assert.equal(falha.enviados.length, 2, 'não manda o resto depois de uma falha');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('tspl-trabalhos-v1: via curta da ZJ continua num lp só, igual a antes', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { createPrinterDriver } = require('../scripts/printer-driver.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zjcurta-'));
  try {
    const cfgFile = path.join(dir, 'config.json');
    fs.writeFileSync(cfgFile, JSON.stringify({ impressoras: { 'ZJ-9200': { fila: 'ZJ9200', driver: 'tspl', papelAtivo: 'bobina-58' } } }));
    const calls = [];
    const d = createPrinterDriver({ platform: 'linux', env: { MDV_IMPRESSORAS_CONFIG: cfgFile, MDV_PRINT_PENDING_DIR: path.join(dir, 'p') },
      exec: async (c, a) => { calls.push([c, ...a]); return { stdout: '' }; }, encodeTspl: async () => Buffer.from('SIZE 58 mm,40 mm\r\nCLS\r\nBITMAP 40,0,1,1,0,\xff\r\nPRINT 1,1\r\n', 'latin1'),
      sleep: async () => { throw new Error('não deveria esperar'); } });
    await d.print(path.join(dir, 'v.pdf'), { printer: 'ZJ-9200', semRota: true });
    const lps = calls.filter((c) => c[0] === 'lp');
    assert.equal(lps.length, 1);
    assert.deepStrictEqual(lps[0].slice(1, 7), ['-d', 'ZJ9200', '-o', 'raw', '-t', 'v.pdf [bobina-58]']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
