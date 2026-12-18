'use strict';
// ml-anuncio-apagado-v1 (17/12/2026, aviso Nº 2853): anúncio apagado pelo ML perde o vínculo em vez de travar o estoque do Bling 40x.
const test = require('node:test');
const assert = require('node:assert/strict');
const { syncMercadoLivreStockFromBlingTargets, anuncioApagado, anuncioTalvezApagado } = require('../services/mercadoLivreServer.cjs');

const ERRO = 'Mercado Livre API 400: {"cause":[{"code":"field_not_updatable","references":["available_quantity"],"message":"available_quantity is not modifiable."}],"message":"Cannot update item MLB5696984721 [status:inactive, has_bids:false]","error":"validation_error","status":400}';
function cenario(item, getStatus = 200) {
  const sql = [];
  const links = [{ product_id: 'kit-1', item_id: 'MLB5696984721', variation_id: '', seller_sku: 'CB3-P3DR15C-CTR15CC85', max_quantity: 3 }];
  const pool = { query: async (q, args = []) => {
    sql.push([q.replace(/\s+/g, ' ').trim(), args]);
    if (/FROM mercado_livre_settings/.test(q)) return [[{ stock_sync_enabled: 1, access_token: 'tk', token_expires_at: new Date(Date.now() + 3600e3) }]];
    if (/SELECT \* FROM mercado_livre_products WHERE product_id/.test(q)) return [links.filter(l => l.product_id === args[0])];
    if (/^DELETE FROM mercado_livre_products/.test(q.trim())) { links.splice(0); return [{ affectedRows: 1 }]; }
    return [{ affectedRows: 1 }];
  } };
  const chamadas = [];
  const fetchAntes = global.fetch;
  global.fetch = async (url, opts = {}) => {
    chamadas.push([opts.method || 'GET', url]);
    if ((opts.method || 'GET') === 'PUT') return new Response(ERRO.replace('Mercado Livre API 400: ', ''), { status: 400 });
    return new Response(JSON.stringify(item), { status: getStatus, headers: { 'content-type': 'application/json' } });
  };
  return { pool, sql, links, chamadas, restaurar: () => { global.fetch = fetchAntes; } };
}

test('reconhece o anúncio apagado pelo ML (closed ou deleted) e não o só pausado', () => {
  assert.equal(anuncioApagado({ status: 'inactive', sub_status: ['waiting_for_patch', 'deleted'] }), true);
  assert.equal(anuncioApagado({ status: 'closed', sub_status: [] }), true);
  assert.equal(anuncioApagado({ status: 'not_found', sub_status: [] }), true);
  assert.equal(anuncioApagado({ status: 'paused', sub_status: ['out_of_stock'] }), false);
  assert.equal(anuncioApagado({ status: 'inactive', sub_status: ['waiting_for_patch'] }), false);
  assert.equal(anuncioTalvezApagado(ERRO), true);
  assert.equal(anuncioTalvezApagado('Mercado Livre API 429: local_rate_limited'), false);
});

test('Nº 2853: anúncio apagado → guarda e tira o vínculo, sem erro (não trava a fila do Bling)', async () => {
  const c = cenario({ id: 'MLB5696984721', status: 'inactive', sub_status: ['waiting_for_patch', 'deleted'] });
  try {
    const r = await syncMercadoLivreStockFromBlingTargets(c.pool, [{ product_id: 'kit-1', stock_quantity: 8 }]);
    assert.equal(r.ok, true); assert.deepEqual(r.errors, []);
    assert.deepEqual(r.unlinked, [{ productId: 'kit-1', itemId: 'MLB5696984721', sku: 'CB3-P3DR15C-CTR15CC85' }]);
    assert.ok(c.sql.some(([q, a]) => /^INSERT INTO mercado_livre_vinculos_removidos/.test(q) && a[1] === 'MLB5696984721'), 'guardou o vínculo');
    assert.ok(c.sql.some(([q]) => /^DELETE FROM mercado_livre_products/.test(q)), 'tirou o vínculo');
    assert.equal(c.links.length, 0);
    assert.deepEqual(c.chamadas.map(x => x[0]), ['PUT', 'GET']);
  } finally { c.restaurar(); }
});

test('anúncio só inativo (esperando correção) continua erro e o vínculo fica', async () => {
  const c = cenario({ id: 'MLB5696984721', status: 'inactive', sub_status: ['waiting_for_patch'] });
  try {
    const r = await syncMercadoLivreStockFromBlingTargets(c.pool, [{ product_id: 'kit-1', stock_quantity: 8 }]);
    assert.equal(r.ok, false); assert.equal(r.errors.length, 1); assert.deepEqual(r.unlinked, []);
    assert.ok(!c.sql.some(([q]) => /^DELETE FROM mercado_livre_products/.test(q)));
    assert.equal(c.links.length, 1);
  } finally { c.restaurar(); }
});

test('anúncio que o ML responde 404 (não existe mais) também perde o vínculo', async () => {
  const c = cenario({ message: 'Item with id MLB5696984721 not found', error: 'not_found', status: 404 }, 404);
  try {
    const r = await syncMercadoLivreStockFromBlingTargets(c.pool, [{ product_id: 'kit-1', stock_quantity: 8 }]);
    assert.equal(r.ok, true); assert.equal(r.unlinked.length, 1); assert.equal(c.links.length, 0);
    assert.ok(c.sql.some(([q, a]) => /^INSERT INTO mercado_livre_vinculos_removidos/.test(q) && a[5] === 'not_found'));
  } finally { c.restaurar(); }
});
