// entrada-conferencia-v1: Entrada do MdV conclui o pré-cadastro do Bling (custo = site + 10% + frete do lote).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEntradaConferencia, custoCents, taxaFrete, gtinValido, sugerirCategoria, origemDe, nfsDe } = require('../services/entradaConferenciaServer.cjs');

test('custo = site × (1 + 10% + frete do lote) — R$ 600 de frete num lote de R$ 6.000', () => {
  const taxa = taxaFrete({ frete_cents: 60000, valor_cents: 600000 });
  assert.equal(taxa, 0.1);
  assert.equal(custoCents(1000, taxa), 1200);
  assert.equal(custoCents(1000, 0), 1100, 'sem lote: só os 10% de imposto');
  assert.throws(() => custoCents(0, 0), /preço do site/);
});

test('EAN, origem e NF do pré-cadastro', () => {
  assert.equal(gtinValido('7891234567895'), true);
  assert.equal(gtinValido('7891234567890'), false);
  assert.equal(origemDe('Aguardando conferência (NF 1343 · Cosoross/Xnamai): completar'), 'NF 1343 · Cosoross/Xnamai');
  assert.deepEqual(nfsDe('NF 1343 · Cosoross/Xnamai'), ['1343']);
});

test('categoria sugerida pelos produtos parecidos do MdV', () => {
  const cats = new Map([['inf', { id: 'inf', name: 'Informática', parent_id: null }], ['mouse', { id: 'mouse', name: 'Mouse', parent_id: 'inf' }], ['cab', { id: 'cab', name: 'Cabos', parent_id: null }]]);
  const prods = [
    { name: 'Mouse Óptico USB 1200dpi Knup', category_id: 'mouse' }, { name: 'Mouse Sem Fio Óptico Lehmox', category_id: 'mouse' },
    { name: 'Cabo USB Tipo-C 1m', category_id: 'cab' }];
  const s = sugerirCategoria('Mouse com Fio Óptico USB 1000dpi Lehmox LEY-28', prods, cats);
  assert.equal(s.id, 'mouse'); assert.equal(s.caminho, 'Informática › Mouse'); assert.match(s.motivo, /2 produto/);
  assert.equal(sugerirCategoria('Xyzw', prods, cats), null);
});

