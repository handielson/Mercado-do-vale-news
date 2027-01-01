// agent-shopee-v1: rotas da equipe de anúncios para a Shopee (taxa, regras do rascunho, atributos, modelo e publicação).
const test = require('node:test');
const assert = require('node:assert/strict');
const { taxaShopee, problemasRascunho, atributosDaArvore, montarAtributos, modeloDoProduto, createAgentShopee } = require('../services/agentShopeeDraft.cjs');

test('taxa da Shopee CNPJ por faixa (01/10/2026)', () => {
  assert.deepEqual([taxaShopee(50).comissao, taxaShopee(50).taxaFixa, taxaShopee(50).liquido], [10, 4.5, 35.5]);
  assert.equal(taxaShopee(8).taxaFixa, 4); // abaixo de R$ 9: metade do preço
  assert.deepEqual([taxaShopee(80).comissao, taxaShopee(80).taxaFixa], [11.2, 16]);
  assert.equal(taxaShopee(150).taxaFixa, 20);
  assert.equal(taxaShopee(250).taxaFixa, 26);
});

test('rascunho: título, descrição sem HTML e sem link, preço, categoria, foto e peso', () => {
  const ok = { titulo: 'Capa de Silicone compatível com Redmi Note 13', descricao: 'Capa de silicone macia, protege contra quedas e riscos.', preco: 30, categoriaId: 100490, fotos: ['https://x/a.png'], pesoKg: 0.1 };
  assert.deepEqual(problemasRascunho(ok), []);
  const ruim = problemasRascunho({ ...ok, titulo: 'Capa Original', descricao: '<p>veja www.site.com</p>', fotos: [], pesoKg: 0 });
  assert.deepEqual(ruim.map((x) => x.campo).sort(), ['descricao', 'descricao', 'descricao', 'fotos', 'pesoKg', 'titulo'].sort());
});

const arvore = { response: { list: [{ category_id: 1, attribute_tree: [
  { attribute_id: 10, mandatory: true, name: 'Connection Type', attribute_info: { input_type: 1 }, attribute_value_list: [
    { value_id: 1, name: 'Wired', multi_lang: [{ language: 'pt-BR', value: 'Com fio' }] },
    { value_id: 2, name: 'Wireless', child_attribute_list: [{ attribute_id: 11, mandatory: true, name: 'Registration ID', attribute_info: { input_type: 3 } }] }] },
  { attribute_id: 20, mandatory: false, name: 'Warranty Duration', attribute_info: { input_type: 1 }, attribute_value_list: [{ value_id: 799, name: '3 Months', multi_lang: [{ language: 'pt-BR', value: '3 Meses' }] }] },
  { attribute_id: 30, mandatory: true, name: 'Material', attribute_info: { input_type: 2 }, attribute_value_list: [{ value_id: 5503, name: 'Silicon' }] },
] }] } };

test('atributos: opção pelo nome em inglês ou português, texto livre quando a entrada aceita, filho só com a opção do pai', () => {
  const a = atributosDaArvore(arvore);
  assert.equal(a.length, 4);
  const r = montarAtributos(a, { 10: 'Com fio', 30: 'TPU' }, { 20: '3 Months' });
  assert.deepEqual(r.lista, [{ attribute_id: 10, attribute_value_list: [{ value_id: 1 }] }, { attribute_id: 20, attribute_value_list: [{ value_id: 799 }] },
    { attribute_id: 30, attribute_value_list: [{ value_id: 0, original_value_name: 'TPU' }] }]);
  assert.deepEqual(r.faltando, []);
  const s = montarAtributos(a, { 10: 'Wireless', 30: 'Silicon' }, {});
  assert.deepEqual(s.faltando, ['Registration ID']);
});

test('modelo de anúncio: universal por baixo, o específico por cima; {sku} preenchido', () => {
  const modelos = [
    { name: 'Defaults universais', priority: 10000, active: 1, rules: '{}', attribute_defaults: '{"100121":"3 meses","101639":"{sku}"}', dangerous_terms: '[]' },
    { name: 'Capa de celular', priority: 100, active: 1, rules: '{"nameIncludes":["capa"]}', attribute_defaults: '{"100121":"3 Months","100134":"TPU"}', dangerous_terms: '[{"term":"Original","active":true}]' },
  ];
  const m = modeloDoProduto(modelos, { nome: 'Capa de Silicone Redmi', sku: 'CC1' });
  assert.equal(m.nome, 'Capa de celular');
  assert.deepEqual(m.padroes, { 100121: '3 Months', 101639: 'CC1', 100134: 'TPU' });
  assert.equal(modeloDoProduto(modelos, { nome: 'Cabo USB', sku: 'X' }).padroes['100121'], '3 meses');
});

test('publicar: exige aprovação, preço >= loja, publica só nas contas que faltam e liga o anúncio', async () => {
  const sqls = [];
  const produto = { id: 'p1', sku: 'S1', name: 'Cabo USB Tipo C 1m', ean: '', price_retail: 3000, price_cost: 1000, stock_quantity: 5, status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 0,
    combo_filhos: 0, combo_escolha: 0, combo_estoque: null, category_id: 'c1', parent_id: null, images: '["https://x/a.png"]', specs: '{}', weight_kg: 0.05, dimensions: null, company_id: 'co', brand_name: 'Hoco' };
  const pool = { query: async (sql, params) => {
    sqls.push(sql.replace(/\s+/g, ' ').slice(0, 40));
    if (/FROM products p WHERE p.id/.test(sql)) return [[produto]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Cabos', parent_id: null }]];
    if (/FROM units/.test(sql)) return [[]];
    if (/SELECT product_id, connection_id FROM shopee_products/.test(sql)) return [[{ product_id: 'p1', connection_id: 'primary' }]];
    if (/shopee_shop_connections/.test(sql)) return [[{ id: 'g1', nome: 'Gláucia' }]];
    return [[]];
  } };
  const chamadas = [];
  const shopee = async (conta, metodo, path, corpo) => {
    chamadas.push([conta, path]);
    if (/get_attribute_tree/.test(path)) return arvore;
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 90006, enabled: true }, { logistics_channel_id: 90022, enabled: false }] } };
    if (/add_item/.test(path)) { assert.equal(corpo.original_price, 35.9); assert.deepEqual(corpo.logistic_info, [{ logistic_id: 90006, enabled: true }]); return { response: { item_id: 777 } }; }
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img1'], resync: async () => null, fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const corpo = { productId: 'p1', titulo: 'Cabo USB Tipo C 1 metro carregamento rápido', descricao: 'Cabo USB tipo C de 1 metro para carregar e transferir dados.', preco: 35.9, categoriaId: 1, atributos: { 10: 'Wired', 30: 'PVC' } };
  await assert.rejects(() => ag.publicar(corpo), /aprovação/);
  await assert.rejects(() => ag.publicar({ ...corpo, preco: 5, aprovacao: { por: 'dono', em: '2026-12-09' } }), /não cobre o custo/); // shopee-abaixo-loja-v1: abaixo da loja pode, fora da conta do custo não
  const r = await ag.publicar({ ...corpo, aprovacao: { por: 'dono', em: '2026-12-09', proposta: '#1' } });
  assert.deepEqual(r.publicados.map((x) => [x.conta, x.itemId]), [['g1', 777]]);
  assert.deepEqual(r.pulados, [{ conta: 'primary', motivo: 'já tem anúncio nessa conta' }]);
  assert.ok(sqls.some((s) => /INSERT INTO shopee_products/.test(s)));
});

test('shopee-attr-unit-v1: atributo com unidade manda número e value_unit separados', () => {
  const { valorDoAtributo, atributosDaArvore } = require('../services/agentShopeeDraft.cjs');
  const arv = atributosDaArvore({ response: { list: [{ attribute_tree: [
    { attribute_id: 101029, name: 'indication', attribute_info: { input_type: 3, format_type: 2, input_validation_type: 3, attribute_unit_list: ['ML', 'Piece', 'Pack'] } },
    { attribute_id: 100999, name: 'Quantity', attribute_info: { input_type: 3, format_type: 1, input_validation_type: 1 } },
    { attribute_id: 101639, name: 'Model', attribute_info: { input_type: 5, format_type: 1, input_validation_type: 2 } },
  ] }] } });
  const [ind, qtd, mod] = arv;
  assert.deepEqual(valorDoAtributo(ind, '1 Piece').attribute_value_list[0], { value_id: 0, original_value_name: '1', value_unit: 'Piece' });
  assert.deepEqual(valorDoAtributo(ind, '2').attribute_value_list[0], { value_id: 0, original_value_name: '2', value_unit: 'Piece' });
  assert.equal(valorDoAtributo(ind, 'muitos'), null);
  assert.equal(valorDoAtributo(qtd, '1 unidade').attribute_value_list[0].original_value_name, '1');
  assert.equal(valorDoAtributo(mod, 'Cx-Transp-Cel').attribute_value_list[0].original_value_name, 'Cx-Transp-Cel');
});

