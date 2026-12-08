'use strict';
// marketplace-returns-v1 (08/12/2026): devolução pela etiqueta (QR) — achar o pedido e destinar cada item uma vez.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMarketplaceReturns, lerCodigo } = require('../services/marketplaceReturns.cjs');

const G = '9e06ff3a-bd94-4999-8b61-d1bfc123315f';
const venda = (channel, connection_id, external_id, status, items, extra = {}) => ({ channel, connection_id, external_id, status, occurred_at: '2026-11-26T00:43:19.000Z',
  sale_json: JSON.stringify({ details: { items, ...extra } }) });

function mundo() {
  const st = {
    vendas: [
      venda('shopee', G, '261126A8R6W7N2', 'SHIPPED', [{ sku: 'SLNBKUG', name: 'Suporte LNB', quantity: 2 }]),
      venda('shopee', 'primary', '2612053SWH44NR', 'CANCELLED', [{ sku: 'CAPA1', name: 'Capa', quantity: 1 }]),
      venda('mercado_livre', '', '2000020003561652', 'cancelled', [{ sku: 'CABO1', name: 'Cabo', quantity: 3 }], { shipment_id: 48736169808 }),
      venda('tiktok', '', '587586166324954214', 'CANCELLED', [{ sku: 'CEL1', name: 'Redmi', quantity: 1 }]),
    ],
    gMoves: [{ connection_id: G, order_sn: '261126A8R6W7N2', sku: 'SLNBKUG', op: 'S', status: 'ok' }, { connection_id: G, order_sn: '261126A8R6W7N2', sku: 'SLNBKUG', op: 'E', status: 'devolucao' }],
    cancelMoves: { 'mercado_livre|2000020003561652': 'enviado', 'tiktok|587586166324954214': 'cancelado' },
    returns: [], sqls: [],
  };
  const R = (canal, pedido, sku) => st.returns.find((r) => r.canal === canal && r.pedido === pedido && r.sku === sku);
  st.pool = { query: async (sql, a = []) => {
    const s = sql.replace(/\s+/g, ' ').trim(); st.sqls.push(s);
    if (/^CREATE TABLE/.test(s)) return [{}];
    assert.doesNotMatch(s, /SELECT \*/, 'nada de SELECT *');
    if (/FROM shopee_shop_connections/.test(s)) return [[{ id: G, display_name: 'Shopee - Gláucia Míria' }]];
    if (/FROM marketplace_sales_cache WHERE external_id = \?/.test(s)) return [st.vendas.filter((v) => v.external_id === a[0] && (!a[1] || v.channel === a[1]))];
    if (/FROM marketplace_sales_cache WHERE .*tracking_number/.test(s)) {
      const [ch, t] = a.length === 4 ? [a[0], a[1]] : [null, a[0]];
      return [st.vendas.filter((v) => (!ch || v.channel === ch) && [JSON.parse(v.sale_json).details.tracking_number, String(JSON.parse(v.sale_json).details.shipment_id)].includes(t))];
    }
    if (/FROM marketplace_sales_cache WHERE .*external_id LIKE/.test(s)) {
      const [ch, fim] = a.length === 3 ? [a[0], a[1]] : [null, a[0]];
      const f = fim.slice(1);
      return [st.vendas.filter((v) => (!ch || v.channel === ch) && (v.external_id.endsWith(f) || (v.channel === 'mercado_livre' && String(JSON.parse(v.sale_json).details.shipment_id || '').endsWith(f))))];
    }
    if (/FROM products WHERE sku/.test(s)) return [[{ id: `p-${a[0]}`, name: a[0], bling_id: '1' }]];
    if (/FROM units WHERE product_id/.test(s)) return [[a[0] === 'p-CEL1' ? { n: 1 } : undefined]];
    if (/FROM shopee_g_stock_moves WHERE connection_id/.test(s)) return [st.gMoves.filter((m) => m.connection_id === a[0] && m.order_sn === a[1] && m.sku === a[2])];
    if (/FROM marketplace_cancel_moves WHERE channel/.test(s)) { const x = st.cancelMoves[`${a[0]}|${a[1]}`]; return [[x ? { action: x } : undefined]]; }
    if (/FROM marketplace_returns WHERE canal = \? AND pedido = \?/.test(s)) return [st.returns.filter((r) => r.canal === a[0] && r.pedido === a[1])];
    if (/^INSERT IGNORE INTO marketplace_returns/.test(s)) {
      if (R(a[0], a[2], a[3])) return [{ affectedRows: 0 }];
      st.returns.push({ canal: a[0], connection_id: a[1], pedido: a[2], sku: a[3], quantidade: a[4], destino: a[5], acao_estoque: a[6], por_id: a[7], por_nome: a[8], status: 'enviando' });
      return [{ affectedRows: 1 }];
    }
    if (/^UPDATE marketplace_returns SET status = 'ok'/.test(s)) { R(a[0], a[1], a[2]).status = 'ok'; return [{}]; }
    if (/^UPDATE marketplace_returns SET status = 'erro'/.test(s)) { const r = R(a[1], a[2], a[3]); r.status = 'erro'; r.erro = a[0]; return [{}]; }
    if (/^UPDATE marketplace_returns SET destino/.test(s)) { const r = R(a[4], a[5], a[6]); Object.assign(r, { destino: a[0], acao_estoque: a[1], status: 'enviando', erro: null, por_nome: a[3] }); return [{}]; }
    if (/FROM customers/.test(s)) return [[{ name: 'Handielson' }]];
    throw new Error(`sql não previsto: ${s}`);
  } };
  st.lancados = []; st.liberados = [];
  st.shopeeG = {
    liberarDevolucao: async (x) => { st.liberados.push(x); if (st.falhaBling) return 'erro'; const e = st.gMoves.find((m) => m.op === 'E' && m.order_sn === x.orderSn); e.status = 'ok'; return 'ok'; },
    lancarBling: async (x) => { if (st.falhaBling) throw new Error('Bling 500'); st.lancados.push(x); return ['1']; },
  };
  st.avisos = [];
  st.r = createMarketplaceReturns({ pool: st.pool, shopeeG: st.shopeeG, notify: async (t) => st.avisos.push(t), logger: { warn() {}, error() {} } });
  return st;
}

