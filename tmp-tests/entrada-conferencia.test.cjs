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
    if (/^CREATE TABLE|^ALTER/.test(sql)) return [{}];
    if (/information_schema/.test(sql)) return [[{ c: 'itens' }]];
    if (/FROM entrada_lotes/.test(sql)) return [tabelas.lotes];
    if (/^INSERT INTO entrada_lotes/.test(sql)) { tabelas.lotes.push({ id: p[0], nome: p[1], frete_cents: p[2], valor_cents: p[3], nfs: p[4], itens: p[5] }); return [{}]; }
    if (/^INSERT INTO entrada_conferencias/.test(sql)) { tabelas.conf.push({ id: tabelas.conf.length + 1, sku: p[0], preco_site_cents: p[2], taxa_frete: p[3], custo_cents: p[4] }); return [{}]; }
    if (/FROM entrada_conferencias/.test(sql)) return [tabelas.conf.filter((c) => c.sku === p[0]).slice(-1)];
    if (/UPDATE entrada_conferencias/.test(sql)) return [{}];
    if (/SELECT id,sku,price_cost FROM products/.test(sql)) return [mdv.filter((x) => x.id === p[0])];
    if (/SELECT id,sku,name[ ,]/.test(sql) || /SELECT id FROM products WHERE UPPER/.test(sql)) return [mdv.filter((x) => x.sku.toUpperCase() === String(p[0]).toUpperCase() || x.ean === p[1])];
    if (/SELECT sku FROM products WHERE TRIM\(ean\)/.test(sql)) return [mdv.filter((x) => x.ean === p[0])];
    if (/SELECT sku FROM products WHERE bling_id = \? OR UPPER/.test(sql)) return [mdv.filter((x) => String(x.bling_id) === String(p[0]) || x.sku.toUpperCase() === String(p[1]).toUpperCase())]; // entrada-bling-ativo-v1
    if (/SELECT sku FROM products WHERE UPPER\(TRIM\(sku\)\) IN/.test(sql)) return [mdv.filter((x) => p.map((y) => String(y).toUpperCase()).includes(x.sku.toUpperCase()))];
    if (/SELECT sku, bling_id FROM products WHERE bling_id IN/.test(sql)) return [mdv.filter((x) => p.map((y) => String(y).toUpperCase()).some((y) => y === String(x.bling_id) || y === x.sku.toUpperCase()))]; // cores-novas-v1
    if (/SELECT name,category_id FROM products/.test(sql)) return [[]];
    if (/FROM categories/.test(sql)) return [[]];
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
  const bling = {
    async get(path) {
      if (path.startsWith('produtos/') && produto?.variacoes && path !== `produtos/${produto.id}`) { const v = produto.variacoes.find((x) => path === `produtos/${x.id}`); if (v) return { status: 200, json: { data: { formato: 'S', situacao: 'A', preco: 14.9, ...v } } }; }
      if (path.startsWith('produtos?codigos')) return { status: 200, json: { data: produto && path.includes(encodeURIComponent(produto.codigo)) ? [{ id: produto.id, codigo: produto.codigo }] : [] } };
      if (path.startsWith('produtos/')) return { status: 200, json: { data: produto } };
      if (path.startsWith('estoques/saldos')) return { status: 200, json: { data: [{ saldoFisicoTotal: saldo }] } };
      return { status: 404, json: {} };
    },
    async put(path, body) { puts.push({ path, body }); return { status: 200, json: {} }; },
  };
  const manualCost = { async updateCost(id, b) { custos.push({ id, ...b }); return { ok: true }; } };
  return { api: createEntradaConferencia({ pool, bling, manualCost, pausaMs: 0, logger: { info() {}, error() {} }, fetchFn: async () => ({ ok: true, json: async () => ({}) }) }), puts, custos, tabelas };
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
  // entrada-bling-ativo-v1: ativo no Bling só é recusado quando já está no MdV (aí é reposição)
  await assert.rejects(montar({ produto: { ...LEY, situacao: 'A' }, mdv: [{ id: 'x', sku: LEY.codigo }] }).api.concluir({ blingId: 1, precoSiteCents: 1, precoVendaCents: 1, pesoKg: 1, semEan: true }), /já está no MdV.*use a reposição/);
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