test('shopee-video-v1: candidatos do vídeo e publicar com vídeo (falha no vídeo publica sem)', async () => {
  const { videosCandidatos } = require('../services/agentShopeeDraft.cjs');
  assert.deepEqual(videosCandidatos({ sku: 'Cx Transp', video_url: 'https://videos.mercadodovale.com.br/a.mp4', marketing_video_url: 'https://evil.com/x.mp4' }),
    ['https://videos.mercadodovale.com.br/a.mp4', 'https://videos.mercadodovale.com.br/CxTransp.mp4']);
  process.env.SYNC_SECRET = process.env.SYNC_SECRET || 'teste';
  const produto = { id: 'p1', sku: 'S1', name: 'Cabo USB Tipo C 1m', ean: '', price_retail: 3000, price_cost: 1000, stock_quantity: 5, status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 0,
    combo_filhos: 0, combo_escolha: 0, combo_estoque: null, category_id: 'c1', parent_id: null, images: '["https://x/a.png"]', specs: '{}', weight_kg: 0.05, dimensions: null, company_id: 'co', brand_name: 'Hoco', video_url: 'https://videos.mercadodovale.com.br/S1.mp4' };
  const pool = { query: async (sql) => {
    if (/FROM products p WHERE p.id/.test(sql)) return [[produto]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Cabos', parent_id: null }]];
    if (/shopee_shop_connections/.test(sql)) return [[{ id: 'g1', nome: 'Gláucia' }]];
    return [[]];
  } };
  const adds = [];
  const shopee = async (conta, metodo, path, corpo) => {
    if (/get_attribute_tree/.test(path)) return { response: { list: [{ attribute_tree: [] }] } };
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 90006, enabled: true }] } };
    if (/add_item/.test(path)) { adds.push([conta, corpo.video_upload_id]); return { response: { item_id: conta === 'primary' ? 1 : 2 } }; }
    return {};
  };
  const fetchImpl = async () => ({ ok: true, headers: new Map([['content-type', 'video/mp4'], ['content-length', '2214173']]) });
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img1'], fetchImpl });
  const injetados = [];
  ag.register({ get() {}, post() {}, inject: async (o) => { injetados.push(o.url); return /connection_id=g1/.test(o.url)
    ? { statusCode: 200, body: JSON.stringify({ error: 'error_param', message: 'video duration too long' }) }
    : { statusCode: 200, body: JSON.stringify({ error: '', response: { video_upload_id: 'vid9' } }) }; } }, { authorize: () => true });
  const r = await ag.publicar({ productId: 'p1', titulo: 'Cabo USB Tipo C 1 metro carregamento rápido', descricao: 'Cabo USB tipo C de 1 metro para carregar e transferir dados.', preco: 35.9, categoriaId: 1,
    aprovacao: { por: 'dono', em: '2026-12-09', proposta: '#1' } });
  assert.equal(r.video, 'https://videos.mercadodovale.com.br/S1.mp4');
  assert.deepEqual(adds, [['primary', ['vid9']], ['g1', undefined]]);
  assert.equal(r.publicados.length, 2);
  assert.match(r.semVideo[0].motivo, /duration/);
});

test('shopee-sem-gtin-v1: sem EAN válido o anúncio sai com SEM GTIN; erro de GTIN obrigatório é reconhecido', async () => {
  const { ehFaltaGtin } = require('../services/agentShopeeDraft.cjs');
  assert.equal(ehFaltaGtin('The GTIN code is mandatory, please check and upload again.'), true);
  assert.equal(ehFaltaGtin('Your attribute info is invalid'), false);
  const produto = { id: 'p1', sku: 'S1', name: 'Cabo', ean: '', price_retail: 3000, price_cost: 1000, stock_quantity: 5, status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 0,
    combo_filhos: 0, combo_escolha: 0, combo_estoque: null, category_id: 'c1', parent_id: null, images: '["https://x/a.png"]', specs: '{}', weight_kg: 0.05, dimensions: null, company_id: 'co', brand_name: 'Hoco' };
  const pool = { query: async (sql) => (/FROM products p WHERE p.id/.test(sql) ? [[produto]] : /FROM categories/.test(sql) ? [[{ id: 'c1', name: 'Cabos', parent_id: null }]] : [[]]) };
  let gtin;
  const shopee = async (conta, metodo, path, corpo) => {
    if (/get_attribute_tree/.test(path)) return { response: { list: [{ attribute_tree: [] }] } };
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 90006, enabled: true }] } };
    if (/add_item/.test(path)) { gtin = corpo.gtin_code; return { response: { item_id: 1 } }; }
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img1'], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  await ag.publicar({ productId: 'p1', titulo: 'Cabo USB Tipo C 1 metro carregamento rápido', descricao: 'Cabo USB tipo C de 1 metro para carregar e transferir dados.', preco: 35.9, categoriaId: 1, contas: ['primary'],
    aprovacao: { por: 'dono', em: '2026-12-09', proposta: '#1' } });
  assert.equal(gtin, 'SEM GTIN');
});

test('shopee-kit-v1: kit nativo só na conta com todas as peças; peça principal = a mais cara; quantidade de cada peça', async () => {
  const produto = { id: 'k1', sku: 'KIT-1', name: 'Kit Capa + Película', ean: '', price_retail: 4990, price_cost: 1500, stock_quantity: 0, status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 1,
    combo_filhos: 2, combo_escolha: 0, combo_estoque: 7, category_id: 'c1', parent_id: null, images: '["https://x/a.png"]', specs: '{}', weight_kg: 0.1, dimensions: null, company_id: 'co', brand_name: '' };
  const pool = { query: async (sql, params) => {
    if (/FROM products p WHERE p.id/.test(sql)) return [[produto]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    if (/FROM product_combos pc JOIN/.test(sql)) return [[{ id: 'cap', qtd: 1, tipo: 'fixed', sku: 'CAP', name: 'Capa', price_retail: 3990 }, { id: 'pel', qtd: 3, tipo: 'fixed', sku: 'PEL', name: 'Película', price_retail: 990 }]];
    if (/SELECT shopee_item_id, shopee_model_id FROM shopee_products WHERE product_id = \? AND connection_id = \?/.test(sql)) {
      const [pid, conta] = params; if (conta === 'g1' && pid === 'pel') return [[]];
      return [[{ shopee_item_id: pid === 'cap' ? 11 : 22, shopee_model_id: pid === 'cap' ? 111 : null }]];
    }
    if (/shopee_shop_connections/.test(sql)) return [[{ id: 'g1', nome: 'Gláucia' }]];
    return [[]];
  } };
  let kit;
  const shopee = async (conta, metodo, path, corpo) => {
    if (/get_model_list/.test(path)) return { response: { model: [{ model_id: 222 }] } };
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 90006, enabled: true }] } };
    if (/add_kit_item/.test(path)) { kit = corpo; return { response: { item_id: 999 } }; }
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img1'], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const r = await ag.publicarKit({ productId: 'k1', titulo: 'Kit Capa e Película Compatível com Redmi Note 13', descricao: 'Kit com capa de silicone e três películas para Redmi Note 13.', preco: 49.9,
    aprovacao: { por: 'dono', em: '2026-12-09', proposta: '#1' } });
  assert.deepEqual(r.publicados.map((x) => [x.conta, x.itemId]), [['primary', 999]]);
  assert.match(r.pulados[0].motivo, /PEL/);
  assert.deepEqual(kit.item_setting.model_list[0].component_list, [{ component_item_id: 11, component_model_id: 111, quantity: 1, main_component: true }, { component_item_id: 22, component_model_id: 222, quantity: 3, main_component: false }]);
});

