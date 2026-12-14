'use strict';
// tv-loja-v1: catálogo da TV por marca (memórias, Pix, 12x, cores) e controle (modelo volta ao catálogo em 2 min).
const test = require('node:test');
const assert = require('node:assert/strict');
const { montarCatalogo, memorias, createTvLoja, VOLTA_MS } = require('../services/tvLoja.cjs');

test('memorias: curta e longa', () => {
  assert.deepEqual(memorias('4GB RAM • 128GB'), { curta: '4/128 GB', longa: '4GB + 128GB' });
  assert.deepEqual(memorias('8GB RAM • 1TB'), { curta: '8/1 TB', longa: '8GB + 1TB' });
});

const prod = (id, cor, foto) => ({ id, specs: JSON.stringify({ color: cor }), model_color_images: JSON.stringify([foto]) });
test('montarCatalogo: junta memórias do mesmo modelo, cores sem repetir, cartão pelo preço', () => {
  const grupos = [
    { id: 'Xiaomi|model:1|4gb ram • 128gb', brand: 'Xiaomi', name: 'Redmi Note 17', memory: '4GB RAM • 128GB', priceCents: 138500, products: [prod('a', 'Verde', 'https://x/v.jpg')] },
    { id: 'Xiaomi|model:1|8gb ram • 256gb', brand: 'Xiaomi', name: 'Redmi Note 17', memory: '8GB RAM • 256GB', priceCents: 165900, products: [prod('b', 'Preto', 'https://x/p.jpg'), prod('c', 'Roxo', 'https://x/r.jpg'), prod('d', 'Preto', 'https://x/p2.jpg')] },
    { id: 'POCO|model:2|8gb ram • 256gb', brand: 'POCO', name: 'Poco X8', memory: '8GB RAM • 256GB', priceCents: 199900, products: [prod('e', 'Azul', 'https://x/a.jpg')] },
  ];
  const cat = montarCatalogo(grupos, { hex: new Map([['preto', '#111111']]), cartao: new Map([[138500, { installments: 12, value: 12915, total: 154982 }]]) });
  assert.deepEqual(cat.map((b) => b.marca), ['Xiaomi', 'POCO']);
  const m = cat[0].modelos[0];
  assert.equal(cat[0].modelos.length, 1);
  assert.equal(m.foto, 'https://x/v.jpg');
  assert.deepEqual(m.variacoes.map((v) => v.curta), ['4/128 GB', '8/256 GB']);
  assert.deepEqual(m.variacoes[0].cartao, { parcelas: 12, parcela: 12915, total: 154982 });
  assert.equal(m.variacoes[1].cartao, null);
  assert.deepEqual(m.variacoes[1].cores.map((c) => [c.nome, c.hex]), [['Preto', '#111111'], ['Roxo', '']]);
});

test('estado: mostrar um modelo e voltar sozinho ao catálogo em 2 min; modelo fora de venda é recusado', async () => {
  const t = 1000;
  const real = createTvLoja({ pool: { query: async (sql) => [[]] }, agora: () => t });
  assert.equal(real.lerEstado().modo, 'catalogo');
  await assert.rejects(real.mostrar({ modelo: 'nao-existe' }), /não está mais à venda/);
  assert.equal((await real.mostrar({ modelo: null })).modo, 'catalogo');
  assert.ok(VOLTA_MS === 120000);
});

test('tv-loja-v2: tvDoDisplay — só display marcado como TV; IP/MAC validados; MAC lido pela Telma vale se faltar', () => {
  const { tvDoDisplay } = require('../services/tvLoja.cjs');
  assert.equal(tvDoDisplay({ id: 'a', name: 'Caixa', is_active: 1, settings_json: '{}' }), null);
  const tv = tvDoDisplay({ id: 'b', name: 'TV balcão', is_active: 1, paired_at: '2026-12-14', settings_json: JSON.stringify({ tvLoja: { ativa: true, ip: '192.168.1.100', mac: '' } }) }, { mac: '26:5d:c9:82:fd:6a', instalar: 'pendente' });
  assert.deepEqual([tv.ip, tv.mac, tv.ligado, tv.pareada, tv.instalar], ['192.168.1.100', '26:5d:c9:82:fd:6a', true, true, 'pendente']);
  const pausada = tvDoDisplay({ id: 'c', name: 'X', is_active: 1, settings_json: { tvLoja: { ativa: true, ip: '999.1.1.1', horarioAuto: false } } });
  assert.deepEqual([pausada.ip, pausada.ligado], ['', false]);
});

