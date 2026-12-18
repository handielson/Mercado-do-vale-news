// catalog-bot-list-v1 (18/12/2026): "Enviar ao cliente pelo bot" pede a lista ao robô (uma fonte só para a lista).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const m = require('../services/catalogBotList.cjs');

test('pedido ao robô: celulares/tablets, marcas e teto dos filtros', () => {
  assert.equal(m.pedidoDaLista({}), 'Me manda a lista de celulares');
  assert.equal(m.pedidoDaLista({ categoryId: m.SMARTPHONES, marcas: ['Samsung', 'Realme'], precoMax: 900 }), 'Me manda a lista de celulares Samsung e Realme até R$ 900');
  assert.equal(m.pedidoDaLista({ categoryId: m.TABLETS }), 'Me manda a lista de tablets');
  assert.equal(m.ehCategoriaDoRobo('outra'), false);
});

test('manda ao webhook do robô um evento de cliente; robô pausado ou bloqueado não recebe', async () => {
  const chamadas = [];
  let linha = { blocked: 0, pausado: 0 };
  const api = m.createCatalogBotList({ pool: { query: async () => [[linha]] }, identidade: ({ phone }) => ({ phone, remoteJid: `${phone}@s.whatsapp.net` }),
    fetchImpl: async (url, o) => { chamadas.push([url, JSON.parse(o.body)]); return { ok: true }; }, agora: () => 1797600000000, env: {} });
  const r = await api.enviar({ phone: '(87) 98815-8681', categoryId: m.SMARTPHONES, precoMax: 900 });
  assert.equal(r.pedido, 'Me manda a lista de celulares até R$ 900');
  const [url, ev] = chamadas[0];
  assert.equal(url, 'https://n8n.mercadodovale.com.br/webhook/whatsapp');
  assert.equal(ev.event, 'messages.upsert');
  assert.equal(ev.data.key.fromMe, false);
  assert.equal(ev.data.key.remoteJid, '5587988158681@s.whatsapp.net');
  assert.equal(ev.data.message.conversation, 'Me manda a lista de celulares até R$ 900');
  linha = { blocked: 0, pausado: 1 };
  await assert.rejects(api.enviar({ phone: '87988158681' }), /atendente/);
  linha = { blocked: 1, pausado: 0 };
  await assert.rejects(api.enviar({ phone: '87988158681' }), /bloqueado/);
  await assert.rejects(api.enviar({ phone: '123' }), /DDD/);
  await assert.rejects(api.enviar({ phone: '87988158681', categoryId: 'acessorios' }), /celulares e de tablets/);
  assert.equal(chamadas.length, 1);
});

test('o botão do site usa o pedido ao robô para celulares/tablets', () => {
  const src = fs.readFileSync('components/catalog/ShareCatalogButton.tsx', 'utf8');
  assert.ok(src.includes('requestBotCatalogList') && src.includes('catalog-bot-list-v1'));
  assert.ok(fs.readFileSync('services/n8nBotControlService.ts', 'utf8').includes("'/admin/catalog/bot-list'"));
  assert.ok(require('../scripts/deploy-catalog-bot-list.cjs').patch('x\n// combos-auto-v1: Cora dos Combos\nfunction normalizeN8nBotClientIdentity( requireAdminBearerToken').includes('catalog-bot-list-v1'));
});
