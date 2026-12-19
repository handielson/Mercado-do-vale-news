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
  assert.equal(skuCombo('PEL1', 'CAP2', 3), 'CB3-PEL1-CAP2');
  assert.equal(payloadBling({}, { componentes: [{ blingId: '10', quantidade: 3 }], nome: 'K', sku: 'S', precoCents: 100 }).estrutura.componentes[0].quantidade, 3);
  assert.equal(ehComboCerto({ formato: 'E', estrutura: { componentes: [{ produto: { id: 10 }, quantidade: 3 }, { produto: { id: 20 }, quantidade: 1 }] } }, [{ id: '10', quantidade: 3 }, { id: '20', quantidade: 1 }]), true);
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
const prod = (id, name, sku, est, preco, custo, cat, ncm) => ({ id, name, sku, ncm: ncm || (/pel/i.test(name) ? '7003.20.00' : '3926.90.90'), stock_quantity: est, price_retail: preco, price_cost: custo, bling_id: id === P1 ? '10' : id === P2 ? '20' : '30', images: '["https://x.com/a.jpg"]', cat });

test('sugestões (combos-cores-v1): um por celular, 3 películas + capa, todas as cores; máx. 3 por cor no ML; pula cor já criada', async () => {
  const P4 = '44444444-4444-4444-8444-444444444444';
  const produtos = [prod(P1, 'Película 3D para Redmi Note 13 4G', 'PEL1', 10, 1490, 300, 'Películas'), prod(P2, 'Capa Silicone Para Redmi Note 13 4G Cor:Preto', 'CAP2', 3, 1490, 400, 'Capinhas'),
    prod(P3, 'Capa Silicone Para Redmi Note 13 4G Cor:Azul', 'CAP3', 9, 1990, 500, 'Capinhas'), prod(P4, 'Capa Silicone Para Redmi Note 13 4G Cor:Azul', 'CAP4', 1, 1490, 400, 'Capinhas')];
  const c = createComboAuto({ pool: fakePool(produtos) });
  const r = await c.sugestoes({});
  assert.equal(r.itens.length, 1);
  const f = r.itens[0];
  assert.equal(f.titulo, 'Kit 3 Películas + Capa para Redmi Note 13 4G');
  assert.equal(f.qtdPelicula, 3);
  // 10 películas = 3 kits divididos entre as cores (Azul 2, Preto 1); Azul repetida: fica a de mais estoque
  assert.deepEqual(f.cores.map((x) => [x.cor, x.capa.sku, x.estoque, x.noMl, x.sku]), [['Azul', 'CAP3', 3, 2, 'CB3-PEL1-CAP3'], ['Preto', 'CAP2', 3, 1, 'CB3-PEL1-CAP2']]);
  assert.equal(f.somaCents, 1490 * 3 + 1990); // preço pela capa mais cara, igual em todas as cores
  const c2 = createComboAuto({ pool: fakePool(produtos, { combos: [{ filhos: chaveCombo([P1, P3], { [P1]: 3 }) }] }) });
  assert.deepEqual((await c2.sugestoes({})).itens[0].cores.map((x) => x.capa.sku), ['CAP2', 'CAP4']); // a Azul que já virou combo sai; entra a outra Azul
  assert.equal(chaveCombo([P3, P1], { [P1]: 3 }), `${P1}x3+${P3}`);
});

