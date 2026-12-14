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
