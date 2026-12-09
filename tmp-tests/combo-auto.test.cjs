'use strict';
// combos-auto-v1 + combos-foto-v1 (09/12/2026): Cora dos Combos — película + capa do mesmo celular.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createComboAuto, modelosDoNome, precoCombo, payloadBling, ehComboCerto, skuCombo, chaveCombo, ehFotoCombo, pastaCombo } = require('../services/comboAuto.cjs');

const P1 = '11111111-1111-4111-8111-111111111111', P2 = '22222222-2222-4222-8222-222222222222', P3 = '33333333-3333-4333-8333-333333333333';

test('modelos do nome: "para", vários com | e /, marca herdada, Pró vira pro, cor fora', () => {
  assert.deepEqual(modelosDoNome('Capa de Silicone Para Redmi Note 13 4G Cor:Preto'), ['redmi note 13 4g']);
  assert.deepEqual(modelosDoNome('Película 3D Privativa para Iphone 16 Pró Max / 17 Pró Max'), ['iphone 16 pro max', 'iphone 17 pro max']);
  assert.deepEqual(modelosDoNome('Capa Anti Impacto Compatível com Redmi 14C | Poco C75'), ['redmi 14c', 'poco c75']);
  assert.deepEqual(modelosDoNome('Fone Bluetooth X'), []);
});

test('preço: soma − 7% terminando em ,90; nunca abaixo da margem; não sugere se sair mais caro que separado', () => {
  const a = precoCombo([{ precoCents: 2990, custoCents: 500 }, { precoCents: 3990, custoCents: 900 }]);
  assert.deepEqual([a.precoCents, a.somaCents, a.vale, a.pisoMargem], [6490, 6980, true, false]);
  const b = precoCombo([{ precoCents: 1000, custoCents: 900 }, { precoCents: 1000, custoCents: 900 }]);
  assert.equal(b.vale, false);
});

test('Bling: composição formato E, estoque virtual, cada item × 1; reconhece o combo já criado', () => {
  const p = payloadBling({ tributacao: { ncm: '39269090', origem: 0 }, unidade: 'UN' }, { componentes: [{ blingId: '10' }, { blingId: '20' }], nome: 'Kit', sku: 'CB-A-B', precoCents: 6490, descricaoCurta: 'x', pesoLiquido: 0.1, pesoBruto: 0.2 });
  assert.equal(p.formato, 'E'); assert.equal(p.preco, 64.9);
  assert.deepEqual(p.estrutura, { tipoEstoque: 'V', lancamentoEstoque: '', componentes: [{ produto: { id: 10 }, quantidade: 1 }, { produto: { id: 20 }, quantidade: 1 }] });
  assert.equal(ehComboCerto({ formato: 'E', estrutura: { componentes: [{ produto: { id: 20 }, quantidade: 1 }, { produto: { id: 10 }, quantidade: 1 }] } }, ['10', '20']), true);
  assert.equal(ehComboCerto({ formato: 'E', estrutura: { componentes: [{ produto: { id: 10 }, quantidade: 2 }] } }, ['10']), false);
  assert.equal(skuCombo('PEL1', 'CAP2'), 'CB-PEL1-CAP2');
  assert.equal(chaveCombo([P2, P1]), `${P1}+${P2}`);
});

test('foto: só aceita URL nossa de combos; pasta estável pelo combo', () => {
  assert.equal(ehFotoCombo('https://api.xiaomipetrolina.com.br/images/combos/abc/montada-1.jpg'), true);
  assert.equal(ehFotoCombo('https://outro.com/x.jpg'), false);
  assert.equal(ehFotoCombo('https://api.xiaomipetrolina.com.br/images/combos/../x.jpg'), false);
  assert.equal(pastaCombo('a+b'), pastaCombo('a+b'));
});

function fakePool(produtos, extra = {}) {
  return { async query(sql, p = []) {
    if (/FROM products p LEFT JOIN categories/.test(sql)) return [produtos];
    if (/FROM product_combos pc JOIN products k/.test(sql)) return [extra.combos || []];
    if (/CREATE TABLE/.test(sql)) return [[]];
    if (/FROM products WHERE id = \?/.test(sql)) return [produtos.filter((x) => x.id === p[0]).map((x) => ({ ...x, status: 'active', is_combo: 0, is_parent: 0, is_virtual: 0, is_gift: 0 }))];
    if (/FROM mdv_combos_criados/.test(sql)) return [[]];
    if (/WHERE UPPER\(TRIM\(sku\)\)/.test(sql)) return [[]];
    return [[]];
  } };
}
const prod = (id, name, sku, est, preco, custo, cat) => ({ id, name, sku, stock_quantity: est, price_retail: preco, price_cost: custo, bling_id: id === P1 ? '10' : id === P2 ? '20' : '30', images: '["https://x.com/a.jpg"]', cat });