test('lerCodigo: QR, código curto com espaço, link inteiro, rastreio', () => {
  assert.deepEqual(lerCodigo('HTTPS://MERCADODOVALE.COM.BR/D/SG261126A8R6W7N2'), { prefixo: 'SG', resto: '261126A8R6W7N2', texto: 'SG261126A8R6W7N2' });
  assert.deepEqual(lerCodigo('sg w7n2'), { prefixo: 'SG', resto: 'W7N2', texto: 'SGW7N2' });
  assert.deepEqual(lerCodigo('AP855878470BR'), { prefixo: null, resto: 'AP855878470BR', texto: 'AP855878470BR' });
});

test('acha o pedido pelo QR, pelo código curto (SG W7N2), pelo nº e pelo envio do ML; mostra itens e situação do estoque', async () => {
  const w = mundo();
  const a = await w.r.buscar('SG261126A8R6W7N2');
  assert.equal(a.pedidos.length, 1);
  const p = a.pedidos[0];
  assert.equal(p.canal, 'shopee-g'); assert.equal(p.canalNome, 'Shopee - Gláucia Míria'); assert.equal(p.codigo, 'SG261126A8R6W7N2');
  assert.deepEqual(p.itens.map((i) => [i.sku, i.quantidade, i.estoque.situacao]), [['SLNBKUG', 2, 'fora']]);
  assert.match(p.itens[0].estoque.texto, /Aguardando a devolução/);
  assert.equal((await w.r.buscar('SG W7N2')).pedidos[0].pedido, '261126A8R6W7N2', 'código curto da etiqueta');
  assert.equal((await w.r.buscar('261126A8R6W7N2')).pedidos[0].canal, 'shopee-g', 'nº do pedido sem prefixo');
  assert.equal((await w.r.buscar('ML 69808')).pedidos[0].pedido, '2000020003561652', 'ML: fim do nº do envio');
  assert.equal((await w.r.buscar('SM W7N2')).pedidos.length, 0, 'prefixo filtra o canal');
  await assert.rejects(() => w.r.buscar('ab'), /pelo menos 4/);
});

test('destinar "voltar ao estoque": Shopee G libera a entrada que esperava; uma vez só; avisa no grupo com quem', async () => {
  const w = mundo();
  const r = await w.r.destinar({ canal: 'shopee-g', pedido: '261126A8R6W7N2', sku: 'SLNBKUG', destino: 'estoque' }, { customerId: 'c1' });
  assert.equal(r.ok, true);
  assert.deepEqual(w.liberados, [{ connectionId: G, orderSn: '261126A8R6W7N2', sku: 'SLNBKUG', quantity: 2, shopName: 'Shopee - Gláucia Míria' }]);
  assert.equal(r.pedido.itens[0].destino.status, 'ok'); assert.equal(r.pedido.itens[0].destino.por, 'Handielson');
  assert.equal(r.pedido.itens[0].estoque.situacao, 'voltou');
  assert.match(w.avisos[0], /Devolução conferida/); assert.match(w.avisos[0], /Voltou ao estoque/); assert.match(w.avisos[0], /Handielson/);
  await assert.rejects(() => w.r.destinar({ canal: 'shopee-g', pedido: '261126A8R6W7N2', sku: 'SLNBKUG', destino: 'avariado' }, {}), /Já destinado/);
  assert.equal(w.liberados.length, 1);
});

