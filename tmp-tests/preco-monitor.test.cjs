// preco-monitor-v1 (19/12/2026): acompanhamento de preços — site do link, código do ML, avisos e o ciclo do agente.
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../services/precoMonitor.cjs');

test('site do link e intervalo', () => {
  assert.deepEqual(m.siteDoLink('https://produto.mercadolivre.com.br/MLB-8191043094-fone'), { site: 'mercadolivre', intervalo: 5 });
  assert.equal(m.siteDoLink('https://shopee.com.br/product/1/2').site, 'shopee');
  assert.equal(m.siteDoLink('https://www.amazon.com.br/dp/B0X').site, 'amazon');
  assert.equal(m.siteDoLink('https://pt.aliexpress.com/item/100.html').site, 'aliexpress'); assert.equal(m.siteDoLink('https://pt.aliexpress.com/item/100.html').intervalo, 360);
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
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/COUNT\(\*\) n FROM preco_sites/.test(sql)) return [[{ n: 2 }]]; if (/^SELECT \* FROM preco_monitor_itens/.test(sql)) return [[item]]; return [[]]; } };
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
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/COUNT\(\*\) n FROM preco_sites/.test(sql)) return [[{ n: 2 }]]; if (/^SELECT \* FROM preco_monitor_itens/.test(sql)) return [[item]]; return [[]]; } };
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
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/COUNT\(\*\) n FROM preco_sites/.test(sql)) return [[{ n: 2 }]]; if (/^SELECT \* FROM preco_monitor_itens/.test(sql) || /FROM preco_monitor_itens WHERE id = \?/.test(sql)) return [[item]];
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

// preco-monitor-v4: pesquisa no AliExpress, excluir e link semelhante
test('chave do anúncio: id do AliExpress, senão link sem parâmetros', () => {
  assert.equal(m.chaveDoLink('https://pt.aliexpress.com/item/1005012519323759.html?algo=1'), 'ae:1005012519323759');
  assert.equal(m.chaveDoLink('https://www.amazon.com.br/dp/B0X?ref=1'), 'https://www.amazon.com.br/dp/B0X');
});

test('pesquisa: cria pendente, agente pega, grava resultados sem repetir; excluir; acompanhar; semelhante', async () => {
  const sqls = []; const bus = { id: 3, termo: 'lenovo lp40', product_id: null };
  let monitor = null;
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/COUNT\(\*\) n FROM preco_sites/.test(sql)) return [[{ n: 2 }]];
    if (/^SELECT id, termo, site FROM preco_buscas/.test(sql)) return [[{ id: 3, termo: 'lenovo lp40', site: 'aliexpress' }]];
    if (/^SELECT \* FROM preco_buscas WHERE id/.test(sql)) return [[bus]];
    if (/^INSERT INTO preco_busca_resultados/.test(sql)) return [{ affectedRows: args[2].includes('111') ? 1 : 2 }];
    if (/^SELECT r\.\*, b\.product_id/.test(sql)) return [[{ id: 9, busca_id: 3, url: 'https://pt.aliexpress.com/item/111.html', titulo: 'LP40', product_id: null, termo: 'lenovo lp40' }]];
    if (/^SELECT id FROM preco_monitor_itens WHERE url/.test(sql)) return [monitor ? [monitor] : []];
    if (/^INSERT INTO preco_monitor_itens/.test(sql)) { monitor = { id: 77 }; return [{ insertId: 77 }]; }
    if (/^INSERT INTO preco_buscas/.test(sql)) return [{ insertId: 3 }];
    return [[]]; } };
  const api = m.createPrecoMonitor({ pool, mlRequest: async () => ({}), logger: {} });
  await assert.rejects(() => api.criarBusca({ termo: 'ab' }), /3 letras/);
  assert.equal((await api.criarBusca({ termo: 'lenovo lp40' })).id, 3);
  const f = await api.filaBuscas(); assert.equal(f.buscas[0].id, 3);
  assert.ok(sqls.some(([s]) => /SET status = 'procurando'/.test(s)));
  const r = await api.resultadoBusca({ id: 3, resultados: [
    { url: 'https://pt.aliexpress.com/item/111.html', titulo: 'LP40', fotoUrl: 'https://x/a.jpg', precoCents: 4161 },
    { url: 'https://pt.aliexpress.com/item/222.html', titulo: 'LP40 b', fotoUrl: 'javascript:x', precoCents: 4499 },
    { url: 'nada', titulo: 'ruim' }] });
  assert.equal(r.novos, 1); assert.equal(r.total, 3);
  const ins = sqls.filter(([s]) => /^INSERT INTO preco_busca_resultados/.test(s));
  assert.equal(ins.length, 2); assert.equal(ins[0][1][1], 'ae:111'); assert.equal(ins[1][1][4], null); // foto que não é https não entra
  assert.ok(/ON DUPLICATE KEY UPDATE .*titulo = VALUES/.test(ins[0][0]) && !/situacao/.test(ins[0][0].split('ON DUPLICATE')[1])); // repetir não desfaz o "excluir"
  await api.acaoResultado(9, { acao: 'excluir' });
  assert.ok(sqls.some(([s, a]) => /SET situacao = 'excluido'/.test(s) && a[0] === 9));
  const ac = await api.acaoResultado(9, { acao: 'acompanhar' }); assert.equal(ac.itemId, 77);
  assert.equal((await api.acaoResultado(9, { acao: 'acompanhar' })).itemId, 77); // não duplica
  const se = await api.semelhante(3, { url: 'https://www.amazon.com.br/dp/B0SEM' }); assert.equal(se.itemId, 77);
  await assert.rejects(() => api.semelhante(3, { url: 'sem link' }), /link completo/);
  await assert.rejects(() => api.acaoResultado(9, { acao: 'x' }), /inválida/);
});

