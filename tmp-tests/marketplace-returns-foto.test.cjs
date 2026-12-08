'use strict';
// devolucao-foto-v1 (08/12/2026): cada item da devolução com a foto do produto (a do pai se a variação não tiver),
// o link do produto no site e o link do anúncio no canal do pedido. Sem foto = sem imagem (não quebra).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createMarketplaceReturns } = require('../services/marketplaceReturns.cjs');

const G = '9e06ff3a-bd94-4999-8b61-d1bfc123315f';
const venda = (channel, connection_id, external_id, items) => ({ channel, connection_id, external_id, status: 'cancelled', occurred_at: '2026-12-08T00:00:00.000Z',
  sale_json: JSON.stringify({ details: { items } }) });
const PRODUTOS = [
  { id: 'p1', sku: 'SG8P', slug: 'switch-gigabit-8-portas', parent_id: null, images: JSON.stringify(['https://api.x/img-3.png', 'https://api.x/2.webp']), image_url: null },
  { id: 'v1', sku: 'CAPAAZ', slug: 'capa-azul', parent_id: 'pai1', images: '[]', image_url: '' },
  { id: 'pai1', sku: 'CAPA', slug: 'capa', parent_id: null, images: JSON.stringify([{ url: 'https://api.x/capa.webp' }]), image_url: null },
  { id: 'b64', sku: 'B64', slug: '', parent_id: null, images: JSON.stringify(['data:image/jpeg;base64,AAAA']), image_url: null },
];

function mundo(vendas, { falhaProdutos = false } = {}) {
  const sqls = [];
  const pool = { query: async (sql, a = []) => {
    const s = sql.replace(/\s+/g, ' ').trim(); sqls.push(s);
    assert.doesNotMatch(s, /SELECT \*/, 'nada de SELECT *');
    assert.doesNotMatch(s, /token/i, 'não lê tokens');
    if (/^CREATE TABLE/.test(s)) return [{}];
    if (/FROM shopee_shop_connections WHERE seller_type/.test(s)) return [[{ id: G, display_name: 'Shopee PF' }]];
    if (/FROM marketplace_sales_cache WHERE external_id = \?/.test(s)) return [vendas.filter((v) => v.external_id === a[0] && (!a[1] || v.channel === a[1]))];
    if (/FROM marketplace_sales_cache/.test(s)) return [[]];
    if (/FROM products WHERE sku IN/.test(s)) { if (falhaProdutos) throw new Error('db fora'); return [PRODUTOS.filter((p) => a[0].includes(p.sku))]; }
    if (/FROM products WHERE id IN/.test(s)) return [PRODUTOS.filter((p) => a[0].includes(p.id))];
    if (/FROM products WHERE sku = \?/.test(s)) return [[{ id: `x-${a[0]}`, name: a[0], bling_id: '1' }]];
    if (/FROM units/.test(s)) return [[undefined]];
    if (/FROM mercado_livre_products/.test(s)) return [[{ product_id: 'p1', item_id: 'MLB7460184582' }, { product_id: 'pai1', item_id: 'MLB123' }].filter((r) => a[0].includes(r.product_id))];
    if (/FROM company_settings/.test(s)) return [[{ shopee_shop_id: '555' }]];
    if (/FROM shopee_shop_connections WHERE id = \?/.test(s)) return [[{ shopee_shop_id: '1063100526' }]];
    if (/FROM shopee_products/.test(s)) return [[{ product_id: 'p1', shopee_item_id: 999 }].filter(() => a[0] === G || a[0] === 'primary')];
    if (/FROM tiktok_shop_products/.test(s)) return [[{ product_id: 'p1', tiktok_product_id: '1736728648614250224' }]];
    if (/FROM shopee_g_stock_moves/.test(s)) return [[]];
    if (/FROM marketplace_cancel_moves/.test(s)) return [[undefined]];
    if (/FROM marketplace_returns/.test(s)) return [[]];
    throw new Error(`sql não previsto: ${s}`);
  } };
  return { sqls, r: createMarketplaceReturns({ pool, logger: { warn() {}, error() {} } }) };
}