test('ML cancelado depois de enviado: entrada avulsa no Bling; avariado com estoque que já voltou: baixa', async () => {
  const w = mundo();
  await w.r.destinar({ canal: 'mercado-livre', pedido: '2000020003561652', sku: 'CABO1', destino: 'estoque' }, { nome: 'Dono' });
  assert.deepEqual(w.lancados.map((x) => [x.sku, x.quantity, x.op]), [['CABO1', 3, 'E']]);
  assert.match(w.lancados[0].observacao, /Devolução conferida Mercado Livre pedido 2000020003561652/);
  // Shopee MV cancelada = o Bling já devolveu; chegou avariada = baixa (S)
  await w.r.destinar({ canal: 'shopee-m', pedido: '2612053SWH44NR', sku: 'CAPA1', destino: 'avariado' }, { nome: 'Dono' });
  assert.deepEqual(w.lancados.at(-1).op, 'S');
  // Shopee MV cancelada e chegou boa: nada no Bling (já voltou)
  const w2 = mundo();
  await w2.r.destinar({ canal: 'shopee-m', pedido: '2612053SWH44NR', sku: 'CAPA1', destino: 'estoque' }, {});
  assert.equal(w2.lancados.length, 0);
  assert.match(w2.avisos[0], /já tinha voltado/);
});

test('celular não é destinado aqui (IMEI pela tela de aparelhos); falha no Bling = erro gravado e pode tentar de novo', async () => {
  const w = mundo();
  await assert.rejects(() => w.r.destinar({ canal: 'tiktok', pedido: '587586166324954214', sku: 'CEL1', destino: 'estoque' }, {}), /tela de aparelhos/);
  w.falhaBling = true;
  await assert.rejects(() => w.r.destinar({ canal: 'mercado-livre', pedido: '2000020003561652', sku: 'CABO1', destino: 'estoque' }, {}), /Bling/);
  assert.equal(w.returns[0].status, 'erro');
  w.falhaBling = false;
  const r = await w.r.destinar({ canal: 'mercado-livre', pedido: '2000020003561652', sku: 'CABO1', destino: 'estoque' }, {});
  assert.equal(r.ok, true); assert.equal(w.lancados.length, 1);
  await assert.rejects(() => w.r.destinar({ canal: 'mercado-livre', pedido: '2000020003561652', sku: 'OUTRO', destino: 'estoque' }, {}), /não é deste pedido/);
  await assert.rejects(() => w.r.destinar({ canal: 'x', pedido: '1', sku: 'A', destino: 'estoque' }, {}), /inválido/);
  await assert.rejects(() => w.r.destinar({ canal: 'mercado-livre', pedido: '2000020003561652', sku: 'CABO1', destino: 'lixo' }, {}), /Destino/);
});

test('rotas só com admin (preHandler) e sem cache', async () => {
  const w = mundo(); const rotas = {};
  const fastify = { get: (u, o, h) => { rotas[`GET ${u}`] = { o, h }; }, post: (u, o, h) => { rotas[`POST ${u}`] = { o, h }; } };
  const pre = async () => {};
  w.r.register(fastify, { requireAdminBearerToken: pre, getAuth: async () => ({ customerId: 'c1' }) });
  assert.deepEqual(Object.keys(rotas).sort(), ['GET /admin/devolucoes', 'GET /admin/devolucoes/a-caminho', 'GET /admin/devolucoes/buscar', 'POST /admin/devolucoes/destinar']);
  for (const r of Object.values(rotas)) assert.equal(r.o.preHandler, pre);
  const reply = { headers: {}, header(k, v) { this.headers[k] = v; return this; }, code(c) { this.c = c; return this; }, send(b) { return { c: this.c, b }; } };
  const res = await rotas['GET /admin/devolucoes/buscar'].h({ query: { q: 'SG W7N2' } }, reply);
  assert.equal(res.pedidos[0].pedido, '261126A8R6W7N2'); assert.equal(reply.headers['Cache-Control'], 'no-store');
  const bad = await rotas['GET /admin/devolucoes/buscar'].h({ query: { q: 'x' } }, reply);
  assert.equal(bad.c, 400);
});

test('deploy: liga as rotas logo depois do estoque da Shopee PF, com requireAdminBearerToken; idempotente', () => {
  const { patch, MODULES } = require('../scripts/deploy-marketplace-returns.cjs');
  const src = 'async function requireAdminBearerToken(){}\nasync function getVpsBearerAuthContext(){}\nconst marketplaceSalesGroupVps = x;\nshopeeGStockVps.start();\nresto';
  const out = patch(src);
  assert.match(out, /shopeeGStockVps\.start\(\);\n\/\/ marketplace-returns-v1[\s\S]*shopeeG: shopeeGStockVps[\s\S]*register\(fastify, \{ requireAdminBearerToken, getAuth: getVpsBearerAuthContext \}\);\nresto/);
  assert.equal(patch(out), out);
  assert.throws(() => patch('nada'), /âncora/);
  assert.deepEqual(MODULES, ['services/marketplaceReturns.cjs', 'services/shopeeIndividualStock.cjs']);
});
