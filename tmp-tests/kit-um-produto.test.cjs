'use strict';
// kit-um-produto-v1 (08/12/2026, decisões do dono): kit de UM produto só (combo com um componente fixo, ex.: o kit da fase 2
// dos kits automáticos) pode virar anúncio no ML. combos-auto-v1 (09/12): combo FIXO de vários produtos (película + capa) também passa;
// combo com escolha continua recusado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { faltaParaAnunciar } = require('../services/agentMercadoLivreDraft.cjs');
const { buildPublication, comboDeUmProduto, estoqueEfetivo, comboColunasSql } = require('../services/mercadoLivrePublication.cjs');

const base = { id: '22222222-2222-4222-8222-222222222222', sku: 'HKA024K5', name: 'Kit 5 Fonte', status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0,
  price_retail: '17490.00', price_cost: '3750.00', images: '["https://x/1.jpg"]', stock_quantity: 0 };
const kitUm = { ...base, is_combo: 1, combo_filhos: 1, combo_escolha: 0, combo_estoque: 11 };
const comboVarios = { ...base, is_combo: 1, combo_filhos: 2, combo_escolha: 0, combo_estoque: 4 };
const comboEscolha = { ...base, is_combo: 1, combo_filhos: 1, combo_escolha: 3, combo_estoque: 4 };

test('equipe de anúncios: kit de UM produto e combo fixo de vários passam; combo com escolha continua fora', () => {
  assert.equal(comboDeUmProduto(kitUm), true);
  assert.equal(faltaParaAnunciar(kitUm), '');
  assert.equal(faltaParaAnunciar(comboVarios), ''); // combos-auto-v1
  assert.equal(faltaParaAnunciar(comboEscolha), 'pai, virtual, brinde ou kit com escolha');
  assert.equal(faltaParaAnunciar({ ...kitUm, combo_estoque: 0 }), 'sem estoque'); // avulsas abaixo de N: sem kit
  assert.equal(faltaParaAnunciar({ ...base, is_combo: 1 }), 'pai, virtual, brinde ou kit com escolha'); // sem as colunas = fora (na dúvida, fora)
  assert.equal(faltaParaAnunciar({ ...base, is_combo: 0, stock_quantity: 3 }), ''); // avulso comum como antes
  assert.equal(faltaParaAnunciar({ ...base, is_parent: 1, stock_quantity: 3 }), 'pai, virtual, brinde ou kit');
});

test('estoque efetivo: kit de um produto usa avulsas ÷ N; o resto segue stock_quantity', () => {
  assert.equal(estoqueEfetivo(kitUm), 11);
  assert.equal(estoqueEfetivo({ ...kitUm, combo_estoque: null }), 0);
  assert.equal(estoqueEfetivo({ ...base, is_combo: 0, stock_quantity: 7 }), 7);
  assert.equal(estoqueEfetivo(comboVarios), 4); // combos-auto-v1: combo fixo de vários = o menor entre os itens
  assert.match(comboColunasSql('p'), /COUNT\(DISTINCT pcx\.child_product_id\).*AS combo_filhos.*AS combo_escolha.*FLOOR\(MIN\(.*\/ NULLIF\(pcz\.quantity,0\)\)\).*AS combo_estoque/s);
});

test('publicação (buildPublication): combo com escolha recusa com a mensagem de kit; kit de um produto e combo fixo passam dessa trava', () => {
  const draft = { productId: base.id, sku: base.sku, fields: {} };
  const kitMsg = /Kits com estoque composto/;
  assert.throws(() => buildPublication(draft, { ...comboVarios, stock_quantity: 4 }, 'legacy', null, []), (e) => !kitMsg.test(e.message)); // combos-auto-v1
  assert.throws(() => buildPublication(draft, { ...comboEscolha, stock_quantity: 4 }, 'legacy', null, []), kitMsg);
  // kit de um produto: a trava do kit não barra (o próximo erro já é o do rascunho incompleto)
  assert.throws(() => buildPublication(draft, { ...kitUm, stock_quantity: 11 }, 'legacy', null, []), (e) => !kitMsg.test(e.message));
});

test('Lia (agentMercadoLivrePublish) e base/candidatos leem as colunas do combo; candidatos da Sabrina continuam sem combo', () => {
  const lia = fs.readFileSync(require.resolve('../services/agentMercadoLivrePublish.cjs'), 'utf8');
  assert.match(lia, /comboColunasSql\('products'\)/);
  assert.match(lia, /const estoque = Math\.trunc\(estoqueEfetivo\(produto\)\)/);
  const draft = fs.readFileSync(require.resolve('../services/agentMercadoLivreDraft.cjs'), 'utf8');
  assert.match(draft, /\$\{comboColunasSql\('p'\)\}/);
  assert.match(draft, /COALESCE\(p\.is_combo, 0\) = 0 AND p\.stock_quantity > 0/);
  assert.match(draft, /estoque: estoqueEfetivo\(row\)/);
});
