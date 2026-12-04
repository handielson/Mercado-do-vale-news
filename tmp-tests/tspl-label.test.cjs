// tspl-label-v1 / impressao-config-v1
const test = require('node:test');
const assert = require('node:assert/strict');
const { encodePage, header, areaDots, escala, MAX_BITMAP_BYTES, dividirTrabalhos, MAX_TRABALHO_BYTES } = require('../scripts/tspl-label.cjs');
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

// tspl-pedacos-v1: via longa na bobina contínua sai em pedaços de no máximo MAX_BITMAP_BYTES, cortados em linha branca.
test('bobina contínua: via longa em pedaços (<= 20 KB), corte em linha branca, só o último destaca', () => {
  const pretos = [];
  for (let y = 0; y < 1928; y += 1) if (y % 100 < 60) for (let x = 0; x < 384; x += 7) pretos.push([x, y]); // faixas de 60 linhas pretas e 40 brancas
  const out = encodePage(pagina(384, 1928, pretos), PAPEIS_PADRAO['bobina-58']);
  const txt = out.toString('latin1');
  const pedacos = [...txt.matchAll(/SIZE 58 mm,(\d+) mm\r\n[\s\S]*?SET TEAR (ON|OFF)\r\nCLS\r\nBITMAP (\d+),(\d+),(\d+),(\d+),0,/g)]
    .map((m) => ({ mm: Number(m[1]), tear: m[2], wb: Number(m[5]), h: Number(m[6]) }));
  assert.ok(MAX_BITMAP_BYTES <= 20000);
  assert.ok(pedacos.length >= 5, `${pedacos.length} pedaços`);
  for (const p of pedacos) assert.ok(p.wb * p.h <= MAX_BITMAP_BYTES, `${p.wb * p.h} bytes`);
  assert.equal(pedacos.reduce((t, p) => t + p.h, 0), 1928, 'todas as linhas, nenhuma repetida');
  assert.deepEqual(pedacos.map((p) => p.tear), pedacos.map((_, i) => (i === pedacos.length - 1 ? 'ON' : 'OFF')));
  // tspl-ordem-v1: DIRECTION 1 → os pedaços vão do fim da via para o começo; cada corte cai numa linha branca
  assert.match(txt, /DIRECTION 1,0/);
  const naOrdemDaVia = [...pedacos].reverse();
  let y = 0;
  for (const p of naOrdemDaVia.slice(0, -1)) { y += p.h; assert.ok(y % 100 >= 60, `corte na linha ${y}`); }
  assert.equal(pedacos[0].mm, Math.ceil(pedacos[0].h / 8) + 12, 'margem do fim no pedaço com o fim da via (o 1º a sair)');
  assert.ok(pedacos.slice(1).every((p) => p.mm === Math.ceil(p.h / 8)), 'os outros sem margem');
  // via de até ~36 KB (as do PDV/site/caixa de sempre, que a ZJ imprime bem) continua num BITMAP só, igual a antes
  assert.equal((encodePage(pagina(384, 400, [[0, 0]]), PAPEIS_PADRAO['bobina-58']).toString('latin1').match(/BITMAP/g) || []).length, 1);
  assert.equal((encodePage(pagina(384, 700, [[0, 0]]), PAPEIS_PADRAO['bobina-58']).toString('latin1').match(/BITMAP/g) || []).length, 1, '700 linhas = 33,6 KB');
  // etiqueta (altura fixa) não é dividida
  assert.equal((encodePage(pagina(800, 800, [[0, 0]]), PAPEIS_PADRAO['etiqueta-100x100']).toString('latin1').match(/BITMAP/g) || []).length, 1);
});

