// preco-monitor-v1 (19/12/2026): acompanhamento de preços — site do link, código do ML, avisos e o ciclo do agente.
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../services/precoMonitor.cjs');

test('site do link e intervalo', () => {
  assert.deepEqual(m.siteDoLink('https://produto.mercadolivre.com.br/MLB-8191043094-fone'), { site: 'mercadolivre', intervalo: 5 });
  assert.equal(m.siteDoLink('https://shopee.com.br/product/1/2').site, 'shopee');
  assert.equal(m.siteDoLink('https://www.amazon.com.br/dp/B0X').site, 'amazon');
  assert.equal(m.siteDoLink('https://pt.aliexpress.com/item/100.html').site, 'aliexpress');
  assert.equal(m.siteDoLink('https://www.gimix.com.br/produto/x').site, 'outro');
  assert.equal(m.siteDoLink('mercadolivre'), null);
});

test('código do Mercado Livre: item e catálogo', () => {
  assert.deepEqual(m.idMercadoLivre('https://produto.mercadolivre.com.br/MLB-8191043094-fone'), { tipo: 'item', id: 'MLB8191043094' });
  assert.deepEqual(m.idMercadoLivre('https://www.mercadolivre.com.br/redmi-15/p/MLB51234567?pdp_filters=x'), { tipo: 'produto', id: 'MLB51234567' });
  assert.deepEqual(m.idMercadoLivre('https://www.mercadolivre.com.br/x?wid=MLB5734288887'), { tipo: 'item', id: 'MLB5734288887' });
});

test('avisos: mudou, alvo atingido só quando cruza, valores em reais', () => {
  assert.deepEqual(m.avaliar(10000, 9500, null), { mudou: true, alvo: false, pct: -5 });
  assert.deepEqual(m.avaliar(10000, 10000, 9000), { mudou: false, alvo: false, pct: null });
  assert.equal(m.avaliar(10000, 8900, 9000).alvo, true);
  assert.equal(m.avaliar(8900, 8800, 9000).alvo, false); // já estava abaixo: não repete
  assert.equal(m.avaliar(null, 8800, 9000).alvo, true); // primeira leitura já abaixo
  assert.equal(m.cents('R$ 1.299,90'), 129990);
  assert.equal(m.cents('49.9'), 4990);
});

test('resultado grava o histórico e devolve a mudança; erro não apaga o preço', async () => {
  const item = { id: 7, url: 'https://x', site: 'outro', apelido: null, titulo: null, preco_cents: 10000, alvo_cents: 9000, intervalo_min: 30, erros_seguidos: 0, product_id: null };
  const sqls = [];
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/^SELECT \* FROM preco_monitor_itens/.test(sql)) return [[item]]; return [[]]; } };
  const api = m.createPrecoMonitor({ pool, mlRequest: async () => ({}), logger: { info() {}, error() {} } });
  const r = await api.resultado({ id: 7, precoCents: 8900, titulo: 'Fone' });
  assert.equal(r.mudou, true); assert.equal(r.alvo, true); assert.equal(r.antes, 10000); assert.equal(r.agora, 8900);
  assert.ok(sqls.some(([s, a]) => /INSERT INTO preco_monitor_historico/.test(s) && a[1] === 8900));
  const e = await api.resultado({ id: 7, precoCents: null, erro: 'bloqueado' });
  assert.equal(e.erro, true);
  assert.ok(!sqls.slice(-1)[0][0].includes('preco_cents = ?'));
});
