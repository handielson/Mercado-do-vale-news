// tspl-label-v1 / impressao-config-v1
const test = require('node:test');
const assert = require('node:assert/strict');
const { encodePage, header, areaDots, escala } = require('../scripts/tspl-label.cjs');
const { carregar, resolver, papelDe, PAPEIS_PADRAO } = require('../scripts/impressao-config.cjs');

const pagina = (width, height, pretos = []) => {
  const rowBytes = Math.ceil(width / 8); const data = Buffer.alloc(rowBytes * height);
  for (const [x, y] of pretos) data[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
  return { width, height, rowBytes, data };
};

test('bobina contínua: GAP 0, altura acompanha o conteúdo + margem, centralizada na largura', () => {
  const papel = PAPEIS_PADRAO['bobina-58'];
  const out = encodePage(pagina(384, 80, [[0, 0]]), papel).toString('latin1');
  assert.match(out, /^SIZE 58 mm,22 mm\r\nGAP 0 mm,0 mm\r\n/); // 80 pontos = 10 mm + 12 de margem
  assert.match(out, /DENSITY 8\r\n/);
  assert.match(out, /CLS\r\nBITMAP 40,0,48,80,0,/); // (464-384)/2 = 40
  assert.match(out, /PRINT 1,1\r\n$/);
});

test('etiqueta com espaço e marca preta', () => {
  assert.match(header(PAPEIS_PADRAO['etiqueta-40x30'], 30), /^SIZE 40 mm,30 mm\r\nGAP 2 mm,0 mm\r\n/);
  assert.match(header({ tipo: 'marca', gap: 3, largura: 50 }, 30), /BLINE 3 mm,0 mm/);
  assert.deepStrictEqual(areaDots(PAPEIS_PADRAO['etiqueta-40x30']), { w: 320, h: 240 });
});

test('BITMAP do TSPL: bit 0 = preto (inverte o PBM)', () => {
  const out = encodePage(pagina(8, 1, [[0, 0]]), { tipo: 'gap', gap: 2, largura: 1, altura: 1 });
  const i = out.indexOf(Buffer.from('BITMAP')); const virg = out.indexOf(0x2c, out.indexOf(Buffer.from(',0,'), i) + 1);
  assert.strictEqual(out[virg + 1], 0x7f);
});

test('encolhe para caber: comprovante de 90 mm na bobina de 58 (área 48)', () => {
  assert.ok(Math.abs(escala([pagina(719, 800)], PAPEIS_PADRAO['bobina-58']) - 384 / 719) < 1e-9);
  assert.strictEqual(escala([pagina(300, 200)], PAPEIS_PADRAO['etiqueta-40x30']), 1);
});

test('config: rota ligada só vale se a impressora existe; papel da rota > ativo', () => {
  const cfg = { impressoras: { 'ZJ-9200': { fila: 'ZJ9200', driver: 'tspl', papelAtivo: 'etiqueta-50x30' } }, papeis: PAPEIS_PADRAO,
    rotas: { a: { nomeSistema: 'Comprovante', para: 'ZJ-9200', ligado: true, papel: '' }, b: { nomeSistema: 'X', para: 'Nao', ligado: true }, c: { tipo: 'copia', nomeSistema: 'Y', para: 'ZJ-9200', ligado: true } } };
  assert.deepStrictEqual(resolver(cfg, 'Comprovante'), { impressora: 'ZJ-9200', papel: '', rota: 'a' });
  assert.strictEqual(resolver(cfg, 'X'), null);
  assert.strictEqual(resolver(cfg, 'Y'), null); // via extra nunca desvia
  assert.strictEqual(papelDe(cfg, 'ZJ-9200', '').id, 'etiqueta-50x30');
  assert.strictEqual(papelDe(cfg, 'ZJ-9200', 'bobina-80').id, 'bobina-80');
  assert.strictEqual(carregar({ MDV_IMPRESSORAS_CONFIG: '/nao/existe.json' }), null);
});
