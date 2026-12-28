'use strict';
// descricao-auto-v1 (dono, 28/12/2026): a descrição curta se ajusta sozinha em todos os produtos.
const test = require('node:test'); const assert = require('node:assert/strict');
process.env.MDV_TESTE = '1';
const { criarDescricaoAuto, passoCurta, semCor, semSku, efetiva, curta } = require('../services/descricaoAuto.cjs');
const { createEntradaConferencia } = require('../services/entradaConferenciaServer.cjs');
const BOA = `<p>${'Texto bom do cadastro da peça. '.repeat(9)}</p>`;
const base = { status: 'active', stock_quantity: 0, estoque_filhos: 0, pecas: 0, kit_filho: null, parent_id: null, specs: null, categoria: 'Capinhas', desc_pai: null };
function banco(produtos, pecas = {}, espera = []) {
  const ups = [];
  return { ups, async query(sql, v = []) {
    if (/^CREATE TABLE/.test(sql)) return [{}];
    if (/AS kit_filho/.test(sql)) return [produtos.filter((p) => p.status === 'active')];
    if (/FROM product_combos pc JOIN products p/.test(sql)) return [pecas[v[0]] || []];
    if (/proxima > NOW/.test(sql)) return [espera.map((product_id) => ({ product_id }))];
    if (/FROM entrada_conferencias/.test(sql)) return [[]];
    if (/^SELECT parent_id, specs/.test(sql)) return [produtos.filter((p) => v.includes(p.parent_id))];
    if (/AS garantia/.test(sql)) return [produtos.filter((p) => v.includes(p.id)).reverse()];
    if (/^SELECT description FROM products/.test(sql)) return [produtos.filter((p) => p.id === v[0])];
    if (/^INSERT INTO mdv_descricao_auto/.test(sql)) { ups.push(['reg', v[0], v[1]]); return [{}]; }
    if (/^UPDATE products SET description = \? WHERE id = \?$/.test(sql)) { ups.push(['desc', v[1], v[0]]); produtos.find((p) => p.id === v[1]).description = v[0]; return [{}]; }
    throw new Error(`sql? ${sql.slice(0, 80)}`);
  } };
}
const montar = createEntradaConferencia({ pool: banco([]), bling: { get() {}, put() {} }, manualCost: {}, logger: {} }).montarDescricaoComposta;