test('shopee-kit-v1: duas publicações do mesmo kit ao mesmo tempo criam um só', async () => {
  const produto = { id: 'k1', sku: 'KIT-1', name: 'Kit Capa + Película', ean: '', price_retail: 4990, price_cost: 1500, stock_quantity: 0, status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 1,
    combo_filhos: 2, combo_escolha: 0, combo_estoque: 7, category_id: 'c1', parent_id: null, images: '["https://x/a.png"]', specs: '{}', weight_kg: 0.1, dimensions: null, company_id: 'co', brand_name: '' };
  const pool = { query: async (sql, params) => {
    if (/FROM products p WHERE p.id/.test(sql)) return [[produto]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    if (/FROM product_combos pc JOIN/.test(sql)) return [[{ id: 'cap', qtd: 1, tipo: 'fixed', sku: 'CAP', name: 'Capa', price_retail: 3990 }]];
    if (/SELECT shopee_item_id, shopee_model_id FROM shopee_products WHERE product_id = \? AND connection_id = \?/.test(sql)) return [[{ shopee_item_id: 11, shopee_model_id: 111 }]];
    return [[]];
  } };
  let criados = 0;
  const shopee = async (conta, metodo, path) => {
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 90006, enabled: true }] } };
    if (/add_kit_item/.test(path)) { criados++; await new Promise((r) => setTimeout(r, 30)); return { response: { item_id: 900 + criados } }; }
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img1'], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const corpo = { productId: 'k1', titulo: 'Kit Capa e Película Compatível com Redmi Note 13', descricao: 'Kit com capa de silicone e três películas para Redmi Note 13.', preco: 49.9, contas: ['primary'], aprovacao: { por: 'dono', em: '2026-12-09', proposta: '#1' } };
  const [a, b] = await Promise.all([ag.publicarKit(corpo), ag.publicarKit(corpo)]);
  assert.equal(criados, 1);
  assert.equal(a.publicados.length + b.publicados.length, 1);
});

test('shopee-kit-sku-v1: antes de criar, busca o SKU na Shopee; achou vivo = não cria e grava o vínculo; a busca falhou = não cria', async () => {
  const produto = { id: 'k1', sku: 'KIT-1', name: 'Kit Capa', ean: '', price_retail: 4990, price_cost: 1500, stock_quantity: 0, status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 1,
    combo_filhos: 1, combo_escolha: 0, combo_estoque: 7, category_id: 'c1', parent_id: null, images: '["https://x/a.png"]', specs: '{}', weight_kg: 0.1, dimensions: null, company_id: 'co', brand_name: '' };
  const gravados = [];
  const pool = { query: async (sql, params) => {
    if (/FROM products p WHERE p.id/.test(sql)) return [[produto]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    if (/FROM product_combos pc JOIN/.test(sql)) return [[{ id: 'cap', qtd: 3, tipo: 'fixed', sku: 'CAP', name: 'Capa', price_retail: 1500 }]];
    if (/SELECT shopee_item_id, shopee_model_id FROM shopee_products WHERE product_id = \? AND connection_id = \?/.test(sql)) return [[{ shopee_item_id: 11, shopee_model_id: null }]];
    if (/^\s*INSERT INTO shopee_products/.test(sql)) { gravados.push(params); return [{}]; }
    return [[]];
  } };
  let modo = 'vivo'; let criados = 0;
  const shopee = async (conta, metodo, path) => {
    if (/search_item/.test(path)) return modo === 'falha' ? { error: 'error_server', message: 'fora do ar' } : { response: { item_id_list: modo === 'vivo' ? [555] : [] } };
    if (/get_item_base_info/.test(path)) return { response: { item_list: [{ item_id: 555, item_status: 'NORMAL', item_sku: 'KIT-1' }] } };
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 90006, enabled: true }] } };
    if (/add_kit_item/.test(path)) { criados++; return { response: { item_id: 999 } }; }
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img1'], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const corpo = { productId: 'k1', titulo: 'Kit 3 Capas de Silicone Compatível com Redmi Note 13', descricao: 'Kit com três capas de silicone para Redmi Note 13.', preco: 49.9, contas: ['primary'], aprovacao: { por: 'dono', em: '2026-12-12', proposta: '#1' } };
  const a = await ag.publicarKit(corpo);
  assert.equal(criados, 0); assert.equal(a.publicados.length, 0);
  assert.match(a.pulados[0].motivo, /achado na busca/); assert.equal(gravados.length, 1); assert.equal(gravados[0][4], 555);
  modo = 'falha';
  const b = await ag.publicarKit(corpo);
  assert.equal(criados, 0); assert.match(b.pulados[0].motivo, /não consegui conferir/);
  modo = 'nada';
  const c = await ag.publicarKit(corpo);
  assert.equal(criados, 1); assert.equal(c.publicados.length, 1);
});

test('shopee-familia-variacao-v1: as cores da família viram 1 anúncio comum com a variação Cor (categoria e atributos da capa); cor já anunciada trava', async () => {
  const filho = (id, sku, cor) => ({ id, sku, name: `Kit 3 Películas + Capa Cor:${cor}`, ean: '', price_retail: 5490, price_cost: 1500, stock_quantity: 0, status: 'active', is_parent: 0, is_virtual: 0,
    is_gift: 0, is_combo: 1, combo_filhos: 2, combo_escolha: 0, combo_estoque: id === 'f1' ? 4 : 2, category_id: 'c1', parent_id: 'pai', images: `["https://x/${id}.png"]`, specs: JSON.stringify({ color: cor }),
    weight_kg: 0.1, dimensions: null, company_id: 'co', brand_name: '', description: '<p>Kit com 3 películas 3D e 1 capa de silicone macia para proteger o aparelho.</p>' });
  const filhos = { f1: filho('f1', 'K-PRE', 'Preto'), f2: filho('f2', 'K-ROS', 'Rosa') };
  let jaTem = false;
  const gravados = [];
  const pool = { query: async (sql, params) => {
    if (/SELECT id, sku, name, is_parent FROM products WHERE id = \?/.test(sql)) return [[{ id: 'pai', sku: 'K-PAI', name: 'Kit 3 Películas + Capa de silicone', is_parent: 1 }]];
    if (/WHERE parent_id = \? AND status = 'active'/.test(sql)) return [[{ id: 'f1' }, { id: 'f2' }]];
    if (/FROM products p WHERE p.id/.test(sql)) return [[filhos[params[0]]]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    if (/FROM product_combos pc JOIN/.test(sql)) return [[{ id: `cap-${params[0]}`, qtd: 1, tipo: 'fixed', sku: 'CAP', name: 'Capa', price_retail: 990 }, { id: 'pel', qtd: 3, tipo: 'fixed', sku: 'PEL', name: 'Película', price_retail: 1490 }]];
    if (/SELECT connection_id, shopee_item_id FROM shopee_products WHERE product_id = \?/.test(sql)) return [params[0] === 'cap-f1' ? [{ connection_id: 'primary', shopee_item_id: 11 }] : []];
    if (/SELECT DISTINCT p.sku(, s.shopee_item_id, s.product_id)? FROM shopee_products s JOIN products p/.test(sql)) return [jaTem ? [{ sku: 'K-PRE', shopee_item_id: 999, product_id: 'f1' }] : []];
    if (/INSERT INTO shopee_products/.test(sql)) { gravados.push(params); return [{}]; }
    return [[]];
  } };
  let item, tier; const chamadas = [];
  const shopee = async (conta, metodo, path, corpo) => {
    chamadas.push(path);
    if (/get_item_base_info/.test(path)) return { response: { item_list: [{ item_id: 11, category_id: 100490, brand: { brand_id: 0, original_brand_name: 'NoBrand' }, attribute_list: [{ attribute_id: 100408, attribute_value_list: [{ value_id: 2498 }] }] }] } };
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 90006, enabled: true }] } };
    if (/add_item/.test(path)) { item = corpo; return { response: { item_id: 777 } }; }
    if (/init_tier_variation/.test(path)) { tier = corpo; return { response: {} }; }
    if (/get_model_list/.test(path)) return { response: { model: [{ model_id: 71, model_sku: 'K-PRE' }, { model_id: 72, model_sku: 'K-ROS' }] } };
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img1'], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const ap = { por: 'dono', em: '2026-12-10', proposta: 'chat' };
  const r = await ag.publicarKitFamilia({ parentId: 'pai', contas: ['primary'], aprovacao: ap });
  assert.deepEqual(r.publicados.map((x) => [x.conta, x.itemId, x.cores.join(',')]), [['primary', 777, 'Preto,Rosa']]);
  assert.equal(item.category_id, 100490); assert.deepEqual(item.attribute_list, [{ attribute_id: 100408, attribute_value_list: [{ value_id: 2498 }] }]);
  assert.equal(item.gtin_code, 'SEM GTIN'); assert.equal(chamadas.some((x) => /add_kit_item/.test(x)), false);
  assert.deepEqual(tier.tier_variation, [{ name: 'Cor', option_list: [{ option: 'Preto', image: { image_id: 'img1' } }, { option: 'Rosa', image: { image_id: 'img1' } }] }], 'cor com a foto dela');
  assert.deepEqual(tier.model.map((m) => [m.tier_index[0], m.model_sku, m.seller_stock[0].stock]), [[0, 'K-PRE', 4], [1, 'K-ROS', 2]]);
  assert.deepEqual(gravados.map((p) => [p[3], p[4], p[5]]), [['f1', 777, 71], ['f2', 777, 72]]);
  assert.deepEqual(tier.model.map((m) => m.original_price), [54.9, 54.9]);
  const r3 = await ag.publicarKitFamilia({ parentId: 'pai', contas: ['primary'], aprovacao: ap, precoShopee: 59.9 });
  assert.deepEqual(tier.model.map((m) => m.original_price), [59.9, 59.9]); assert.equal(r3.publicados.length, 1);
  await assert.rejects(ag.publicarKitFamilia({ parentId: 'pai', contas: ['primary'], aprovacao: ap, precoShopee: 10 })); // shopee-abaixo-loja-v1: abaixo da loja pode; sem cobrir o custo, nenhuma cor vai
  jaTem = true; item = null;
  const r2 = await ag.publicarKitFamilia({ parentId: 'pai', contas: ['primary'], aprovacao: ap });
  assert.equal(item, null); assert.match(r2.pulados[0].motivo, /K-PRE.*não duplicar/);
});

