// marketplace-stock-autofix-v1: lojas vindas do banco (loja nova entra sem mudar código), anúncio sem ligação com saldo do
// Bling (caso KA-1097 da Shopee da Gláucia), plano e execução da correção automática, patch do server.js.
// Casos fictícios, sem dados pessoais. Rodar: node --test tmp-tests/marketplace-stock-autofix.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../services/marketplaceStockCheckCore.cjs');
const { createMarketplaceStockChecker } = require('../services/marketplaceStockCheckServer.cjs');
const { createMarketplaceStockAutoFix } = require('../services/marketplaceStockAutoFix.cjs');
const deployAutoFix = require('../scripts/deploy-marketplace-stock-autofix.cjs');

const acc = (id, extra = {}) => ({ id, sku: `ACC-${id}`, name: `Capa ${id}`, category_id: 'acessorios', track_inventory: 1, is_combo: 0, is_parent: 0,
  parent_id: null, stock_quantity: 5, bling_id: `B${id}`, status: 'active', ...extra });

function fakePool(tables) {
  const calls = [];
  return { calls, query: async (sql, params) => {
    calls.push([sql, params]);
    if (/^\s*(CREATE|INSERT|UPDATE)/i.test(sql)) return [{ insertId: 1, affectedRows: 1 }];
    if (/FROM shopee_products/.test(sql)) return [tables.shopee || []];
    if (/FROM shopee_stock_extra_links/.test(sql)) return [tables.extra || []];
    if (/FROM mercado_livre_products/.test(sql)) return [[]];
    if (/FROM tiktok_shop_products/.test(sql)) return [[]];
    if (/FROM shopee_shop_connections/.test(sql)) return [tables.conns || []];
    if (/FROM products/.test(sql)) return [tables.products || []];
    if (/FROM units/.test(sql)) return [[]];
    if (/FROM marketplace_stock_check_config/.test(sql)) return [tables.config || []];
    return [[]];
  } };
}
// Uma "Shopee" por loja: anúncios simples (sem variação), estoque publicado por item.
function fakeShopee(shops) {
  const calls = [];
  const fn = async (p, conn, params) => {
    calls.push([p, conn, params]);
    const items = shops[conn] || [];
    if (p.endsWith('get_item_list')) return { response: { item: items.map((i) => ({ item_id: i.item_id })), has_next_page: false } };
    if (p.endsWith('get_item_base_info')) {
      const want = new Set(String(params.item_id_list).split(','));
      return { response: { item_list: items.filter((i) => want.has(String(i.item_id))).map((i) => ({ item_id: i.item_id, item_status: 'NORMAL', has_model: false,
        item_sku: i.sku, item_name: i.nome || 'Anúncio', stock_info_v2: { seller_stock: [{ stock: i.stock }] } })) } };
    }
    throw new Error('rota inesperada ' + p);
  };
  return { fn, calls };
}
const targets = (products) => async (ids) => ids.map((id) => ({ id, stock_quantity: products.find((p) => p.id === id).stock_quantity }));

