'use strict';
// pre-cadastro-v1 (13/12/2026): produto novo de nota de compra → Bling INATIVO, sem estoque, 1 foto por produto/variação; nada que já existe é tocado.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPreCadastro, payloadProduto } = require('../services/preCadastroBling.cjs');
const { patch } = require('../scripts/deploy-pre-cadastro.cjs');

const SIMPLES = { sku: 'LE-651', nome: 'Rádio de Pilha AM FM Lelong LE-651', marca: 'Lelong', ncm: '85271990', imagem: 'https://x.com/a.jpg' };
const FAMILIA = { sku: 'CA15', nome: 'Carregador Turbo 30W AGOLD CA15', marca: 'AGOLD', ncm: '85044010', imagem: 'https://x.com/p.jpg', atributo: 'Conector',
  variacoes: [{ sku: 'CA15-2', valor: 'Lightning', imagem: 'https://x.com/l.jpg' }, { sku: 'CA15-3', valor: 'Tipo-C' }] };

test('payload: inativo, sem estoque, preço 0, NCM formatado, 1 foto', () => {
  const p = payloadProduto(SIMPLES, { origem: 'NF 1525' });
  assert.equal(p.situacao, 'I'); assert.equal(p.formato, 'S'); assert.equal(p.preco, 0); assert.equal(p.tributacao.ncm, '8527.19.90');
  assert.ok(!('estoque' in p)); assert.match(p.observacoes, /Aguardando conferência \(NF 1525\)/);
  assert.equal(p.midia.imagens.imagensURL.length, 1);
});
test('família: pai V + variações inativas, cada uma com 1 foto (a própria ou a do pai)', () => {
  const p = payloadProduto(FAMILIA);
  assert.equal(p.formato, 'V'); assert.equal(p.variacoes.length, 2);
  assert.deepEqual(p.variacoes.map((v) => v.variacao.nome), ['Conector:Lightning', 'Conector:Tipo-C']);
  assert.ok(p.variacoes.every((v) => v.situacao === 'I' && v.midia.imagens.imagensURL.length === 1));
  assert.equal(p.variacoes[1].midia.imagens.imagensURL[0].link, 'https://x.com/p.jpg');
});
test('NCM inválido e SKU vazio são barrados', () => {
  assert.throws(() => payloadProduto({ ...SIMPLES, ncm: '8527' }), /8 dígitos/);
  assert.throws(() => payloadProduto({ ...SIMPLES, sku: '' }), /SKU/);
});
function fake({ mdv = [], bling = [] } = {}) {
  const posts = [];
  const pool = { async query(sql, p) { if (/FROM products WHERE UPPER\(TRIM\(sku\)\) IN/.test(sql)) return [mdv.filter((s) => p.map((x) => x.toUpperCase()).includes(s.toUpperCase())).map((sku) => ({ sku }))]; return [[]]; } };
  const cli = { async get(path) { const c = decodeURIComponent((path.match(/codigos\[\]=([^&]+)/) || [])[1] || ''); return { status: 200, json: { data: bling.includes(c) ? [{ codigo: c }] : [] } }; },
    async post(path, body) { posts.push(body); return { status: 201, json: { data: { id: 100 + posts.length } } }; } };
  return { posts, api: createPreCadastro({ pool, bling: cli, logger: { info() {} }, pausaMs: 0 }) };
}
test('validar não grava nada', async () => {
  const { posts, api } = fake({ mdv: ['LE-651'] });
  const r = await api.preCadastro({ modo: 'validar', itens: [SIMPLES, FAMILIA] });
  assert.equal(posts.length, 0); assert.deepEqual(r.jaNoMdv, ['LE-651']);
});
test('criar pula o que já existe no MdV ou no Bling (inclusive variação) e cria o resto', async () => {
  const { posts, api } = fake({ mdv: ['LE-651'], bling: ['CA15-3'] });
  const r = await api.preCadastro({ modo: 'criar', origem: 'NF 1525', itens: [SIMPLES, FAMILIA, { ...SIMPLES, sku: 'KP-2013', nome: 'Mini Teclado Knup KP-2013', ncm: '84716052' }] });
  assert.deepEqual(r.feitos.map((x) => x.sku), ['KP-2013']);
  assert.deepEqual(r.pulados.map((x) => x.sku), ['LE-651', 'CA15']);
  assert.equal(posts.length, 1); assert.equal(posts[0].situacao, 'I');
});
test('limite de requisições do Bling: espera e tenta de novo', async () => {
  let n = 0; const posts = [];
  const pool = { async query() { return [[]]; } };
  const cli = { async get() { n++; return n === 1 ? { status: 429, json: { error: { description: 'O limite de requisições por segundo foi atingido' } } } : { status: 200, json: { data: [] } }; },
    async post(path, body) { posts.push(body); return posts.length === 1 ? { status: 429, json: {} } : { status: 201, json: { data: { id: 1 } } }; } };
  const api = createPreCadastro({ pool, bling: cli, logger: { info() {} }, pausaMs: 0 });
  const r = await api.preCadastro({ modo: 'criar', itens: [SIMPLES] });
  assert.deepEqual(r.feitos.map((x) => x.sku), ['LE-651']); assert.equal(posts.length, 2);
});
test('a busca no Bling inclui inativos (criterio=5)', async () => {
  const paths = []; const pool = { async query() { return [[]]; } };
  const api = createPreCadastro({ pool, bling: { async get(p) { paths.push(p); return { status: 200, json: { data: [] } }; }, async post() { return { status: 201, json: { data: { id: 1 } } }; } }, pausaMs: 0 });
  await api.preCadastro({ modo: 'validar', itens: [SIMPLES] });
  assert.ok(paths.every((p) => /criterio=5/.test(p)));
});
test('foto: só em inativo sem foto; ativo e com foto ficam como estão', async () => {
  const puts = []; const pool = { async query() { return [[]]; } };
  const prod = { 'A1': { id: 1, codigo: 'A1', situacao: 'I', midia: { imagens: { internas: [] } }, estoque: { minimo: 0 }, variacoes: [{ id: 9 }] }, 'B2': { id: 2, codigo: 'B2', situacao: 'A' }, 'C3': { id: 3, codigo: 'C3', situacao: 'I', midia: { imagens: { internas: [{ link: 'x' }] } } } };
  const porId = Object.fromEntries(Object.values(prod).map((p) => [p.id, p]));
  const cli = { async get(p) { const c = (p.match(/codigos\[\]=([^&]+)/) || [])[1]; if (c) return { status: 200, json: { data: prod[c] ? [prod[c]] : [] } }; return { status: 200, json: { data: porId[p.split('/')[1]] } }; },
    async post() { return { status: 201 }; }, async put(p, b) { puts.push([p, b]); return { status: 200, json: {} }; } };
  const api = createPreCadastro({ pool, bling: cli, pausaMs: 0 });
  const r = await api.preCadastro({ modo: 'foto', fotos: [{ sku: 'A1', imagem: 'https://x/a.jpg' }, { sku: 'B2', imagem: 'https://x/b.jpg' }, { sku: 'C3', imagem: 'https://x/c.jpg' }, { sku: 'Z9', imagem: 'https://x/z.jpg' }] });
  assert.deepEqual(r.feitos.map((x) => x.sku), ['A1']); assert.equal(puts.length, 1);
  assert.deepEqual(puts[0][1].midia.imagens, { imagensURL: [{ link: 'https://x/a.jpg' }] });
  assert.ok(!('estoque' in puts[0][1]) && !('variacoes' in puts[0][1])); // A1 é simples (sem formato V)
  assert.deepEqual(r.pulados.map((x) => x.sku), ['B2', 'C3', 'Z9']);
});
test('foto no pai com variações: manda as variações como vieram (sem estoque)', async () => {
  const puts = []; const pool = { async query() { return [[]]; } };
  const pai = { id: 5, codigo: 'P5', situacao: 'I', formato: 'V', midia: { imagens: {} }, variacoes: [{ id: 6, codigo: 'P5-1', estoque: { minimo: 0 }, midia: { imagens: { internas: [{ link: 'v' }] } } }] };
  const cli = { async get(p) { return /codigos/.test(p) ? { status: 200, json: { data: [pai] } } : { status: 200, json: { data: pai } }; }, async post() {}, async put(p, b) { puts.push(b); return { status: 200, json: {} }; } };
  const r = await createPreCadastro({ pool, bling: cli, pausaMs: 0 }).preCadastro({ modo: 'foto', fotos: [{ sku: 'P5', imagem: 'https://x/p.jpg' }] });
  assert.equal(r.feitos.length, 1);
  assert.deepEqual(puts[0].variacoes, [{ id: 6, codigo: 'P5-1', midia: { imagens: {} } }]); // bling-midia-v1 (link sem https não volta)
});
test('completar: produção, condição, mínimo, crossdocking e CEST só em inativo; família leva nas variações', async () => {
  const puts = []; const pool = { async query() { return [[]]; } };
  const prod = { S1: { id: 1, codigo: 'S1', situacao: 'I', formato: 'S', estoque: { minimo: 0, crossdocking: 0, saldoVirtualTotal: 5 }, tributacao: { ncm: '8544.42.00' } },
    P2: { id: 2, codigo: 'P2', situacao: 'I', formato: 'V', estoque: { minimo: 0 }, variacoes: [{ id: 3, codigo: 'P2-A', estoque: { minimo: 0 } }] }, A3: { id: 4, codigo: 'A3', situacao: 'A' } };
  const porId = Object.fromEntries(Object.values(prod).map((p) => [p.id, p]));
  const cli = { async get(p) { const c = (p.match(/codigos\[\]=([^&]+)/) || [])[1]; if (c) return { status: 200, json: { data: prod[c] ? [prod[c]] : [] } }; return { status: 200, json: { data: porId[p.split('/')[1]] } }; },
    async post() {}, async put(p, b) { puts.push([p, b]); return { status: 200, json: {} }; } };
  const r = await createPreCadastro({ pool, bling: cli, pausaMs: 0 }).preCadastro({ modo: 'completar', skus: ['S1', 'P2', 'A3'], campos: { tipoProducao: 'T', condicao: 1, minimo: 1, crossdocking: 1 }, cest: { S1: '12.007.00' } });
  assert.deepEqual(r.feitos.map((x) => x.sku), ['S1', 'P2']); assert.deepEqual(r.pulados.map((x) => x.sku), ['A3']);
  const s1 = puts[0][1]; assert.deepEqual(s1.midia, { imagens: {} }); assert.equal(s1.tipoProducao, 'T'); assert.equal(s1.condicao, 1); assert.deepEqual(s1.estoque, { minimo: 1, crossdocking: 1 }); assert.equal(s1.tributacao.cest, '12.007.00');
  const p2 = puts[1][1]; assert.equal(p2.variacoes[0].tipoProducao, 'T'); assert.equal(p2.variacoes[0].estoque.crossdocking, 1); assert.equal(p2.tributacao, undefined);
});
test('foto com forcar troca a foto mesmo se já tiver (só inativo)', async () => {
  const puts = []; const pool = { async query() { return [[]]; } };
  const p = { id: 7, codigo: 'F7', situacao: 'I', formato: 'S', midia: { imagens: { internas: [{ link: 'x' }] } } };
  const cli = { async get(q) { return /codigos/.test(q) ? { status: 200, json: { data: [p] } } : { status: 200, json: { data: p } }; }, async post() {}, async put(q, b) { puts.push(b); return { status: 200, json: {} }; } };
  const api = createPreCadastro({ pool, bling: cli, pausaMs: 0 });
  assert.equal((await api.preCadastro({ modo: 'foto', fotos: [{ sku: 'F7', imagem: 'https://x/f.jpg' }] })).feitos.length, 0);
  assert.equal((await api.preCadastro({ modo: 'foto', forcar: true, fotos: [{ sku: 'F7', imagem: 'https://x/f.jpg' }] })).feitos.length, 1);
  assert.deepEqual(puts[0].midia.imagens, { imagensURL: [{ link: 'https://x/f.jpg' }] });
});
test('SKU repetido na lista é recusado', async () => {
  const { api } = fake();
  await assert.rejects(api.preCadastro({ modo: 'criar', itens: [SIMPLES, SIMPLES] }), /repetido/);
});
test('deploy: entra antes do kits-auto-v2 e é idempotente', () => {
  const src = 'async function getBlingProductDetailAuthHeaderVps(){}\nasync function readBlingProxyResponse(){}\nbotMonitorApiVps\n// kits-auto-v2: kit aprovado pelo dono\n';
  const a = patch(src); assert.match(a, /pre-cadastro-v2[\s\S]*put: async[\s\S]*kits-auto-v2/); assert.equal(patch(a), a);
  const v1 = src.replace('// kits-auto-v2', "// pre-cadastro-v1: x\nrequire('a').b({ bling: { get } }).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });\n// kits-auto-v2");
  const b = patch(v1); assert.ok(!b.includes('pre-cadastro-v1:')); assert.equal((b.match(/pre-cadastro-v2/g) || []).length, 1); assert.match(b, /put: async/);
});

