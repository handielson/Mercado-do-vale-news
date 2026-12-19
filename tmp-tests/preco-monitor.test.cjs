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

// preco-monitor-v2: foto, frete e impostos ("coloque a foto do anúncio e vamos colocar o valor do frete e dos impostos")
test('resultado grava foto, frete e impostos e devolve o total', async () => {
  const item = { id: 8, url: 'https://pt.aliexpress.com/item/1.html', site: 'aliexpress', preco_cents: null, alvo_cents: null, intervalo_min: 30, erros_seguidos: 0, product_id: null, foto_url: null };
  const sqls = [];
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/^SELECT \* FROM preco_monitor_itens/.test(sql)) return [[item]]; return [[]]; } };
  const api = m.createPrecoMonitor({ pool, mlRequest: async () => ({}), logger: { info() {}, error() {} } });
  const r = await api.resultado({ id: 8, precoCents: 5849, freteCents: 3341, impostosCents: 1463, freteInfo: 'Padrão · Do China', fotoUrl: 'https://ae-pic-a1.aliexpress-media.com/kf/x.jpg' });
  assert.equal(r.totalCents, 5849 + 3341 + 1463);
  const up = sqls.find(([s]) => /SET foto_url = \?, frete_cents/.test(s));
  assert.deepEqual(up[1], ['https://ae-pic-a1.aliexpress-media.com/kf/x.jpg', 3341, 1463, 'Padrão · Do China', 8]);
  assert.ok(sqls.some(([s]) => /ALTER TABLE preco_monitor_itens ADD COLUMN foto_url/.test(s)));
  const z = await api.resultado({ id: 8, precoCents: 5849, fotoUrl: 'javascript:alert(1)' }); // foto que não é https não entra; frete desconhecido fica vazio
  assert.equal(z.totalCents, 5849);
  assert.deepEqual(sqls.filter(([s]) => /SET foto_url/.test(s)).pop()[1].slice(0, 3), [null, null, null]);
});

test('ML: frete grátis vira 0, sem imposto, foto do anúncio', async () => {
  const item = { id: 9, url: 'https://produto.mercadolivre.com.br/MLB-8191043094-x' };
  const pool = { query: async (sql) => (/^SELECT id, url FROM preco_monitor_itens/.test(sql) ? [[item]] : [[]]) };
  const mlRequest = async () => ({ status: 200, json: async () => ({ status: 'active', price: 44.9, title: 'Película', pictures: [{ secure_url: 'https://http2.mlstatic.com/a.jpg' }], shipping: { free_shipping: true } }) });
  const api = m.createPrecoMonitor({ pool, mlRequest, logger: {} });
  const r = await api.precoMl({ id: 9 });
  assert.equal(r.precoCents, 4490); assert.equal(r.freteCents, 0); assert.equal(r.impostosCents, 0); assert.equal(r.fotoUrl, 'https://http2.mlstatic.com/a.jpg');
});

// preco-monitor-v3: histórico ao clicar
test('histórico: grava quando muda frete/impostos e a rota devolve todos os pontos', async () => {
  const item = { id: 5, url: 'https://ae', site: 'aliexpress', preco_cents: 5849, frete_cents: 3341, impostos_cents: 1463, alvo_cents: null, intervalo_min: 30, erros_seguidos: 0, product_id: null };
  const sqls = [];
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/^SELECT \* FROM preco_monitor_itens/.test(sql) || /FROM preco_monitor_itens WHERE id = \?/.test(sql)) return [[item]];
    if (/FROM preco_monitor_historico WHERE item_id = \? ORDER BY em DESC/.test(sql)) return [[{ preco_cents: 5849, frete_cents: 3341, impostos_cents: 1463, em: '2026-12-19' }]]; return [[]]; } };
  const api = m.createPrecoMonitor({ pool, mlRequest: async () => ({}), logger: { info() {} } });
  await api.resultado({ id: 5, precoCents: 5849, freteCents: 3341, impostosCents: 1463 });
  assert.equal(sqls.filter(([s]) => /INSERT INTO preco_monitor_historico/.test(s)).length, 0); // nada mudou
  await api.resultado({ id: 5, precoCents: 5849, freteCents: 2990, impostosCents: 1463 });
  const ins = sqls.filter(([s]) => /INSERT INTO preco_monitor_historico/.test(s));
  assert.equal(ins.length, 1); assert.deepEqual(ins[0][1], [5, 5849, 2990, 1463]);
  const h = await api.historico(5);
  assert.equal(h.item.id, 5); assert.equal(h.pontos.length, 1);
  await assert.rejects(() => m.createPrecoMonitor({ pool: { query: async () => [[]] }, mlRequest: async () => ({}) }).historico(99), /não encontrado/);
});
