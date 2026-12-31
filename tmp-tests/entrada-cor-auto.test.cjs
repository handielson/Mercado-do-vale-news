// entrada-cor-auto-v1 (30/12/2026): cor nova de família que já está no MdV entra sozinha quando tem estoque e preço de compra no Bling.
process.env.MDV_TESTE = '1';
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs');
const { createEntradaCorAuto, corDoNome, avaliar, linhaNova } = require('../services/entradaCorAuto.cjs');
const irma = (cor, x = {}) => ({ id: 'i' + cor, sku: 'C-' + cor, name: `Capa X Cor:${cor}`, status: 'active', price_retail: '1490.00', price_wholesale: '1043.00', price_reseller: 1296, price_cost: '600.00', weight_kg: '0.0350', slug: 'capa-x', category_id: 'c1', brand: 'Lcx', model_id: 'm', specs: { color: cor, mercado_livre: { category_id: 'MLB' }, _acquisition_cost: { costCents: 600 } }, images: ['f'], video_url: 'v', meta_title: 'Capa X', ...x });
const pai = { id: 'pai', sku: 'C', name: 'Capa X', bling_id: '900', slug: 'capa-x', description: '<p>d</p>', specs: {}, is_parent: 1, status: 'active' };
const v = (x = {}) => ({ blingId: 901, sku: 'C-ROX', nome: 'Capa X Cor:Roxo', precoSiteCents: 443, estoqueBling: 2, ean: '7900088125127', pesoKg: 0.035, ...x });

test('cor só quando é a única coisa que muda', () => { assert.equal(corDoNome('Capa X Cor:Rosa Bebê'), 'Rosa Bebê'); assert.equal(corDoNome('Cabo Cor:Preto;Tamanho:2m'), ''); assert.equal(corDoNome('Cabo 2m'), ''); });
test('avaliar: usa o preço das irmãs e compra + 10% + frete', () => {
  const a = avaliar(v(), [irma('Preto')]); assert.ok(a.ok); assert.equal(a.venda, 1490); assert.equal(a.custo, 487); assert.equal(a.cor, 'Roxo');
  assert.equal(avaliar(v(), [irma('Preto')], 0.125).custo, 543);
});
test('avaliar: o que espera e o que avisa', () => {
  const f = [irma('Preto')];
  assert.ok(avaliar(v({ estoqueBling: 0 }), f).espera); assert.ok(avaliar(v({ precoSiteCents: null }), f).semCompra);
  assert.match(avaliar(v({ precoSiteCents: 700 }), f).motivo, /maior/); assert.match(avaliar(v({ nome: 'Capa X Cor:PRETO' }), f).motivo, /já existe/);
  assert.match(avaliar(v(), [irma('Preto'), irma('Azul', { price_retail: 1990 })]).motivo, /diferentes/);
});
test('linha nova: copia a ficha, nunca a foto, o vídeo, o custo nem a cor da irmã', () => {
  const l = linhaNova(pai, irma('Preto'), v(), avaliar(v(), [irma('Preto')]), 'novo');
  assert.equal(l.specs.color, 'Roxo'); assert.deepEqual(l.specs.mercado_livre, { category_id: 'MLB' }); assert.equal('_acquisition_cost' in l.specs, false);
  assert.deepEqual(l.images, []); assert.equal('video_url' in l, false); assert.equal('price_cost' in l, false); assert.equal(l.parent_id, 'pai'); assert.equal(l.price_retail, 1490); assert.equal(l.stock_quantity, 2); assert.equal(l.bling_id, '901');
});
function cenario({ variacao = v(), cat = 'Capinhas', recebido = Date.now() - 3600e3, loteErro = 0, conf = null } = {}) {
  const estado = new Map(), produtos = [], avisos = [], batch = [], concl = [], custos = []; let erros = loteErro;
  const pool = { query: async (sql, p = []) => {
    if (/bling_stock_webhook_inbox/.test(sql)) return [[{ id: '901', ultima: new Date(recebido) }]];
    if (/SELECT bling_id FROM products/.test(sql)) return [produtos];
    if (/is_parent = 1/.test(sql)) return [[pai]];
    if (/WHERE parent_id = \?/.test(sql)) return [[irma('Preto', { category_id: 'c1' })]];
    if (/FROM categories/.test(sql)) return [[{ id: 'c1', name: cat, parent_id: null }]];
    if (/FROM entrada_conferencias/.test(sql)) return [conf ? [conf] : []];
    if (/SELECT id, sku, parent_id FROM products WHERE bling_id/.test(sql)) return [produtos];
    if (/^INSERT INTO mdv_entrada_cor_auto/.test(sql)) { estado.set(p[0], { estado: p[3], tentativas: p[4], detalhe: p[5], etiquetas: p[6], sku: p[1], product_id: p[2] }); return [{}]; }
    if (/estado = 'feito'/.test(sql)) return [[...estado.values()].filter((x) => x.estado === 'feito')];
    if (/FROM mdv_entrada_cor_auto/.test(sql)) return [estado.has(p[0]) ? [estado.get(p[0])] : []];
    return [[]];
  } };
  const api = createEntradaCorAuto({ pool, bling: { get: async () => ({ status: 200, json: { data: { variacao: { produtoPai: { id: 900 } } } } }) }, chamar: (f) => f(), local: () => 'http://x', logger: { warn() {}, info() {}, error() {} },
    buscar: async () => ({ existe: 'bling', lote: null, produto: { familiaNoMdv: true, variacoes: produtos.length ? [] : [variacao] } }), concluir: async (b, por) => { concl.push([b, por]); }, gravarCusto: async (b) => { custos.push(b); },
    fetchFn: async (url, o) => { const b = JSON.parse(o.body); if (/alert/.test(url)) { avisos.push(b); return { ok: true, json: async () => ({}) }; } batch.push(b[0]); if (erros-- > 0) return { ok: true, json: async () => ({ errors: [{ error: 'x' }] }) }; produtos.push({ id: b[0].id, sku: b[0].sku, bling_id: '901', parent_id: 'pai' }); return { ok: true, json: async () => ({ upserted: 1 }) }; } });
  return { api, estado, avisos, batch, concl, custos };
}
test('fluxo: ativa no Bling, cadastra, grava custo, avisa e deixa a etiqueta pronta; não repete', async () => {
  const c = cenario(); await c.api.rodar(); assert.equal(c.concl.length, 1); assert.equal(c.concl[0][0].precoVendaCents, 1490); assert.match(c.concl[0][1], /automático/); assert.equal(c.batch.length, 1); assert.equal(c.custos[0].sku, 'C-ROX');
  assert.equal(c.avisos.length, 1); assert.equal(c.avisos[0].grupo, 'resultados'); assert.deepEqual((await c.api.etiquetas()).itens.map((x) => x.qtd), [2]); await c.api.rodar(); assert.equal(c.batch.length, 1);
});
test('simular não grava nada', async () => { const c = cenario(); const r = await c.api.rodar({ simular: true }); assert.equal(r.familias[0].feitas.length, 1); assert.equal(c.concl.length + c.batch.length + c.avisos.length + c.estado.size, 0); });
test('sem preço de compra: avisa uma vez só e não cadastra', async () => { const c = cenario({ variacao: v({ precoSiteCents: null }) }); await c.api.rodar({ sku: 'C' }); await c.api.rodar({ sku: 'C' }); assert.equal(c.batch.length, 0); assert.equal(c.avisos.length, 1); assert.equal(c.avisos[0].grupo, 'precisa'); });
test('preço de compra dito pelo dono: vale só na família pedida e só onde o Bling está vazio', async () => {
  const c = cenario({ variacao: v({ precoSiteCents: null }) }); await c.api.rodar({ compraCents: 443 }); assert.equal(c.batch.length, 0, 'sem a família não vale');
  await c.api.rodar({ sku: 'C', compraCents: 443 }); assert.equal(c.concl[0][0].precoSiteCents, 443); assert.equal(c.concl[0][0].loteId, null);
  const d = cenario({ variacao: v({ precoSiteCents: 400 }) }); await d.api.rodar({ sku: 'C', compraCents: 443 }); assert.equal(d.concl[0][0].precoSiteCents, 400);
});
test('celular (IMEI) fica só na Entrada; mexida há menos de 15 min espera', async () => {
  const c = cenario({ cat: 'Celulares' }); await c.api.rodar(); assert.equal(c.batch.length, 0); const d = cenario({ recebido: Date.now() - 60e3 }); await d.api.rodar(); assert.equal(d.batch.length, 0);
});
test('dono dando entrada na mesma cor agora: não atropela; falha no cadastro tenta de novo', async () => {
  const c = cenario({ conf: { id: 1, product_id: null, por: 'admin 1', criado_em: new Date() } }); await c.api.rodar(); assert.equal(c.batch.length, 0);
  const d = cenario({ loteErro: 1 }); await d.api.rodar(); assert.equal(d.avisos.length, 0); await d.api.rodar(); assert.equal(d.batch.length, 2); assert.equal(d.avisos[0].grupo, 'resultados');
});
test('a tela da Entrada mostra as etiquetas das cores que entraram sozinhas e o deploy leva o módulo', () => {
  const t = fs.readFileSync(require.resolve('../components/entrada/ConferenciaBlingPanel.tsx'), 'utf8'); assert.match(t, /etiquetasCorNova\(\)/); assert.match(t, /imprimirConferindo\(itens\)/);
  for (const f of ['deploy-cores-novas', 'deploy-entrada-conferencia']) assert.match(fs.readFileSync(require.resolve(`../scripts/${f}.cjs`), 'utf8'), /entradaCorAuto\.cjs/);
});

