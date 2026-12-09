// marketplace-stock-check-v1 ("Miguel do Mercado"): regras, leitura das APIs, releitura, filas, mensagens, patch e relatório.
// Casos fictícios, sem dados pessoais. Rodar: node --test tmp-tests/marketplace-stock-check.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../services/marketplaceStockCheckCore.cjs');
const { createMarketplaceStockChecker, sumShopeeStock } = require('../services/marketplaceStockCheckServer.cjs');
const { DIVISOR } = require('../services/marketplaceSalesGroup.cjs');
const deployMiguel = require('../scripts/deploy-marketplace-stock-check.cjs');
const report = require('../services/agentsDailyReport.cjs');

const PHONE_CAT = '8b7c4852-c195-4527-8fd7-c3cc2debda42';
const TABLET_CAT = 'fd2b4b01-e8d7-4085-848e-18176aa58a66';
const acc = (id, extra = {}) => ({ id, sku: `ACC-${id}`, name: `Capa ${id}`, category_id: 'acessorios', track_inventory: 1, is_combo: 0, is_parent: 0, parent_id: null, stock_quantity: 5, bling_id: `B${id}`, status: 'active', ...extra });
const phone = (id, extra = {}) => acc(id, { sku: `CEL-${id}`, name: `Celular ${id}`, category_id: PHONE_CAT, bling_id: `B${id}`, ...extra });
const ctxOf = ({ products, targets = {}, bling = null, serial = [] }) => ({
  products: new Map(products.map((p) => [p.id, p])), targets: new Map(Object.entries(targets).map(([k, v]) => [k, { id: k, stock_quantity: v }])),
  blingBalances: bling ? new Map(Object.entries(bling)) : null, serialIds: new Set(serial), shopeeNames: { g1: 'Shopee G' } });
const L = (extra) => ({ canal: 'shopee', connection_id: 'primary', item_id: '100', model_id: '0', sku: 'ACC-p1', ativo: true, publicado: 5, product_id: 'p1', ...extra });

test('números: acessório com Bling diferente do MdV usa o Bling como real', () => {
  const n = core.stockNumbers({ product: acc('p1', { stock_quantity: 5 }), target: { stock_quantity: 5 }, bling: 3 });
  assert.equal(n.certo, 5); assert.equal(n.real, 3); assert.equal(n.fonte, 'bling'); assert.equal(n.mdv_diferente_bling, true);
});
test('números: reserva do TikTok (já na conta do sistema) continua descontada quando o Bling manda', () => {
  // stock 5, 1 reservado no TikTok → certo 4; Bling 3 → real 2
  const n = core.stockNumbers({ product: acc('p1'), target: { stock_quantity: 4 }, bling: 3 });
  assert.equal(n.real, 2);
});
test('números: celular e tablet seguem o MdV (aparelhos), o Bling só aparece', () => {
  const n = core.stockNumbers({ product: phone('c1', { stock_quantity: 9 }), target: { stock_quantity: 2 }, bling: 7, serial: true });
  assert.equal(n.real, 2); assert.equal(n.fonte, 'mdv_aparelhos'); assert.equal(n.bling, 7);
  assert.ok(core.isSerial({ id: 't1', category_id: TABLET_CAT }, new Set()));
  assert.ok(core.isSerial({ id: 'x', category_id: 'outra' }, new Set(['x'])), 'produto com aparelho em units também é serial');
});
test('números: kit usa a conta do sistema (menor componente), sem Bling; sem controle de estoque não compara', () => {
  assert.equal(core.stockNumbers({ product: acc('k1', { is_combo: 1 }), target: { stock_quantity: 1 }, bling: 50 }).real, 1);
  assert.equal(core.stockNumbers({ product: acc('s1', { track_inventory: 0 }), target: { stock_quantity: 999 } }).semControle, true);
});

