'use strict';
// marca-completa-v1: dono, 30/12/2026: "mostra todos da marca que ele pediu e dizer que temos de outras marcas".
// Casos reais: 83164 ("Xaomi" mostrou 6 de 15) e 83311 ("Poco" depois da lista da Redmi saiu sem lista).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const outras = require('../scripts/n8n-outras-marcas.cjs');
const { patchWorkflow, NODES, MARK, perguntaDeMarca } = require('../scripts/n8n-marca-completa.cjs');
const { assertParidadeCanais } = require('../scripts/lib/n8n-paridade-canais.cjs');
const { produto, LINHAS, conversa, pede, escolhe } = require('./n8n-conversa-fixture.cjs');
const file = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !file && 'sem snapshot do n8n';
const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

test('reconhece só a pergunta de marca', () => {
  for (const t of ['tem xiaomi?', 'vcs tem samsung', 'quero ver realme', 'Samsung?', 'Poco', 'Boa tarde\nVocês têm celular da Xiaomi?', 'tem redmi note?', 'vocês não tem samsung?', 'quais os modelos da realme disponíveis', 'qual o valor dos xiaomi?'])
    assert.equal(perguntaDeMarca(t, '', norm), true, t);
  assert.equal(perguntaDeMarca('tem sansung?', 'Samsung', norm), true);
  for (const [t, q] of [['tem redmi 15c?'], ['tem poco x8?'], ['tem capa xiaomi?'], ['carregador samsung'], ['xiaomi de 256gb'], ['xiaomi 5g'], ['xiaomi até mil'], ['xiaomi mais barato'], ['xiaomi com boa camera'], ['não quero xiaomi'],
    ['O Samsung não tem nota fiscal'], ['tem xiaomi ou samsung?'], ['tem redmi pro?'], ['a xiaomi tem garantia?'], ['tem xiaomi no boleto?'], ['fotos do xiaomi'], ['tem note?', 'note'], ['tem fone?', 'fone'], ['tem carregador?', 'Samsung'], ['qual valor', 'Xiaomi']])
    assert.equal(perguntaDeMarca(t, q || '', norm), false, t);
});

const MUITOS = [...LINHAS, ...['A3', 'A5', '15C', '17', 'Note 14', 'Note 15'].map((m, i) => produto('x' + i, 'Redmi ' + m, 'Xiaomi', 4, 128, 'Azul', 100000 + i * 5000, 1))];
const linhas = (r) => (r.msgs.join('\n').match(/^\d+\. /gm) || []).length;
const oferta = (r) => r.msgs.filter((m) => m.includes('Também temos celulares de outras marcas')).length;