// pre-cadastro-v4: a Débora escreve a descrição do pré-cadastro no Bling
function fakeDesc(prod) {
  const puts = []; const pool = { async query() { return [[]]; } };
  const cli = { async get(p) { if (/codigos/.test(p)) return { status: 200, json: { data: [{ id: 7, codigo: prod.codigo }] } }; return { status: 200, json: { data: prod } }; },
    async post() { return { status: 201, json: {} }; }, async put(p, b) { puts.push(b); return { status: 200, json: {} }; } };
  return { puts, api: createPreCadastro({ pool, bling: cli, logger: { info() {} }, pausaMs: 0 }) };
}
const TXT = 'Carregador turbo de parede.\nVantagens\n- Carrega rápido\n- Compacto';
test('descricao: grava no pai e nas variações, mantém as fotos e não manda saldo', async () => {
  const prod = { id: 7, codigo: 'CA15', situacao: 'I', formato: 'V', descricaoCurta: '', estoque: { minimo: 1 },
    midia: { imagens: { internas: [{ link: 'https://s3/a.jpg' }] } }, variacoes: [{ codigo: 'CA15-2', estoque: {}, midia: { imagens: { internas: [{ link: 'https://s3/b.jpg' }] } } }] };
  const { puts, api } = fakeDesc(prod);
  const r = await api.preCadastro({ modo: 'descricao', itens: [{ sku: 'CA15', descricao: TXT }] });
  assert.deepEqual(r.feitos.map((x) => x.sku), ['CA15']);
  assert.equal(puts[0].descricaoCurta, TXT); assert.equal(puts[0].variacoes[0].descricaoCurta, TXT);
  assert.equal(puts[0].midia.imagens.imagensURL[0].link, 'https://s3/a.jpg'); assert.equal(puts[0].variacoes[0].midia.imagens.imagensURL[0].link, 'https://s3/b.jpg');
  assert.deepEqual(puts[0].estoque, { minimo: 1, maximo: 0, crossdocking: 0, localizacao: '' }); assert.ok(!('estoque' in puts[0].variacoes[0])); // bling-estoque-minimo-v1
});
test('descricao: produto ativo ou já com descrição não é tocado (sem forcar)', async () => {
  const a = fakeDesc({ id: 7, codigo: 'X1', situacao: 'A', formato: 'S' });
  assert.equal((await a.api.preCadastro({ modo: 'descricao', itens: [{ sku: 'X1', descricao: TXT }] })).pulados[0].motivo, 'produto ativo: não mexo');
  const b = fakeDesc({ id: 7, codigo: 'X2', situacao: 'I', formato: 'S', descricaoCurta: 'já tem' });
  assert.equal((await b.api.preCadastro({ modo: 'descricao', itens: [{ sku: 'X2', descricao: TXT }] })).pulados[0].motivo, 'já tem descrição');
  assert.equal(a.puts.length + b.puts.length, 0);
  assert.equal((await b.api.preCadastro({ modo: 'descricao', forcar: true, itens: [{ sku: 'X2', descricao: TXT }] })).feitos.length, 1);
});
test('ler: devolve nome, marca, variações e se é pré-cadastro', async () => {
  const { api } = fakeDesc({ id: 7, codigo: 'CA15', situacao: 'I', formato: 'V', nome: 'Carregador', marca: 'AGOLD', observacoes: 'Aguardando conferência (NF 1525)',
    tributacao: { ncm: '8504.40.10' }, variacoes: [{ codigo: 'CA15-2', variacao: { nome: 'Conector:Lightning' } }] });
  const r = await api.preCadastro({ modo: 'ler', skus: ['CA15'] });
  assert.equal(r.itens[0].preCadastro, true); assert.equal(r.itens[0].marca, 'AGOLD'); assert.deepEqual(r.itens[0].variacoes, [{ sku: 'CA15-2', nome: 'Conector:Lightning' }]);
});