test('entrada-descricao-v1: Débora grava a descrição do MdV uma vez, guarda a antiga e recusa código', async () => {
  const conf = { id: 7, product_id: 'p1', descricao_mdv_em: null }; const prod = { id: 'p1', description: '<p>do fornecedor</p>' }; const ups = [];
  const pool = { async query(sql, p = []) {
    if (/^CREATE TABLE|^ALTER/.test(sql)) return [{}];
    if (/information_schema/.test(sql)) return [[{ c: 'x' }]];
    if (/SELECT id, product_id, descricao_mdv_em FROM entrada_conferencias/.test(sql)) return [[conf].filter((c) => c.id === p[0])];
    if (/SELECT description FROM products/.test(sql)) return [[prod]];
    if (/^UPDATE products SET description/.test(sql)) { ups.push(['prod', ...p]); prod.description = p[0]; return [{}]; }
    if (/^UPDATE entrada_conferencias SET descricao_mdv_em/.test(sql)) { ups.push(['conf', ...p]); conf.descricao_mdv_em = new Date(); return [{}]; }
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} } });
  const html = '<h2>Mouse</h2><p>' + 'Texto bom com respaldo no cadastro. '.repeat(4) + '</p>';
  await assert.rejects(api.gravarDescricao({ conferenciaId: 7, productId: 'outro', html }), /não confere/);
  await assert.rejects(api.gravarDescricao({ conferenciaId: 7, productId: 'p1', html: html + '<script>x</script>' }), /código/);
  await assert.rejects(api.gravarDescricao({ conferenciaId: 7, productId: 'p1', html: '<p>curta</p>' }), /tamanho/);
  assert.deepEqual(await api.gravarDescricao({ conferenciaId: 7, productId: 'p1', html, nota: '9,5' }), { ok: true });
  assert.equal(prod.description, html);
  assert.equal(ups.find((u) => u[0] === 'conf')[1], '<p>do fornecedor</p>', 'guarda a descrição de antes');
  assert.deepEqual(await api.gravarDescricao({ conferenciaId: 7, productId: 'p1', html }), { ok: true, jaFeita: true }, 'não grava duas vezes');
});

test('entrada-descricao-v1: candidatos do ML e da Shopee esperam a descrição da Entrada (até 1 dia)', () => {
  const fs = require('node:fs');
  const SQL = 'NOT EXISTS (SELECT 1 FROM entrada_conferencias ec WHERE ec.product_id = p.id AND ec.descricao_mdv_em IS NULL AND ec.criado_em > NOW() - INTERVAL 1 DAY)';
  for (const f of ['services/agentMercadoLivreDraft.cjs', 'services/agentShopeeDraft.cjs']) assert.ok(fs.readFileSync(f, 'utf8').includes(SQL), f);
  assert.ok(require('../services/entradaConferenciaServer.cjs').SQL_DESCRICAO_PENDENTE.includes(SQL));
});

test('rolo-p50-loja-v1: restantes = capacidade − páginas enviadas à P50 depois da troca; sem troca = desconhecido', async () => {
  const rolls = []; let usadas = 0; const vistos = [];
  const pool = { async query(sql, p = []) {
    if (/^CREATE TABLE/.test(sql)) return [{}];
    if (/FROM central_print_rolls/.test(sql)) return [rolls.filter((r) => r.printer === p[0]).slice(-1).map((r) => ({ capacidade: r.capacidade, trocado_em: r.em }))];
    if (/FROM central_print_jobs/.test(sql)) { vistos.push(p); return [[{ usadas }]]; }
    if (/^INSERT INTO central_print_rolls/.test(sql)) { rolls.push({ printer: p[0], capacidade: p[1], em: 'agora' }); return [{}]; }
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} } });
  assert.deepEqual(await api.rolo({}), { printer: 'P50 Printer', conhecido: false, padrao: 320 });
  let r = await api.trocarRolo({}, 'admin');
  assert.equal(r.capacidade, 320); assert.equal(r.restantes, 320);
  usadas = 306;
  r = await api.rolo({});
  assert.equal(r.restantes, 14); assert.equal(vistos.at(-1)[0], 'P50 Printer');
  r = await api.trocarRolo({ restantes: 40 }, 'admin'); usadas = 0;
  assert.equal((await api.rolo({})).restantes, 40, 'ajuste: restam 40');
  await assert.rejects(api.trocarRolo({ restantes: -1 }), /inválida/);
});

test('entrada-midia-v1: fotos do Canva viram as fotos do produto (na ordem) e o vídeo vai como <SKU>.mp4; sem vídeo só informa', async () => {
  const ups = []; const chamadas = []; const vids = [];
  const pool = { async query(sql, p = []) {
    if (/SELECT id, sku, name, images, video_url FROM products/.test(sql)) return [[{ id: 'p1', sku: 'LEY-28', images: '["bling.jpg"]', video_url: null }]];
    if (/^UPDATE products SET images/.test(sql)) { ups.push(p); return [{}]; }
    if (/^UPDATE products SET video_url/.test(sql)) { vids.push(p); return [{}]; }
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
  let comVideo = true;
  const fetchFn = async (url, o = {}) => {
    chamadas.push({ url, o });
    if (url.endsWith('/api/vivi/midia')) { assert.equal(JSON.parse(o.body).sku, 'LEY-28');
      return { ok: true, json: async () => ({ achou: true, fotos: ['https://export-download.canva.com/a/1.png', 'https://export-download.canva.com/a/2.png'],
        video: comVideo ? 'https://export-download.canva.com/v.mp4' : null, designFoto: { titulo: 'Mouse LEY-28' }, designVideo: comVideo ? { titulo: 'Vídeo LEY-28' } : null }) }; }
    if (url.startsWith('https://export-download.canva.com/')) return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
    if (url.includes('/upload-image')) { const n = chamadas.filter((c) => c.url.includes('/upload-image')).length; return { ok: true, json: async () => ({ url: `https://img/${n}.png` }) }; }
    if (url.includes('/synology/upload?folder=videos')) { assert.equal(o.body.get('file').name, 'LEY-28.mp4'); return { ok: true, json: async () => ({ ok: true, url: 'https://videos.mercadodovale.com.br/LEY-28.mp4' }) }; }
    throw new Error(`url? ${url}`);
  };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, fetchFn });
  const r = await api.midiaCanva({ productId: 'p1' });
  assert.equal(r.fotos, 2); assert.equal(r.video, 'ok');
  assert.deepEqual(JSON.parse(ups[0][0]), ['https://img/1.png', 'https://img/2.png']); assert.equal(ups[0][1], 'https://img/1.png', 'página 1 = principal');
  assert.deepEqual(vids[0], ['https://videos.mercadodovale.com.br/LEY-28.mp4', 'p1'], 'vivi-so-video-v1: o link do vídeo vai para o cadastro');
  // vivi-so-video-v1: só o vídeo mudou no Canva = não troca a galeria de fotos
  const antes = ups.length; const r2 = await api.midiaCanva({ productId: 'p1', so: 'video' });
  assert.equal(r2.fotos, 0); assert.equal(ups.length, antes, 'não mexeu nas fotos'); assert.equal(r2.video, 'ok');
  assert.equal((await api.midiaCanva({ productId: 'p1', so: 'fotos' })).video, 'nao-pedido');
  comVideo = false;
  assert.equal((await api.midiaCanva({ productId: 'p1' })).video, 'nao-encontrado');
});

