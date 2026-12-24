'use strict';
// similares-esgotado-v1: roda os nós reais do workflow com um catálogo fictício.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { patchWorkflow, NODES, MARK, escolheSimilares } = require('../scripts/n8n-similares-esgotado.cjs');
const file = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !file && 'sem snapshot do n8n';
const CAT = '8b7c4852-c195-4527-8fd7-c3cc2debda42';
const produto = (id, model, brand, ram, storage, color, price, stock) => ({ id, sku: id, model_id: model + storage, model_name: model, name: `${model} - ${color} / ${ram}GB / ${storage}GB`, brand, status: 'active',
  category_id: CAT, category: 'Smartphones', stock_quantity: stock, price_retail: price, images: [], specs: { ram: ram + 'GB', storage: storage + 'GB', color } });
const LINHAS = [
  produto('n17p', 'Redmi Note 17', 'Xiaomi', 6, 128, 'Preto', 149900, 1),
  produto('n17z', 'Redmi Note 17', 'Xiaomi', 8, 256, 'Azul', 169900, 0),
  produto('r15p', 'Redmi 15', 'Xiaomi', 8, 256, 'Preto', 134900, 2),
  produto('r15r', 'Redmi 15', 'Xiaomi', 8, 256, 'Roxo', 134900, 1),
  produto('n15', 'Redmi Note 15 4G', 'Xiaomi', 8, 256, 'Azul', 147000, 1),
  produto('c95', 'Poco C95 Pro', 'POCO', 8, 256, 'Verde', 155900, 3),
  produto('a07', 'A07', 'Samsung', 4, 128, 'Verde', 85000, 2),
  produto('c15z', 'Redmi 15C', 'Xiaomi', 8, 256, 'Azul', 119900, 0),
];

test('escolhe até 3, mesmo modelo primeiro, sem os de preço muito distante nem sem estoque', () => {
  const p = (name, ramGb, storageGb, priceCents, stock = 1) => ({ name, modelName: name, brand: 'x', ramGb, storageGb, priceCents, stock });
  const r = escolheSimilares({ pool: [p('Caro', 8, 256, 500000), p('Zerado', 8, 256, 150000, 0), p('B', 8, 256, 160000), p('C', 8, 256, 140000), p('D', 4, 128, 100000), p('Mesmo', 6, 128, 150000)],
    mesmoModelo: (x) => x.name === 'Mesmo', ram: 8, storage: 256, precoRef: 150000, marca: 'x' });
  assert.deepEqual(r.map((x) => x.name), ['Mesmo', 'C', 'B']);
});

test('nós reais', { skip }, async (t) => {
  const antes = JSON.parse(fs.readFileSync(file, 'utf8'));
  const depois = patchWorkflow(antes);
  assert.deepEqual(patchWorkflow(depois), depois);
  assert.ok(depois.nodes.find((n) => n.name === NODES[0]).parameters.jsCode.includes(MARK));
  const conversa = (w, texto, busca = {}) => {
    const code = (n) => w.nodes.find((x) => x.name === n).parameters.jsCode;
    const estado = {};
    const base = { conversation: texto, classificacaoMensagem: texto, remoteJid: 'teste@s.whatsapp.net', messageId: 'M1', recentMessages: [], salesRequestKind: 'categoria', salesCategoryId: CAT, salesCategoryName: 'smartphones', salesFilters: {}, ...busca };
    const dados = { 'Vendas - Buscar Produtos': LINHAS, 'switc Mensagens': [base] };
    const $ = (n) => { if (!dados[n]) throw Error('sem ' + n); return { first: () => ({ json: dados[n][0] }), all: () => dados[n].map((json) => ({ json })) }; };
    const roda = (n, j, itens) => new Function('$json', '$input', '$getWorkflowStaticData', '$', '$runIndex', code(n))(j, { all: () => itens || [{ json: j }], first: () => ({ json: j }) }, () => estado, $, 0)[0].json;
    dados['Vendas - Preparar Busca'] = [roda('Vendas - Preparar Busca', base)];
    dados['Vendas - Restaurar Preferencias'] = dados['Vendas - Preparar Busca'];
    const taxa = { channel: 'presencial', installments: 12, applied_fee_pct: 11.9 };
    const ctx = roda('Vendas - Contexto Produtos', taxa, [{ json: taxa }]);
    const regra = w.nodes.find((n) => n.name === 'Vendas - Catalogo pronto?').parameters.conditions.conditions[0].leftValue.replace(/^=\{\{|\}\}$/g, '');
    const direto = new Function('$json', 'return (' + regra + ')')(ctx);
    return { ctx, direto, estado, saida: direto ? roda('Vendas - Catalogo sem IA', ctx).output : null };
  };
  const nomes = (r) => r.ctx.productsInStock.map((p) => p.name);

  await t.test('memória esgotada: avisa, oferece 3 numerados e não passa pela IA', () => {
    for (const texto of ['É o note 17 de 256 GB e 8 de ram', 'Tem o Redmi Note 17 8/256?']) {
      const r = conversa(depois, texto);
      assert.equal(r.direto, true, texto);
      assert.match(r.saida, /^O Redmi Note 17 de 8GB\/256GB está esgotado no momento/);
      assert.match(r.saida, /Qual dessas você prefere\? 😊$/);
      assert.equal(nomes(r).length, 3); assert.equal(nomes(r)[0], 'Redmi Note 17');
      const opcoes = r.estado.salesPostList['teste@s.whatsapp.net'].options;
      assert.deepEqual(opcoes.map((o) => o.name), nomes(r)); assert.deepEqual(opcoes.map((o) => o.number), [1, 2, 3]);
      assert.doesNotMatch(r.saida, /1\.699/);
    }
  });
  await t.test('modelo inteiro esgotado', () => {
    const r = conversa(depois, 'tem redmi 15c?');
    assert.equal(r.direto, true); assert.match(r.saida, /^O Redmi 15C está esgotado/); assert.ok(nomes(r).length <= 3 && !nomes(r).includes('Redmi 15C'));
  });
  await t.test('"note 17" e "redmi 15 8/256" em estoque são encontrados', () => {
    assert.deepEqual(nomes(conversa(depois, 'tem note 17?')), ['Redmi Note 17']);
    const r = conversa(depois, 'redmi 15 8/256'); assert.deepEqual(nomes(r), ['Redmi 15']); assert.equal(r.ctx.similaresEsgotadoV1, false);
  });
  await t.test('lista, marca e modelo que nunca vendemos ficam como antes', () => {
    for (const texto of ['Me manda a lista de celulares', 'quais xiaomi vocês têm?', 'tem iphone 15?', 'tem poco c95 pro?']) {
      const a = conversa(antes, texto), d = conversa(depois, texto);
      assert.equal(d.ctx.similaresEsgotadoV1, false, texto); assert.equal(d.ctx.deterministicCatalogOutput, a.ctx.deterministicCatalogOutput, texto); assert.equal(d.direto, a.direto, texto);
    }
  });
});