test('shopee-familia-variacao-v1: a Shopee recusa as variações → o item novo é apagado (não fica anúncio solto)', async () => {
  const row = { id: 'f1', sku: 'K-PRE', name: 'Kit Cor:Preto', ean: '', price_retail: 5490, price_cost: 1500, stock_quantity: 0, status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 1,
    combo_filhos: 2, combo_escolha: 0, combo_estoque: 3, category_id: 'c1', parent_id: 'pai', images: '["https://x/a.png"]', specs: '{"color":"Preto"}', weight_kg: 0.1, dimensions: null, company_id: 'co', brand_name: '', description: 'Kit com películas e capa de silicone para o celular.' };
  const pool = { query: async (sql, params) => {
    if (/SELECT id, sku, name, is_parent FROM products WHERE id = \?/.test(sql)) return [[{ id: 'pai', sku: 'K-PAI', name: 'Kit Películas + Capa', is_parent: 1 }]];
    if (/WHERE parent_id = \? AND status = 'active'/.test(sql)) return [[{ id: 'f1' }]];
    if (/FROM products p WHERE p.id/.test(sql)) return [[row]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    if (/FROM product_combos pc JOIN/.test(sql)) return [[{ id: 'cap', qtd: 1, tipo: 'fixed', sku: 'CAP', name: 'Capa', price_retail: 990 }]];
    if (/SELECT connection_id, shopee_item_id FROM shopee_products WHERE product_id = \?/.test(sql)) return [[{ connection_id: 'primary', shopee_item_id: 11 }]];
    return [[]];
  } };
  let apagado = null;
  const shopee = async (conta, metodo, path, corpo) => {
    if (/get_item_base_info/.test(path)) return { response: { item_list: [{ item_id: 11, category_id: 100490, attribute_list: [] }] } };
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 90006, enabled: true }] } };
    if (/add_item/.test(path)) return { response: { item_id: 888 } };
    if (/init_tier_variation/.test(path)) return { error: 'product.error_param', message: 'tier inválido' };
    if (/delete_item/.test(path)) { apagado = corpo.item_id; return { response: {} }; }
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img1'], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const r = await ag.publicarKitFamilia({ parentId: 'pai', contas: ['primary'], aprovacao: { por: 'dono', em: '2026-12-10', proposta: 'chat' } });
  assert.equal(apagado, 888); assert.equal(r.publicados.length, 0); assert.match(r.erros[0].motivo, /variações: tier inválido/);
});

test('shopee-kit-peca-model-v1: peça ligada sem model num item com várias cores acha a variação pelo SKU (não pega a 1ª)', async () => {
  const produto = { id: 'k1', sku: 'KIT-1', name: 'Kit Capa + Película', ean: '', price_retail: 4990, price_cost: 1500, stock_quantity: 0, status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 1,
    combo_filhos: 2, combo_escolha: 0, combo_estoque: 7, category_id: 'c1', parent_id: null, images: '["https://x/a.png"]', specs: '{}', weight_kg: 0.1, dimensions: null, company_id: 'co', brand_name: '' };
  const pool = { query: async (sql, params) => {
    if (/FROM products p WHERE p.id/.test(sql)) return [[produto]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    if (/FROM product_combos pc JOIN/.test(sql)) return [[{ id: 'cap', qtd: 1, tipo: 'fixed', sku: 'CAP-ROSA', name: 'Capa', price_retail: 3990 }]];
    if (/SELECT shopee_item_id, shopee_model_id FROM shopee_products WHERE product_id = \? AND connection_id = \?/.test(sql)) return [[{ shopee_item_id: 11, shopee_model_id: null }]];
    return [[]];
  } };
  let kit;
  const shopee = async (conta, metodo, path, corpo) => {
    if (/get_model_list/.test(path)) return { response: { model: [{ model_id: 501, model_sku: 'CAP-PRETA' }, { model_id: 502, model_sku: 'cap-rosa' }] } };
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 90006, enabled: true }] } };
    if (/add_kit_item/.test(path)) { kit = corpo; return { response: { item_id: 999 } }; }
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img1'], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  await ag.publicarKit({ productId: 'k1', titulo: 'Kit Capa e Película Compatível com Redmi Note 13', descricao: 'Kit com capa de silicone e três películas para Redmi Note 13.', preco: 49.9, contas: ['primary'],
    aprovacao: { por: 'dono', em: '2026-12-10', proposta: '#1' } });
  assert.equal(kit.item_setting.model_list[0].component_list[0].component_model_id, 502);
});

test('shopee-sem-radio-v1: "Contém Bluetooth/Wi-fi/Rádio?" = Não só em acessório sem rádio', () => {
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool: { query: async () => [[]] }, shopee: async () => ({}), uploadImages: async () => [], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  for (const n of ['Cabo Extensor USB Macho x Fêmea 2 Metros LE-803', 'Capa de Silicone Compatível com Redmi Note 13', 'Película 3D Vidro iPhone 15', 'Suporte Veicular', 'Fonte 12V 1A Ruider', 'Mini Termômetro Digital LCD Redondo Branco com Medidor de Umidade', 'Adaptador Conversor HDMI para VGA com Saída P2 Áudio']) assert.equal(ag.semRadio(n), true, n);
  for (const n of ['Fone Bluetooth i12', 'Caixa de Som Portátil', 'Relógio Smartwatch D20', 'Controle Remoto TV Box', 'Adaptador Wifi GL-06', 'Cabo para Fone Sem Fio']) assert.equal(ag.semRadio(n), false, n);
});