test('vivi-video-economico-v1: vantagens da descrição viram os destaques do vídeo (sem garantia nem link)', () => {
  const { destaquesDe } = require('../services/entradaConferenciaServer.cjs');
  assert.deepEqual(destaquesDe('<h2>Vantagens</h2><ul><li>Sensor óptico de 1200 dpi.</li><li>Conexão USB com fio.</li><li>Leve, com 60 g.</li><li>Quarto</li></ul>'),
    ['Sensor óptico de 1200 dpi', 'Conexão USB com fio', 'Leve, com 60 g']);
  assert.deepEqual(destaquesDe('<ul><li>90 dias de garantia</li><li>Cabo de 1 m</li></ul>'), ['Cabo de 1 m']);
  assert.deepEqual(destaquesDe(''), []);
  assert.deepEqual(destaquesDe('<ul><li>Marca: Knup</li><li>Modelo: KP-5043</li><li>Resolução: 4K</li></ul>'), ['Resolução: 4K'], 'marca/modelo não são vantagem');
});

test('collation: product_id da conferência casa com products.id (a falta derrubou os candidatos em 15/12)', () => {
  const s = require('node:fs').readFileSync('services/entradaConferenciaServer.cjs', 'utf8');
  assert.match(s, /product_id CHAR\(36\) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL, preco_site_cents/);
  assert.match(s, /MODIFY product_id CHAR\(36\) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL/);
});

test('produto-status-v1: passos e cor (verde completo, amarelo faltando, vermelho erro, azul processando)', () => {
  const { passosDoProduto } = createEntradaConferencia({ pool: { query: async () => [[]] }, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} } });
  const desc = '<p>' + 'Texto completo do produto. '.repeat(12) + '</p>';
  const base = { id: 'p1', status: 'active', bling_id: '1', price_cost: 435, images: '["https://x/img-1.png"]', video_url: 'https://videos/x.mp4', description: desc };
  const tudo = { M: true, G: true, ML: true };
  assert.equal(passosDoProduto(base, { lojas: tudo }).cor, 'verde');
  const semVideo = passosDoProduto({ ...base, video_url: null }, { lojas: tudo });
  assert.equal(semVideo.cor, 'amarelo'); assert.match(semVideo.passos.find((x) => x.id === 'video').det, /Vivi precisa de 2 fotos/); // situacao-equipe-v1: 1 foto só = amarelo; 2+ = a Vivi faz (azul)
  assert.equal(passosDoProduto({ ...base, images: '["https://x/bling-1-01.jpg"]' }, { lojas: tudo }).passos.find((x) => x.id === 'fotos').estado, 'aviso');
  assert.equal(passosDoProduto(base, { lojas: tudo, conf: { descricao_mdv_em: null, recente: true } }).cor, 'azul');
  const erro = passosDoProduto(base, { lojas: { ...tudo, mlErro: 'item.price invalid' } });
  assert.equal(erro.cor, 'vermelho'); assert.equal(erro.passos.find((x) => x.id === 'ml').log, 'item.price invalid');
  const pulada = passosDoProduto(base, { lojas: tudo, conf: { descricao_mdv_em: new Date(), descricao_nota: 'pulada: termo proibido' } });
  assert.equal(pulada.passos.find((x) => x.id === 'descricao').estado, 'erro');
  const pai = passosDoProduto({ ...base, is_parent: 1, price_cost: 0, images: '[]', image_url: null, video_url: null }, { lojas: tudo, filhos: [{ price_cost: 10, images: '["https://x/img-1.png"]', video_url: 'v' }] });
  assert.equal(pai.cor, 'verde', 'pai soma o custo, as fotos e o vídeo das variações');
});