test('criar: só com a aprovação do dono; validar mostra o payload sem gravar no Bling', async () => {
  const produtos = [prod(P1, 'Película 3D para Redmi Note 13 4G', 'PEL1', 5, 1990, 300, 'Películas'), prod(P3, 'Capa Silicone Para Redmi Note 13 4G Cor:Azul', 'CAP3', 9, 3990, 900, 'Capinhas')];
  const posts = [];
  const bling = { get: async (p) => (p.startsWith('produtos?') ? { status: 200, json: { data: [] } } : { status: 200, json: { data: { id: p.endsWith('10') ? 10 : 30, formato: 'S', tributacao: { ncm: '39269090' } } } }),
    post: async (p, b) => { posts.push(b); return { status: 201, json: { data: { id: 99 } } }; } };
  const c = createComboAuto({ pool: fakePool(produtos), bling });
  await assert.rejects(c.criar({ itens: [{ productId: P1 }, { productId: P3 }], precoCents: 5490, modo: 'criar' }), /aprovação do dono/);
  const v = await c.criar({ itens: [{ productId: P1, quantidade: 3 }, { productId: P3 }], precoCents: 5490, modo: 'validar' });
  assert.equal(v.validar, true); assert.equal(v.sku, 'CB3-PEL1-CAP3'); assert.equal(v.estoque, 1); // 5 películas ÷ 3
  assert.deepEqual(v.payload.estrutura.componentes.map((x) => x.quantidade).sort(), [1, 3]);
  assert.match(v.payload.descricaoCurta, /- 3x Película/);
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

test('cores: com película para 1 kit entra 1 cor; cor sem "Cor:" vem do nome; sem cor fica fora', async () => {
  const { corDaCapa } = require('../services/comboAuto.cjs');
  assert.equal(corDaCapa('Capa Anti Impacto Transparente para Redmi 13C'), 'Transparente');
  assert.equal(corDaCapa('Capa X Cor:CIANO ESCURO'), 'Ciano Escuro');
  assert.equal(corDaCapa('Capa lisa para Redmi 13C'), '');
  const produtos = [prod(P1, 'Película 3D para Redmi Note 13 4G', 'PEL1', 4, 1490, 300, 'Películas'), prod(P2, 'Capa Silicone Para Redmi Note 13 4G Cor:Preto', 'CAP2', 3, 1490, 400, 'Capinhas'),
    prod(P3, 'Capa Silicone Para Redmi Note 13 4G Cor:Azul', 'CAP3', 9, 1490, 400, 'Capinhas')];
  const r = await createComboAuto({ pool: fakePool(produtos) }).sugestoes({});
  assert.deepEqual(r.itens[0].cores.map((x) => [x.cor, x.noMl]), [['Azul', 1]]);
});

test('combos-ncm-v1: peça com NCM fora do tipo fica fora e vai para a lista de divergentes', async () => {
  const { ncmCoerente } = require('../services/comboAuto.cjs');
  assert.equal(ncmCoerente('pel', '7003.20.00'), true); assert.equal(ncmCoerente('capa', '42023200'), true);
  assert.equal(ncmCoerente('capa', '8517.12.32'), false); assert.equal(ncmCoerente('pel', ''), false);
  const produtos = [prod(P1, 'Película 3D para Redmi Note 13 4G', 'PEL1', 9, 1490, 300, 'Películas'), prod(P2, 'Capa Silicone Para Redmi Note 13 4G Cor:Preto', 'CAP2', 3, 1490, 400, 'Capinhas', '8517.12.32'),
    prod(P3, 'Capa Silicone Para Redmi Note 13 4G Cor:Azul', 'CAP3', 9, 1490, 400, 'Capinhas')];
  const r = await createComboAuto({ pool: fakePool(produtos) }).sugestoes({});
  assert.deepEqual(r.itens[0].cores.map((x) => x.cor), ['Azul']);
  assert.deepEqual(r.ncmDivergentes.map((x) => [x.sku, x.tipo, x.ncm]), [['CAP2', 'capa', '8517.12.32']]);
});

test('combos-familia-v1: cor nova entra como variação do pai que já existe (Bling PUT com todas as cores; MdV parent_id e cor)', async () => {
  const novo = { id: 'n1', sku: 'CB3-X-AZ', name: 'Kit 3 Películas + Capa para Poco X · Capa Azul', bling_id: '300', parent_id: null, specs: '{}' };
  const irmao = { id: 'i1', sku: 'CB3-X-PR', name: 'Kit 3 Películas + Capa para Poco X Cor:Preto', bling_id: '200', specs: '{"color":"Preto"}' };
  const updates = [];
  const pool = { query: async (sql, params) => {
    if (/SELECT id, sku, name, bling_id, parent_id, specs FROM products WHERE id = \?/.test(sql)) return [[novo]];
    if (/is_parent = 1 AND status = 'active' AND name = \?/.test(sql)) return [[{ id: 'pai', sku: 'CB3-X', bling_id: '100' }]];
    if (/COALESCE\(is_combo, 0\) = 1 AND id <> \?/.test(sql)) { assert.equal(params[3], 'pai'); return [[irmao]]; }
    if (/^UPDATE products SET parent_id/.test(sql)) { updates.push(params); return [{}]; }
    return [[]];
  } };
  let put = null;
  const bling = {
    get: async (path) => {
      if (path === 'produtos/100') return { status: 200, json: { data: { id: 100, midia: { imagens: { externas: [{ link: 'https://cdn.example/pai.jpg' }] } }, variacoes: [{ id: 200, codigo: 'CB3-X-PR' }] } } };
      const id = Number(path.split('/')[1]);
      return { status: 200, json: { data: { id, codigo: `c${id}`, nome: 'x', formato: 'E', estrutura: { tipoEstoque: 'V' } } } };
    },
    post: async () => { throw new Error('não deve criar pai'); },
    put: async (path, body) => { put = { path, body }; return { status: 200, json: { data: { id: 100 } } }; },
  };
  const c = createComboAuto({ pool, bling });
  const r = await c.juntarNaFamilia('n1');
  assert.equal(r.familia, 'ok');
  assert.equal(put.path, 'produtos/100');
  assert.equal(put.body.formato, 'V');
  assert.deepEqual(put.body.midia.imagens, { imagensURL: [{ link: 'https://cdn.example/pai.jpg' }] });
  assert.deepEqual(put.body.variacoes.map((v) => [v.id, v.variacao.nome]), [[200, 'Cor:Preto'], [300, 'Cor:Azul']]);
  assert.deepEqual(updates.map((u) => [u[0], u[1], JSON.parse(u[2]).color, u[3]]), [['pai', '100', 'Preto', 'i1'], ['pai', '100', 'Azul', 'n1']]);
});

test('combos-familia-v1: o pai no Bling com variação que o MdV não conhece não é tocado (o PUT apagaria)', async () => {
  const novo = { id: 'n1', sku: 'CB3-X-AZ', name: 'Kit X · Capa Azul', bling_id: '300', parent_id: null, specs: '{}' };
  const pool = { query: async (sql) => {
    if (/WHERE id = \?/.test(sql)) return [[novo]];
    if (/is_parent = 1/.test(sql)) return [[{ id: 'pai', sku: 'CB3-X', bling_id: '100' }]];
    return [[]];
  } };
  const bling = { get: async (path) => (path === 'produtos/100' ? { status: 200, json: { data: { id: 100, variacoes: [{ id: 999, codigo: 'OUTRO' }] } } } : { status: 200, json: { data: { id: 300 } } }),
    post: async () => ({}), put: async () => { throw new Error('não deve chamar PUT'); } };
  await assert.rejects(createComboAuto({ pool, bling }).juntarNaFamilia('n1'), /variação fora do MdV: OUTRO/);
});
