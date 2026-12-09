'use strict';
// kits-auto-v2 (08/12/2026 22:22, decisões do dono): kit aprovado → produto com composição no Bling + combo no MdV.
// Cliente do Bling e banco são ESPIÕES: nenhum teste fala com o Bling de verdade.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createKitBling, payloadBling, ehKitCerto, skuDoKit } = require('../services/kitBlingCreate.cjs');

const AV_ID = '11111111-2222-3333-4444-555555555555';
const avulsoMdv = (extra = {}) => ({ id: AV_ID, sku: 'AT20ABI', name: 'Adaptador Tomada Benjamin 10A 20A', bling_id: '16290610020', status: 'active', is_combo: 0, is_parent: 0,
  is_virtual: 0, is_gift: 0, stock_quantity: 31, price_retail: '1250.00', price_cost: '400.00', images: '["https://x/1.jpg"]', image_url: null, description: 'Adaptador.',
  category_id: 'cat-acess', brand: 'Importado', brand_id: null, model_id: null, dimensions: '{"height_cm":2,"width_cm":4,"depth_cm":5}', weight_kg: '0.0500', ncm: '8539.31.11',
  cest: null, origin: '0', specs: '{}', warranty_type: null, warranty_template_id: null, ...extra });
const avulsoBling = { id: 16290610020, nome: 'Adaptador', codigo: 'AT20ABI', formato: 'S', unidade: 'UND', pesoLiquido: 0.05, pesoBruto: 0.2, marca: 'Importado',
  tributacao: { origem: 0, ncm: '8539.31.11', cest: '09.001.00' }, dimensoes: { largura: 14, altura: 20, profundidade: 7, unidadeMedida: 1 }, categoria: { id: 4494544 } };

function fakes({ av = avulsoMdv(), skuNoMdv = null, criadosHoje = 0, jaCriado = null, cats = [{ id: 'cat-acess', name: 'Adaptadores', parent_id: null }], unidades = 0,
  blingBusca = [], blingKitDetalhe = null, blingPost = { status: 201, json: { data: { id: 99887766 } } } } = {}) {
  const sql = []; const inserts = []; const chamadas = [];
  const responder = (s, params) => {
    sql.push(s);
    if (/CREATE TABLE/.test(s)) return [[]];
    if (/FROM products WHERE id = \?/.test(s)) return [av ? [av] : []];
    if (/FROM categories/.test(s)) return [cats];
    if (/FROM units WHERE product_id/.test(s)) return [[{ n: unidades }]];
    if (/FROM mdv_kits_criados WHERE product_id = \? AND n = \? AND estado = 'criado'/.test(s)) return [jaCriado ? [jaCriado] : []];
    if (/WHERE UPPER\(TRIM\(sku\)\)/.test(s)) return [skuNoMdv ? [skuNoMdv] : []];
    if (/COUNT\(\*\) AS n FROM mdv_kits_criados WHERE dia/.test(s)) return [[{ n: criadosHoje }]];
    if (/INSERT INTO mdv_kits_criados/.test(s)) { inserts.push({ tabela: 'mdv_kits_criados', params }); return [{ insertId: 1 }]; }
    if (/^UPDATE products SET bling_id/.test(s.trim())) { inserts.push({ tabela: 'update-bling', params }); return [{}]; }
    throw new Error(`SQL inesperado: ${s.slice(0, 80)}`);
  };
  const pool = {
    query: async (s, p) => responder(s, p),
    getConnection: async () => ({ beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {},
      query: async (s, p) => { inserts.push({ tabela: /INSERT INTO products/.test(s) ? 'products' : /INSERT INTO product_combos/.test(s) ? 'product_combos' : '?', params: p }); return [{}]; } }),
  };
  const bling = {
    get: async (path) => { chamadas.push(['GET', path]);
      if (path === `produtos/${av?.bling_id}`) return { status: 200, json: { data: avulsoBling } };
      if (path.startsWith('produtos?codigos')) return { status: 200, json: { data: blingBusca } };
      if (blingKitDetalhe && path === `produtos/${blingKitDetalhe.id}`) return { status: 200, json: { data: blingKitDetalhe } };
      return { status: 404, json: { error: { description: 'não achei' } } }; },
    post: async (path, body) => { chamadas.push(['POST', path, body]); return blingPost; },
  };
  return { pool, bling, sql, inserts, chamadas };
}
const aprov = { por: 'Dono (painel do servidor)', em: '2026-12-09T01:00:00.000Z', proposta: '#300' };
const pedido = (modo = 'criar', extra = {}) => ({ productId: AV_ID, n: 10, precoCents: 7290, modo, aprovacao: aprov, ...extra });