test('anúncio com estoque maior que o real é o mais grave e propõe reenviar pelo caminho normal', () => {
  const { findings, conferidos } = core.auditListings([L({ publicado: 7 })], ctxOf({ products: [acc('p1')], targets: { p1: 5 }, bling: { Bp1: 5 } }));
  assert.equal(conferidos.total, 1);
  assert.equal(findings.length, 1);
  const f = findings[0];
  assert.equal(f.type, 'anuncio_acima'); assert.equal(f.severidade, 'erro'); assert.equal(f.canal_label, 'Shopee MV');
  assert.equal(f.prova.publicado, 7); assert.equal(f.prova.real, 5); assert.equal(f.prova.diferenca, 2);
  assert.match(f.proposta.texto, /Reenviar o estoque desse anúncio pelo caminho normal/);
  assert.match(f.proposta.texto, /marketplace-stock\/resync/);
});
test('Bling abaixo do MdV: anúncio que segue o MdV fica acima do real e a proposta manda acertar o MdV antes', () => {
  const { findings } = core.auditListings([L({ publicado: 5 })], ctxOf({ products: [acc('p1')], targets: { p1: 5 }, bling: { Bp1: 2 } }));
  assert.equal(findings[0].type, 'anuncio_acima');
  assert.equal(findings[0].proposta.acao, 'acertar_mdv_pelo_bling_e_reenviar');
  assert.match(findings[0].proposta.texto, /MdV está com 5 e o Bling com 2/);
});
test('anúncio zerado com estoque disponível = venda perdida', () => {
  const { findings } = core.auditListings([L({ canal: 'mercado_livre', connection_id: '', item_id: 'MLB1', model_id: '', publicado: 0 })],
    ctxOf({ products: [acc('p1')], targets: { p1: 5 }, bling: { Bp1: 5 } }));
  assert.equal(findings[0].type, 'anuncio_abaixo'); assert.equal(findings[0].severidade, 'atencao'); assert.equal(findings[0].canal_label, 'Mercado Livre');
});
test('anúncio menor (mas não zerado) fica como "conferir"', () => {
  const { findings } = core.auditListings([L({ publicado: 3 })], ctxOf({ products: [acc('p1')], targets: { p1: 5 } }));
  assert.equal(findings[0].type, 'anuncio_abaixo'); assert.equal(findings[0].severidade, 'conferir');
});
test('número igual não vira problema; anúncio pausado, Full e sem controle de estoque são ignorados', () => {
  const ctx = ctxOf({ products: [acc('p1'), acc('p2', { track_inventory: 0 })], targets: { p1: 5, p2: 999 } });
  const { findings, conferidos } = core.auditListings([L({ publicado: 5 }), L({ item_id: '2', publicado: 9, ativo: false }), L({ item_id: '3', publicado: 1, full: true }),
    L({ item_id: '4', product_id: 'p2', publicado: 3 })], ctx);
  assert.equal(findings.length, 0);
  assert.equal(conferidos.total, 3, 'pausado não conta como conferido');
});
test('anúncio ativo de produto inativo, de produto apagado e sem ligação', () => {
  const ctx = ctxOf({ products: [acc('p1', { status: 'inactive' })], targets: {} });
  const { findings } = core.auditListings([L({ publicado: 2 }), L({ item_id: '5', product_id: 'sumiu', publicado: 1 }), L({ item_id: '6', product_id: null, publicado: 4 }), L({ item_id: '7', product_id: null, publicado: 0 })], ctx);
  assert.deepEqual(findings.map((f) => f.type), ['anuncio_produto_inativo', 'anuncio_sem_cadastro', 'anuncio_sem_cadastro']);
  assert.equal(findings[0].severidade, 'erro');
  assert.equal(findings[1].prova.motivo, 'produto ligado não existe no MdV');
  assert.equal(findings[2].proposta.acao, 'ligar_anuncio');
});
test('Shopee G aparece com o nome certo e a chave separa loja, item e variação', () => {
  const { findings } = core.auditListings([L({ connection_id: 'g1', model_id: '77', publicado: 9 })], ctxOf({ products: [acc('p1')], targets: { p1: 5 } }));
  assert.equal(findings[0].canal_label, 'Shopee G');
  assert.equal(findings[0].key, 'anuncio_acima:shopee:g1:100:77');
});