test('loja nova entra sem mudar código: é lida, aparece com o nome cadastrado e é corrigida sozinha', async () => {
  const products = [acc('p1', { stock_quantity: 0 }), acc('p2', { stock_quantity: 3 })];
  const conns = [{ id: 'g1', display_name: 'Shopee - Loja Dois' }, { id: 'n3', display_name: 'Shopee - Loja Nova' }];
  const pool = fakePool({ products, conns, shopee: [
    { connection_id: 'primary', shopee_item_id: 100, shopee_model_id: null, product_id: 'p2' },
    { connection_id: 'g1', shopee_item_id: 200, shopee_model_id: null, product_id: 'p2' },
    { connection_id: 'n3', shopee_item_id: 300, shopee_model_id: null, product_id: 'p1' },
  ] });
  const shopee = fakeShopee({ primary: [{ item_id: 100, sku: 'ACC-p2', stock: 3 }], g1: [{ item_id: 200, sku: 'ACC-p2', stock: 3 }],
    n3: [{ item_id: 300, sku: 'ACC-p1', stock: 6 }] });
  const m = createMarketplaceStockChecker({ pool, readers: { shopee: shopee.fn }, sleep: async () => {}, confirmDelayMs: 0, loadTargets: targets(products),
    getBlingBalances: async () => new Map([['Bp1', 0], ['Bp2', 3]]) });
  const resyncs = []; const avisos = [];
  const fix = createMarketplaceStockAutoFix({ resync: async (ids) => { resyncs.push(ids); return { ok: true }; }, sleep: async () => {},
    getConfig: () => m.config(), notify: async (t) => { avisos.push(t); } });
  m.onRunDone((f) => fix.run(f));
  await m.run();
  const lidas = new Set(shopee.calls.map(([, c]) => c));
  assert.deepEqual([...lidas].sort(), ['g1', 'n3', 'primary'], 'todas as lojas do banco foram lidas');
  const r = await m.sweep();
  assert.ok(r.lidos.has('shopee:n3'));
  assert.equal(r.conferidos.por_canal['Shopee - Loja Nova'], 1);
  assert.equal(r.findings[0].canal_label, 'Shopee - Loja Nova');
  assert.deepEqual(resyncs, [['p1']], 'reenvio pelo caminho normal do produto da loja nova');
  assert.match(avisos[0], /acertou sozinho[\s\S]*📦 Capa p1\n   SKU ACC-p1\n   Shopee - Loja Nova: 6 → 0[\s\S]*não precisa fazer nada/); // miguel-diz-o-que-fez-v1
});

test('loja desconectada ou sem shop_id não é lida (o filtro é do banco, não do código)', async () => {
  const pool = fakePool({ products: [], conns: [] });
  const shopee = fakeShopee({});
  const m = createMarketplaceStockChecker({ pool, readers: { shopee: shopee.fn }, sleep: async () => {}, confirmDelayMs: 0, loadTargets: async () => [] });
  await m.sweep();
  const sql = pool.calls.map(([s]) => s).find((s) => /FROM shopee_shop_connections/.test(s));
  assert.match(sql, /active = 1/); assert.match(sql, /authorization_status = 'connected'/); assert.match(sql, /shopee_shop_id IS NOT NULL/);
});

test('KA-1097: anúncio sem ligação com SKU no Bling acima do saldo vira erro e é baixado só na loja dele', async () => {
  const pool = fakePool({ products: [acc('p9', { sku: 'OUTRO' })], conns: [{ id: 'g1', display_name: 'Shopee - Loja Dois' }] });
  const shopee = fakeShopee({ primary: [], g1: [{ item_id: 58200856910, sku: 'KA-1097', stock: 8, nome: 'Antena' }, { item_id: 2, sku: 'Xh-W1', stock: 1 }] });
  const pedidos = [];
  const m = createMarketplaceStockChecker({ pool, readers: { shopee: shopee.fn }, sleep: async () => {}, confirmDelayMs: 0, loadTargets: async () => [] });
  m.setBlingSkuReader(async (skus) => { pedidos.push(skus); return new Map([['KA-1097', 0], ['XH-W1', 1]]); });
  const r = await m.sweep();
  assert.deepEqual(pedidos[0].sort(), ['KA-1097', 'Xh-W1'], 'SKU vai ao Bling como está no anúncio');
  const f = r.findings.find((x) => x.sku === 'KA-1097');
  assert.equal(f.type, 'anuncio_sem_ligacao_acima'); assert.equal(f.severidade, 'erro'); assert.equal(f.confirmado, true);
  assert.equal(f.prova.publicado, 8); assert.equal(f.prova.real, 0);
  assert.equal(r.findings.find((x) => x.sku === 'Xh-W1').type, 'anuncio_sem_cadastro', 'igual ao Bling: só a proposta de ligar');
  const escritas = [];
  const fix = createMarketplaceStockAutoFix({ resync: async () => ({ ok: true }), setShopeeStock: async (a) => { escritas.push(a); }, sleep: async () => {} });
  const out = await fix.run(r.findings);
  assert.deepEqual(escritas, [{ connection_id: 'g1', item_id: '58200856910', model_id: '0', stock: 0 }]);
  assert.equal(out.baixados, 1);
});