test('kit-descricao-v1: kit de 1 produto = nota + descrição do produto; combo junta as descrições separadas por produto', () => {
  const { montarDescricaoComposta: m } = createEntradaConferencia({ pool: { query: async () => [[]] }, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} } });
  const kit = m([{ quantity: 3, name: 'Mouse Lehmox LEY-28', description: '<p>Mouse óptico.</p>' }]);
  assert.equal(kit, '<p>Kit com 3 unidades.<br>Cada unidade: Mouse Lehmox LEY-28.<br>Você recebe 3 peças iguais em um só pacote.</p>\n<p>Mouse óptico.</p>');
  const combo = m([{ quantity: 3, name: 'Película 3D iPhone 7', description: '<p>Película.</p>' }, { quantity: 1, name: 'Capa <Transparente>', description: '<p>Capa.</p>' }]);
  assert.match(combo, /^<p>Kit com:<\/p>\n<ul>\n<li>3x Película 3D iPhone 7<\/li>\n<li>1x Capa &lt;Transparente&gt;<\/li>\n<\/ul>/);
  assert.match(combo, /<h2>3x Película 3D iPhone 7<\/h2>\n<p>Película.<\/p>\n<h2>1x Capa &lt;Transparente&gt;<\/h2>\n<p>Capa.<\/p>$/);
  assert.equal(m([]), null);
});

test('card-agentes-v1 + kit-fotos-v1: plataformas na fila ficam azuis com o agente; travas ficam amarelas; kit usa as fotos dos produtos', () => {
  const api = createEntradaConferencia({ pool: { query: async () => [[]] }, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} } });
  const base = { status: 'active', bling_id: '1', price_cost: 10, stock_quantity: 3, images: '["https://x/canva-1.png"]', video_url: 'v.mp4', description: 'x'.repeat(300) };
  const r = api.passosDoProduto(base, {});
  assert.equal(r.cor, 'azul');
  assert.match(r.passos.find((x) => x.id === 'ml').det, /Sabrina.*Lia/);
  assert.equal(r.passos.find((x) => x.id === 'shopee_m').estado, 'fazendo');
  const sem = api.passosDoProduto({ ...base, stock_quantity: 0 }, {});
  assert.equal(sem.passos.find((x) => x.id === 'shopee_g').estado, 'aviso');
  assert.match(sem.passos.find((x) => x.id === 'shopee_g').det, /sem estoque/);
  const semVideo = api.passosDoProduto({ ...base, video_url: '' }, {});
  assert.equal(semVideo.cor, 'amarelo');
  assert.match(semVideo.passos.find((x) => x.id === 'video').det, /Vivi precisa de 2 fotos/); // situacao-equipe-v1
  assert.equal(api.passosDoProduto(base, { lojas: { M: 1, G: 1, ML: 1 } }).cor, 'verde');
  assert.deepEqual(api.fotosDoKit([{ images: '["https://x/a.png","https://x/b.png"]' }]), ['https://x/a.png', 'https://x/b.png']);
  assert.deepEqual(api.fotosDoKit([{ images: '["a1","a2","a3","a4"]' }, { images: '["b1"]' }]), ['a1', 'a2', 'a3', 'b1']);
  assert.deepEqual(api.fotosDoKit([{ images: '["https://x/bling-1.jpg"]' }]), []);
});

test('canva-variacoes-v1: o design do pai manda as páginas de cada cor para a variação (a 1ª = principal); a página 1 fica só no pai', async () => {
  const ups = []; let corpo = null;
  const pool = { async query(sql, p = []) {
    if (/SELECT id, sku, name, images, video_url FROM products/.test(sql)) return [[{ id: 'pai', sku: 'KA-611', images: '[]', video_url: null }]];
    if (/FROM products WHERE parent_id = \? AND status = 'active'/.test(sql)) return [[{ id: 'f-azl', sku: 'KA-611AZL', cor: 'Azul' }, { id: 'f-pre', sku: 'KA-611PRE', cor: 'Preto' }, { id: 'f-x', sku: 'KA-611X', cor: null }]];
    if (/^UPDATE products SET images/.test(sql)) { ups.push(p); return [{}]; }
    if (/product_combos|kit/i.test(sql)) return [[]];
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
  const fetchFn = async (url, o = {}) => {
    if (url.endsWith('/api/vivi/midia')) { corpo = JSON.parse(o.body);
      return { ok: true, json: async () => ({ achou: true, fotos: [1, 2, 3, 4, 5].map((n) => `https://export-download.canva.com/p${n}.png`), video: null, designFoto: { titulo: 'Mouse KA-611' },
        variacoes: { porFilho: { 'KA-611AZL': [1, 2], 'KA-611PRE': [3, 4] }, jeito: 'blocos' } }) }; }
    if (url.startsWith('https://export-download.canva.com/')) return { ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer };
    if (url.includes('/upload-image')) { const n = Number(o.body.get('file').name.match(/(\d+)/)[1]); return { ok: true, json: async () => ({ url: `https://img/pai/${n}.png` }) }; }
    throw new Error(`url? ${url}`);
  };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, fetchFn });
  const r = await api.midiaCanva({ productId: 'pai', so: 'fotos' });
  assert.deepEqual(corpo.filhos, [{ sku: 'KA-611AZL', cor: 'Azul' }, { sku: 'KA-611PRE', cor: 'Preto' }, { sku: 'KA-611X', cor: '' }], 'manda as variações com a cor do cadastro');
  assert.equal(r.fotos, 5);
  assert.deepEqual(r.variacoes, { 'KA-611AZL': 2, 'KA-611PRE': 2 });
  const doFilho = (id) => ups.find((u) => u[2] === id);
  assert.deepEqual(JSON.parse(doFilho('f-azl')[0]), ['https://img/pai/2.png', 'https://img/pai/3.png']); assert.equal(doFilho('f-azl')[1], 'https://img/pai/2.png', '1ª do bloco = principal');
  assert.deepEqual(JSON.parse(doFilho('f-pre')[0]), ['https://img/pai/4.png', 'https://img/pai/5.png']);
  assert.ok(!doFilho('f-x'), 'variação sem página não é mexida');
  assert.deepEqual(JSON.parse(ups.find((u) => u[2] === 'pai')[0]).length, 5, 'o pai fica com todas');
});