test('kit com descrição curta é montado das peças, sem IA; peça curta usa a do pai; sem peça boa, espera', async () => {
  const ps = [{ ...base, id: 'k1', sku: 'CB3-A', description: 'Kit com: - 3x', pecas: 2 }, { ...base, id: 'k2', sku: 'CB3-B', description: '', pecas: 1 }, { ...base, id: 'pai', sku: 'CB3', description: '', kit_filho: 'k1' }];
  const b = banco(ps, { k1: [{ quantity: 3, name: 'Película 3D', description: BOA }, { quantity: 1, name: 'Capa Redmi 10C Cor:Ciano', description: 'Capa', desc_pai: BOA }], k2: [{ quantity: 1, name: 'X', description: 'curta', desc_pai: null }] });
  const r = await criarDescricaoAuto({ pool: b, logger: {}, montar }).montarKits();
  assert.deepEqual(r, { feitos: ['CB3-A', 'CB3'], esperando: ['CB3-B'] });
  assert.match(ps[0].description, /3x Película 3D/); assert.match(ps[0].description, /Cor:Ciano/); assert.ok(ps[0].description.split('Texto bom').length > 10);
  assert.match(ps[2].description, /1x Capa Redmi 10C</, 'o pai da família sai sem a cor'); assert.doesNotMatch(ps[2].description, /Ciano/);
});
test('fila da Débora: com estoque primeiro; fora kit, pai de kit, serviço, variação que herda e quem espera nova tentativa', async () => {
  const ps = [{ ...base, id: 'a', sku: 'A', description: '0' }, { ...base, id: 'b', sku: 'B', description: null, estoque_filhos: 2 }, { ...base, id: 'k', sku: 'K', description: '', pecas: 1 }, { ...base, id: 'pk', sku: 'PK', description: '', kit_filho: 'k' },
    { ...base, id: 's', sku: 'S', description: '', categoria: 'CS Mensalidade' }, { ...base, id: 'v', sku: 'V', description: '', parent_id: 'b' }, { ...base, id: 'v2', sku: 'V2', description: '', parent_id: 'b', specs: '{"_inherit_parent_description":false}' },
    { ...base, id: 'e', sku: 'E', description: '' }, { ...base, id: 'ok', sku: 'OK', description: BOA }];
  const api = criarDescricaoAuto({ pool: banco(ps, {}, ['e']), logger: {}, montar });
  assert.deepEqual((await api.fila()).map((p) => p.sku), ['B', 'A', 'V2']);
  const p = await api.pendentes(2);
  assert.equal(p.fila, 3); assert.deepEqual(p.itens.map((i) => [i.productId, i.auto, i.conferenciaId]), [['b', true, null], ['a', true, null]]);
});
test('gravar: guarda a antiga, não troca descrição que já está boa, não mexe em mais nada', async () => {
  const ps = [{ ...base, id: 'a', sku: 'A', description: 'curta' }, { ...base, id: 'ok', sku: 'OK', description: BOA }]; const b = banco(ps);
  const api = createEntradaConferencia({ pool: { query: async (s, v) => (/^ALTER|information_schema/.test(s) ? [[{ c: 'x' }]] : b.query(s, v)) }, bling: { get() {}, put() {} }, manualCost: {}, logger: {} });
  assert.deepEqual(await api.gravarDescricao({ auto: true, productId: 'a', html: BOA, nota: 'Débora 9,5' }), { ok: true });
  assert.equal(ps[0].description, BOA);
  assert.deepEqual(await api.gravarDescricao({ auto: true, productId: 'ok', html: `${BOA}x` }), { ok: true, jaFeita: true });
  await assert.rejects(api.gravarDescricao({ auto: true, productId: 'a', html: `${BOA}<script>1</script>` }), /código/);
  assert.deepEqual(b.ups.map((u) => u[0]), ['reg', 'desc']);
});
test('card: descrição curta fica azul "na fila", nunca pede clique; variação usa a do pai', () => {
  const { passosDoProduto } = createEntradaConferencia({ pool: banco([]), bling: { get() {}, put() {} }, manualCost: {}, logger: {} });
  const passo = (p, desc) => passosDoProduto({ status: 'active', images: '[]', ...p }, { desc }).passos.find((x) => x.id === 'descricao');
  const c = passo({ description: 'x' });
  assert.equal(c.estado, 'fazendo'); assert.match(c.det, /sozinha/); assert.doesNotMatch(c.det, /clique em/);
  assert.equal(passo({ description: '' }, { descricao: BOA, doPai: true }).estado, 'ok');
  assert.deepEqual(passoCurta({ servico: true })[0], 'ok');
  assert.match(passoCurta({ reg: { estado: 'pulada', nota: 'motivo', proxima: '2027-01-04T12:00:00Z' } })[1], /em 04\/01/);
  assert.equal(semSku('A17 - AXXX0001', 'AXXX0001'), 'A17'); assert.equal(semSku('Mouse LEY-28', 'X1'), 'Mouse LEY-28');
  assert.equal(semCor('Película 3D Cor:Preto'), 'Película 3D'); assert.ok(curta('<p>0</p>')); assert.equal(efetiva({ parent_id: 'p', description: 'd' }, BOA), BOA);
});
test('ficha do pai vem do que é igual em todas as variações (sem cor, RAM e armazenamento)', () => {
  const { fichaComum } = require('../services/descricaoAuto.cjs');
  assert.deepEqual(fichaComum([{ color: 'Azul', ram: '4GB', bateria: '5000 mAh', tela: '6.7', _x: 1 }, '{"color":"Preto","ram":"6GB","bateria":"5000 mAh","tela":"6.9"}', { bateria: '' }]), { bateria: '5000 mAh' });
  assert.deepEqual(fichaComum([]), {});
});