test('sugestões: película + capa do mesmo modelo, a de mais estoque; pula combo que já existe', async () => {
  const produtos = [prod(P1, 'Película 3D para Redmi Note 13 4G', 'PEL1', 5, 1990, 300, 'Películas'), prod(P2, 'Capa Silicone Para Redmi Note 13 4G Cor:Preto', 'CAP2', 3, 3990, 900, 'Capinhas'),
    prod(P3, 'Capa Silicone Para Redmi Note 13 4G Cor:Azul', 'CAP3', 9, 3990, 900, 'Capinhas')];
  const c = createComboAuto({ pool: fakePool(produtos) });
  const r = await c.sugestoes({});
  assert.equal(r.itens.length, 1);
  assert.deepEqual(r.itens[0].itens.map((i) => i.sku), ['PEL1', 'CAP3']);
  assert.equal(r.itens[0].estoque, 5);
  const c2 = createComboAuto({ pool: fakePool(produtos, { combos: [{ filhos: chaveCombo([P1, P3]) }] }) });
  assert.equal((await c2.sugestoes({})).itens.length, 0);
});

test('criar: só com a aprovação do dono; validar mostra o payload sem gravar no Bling', async () => {
  const produtos = [prod(P1, 'Película 3D para Redmi Note 13 4G', 'PEL1', 5, 1990, 300, 'Películas'), prod(P3, 'Capa Silicone Para Redmi Note 13 4G Cor:Azul', 'CAP3', 9, 3990, 900, 'Capinhas')];
  const posts = [];
  const bling = { get: async (p) => (p.startsWith('produtos?') ? { status: 200, json: { data: [] } } : { status: 200, json: { data: { id: p.endsWith('10') ? 10 : 30, formato: 'S', tributacao: { ncm: '39269090' } } } }),
    post: async (p, b) => { posts.push(b); return { status: 201, json: { data: { id: 99 } } }; } };
  const c = createComboAuto({ pool: fakePool(produtos), bling });
  await assert.rejects(c.criar({ itens: [{ productId: P1 }, { productId: P3 }], precoCents: 5490, modo: 'criar' }), /aprovação do dono/);
  const v = await c.criar({ itens: [{ productId: P1 }, { productId: P3 }], precoCents: 5490, modo: 'validar' });
  assert.equal(v.validar, true); assert.equal(v.sku, 'CB-PEL1-CAP3'); assert.equal(v.estoque, 5);
  assert.equal(posts.length, 0);
});

test('foto do dono: recusa imagem pequena e formato errado', async () => {
  const fakeSharp = (buf) => ({ metadata: async () => (buf.toString() === 'pequena' ? { format: 'png', width: 300, height: 300 } : { format: 'gif', width: 900, height: 900 }) });
  const c = createComboAuto({ pool: fakePool([prod(P1, 'Película', 'A', 1, 1, 1), prod(P3, 'Capa', 'B', 1, 1, 1)]), sharp: fakeSharp, uploadsDir: '/tmp/nao-usa' });
  const itens = [{ productId: P1 }, { productId: P3 }];
  await assert.rejects(c.fotoDono({ itens, imagemBase64: Buffer.from('pequena').toString('base64') }), /pelo menos 500 px/);
  await assert.rejects(c.fotoDono({ itens, imagemBase64: Buffer.from('gif').toString('base64') }), /JPG, PNG ou WEBP/);
});

test('nome do combo: só o modelo em comum, bonito, e a cor da capa', () => {
  const { nomeCombo, corDaCapa } = require('../services/comboAuto.cjs');
  assert.equal(nomeCombo('redmi note 13 4g', corDaCapa('Capa Silicone Para Redmi Note 13 4G Cor:Preto')), 'Kit Película + Capa para Redmi Note 13 4G · Capa Preto');
  assert.equal(nomeCombo('iphone 16 pro max'), 'Kit Película + Capa para iPhone 16 Pro Max');
});