test('ML: foto principal, link do site e permalink do anúncio; variação sem foto usa a do pai', async () => {
  const w = mundo([venda('mercado_livre', '', '2000019711574184', [
    { sku: 'SG8P', name: 'Switch', quantity: 1, image_url: '' },
    { sku: 'CAPAAZ', name: 'Capa azul', quantity: 1 },
    { sku: 'SEMCAD', name: 'Sem cadastro', quantity: 1, image_url: 'https://http2.mlstatic.com/x.jpg' },
    { sku: 'B64', name: 'Base64', quantity: 1 },
  ])]);
  const [p] = (await w.r.buscar('ML2000019711574184')).pedidos;
  const it = Object.fromEntries(p.itens.map((i) => [i.sku, i]));
  assert.equal(it.SG8P.foto, 'https://api.x/img-3.png');
  assert.equal(it.SG8P.link, '/produto/switch-gigabit-8-portas');
  assert.equal(it.SG8P.anuncio, 'https://produto.mercadolivre.com.br/MLB-7460184582');
  assert.equal(it.CAPAAZ.foto, 'https://api.x/capa.webp', 'variação sem foto = foto do pai');
  assert.equal(it.CAPAAZ.link, '/produto/capa-azul');
  assert.equal(it.CAPAAZ.anuncio, 'https://produto.mercadolivre.com.br/MLB-123', 'anúncio do pai');
  assert.equal(it.SEMCAD.foto, 'https://http2.mlstatic.com/x.jpg', 'sem cadastro: foto da venda');
  assert.equal(it.SEMCAD.link, null);
  assert.equal(it.B64.foto, null, 'base64 não vai');
  assert.equal(it.B64.link, '/produto/b64', 'sem slug: id');
  assert.ok(!('fotoVenda' in it.SG8P));
});

test('Shopee G / Shopee MV / TikTok: link do anúncio com a loja certa', async () => {
  const g = mundo([venda('shopee', G, '261126A8R6W7N2', [{ sku: 'SG8P', name: 'Switch', quantity: 1 }])]);
  assert.equal((await g.r.buscar('SG261126A8R6W7N2')).pedidos[0].itens[0].anuncio, 'https://shopee.com.br/product/1063100526/999');
  const m = mundo([venda('shopee', 'primary', '2612053SWH44NR', [{ sku: 'SG8P', name: 'Switch', quantity: 1 }])]);
  assert.equal((await m.r.buscar('SM2612053SWH44NR')).pedidos[0].itens[0].anuncio, 'https://shopee.com.br/product/555/999');
  const t = mundo([venda('tiktok', '', '587586166324954214', [{ sku: 'SG8P', name: 'Switch', quantity: 1 }])]);
  assert.match((await t.r.buscar('TK587586166324954214')).pedidos[0].itens[0].anuncio, /^https:\/\/shop\.tiktok\.com\/view\/product\/1736728648614250224/);
});

test('falha ao buscar foto/link não quebra a devolução', async () => {
  const w = mundo([venda('mercado_livre', '', '2000019711574184', [{ sku: 'SG8P', name: 'Switch', quantity: 1 }])], { falhaProdutos: true });
  const [p] = (await w.r.buscar('ML2000019711574184')).pedidos;
  assert.deepEqual([p.itens[0].foto, p.itens[0].link, p.itens[0].anuncio], [null, null, null]);
});

test('tela: miniatura que abre a foto grande, nome com link em nova aba e "ver anúncio"', () => {
  const src = fs.readFileSync(require('node:path').join(__dirname, '../pages/admin/sales/MarketplaceReturnsPage.tsx'), 'utf8');
  assert.match(src, /it\.foto/);
  assert.match(src, /setFotoGrande/);
  assert.match(src, /href=\{it\.link\}[^>]*target="_blank"/);
  assert.match(src, /ver anúncio/);
  assert.match(src, /rel="noopener noreferrer"/);
});