// compra-tela-bling-v1 (31/12/2026, CSPX8P5GTRAN: "ela possui o preço de compra sim")
test('preço de compra no lançamento de estoque: lê pelo painel, uma vez só; falha de leitura não vira "falta o preço"', async () => {
  const { createCompraTelaBling } = require('../services/compraTelaBling.cjs'); const { MODULES } = require('../scripts/deploy-entrada-conferencia.cjs'); assert.ok(MODULES.includes('services/compraTelaBling.cjs'));
  let n = 0; let resp = { ok: true, compraCents: 277 }; const c = createCompraTelaBling({ painel: () => 'http://p', logger: {}, fetchFn: async (u, o) => { n++; assert.match(u, /compra-bling$/); assert.ok(JSON.parse(o.body).blingId); return { ok: true, status: 200, json: async () => resp }; } });
  const [a, b] = await Promise.all([c.ler('16757252864'), c.ler('16757252864')]); assert.deepEqual([a, b], [{ lido: true, cents: 277 }, { lido: true, cents: 277 }]); await c.ler('16757252864'); assert.equal(n, 1);
  resp = { ok: true, compraCents: null }; assert.deepEqual(await c.ler('5'), { lido: true, cents: null }); resp = { ok: false, erro: 'ocupado' }; assert.deepEqual(await c.ler('6'), { lido: false });
  assert.match(fs.readFileSync(require.resolve('../services/entradaConferenciaServer.cjs'), 'utf8'), /x\.formato === 'V'\) return null;[^\n]*\n\s*const t = await compraTela/); // o pai não tem lançamento
  const f = [irma('Preto')]; assert.ok(avaliar(v({ precoSiteCents: null, compraNaoLida: true }), f).espera); assert.ok(avaliar(v({ precoSiteCents: null }), f).semCompra);
});