test('filas: só acusa o que está parado (velho ou com muitas tentativas)', () => {
  const now = Date.parse('2026-12-02T15:00:00Z');
  const f = core.auditQueues({ now,
    tiktokOutbox: [{ product_id: 'p1', status: 'pending', attempts: 1, next_attempt_at: '2026-12-02 14:59:00', updated_at: '2026-12-02 14:59:00' },
      { product_id: 'p2', status: 'pending', attempts: 6, next_attempt_at: '2026-12-02 14:59:00', updated_at: '2026-12-02 14:00:00', last_error: 'sem armazém' }],
    shopeeGMoves: [{ order_sn: 'PED1', sku: 'ACC-1', op: 'S', status: 'error', attempts: 5, updated_at: '2026-12-01 10:00:00', error: 'SKU sem produto' }],
    blingInbox: [{ id: 'x', status: 'pending', received_at: '2026-12-02 13:00:00' }],
    mlSettings: { stock_sync_enabled: 0, access_token_ok: 1 } });
  assert.deepEqual(f.map((x) => x.key), ['fila_parada:tiktok_outbox', 'fila_parada:shopee_g_moves', 'fila_parada:bling_inbox', 'fila_parada:ml_envio_desligado']);
  assert.equal(f[0].prova.parados, 1);
  assert.equal(core.auditQueues({ now, tiktokOutbox: [{ status: 'pending', attempts: 0, updated_at: '2026-12-02 14:58:00' }] }).length, 0);
});

test('mensagens: primeira rodada é um resumo só, sem lista; nenhuma leva o divisor no fim (divisor-separado-v1: vai separado no envio)', () => {
  const s = core.summarize([{ type: 'anuncio_acima', canal_label: 'Shopee MV' }, { type: 'anuncio_abaixo', canal_label: 'TikTok Shop' }], { total: 10, por_canal: { 'Shopee MV': 6, 'TikTok Shop': 4 } });
  const first = core.firstMessage(s);
  assert.ok(!first.includes(DIVISOR));
  assert.match(first, /começou a conferir/); assert.match(first, /Anúncios conferidos: \*10\*/);
  assert.doesNotMatch(first, /🔴/);
  const news = core.newsMessage(Array.from({ length: 7 }, (_, i) => ({ type: 'anuncio_acima', diz: `caso ${i}`, prova: { publicado: 3, real: 1 } })));
  assert.ok(!news.includes(DIVISOR)); assert.match(news, /7 novidades/); assert.match(news, /e mais 2/);
  assert.ok(!core.dailyMessage(s, { novos: 1, resolvidos: 2 }).includes(DIVISOR));
});

test('Shopee: soma o estoque do vendedor; estoque da Shopee (Full) fica de fora', () => {
  assert.deepEqual(sumShopeeStock({ seller_stock: [{ stock: 2 }, { stock: 3 }] }), { publicado: 5, full: false });
  assert.equal(sumShopeeStock({ seller_stock: [], shopee_stock: [{ stock: 4 }] }).full, true);
  assert.equal(sumShopeeStock(null).publicado, null);
});

// ── Banco de mentira para o fluxo completo ──
function fakePool(tables) {
  const calls = [];
  return { calls, query: async (sql, params) => {
    calls.push(sql);
    if (/^\s*(CREATE|INSERT|UPDATE)/i.test(sql)) return [{ insertId: 1, affectedRows: 1 }];
    if (/FROM shopee_products/.test(sql)) return [tables.shopee || []];
    if (/FROM shopee_stock_extra_links/.test(sql)) return [tables.extra || []];
    if (/FROM mercado_livre_products/.test(sql)) return [tables.ml || []];
    if (/FROM mercado_livre_settings/.test(sql)) return [tables.mlSettings || [{ user_id: 'U1' }]];
    if (/FROM tiktok_shop_products/.test(sql)) return [tables.tiktok || []];
    if (/FROM shopee_shop_connections/.test(sql)) return [tables.conns || []];
    if (/FROM products/.test(sql)) return [tables.products || []];
    if (/FROM units/.test(sql)) return [tables.units || []];
    if (/FROM marketplace_stock_check_config/.test(sql)) return [tables.config || []];
    return [[]];
  } };
}
function fakeShopee(stockByRead) {
  let read = 0; const calls = [];
  const fn = async (path, conn, params) => {
    calls.push([path, conn, params]);
    if (path.endsWith('get_item_list')) return { response: { item: [{ item_id: 100 }, { item_id: 200 }], has_next_page: false } };
    if (path.endsWith('get_item_base_info')) {
      read += 1;
      const ids = String(params.item_id_list).split(',');
      return { response: { item_list: ids.map((id) => (id === '200' ? { item_id: 200, item_status: 'NORMAL', has_model: true, item_name: 'Capa com cor' }
        : { item_id: 100, item_status: 'NORMAL', has_model: false, item_sku: 'ACC-p1', item_name: 'Capa', stock_info_v2: { seller_stock: [{ stock: stockByRead[read - 1] }] } })) } };
    }
    if (path.endsWith('get_model_list')) return { response: { model: [{ model_id: 9, model_sku: 'ACC-p2', stock_info_v2: { seller_stock: [{ stock: 0 }] } }] } };
    throw new Error('rota inesperada ' + path);
  };
  return { fn, calls };
}