test('canva-variacoes-v1: dúvida da Vivi não mexe nas variações e volta no resultado', async () => {
  const ups = [];
  const pool = { async query(sql, p = []) {
    if (/SELECT id, sku, name, images, video_url FROM products/.test(sql)) return [[{ id: 'pai', sku: 'EMJ60', images: '[]', video_url: null }]];
    if (/FROM products WHERE parent_id = \?/.test(sql)) return [[{ id: 'g', sku: 'EMJ60G', cor: 'Gato' }]];
    if (/^UPDATE products SET images/.test(sql)) { ups.push(p); return [{}]; }
    if (/product_combos|kit/i.test(sql)) return [[]];
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
  const fetchFn = async (url, o = {}) => {
    if (url.endsWith('/api/vivi/midia')) return { ok: true, json: async () => ({ achou: true, fotos: ['https://export-download.canva.com/1.png'], video: null, designFoto: { titulo: 'EMJ60' }, variacoes: { duvida: 'cor que não sei ver na foto: EMJ60G (Gato)' } }) };
    if (url.startsWith('https://export-download.canva.com/')) return { ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer };
    if (url.includes('/upload-image')) return { ok: true, json: async () => ({ url: 'https://img/1.png' }) };
    throw new Error(`url? ${url}`);
  };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, fetchFn });
  const r = await api.midiaCanva({ productId: 'pai', so: 'fotos' });
  assert.match(r.variacoesDuvida, /Gato/);
  assert.equal(ups.length, 1, 'só o pai');
});

test('canva-olhar-v1: a cor não separou (CA39: conector) → a IA da Vivi olha as fotos e cada variação fica só com as dela', async () => {
  const ups = []; let midia = null; let separar = null;
  const pool = { async query(sql, p = []) {
    if (/SELECT id, sku, name, images, video_url FROM products/.test(sql)) return [[{ id: 'pai', sku: 'CA39', images: '[]', video_url: null }]];
    if (/FROM products WHERE parent_id = \?/.test(sql)) return [[{ id: 'l', sku: 'CA39-2', cor: null, specs: '{"Conector":"Lightning","bateria":"x"}' }, { id: 'c', sku: 'CA39-3', cor: null, specs: { conector: 'Tipo-C' } }, { id: 'z', sku: 'CA39-9', cor: 'Preto', specs: { color: 'Preto', mah: 2300 } }]];
    if (/^UPDATE products SET images/.test(sql)) { ups.push(p); return [{}]; }
    if (/product_combos|kit/i.test(sql)) return [[]];
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
  const fetchFn = async (url, o = {}) => {
    if (url.endsWith('/api/vivi/midia')) { midia = JSON.parse(o.body); return { ok: true, json: async () => ({ achou: true, fotos: Array.from({ length: 20 }, (_, n) => `https://export-download.canva.com/p${n + 1}.png`), video: null, designFoto: { titulo: 'CA39' }, variacoes: { duvida: 'cor que não sei ver' } }) }; }
    if (url.endsWith('/api/vivi/separar')) { separar = JSON.parse(o.body); return { ok: true, json: async () => ({ porFilho: { 'CA39-2': [17, 18, 19], 'CA39-3': [1, 2] }, faltam: ['CA39-9'] }) }; }
    if (url.startsWith('https://export-download.canva.com/')) return { ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer };
    if (url.includes('/upload-image')) { const n = Number(o.body.get('file').name.match(/(\d+)/)[1]); return { ok: true, json: async () => ({ url: `https://img/${n}.png` }) }; }
    throw new Error(`url? ${url}`);
  };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, fetchFn });
  const r = await api.midiaCanva({ productId: 'pai', so: 'fotos' });
  assert.equal(midia.separaDepois, true, 'a Vivi não avisa o dono antes de a IA olhar');
  assert.deepEqual(separar.filhos, [{ sku: 'CA39-2', rotulo: 'conector: Lightning' }, { sku: 'CA39-3', rotulo: 'conector: Tipo-C' }, { sku: 'CA39-9', rotulo: 'cor: Preto, mah: 2300' }]);
  assert.equal(separar.fotos.length, 20, 'na dúvida sobem todas as páginas, não só 15');
  assert.deepEqual(r.variacoes, { 'CA39-2': 3, 'CA39-3': 2 }); assert.deepEqual(r.variacoesSemFoto, ['CA39-9']);
  assert.deepEqual(JSON.parse(ups.find((u) => u[2] === 'l')[0]), ['https://img/18.png', 'https://img/19.png', 'https://img/20.png']);
  assert.ok(!ups.find((u) => u[2] === 'z')); assert.equal(JSON.parse(ups.find((u) => u[2] === 'pai')[0]).length, 15);
});