test('payload do Bling: formato E, estoque virtual pelos componentes (avulso × N), peso × N, NCM/CEST/origem/unidade do avulso', () => {
  const p = payloadBling(avulsoBling, { n: 10, nome: 'Kit 10 Adaptador', sku: 'AT20ABIK10', precoCents: 7290, descricaoCurta: 'Kit com 10 unidades.' });
  assert.equal(p.formato, 'E'); assert.equal(p.codigo, 'AT20ABIK10'); assert.equal(p.preco, 72.9); assert.equal(p.situacao, 'A');
  assert.deepEqual(p.estrutura, { tipoEstoque: 'V', lancamentoEstoque: '', componentes: [{ produto: { id: 16290610020 }, quantidade: 10 }] });
  assert.equal(p.pesoLiquido, 0.5); assert.equal(p.pesoBruto, 2); // igual ao AT20ABIK10 real
  assert.deepEqual(p.tributacao, { origem: 0, ncm: '8539.31.11', cest: '09.001.00' });
  assert.equal(p.unidade, 'UND'); assert.deepEqual(p.categoria, { id: 4494544 }); assert.equal(p.marca, 'Importado');
  assert.equal(p.gtin, undefined); // kit não herda o GTIN do avulso
  assert.equal(skuDoKit('AT20ABI', 10), 'AT20ABIK10');
  assert.equal(ehKitCerto({ formato: 'E', estrutura: { componentes: [{ produto: { id: 16290610020 }, quantidade: 10 }] } }, '16290610020', 10), true);
  assert.equal(ehKitCerto({ formato: 'E', estrutura: { componentes: [{ produto: { id: 16290610020 }, quantidade: 2 }] } }, '16290610020', 10), false);
});

test('validar: confere tudo e devolve o payload, sem POST no Bling e sem gravar nada', async () => {
  const f = fakes();
  const r = await createKitBling({ pool: f.pool, bling: f.bling }).criar(pedido('validar', { aprovacao: undefined }));
  assert.equal(r.validar, true); assert.equal(r.sku, 'AT20ABIK10'); assert.equal(r.payload.formato, 'E');
  assert.equal(f.chamadas.filter((c) => c[0] === 'POST').length, 0);
  assert.equal(f.inserts.length, 0);
});

test('criar sem a aprovação do dono registrada: recusa antes de falar com o Bling', async () => {
  const f = fakes();
  await assert.rejects(createKitBling({ pool: f.pool, bling: f.bling }).criar(pedido('criar', { aprovacao: {} })), (e) => e.statusCode === 403);
  assert.equal(f.chamadas.length, 0);
});

test('criar: POST /produtos no Bling (uma vez) e combo no MdV (quantity_kit, separate_item, avulso × N), registro "criado"', async () => {
  const f = fakes();
  const r = await createKitBling({ pool: f.pool, bling: f.bling }).criar(pedido());
  assert.equal(r.ok, true); assert.equal(r.blingId, '99887766'); assert.equal(r.sku, 'AT20ABIK10'); assert.equal(r.estoqueKits, 3);
  const posts = f.chamadas.filter((c) => c[0] === 'POST');
  assert.equal(posts.length, 1); assert.equal(posts[0][1], 'produtos'); assert.equal(posts[0][2].estrutura.componentes[0].quantidade, 10);
  const prod = f.inserts.find((i) => i.tabela === 'products');
  assert.ok(prod.params.includes('AT20ABIK10')); assert.ok(prod.params.includes('99887766')); assert.ok(prod.params.includes(AV_ID));
  const combo = f.inserts.find((i) => i.tabela === 'product_combos');
  assert.equal(combo.params[2], AV_ID); assert.equal(combo.params[3], 10);
  const reg = f.inserts.find((i) => i.tabela === 'mdv_kits_criados');
  assert.equal(reg.params[6], 'criado');
});

test('Bling recusa: erro com o motivo REAL do Bling (vai para o card), registro "bling-falhou", nada no MdV', async () => {
  const f = fakes({ blingPost: { status: 400, json: { error: { type: 'VALIDATION_ERROR', description: 'Não foi possível salvar o produto', fields: [{ msg: 'O NCM informado é inválido' }] } } } });
  await assert.rejects(createKitBling({ pool: f.pool, bling: f.bling }).criar(pedido()), (e) => e.statusCode === 422 && /Não foi possível salvar o produto · O NCM informado é inválido/.test(e.message));
  assert.equal(f.inserts.filter((i) => i.tabela === 'products' || i.tabela === 'product_combos').length, 0);
  assert.equal(f.inserts.find((i) => i.tabela === 'mdv_kits_criados').params[6], 'bling-falhou');
});