test('rodada: lê a Shopee em lote, liga pela variação, relê a divergência e só mantém o que continua', async () => {
  const products = [acc('p1'), acc('p2', { stock_quantity: 4 })];
  const pool = fakePool({ products, shopee: [{ connection_id: 'primary', shopee_item_id: 100, shopee_model_id: null, product_id: 'p1' },
    { connection_id: 'primary', shopee_item_id: 200, shopee_model_id: 9, product_id: 'p2' }] });
  // 1ª leitura: item 100 com 9 (acima); releitura: 5 (já acertou, era venda no caminho). Variação do item 200 zerada com 4 no MdV.
  const shopee = fakeShopee([9, 5]);
  const m = createMarketplaceStockChecker({ pool, readers: { shopee: shopee.fn }, sleep: async () => {}, confirmDelayMs: 0,
    loadTargets: async (ids) => ids.map((id) => ({ id, stock_quantity: products.find((p) => p.id === id).stock_quantity })),
    getBlingBalances: async () => new Map([['Bp1', 5], ['Bp2', 4]]) });
  const r = await m.sweep();
  assert.equal(r.conferidos.total, 2);
  assert.deepEqual(r.findings.map((f) => [f.type, f.item_id, f.confirmado]), [['anuncio_abaixo', '200', true]]);
  assert.ok(r.lidos.has('shopee:primary'));
  assert.ok(shopee.calls.every(([p]) => /get_item_list|get_item_base_info|get_model_list/.test(p)), 'só chamadas de leitura');
  const base = shopee.calls.filter(([p]) => p.endsWith('get_item_base_info'));
  assert.equal(base[0][2].item_id_list, '100,200', 'em lote');
});

test('rodada: erro de leitura de um canal não derruba os outros e fica registrado', async () => {
  const products = [acc('p1')];
  const pool = fakePool({ products, ml: [{ product_id: 'p1', item_id: 'MLB1', variation_id: '' }] });
  const m = createMarketplaceStockChecker({ pool, sleep: async () => {}, confirmDelayMs: 0,
    readers: { shopee: async () => { throw new Error('Shopee fora'); },
      ml: async (path) => (path.startsWith('/users/') ? (path.includes('scroll_id') ? { results: [] } : { results: ['MLB1'], scroll_id: 's1' })
        : { id: 'MLB1', status: 'active', title: 'Capa', available_quantity: 5, attributes: [{ id: 'SELLER_SKU', value_name: 'ACC-p1' }] }) },
    loadTargets: async (ids) => ids.map((id) => ({ id, stock_quantity: 5 })) });
  const r = await m.sweep();
  assert.match(r.erros['shopee:primary'], /Shopee fora/);
  assert.ok(r.lidos.has('mercado_livre:'));
  assert.equal(r.findings.length, 0);
});