test('shopee-familia-cor-nova-v1: cor nova de uma família já publicada entra no mesmo anúncio (opção com foto + modelo); cor solta continua pulando', async () => {
  const filho = (id, sku, cor) => ({ id, sku, name: `Kit 3 Películas + Capa Cor:${cor}`, ean: '', price_retail: 5490, price_cost: 1500, stock_quantity: 0, status: 'active', is_parent: 0, is_virtual: 0,
    is_gift: 0, is_combo: 1, combo_filhos: 2, combo_escolha: 0, combo_estoque: 3, category_id: 'c1', parent_id: 'pai', images: `["https://x/${id}.png"]`, specs: JSON.stringify({ color: cor }),
    weight_kg: 0.1, dimensions: null, company_id: 'co', brand_name: '', description: '<p>Kit com 3 películas 3D e 1 capa de silicone macia para proteger o aparelho.</p>' });
  const filhos = { f1: filho('f1', 'K-PRE', 'Preto'), f2: filho('f2', 'K-ROS', 'Rosa'), f3: filho('f3', 'K-AZU', 'Azul') };
  const gravados = []; let ja = [{ sku: 'K-PRE', shopee_item_id: 777, product_id: 'f1' }, { sku: 'K-ROS', shopee_item_id: 777, product_id: 'f2' }];
  const pool = { query: async (sql, params) => {
    if (/SELECT id, sku, name, is_parent FROM products WHERE id = \?/.test(sql)) return [[{ id: 'pai', sku: 'K-PAI', name: 'Kit 3 Películas + Capa de silicone', is_parent: 1 }]];
    if (/WHERE parent_id = \? AND status = 'active'/.test(sql)) return [[{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }]];
    if (/FROM products p WHERE p.id/.test(sql)) return [[filhos[params[0]]]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    if (/FROM product_combos pc JOIN/.test(sql)) return [[{ id: `cap-${params[0]}`, qtd: 1, tipo: 'fixed', sku: 'CAP', name: 'Capa', price_retail: 990 }, { id: 'pel', qtd: 3, tipo: 'fixed', sku: 'PEL', name: 'Película', price_retail: 1490 }]];
    if (/SELECT connection_id, shopee_item_id FROM shopee_products WHERE product_id = \?/.test(sql)) return [params[0] === 'cap-f1' ? [{ connection_id: 'primary', shopee_item_id: 11 }] : []];
    if (/SELECT DISTINCT p.sku, s.shopee_item_id, s.product_id FROM shopee_products/.test(sql)) return [ja];
    if (/INSERT INTO shopee_products/.test(sql)) { gravados.push(params); return [{}]; }
    return [[]];
  } };
  const chamadas = []; let upd, add; let modelos = [{ model_id: 71, model_sku: 'K-PRE' }, { model_id: 72, model_sku: 'K-ROS' }];
  const shopee = async (conta, metodo, path, corpo) => {
    chamadas.push(path);
    if (/get_item_base_info/.test(path)) return { response: { item_list: [{ item_id: 11, category_id: 100490, brand: { brand_id: 0 }, attribute_list: [] }] } };
    if (/get_model_list/.test(path)) return { response: { tier_variation: [{ name: 'Cor', option_list: [{ option: 'Preto' }, { option: 'Rosa', image: { image_id: 'velha' } }] }], model: modelos } };
    if (/update_tier_variation/.test(path)) { upd = corpo; return { response: {} }; }
    if (/add_model/.test(path)) { add = corpo; modelos = [...modelos, { model_id: 73, model_sku: 'K-AZU' }]; return { response: {} }; }
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async ({ images }) => [`img:${images[0]}`], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const ap = { por: 'automático', em: '2026-12-12', proposta: 'auto' };
  const r = await ag.publicarKitFamilia({ parentId: 'pai', contas: ['primary'], aprovacao: ap });
  assert.equal(chamadas.some((x) => /add_item/.test(x)), false, 'não cria outro anúncio');
  assert.deepEqual(upd.tier_variation[0].option_list, [{ option: 'Preto', image: { image_id: 'img:https://x/f1.png' } }, { option: 'Rosa', image: { image_id: 'velha' } }, { option: 'Azul', image: { image_id: 'img:https://x/f3.png' } }]);
  assert.deepEqual(add.model_list.map((m) => [m.tier_index[0], m.model_sku, m.seller_stock[0].stock]), [[2, 'K-AZU', 3]]);
  assert.deepEqual(gravados.map((p) => [p[3], p[4], p[5]]), [['f3', 777, 73]]);
  assert.deepEqual(r.atualizados.map((x) => [x.itemId, x.coresNovas.join(',')]), [[777, 'Azul']]);
  ja = [{ sku: 'K-PRE', shopee_item_id: 555, product_id: 'f1' }, { sku: 'K-ROS', shopee_item_id: 556, product_id: 'f2' }];
  const r2 = await ag.publicarKitFamilia({ parentId: 'pai', contas: ['primary'], aprovacao: ap });
  assert.match(r2.pulados[0].motivo, /não duplicar/, 'cores soltas em anúncios diferentes: pula');
});

test('shopee-familia-candidatos-v1: família nova numa conta e cores novas na outra; família completa fica de fora', async () => {
  const filho = (id, sku, pai) => ({ id, sku, name: `Kit 3 Películas + Capa ${sku}`, ean: '', price_retail: 5490, price_cost: 1500, stock_quantity: 0, status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 1,
    combo_filhos: 2, combo_escolha: 0, combo_estoque: 2, category_id: 'c1', parent_id: pai, images: '["https://x/a.png"]', specs: '{}', weight_kg: 0.1, dimensions: null, company_id: 'co', brand_name: '' });
  const pool = { query: async (sql, params) => {
    if (/SELECT DISTINCT pai.id/.test(sql)) return [[{ id: 'pA', sku: 'PA', name: 'Família A' }, { id: 'pB', sku: 'PB', name: 'Família B' }]];
    if (/FROM products p WHERE p.parent_id = \?/.test(sql)) return [params[0] === 'pA' ? [filho('a1', 'A1', 'pA'), filho('a2', 'A2', 'pA')] : [filho('b1', 'B1', 'pB')]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    if (/shopee_shop_connections/.test(sql)) return [[{ id: 'g1', nome: 'Gláucia' }]];
    if (/SELECT product_id, connection_id FROM shopee_products WHERE product_id IN/.test(sql)) return [params[0].includes('a1') ? [{ product_id: 'a1', connection_id: 'primary' }] : [{ product_id: 'b1', connection_id: 'primary' }, { product_id: 'b1', connection_id: 'g1' }]];
    return [[]];
  } };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee: async () => ({}), uploadImages: async () => [], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const r = await ag.familiaCandidatos({});
  assert.deepEqual(r.map((x) => x.parentId), ['pA']);
  assert.deepEqual(r[0].contas.map((c) => [c.id, c.estado, c.faltam.join(',')]), [['primary', 'cores', 'A2'], ['g1', 'nova', 'A1,A2']]);
  assert.equal(r[0].cores[0].custo, 15);
});


test('shopee-familia-capa-v1: família de capa nova (sem cor na Shopee) usa a categoria/atributos do Caio; SKU vivo sem vínculo não duplica; cor sem estoque fica fora', async () => {
  const filho = (id, sku, cor, est) => ({ id, sku, name: `Capa de Silicone Cor:${cor}`, ean: '', price_retail: 2990, price_cost: 800, stock_quantity: est, status: 'active', is_parent: 0, is_virtual: 0,
    is_gift: 0, is_combo: 0, combo_filhos: 0, combo_escolha: 0, combo_estoque: 0, category_id: 'c1', parent_id: 'pai', images: `["https://x/${id}.png"]`, specs: JSON.stringify({ color: cor }),
    weight_kg: 0.05, dimensions: null, company_id: 'co', brand_name: '', description: '<p>Capa de silicone macia com proteção de câmera e toque aveludado.</p>' });
  const filhos = { f1: filho('f1', 'CS-PRE', 'Preto', 3), f2: filho('f2', 'CS-ROS', 'Rosa', 2), f3: filho('f3', 'CS-AZU', 'Azul', 0) };
  filhos.f1.description = ''; // cadastro sem descrição
  const sqls = []; let parecido = false;
  const pool = { query: async (sql, params) => {
    sqls.push([sql, params]);
    if (/JOIN products p ON p.id = s.product_id\s+WHERE p.category_id/.test(sql)) { assert.equal(params[1], 'Capa de Silicone%'); return [parecido ? [{ connection_id: 'primary', shopee_item_id: 4242 }] : []]; }
    if (/SELECT id, sku, name, is_parent FROM products WHERE id = \?/.test(sql)) return [[{ id: 'pai', sku: 'CS', name: 'Capa de Silicone', is_parent: 1 }]];
    if (/WHERE parent_id = \? AND status = 'active'/.test(sql)) return [[{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }]];
    if (/FROM products p WHERE p.id/.test(sql)) return [[filhos[params[0]]]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    return [[]];
  } };
  let item, tier, vivo = null;
  const shopee = async (conta, metodo, path, corpo) => {
    if (/get_attribute_tree/.test(path)) return { response: { list: [{ category_id: 100490, attribute_tree: [{ attribute_id: 100408, mandatory: true, name: 'Connection Type', input_type: 1, attribute_value_list: [{ value_id: 2498, name: 'Wired' }] }] }] } };
    if (/search_item/.test(path)) return { response: { item_id_list: vivo ? [vivo] : [] } };
    if (/get_item_base_info/.test(path)) return corpo?.item_list_id === undefined && parecido && !vivo ? { response: { item_list: [{ item_id: 4242, item_name: 'Capa parecida', category_id: 555, brand: { brand_id: 0 }, attribute_list: [] }] } } : { response: { item_list: [{ item_id: vivo, item_status: 'NORMAL' }] } };
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 90006, enabled: true }] } };
    if (/add_item/.test(path)) { item = corpo; return { response: { item_id: 888 } }; }
    if (/init_tier_variation/.test(path)) { tier = corpo; return { response: {} }; }
    if (/get_model_list/.test(path)) return { response: { model: [{ model_id: 81, model_sku: 'CS-PRE' }, { model_id: 82, model_sku: 'CS-ROS' }] } };
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img1'], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const ap = { por: 'automático', em: '2026-12-12', proposta: 'auto' };
  await assert.rejects(ag.publicarKitFamilia({ parentId: 'pai', tipo: 'variacao', contas: ['primary'], aprovacao: ap }), /categoriaId/);
  // shopee-familia-parecido-v1: com um parecido anunciado, copia dele (sem precisar do Caio)
  parecido = true; item = null;
  const rp = await ag.publicarKitFamilia({ parentId: 'pai', tipo: 'variacao', contas: ['primary'], aprovacao: ap, precoShopee: 29.9 });
  assert.equal(item.category_id, 555); assert.equal(rp.baseDe.itemId, 4242); parecido = false;
  const r = await ag.publicarKitFamilia({ parentId: 'pai', tipo: 'variacao', contas: ['primary'], aprovacao: ap, categoriaId: 100490, atributos: { 100408: 'Wired' }, precoShopee: 29.9 });
  assert.deepEqual(r.publicados.map((x) => [x.itemId, x.cores.join(',')]), [[888, 'Preto,Rosa']], 'Azul sem estoque fica fora');
  assert.equal(item.category_id, 100490); assert.equal(item.item_sku, 'CS');
  assert.match(item.description, /Cores disponíveis: Preto, Rosa/, 'sem descrição no cadastro: título + cores');
  assert.deepEqual(item.attribute_list, [{ attribute_id: 100408, attribute_value_list: [{ value_id: 2498 }] }]);
  assert.deepEqual(tier.model.map((m) => [m.model_sku, m.seller_stock[0].stock, m.original_price]), [['CS-PRE', 3, 29.9], ['CS-ROS', 2, 29.9]]);
  assert.ok(sqls.some(([s, p]) => /COALESCE\(is_combo, 0\) = \?/.test(s) && p[1] === 0), 'só filhos sem combo');
  vivo = 555; item = null;
  const r2 = await ag.publicarKitFamilia({ parentId: 'pai', tipo: 'variacao', contas: ['primary'], aprovacao: ap, categoriaId: 100490, atributos: { 100408: 'Wired' } });
  assert.equal(item, null); assert.match(r2.pulados[0].motivo, /SKU CS .*item 555.*não duplicar/);
});

test('marca-proibida-v1: marca de receptor pirata trava (nome ou marca); excluir só sem venda', async () => {
  const { marcaProibida } = require('../services/agentMarcaProibida.cjs');
  const { motivoExclusao } = require('../services/agentMercadoLivreDraft.cjs');
  for (const n of ['Controle Remoto para Receptor Alphasat Tx Plus', 'Controle Remoto para Receptor Cinebox FBG-7500', 'Azamerica King GX Pró, IKS, SKS', 'Controle Remoto para Receptores Aphasat', 'Receptor Blue TV 4K', 'LNB Universal Gosat GS-2152', 'Controle para Receptor Tocomlink'])
    assert.ok(marcaProibida(n), n);
  for (const n of ['Receptor da Nova Parabólica Digital Multilaser GS0640', 'Controle Remoto Receptor Claro TV Original', 'Capa de Silicone para Redmi 15C', 'Cabo HDMI 2.0 Intelbras', 'Mouse Sem Fio Phenom'])
    assert.equal(marcaProibida(n), '', n);
  assert.match(motivoExclusao({ id: 'x', name: 'Controle Remoto FBG-7500', brand_name: 'Cinebox', category_id: 'c' }), /marca de receptor pirata/);
  let apagou = 0; const upd = [];
  const pool = { query: async (sql, p) => { if (/UPDATE shopee_products SET status = 'deleted'/.test(sql)) upd.push(p); return [[]]; } };
  let venda = 3;
  const shopee = async (conta, m, path) => {
    if (/get_item_base_info/.test(path)) return { response: { item_list: [{ item_id: 5, item_name: 'Controle Alphasat', item_status: 'NORMAL' }] } };
    if (/get_item_extra_info/.test(path)) return { response: { item_list: [{ item_id: 5, sale: venda }] } };
    if (/delete_item/.test(path)) { apagou++; return { response: {} }; }
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => [], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const ap = { por: 'dono', em: '2026-12-12' };
  await assert.rejects(ag.itemExcluir({ conta: 'primary', itemId: 5, aprovacao: ap }), /venda não se mexe/);
  assert.equal(apagou, 0);
  await assert.rejects(ag.itemExcluir({ conta: 'primary', itemId: 5, comVenda: true, aprovacao: ap }), /venda não se mexe/, 'comVenda sem o item na autorização não vale');
  const rv = await ag.itemExcluir({ conta: 'primary', itemId: 5, comVenda: true, aprovacao: { ...ap, proposta: 'dono: excluir 5' } });
  assert.equal(rv.excluido, true); apagou = 0;
  venda = 0;
  const r = await ag.itemExcluir({ conta: 'primary', itemId: 5, aprovacao: ap });
  assert.equal(r.excluido, true); assert.equal(apagou, 1); assert.deepEqual(upd[0], ['primary', 5]);
});

test('shopee-medidas-v1 (Nº 1682): sem medidas no cadastro, usa as de um parecido da categoria e grava no cadastro', async () => {
  const row = { id: 'p1', sku: 'P3DPO12P', name: 'Película 3D Privativa para Iphone 12 Pró', ean: '', price_retail: 2990, price_cost: 500, stock_quantity: 3, status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 0,
    category_id: '0cf32f52-d562-4df8-b3bb-5be890a8fd22', parent_id: null, images: '["https://x/a.png"]', specs: '{}', weight_kg: 0.2, dimensions: null, company_id: 'co', brand_name: '', description: '<p>Película privativa 3D.</p>' };
  const upd = []; let item;
  const pool = { query: async (sql, p) => {
    if (/FROM products p WHERE p.id = \?/.test(sql)) return [[row]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Películas', parent_id: null }]];
    if (/p.dimensions IS NOT NULL/.test(sql)) { assert.equal(p[2], 'Película 3D Privativa%'); return [[{ id: 'p2', name: 'Película 3D Privativa para Iphone 12 Pró Max', dimensions: { depth_cm: 20, width_cm: 10, height_cm: 2 } }]]; }
    if (/UPDATE products SET dimensions/.test(sql)) { upd.push(p); return [{}]; }
    return [[]];
  } };
  const shopee = async (conta, m, path, corpo) => {
    if (/get_attribute_tree/.test(path)) return { response: { list: [{ category_id: 100, attribute_tree: [] }] } };
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 1, enabled: true }] } };
    if (/add_item/.test(path)) { item = corpo; return { response: { item_id: 9 } }; }
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img'], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  await ag.publicar({ productId: 'p1', titulo: 'Película 3D Privativa Compatível com iPhone 12 Pró', descricao: 'Película privativa 3D com bordas curvas e proteção de tela.', preco: 29.9, categoriaId: 100, contas: ['primary'], semVideo: true, aprovacao: { por: 'dono', em: '2026-12-13' } });
  assert.deepEqual(item.dimension, { package_length: 20, package_width: 10, package_height: 2 });
  assert.equal(upd.length, 1); assert.equal(upd[0][1], 'p1'); assert.deepEqual(JSON.parse(upd[0][0]), { depth_cm: 20, width_cm: 10, height_cm: 2 });
});