test('tv-loja-v2: estado por TV — "todas" vale para todas; uma TV escolhida só muda ela; volta em 2 min', async () => {
  let t = 1000;
  const tv = createTvLoja({ pool: null, agora: () => t, gerarCatalogo: async () => ({ marcas: [{ marca: 'X', modelos: [{ id: 'm1' }, { id: 'm2' }] }] }) });
  await tv.mostrar({ modelo: 'm1' }); // todas
  assert.equal(tv.lerEstado('tv-a').modelo, 'm1');
  assert.equal(tv.lerEstado('tv-b').modelo, 'm1');
  t += 10; await tv.mostrar({ modelo: 'm2', tela: 'tv-a' });
  assert.equal(tv.lerEstado('tv-a').modelo, 'm2');
  assert.equal(tv.lerEstado('tv-b').modelo, 'm1');
  t += VOLTA_MS + 1;
  assert.equal(tv.lerEstado('tv-a').modo, 'catalogo');
  assert.equal(tv.lerEstado('tv-b').modo, 'catalogo');
  await assert.rejects(tv.mostrar({ modelo: 'zz', tela: 'tv-a' }), /não está mais à venda/);
});

test('tv-loja-v3/v9: validarProg — padrão; limites e listas; só aparelhos (sem páginas por marca)', () => {
  const { validarProg, PADRAO_PROG } = require('../services/tvLoja.cjs');
  assert.deepEqual(validarProg({}), { ...PADRAO_PROG });
  const v = validarProg({ modo: 'aparelhos', segModelo: 2, segCatalogo: 999, cardsPorTela: 7, marcas: ['Xiaomi', 'Xiaomi', ''], ocultos: ['a'] });
  assert.deepEqual([v.modo, v.segModelo, v.segCatalogo, v.cardsPorTela, v.marcas, v.ocultos], ['aparelhos', 5, 120, 6, ['Xiaomi'], ['a']]);
  assert.equal(validarProg({ modo: 'xx' }).modo, 'aparelhos');
  assert.equal(validarProg({ modo: 'intercalado' }).modo, 'aparelhos');
  assert.equal(validarProg({ modo: 'paginas' }).modo, 'aparelhos');
});

test('tv-loja-v7: especificacoesDe — ficha do modelo (objeto/lista) ou frases da descrição', () => {
  const { especificacoesDe } = require('../services/tvLoja.cjs');
  assert.deepEqual(especificacoesDe({ model_custom_specs: JSON.stringify({ Tela: '6,99" AMOLED 120 Hz', Bateria: '' }) }), [{ titulo: 'Tela', texto: '6,99" AMOLED 120 Hz' }]);
  assert.deepEqual(especificacoesDe({ model_custom_specs: [{ label: 'Câmera', value: '108 MP' }] }), [{ titulo: 'Câmera', texto: '108 MP' }]);
  const d = especificacoesDe({ model_description: 'O Redmi Note 17 é focado em autonomia. Tela AMOLED de 6,99 polegadas com 120 Hz. Ok.' });
  assert.deepEqual(d.map((x) => x.texto), ['O Redmi Note 17 é focado em autonomia.', 'Tela AMOLED de 6,99 polegadas com 120 Hz.']);
  assert.deepEqual(especificacoesDe({}), []);
});

test('tv-loja-v7: mostrar com exibir = specs | video; vídeo fica até 5 min', async () => {
  let t = 1000;
  const tv = createTvLoja({ pool: null, agora: () => t, gerarCatalogo: async () => ({ marcas: [{ marca: 'X', modelos: [{ id: 'm1' }] }] }) });
  assert.equal((await tv.mostrar({ modelo: 'm1', exibir: 'specs' })).exibir, 'specs');
  const v = await tv.mostrar({ modelo: 'm1', exibir: 'video' });
  assert.equal(v.exibir, 'video'); assert.equal(v.ate - t, 5 * 60e3);
  assert.equal((await tv.mostrar({ modelo: 'm1', exibir: 'xx' })).exibir, 'aparelho');
});

