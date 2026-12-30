'use strict';
// ncm-auto-v1 (09/12/2026): NCM de película/capa fora do tipo corrigido no Bling (só a tributação) e no MdV.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createNcmAuto, ncmSugerido, tipoDaPeca } = require('../services/ncmAuto.cjs');

test('sugestão só quando o nome afirma o material', () => {
  assert.equal(ncmSugerido('Capa de silicone para Realme C75 Cor:Preto'), '3926.90.90');
  assert.equal(ncmSugerido('Capa Transparente Reforçada com MagSafe para iPhone 16'), '3926.90.90');
  assert.equal(ncmSugerido('Película 3D Privativa para Iphone 12 Pró'), '7003.20.00');
  assert.equal(ncmSugerido('Película Hidrogel Fosca'), null);
  assert.equal(ncmSugerido('Película Cerâmica 9D'), null);
  assert.equal(ncmSugerido('Capa com Teclado Touch e Mouse Sem Fio para Mi Pad SE 11"'), null);
  assert.equal(ncmSugerido('Capa Carteira Couro'), null);
  assert.equal(ncmSugerido('Capa lisa para Redmi'), null);
  assert.equal(tipoDaPeca('Case Proteção para Fone de Ouvido'), null);
});

function fake(rows) {
  const updates = []; const log = [];
  return { updates, log, pool: { async query(sql, p = []) {
    if (/CREATE TABLE/.test(sql)) return [[]];
    if (/FROM products p\s+WHERE p.status = 'active'/.test(sql)) return [rows];
    if (/UPDATE products SET ncm/.test(sql)) { updates.push(p); return [{}]; }
    if (/INSERT INTO mdv_ncm_ajustes/.test(sql)) { log.push(p); return [{}]; }
    return [[]];
  } } };
}
const R = (id, sku, name, ncm, extra = {}) => ({ id, sku, name, ncm, bling_id: `9${id}`, parent_id: null, is_parent: 0, ...extra });

test('aplicar: pai e filhos fora do tipo; PUT com o produto inteiro e só o NCM trocado; registra para desfazer; o resto fica para o dono', async () => {
  const rows = [R('1', 'CSRC75', 'Capa de silicone para Realme C75', '8517.12.32', { is_parent: 1 }), R('2', 'CSRC75PT', 'Capa de silicone para Realme C75 Cor:Preto', '85171232', { parent_id: '1' }),
    R('3', 'OK1', 'Capa de silicone X', '3926.90.90'), R('4', 'P3D', 'Película 3D Privativa para Iphone 12', ''), R('5', 'HID', 'Película Hidrogel', '8517.12.32')];
  const f = fake(rows); const puts = [];
  const bling = { get: async (path) => ({ status: 200, json: { data: { id: Number(path.split('/')[1]), nome: 'X', estoque: { minimo: 1 }, tributacao: { ncm: '8517.12.32', origem: 0 }, variacoes: [{ id: 1 }] } } }),
    put: async (path, body) => { puts.push([path, body]); return { status: 200, json: {} }; } };
  const n = createNcmAuto({ pool: f.pool, bling, pausaMs: 0 });
  const sim = await n.ajustar({ modo: 'simular' });
  assert.deepEqual(sim.corrigiria.map((x) => [x.sku, x.novo]), [['CSRC75', '3926.90.90'], ['CSRC75PT', '3926.90.90'], ['P3D', '7003.20.00']]);
  assert.deepEqual(sim.paraDono.map((x) => x.sku), ['HID']);
  assert.equal(puts.length, 0);
  const r = await n.ajustar({ modo: 'aplicar' });
  assert.equal(r.feitos.length, 3);
  const [path, body] = puts[0];
  assert.equal(path, 'produtos/91');
  assert.deepEqual(body.tributacao, { ncm: '3926.90.90', origem: 0 });
  assert.deepEqual(body.estoque, { minimo: 1, maximo: 0, crossdocking: 0, localizacao: '' }); /* bling-estoque-minimo-v1: o mínimo volta, o saldo nunca vai */ assert.deepEqual(body.variacoes, [{ id: 1, midia: { imagens: {} } }]); // resto do produto igual (bling-midia-v1: cada variação leva a própria mídia)
  assert.deepEqual(f.updates.map((u) => u[1]), ['1', '2', '4']);
  assert.equal(f.log.length, 3);
});

test('erro do Bling não grava no MdV e vai para a lista de erros', async () => {
  const f = fake([R('1', 'C1', 'Capa de silicone X', '8517.12.32')]);
  const bling = { get: async () => ({ status: 200, json: { data: { id: 91, tributacao: {} } } }), put: async () => ({ status: 400, json: { error: { description: 'NCM inválido' } } }) };
  const r = await createNcmAuto({ pool: f.pool, bling, pausaMs: 0 }).ajustar({ modo: 'aplicar' });
  assert.deepEqual(r.erros.map((e) => e.erro), ['NCM inválido']);
  assert.equal(f.updates.length, 0);
});

test('ncm-auto-v2: decisão do dono — troca (pai + variações) ou mantém; decidido não volta; máquina de película não é película', async () => {
  assert.equal(tipoDaPeca('Máquina Laminadora a Vácuo UV Película Sunshine S-918B'), null);
  const prods = { CPATC: { id: '7', sku: 'CPATC', name: 'Capa Protetora para AirTag', ncm: '4205.00.00', bling_id: '97' }, NBL: { id: '8', sku: 'NBL', name: 'Capa com Teclado', ncm: '8471.60.90', bling_id: '98' } };
  const reg = []; const upd = []; const puts = [];
  const pool = { async query(sql, p = []) {
    if (/CREATE TABLE/.test(sql)) return [[]];
    if (/WHERE UPPER\(TRIM\(sku\)\)/.test(sql)) return [[Object.values(prods).find((x) => x.sku === p[0])].filter(Boolean)];
    if (/WHERE parent_id = \?/.test(sql)) return [[]];
    if (/UPDATE products SET ncm/.test(sql)) { upd.push(p); return [{}]; }
    if (/INSERT INTO mdv_ncm_ajustes/.test(sql)) { reg.push([sql.match(/'(dono[a-z-]*)'/)[1], ...p]); return [{}]; }
    return [[]];
  } };
  const bling = { get: async () => ({ status: 200, json: { data: { id: 97, tributacao: { ncm: '4205.00.00' } } } }), put: async (path, b) => { puts.push(b.tributacao.ncm); return { status: 200 }; } };
  const r = await createNcmAuto({ pool, bling, pausaMs: 0 }).definir({ itens: [{ sku: 'CPATC', ncm: '3926.90.90' }, { sku: 'NBL', ncm: 'manter' }, { sku: 'X', ncm: '1' }] });
  assert.deepEqual(puts, ['3926.90.90']);
  assert.deepEqual(upd, [['3926.90.90', '7']]);
  assert.deepEqual(reg.map((x) => x[0]), ['dono', 'dono-manter']);
  assert.deepEqual(r.itens.map((x) => x.erro || x.para || x.manteve), ['3926.90.90', '8471.60.90', 'NCM precisa de 8 dígitos']);
});
