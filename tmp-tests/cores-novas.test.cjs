// cores-novas-v1 (30/12/2026, capa CSRC855G): cor nova da Entrada entra sozinha no anúncio que a família já tem.
process.env.MDV_TESTE = '1';
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs');
const { createCoresNovas, travaDeCusto, anuncioIrmaoMl, nomeSemCor, skusTikTok } = require('../services/coresNovas.cjs');
const { createAgentShopee } = require('../services/agentShopeeDraft.cjs');
const { patch } = require('../scripts/deploy-cores-novas.cjs');

const prod = (id, sku, cor, extra = {}) => ({ id, sku, name: `Capa Cor:${cor}`, ean: '7900088125134', parent_id: 'pai', status: 'active', stock_quantity: 1, price_cost: 487, price_retail: 1490, category_id: 'c1',
  images: `["https://x/${id}.png"]`, specs: JSON.stringify({ color: cor }), description: '<p>Capa macia</p><p>Cor certa</p>', is_parent: 0, is_combo: 0, is_virtual: 0, is_gift: 0, brand_name: '', ...extra });
const itemMl = { id: 'MLB1', status: 'active', family_name: 'Capa X', category_id: 'MLB5095', price: 28.59, currency_id: 'BRL', listing_type_id: 'gold_special', condition: 'new', channels: ['marketplace'],
  shipping: { mode: 'me2', free_shipping: false, local_pick_up: false }, sale_terms: [{ id: 'WARRANTY_TIME', value_name: '90 dias' }, { id: 'MANUFACTURING_TIME', value_name: '1' }],
  attributes: [{ id: 'BRAND', value_id: '7', value_name: 'LCX' }, { id: 'COLOR', value_id: '1', value_name: 'Preto' }, { id: 'GTIN', value_name: '1' }, { id: 'SELLER_SKU', value_name: 'C-PRE' }, { id: 'LINE', value_id: '-1', value_name: null }] };

test('trava de custo: a cor nova só entra se não custar mais que as irmãs (folga de 5%)', () => {
  assert.equal(travaDeCusto({ price_cost: 487 }, [{ price_cost: 600 }]), null);
  assert.match(travaDeCusto({ price_cost: 700 }, [{ price_cost: 600 }]), /maior/);
  assert.match(travaDeCusto({ price_cost: 700 }, [{ price_cost: 0 }]), /sem custo/);
});
test('ML: o irmão copia família, preço, tipo e garantia; troca cor, SKU, EAN e fotos', () => {
  const { corpo } = anuncioIrmaoMl(itemMl, prod('n', 'C-ROX', 'Roxo'));
  assert.equal(corpo.family_name, 'Capa X'); assert.equal(corpo.price, 28.59); assert.equal(corpo.listing_type_id, 'gold_special');
  const a = Object.fromEntries(corpo.attributes.map((x) => [x.id, x.value_name])); assert.equal(a.COLOR, 'Roxo'); assert.equal(a.SELLER_SKU, 'C-ROX'); assert.equal(a.GTIN, '7900088125134'); assert.equal(a.BRAND, 'LCX');
  assert.equal(corpo.attributes.filter((x) => x.id === 'COLOR').length, 1); assert.deepEqual(corpo.sale_terms.map((x) => x.id), ['WARRANTY_TIME']);
  assert.match(anuncioIrmaoMl({ ...itemMl, family_name: null }, prod('n', 'C', 'Roxo')).motivo, /família/);
  assert.match(anuncioIrmaoMl(itemMl, prod('n', 'C', '')).motivo, /cor/);
});
test('ML (KA-611, 30/12): a cor e o SKU da irmã não passam para a cor nova', () => {
  assert.equal(nomeSemCor('Mouse Kapbom Ka-611 6 Botões Usb Azul', ['Azul', 'Cinza']), 'Mouse Kapbom Ka-611 6 Botões Usb');
  assert.equal(nomeSemCor('Capa Azul Claro X', ['Azul Claro']), 'Capa X'); assert.equal(nomeSemCor('Capa de Silicone', ['Preto']), 'Capa de Silicone');
  const { corpo } = anuncioIrmaoMl({ ...itemMl, family_name: 'Mouse Gamer Usb Azul', attributes: [{ id: 'MODEL', value_name: 'KA-611AZL' }] }, prod('n', 'KA-611PRE', 'Preto'), { cores: ['Azul'], skus: ['KA-611AZL'], skuPai: 'KA-611' });
  assert.equal(corpo.family_name, 'Mouse Gamer Usb'); assert.equal(corpo.attributes.find((a) => a.id === 'MODEL').value_name, 'KA-611');
});
const skuTT = (id, sku, cor) => ({ id, seller_sku: sku, price: { currency: 'BRL', sale_price: '19.9' }, inventory: [{ quantity: 2, warehouse_id: 'w' }], sales_attributes: [{ id: 'cor', name: 'Cor', value_id: `v${id}`, value_name: cor }] });
test('TikTok: manda a lista inteira, a cor nova com o mesmo preço; foto em todas as cores ou em nenhuma', () => {
  const r = skusTikTok({ skus: [skuTT('1', 'C-PRE', 'Preto')] }, [prod('n', 'C-ROX', 'Roxo')], (s) => `uri-${s}`);
  assert.equal(r.skus.length, 2); assert.equal(r.skus[0].id, '1'); assert.equal(r.skus[1].id, undefined); assert.equal(r.skus[1].price.amount, '19.9');
  assert.deepEqual(r.skus.map((s) => s.sales_attributes[0].sku_img.uri), ['uri-C-PRE', 'uri-C-ROX']); assert.equal(r.skus[1].inventory[0].quantity, 1);
  const s = skusTikTok({ skus: [skuTT('1', 'C-PRE', 'Preto')] }, [prod('n', 'C-ROX', 'Roxo')], (x) => (x === 'C-ROX' ? 'u' : null)); assert.ok(s.skus.every((x) => !x.sales_attributes[0].sku_img));
  assert.match(skusTikTok({ skus: [{ ...skuTT('1', 'A', 'x'), sales_attributes: [{ name: 'Cor' }, { name: 'Tamanho' }] }] }, [], () => null).motivo, /só por cor/);
});