test('TikTok: SKU do vendedor liga ao produto filho, como no envio de estoque', async () => {
  const products = [acc('pai', { is_parent: 1 }), acc('f1', { parent_id: 'pai', sku: 'F1' }), acc('f2', { parent_id: 'pai', sku: 'F2' })];
  const pool = fakePool({ products, tiktok: [{ product_id: 'pai', tiktok_product_id: 'TT1', tiktok_sku_id: 'S1', status: 'ACTIVATE' }] });
  const m = createMarketplaceStockChecker({ pool, sleep: async () => {}, confirmDelayMs: 0,
    readers: { tiktok: async () => ({ id: 'TT1', status: 'ACTIVATE', skus: [{ id: 'S1', seller_sku: 'F1', inventory: [{ warehouse_id: 'w', quantity: 5 }] },
      { id: 'S2', seller_sku: 'f2', inventory: [{ warehouse_id: 'w', quantity: 8 }] }] }) },
    loadTargets: async (ids) => ids.map((id) => ({ id, stock_quantity: 5 })) });
  const r = await m.sweep();
  assert.deepEqual(r.findings.map((f) => [f.type, f.product_id, f.canal_label]), [['anuncio_acima', 'f2', 'TikTok Shop']]);
});

test('patch do deploy: acrescenta o bloco uma vez, logo depois da Estela, e recusa server.js sem as funções', () => {
  const fns = ['getShopeeStockTargetsForProductIds', 'getShopeeCatalogCredentialsVps', 'shopeeCatalogGetVps', 'encodeShopeeCatalogParamsVps', 'loadTikTokShopOAuthSettingsVps',
    'loadTikTokShopRemoteProductVps', 'getValidBlingAccessTokenForReconcileVps', 'fetchAllBlingStocksForReconcileVps', 'getRemoteStockProductIdVps', 'getRemoteStockEntryValueVps', 'requireAdminBearerToken'];
  const src = `${fns.map((f) => `async function ${f}() {}`).join('\n')}\nconst marketplaceSalesGroupVps = {};\nstockAuditorVps.start();\nfim();\n`;
  const out = deployMiguel.patch(src);
  assert.equal(out.split(deployMiguel.MARK).length - 1, 1);
  assert.ok(out.indexOf('stockAuditorVps.start();') < out.indexOf('marketplaceStockCheckVps.start();'));
  assert.match(out, /setMiguel\(marketplaceStockCheckVps\)/);
  assert.match(out, /marketplaceSalesGroupVps\.notice\(text\)/);
  assert.equal(deployMiguel.patch(out), out, 'idempotente');
  assert.throws(() => deployMiguel.patch(src.replace('async function shopeeCatalogGetVps() {}', '')), /shopeeCatalogGetVps/);
  assert.throws(() => deployMiguel.patch('nada aqui'), /âncora/);
  assert.doesNotMatch(deployMiguel.BLOCK, /update_stock|inventory\/update|method: 'PUT'|method: 'POST'/, 'o bloco não escreve em marketplace');
});

test('o Miguel nunca chama escrita de estoque (nem no código do servidor)', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '../services/marketplaceStockCheckServer.cjs'), 'utf8');
  assert.doesNotMatch(src, /update_stock|inventory\/update|method:\s*'(PUT|POST|PATCH)'|\/estoques'/);
  assert.doesNotMatch(src, /UPDATE (products|units|shopee_products|mercado_livre_products|tiktok_shop_products)\b/);
});

test('relatório dos agentes: miguel null sem registro, números com registro, erro protegido', async () => {
  const pool = { query: async () => { const e = new Error("Table doesn't exist"); e.code = 'ER_NO_SUCH_TABLE'; throw e; } };
  const api = report.createAgentsDailyReport({ pool, now: () => Date.parse('2026-12-02T15:00:00Z') });
  report.setMiguel(null);
  assert.equal((await api.relatorio({ dia: '2026-12-02' })).miguel, null);
  report.setMiguel({ dailyNumbers: async (dia) => ({ agente: 'Miguel do Mercado', dia, verificacoes: 2, anuncios_conferidos: 120,
    problemas_por_tipo: { anuncio_acima: 3, fila_parada: 1 }, ultima_rodada: '2026-12-02 14:00:00' }) });
  const r = await api.relatorio({ dia: '2026-12-02' });
  assert.equal(r.miguel.verificacoes, 2); assert.equal(r.miguel.problemas, 4); assert.equal(r.miguel.trabalhou, true);
  assert.match(r.miguel.frase, /Miguel conferiu 120 anúncios em 2 rodadas; 4 problemas abertos \(3 acima do real, 1 fila parada\)/);
  report.setMiguel({ dailyNumbers: async () => { throw new Error('banco fora'); } });
  const e = await api.relatorio({ dia: '2026-12-02' });
  assert.equal(e.miguel.estado, 'erro'); assert.ok(e.marta, 'marta continua');
  report.setMiguel(null);
});