// v1.2.1263: foto do selo não entra e é limpa
test('pesquisa: selo "Choice" (/110x42.png) não vira foto e o antigo é limpo', async () => {
  const sqls = [];
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/COUNT\(\*\) n FROM preco_sites/.test(sql)) return [[{ n: 2 }]]; if (/^SELECT \* FROM preco_buscas WHERE id/.test(sql)) return [[{ id: 4 }]]; if (/^(SELECT|CREATE)/.test(sql)) return [[]]; return [{ affectedRows: 1 }]; } };
  const api = m.createPrecoMonitor({ pool, mlRequest: async () => ({}), logger: {} });
  await api.resultadoBusca({ id: 4, resultados: [{ url: 'https://pt.aliexpress.com/item/5.html', titulo: 'x', fotoUrl: 'https://ae-pic-a1.aliexpress-media.com/kf/S135/110x42.png' }] });
  assert.ok(sqls.some(([s, a]) => /SET foto_url = NULL WHERE busca_id = \?/.test(s) && a[0] === 4));
  assert.equal(sqls.find(([s]) => /^INSERT INTO preco_busca_resultados/.test(s))[1][4], null);
});

// v1.2.1265: valor final no card (frete + impostos lidos no anúncio)
test('detalhe do resultado: fila marca pedido; grava frete e impostos; preço mudou na busca refaz', async () => {
  const sqls = [];
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/COUNT\(\*\) n FROM preco_sites/.test(sql)) return [[{ n: 2 }]];
    if (/^SELECT r\.id, r\.url FROM preco_busca_resultados/.test(sql)) return [[{ id: 11, url: 'https://pt.aliexpress.com/item/1.html' }]];
    if (/^SELECT id, foto_url FROM preco_busca_resultados/.test(sql)) return [[{ id: 11, foto_url: null }]];
    if (/^(SELECT|CREATE)/.test(sql)) return [[]]; return [{ affectedRows: 1 }]; } };
  const api = m.createPrecoMonitor({ pool, mlRequest: async () => ({}), logger: {} });
  const f = await api.filaDetalhes({ limite: 5 });
  assert.equal(f.resultados[0].id, 11);
  assert.ok(sqls.some(([s, a]) => /SET det_pedido_em = NOW\(\)/.test(s) && a[0] === 11));
  await api.detalheResultado({ id: 11, precoCents: 1899, freteCents: 0, impostosCents: 475, freteInfo: 'Frete grátis', fotoUrl: 'https://ae/f.jpg' });
  const up = sqls.find(([s]) => /SET det_preco_cents = \?/.test(s));
  assert.deepEqual(up[1], [1899, 0, 475, 'Frete grátis', null, 'https://ae/f.jpg', 11]);
  await api.detalheResultado({ id: 11, precoCents: null, erro: 'o site pediu verificação' });
  assert.equal(sqls.filter(([s]) => /SET det_preco_cents = \?/.test(s)).pop()[1][4], 'o site pediu verificação');
  const ins = await (async () => { sqls.length = 0; pool.query = async (sql, args) => { sqls.push([sql, args]); if (/^SELECT \* FROM preco_buscas WHERE id/.test(sql)) return [[{ id: 4 }]]; if (/^(SELECT|CREATE)/.test(sql)) return [[]]; return [{ affectedRows: 1 }]; };
    await api.resultadoBusca({ id: 4, resultados: [{ url: 'https://pt.aliexpress.com/item/5.html', titulo: 'x', precoCents: 100 }] }); return sqls.find(([s]) => /^INSERT INTO preco_busca_resultados/.test(s))[0]; })();
  assert.ok(/det_em = IF\(VALUES\(preco_cents\) IS NULL OR VALUES\(preco_cents\) <=> preco_cents, det_em, NULL\), titulo/.test(ins)); // vem antes de trocar o preço
});