test('sem ligação mas o SKU existe no MdV: não baixa, propõe ligar', async () => {
  const pool = fakePool({ products: [acc('p1', { sku: 'KA-1097' })], conns: [] });
  const shopee = fakeShopee({ primary: [{ item_id: 7, sku: 'ka-1097 ', stock: 8 }] });
  let lido = false;
  const m = createMarketplaceStockChecker({ pool, readers: { shopee: shopee.fn }, sleep: async () => {}, confirmDelayMs: 0, loadTargets: async () => [] });
  m.setBlingSkuReader(async () => { lido = true; return new Map(); });
  const r = await m.sweep();
  assert.equal(lido, false, 'SKU do MdV não precisa do Bling');
  assert.equal(r.findings[0].type, 'anuncio_sem_cadastro');
  assert.equal(r.findings[0].prova.sku_no_mdv, 'p1');
  assert.deepEqual(core.autoFixPlan(r.findings).baixar, []);
});

test('plano: só reenvia o que tem número certo; nunca aumenta anúncio sem ligação; fora da Shopee só propõe', () => {
  const base = { canal: 'shopee', connection_id: 'g1', item_id: '1', model_id: '0', confirmado: true };
  const F = (type, extra) => ({ ...base, type, ...extra });
  const plano = core.autoFixPlan([
    F('anuncio_acima', { product_id: 'a', proposta: { acao: 'reenviar_estoque' }, prova: { publicado: 3, real: 0 } }),
    F('anuncio_abaixo', { product_id: 'a', connection_id: 'primary', proposta: { acao: 'reenviar_estoque' }, prova: { publicado: 0, real: 2 } }),
    F('anuncio_acima', { product_id: 'b', proposta: { acao: 'acertar_mdv_pelo_bling_e_reenviar' }, prova: { publicado: 3, real: 1 } }),
    F('anuncio_acima', { product_id: 'c', proposta: { acao: 'reenviar_estoque' }, prova: { publicado: 3, real: 0, ligacao_sem_variacao: true } }),
    F('anuncio_acima', { product_id: 'd', confirmado: false, proposta: { acao: 'reenviar_estoque' }, prova: { publicado: 3, real: 0 } }),
    F('anuncio_sem_ligacao_acima', { sku: 'S1', prova: { publicado: 8, real: 0 } }),
    F('anuncio_sem_ligacao_acima', { sku: 'S2', canal: 'mercado_livre', prova: { publicado: 8, real: 0 } }),
    F('anuncio_sem_ligacao_acima', { sku: 'S3', prova: { publicado: 1, real: 4 } }),
    F('anuncio_sem_cadastro', { sku: 'S4', prova: { publicado: 99 } }),
    F('anuncio_produto_inativo', { product_id: 'e', prova: { publicado: 1 } }),
  ]);
  assert.deepEqual(plano.resync, ['a'], 'mesmo produto uma vez só; MdV≠Bling, sem variação e não confirmado ficam de fora');
  assert.deepEqual(plano.baixar.map((b) => [b.sku, b.de, b.para]), [['S1', 8, 0]]);
  assert.equal(plano.propor.length, 7);
  const teto = core.autoFixPlan([1, 2, 3].map((i) => F('anuncio_acima', { product_id: `p${i}`, proposta: { acao: 'reenviar_estoque' }, prova: {} })), { max: 2 });
  assert.equal(teto.resync.length, 2); assert.equal(teto.propor.length, 1);
});

