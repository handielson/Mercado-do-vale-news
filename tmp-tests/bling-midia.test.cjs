'use strict';
// bling-midia-v1 (13/12/2026): o PUT do Bling troca as fotos; as internas do GET voltam como imagensURL (53 ativos ficaram sem foto).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { midiaPreservada, paraPut, temFoto } = require('../services/blingMidia.cjs');
const { createNcmAuto } = require('../services/ncmAuto.cjs');

test('internas e externas são preservadas em imagensURL; vídeo fica', () => {
  const m = midiaPreservada({ midia: { video: { url: 'v' }, imagens: { internas: [{ link: 'https://s3/a.jpg' }], externas: [{ link: 'https://i/b.png' }], imagensURL: [] } } });
  assert.deepEqual(m, { imagens: { imagensURL: [{ link: 'https://i/b.png' }, { link: 'https://s3/a.jpg' }] }, video: { url: 'v' } });
  assert.deepEqual(midiaPreservada({}), { imagens: {} });
});
test('links externos de fotos migradas são reenviados sem duplicatas no pai e na variação', () => {
  const link = 'https://api.xiaomipetrolina.com.br/images/products/sku/foto.png';
  const p = { id: 1, midia: { imagens: { externas: [{ link }], imagensURL: [{ link }] } }, variacoes: [{ id: 2, midia: { imagens: { externas: [{ link: 'https://cdn.example/v.jpg' }] } } }] };
  const payload = paraPut(p, { tributacao: { ncm: '1' } });
  assert.deepEqual(payload.midia.imagens, { imagensURL: [{ link }] });
  assert.deepEqual(payload.variacoes[0].midia.imagens, { imagensURL: [{ link: 'https://cdn.example/v.jpg' }] });
});
test('paraPut: sem estoque, mídia preservada no pai e nas variações; extra.midia manda', () => {
  const d = { id: 1, estoque: { minimo: 0 }, midia: { imagens: { internas: [{ link: 'https://s3/p.jpg' }] } }, variacoes: [{ id: 2, estoque: {}, midia: { imagens: { internas: [{ link: 'https://s3/v.jpg' }] } } }] };
  const p = paraPut(d, { tributacao: { ncm: '1' } });
  assert.ok(!('estoque' in p)); assert.ok(!('estoque' in p.variacoes[0]));
  assert.deepEqual(p.midia.imagens.imagensURL, [{ link: 'https://s3/p.jpg' }]);
  assert.deepEqual(p.variacoes[0].midia.imagens.imagensURL, [{ link: 'https://s3/v.jpg' }]);
  assert.deepEqual(paraPut(d, { midia: { imagens: { imagensURL: [{ link: 'https://x' }] } } }).midia, { imagens: { imagensURL: [{ link: 'https://x' }] } });
  assert.ok(temFoto(d)); assert.ok(!temFoto({ midia: { imagens: { internas: [], externas: [] } } }));
});
test('ncm-auto usa paraPut (a troca de NCM não apaga mais as fotos)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'services', 'ncmAuto.cjs'), 'utf8');
  assert.match(src, /const payload = paraPut\(produto/);
});
test('repor-fotos: só quem está sem foto no Bling, com a 1ª foto do MdV, pais primeiro', async () => {
  const puts = [];
  const pool = { async query(sql) { if (/FROM products WHERE UPPER/.test(sql)) return [[
    { sku: 'V1', bling_id: '11', is_parent: 0, images: '["https://mdv/v1.webp"]' }, { sku: 'P1', bling_id: '10', is_parent: 1, images: '["https://mdv/p1.jpg","https://mdv/p1b.jpg"]' },
    { sku: 'C1', bling_id: '12', is_parent: 0, images: '["https://mdv/c1.jpg"]' }, { sku: 'S1', bling_id: null, is_parent: 0, images: '[]' }]]; return [[]]; } };
  const prod = { 10: { id: 10, midia: { imagens: { internas: [] } }, variacoes: [{ id: 11, midia: { imagens: {} } }] }, 11: { id: 11, midia: { imagens: {} } }, 12: { id: 12, midia: { imagens: { internas: [{ link: 'https://s3/c.jpg' }] } } } };
  const bling = { async get(p) { return { status: 200, json: { data: prod[p.split('/')[1]] } }; }, async put(p, b) { puts.push([p, b]); return { status: 200, json: {} }; } };
  const api = createNcmAuto({ pool, bling, pausaMs: 0, logger: { info() {}, error() {} } });
  const sim = await api.reporFotos({ skus: ['V1', 'P1', 'C1', 'S1'] });
  assert.equal(puts.length, 0); assert.deepEqual(sim.itens.map((x) => x.sku), ['P1', 'V1', 'C1', 'S1']);
  const r = await api.reporFotos({ skus: ['V1', 'P1', 'C1', 'S1'], modo: 'aplicar' });
  assert.deepEqual(puts.map((x) => x[0]), ['produtos/10', 'produtos/11']);
  assert.deepEqual(puts[0][1].midia, { imagens: { imagensURL: [{ link: 'https://mdv/p1.jpg' }] } });
  assert.equal(r.itens.find((x) => x.sku === 'C1').pulado, 'já tem foto no Bling');
  assert.equal(r.itens.find((x) => x.sku === 'S1').pulado, 'sem ligação com o Bling');
});

test('rotas fiscal e dimensões e patch de produção usam a preservação de mídia', () => {
  const { patch } = require('../scripts/deploy-bling-links.cjs');
  for (const name of ['vps_server.js', 'vps_server.cjs']) {
    const source = fs.readFileSync(path.join(__dirname, '..', name), 'utf8').replace(/\r\n/g, '\n');
    assert.match(source, /blingMidia\.cjs'\)\.paraPut\(produto, \{ tributacao: tributacaoNova \}\)/);
    assert.match(source, /blingMidia\.cjs'\)\.paraPut\(produto, \{\s*pesoBruto: updateData\.pesoBruto/);
    assert.equal(patch(source), source);
  }
});

test('bling-estoque-minimo-v1: o PUT leva mínimo e localização de volta, nunca o saldo', () => {
  const { paraPut, semSaldo } = require('../services/blingMidia.cjs');
  const e = { minimo: 1, maximo: 0, crossdocking: 0, localizacao: ' A-3 ', saldoVirtualTotal: 7, saldoFisicoTotal: 7 };
  const p = paraPut({ id: 1, estoque: e, variacoes: [{ id: 2, estoque: { ...e, minimo: 2 } }, { id: 3, estoque: { minimo: 0, maximo: 0, crossdocking: 0, localizacao: '', saldoVirtualTotal: 5 } }] });
  assert.deepEqual(p.estoque, { minimo: 1, maximo: 0, crossdocking: 0, localizacao: 'A-3' });
  assert.equal(p.variacoes[0].estoque.minimo, 2); assert.equal('estoque' in p.variacoes[1], false);
  assert.ok(!JSON.stringify(p).includes('saldo')); assert.equal('estoque' in semSaldo({ id: 1 }), false);
  for (const f of ['blingMidia', 'entradaConferenciaServer', 'preCadastroBling']) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'services', `${f}.cjs`), 'utf8'), /delete (payload|c|x)\.estoque;/);
});