test('canva-olhar-v2: a IA manda; a cor é só reserva (IA fora do ar ou variação que ela não achou)', async () => {
  const roda = async (separar) => {
    const ups = [];
    const pool = { async query(sql, p = []) {
      if (/SELECT id, sku, name, images, video_url FROM products/.test(sql)) return [[{ id: 'pai', sku: 'LE', images: '[]', video_url: null }]];
      if (/FROM products WHERE parent_id = \?/.test(sql)) return [[{ id: 'b', sku: 'BR', cor: 'Branco', specs: { color: 'Branco' } }, { id: 'p', sku: 'PRE', cor: 'Preto', specs: { color: 'Preto' } }]];
      if (/^UPDATE products SET images/.test(sql)) { ups.push(p); return [{}]; }
      if (/product_combos|kit/i.test(sql)) return [[]];
      throw new Error(`sql? ${sql.slice(0, 60)}`);
    } };
    const fetchFn = async (url, o = {}) => {
      if (url.endsWith('/api/vivi/midia')) return { ok: true, json: async () => ({ achou: true, fotos: [1, 2, 3, 4, 5].map((n) => `https://export-download.canva.com/p${n}.png`), video: null, variacoes: { duvida: 'a IA vai olhar as fotos', porCor: { BR: [1], PRE: [3] } } }) };
      if (url.endsWith('/api/vivi/separar')) { assert.equal(JSON.parse(o.body).temReserva, true); return separar(); }
      if (url.startsWith('https://export-download.canva.com/')) return { ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer };
      if (url.includes('/upload-image')) return { ok: true, json: async () => ({ url: `https://img/${o.body.get('file').name.match(/(\d+)/)[1]}.png` }) };
      throw new Error(`url? ${url}`);
    };
    const r = await createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, fetchFn }).midiaCanva({ productId: 'pai', so: 'fotos' });
    return { r, n: (id) => JSON.parse(ups.find((u) => u[2] === id)[0]).length };
  };
  const ok = await roda(() => ({ ok: true, json: async () => ({ porFilho: { BR: [1, 2], PRE: [3, 4] }, faltam: [] }) })); assert.equal(ok.n('b'), 2); assert.equal(ok.n('p'), 2);
  const fora = await roda(() => { throw new Error('fora do ar'); }); assert.equal(fora.n('b'), 1); assert.equal(fora.n('p'), 1); assert.ok(!fora.r.variacoesDuvida);
  const meia = await roda(() => ({ ok: true, json: async () => ({ porFilho: { BR: [1, 2] }, faltam: ['PRE'] }) })); assert.equal(meia.n('b'), 2); assert.equal(meia.n('p'), 1); assert.ok(!meia.r.variacoesSemFoto);
});

test('fotos-sem-mistura-v1: a vigia pega família antiga com variação sem foto, uma por rodada, e não repete por 7 dias nem com reinício', async () => {
  const fs = require('node:fs'); const arq = require('node:path').join(require('node:os').tmpdir(), `vivi-sem-foto-${process.pid}.json`);
  process.env.MDV_VIVI_SEM_FOTO = arq; let sqlFam = ''; const pedidos = [];
  const pool = { async query(sql, p = []) {
    if (/GROUP_CONCAT\(f\.sku/.test(sql)) { sqlFam = sql; return [[{ id: 'a', sku: 'LE-0239', faltam: 'LE-0239ROS' }, { id: 'b', sku: 'CA39', faltam: 'CA39-2,CA39-3' }]]; }
    if (/SELECT id, sku, name, images, video_url FROM products/.test(sql)) return [[{ id: p[0], sku: p[0], images: '[]', video_url: null }]];
    if (/FROM products WHERE parent_id = \?/.test(sql)) return [[]];
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
  const fetchFn = async (url, o = {}) => { if (url.endsWith('/api/vivi/midia')) { pedidos.push(JSON.parse(o.body).sku); return { ok: true, json: async () => ({ achou: false, fotos: [], video: null }) }; } throw new Error(`url? ${url}`); };
  const nova = () => createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, fetchFn });
  try {
    assert.equal((await nova().variacoesSemFoto())[0].sku, 'LE-0239'); assert.equal((await nova().variacoesSemFoto())[0].sku, 'CA39');
    assert.deepEqual(await nova().variacoesSemFoto(), []); assert.deepEqual(pedidos, ['a', 'b']);
    assert.match(sqlFam, /stock_quantity > 0/); assert.match(sqlFam, /JSON_LENGTH\(f\.images\), 0\) = 0/); assert.doesNotMatch(sqlFam, /INTERVAL 3 DAY/);
    const src = fs.readFileSync(require.resolve('../services/entradaConferenciaServer.cjs'), 'utf8');
    assert.match(src, /await variacoesSemFoto\(\)\) feitos\.push/, 'a vigia chama');
  } finally { fs.rmSync(arq, { force: true }); delete process.env.MDV_VIVI_SEM_FOTO; }
});