function montar({ produto, mdv = [], saldo = 7 } = {}) {
  const tabelas = { lotes: [], conf: [] }; const puts = []; const custos = [];
  const pool = { async query(sql, p = []) {
    if (/^CREATE TABLE/.test(sql)) return [{}];
    if (/information_schema/.test(sql)) return [[{ c: 'itens' }]];
    if (/FROM entrada_lotes/.test(sql)) return [tabelas.lotes];
    if (/^INSERT INTO entrada_lotes/.test(sql)) { tabelas.lotes.push({ id: p[0], nome: p[1], frete_cents: p[2], valor_cents: p[3], nfs: p[4], itens: p[5] }); return [{}]; }
    if (/^INSERT INTO entrada_conferencias/.test(sql)) { tabelas.conf.push({ id: tabelas.conf.length + 1, sku: p[0], preco_site_cents: p[2], taxa_frete: p[3], custo_cents: p[4] }); return [{}]; }
    if (/FROM entrada_conferencias/.test(sql)) return [tabelas.conf.filter((c) => c.sku === p[0]).slice(-1)];
    if (/UPDATE entrada_conferencias/.test(sql)) return [{}];
    if (/SELECT id,sku,price_cost FROM products/.test(sql)) return [mdv.filter((x) => x.id === p[0])];
    if (/SELECT id,sku,name[ ,]/.test(sql) || /SELECT id FROM products WHERE UPPER/.test(sql)) return [mdv.filter((x) => x.sku.toUpperCase() === String(p[0]).toUpperCase() || x.ean === p[1])];
    if (/SELECT sku FROM products WHERE TRIM\(ean\)/.test(sql)) return [mdv.filter((x) => x.ean === p[0])];
    if (/SELECT sku FROM products WHERE UPPER\(TRIM\(sku\)\) IN/.test(sql)) return [mdv.filter((x) => p.map((y) => String(y).toUpperCase()).includes(x.sku.toUpperCase()))];
    if (/SELECT name,category_id FROM products/.test(sql)) return [[]];
    if (/FROM categories/.test(sql)) return [[]];
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
  const bling = {
    async get(path) {
      if (path.startsWith('produtos?codigos')) return { status: 200, json: { data: produto && path.includes(encodeURIComponent(produto.codigo)) ? [{ id: produto.id, codigo: produto.codigo }] : [] } };
      if (path.startsWith('produtos/')) return { status: 200, json: { data: produto } };
      if (path.startsWith('estoques/saldos')) return { status: 200, json: { data: [{ saldoFisicoTotal: saldo }] } };
      return { status: 404, json: {} };
    },
    async put(path, body) { puts.push({ path, body }); return { status: 200, json: {} }; },
  };
  const manualCost = { async updateCost(id, b) { custos.push({ id, ...b }); return { ok: true }; } };
  return { api: createEntradaConferencia({ pool, bling, manualCost, pausaMs: 0, logger: { info() {}, error() {} } }), puts, custos, tabelas };
}
const LEY = { id: 16749740600, codigo: 'LEY-28', nome: 'Mouse com Fio Óptico USB 1000dpi Lehmox LEY-28', situacao: 'I', formato: 'S', marca: 'Lehmox',
  observacoes: 'Aguardando conferência (NF 1343 · Cosoross/Xnamai): completar quantidade, peso, código de barras e preço na chegada.',
  tributacao: { ncm: '8471.60.53' }, estoque: { minimo: 0 }, midia: { imagens: { internas: [{ link: 'https://x/foto.jpg' }] } } };

test('buscar: acha o pré-cadastro no Bling (inativo) com o lote da NF; produto do MdV vai para reposição', async () => {
  const { api } = montar({ produto: LEY });
  await api.criarLote({ nome: 'Lote 15/12', freteCents: 60000, valorCents: 600000, nfs: ['1343', '1647', '1525'] });
  const r = await api.buscar({ codigo: 'ley-28' });
  assert.equal(r.existe, 'bling'); assert.equal(r.produto.preCadastro, true); assert.equal(r.produto.estoqueBling, 7);
  assert.equal(r.lote.taxaFrete, 0.1); assert.equal(r.produto.foto, 'https://x/foto.jpg');
  const m = montar({ produto: LEY, mdv: [{ id: 'p1', sku: 'AGL10', name: 'Agulhas', ean: '' }] });
  assert.equal((await m.api.buscar({ codigo: 'AGL10' })).existe, 'mdv');
  assert.equal((await montar({}).api.buscar({ codigo: 'NADA' })).existe, 'nenhum');
});

test('concluir: ativa no Bling com preço, peso e GTIN, sem mandar estoque; guarda o custo; custo vai para o MdV', async () => {
  const { api, puts, custos } = montar({ produto: { ...LEY }, mdv: [{ id: 'p9', sku: 'LEY-28', price_cost: null }] });
  const lote = await api.criarLote({ nome: 'Lote', freteCents: 60000, valorCents: 600000, nfs: ['1343'] });
  // o SKU ainda não pode existir no MdV na hora de concluir
  await assert.rejects(api.concluir({ blingId: LEY.id, precoSiteCents: 1000, precoVendaCents: 2990, pesoKg: 0.09, semEan: true, loteId: lote.id }), /já existe no MdV/);
  const m = montar({ produto: { ...LEY } });
  const l2 = await m.api.criarLote({ nome: 'Lote', freteCents: 60000, valorCents: 600000, nfs: ['1343'] });
  const r = await m.api.concluir({ blingId: LEY.id, precoSiteCents: 1000, precoVendaCents: 2990, pesoKg: 0.09, ean: '7891234567895', loteId: l2.id }, 'admin');
  assert.equal(r.custoCents, 1200);
  const b = m.puts[0].body;
  assert.equal(b.situacao, 'A'); assert.equal(b.preco, 29.9); assert.equal(b.pesoBruto, 0.09); assert.equal(b.gtin, '7891234567895');
  assert.equal('estoque' in b, false, 'o PUT não mexe em saldo');
  assert.deepEqual(b.midia.imagens.imagensURL, [{ link: 'https://x/foto.jpg' }], 'a foto continua');
  assert.match(b.observacoes, /Conferido na Entrada do MdV/);
  // custo no MdV depois da importação
  const c = montar({ produto: LEY, mdv: [{ id: 'p9', sku: 'LEY-28', price_cost: null }] });
  c.tabelas.conf.push({ id: 1, sku: 'LEY-28', preco_site_cents: 1000, taxa_frete: 0.1, custo_cents: 1200 });
  await c.api.gravarCusto({ sku: 'LEY-28', productId: 'p9' });
  assert.deepEqual(c.custos[0], { id: 'p9', cost_cents: 1200, expected_cost_cents: null, note: 'Entrada: site R$ 10.00 + 10% imposto + frete 10.00%' });
});

test('concluir recusa: ativo no Bling, variação, EAN inválido ou repetido, sem preço do site', async () => {
  await assert.rejects(montar({ produto: { ...LEY, situacao: 'A' } }).api.concluir({ blingId: 1, precoSiteCents: 1, precoVendaCents: 1, pesoKg: 1, semEan: true }), /ativo no Bling/);
  await assert.rejects(montar({ produto: { ...LEY, formato: 'V' } }).api.concluir({ blingId: 1, precoSiteCents: 1, precoVendaCents: 1, pesoKg: 1, semEan: true }), /Preencha as variações/);
  await assert.rejects(montar({ produto: LEY }).api.concluir({ blingId: 1, precoSiteCents: 1, precoVendaCents: 1, pesoKg: 1, ean: '123' }), /EAN inválido/);
  await assert.rejects(montar({ produto: LEY, mdv: [{ id: 'x', sku: 'OUTRO', ean: '7891234567895' }] }).api.concluir({ blingId: 1, precoSiteCents: 1, precoVendaCents: 1, pesoKg: 1, ean: '7891234567895' }), /já está no produto OUTRO/);
  await assert.rejects(montar({ produto: LEY }).api.concluir({ blingId: 1, precoSiteCents: 0, precoVendaCents: 1, pesoKg: 1, semEan: true }), /preço do site/);
});

// entrada-conferencia-v2: custo médio da reposição, variação e categoria
const { custoMedioCents } = require('../services/entradaConferenciaServer.cjs');
test('custo médio: entrada do Bling já no estoque (antes = atual − qtd); sem custo ou estoque zerado vale o novo', () => {
  // 10 no estoque (4 antigos a R$10 + 6 novos a R$8,50) → R$ 9,10
  assert.deepEqual(custoMedioCents({ estoqueAtual: 10, custoAtualCents: 1000, quantidade: 6, custoNovoCents: 850, jaEntrou: true }), { antes: 4, custoMedioCents: 910, base: 'média ponderada' });
  assert.equal(custoMedioCents({ estoqueAtual: 4, custoAtualCents: 1000, quantidade: 6, custoNovoCents: 850, jaEntrou: false }).custoMedioCents, 910);
  assert.equal(custoMedioCents({ estoqueAtual: 6, custoAtualCents: 1000, quantidade: 6, custoNovoCents: 850, jaEntrou: true }).custoMedioCents, 850);
  assert.equal(custoMedioCents({ estoqueAtual: 10, custoAtualCents: null, quantidade: 6, custoNovoCents: 850, jaEntrou: true }).custoMedioCents, 850);
  assert.throws(() => custoMedioCents({ estoqueAtual: 1, custoAtualCents: 1, quantidade: 0, custoNovoCents: 1 }), /quantidade/);
});

test('variação: pai e variações ativam juntos, cada uma com preço, peso e GTIN; custo por variação', async () => {
  const CA = { ...LEY, id: 50, codigo: 'CA15', formato: 'V', variacoes: [
    { id: 51, codigo: 'CA15-2', nome: 'CA15 Conector:Lightning', situacao: 'I', estoque: { x: 1 }, midia: {} },
    { id: 52, codigo: 'CA15-3', nome: 'CA15 Conector:Tipo-C', situacao: 'I', midia: {} }] };
  const m = montar({ produto: CA });
  await assert.rejects(m.api.concluir({ blingId: 50, variacoes: [{ blingId: 51, precoSiteCents: 1000, precoVendaCents: 3990, pesoKg: 0.1, semEan: true }] }), /Falta preencher a variação CA15-3/);
  const r = await m.api.concluir({ blingId: 50, variacoes: [
    { blingId: 51, precoSiteCents: 1000, precoVendaCents: 3990, pesoKg: 0.1, semEan: true },
    { blingId: 52, precoSiteCents: 1200, precoVendaCents: 4290, pesoKg: 0.1, ean: '7891234567895' }] });
  assert.deepEqual(r.variacoes, [{ sku: 'CA15-2', custoCents: 1100 }, { sku: 'CA15-3', custoCents: 1320 }]);
  const b = m.puts[0].body;
  assert.equal(b.situacao, 'A'); assert.equal(b.variacoes[0].situacao, 'A'); assert.equal(b.variacoes[1].gtin, '7891234567895');
  assert.equal(b.variacoes[0].preco, 39.9); assert.equal('estoque' in b.variacoes[0], false);
});

test('preço do site vem do pedido do lote (SKU igual ou nome começando com o SKU)', () => {
  const { precoSiteDoLote } = require('../services/entradaConferenciaServer.cjs');
  const lote = { itens: [{ sku: '2.1.058.2C', nome: 'LEY-28 - Mouse Com Fio', unitCents: 366 }, { sku: 'D-TF16', nome: 'Cartão', unitCents: 2900 }, { sku: 'x', nome: 'LEY-280 - outro', unitCents: 1 }] };
  assert.equal(precoSiteDoLote(lote, 'LEY-28'), 366);
  assert.equal(precoSiteDoLote(lote, 'd-tf16'), 2900);
  assert.equal(precoSiteDoLote(lote, 'LEY-2'), null, 'LEY-2 não pega o LEY-28');
  assert.equal(precoSiteDoLote(null, 'LEY-28'), null);
});