// tv-loja-v8: ficha do cadastro (template_values), cor escolhida no admin, destaques e comparar
const { fichaDe, aplicarCorFoto, validarProg } = require('../services/tvLoja.cjs');
test('fichaDe: campos do template na ordem da TV, valor curto e detalhe', () => {
  const f = fichaDe({ model_template_values: JSON.stringify({ nfc: 'Sim', display: 6.7, celular_fps_display: '90', battery_mah: 5000, cam_principal_mpx: '50 MP (principal) + 5 MP (ultrawide)', celular_biometria: 'Lateral (Integrado ao botão liga/desliga)', irda: 'no', mercado_livre: { a: 1 } }) });
  assert.deepEqual(f.map((x) => x.chave), ['display', 'celular_fps_display', 'cam_principal_mpx', 'battery_mah', 'nfc', 'celular_biometria', 'irda']);
  assert.equal(f[0].valor, '6,7"'); assert.equal(f[1].valor, '90 Hz'); assert.equal(f[2].valor, '50 MP'); assert.match(f[2].detalhe, /ultrawide/);
  assert.equal(f[3].valor, '5.000 mAh'); assert.equal(f.find((x) => x.chave === 'irda').valor, 'Não');
  const bio = f.find((x) => x.chave === 'celular_biometria'); assert.equal(bio.valor, 'Lateral'); assert.equal(bio.detalhe, 'Integrado ao botão liga/desliga');
  assert.deepEqual(fichaDe({ model_template_values: null, model_nfc: 'yes' }).map((x) => [x.chave, x.valor]), [['nfc', 'Sim']]);
});
test('aplicarCorFoto e validarProg (destaques e corFoto)', () => {
  const marcas = [{ marca: 'X', modelos: [{ id: 'm1', foto: 'https://a', variacoes: [{ cores: [{ nome: 'Verde', foto: 'https://v' }, { nome: 'Azul', foto: 'https://z' }] }] }] }];
  assert.equal(aplicarCorFoto(marcas, { m1: 'azul' })[0].modelos[0].foto, 'https://z');
  assert.equal(aplicarCorFoto(marcas, { m1: 'Roxo' })[0].modelos[0].foto, 'https://a');
  const v = validarProg({ destaques: ['nfc', 'xpto', 'battery_mah', 'display', 'antutu'], corFoto: { m1: 'Azul', m2: '' } });
  assert.deepEqual(v.destaques, ['nfc', 'battery_mah', 'display']); assert.deepEqual(v.corFoto, { m1: 'Azul' });
  assert.deepEqual(validarProg({}).destaques, ['nfc']);
});
test('mostrar comparar: 2 a 4 aparelhos à venda, volta ao catálogo em 3 min', async () => {
  let t = 1000;
  const cat = { marcas: [{ marca: 'X', modelos: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }] };
  const tv = createTvLoja({ pool: null, agora: () => t, gerarCatalogo: async () => cat });
  await assert.rejects(tv.mostrar({ exibir: 'comparar', modelos: ['a'] }), /2 a 4/);
  await assert.rejects(tv.mostrar({ exibir: 'comparar', modelos: ['a', 'z'] }), /não está mais à venda/);
  const e = await tv.mostrar({ exibir: 'comparar', modelos: ['a', 'b', 'c'] });
  assert.equal(e.modo, 'comparar'); assert.deepEqual(e.modelos, ['a', 'b', 'c']);
  t += 3 * 60e3 + 1; assert.equal(tv.lerEstado().modo, 'catalogo');
});

// tv-loja-v13: blueprint automático = ficha da TV; só grava com o hash atual
test('salvarBlueprint: confere hash, JPEG e grava no modelo', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { hashBlueprint } = require('../services/tvLoja.cjs');
  const m = { id: 'x', marca: 'Xiaomi', nome: 'Redmi 17 4G', foto: 'https://f', fotoPai: 'https://pai', variacoes: [], ficha: [{ chave: 'nfc', rotulo: 'NFC', valor: 'Sim', detalhe: '' }], especificacoes: [], modeloDbId: 'mod-1' };
  m.blueprintHash = hashBlueprint(m);
  assert.notEqual(hashBlueprint({ ...m, fotoPai: 'https://outra' }), m.blueprintHash);
  const sql = []; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-'));
  const tv = createTvLoja({ pool: { query: async (q, p) => { sql.push([q, p]); return [[]]; } }, uploadsDir: dir, gerarCatalogo: async () => ({ marcas: [{ marca: 'Xiaomi', modelos: [m] }] }) });
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(30000)]).toString('base64');
  await assert.rejects(tv.salvarBlueprint({ modeloDbId: 'mod-1', hash: 'a'.repeat(64), jpeg }), /mudou/);
  await assert.rejects(tv.salvarBlueprint({ modeloDbId: 'mod-1', hash: m.blueprintHash, jpeg: 'abc' }), /inválida/);
  const r = await tv.salvarBlueprint({ modeloDbId: 'mod-1', hash: m.blueprintHash, jpeg });
  assert.match(r.url, /\/images\/products\/blueprints\/blueprint-redmi-17-4g-[a-f0-9]{12}\.jpg\?v=/);
  assert.ok(fs.existsSync(path.join(dir, 'products/blueprints')));
  assert.match(sql[0][0], /UPDATE models SET blueprint_image_url/); assert.equal(sql[0][1][2], 'mod-1');
  fs.rmSync(dir, { recursive: true, force: true });
});