test('canva-variacoes-v1: a vigia confere de hora em hora os produtos novos sem fotos do Canva', () => {
  const fs = require('node:fs'); const src = fs.readFileSync(require.resolve('../services/entradaConferenciaServer.cjs'), 'utf8');
  assert.match(src, /INTERVAL 3 DAY/); assert.match(src, /55 \* 60 \* 1000/); assert.match(src, /feitosNovos >= 5/);
  assert.match(src, /if \(m\.fotos\) tentouNovo\.set\(n\.id, Date\.now\(\) \+ 3 \* 24 \* 60 \* 60 \* 1000\)/, 'achou o design: não reexporta toda hora');
});

test('canva-variacoes-v1: página de variação depois da 15ª também sobe; o pai fica só com as 15 primeiras', async () => {
  const ups = [];
  const pool = { async query(sql, p = []) {
    if (/SELECT id, sku, name, images, video_url FROM products/.test(sql)) return [[{ id: 'pai', sku: 'KA-611', images: '[]', video_url: null }]];
    if (/FROM products WHERE parent_id = \? AND status = 'active'/.test(sql)) return [[{ id: 'f-cnz', sku: 'KA-611CNZ', cor: 'Cinza' }]];
    if (/^UPDATE products SET images/.test(sql)) { ups.push(p); return [{}]; }
    if (/product_combos|kit/i.test(sql)) return [[]];
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
  const fetchFn = async (url, o = {}) => {
    if (url.endsWith('/api/vivi/midia')) return { ok: true, json: async () => ({ achou: true, fotos: Array.from({ length: 17 }, (_, n) => `https://export-download.canva.com/p${n + 1}.png`), video: null,
      variacoes: { porFilho: { 'KA-611CNZ': [13, 14, 15, 16] } } }) };
    if (url.startsWith('https://export-download.canva.com/')) return { ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer };
    if (url.includes('/upload-image')) { const n = Number(o.body.get('file').name.match(/(\d+)/)[1]); return { ok: true, json: async () => ({ url: `https://img/${n}.png` }) }; }
    throw new Error(`url? ${url}`);
  };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, fetchFn });
  const r = await api.midiaCanva({ productId: 'pai', so: 'fotos' });
  assert.equal(r.fotos, 15, 'o pai continua com no máximo 15');
  assert.deepEqual(JSON.parse(ups.find((u) => u[2] === 'f-cnz')[0]), ['https://img/14.png', 'https://img/15.png', 'https://img/16.png', 'https://img/17.png']);
});

// card-canva-v1 (dono 21/12/2026: "colocar um botão para atualizar fotos e video no canva nos cards dos produtos")
function mundoCard({ designs, produtos }) {
  const ups = []; const pedidos = [];
  const pool = { async query(sql, p = []) {
    const pr = produtos[p[p.length - 1]];
    if (/^SELECT id, sku, parent_id FROM products/.test(sql)) return [pr ? [{ id: p[0], ...pr }] : []];
    if (/^SELECT id, sku, name, images, video_url FROM products/.test(sql)) return [pr ? [{ id: p[0], ...pr }] : []];
    if (/^SELECT images, video_url FROM products/.test(sql)) return [[pr]];
    if (/WHERE parent_id = \? AND status = 'active'/.test(sql)) return [[]];
    if (/^UPDATE products SET images/.test(sql)) { ups.push(['fotos', p[2]]); pr.images = p[0]; return [{}]; }
    if (/^UPDATE products SET video_url/.test(sql)) { ups.push(['video', p[1]]); pr.video_url = p[0]; return [{}]; }
    return [[]];
  } };
  const fetchFn = async (url, o = {}) => {
    if (url.endsWith('/api/vivi/midia')) { const { sku } = JSON.parse(o.body); pedidos.push(sku); return { ok: true, json: async () => designs[sku] || { achou: false, fotos: [], video: null, designFoto: null, designVideo: null } }; }
    if (url.startsWith('https://export-download.canva.com/')) return { ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer };
    if (url.includes('/upload-image')) return { ok: true, json: async () => ({ url: 'https://img/novo.png' }) };
    if (url.includes('/synology/upload')) return { ok: true, json: async () => ({ url: `https://videos.mercadodovale.com.br/${o.body.get('file').name}` }) };
    throw new Error(`url? ${url}`);
  };
  const api = createEntradaConferencia({ pool, bling: { get() {}, put() {} }, manualCost: {}, logger: { error() {} }, fetchFn });
  const esperar = async (id) => { for (let i = 0; i < 200; i++) { const s = api.situacaoCanva({ productId: id }); if (s.estado !== 'rodando') return s; await new Promise((r) => setTimeout(r, 5)); } throw new Error('não terminou'); };
  return { api, ups, pedidos, esperar };
}
const DESIGN = { achou: true, fotos: ['https://export-download.canva.com/1.png'], video: 'https://export-download.canva.com/v.mp4', designFoto: { titulo: 'Mouse X' }, designVideo: { titulo: 'Vídeo Mouse X' } };

