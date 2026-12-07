// bling-kit-composition-v1 (07/12/2026): a Estela confere a saída do Bling nas PEÇAS quando o produto vendido é composição (kit).
// Caso real (falso alarme de 07/12): SFKU3XK2P é composição no Bling (formato "E", 2x SFKU3XMVP). O Bling deu baixa nas peças
// (NF-e 000919, pedido Bling 11693, Shopee 261207A2DD5NHC) e a Estela pediu "lançar no Bling a saída de 1x SFKU3XK2P".
// Se o dono lançasse, sairiam 2 avulsos a mais. No MdV o kit está com is_combo = 0 (e assim fica).
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../services/stockAuditCore.cjs');
const { createStockAuditor } = require('../services/stockAuditServer.cjs');

const NOW = Date.parse('2026-12-07T18:37:00Z');
const KIT = { id: 'p-kit', sku: 'SFKU3XK2P', name: 'Kit Suporte Flange 2 peças', category_id: 'acessorios', track_inventory: 1, is_combo: 0, bling_id: '16557505064' };
const PECA = { id: 'p-peca', sku: 'SFKU3XMVP', name: 'Suporte Flange', category_id: 'acessorios', track_inventory: 1, is_combo: 0, bling_id: '16556134733' };
const KIT10 = { id: 'p-kit10', sku: 'K10SF3X2P', name: 'Kit 10 Suporte Flange', category_id: 'acessorios', track_inventory: 1, is_combo: 1, bling_id: '16697256803' };
const CAPA = { id: 'p-capa', sku: 'CAPA1', name: 'Capa', category_id: 'acessorios', track_inventory: 1, is_combo: 0, bling_id: '901' };
const COMPOSICOES = {
  16557505064: { componentes: [{ bling_id: '16556134733', sku: 'SFKU3XMVP', quantidade: 2 }] },
  16697256803: { componentes: [{ bling_id: '16556134733', sku: 'SFKU3XMVP', quantidade: 10 }] },
};
function ctxFor({ events = [], composicoes = COMPOSICOES, products = [KIT, PECA, KIT10, CAPA] } = {}) {
  return { products: new Map(products.map((p) => [p.id, p])), productsBySku: new Map(products.map((p) => [p.sku, p])), unitsById: new Map(), serialProductIds: new Set(),
    take: core.createBlingOutMatcher(events), now: NOW,
    composicao: (p) => (p.bling_id in composicoes ? composicoes[p.bling_id] : null) };
}
const vendaShopee = (sku, quantidade = 1) => ({ canal: 'marketplace', label: 'Shopee MV', ref: 'mk:shopee:primary:261207A2DD5NHC', ref_label: '261207A2DD5NHC',
  quando: '2026-12-07T12:36:34.000Z', itens: [{ sku, nome: 'Kit 2 Peças Suporte Flange', quantidade }] });

test('caso real SFKU3XK2P: o Bling deu baixa em 2x SFKU3XMVP → ✅ (era falso alarme)', () => {
  const r = core.checkSaleStock(vendaShopee('SFKU3XK2P'), ctxFor({ events: [{ bling_id: '16556134733', qty: 2, at: '2026-12-07T12:39:33.000Z' }] }));
  assert.equal(r.status, 'ok');
  assert.ok(r.linhas.includes('   Bling ✅ (2x SFKU3XMVP)'), r.linhas.join('\n'));
  assert.equal(r.problemas.length, 0);
  assert.doesNotMatch(r.propostas.join(' '), /SFKU3XK2P/, 'nunca propor lançar a saída do kit');
  assert.deepEqual(r.kits, [{ sku: 'SFKU3XK2P', componentes: [{ sku: 'SFKU3XMVP', bling_id: '16556134733', precisa: 2, saiu: 2 }] }]);
});

test('kit cuja peça não teve baixa no Bling → alerta na PEÇA, com a correção no componente certo', () => {
  const r = core.checkSaleStock(vendaShopee('SFKU3XK2P'), ctxFor({ events: [] }));
  assert.equal(r.status, 'problema');
  assert.ok(r.linhas.includes('   Bling ❌ SFKU3XMVP saída 0 de 2'), r.linhas.join('\n'));
  assert.match(r.problemas.join('\n'), /SFKU3XK2P é kit no Bling: a saída de SFKU3XMVP não veio \(0 de 2\)/);
  assert.match(r.propostas.join('\n'), /Lançar no Bling a saída de 2x SFKU3XMVP \(peça do kit SFKU3XK2P\)/);
  assert.match(r.propostas.join('\n'), /não lançar o kit/);
  assert.doesNotMatch(r.propostas.join('\n'), /saída de \d+x SFKU3XK2P/);
  const msg = core.saleCheckMessage(vendaShopee('SFKU3XK2P'), r, { link: 'L' });
  assert.match(msg, /Bling ❌ SFKU3XMVP saída 0 de 2/);
});

test('peça com baixa parcial (1 de 2) também alerta só o que falta', () => {
  const r = core.checkSaleStock(vendaShopee('SFKU3XK2P'), ctxFor({ events: [{ bling_id: '16556134733', qty: 1, at: '2026-12-07T12:39:33.000Z' }] }));
  assert.equal(r.status, 'problema');
  assert.ok(r.linhas.includes('   Bling ❌ SFKU3XMVP saída 1 de 2'));
  assert.match(r.propostas.join('\n'), /saída de 1x SFKU3XMVP/);
});