// pre-cadastro-v5: entradas (webhook do Bling, operação E) e backup da descrição completa
test('entradas: soma por produto, liga ao MdV, novo x reposição; produto fora do MdV consulta o Bling', async () => {
  const agora = Date.now();
  const pool = { async query(sql) {
    if (/bling_stock_webhook_inbox/.test(sql)) return [[{ bling_id: '11', qtd: 3, received_at: new Date(agora - 5000) }, { bling_id: '11', qtd: 2, received_at: new Date(agora - 4000) }, { bling_id: '22', qtd: 10, received_at: new Date(agora - 3000) }, { bling_id: '33', qtd: 1, received_at: new Date(agora - 2000) }]];
    if (/FROM products p LEFT JOIN categories/.test(sql)) return [[{ id: 1, sku: 'A1', name: 'Capa X', bling_id: '11', stock_quantity: 9, status: 'active', created_at: new Date(agora - 30 * 864e5), description: '<p>Capa <b>boa</b></p>', categoria: 'Capas' },
      { id: 2, sku: 'B2', name: 'Cabo Y', bling_id: '22', stock_quantity: 10, status: 'active', created_at: new Date(agora - 864e5), description: '', categoria: 'Cabos' }]];
    return [[]]; } };
  const api = createPreCadastro({ pool, bling: { async get(p) { return { status: 200, json: { data: { codigo: 'C3', nome: 'Novo Z', situacao: 'I', descricaoCurta: 'básica' } } }; } }, pausaMs: 0 });
  const r = await api.preCadastro({ modo: 'entradas', desde: new Date(agora - 864e5).toISOString() });
  const por = Object.fromEntries(r.itens.map((e) => [e.blingId, e]));
  assert.equal(por['11'].quantidade, 5); assert.equal(por['11'].tipo, 'reposicao'); assert.equal(por['11'].mdv.descricao, 'Capa boa');
  assert.equal(por['22'].tipo, 'novo'); assert.equal(por['33'].mdv, null); assert.equal(por['33'].bling.codigo, 'C3');
});
test('backup: só grava quando a nova é maior e ainda não está lá; ativo também; saldo fora do PUT', async () => {
  const puts = [];
  const atual = { a: 'curta', b: 'x'.repeat(500) };
  const cli = { async get(path) { const c = decodeURIComponent((path.match(/codigos\[\]=([^&]+)/) || [])[1] || '');
      if (c) return { status: 200, json: { data: [{ codigo: c, id: c === 'A' ? 1 : 2 }] } };
      const id = path.split('/')[1]; return { status: 200, json: { data: { id, situacao: 'A', formato: 'S', estoque: { minimo: 1 }, descricaoCurta: id === '1' ? atual.a : atual.b } } }; },
    async put(path, body) { puts.push({ path, body }); return { status: 200, json: {} }; } };
  const api = createPreCadastro({ pool: { async query() { return [[]]; } }, bling: cli, pausaMs: 0 });
  const r = await api.preCadastro({ modo: 'backup', itens: [{ sku: 'A', descricao: 'D'.repeat(200) }, { sku: 'B', descricao: 'E'.repeat(200) }, { sku: 'C', descricao: 'curta' }] });
  assert.deepEqual(r.feitos.map((f) => f.sku), ['A']); assert.equal(puts.length, 1); assert.deepEqual(puts[0].body.estoque, { minimo: 1, maximo: 0, crossdocking: 0, localizacao: '' });
  assert.deepEqual(r.pulados.map((p) => p.motivo), ['a do Bling já é maior', 'descrição curta demais']);
});
