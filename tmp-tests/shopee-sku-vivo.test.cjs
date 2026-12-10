'use strict';
// shopee-sku-vivo-v1 (10/12/2026): a Elisa confere na Shopee se o SKU do e-mail "anúncio apagado" ainda tem anúncio repetido.
// Caso real de 09/12: o kit foi criado 2 vezes e o 2º anúncio não ficou gravado no MdV (só a busca da Shopee acha).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentShopee } = require('../services/agentShopeeDraft.cjs');

function montar({ busca = {}, base = {}, db = {} }) {
  const pool = { async query(sql, p = []) {
    if (/shopee_shop_connections WHERE COALESCE\(active/.test(sql)) return [[{ id: 'g1', nome: 'Gláucia' }]];
    if (/WHERE p\.sku = \? AND s\.connection_id = \?/.test(sql)) return [(db[p[1]] || []).map((x) => ({ shopee_item_id: x }))];
    if (/shopee_shop_id/.test(sql)) return [[{ shopee_shop_id: '123' }]];
    return [[]];
  } };
  const shopee = async (conta, metodo, path, corpo) => {
    if (/search_item/.test(path)) { assert.equal(corpo.item_sku, 'KIT-AZ'); return busca[conta] instanceof Error ? { error: 'x', message: busca[conta].message } : { response: { item_id_list: busca[conta] || [] } }; }
    if (/get_item_base_info/.test(path)) return { response: { item_list: String(corpo.item_id_list).split(',').map(Number).filter((id) => base[id]).map((id) => ({ item_id: id, ...base[id] })) } };
    return {};
  };
  return createAgentShopee({ pool, shopee, uploadImages: async () => [], logger: { warn() {}, error() {} } });
}

test('shopee-sku-vivo-v1: acha o repetido que só a busca da Shopee vê e ignora o apagado', async () => {
  const ag = montar({
    busca: { primary: [1, 2, 3] },
    base: { 1: { item_status: 'NORMAL', item_sku: 'KIT-AZ', item_name: 'Kit' }, 2: { item_status: 'NORMAL', item_sku: 'KIT-AZ', item_name: 'Kit' }, 3: { item_status: 'SHOPEE_DELETE', item_sku: 'KIT-AZ' } },
  });
  const r = await ag.skuVivo({ sku: 'KIT-AZ' });
  assert.deepEqual(r.repetidos.map((x) => [x.conta, x.itens]), [['primary', [1, 2]]]);
  assert.deepEqual(r.contas.find((c) => c.conta === 'g1').anuncios, []);
});

test('shopee-sku-vivo-v1: SKU que virou cor dentro da família conta 1 anúncio por conta (resolvido)', async () => {
  const ag = montar({ db: { primary: [50], g1: [60] },
    base: { 50: { item_status: 'NORMAL', item_sku: 'KIT-PAI', item_name: 'Kit família' }, 60: { item_status: 'NORMAL', item_sku: 'KIT-PAI' } } });
  const r = await ag.skuVivo({ sku: 'KIT-AZ' });
  assert.deepEqual(r.repetidos, []);
  assert.deepEqual(r.contas.map((c) => c.anuncios.map((a) => a.tipo)), [['variação'], ['variação']]);
});

test('shopee-sku-vivo-v1: busca da Shopee com erro fica registrada (não diz que está tudo certo às cegas)', async () => {
  const ag = montar({ busca: { primary: new Error('sem permissão') } });
  const r = await ag.skuVivo({ sku: 'KIT-AZ' });
  assert.deepEqual(r.buscaFalhou, [{ conta: 'primary', motivo: 'sem permissão' }]);
  await assert.rejects(() => ag.skuVivo({ sku: 'a b' }), /Informe o sku/);
});