test('shopee-sem-radio-v1 (Nº 1683): USB e cooler sem rádio; USB com bluetooth/sem fio continua com o dono', () => {
  const { createAgentShopee: c } = require('../services/agentShopeeDraft.cjs');
  const ag = c({ pool: { query: async () => [[]] }, shopee: async () => ({}), uploadImages: async () => [] });
  assert.equal(ag.semRadio('Kit 2 Cooler USB Cliptec DX260 Dobrável'), true);
  assert.equal(ag.semRadio('Mouse USB Óptico com fio'), true);
  assert.equal(ag.semRadio('Acendedor de Fogão Bateria Recarregável Plasma KAPBOM KA-4916'), true, 'Nº 1835');
  assert.equal(ag.semRadio('Conjunto Aquecimento Hotend para Bambu lab A1/A1 Mini BLA1H01'), true, 'Nº 1909');
  assert.equal(ag.semRadio('Kit 3 Conjunto Aquecimento Hotend Quick Swap 300°C Compatível com Bambu Lab A1 e A1 Mini'), true, 'Nº 1909');
  assert.equal(ag.semRadio('Placa PEI Texturizada Preta 257x257 mm para Impressora 3D'), true, 'Nº 1909');
  assert.equal(ag.semRadio('Impressora 3D Bambu Lab A1 Mini'), false, 'impressora tem Wi-Fi');
  assert.equal(ag.semRadio('Adaptador Bluetooth Receptor de Música Sem Fio, USB'), false);
  assert.equal(ag.semRadio('Mouse Sem Fio USB 2.4Ghz'), false);
  assert.equal(ag.semRadio('Antena Adaptador Wifi 150 mbps USB'), false);
});