test('nós reais', { skip }, async (t) => {
  const antes = outras.patchWorkflow(JSON.parse(fs.readFileSync(file, 'utf8'))); const w = patchWorkflow(antes);
  assert.deepEqual(patchWorkflow(w), w); assert.deepEqual(w.connections, antes.connections); assertParidadeCanais(w);
  for (const n of NODES) assert.ok(w.nodes.find((x) => x.name === n).parameters.jsCode.includes(MARK), n);
  for (const meta of [false, true]) await t.test((meta ? 'Meta' : 'WhatsApp') + ': todos da marca, sem IA, com o aviso e o "sim"', async () => {
    for (const [x, q] of [['tem xiaomi?', 'Xiaomi'], ['Xaomi', 'Xiaomi'], ['vcs tem xiaomi', 'Xiaomi']]) {
      const c = conversa(w, { meta, linhas: MUITOS }); const r = await c.diz(x, pede(q));
      assert.equal(r.direto, true, x); assert.equal(linhas(r), 9, x); assert.equal(r.estado.options.length, 9); assert.equal(oferta(r), 1);
      assert.match(r.msgs.join('\n'), /Segue a lista atualizada de celulares disponíveis\. 📱/); assert.doesNotMatch(r.msgs.join('\n'), /A07|C17 Plus/);
      const s = await c.diz('sim'); assert.deepEqual(s.estado.options.slice(9).map((o) => o.number), [10, 11, 12]);
      assert.match((await c.diz('8', escolhe(8))).msgs.join('\n'), new RegExp(s.estado.options[7].name));
    }
  });
  await t.test('marca nova depois de outra lista também sai, sem repetir o aviso; a mesma lista não sai duas vezes seguidas', async () => {
    const c = conversa(w, { linhas: MUITOS }); assert.equal(oferta(await c.diz('Redmi', pede('Redmi'))), 1);
    const r = await c.diz('e samsung?', pede('Samsung')); assert.equal(r.direto, true); assert.match(r.msgs.join('\n'), /1\. A07/); assert.equal(oferta(r), 0);
    const d = conversa(w, { linhas: MUITOS }); await d.diz('Redmi', pede('Redmi')); assert.equal(linhas(await d.diz('Poco', pede('Poco'))), 0);
    d.sd.salesPostList['teste@s.whatsapp.net'].createdAt = new Date(Date.now() - 3600e3).toISOString();
    assert.equal(linhas(await d.diz('tem xiaomi?', pede('Xiaomi'))), 9);
  });
  // dono, 30/12/2026: "xiaomi e pocophone tem que andar junto"
  const SEPARADA = [...LINHAS.filter((p) => p.id !== 'c95'), produto('c95', 'C95 Pro', 'POCO', 8, 256, 'Verde', 155900, 3), produto('x7', 'Poco X7', 'POCO', 8, 256, 'Preto', 199900, 1), produto('ip', 'iPhone 13', 'Apple', 4, 128, 'Preto', 299900, 1)];
  for (const meta of [false, true]) await t.test((meta ? 'Meta' : 'WhatsApp') + ': Xiaomi, Redmi e POCO andam juntos', async () => {
    for (const estoque of [LINHAS, SEPARADA]) {
      const grupo = estoque.filter((p) => ['Xiaomi', 'POCO'].includes(p.brand)).map((p) => p.model_name);
      for (const [x, q] of [['tem xiaomi?', 'Xiaomi'], ['tem poco?', 'Poco'], ['redmi', 'Redmi'], ['pocophone', 'Pocophone'], ['tem pocofone?', 'pocofone'], ['tem poco phone?', 'Poco Phone'], ['tem poco fone?', 'poco fone'],
        ['tem shaomi?', 'Xiaomi'], ['xiomi', 'Xiomi'], ['xaomi', 'Xaomi'], ['tem redmi e poco?', 'Redmi Poco'], ['me manda os modelos do poco', 'Poco']]) {
        const r = await conversa(w, { meta, linhas: estoque }).diz(x, pede(q)); assert.equal(r.direto, true, x);
        assert.deepEqual(new Set(r.estado.options.map((o) => o.name)), new Set(grupo), x);
        assert.doesNotMatch(r.msgs.find((m) => /outras marcas/.test(m)), /POCO|Xiaomi|Redmi/, x);
      }
    }
    // quem pediu Samsung vê um nome só, e o complemento traz o grupo colado mesmo se a ordem das marcas separar os dois
    const c = conversa(w, { meta, linhas: SEPARADA }); c.sd.brandOrderV1 = { em: Date.now(), marcas: ['Samsung', 'Xiaomi', 'Apple', 'Realme', 'POCO'] };
    const s = await c.diz('tem samsung?', pede('Samsung')); assert.match(s.msgs.join('\n'), /outras marcas: Xiaomi\/POCO, Apple \/ iPhone, Realme e Oukitel\./);
    assert.deepEqual((await c.diz('sim')).estado.options.map((o) => o.name), ['A07', 'Redmi 15', 'Redmi Note 17', 'C95 Pro', 'Poco X7', 'iPhone 13', 'Note 80', 'C17 Plus']);
    // quem viu a linha Redmi Note não recebe POCO como "outra marca"
    const n = conversa(w, { meta, linhas: SEPARADA }); assert.doesNotMatch((await n.diz('tem redmi note?', pede('Redmi Note'))).msgs.find((m) => /outras marcas/.test(m)), /POCO|Xiaomi/);
    // modelo continua indo ao modelo
    for (const [x, q, nome] of [['tem poco x7?', 'Poco X7', 'Poco X7'], ['pocophone x7', 'Pocophone X7', 'Poco X7'], ['tem redmi 15?', 'Redmi 15', 'Redmi 15']])
      assert.deepEqual((await conversa(w, { meta, linhas: SEPARADA }).diz(x, pede(q))).estado.options.map((o) => o.name), [nome], x);
  });
  await t.test('"galaxy" é a marca Samsung', async () => {
    const r = await conversa(w, { linhas: MUITOS }).diz('tem galaxy?', pede('Galaxy')); assert.equal(r.direto, true); assert.match(r.msgs.join('\n'), /1\. A07/);
  });
  await t.test('modelo, filtro, acessório, marca sem estoque e outros assuntos ficam como antes', async () => {
    for (const [x, q] of [['tem redmi 15c?', 'Redmi 15C'], ['tem poco c95 pro?', 'Poco C95 Pro'], ['xiaomi de 256gb', 'Xiaomi 256gb'], ['xiaomi até 1400', 'Xiaomi'], ['xiaomi 5g', 'Xiaomi 5G'], ['manda os redmi 256gb', 'Redmi 256gb'], ['poco de 256gb', 'Poco 256gb'], ['tem capa xiaomi?', 'capa xiaomi'], ['carregador samsung', 'carregador samsung'],
      ['tem motorola?', 'Motorola'], ['tem iphone?', 'iPhone'], ['O Samsung não tem nota fiscal', 'Samsung'], ['tem oukitel?', 'Oukitel'], ['tem xiaomi ou samsung?', 'Xiaomi']]) {
      const a = await conversa(antes, { linhas: MUITOS }).diz(x, pede(q)), d = await conversa(w, { linhas: MUITOS }).diz(x, pede(q));
      assert.deepEqual(d.msgs, a.msgs, x); assert.equal(d.direto, a.direto, x);
    }
  });
});