test('kit com is_combo = 1 no MdV (K10SF3X2P) agora é conferido (antes só "kit (baixa nos itens)")', () => {
  const v = vendaShopee('K10SF3X2P', 2);
  const ok = core.checkSaleStock(v, ctxFor({ events: [{ bling_id: '16556134733', qty: 20, at: '2026-12-07T12:40:00.000Z' }] }));
  assert.equal(ok.status, 'ok');
  assert.ok(ok.linhas.includes('   Bling ✅ (20x SFKU3XMVP)'), ok.linhas.join('\n'));
  assert.ok(!ok.linhas.some((l) => /kit \(baixa nos itens\)/.test(l)));
  const falta = core.checkSaleStock(v, ctxFor({ events: [{ bling_id: '16556134733', qty: 10, at: '2026-12-07T12:40:00.000Z' }] }));
  assert.equal(falta.status, 'problema');
  assert.ok(falta.linhas.includes('   Bling ❌ SFKU3XMVP saída 10 de 20'));
});

test('kit ainda dentro da janela do Bling espera (⏳), sem alarme', () => {
  const r = core.checkSaleStock({ ...vendaShopee('SFKU3XK2P'), quando: new Date(NOW - 10 * 60e3).toISOString() }, ctxFor({ events: [] }));
  assert.equal(r.status, 'pending');
});

test('is_combo = 1 sem composição lida do Bling: segue como hoje ("kit (baixa nos itens)"), sem alarme', () => {
  const r = core.checkSaleStock(vendaShopee('K10SF3X2P'), ctxFor({ composicoes: {} }));
  assert.equal(r.status, 'ok');
  assert.ok(r.linhas.some((l) => /kit \(baixa nos itens\)/.test(l)));
});

test('produto simples continua igual a hoje (Bling ✅ / ❌ saída N de M e a mesma proposta)', () => {
  const v = { ...vendaShopee('CAPA1'), itens: [{ sku: 'CAPA1', nome: 'Capa', quantidade: 1 }] };
  const ok = core.checkSaleStock(v, ctxFor({ events: [{ bling_id: '901', qty: 1, at: '2026-12-07T12:40:00.000Z' }] }));
  assert.equal(ok.status, 'ok');
  assert.ok(ok.linhas.includes('   Bling ✅'));
  const sem = core.checkSaleStock(v, ctxFor({ events: [] }));
  assert.equal(sem.status, 'problema');
  assert.ok(sem.linhas.includes('   Bling ❌ saída 0 de 1'));
  assert.deepEqual(sem.problemas, ['CAPA1: o Bling não avisou a saída (0 de 1).']);
  assert.deepEqual(sem.propostas, ['Lançar no Bling a saída de 1x CAPA1 (o local segue sozinho).']);
  // sem a função de composição (ctx antigo) também igual
  const ctxVelho = ctxFor({ events: [] }); delete ctxVelho.composicao;
  assert.deepEqual(core.checkSaleStock(v, ctxVelho).propostas, sem.propostas);
});

test('composição do Bling: lê formato E + estrutura.componentes, guarda em cache 6 h e nunca muda o is_combo', async () => {
  let chamadas = 0; const caminhos = [];
  const blingGet = async (p) => { chamadas += 1; caminhos.push(p);
    if (p === '/produtos/16557505064') return { data: { id: 16557505064, codigo: 'SFKU3XK2P', formato: 'E', estrutura: { componentes: [{ produto: { id: 16556134733 }, quantidade: 2 }] } } };
    if (p === '/produtos/901') return { data: { id: 901, codigo: 'CAPA1', formato: 'S', estrutura: { componentes: [] } } };
    throw new Error('não esperado'); };
  const queries = [];
  const pool = { query: async (sql) => { queries.push(sql); return [[]]; } };
  let agora = NOW;
  const estela = createStockAuditor({ pool, blingGet, now: () => agora, logger: { warn() {} } });
  const porBling = new Map([['16556134733', PECA]]);
  const c1 = await estela.composicaoBling('16557505064', porBling);
  assert.deepEqual(c1, { componentes: [{ bling_id: '16556134733', sku: 'SFKU3XMVP', quantidade: 2 }] });
  assert.equal(await estela.composicaoBling('901', porBling), null, 'formato S = produto simples');
  await estela.composicaoBling('16557505064', porBling);
  assert.equal(chamadas, 2, 'cache');
  agora += 6 * 3600e3 + 1;
  await estela.composicaoBling('16557505064', porBling);
  assert.equal(chamadas, 3, 'depois de 6 h lê de novo');
  assert.ok(caminhos.every((p) => /^\/produtos\/\d+$/.test(p)));
  assert.ok(!queries.some((q) => /UPDATE\s+products|is_combo\s*=/i.test(q)), 'não muda o is_combo');
});

test('composição do Bling: falha na leitura não vira "kit" nem quebra a conferência', async () => {
  const estela = createStockAuditor({ pool: { query: async () => [[]] }, blingGet: async () => { throw new Error('Bling respondeu 429'); }, now: () => NOW, logger: { warn() {} } });
  const c = await estela.composicaoBling('16557505064', new Map());
  assert.equal(c?.erro, 'Bling respondeu 429');
  const r = core.checkSaleStock(vendaShopee('SFKU3XK2P'), { ...ctxFor({ events: [] }), composicao: () => c });
  assert.equal(r.status, 'problema');
  assert.match(r.problemas.join(' '), /composição do Bling não lida/);
});

test('nenhum código da Estela muda is_combo nem escreve em products', () => {
  const fs = require('node:fs'); const path = require('node:path');
  for (const f of ['services/stockAuditCore.cjs', 'services/stockAuditServer.cjs']) {
    const t = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.doesNotMatch(t, /UPDATE\s+products/i, f);
    assert.doesNotMatch(t, /\bSET\b[^`;]*\bis_combo\b/i, f);
  }
});