test('shopee-gtin-modelo-v1: cor nova recusada por GTIN → modelos antigos ganham SEM GTIN e a variação vai de novo; modelos novos já com SEM GTIN', async () => {
  const filho = (id, sku, cor) => ({ id, sku, name: `Capa Cor:${cor}`, ean: '', price_retail: 1490, price_cost: 500, stock_quantity: 2, status: 'active', is_parent: 0, is_virtual: 0, is_gift: 0, is_combo: 0,
    combo_filhos: 0, combo_escolha: 0, combo_estoque: 0, category_id: 'c1', parent_id: 'pai', images: `["https://x/${id}.png"]`, specs: JSON.stringify({ color: cor }), weight_kg: 0.05, dimensions: null, company_id: 'co', brand_name: '', description: 'Capa de silicone macia com toque aveludado.' });
  const filhos = { f1: filho('f1', 'C-LIL', 'Lilás'), f2: filho('f2', 'C-PRE', 'Preto') };
  const pool = { query: async (sql, p) => {
    if (/SELECT id, sku, name, is_parent FROM products WHERE id = \?/.test(sql)) return [[{ id: 'pai', sku: 'C', name: 'Capa de silicone', is_parent: 1 }]];
    if (/WHERE parent_id = \? AND status = 'active'/.test(sql)) return [[{ id: 'f1' }, { id: 'f2' }]];
    if (/FROM products p WHERE p.id/.test(sql)) return [[filhos[p[0]]]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    if (/SELECT connection_id, shopee_item_id FROM shopee_products WHERE product_id = \?/.test(sql)) return [p[0] === 'f1' ? [{ connection_id: 'primary', shopee_item_id: 77 }] : []];
    if (/SELECT DISTINCT p.sku, s.shopee_item_id, s.product_id FROM shopee_products/.test(sql)) return [[{ sku: 'C-LIL', shopee_item_id: 77, product_id: 'f1' }]];
    return [[]];
  } };
  const chamadas = []; let tentativas = 0; let add;
  const shopee = async (conta, m, path, corpo) => {
    chamadas.push([path, corpo]);
    if (/get_item_base_info/.test(path)) return { response: { item_list: [{ item_id: 77, category_id: 100, brand: { brand_id: 0 }, attribute_list: [] }] } };
    if (/get_model_list/.test(path)) return { response: { tier_variation: [{ name: 'Cor', option_list: [{ option: 'Lilás', image: { image_id: 'a' } }] }], model: [{ model_id: 701, model_sku: 'C-LIL' }] } };
    if (/update_tier_variation/.test(path)) { tentativas++; return tentativas === 1 ? { error: 'product.error', message: 'The GTIN code is mandatory, please check and upload again.' } : { response: {} }; }
    if (/add_model/.test(path)) { add = corpo; return { response: {} }; }
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool, shopee, uploadImages: async () => ['img'], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const r = await ag.publicarKitFamilia({ parentId: 'pai', tipo: 'variacao', contas: ['primary'], aprovacao: { por: 'dono', em: '2026-12-13' }, precoShopee: 15.9 });
  assert.equal(tentativas, 2);
  assert.deepEqual(chamadas.find((c) => /update_model/.test(c[0]))[1].model, [{ model_id: 701, gtin_code: 'SEM GTIN' }]);
  assert.equal(add.model_list[0].gtin_code, 'SEM GTIN');
  assert.deepEqual(r.atualizados.map((x) => x.coresNovas.join(',')), ['Preto']);
});

test('shopee-categoria-folha-v1: categoria com filhas vira a folha recomendada debaixo dela (Nº 1839)', async () => {
  const shopee = async (conta, metodo, rota) => {
    if (rota === '/api/v2/product/get_category') return { response: { category_list: [
      { category_id: 100, parent_category_id: 0, has_children: true }, { category_id: 110, parent_category_id: 100, has_children: false },
      { category_id: 200, parent_category_id: 0, has_children: false } ] } };
    if (rota === '/api/v2/product/category_recommend') return { response: { category_id: [200, 110] } };
    return {};
  };
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool: { query: async () => [[]] }, shopee, uploadImages: async () => [], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  assert.equal(await ag.folha(100, 'Pilha AAA Recarregável MOX C4'), 110, 'a recomendada debaixo da 100');
  assert.equal(await ag.folha(200, 'x'), 200, 'folha fica');
  assert.equal(await ag.ehFolha(100), false); assert.equal(await ag.ehFolha(110), true);
});

test('shopee-inmetro-na-balanca-v1: só balança de cozinha vai com "N/A – NBR não aplicável" (Nº 1865)', () => {
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool: { query: async () => [[]] }, shopee: async () => ({}), uploadImages: async () => [], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  const a = { nomePt: 'Número de registro INMETRO', nome: 'Inmetro Certification', opcoes: [{ valueId: 17633, nome: 'N/A – NBR not applicable', nomePt: 'N/A – NBR não aplicável' }] };
  assert.equal(ag.opcaoInmetroNA(a, 'Balança Digital de Cozinha 10KG Original line')?.valueId, 17633);
  assert.equal(ag.opcaoInmetroNA(a, 'Kit 2 Balança Digital de Cozinha 10KG Alta Precisão')?.valueId, 17633);
  for (const n of ['Balança Comercial 40kg', 'Balança de Plataforma 150kg', 'Carregador USB-C 20W', 'Balança Corporal Digital']) assert.equal(ag.opcaoInmetroNA(a, n), null, n);
});

test('marca-bloqueada-v1: JBL não vai para as plataformas (nome ou marca)', () => {
  const { marcaBloqueada, motivoMarca } = require('../services/agentMarcaProibida.cjs');
  const { motivoExclusao } = require('../services/agentMercadoLivreDraft.cjs');
  for (const n of ['Fone de Ouvido Bluetooth JBL Tune 700', 'Caixa de som jbl go 3', 'Fone JBL'])
    assert.ok(marcaBloqueada(n), n);
  for (const n of ['Fone de Ouvido Bluetooth In Ear', 'Caixa de Som Bluetooth 10W', 'Cabo JBLX-2 genérico'])
    assert.equal(marcaBloqueada(n), '', n);
  assert.match(motivoExclusao({ id: 'x', name: 'Fone de Ouvido Bluetooth JBL Tune 700 Cor:Verde', category_id: 'c' }), /marca bloqueada pelo dono \("JBL"\)/);
  assert.match(motivoExclusao({ id: 'y', name: 'Fone sem fio', brand_name: 'JBL', category_id: 'c' }), /marca bloqueada/);
  assert.match(motivoMarca('Controle Remoto Receptor Alphasat'), /receptor pirata/);
});

test('shopee-sem-radio-v2 + shopee-familia-foto-cor-v1: "compatível com Echo" não vira rádio; foto em todas as cores ou em nenhuma', () => {
  const s = require('node:fs').readFileSync(require('node:path').join(__dirname, '../services/agentShopeeDraft.cjs'), 'utf8');
  const m = s.match(/const RE_COM_RADIO = (\/.*\/i);/); const m1 = s.match(/const RE_SEM_RADIO = (\/.*\/i);/); const m2 = s.match(/const RE_SEM_RADIO_2 = (\/.*\/i);/);
  const COM = eval(m[1]); const SEM = eval(m1[1]); const SEM2 = eval(m2[1]);
  const semRadio = (nome) => { const n = String(nome || ''); const produto = n.replace(/\b(compat[ií]vel com|compat[ií]veis com)\b[\s\S]*$/i, ''); return (SEM.test(n) || SEM2.test(n)) && !COM.test(produto); };
  assert.equal(semRadio('Kit 5 Suporte Simples de Parede Impressão 3D PETG Preto MV001 Compatível com Echo Dot 3ª Geração'), true);
  assert.equal(semRadio('Kit 5 Estilete 18mm Aço B-Tek BT-320 Cabo Emborrachado'), true);
  assert.equal(semRadio('Adaptador Tomada Benjamin Pino Grosso 10A 20A Bivolt'), true);
  assert.equal(semRadio('Caixa de Som Bluetooth Astronauta Altomex X1'), false);
  assert.equal(semRadio('Controle Remoto FBG-7028 Compatível com Tocomsat'), false);
  assert.match(s, /if \(!fotosCor\.every\(Boolean\)\) fotosCor\.fill\(null\);/);
  assert.match(s, /falta foto da cor \$\{semFoto\.map/);
  assert.match(s, /if \(!opcoes\.every\(\(o\) => o\.image\)\) for \(const o of opcoes\) delete o\.image;/);
});

test('shopee-sem-radio-v1 (Nº 2990): diplex e peças coaxiais passivas sem rádio; antena e transmissor continuam com o dono', () => {
  const ag = createAgentShopee({ pausaVariacaoMs: 0, pool: { query: async () => [[]] }, shopee: async () => ({}), uploadImages: async () => [], fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  for (const n of ['Chave Diplex Misturador de Sinal 40~2150MHz Compatível com cabos coaxiais e sistemas de TV e RF',
    'Kit 5 Chave Diplex Misturador de Sinal 40~2150MHz Compatível com cabos coaxiais e sistemas de TV e RF',
    'Divisor de Sinal Coaxial 1x2', 'Conector F Compressão RG6 Kit 10', 'Cabo Coaxial RG6 10 metros']) assert.equal(ag.semRadio(n), true, n);
  for (const n of ['Transmissor de Áudio e Vídeo Sem Fio', 'Receptor de Sinal Wi-Fi USB']) assert.equal(ag.semRadio(n), false, n);
});

// ligacao-com-variacao-v1 (01/01/2027, Nº 7205): a ligação nascia sem a variação e o estoque só acertava na rodada da Marta (até 6 h).
const mundoLigacao = ({ lista, respostaCriar = { response: {} }, respostaKit = { response: { item_id: 999 } } }) => {
  const filho = (id, sku, cor) => ({ id, sku, name: `Capa Silicone Cor:${cor}`, ean: '', price_retail: 5490, price_cost: 1500, stock_quantity: 0, status: 'active', is_parent: 0, is_virtual: 0,
    is_gift: 0, is_combo: 1, combo_filhos: 2, combo_escolha: 0, combo_estoque: 2, category_id: 'c1', parent_id: 'pai', images: `["https://x/${id}.png"]`, specs: JSON.stringify({ color: cor }),
    weight_kg: 0.1, dimensions: null, company_id: 'co', brand_name: '', description: '<p>Capa de silicone macia para proteger o aparelho no dia a dia, com encaixe justo.</p>' });
  const filhos = { f1: filho('f1', 'K-PRE', 'Preto'), f2: filho('f2', 'K-ROS', 'Rosa'), k1: { ...filho('k1', 'KIT-1', ''), name: 'Kit Capa + Película', parent_id: null } };
  const gravados = []; let leituras = 0;
  const pool = { query: async (sql, params) => {
    if (/SELECT id, sku, name, is_parent FROM products WHERE id = \?/.test(sql)) return [[{ id: 'pai', sku: 'K-PAI', name: 'Capa de silicone', is_parent: 1 }]];
    if (/WHERE parent_id = \? AND status = 'active'/.test(sql)) return [[{ id: 'f1' }, { id: 'f2' }]];
    if (/FROM products p WHERE p.id/.test(sql)) return [[filhos[params[0]]]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    if (/FROM product_combos pc JOIN/.test(sql)) return [[{ id: params[0] === 'k1' ? 'cap' : `cap-${params[0]}`, qtd: 1, tipo: 'fixed', sku: 'CAP', name: 'Capa', price_retail: 990 }, { id: 'pel', qtd: 3, tipo: 'fixed', sku: 'PEL', name: 'Película', price_retail: 1490 }]];
    if (/SELECT connection_id, shopee_item_id FROM shopee_products WHERE product_id = \?/.test(sql)) return [params[0] === 'cap-f1' ? [{ connection_id: 'primary', shopee_item_id: 11 }] : []];
    if (/SELECT shopee_item_id, shopee_model_id FROM shopee_products WHERE product_id = \? AND connection_id = \?/.test(sql)) return [[{ shopee_item_id: params[0] === 'cap' ? 11 : 22, shopee_model_id: 111 }]];
    if (/INSERT INTO shopee_products/.test(sql)) { gravados.push({ sql, params }); return [{}]; }
    return [[]];
  } };
  const shopee = async (conta, metodo, path) => {
    if (/get_item_base_info/.test(path)) return { response: { item_list: [{ item_id: 11, category_id: 100490, brand: { brand_id: 0 }, attribute_list: [] }] } };
    if (/get_channel_list/.test(path)) return { response: { logistics_channel_list: [{ logistics_channel_id: 90006, enabled: true }] } };
    if (/add_kit_item/.test(path)) return respostaKit;
    if (/add_item/.test(path)) return { response: { item_id: 777 } };
    if (/init_tier_variation/.test(path)) return respostaCriar;
    if (/get_model_list/.test(path)) return lista(++leituras);
    return {};
  };
  const avisos = [];
  const ag = createAgentShopee({ pool, shopee, uploadImages: async () => ['img1'], fetchImpl: async () => ({ ok: false, headers: new Map() }), pausaVariacaoMs: 0, logger: { warn: (...a) => avisos.push(a.join(' ')), log() {} } });
  return { ag, gravados, avisos, leituras: () => leituras };
};
const AP_LIG = { por: 'dono', em: '2027-01-01', proposta: 'chat' };
const ligados = (w) => w.gravados.map((g) => g.params.filter((x) => typeof x === 'number').slice(0, 2));

test('ligacao-com-variacao-v1: a Shopee demora a listar as cores novas → lê de novo e a ligação já nasce com a variação', async () => {
  const w = mundoLigacao({ lista: (n) => (n === 1 ? { response: { model: [] } } : n === 2 ? { error: 'error_server' } : { response: { model: [{ model_id: 71, model_sku: 'K-PRE' }, { model_id: 72, model_sku: 'k-ros ' }] } }) });
  await w.ag.publicarKitFamilia({ parentId: 'pai', contas: ['primary'], aprovacao: AP_LIG });
  assert.deepEqual(ligados(w), [[777, 71], [777, 72]]); assert.equal(w.leituras(), 3); assert.equal(w.avisos.length, 0);
});

test('ligacao-com-variacao-v1: a resposta da criação já traz as variações → não precisa ler a lista', async () => {
  const w = mundoLigacao({ respostaCriar: { response: { model: [{ model_id: 71, model_sku: 'K-PRE' }, { model_id: 72, model_sku: 'K-ROS' }] } }, lista: () => ({ error: 'x' }) });
  await w.ag.publicarKitFamilia({ parentId: 'pai', contas: ['primary'], aprovacao: AP_LIG });
  assert.deepEqual(ligados(w), [[777, 71], [777, 72]]); assert.equal(w.leituras(), 0);
});

test('ligacao-com-variacao-v1: a lista nunca chega → publica igual, grava sem a variação (a Marta completa) e deixa no log', async () => {
  const w = mundoLigacao({ lista: () => { throw new Error('fetch failed'); } });
  const r = await w.ag.publicarKitFamilia({ parentId: 'pai', contas: ['primary'], aprovacao: AP_LIG });
  assert.equal(r.publicados.length, 1); assert.equal(r.erros.length, 0); assert.equal(w.gravados.length, 2);
  assert.ok(w.gravados.every((g) => g.params[5] === null)); assert.match(w.avisos.join(' '), /777.*K-PRE, K-ROS/);
});

test('ligacao-com-variacao-v1: o kit grava a variação dele', async () => {
  const w = mundoLigacao({ lista: (n) => (n === 1 ? { response: { model: [] } } : { response: { model: [{ model_id: 222, model_sku: 'KIT-1' }] } }) });
  const r = await w.ag.publicarKit({ productId: 'k1', contas: ['primary'], titulo: 'Kit Capa e Película Compatível com Redmi Note 13', descricao: 'Kit com capa de silicone e três películas para Redmi Note 13.', preco: 49.9, aprovacao: AP_LIG });
  assert.deepEqual(r.erros, []); assert.deepEqual(ligados(w), [[999, 222]]);
});
