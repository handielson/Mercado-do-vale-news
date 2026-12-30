'use strict';
// marca-do-cadastro-v1: dono, 30/12/2026: "tem que fazer pela marca ... porque os novos que entrarem ja pega pela marca".
// "Marcateste" só existe no catálogo de teste: se passar aqui, marca nova cadastrada funciona sem mudar o fluxo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const outras = require('../scripts/n8n-outras-marcas.cjs');
const completa = require('../scripts/n8n-marca-completa.cjs');
const { patchWorkflow, NODES, MARK } = require('../scripts/n8n-marca-do-cadastro.cjs');
const { assertParidadeCanais } = require('../scripts/lib/n8n-paridade-canais.cjs');
const { CAT, produto, LINHAS, conversa, pede, cat, escolhe } = require('./n8n-conversa-fixture.cjs');
const file = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !file && 'sem snapshot do n8n';
const EXTRA = [produto('mt1', 'Alfa 10', 'Marcateste', 4, 128, 'Preto', 90000, 2), produto('mt2', 'Alfa 20', 'Marcateste', 8, 256, 'Azul', 120000, 1), produto('mt3', 'Alfa 30', 'MARCATESTE', 8, 256, 'Verde', 160000, 1)];
const COM = [...LINHAS, ...EXTRA];
const nomes = (r) => (r.estado?.options || []).map((o) => o.name);
const texto = (r) => r.msgs.join('\n');
const oferta = (r) => (texto(r).match(/outras marcas: (.*)\./) || [])[1] || '';