// tspl-trabalhos-v1: a ZJ trava com TRABALHO grande (88 KB), mesmo em pedaços; o driver manda em trabalhos <= 24 KB.
test('dividirTrabalhos: agrupa pedaços em trabalhos de até 24 KB, com altura e velocidade de cada um', () => {
  const pretos = [];
  for (let y = 0; y < 1928; y += 1) if (y % 100 < 60) for (let x = 0; x < 384; x += 7) pretos.push([x, y]);
  const via = encodePage(pagina(384, 1928, pretos), PAPEIS_PADRAO['bobina-58']);
  const trabalhos = dividirTrabalhos(via);
  assert.equal(MAX_TRABALHO_BYTES, 24000);
  assert.ok(trabalhos.length >= 4, `${trabalhos.length} trabalhos`);
  for (const t of trabalhos) assert.ok(t.bytes.length <= MAX_TRABALHO_BYTES, `${t.bytes.length} bytes`);
  assert.deepEqual(Buffer.concat(trabalhos.map((t) => t.bytes)), via, 'juntos são exatamente a via (nada perdido nem repetido)');
  for (const t of trabalhos) assert.match(t.bytes.toString('latin1', 0, 5), /^SIZE /);
  const alturaTotal = [...via.toString('latin1').matchAll(/SIZE 58 mm,(\d+) mm/g)].reduce((a, m) => a + Number(m[1]), 0);
  assert.equal(trabalhos.reduce((a, t) => a + t.alturaMm, 0), alturaTotal);
  assert.ok(trabalhos.every((t) => t.velocidade === 4));
  // via de um pedaço só: um trabalho, os mesmos bytes
  const curta = encodePage(pagina(384, 400, [[0, 0]]), PAPEIS_PADRAO['bobina-58']);
  const um = dividirTrabalhos(curta);
  assert.equal(um.length, 1); assert.equal(um[0].bytes, curta);
});

// tspl-ordem-v1 (regressão da v1.2.963, venda 6193AFCD): prova a ORDEM NO PAPEL. Modelo da bobina contínua: cada PRINT
// sai depois do anterior; com DIRECTION 1 o pedaço sai girado 180° (o começo dele por último, perto da impressora),
// então na leitura o que saiu depois fica EM CIMA. Com DIRECTION 0 o que saiu depois fica embaixo.
function viaNoPapel(tspl) {
  const txt = tspl.toString('latin1');
  const etiquetas = [];
  for (const m of txt.matchAll(/SIZE [\d.]+ mm,(\d+) mm\r\n[\s\S]*?DIRECTION (\d),0[\s\S]*?BITMAP (\d+),(\d+),(\d+),(\d+),0,/g)) {
    const [, mm, dir, , y, wb, h] = m.map(Number);
    const ini = m.index + m[0].length;
    const linhas = [];
    for (let r = 0; r < mm * 8; r += 1) {
      const dentro = r >= y && r < y + h;
      linhas.push(dentro ? Buffer.from(tspl.subarray(ini + (r - y) * wb, ini + (r - y + 1) * wb)) : Buffer.alloc(wb, 0xff));
    }
    etiquetas.push({ dir, linhas }); // cada etiqueta lida em pé = o bitmap como foi desenhado
  }
  const ordem = etiquetas[0].dir === 1 ? [...etiquetas].reverse() : etiquetas;
  return ordem.flatMap((e) => e.linhas);
}
// faixa k (de cima para baixo) tem k+1 bytes pretos no começo da linha: dá para ler a ordem no papel
function faixas(linhas) {
  const lidas = [];
  let antes = 0;
  for (const l of linhas) {
    let pretos = 0; while (pretos < l.length && l[pretos] === 0x00) pretos += 1;
    if (pretos && pretos !== antes) lidas.push(pretos);
    antes = pretos;
  }
  return lidas;
}
for (const girar of [false, true]) {
  test(`tspl-ordem-v1: via longa sai na ordem certa no papel (DIRECTION ${girar ? 0 : 1})`, () => {
    const largura = 384; const rowBytes = 48; const altura = 1928; const data = Buffer.alloc(rowBytes * altura);
    const n = Math.floor(altura / 100);
    for (let y = 0; y < altura; y += 1) {
      const k = Math.floor(y / 100);
      if (y % 100 < 60 && k < n) data.fill(0xff, y * rowBytes, y * rowBytes + k + 1); // PBM: 1 = preto
    }
    const papel = { ...PAPEIS_PADRAO['bobina-58'], girar };
    const tspl = encodePage({ width: largura, height: altura, rowBytes, data }, papel);
    assert.ok((tspl.toString('latin1').match(/BITMAP/g) || []).length > 1, 'via dividida');
    assert.deepEqual(faixas(viaNoPapel(tspl)), Array.from({ length: n }, (_, k) => k + 1), 'de cima para baixo: começo da via ... fim');
    // e o driver manda os trabalhos na ordem do arquivo (dividirTrabalhos não reordena)
    assert.deepEqual(Buffer.concat(dividirTrabalhos(tspl, 20000).map((t) => t.bytes)), tspl);
    const tear = [...tspl.toString('latin1').matchAll(/SET TEAR (ON|OFF)/g)].map((m) => m[1]);
    assert.deepEqual(tear, tear.map((_, i) => (i === tear.length - 1 ? 'ON' : 'OFF')), 'só o último a sair avança para destacar');
  });
}