test('card-canva-v1: o botão troca as fotos E o vídeo que já existia; a vigia continua sem trocar o link do vídeo', async () => {
  const produtos = { p1: { sku: 'X1', parent_id: null, images: '["https://img/velho.png"]', video_url: 'https://videos.mercadodovale.com.br/ANTIGO.mp4' } };
  const w = mundoCard({ designs: { X1: DESIGN }, produtos });
  assert.deepEqual(await w.api.atualizarCanva({ productId: 'p1' }), { estado: 'rodando' }, 'responde na hora');
  assert.deepEqual(await w.api.atualizarCanva({ productId: 'p1' }), { estado: 'rodando' }, 'segundo toque não abre outro');
  const s = await w.esperar('p1');
  assert.equal(s.estado, 'pronto'); assert.equal(w.pedidos.length, 1);
  assert.deepEqual(s.resultado.images, ['https://img/novo.png']); assert.equal(s.resultado.videoAtual, 'https://videos.mercadodovale.com.br/X1.mp4');
  produtos.p1.video_url = 'https://videos.mercadodovale.com.br/ANTIGO.mp4';
  await w.api.midiaCanva({ productId: 'p1' });
  assert.equal(produtos.p1.video_url, 'https://videos.mercadodovale.com.br/ANTIGO.mp4');
});

test('card-canva-v1: sem design no Canva nada muda; variação sem design próprio usa o do pai; erro volta com o motivo', async () => {
  const velho = () => ({ images: '["https://img/velho.png"]', video_url: null });
  const produtos = { p1: { sku: 'Y1', parent_id: null, ...velho() }, pai: { sku: 'Z1', parent_id: null, ...velho() }, f: { sku: 'Z1AZL', parent_id: 'pai', ...velho() }, e: { sku: 'E1', parent_id: null, ...velho() } };
  const w = mundoCard({ designs: { Z1: DESIGN, E1: { ...DESIGN, fotos: ['https://fora.example/x.png'] } }, produtos });
  await w.api.atualizarCanva({ productId: 'p1' });
  const a = await w.esperar('p1'); assert.equal(a.resultado.design, null); assert.equal(w.ups.length, 0); assert.deepEqual(a.resultado.images, ['https://img/velho.png']);
  await w.api.atualizarCanva({ productId: 'f' });
  const b = await w.esperar('f'); assert.equal(b.resultado.doPai, true); assert.deepEqual(w.ups.map((u) => u[1]), ['pai', 'pai']);
  await w.api.atualizarCanva({ productId: 'e' });
  const c = await w.esperar('e'); assert.equal(c.estado, 'erro'); assert.match(c.erro, /fora do Canva/);
  assert.equal(w.api.situacaoCanva({ productId: 'nunca' }).estado, 'nenhum');
  await assert.rejects(() => w.api.atualizarCanva({ productId: 'sumiu' }), /não encontrado/);
});

// cores-novas-v1 (30/12/2026, capa CSRC855G): o pai já está no MdV e o Bling ganhou cores novas.
test('cores-novas-v1: buscar o pai (ou o EAN da cor) traz só as cores que faltam; concluir confere só elas e não regrava o pai nem as antigas', async () => {
  const produto = { id: 900, codigo: 'CAPA', nome: 'Capa X', formato: 'V', situacao: 'A', preco: 14.9, variacoes: [
    { id: 901, codigo: 'CAPAPRE', nome: 'Capa X Cor:Preto' }, { id: 902, codigo: 'CAPAROX', nome: 'Capa X Cor:Roxo', gtin: '7891234567895', pesoBruto: 0.035 }] };
  const mdv = [{ id: 'p', sku: 'CAPA', name: 'Capa X', is_parent: 1, bling_id: '900', ean: '' }, { id: 'a', sku: 'CAPAPRE', bling_id: '901', ean: '' }];
  const { api, puts } = montar({ produto, mdv, saldo: 1 });
  const r = await api.buscar({ codigo: 'CAPA' });
  assert.equal(r.existe, 'bling'); assert.equal(r.produto.familiaNoMdv, true); assert.equal(r.produto.coresNoMdv, 1);
  assert.deepEqual(r.produto.variacoes.map((v) => v.sku), ['CAPAROX']);
  const c = await api.concluir({ blingId: 900, variacoes: [{ blingId: 902, precoSiteCents: 443, precoVendaCents: 1490, pesoKg: 0.035, ean: '7891234567895' }] });
  assert.deepEqual(c.variacoes, [{ sku: 'CAPAROX', custoCents: 487 }]); assert.equal(c.familiaNoMdv, true);
  assert.deepEqual(puts.map((x) => x.path), ['produtos/902'], 'só a cor nova vai ao Bling');
  mdv.push({ id: 'b', sku: 'CAPAROX', bling_id: '902', ean: '' });
  assert.equal((await api.buscar({ codigo: 'CAPA' })).existe, 'mdv', 'família completa: volta a tela de sempre');
});