// v1.2.1267: uma pesquisa por vez
test('pesquisa: só uma por vez (409 enquanto outra roda) e o agente pega 1', async () => {
  const sqls = [];
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/COUNT\(\*\) n FROM preco_sites/.test(sql)) return [[{ n: 2 }]];
    if (/status IN \('pendente', 'procurando'\)/.test(sql)) return [[{ id: 1, termo: 'usb bambulab' }]];
    if (/^(SELECT|CREATE)/.test(sql)) return [[]]; return [{ affectedRows: 1 }]; } };
  const api = m.createPrecoMonitor({ pool, mlRequest: async () => ({}), logger: {} });
  await assert.rejects(() => api.criarBusca({ termo: 'fone lenovo' }), (e) => e.statusCode === 409 && /espere "usb bambulab"/.test(e.message));
  await assert.rejects(() => api.refazerBusca(2), (e) => e.statusCode === 409);
  await api.filaBuscas();
  assert.ok(sqls.some(([s]) => /ORDER BY pedida_em LIMIT 1`?/.test(s) || /ORDER BY pedida_em LIMIT 1/.test(s)));
});

// v1.2.1268: acompanhar da pesquisa leva a foto e o título; lista usa a foto da pesquisa enquanto não leu o anúncio
test('acompanhar leva a foto da pesquisa; lista cai na foto da pesquisa', async () => {
  const sqls = [];
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/COUNT\(\*\) n FROM preco_sites/.test(sql)) return [[{ n: 2 }]];
    if (/^SELECT r\.\*, b\.product_id/.test(sql)) return [[{ id: 9, busca_id: 3, url: 'https://pt.aliexpress.com/item/111.html', titulo: 'LP40', foto_url: 'https://ae/f.jpg', product_id: null, termo: 'lp40' }]];
    if (/^INSERT INTO preco_monitor_itens/.test(sql)) return [{ insertId: 50 }];
    if (/^(SELECT|CREATE)/.test(sql)) return [[]]; return [{ affectedRows: 1 }]; } };
  const api = m.createPrecoMonitor({ pool, mlRequest: async () => ({}), logger: {} });
  await api.acaoResultado(9, { acao: 'acompanhar' });
  const ins = sqls.find(([s]) => /^INSERT INTO preco_monitor_itens/.test(s));
  assert.equal(ins[1][3], 'LP40'); assert.equal(ins[1][4], 'https://ae/f.jpg');
  await api.listar();
  assert.ok(sqls.some(([s]) => /COALESCE\(i\.foto_url, \(SELECT r\.foto_url FROM preco_busca_resultados r WHERE r\.item_id = i\.id/.test(s)));
});

// v1.2.1269: "Pesquise aqui" em todos os sites cadastrados, separado por site
test('sites: valida o link de busca com {termo}; acha a chave pelo endereço', async () => {
  const sqls = [];
  const pool = { query: async (sql, args) => { sqls.push([sql, args]); if (/^(SELECT|CREATE)/.test(sql)) return [[]]; return [{ affectedRows: 1, insertId: 3 }]; } };
  const api = m.createPrecoMonitor({ pool, mlRequest: async () => ({}), logger: {} });
  await assert.rejects(() => api.criarSite({ nome: 'Loja', urlBusca: 'https://www.loja.com.br/busca?q=fone' }), /\{termo\}/);
  await assert.rejects(() => api.criarSite({ nome: 'Loja', urlBusca: 'loja.com/{termo}' }), /https/);
  await api.criarSite({ nome: 'Gimix', urlBusca: 'https://www.gimix.com.br/busca?q={termo}' });
  await api.criarSite({ nome: 'Amazon 2', urlBusca: 'https://www.amazon.com.br/s?k={termo}' });
  const ins = sqls.filter(([s, a]) => /^INSERT INTO preco_sites/.test(s) && a).map(([, a]) => a[1]);
  assert.deepEqual(ins, ['generico', 'amazon']);
  assert.equal(m.chaveDoLink('https://www.amazon.com.br/Carregador-X/dp/B0FXMS31ZM/ref=sr_1'), 'amz:B0FXMS31ZM');
});

test('pesquisa por site: grava site, status de cada site e o valor final quando a busca já traz o frete; fim fecha', async () => {
  const sqls = []; let bus = { id: 7, sites_status: null };
  const pool = { query: async (sql, args) => { sqls.push([sql, args]);
    if (/^SELECT \* FROM preco_buscas WHERE id/.test(sql)) return [[bus]];
    if (/^UPDATE preco_buscas SET sites_status/.test(sql)) { bus = { ...bus, sites_status: args[0] }; return [{ affectedRows: 1 }]; }
    if (/COUNT\(\*\) n FROM preco_busca_resultados/.test(sql)) return [[{ n: 1 }]];
    if (/^(SELECT|CREATE)/.test(sql)) return [[]]; return [{ affectedRows: 1 }]; } };
  const api = m.createPrecoMonitor({ pool, mlRequest: async () => ({}), logger: {} });
  await api.resultadoBusca({ id: 7, siteId: 2, siteNome: 'Amazon', resultados: [{ url: 'https://www.amazon.com.br/x/dp/B0FXMS31ZM', titulo: 'Carregador', precoCents: 17575, freteCents: 0, freteInfo: 'Entrega GRÁTIS' }] });
  await api.resultadoBusca({ id: 7, siteId: 1, siteNome: 'AliExpress', resultados: [], erro: 'o AliExpress pediu verificação (captcha)' });
  const st = JSON.parse(bus.sites_status);
  assert.deepEqual(st['2'], { nome: 'Amazon', n: 1, erro: null }); assert.match(st['1'].erro, /captcha/);
  const ins = sqls.find(([s]) => /^INSERT INTO preco_busca_resultados/.test(s));
  assert.match(ins[0], /NOW\(\),NOW\(\)\)/); // det_em = agora
  assert.deepEqual(ins[1].slice(10), [2, 'Amazon', 17575, 0, 0, 'Entrega GRÁTIS']);
  assert.equal(sqls.filter(([s]) => /SET status = 'pronta'/.test(s)).length, 0); // só fecha no fim
  await api.resultadoBusca({ id: 7, fim: true });
  assert.ok(sqls.some(([s, a]) => /^UPDATE preco_buscas SET status = \?/.test(s) && a[0] === 'pronta'));
});

// v1.2.1270: catálogo do ML sem vencedor + anúncio de outro vendedor (403): erro claro, mas foto e nome entram
test('ML: catálogo sem vencedor e 403 no anúncio → explica e devolve a foto', async () => {
  const item = { id: 15, url: 'https://www.mercadolivre.com.br/realme-c73/p/MLB62149637?pdp_filters=item_id:MLB5606854773' };
  const pool = { query: async (sql) => (/^SELECT id, url FROM preco_monitor_itens/.test(sql) ? [[item]] : [[]]) };
  const mlRequest = async (p) => { if (p.startsWith('/products/')) return { status: 200, json: async () => ({ name: 'Realme C73', buy_box_winner: null, pictures: [{ secure_url: 'https://http2.mlstatic.com/r.jpg' }] }) };
    throw new Error('Mercado Livre API 403: {"error":"access_denied"}'); };
  const api = m.createPrecoMonitor({ pool, mlRequest, logger: {} });
  const r = await api.precoMl({ id: 15 });
  assert.equal(r.precoCents, null); assert.equal(r.fotoUrl, 'https://http2.mlstatic.com/r.jpg'); assert.equal(r.titulo, 'Realme C73');
  assert.match(r.erro, /sem vencedor.*outro vendedor/);
});