function cenario({ custoNova = 487, mlFalha = 0, existeNoMl = false, encerradoNoMl = false, naoPostar = false, todasNoTikTok = false } = {}) {
  const pai = prod('pai', 'C', '', { parent_id: null, is_parent: 1 }), velha = prod('v', 'C-PRE', 'Preto', { price_cost: 600 }), nova = prod('n', 'C-ROX', 'Roxo', { price_cost: custoNova });
  const estado = new Map(); const shopee = [{ product_id: 'v', connection_id: 'primary', shopee_item_id: 5 }]; const mls = [{ product_id: 'v', item_id: 'MLB1' }]; const avisos = [], mlPosts = [], ttPosts = [], rotas = []; let falhas = mlFalha;
  const pool = { async query(sql, p = []) {
    if (/^CREATE/.test(sql)) return [{}];
    if (/FROM products p WHERE p.parent_id IS NOT NULL/.test(sql)) return [[nova]];
    if (/FROM products p WHERE p.parent_id = \? OR p.id/.test(sql)) return [[pai, velha, nova]];
    if (/SELECT product_id, liberado FROM marketplace_nao_postar/.test(sql)) return [naoPostar ? [{ product_id: 'n', liberado: 0 }] : []];
    if (/SELECT id, name, parent_id FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capinhas', parent_id: null }]];
    if (/SELECT product_id, connection_id, shopee_item_id/.test(sql)) return [shopee];
    if (/SELECT product_id FROM shopee_products/.test(sql)) return [shopee.filter((x) => p[1].includes(x.product_id))];
    if (/SELECT product_id, item_id FROM mercado_livre_products/.test(sql)) return [mls];
    if (/^INSERT IGNORE INTO mercado_livre_products/.test(sql)) { if (!mls.some((x) => x.product_id === p[0] && x.item_id === p[1])) mls.push({ product_id: p[0], item_id: p[1] }); return [{}]; }
    if (/FROM tiktok_shop_products/.test(sql)) return [[{ tiktok_product_id: '77', status: 'ACTIVATE' }]];
    if (/^INSERT INTO mdv_cores_novas/.test(sql)) { const k = `${p[0]}|${p[1]}`; const a = estado.get(k); estado.set(k, { product_id: p[0], canal: p[1], estado: p[2], tentativas: p[2] === 'erro' ? (a?.tentativas || 0) + 1 : 0, atualizado_em: new Date() }); return [{}]; }
    if (/SELECT tentativas FROM mdv_cores_novas/.test(sql)) return [[estado.get(`${p[0]}|${p[1]}`)]];
    if (/FROM mdv_cores_novas/.test(sql)) return [[...estado.values()]];
    return [[]];
  } };
  const resp = (o) => ({ json: async () => o });
  const ml = async (path, opt) => {
    if (path === '/users/me') return resp({ id: 1 }); if (/items\/search/.test(path)) return resp({ results: existeNoMl || encerradoNoMl ? ['MLB9'] : [] }); if (path === '/items/MLB9') return resp({ status: encerradoNoMl ? 'closed' : 'active' }); if (path === '/items/MLB1') return resp(itemMl);
    if (path === '/items') { mlPosts.push(JSON.parse(opt.body)); if (falhas-- > 0) throw new Error('ML 500'); return resp({ id: 'MLB2', permalink: 'https://ml/2' }); } return resp({});
  };
  const tiktok = async (o) => { if (o.method === 'GET') return { data: { skus: [skuTT('1', 'C-PRE', 'Preto'), ...(todasNoTikTok ? [skuTT('2', 'C-ROX', 'Roxo')] : [])], audit: { status: 'APPROVED' } } }; ttPosts.push(o); return { data: { skus: o.body.skus } }; };
  const api = createCoresNovas({ pool, ml, tiktok, fotoTikTok: async (u) => `tt:${u}`, logger: { info() {}, warn() {}, error() {} } });
  const app = { get() {}, post() {}, inject: async ({ url, payload }) => { const b = JSON.parse(payload || '{}'); rotas.push([url, b]); if (/alert/.test(url)) avisos.push(b); if (/familia\/publicar/.test(url)) { shopee.push({ product_id: 'n', connection_id: 'primary', shopee_item_id: 5 }); return { statusCode: 200, body: JSON.stringify({ atualizados: [{ link: 'https://s/5' }] }) }; } return { statusCode: 200, body: '{}' }; } };
  api.register(app, { authorize: () => true });
  return { api, avisos, mlPosts, ttPosts, rotas, mls, estado };
}
test('a cor nova vai para os 3 canais uma vez só e sai 1 aviso de resultado', async () => {
  const c = cenario(); const r = await c.api.rodar();
  assert.deepEqual(r.familias[0].feitas.map((x) => x.canal), ['shopee:primary', 'ml', 'tiktok']);
  assert.equal(c.mlPosts.length, 1); assert.equal(c.ttPosts.length, 1); assert.equal(c.avisos.length, 1); assert.equal(c.avisos[0].grupo, 'resultados');
  assert.equal(c.rotas.find(([u]) => /familia\/publicar/.test(u))[1].manterPreco, true);
  assert.equal((await c.api.rodar()).familias.length, 0, 'na rodada seguinte não repete'); assert.equal(c.mlPosts.length, 1);
});
test('ML: anúncio que já existe com o SKU é só ligado, nunca duplicado', async () => { const c = cenario({ existeNoMl: true }); await c.api.rodar(); assert.equal(c.mlPosts.length, 0); assert.ok(c.mls.some((x) => x.item_id === 'MLB9')); });
test('TikTok: cor que já está no anúncio não é regravada nem avisada', async () => {
  const c = cenario({ todasNoTikTok: true }); const r = await c.api.rodar(); assert.equal(c.ttPosts.length, 0); assert.equal(r.familias[0].feitas.some((x) => x.canal === 'tiktok'), false); assert.equal(c.estado.get('n|tiktok').estado, 'publicado');
});
test('ML: anúncio encerrado com o SKU não conta como existente', async () => { const c = cenario({ encerradoNoMl: true }); await c.api.rodar(); assert.equal(c.mlPosts.length, 1); assert.equal(c.mls.some((x) => x.item_id === 'MLB9'), false); });
test('produto na lista "não postar" do dono fica fora', async () => {
  const c = cenario({ naoPostar: true }); assert.equal((await c.api.rodar()).familias.length, 0);
});
test('custo maior que o das irmãs: não publica em lugar nenhum e avisa o dono uma vez', async () => {
  const c = cenario({ custoNova: 900 }); await c.api.rodar(); await c.api.rodar();
  assert.equal(c.mlPosts.length + c.ttPosts.length, 0); assert.equal(c.rotas.some(([u]) => /familia\/publicar/.test(u)), false); assert.equal(c.avisos.length, 1); assert.equal(c.avisos[0].grupo, 'precisa');
});
test('falha: tenta de novo sozinho e só avisa na 3ª', async () => {
  const c = cenario({ mlFalha: 9 }); await c.api.rodar(); await c.api.rodar(); assert.equal(c.avisos.filter((x) => x.grupo === 'precisa').length, 0);
  await c.api.rodar(); assert.equal(c.avisos.filter((x) => x.grupo === 'precisa').length, 1); await c.api.rodar(); assert.equal(c.mlPosts.length, 3, 'para por 1 dia');
});

function shopeeComPromo({ promoTipo = 'Bundle Deal', addFalha = false, recriarFalha = false, metade = false } = {}) {
  const f = (id, sku, cor) => ({ ...prod(id, sku, cor), company_id: 'co', weight_kg: 0.05, dimensions: null, combo_filhos: 0, combo_escolha: 0, combo_estoque: 0, brand_name: '', description: '<p>Capa de silicone macia com proteção de câmera e toque aveludado.</p>' });
  const filhos = { v: f('v', 'C-PRE', 'Preto'), n: f('n', 'C-ROX', 'Roxo') }; const pausadas = []; const passos = []; let emPromo = true; let modelos = [{ model_id: 1, model_sku: 'C-PRE', tier_index: [0], price_info: [{ original_price: 22.9 }] }]; let add, nova; const ligados = [{ sku: 'C-PRE', shopee_item_id: 777, product_id: 'v' }];
  const pool = { query: async (sql, p) => {
    if (/SELECT id, sku, name, is_parent FROM products WHERE id = \?/.test(sql)) return [[{ id: 'pai', sku: 'C', name: 'Capa de silicone X', is_parent: 1 }]];
    if (/WHERE parent_id = \? AND status = 'active'/.test(sql)) return [[{ id: 'v' }, { id: 'n' }]];
    if (/FROM products p WHERE p.id/.test(sql)) return [[filhos[p[0]]]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: 'Capas', parent_id: null }]];
    if (/SELECT connection_id, shopee_item_id FROM shopee_products WHERE product_id = \?/.test(sql)) return [[{ connection_id: 'primary', shopee_item_id: 777 }]];
    if (/SELECT DISTINCT p.sku, s.shopee_item_id/.test(sql)) return [ligados];
    if (/^INSERT INTO mdv_shopee_promo_pausada/.test(sql)) { pausadas.push({ id: pausadas.length + 1, connection_id: p[0], item_id: p[1], dados: p[2], resultado: null }); return [{ insertId: pausadas.length }]; }
    if (/^UPDATE mdv_shopee_promo_pausada SET resolvida_em/.test(sql)) { Object.assign(pausadas[p[1] - 1], { resolvida: true, resultado: p[0] }); return [{}]; }
    if (/FROM mdv_shopee_promo_pausada/.test(sql)) return [pausadas.filter((x) => !x.resolvida)];
    return [[]];
  } };
  const opcoes = [{ option: 'Preto', image: { image_id: 'a' } }, ...(metade ? [{ option: 'Roxo', image: { image_id: 'b' } }] : [])];
  const shopee = async (_c, _m, path, corpo) => {
    const x = path.split('/').pop();
    if (x === 'get_item_base_info') return { response: { item_list: [{ item_id: 777, category_id: 100490, attribute_list: [] }] } };
    if (x === 'get_model_list') return { response: { tier_variation: [{ name: 'Cor', option_list: opcoes }], model: modelos } };
    if (x === 'get_item_promotion') return { response: { success_list: [{ item_id: 777, promotion: emPromo ? [{ promotion_type: promoTipo, promotion_id: 9, promotion_staging: 'ongoing' }] : [] }] } };
    if (x === 'get_bundle_deal') return { response: { bundle_deal_id: 9, name: 'Capa leve 2/3', start_time: 1, end_time: 9e9, purchase_limit: 10, bundle_deal_rule: { rule_type: 1, min_amount: 2, fix_price: 38.07, additional_tiers: [{ min_amount: 3, fix_price: 54.25 }] } } };
    if (x === 'get_bundle_deal_item') return { response: { item_list: [{ item_id: 777 }] } };
    if (x === 'get_attribute_tree') return { response: {} }; // só leitura
    passos.push(x);
    if (x === 'end_bundle_deal') { emPromo = false; return { response: {} }; }
    if (x === 'add_model') { add = corpo; if (emPromo) return { error: 'product.error_cannt_init_tier_in_promotion', message: 'has promotion' }; if (addFalha) return { error: 'x', message: 'falhou' }; modelos = [...modelos, { model_id: 2, model_sku: 'C-ROX', tier_index: [1] }]; return { response: {} }; }
    if (x === 'add_bundle_deal') { nova = corpo; return recriarFalha ? { error: 'e', message: 'fora do ar' } : { response: { bundle_deal_id: 10 } }; }
    if (x === 'add_bundle_deal_item') return { response: { success_list: [777], failed_list: [] } };
    return { response: {} };
  };
  process.env.MDV_PROMO_CAPAS = '/nao/existe.json';
  const ag = createAgentShopee({ pool, shopee, uploadImages: async ({ images }) => [`img:${images[0]}`], pausaPromoMs: 0, fetchImpl: async () => ({ ok: false, headers: new Map() }) });
  return { ag, passos, pausadas, ver: () => ({ add, nova }), publicar: () => ag.publicarKitFamilia({ parentId: 'pai', tipo: 'variacao', manterPreco: true, contas: ['primary'], aprovacao: { por: 'x', em: 'y' } }) };
}
test('Shopee: tira da promoção, põe a cor pelo preço do anúncio e recria a promoção igual', async () => {
  const s = shopeeComPromo(); const r = await s.publicar();
  assert.deepEqual(r.erros, []); assert.deepEqual(r.atualizados[0].coresNovas, ['Roxo']);
  assert.deepEqual(s.passos, ['end_bundle_deal', 'update_tier_variation', 'add_model', 'add_bundle_deal', 'add_bundle_deal_item']);
  assert.equal(s.ver().add.model_list[0].original_price, 22.9, 'preço do anúncio, não o da loja (14,90)');
  assert.equal(s.ver().nova.fix_price, 38.07); assert.deepEqual(s.ver().nova.additional_tiers, [{ min_amount: 3, fix_price: 54.25 }]); assert.equal(s.ver().nova.end_time, 9e9); assert.match(s.pausadas[0].resultado, /recriada 10/);
});
test('Shopee: opção criada sem modelo (rodada que parou no meio) não conta como família completa', async () => {
  const s = shopeeComPromo({ metade: true }); const r = await s.publicar();
  assert.deepEqual(r.atualizados[0].coresNovas, ['Roxo']); assert.deepEqual(s.ver().add.model_list[0].tier_index, [1]); assert.equal(s.passos.includes('update_tier_variation'), false);
});
test('Shopee: erro ao pôr a cor também devolve a promoção; promoção que não voltou é recriada na próxima rodada', async () => {
  const s = shopeeComPromo({ addFalha: true }); const r = await s.publicar(); assert.equal(r.erros.length, 1); assert.ok(s.passos.includes('add_bundle_deal')); assert.match(s.pausadas[0].resultado, /recriada/);
  const t = shopeeComPromo({ recriarFalha: true }); const r2 = await t.publicar(); assert.match(r2.erros[0].motivo, /não voltou/); assert.equal(t.pausadas[0].resolvida, undefined); assert.equal((await t.ag.promocoesPendentes()).pendentes, 1);
});
test('Shopee: outro tipo de promoção não é mexido (a cor espera)', async () => { const s = shopeeComPromo({ promoTipo: 'Flash Sale' }); const r = await s.publicar(); assert.match(r.pulados[0].motivo, /Flash Sale/); assert.deepEqual(s.passos, []); });

test('deploy: o bloco entra uma vez no server.js', () => {
  const base = 'async function callTikTokShopOpenApiVps async function loadTikTokShopOAuthSettingsVps async function uploadTikTokDraftImagesVps async function syncMarketplaceStockAfterLocalMutationVps botMonitorApiVps agent-shopee-v1\n// kits-auto-v2: kit aprovado pelo dono\n';
  const um = patch(base); assert.equal(patch(um), um); assert.equal(um.split('createCoresNovas').length, 2); assert.throws(() => patch('x'), /âncora/);
});
test('a tela da Entrada só cria as cores que faltam e o ML não anuncia a cor nova avulsa', () => {
  const tela = fs.readFileSync(require.resolve('../components/entrada/ConferenciaBlingPanel.tsx'), 'utf8'); assert.match(tela, /keepExisting: soNovas/); assert.match(tela, /familiaNoMdv/);
  assert.match(fs.readFileSync(require.resolve('../services/agentMercadoLivreDraft.cjs'), 'utf8'), /irma\.parent_id = p\.parent_id/);
});