test('SKU do kit já existe no Bling e NÃO é este kit: para sem criar nada', async () => {
  const f = fakes({ blingBusca: [{ id: 555, nome: 'Outra coisa' }], blingKitDetalhe: { id: 555, formato: 'S', estrutura: { componentes: [] } } });
  await assert.rejects(createKitBling({ pool: f.pool, bling: f.bling }).criar(pedido()), (e) => e.statusCode === 409 && /já existe no Bling/.test(e.message));
  assert.equal(f.chamadas.filter((c) => c[0] === 'POST').length, 0);
});

test('kit certo já existe no Bling (ex.: falhou só o MdV): adota, sem POST, e cria o combo no MdV', async () => {
  const f = fakes({ blingBusca: [{ id: 777, nome: 'Kit 10 Adaptador' }], blingKitDetalhe: { id: 777, formato: 'E', estrutura: { componentes: [{ produto: { id: 16290610020 }, quantidade: 10 }] } } });
  const r = await createKitBling({ pool: f.pool, bling: f.bling }).criar(pedido());
  assert.equal(r.adotado, true); assert.equal(r.blingId, '777');
  assert.equal(f.chamadas.filter((c) => c[0] === 'POST').length, 0);
  assert.ok(f.inserts.some((i) => i.tabela === 'product_combos'));
});

test('kits-auto-v3: sem o limite de 5 — o 6º do dia sai; só a trava alta de segurança (50) para', async () => {
  const seis = fakes({ criadosHoje: 5 });
  assert.equal((await createKitBling({ pool: seis.pool, bling: seis.bling }).criar(pedido())).ok, true);
  assert.equal(require('../services/kitBlingCreate.cjs').LIMITE_DIA, 50);
  const f = fakes({ criadosHoje: 50 });
  await assert.rejects(createKitBling({ pool: f.pool, bling: f.bling }).criar(pedido()), (e) => e.statusCode === 429);
  assert.equal(f.chamadas.length, 0);
});

test('já criado: repetir não duplica (devolve o que existe)', async () => {
  const f = fakes({ jaCriado: { sku: 'AT20ABIK10', bling_id: '99887766', kit_product_id: 'kit-1' } });
  const r = await createKitBling({ pool: f.pool, bling: f.bling }).criar(pedido());
  assert.equal(r.jaExistia, true); assert.equal(f.chamadas.length, 0);
});

test('fora: celular/IMEI, kit de kit, SKU do kit usado no MdV por produto que não é kit, sem bling_id, estoque menor que N', async () => {
  const c1 = fakes({ unidades: 2 });
  await assert.rejects(createKitBling({ pool: c1.pool, bling: c1.bling }).criar(pedido()), /IMEI|serializada/);
  const c2 = fakes({ av: avulsoMdv({ name: 'Kit 2 Adaptadores' }) });
  await assert.rejects(createKitBling({ pool: c2.pool, bling: c2.bling }).criar(pedido()), /kit de kit/);
  const c3 = fakes({ skuNoMdv: { id: 'x', name: 'Outro', is_combo: 0 } });
  await assert.rejects(createKitBling({ pool: c3.pool, bling: c3.bling }).criar(pedido()), /já é usado no MdV/);
  const c4 = fakes({ av: avulsoMdv({ bling_id: null }) });
  await assert.rejects(createKitBling({ pool: c4.pool, bling: c4.bling }).criar(pedido()), /bling_id/);
  const c5 = fakes({ av: avulsoMdv({ stock_quantity: 4 }) });
  await assert.rejects(createKitBling({ pool: c5.pool, bling: c5.bling }).criar(pedido()), /menor que o kit/);
  for (const c of [c1, c2, c3, c4, c5]) assert.equal(c.chamadas.filter((x) => x[0] === 'POST').length, 0);
});

test('o módulo nunca apaga nada no Bling (sem DELETE no código)', () => {
  const src = require('node:fs').readFileSync(require.resolve('../services/kitBlingCreate.cjs'), 'utf8');
  assert.ok(!/method:\s*'DELETE'|bling\.delete|\.del\(/.test(src));
});