test('propostas: formato único; só "reenviar" vira ação, o resto é aviso; id estável', () => {
  const ctx = ctxOf({ products: [acc('p1'), acc('p3', { status: 'inactive' })], targets: { p1: 5 }, bling: { Bp1: 5 } });
  const { findings } = core.auditListings([L({ publicado: 8 }), L({ item_id: '9', product_id: 'p3', publicado: 1 })], ctx);
  const ps = core.propostas(findings);
  assert.equal(ps.length, 2);
  const [a, b] = ps;
  for (const k of ['id', 'agente', 'tipo', 'produto', 'anuncio', 'resumo', 'prova', 'acao', 'desfazivel', 'risco']) assert.ok(k in a, k);
  assert.equal(a.agente, 'miguel'); assert.equal(a.tipo, 'anuncio_acima');
  assert.equal(a.acao.tipo, 'reenviar_estoque_anuncio'); assert.deepEqual(a.acao.parametros.product_ids, ['p1']);
  assert.equal(a.anuncio.item_id, '100'); assert.match(a.resumo, /anúncio 8, certo 5/);
  assert.equal(a.id, core.propostas(findings)[0].id, 'id estável');
  assert.equal(b.tipo, 'anuncio_produto_inativo'); assert.equal(b.acao, null); assert.ok(b.aviso);
  // MdV diferente do Bling: reenviar não resolve, então é aviso.
  const d = core.auditListings([L({ publicado: 5 })], ctxOf({ products: [acc('p1')], targets: { p1: 5 }, bling: { Bp1: 2 } })).findings;
  assert.equal(core.propostas(d)[0].acao, null);
  assert.ok(!require('node:fs').readFileSync(require('node:path').join(__dirname, '../services/marketplaceStockCheckServer.cjs'), 'utf8').includes('/aplicar'), 'sem rota de aplicar');
});

// ml-teto-v1 (09/12/2026): anúncio de combo com teto (até 3 por cor): o certo no anúncio é o menor entre o real e o teto
test('ml-teto-v1: anúncio com teto 3 e estoque 6 mostrando 3 está certo; mostrando 6 fica acima', () => {
  const ML = (pub) => L({ canal: 'mercado_livre', connection_id: '', item_id: 'MLB1', model_id: '', publicado: pub, teto: 3 });
  const ctx = ctxOf({ products: [acc('p1', { stock_quantity: 6 })], targets: { p1: 6 }, bling: { Bp1: 6 } });
  assert.equal(core.auditListings([ML(3)], ctx).findings.length, 0);
  const f = core.auditListings([ML(6)], ctx).findings[0];
  assert.equal(f.type, 'anuncio_acima'); assert.equal(f.prova.real, 3); assert.equal(f.prova.teto_do_anuncio, 3);
  assert.equal(core.auditListings([ML(2)], ctxOf({ products: [acc('p1', { stock_quantity: 2 })], targets: { p1: 2 }, bling: { Bp1: 2 } })).findings.length, 0); // abaixo do teto: o real
});
test('ml-teto-v1: o envio do Bling para o ML e a publicação da Lia respeitam o teto do vínculo', () => {
  const fs = require('node:fs');
  const srv = fs.readFileSync(require.resolve('../services/mercadoLivreServer.cjs'), 'utf8');
  assert.match(srv, /const qtd = Number\.isInteger\(teto\) && teto >= 0 \? Math\.min\(availableQuantity, teto\) : availableQuantity;/);
  const lia = fs.readFileSync(require.resolve('../services/agentMercadoLivrePublish.cjs'), 'utf8');
  assert.match(lia, /ALTER TABLE mercado_livre_products ADD COLUMN max_quantity INT NULL/);
  assert.match(lia, /Number\(c\.produto\.combo_filhos\) > 1\) \/\/ ml-teto-v1/);
});