test('execução: desliga pela config, reenvia em lotes, registra erro sem parar e avisa curto', async () => {
  const fs50 = Array.from({ length: 60 }, (_, i) => ({ type: 'anuncio_acima', canal: 'shopee', product_id: `p${i}`, confirmado: true,
    proposta: { acao: 'reenviar_estoque' }, prova: { publicado: 2, real: 1 } }));
  const off = createMarketplaceStockAutoFix({ resync: async () => { throw new Error('não devia'); }, getConfig: async () => ({ auto_fix: '0' }), sleep: async () => {} });
  assert.deepEqual(await off.run(fs50), { skipped: 'desligado' });
  const lotes = []; let salvo = null; const avisos = [];
  const fix = createMarketplaceStockAutoFix({ sleep: async () => {}, saveStatus: async (s) => { salvo = s; }, notify: async (t) => { avisos.push(t); },
    resync: async (ids) => { lotes.push(ids.length); return lotes.length === 2 ? { ok: false, shopee: { errors: [{ message: 'model_id is mandatory' }] } } : { ok: true }; } });
  const r = await fix.run(fs50);
  assert.deepEqual(lotes, [50, 10]);
  assert.equal(r.reenviados, 60); assert.equal(r.erros, 1);
  assert.match(salvo.erros[0].erro, /model_id is mandatory/);
  assert.equal(avisos.length, 1);
  for (const linha of avisos[0].split('\n').filter(Boolean)) assert.ok(linha.length < 140, 'uma ideia por linha');
  assert.ok(!avisos[0].includes('Shopee G'));
});

test('nada de loja fixa no código: sem "Shopee G" no Miguel e o primeiro resumo lista as lojas lidas', () => {
  const src = fs.readFileSync(path.join(__dirname, '../services/marketplaceStockCheckServer.cjs'), 'utf8');
  assert.doesNotMatch(src, /'Shopee G'/);
  const msg = core.firstMessage(core.summarize([], { total: 3, por_canal: { 'Shopee MV': 1, 'Shopee - Loja Nova': 1, 'TikTok Shop': 1 } }));
  assert.match(msg, /Shopee MV, Shopee - Loja Nova, TikTok Shop/);
});

test('o módulo de correção não fala com API direto: só usa o reenvio normal e o escritor injetado', () => {
  const src = fs.readFileSync(path.join(__dirname, '../services/marketplaceStockAutoFix.cjs'), 'utf8');
  assert.doesNotMatch(src, /fetch\(|update_stock|api\.bling|UPDATE (products|units|shopee_products)/);
});

test('patch do deploy: acrescenta o bloco uma vez, depois do Miguel, e recusa server.js sem as funções', () => {
  const src = `${deployAutoFix.NEEDS.map((f) => `async function ${f}() {}`).join('\n')}\nconst marketplaceSalesGroupVps = {};\n${deployAutoFix.ANCHOR}\nfim();\n`;
  const out = deployAutoFix.patch(src);
  assert.equal(out.split(deployAutoFix.MARK).length - 1, 1);
  assert.ok(out.indexOf(deployAutoFix.ANCHOR) < out.indexOf('marketplaceStockCheckVps.onRunDone('));
  assert.match(out, /syncMarketplaceStockAfterLocalMutationVps\(ids/);
  assert.match(out, /setBlingSkuReader/);
  assert.equal(deployAutoFix.patch(out), out, 'idempotente');
  assert.equal(deployAutoFix.patch(src.replace(/\n/g, '\r\n')), out, 'CRLF');
  assert.throws(() => deployAutoFix.patch(src.replace('async function shopeeCatalogPostVps() {}', '')), /shopeeCatalogPostVps/);
  assert.throws(() => deployAutoFix.patch('nada aqui'), /âncora/);
  assert.doesNotMatch(deployAutoFix.BLOCK, /method: 'POST'|\/estoques'|UPDATE /, 'Bling só leitura; nada no banco do MdV');
});