test('nós reais', { skip }, async (t) => {
  const antes = completa.patchWorkflow(outras.patchWorkflow(JSON.parse(fs.readFileSync(file, 'utf8')))); const w = patchWorkflow(antes);
  assert.deepEqual(patchWorkflow(w), w); assert.deepEqual(w.connections, antes.connections); assertParidadeCanais(w);
  for (const n of NODES) assert.ok(w.nodes.find((x) => x.name === n).parameters.jsCode.includes(MARK), n);
  assert.ok(!w.nodes.some((n) => /marcateste/i.test(JSON.stringify(n))));
  for (const meta of [false, true]) await t.test((meta ? 'Meta' : 'WhatsApp') + ': marca inventada só no catálogo funciona sozinha', async () => {
    for (const [x, q] of [['tem marcateste?', 'Marcateste'], ['Marcateste', 'marcateste'], ['me manda os modelos da marcateste', 'Marcateste'], ['tem celular da marcateste?', 'celular Marcateste'], ['me envia os marcateste', 'Marcateste']]) {
      const r = await conversa(w, { meta, linhas: COM }).diz(x, pede(q));
      assert.equal(r.direto, true, x); assert.deepEqual(nomes(r), ['Alfa 10', 'Alfa 20', 'Alfa 30'], x);
      assert.match(texto(r), /🏷️ \*Marcateste\*/i); assert.equal(oferta(r), 'Samsung, Xiaomi/POCO, Realme e Oukitel', x);
    }
    // aviso, complemento, ordem (sem posição = no fim) e lista completa
    const c = conversa(w, { meta, linhas: COM }); assert.equal(oferta(await c.diz('tem samsung?', pede('Samsung'))), 'Xiaomi/POCO, Realme, Marcateste e Oukitel');
    assert.deepEqual(nomes(await c.diz('sim')), ['A07', 'Poco C95 Pro', 'Redmi 15', 'Redmi Note 17', 'Note 80', 'Alfa 10', 'Alfa 20', 'Alfa 30', 'C17 Plus']);
    assert.match(texto(await c.diz('7', escolhe(7))), /Alfa 20/);
    const todos = await conversa(w, { meta, linhas: COM }).diz('me manda a lista de celulares', cat); assert.equal(nomes(todos).length, 9); assert.equal(oferta(todos), '');
    // com filtro e com modelo
    assert.deepEqual(nomes(await conversa(w, { meta, linhas: COM }).diz('marcateste de 256gb', pede('Marcateste 256gb'))).sort(), ['Alfa 20', 'Alfa 30']);
    assert.deepEqual(nomes(await conversa(w, { meta, linhas: COM }).diz('tem marcateste alfa 20?', pede('Marcateste Alfa 20'))), ['Alfa 20']);
    // Oukitel é uma marca como as outras
    const o = await conversa(w, { meta }).diz('tem oukitel?', pede('Oukitel')); assert.equal(o.direto, true); assert.deepEqual(nomes(o), ['C17 Plus']); assert.equal(oferta(o), 'Samsung, Xiaomi/POCO e Realme');
  });
  await t.test('sem a marca no catálogo, nada muda', async () => {
    const a = await conversa(antes).diz('tem marcateste?', pede('Marcateste')), d = await conversa(w).diz('tem marcateste?', pede('Marcateste')); assert.equal(d.direto, a.direto); assert.equal(oferta(d), '');
  });
  await t.test('a marca é a do cadastro, não a do nome', async () => {
    const linhas = [...LINHAS, produto('nm1', 'Poco Zeta', 'Xiaomi', 4, 128, 'Preto', 100000, 1), produto('nm2', 'Zeta Redmi Edition', 'Realme', 4, 128, 'Preto', 100000, 1),
      { ...produto('nm3', 'Zeta Pocofoneca', '', 4, 128, 'Preto', 100000, 1), model_id: 'modelo-sem-marca' }];
    const x = await conversa(w, { linhas }).diz('tem xiaomi?', pede('Xiaomi')); assert.ok(nomes(x).includes('Poco Zeta')); assert.ok(!nomes(x).includes('Zeta Redmi Edition'));
    assert.ok(nomes(await conversa(w, { linhas }).diz('tem realme?', pede('Realme'))).includes('Zeta Redmi Edition'));
    // produto sem marca usa a marca do modelo (phone_model_brands)
    const ctx = w.nodes.find((n) => n.name === 'Vendas - Contexto Produtos').parameters.jsCode; assert.match(ctx, /phone_model_brands\?\.\[/);
  });
  await t.test('filtro vale para a marca inteira; linha e modelo continuam', async () => {
    const linhas = [...LINHAS, produto('x7', 'Poco X7', 'Xiaomi', 8, 256, 'Preto', 199900, 1)];
    const busca = async (x, q) => nomes(await conversa(w, { linhas }).diz(x, pede(q))).sort();
    assert.deepEqual(await busca('redmi 256gb', 'Redmi 256gb'), ['Poco C95 Pro', 'Poco X7', 'Redmi 15']);
    assert.deepEqual(await busca('poco até 1500', 'Poco'), ['Redmi 15', 'Redmi Note 17']);
    assert.deepEqual(await busca('tem redmi note?', 'Redmi Note'), ['Redmi Note 17']);
    assert.deepEqual(await busca('tem realme note?', 'Realme Note'), ['Note 80']); // o cadastro não repete "Realme" no nome
    assert.deepEqual(await busca('tem poco x7?', 'Poco X7'), ['Poco X7']);
    const muitos = [...LINHAS, ...Array.from({ length: 9 }, (_, i) => produto('m' + i, 'Redmi T' + i, 'Xiaomi', 8, 256, 'Azul', 100000 + i, 1))];
    assert.equal(nomes(await conversa(w, { linhas: muitos }).diz('xiaomi de 256gb', pede('Xiaomi 256gb'))).length, 11); // sem o teto de 6
  });
  await t.test('marca com nome de palavra comum não captura conversa à toa', async () => {
    const linhas = [...LINHAS, produto('v1', 'Y20', 'Vivo', 4, 128, 'Preto', 99900, 1), produto('b1', 'B1', 'Boa', 4, 128, 'Preto', 99900, 1), produto('p1', 'Twist', 'Positivo', 4, 128, 'Preto', 99900, 1)];
    for (const [x, k] of [['Boa tarde', { intencao: 'saudacao' }], ['boa noite, tem xiaomi?', pede('Xiaomi')], ['tem chip vivo?', pede('chip vivo')], ['meu celular vivo quebrou', { intencao: 'pos_venda' }], ['positivo, pode mandar', { intencao: 'fallback' }],
      ['tem capa para vivo y20?', pede('capa vivo y20')], ['quero uma boa lista', cat], ['eu vivo em petrolina, vocês entregam?', { intencao: 'entrega_frete' }]]) {
      const a = await conversa(antes, { linhas }).diz(x, k), d = await conversa(w, { linhas }).diz(x, k);
      assert.ok(!(nomes(d).length === 1 && ['Y20', 'B1', 'Twist'].includes(nomes(d)[0])), x); assert.equal(d.acao, a.acao, x); assert.equal(d.direto, x.includes('xiaomi') ? true : a.direto, x);
    }
    assert.deepEqual(nomes(await conversa(w, { linhas }).diz('tem celular da vivo?', pede('celular Vivo'))), ['Y20']);
    assert.deepEqual(nomes(await conversa(w, { linhas }).diz('tem vivo?', pede('Vivo'))), ['Y20']);
  });
  await t.test('acessório não conta como marca de celular', async () => {
    const linhas = [...LINHAS, { ...produto('ac', 'Capa Marcacapa', 'Marcacapa', 0, 0, 'Preto', 2900, 5), category_id: 'capas', category: 'Capas' }];
    const r = await conversa(w, { linhas }).diz('tem samsung?', pede('Samsung')); assert.doesNotMatch(texto(r), /Marcacapa/);
    assert.equal((await conversa(w, { linhas }).diz('tem marcacapa?', pede('Marcacapa'))).direto, false);
  });
  await t.test('"sim" continua valendo e marca nova citada não vira "outras"', async () => {
    const c = conversa(w, { linhas: COM }); await c.diz('tem xiaomi?', pede('Xiaomi')); const r = await c.diz('tem outros modelos da marcateste?', pede('Marcateste'));
    assert.deepEqual(nomes(r), ['Alfa 10', 'Alfa 20', 'Alfa 30']);
  });
});
