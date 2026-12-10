'use strict';
// plataformas-comunicados-v1 (10/12/2026): comunicados do ML (/communications/notices) e notificações da Central da Shopee (2 contas),
// sem as de pedido, para o painel analisar mudanças de plataforma.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentShopee } = require('../services/agentShopeeDraft.cjs');

const pool = { async query(sql) { if (/shopee_shop_connections WHERE COALESCE\(active/.test(sql)) return [[{ id: 'g1', nome: 'Gláucia' }]]; return [[]]; } };

test('plataformas-comunicados-v1: junta ML e Shopee, tira as de pedido e para no "desde"', async () => {
  const chamadas = [];
  const shopee = async (conta, m, path, q) => {
    chamadas.push([conta, q.cursor || '']);
    if (conta === 'g1') return { error: 'error_auth', message: 'token expirado' };
    if (!q.cursor) return { cursor: 'c2', data: [
      { create_time: 300, title: 'Novo Pedido', content: '<b>x</b> fez um pedido', notification_id: 1 },
      { create_time: 290, title: 'Atualização das regras de envio', content: 'A partir de <b>15/01</b> o prazo de postagem muda.', url: 'http://seller.shopee.com.br/x', notification_id: 2 },
      { create_time: 280, title: 'Reivindicação por não recebimento', content: 'y', notification_id: 3 }] };
    return { cursor: 'c3', data: [{ create_time: 250, title: 'Nova taxa', content: 'z', notification_id: 4 }, { create_time: 100, title: 'Velha', content: 'w', notification_id: 5 }] };
  };
  const mlGet = async (p) => { assert.match(p, /^\/communications\/notices/); return { results: [{ id: '25880', label: 'Emita NF-e', description: '<p>Suas vendas com DC-e estão crescendo.</p>', category: 'OPPORTUNITY', sub_category: 'TRAINING_OR_EVENT', tags: [{ label: 'Faturamento' }], actions: [{ link: 'https://www.mercadolivre.com.br/knowledge-hub/52190' }, { link: 'javascript:x' }] }] }; };
  const ag = createAgentShopee({ pool, shopee, mlGet, uploadImages: async () => [], logger: { warn() {}, error() {} } });
  const r = await ag.comunicados({ desde: 200 });
  assert.deepEqual(r.itens.map((x) => x.id), ['ml:25880', 'shopee:primary:2', 'shopee:primary:4']);
  assert.equal(r.itens[0].texto, 'Suas vendas com DC-e estão crescendo.');
  assert.deepEqual(r.itens[0].links, ['https://www.mercadolivre.com.br/knowledge-hub/52190']);
  assert.deepEqual(r.itens[1].links, ['https://seller.shopee.com.br/x']);
  assert.deepEqual(chamadas, [['primary', ''], ['primary', 'c2'], ['g1', '']]);
  assert.deepEqual(r.erros, [{ fonte: 'Shopee Gláucia', motivo: 'token expirado' }]);
});
