'use strict';
// pendencias-cadastro-v1: o que é pendência, validação, gravação no MdV, agente que leva ao Bling e link de quem preenche.
process.env.MDV_TESTE = '1';
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path');
const { avaliar, validar, createPendencias } = require('../services/pendenciasCadastro.cjs');
const OK = { id: 'p1', sku: 'X1', name: 'Cabo USB', categoria: 'Cabos', price_cost: '500.00', price_retail: '2000.00', weight_kg: '0.0850', dimensions: '{"height_cm":10,"width_cm":8,"depth_cm":2}', fotos: 1, foto: 'https://f/1.jpg', video_url: 'https://videos.mercadodovale.com.br/X1.mp4', ncm: '8544.42.00', is_combo: 0, stock_quantity: 3, bling_id: '99', unidades: 0 };
test('avaliar: completo não tem pendência; cada falta aparece', () => {
  assert.deepEqual(avaliar(OK), {});
  const f = avaliar({ ...OK, price_cost: null, price_retail: 0, weight_kg: null, dimensions: null, fotos: 0, foto: null, video_url: null, ncm: null });
  assert.deepEqual(Object.keys(f).sort(), ['custo', 'foto', 'medidas', 'ncm', 'peso', 'preco', 'video']);
});
test('avaliar: suspeitos (custo, peso padrão, película em caixa) somem quando a pessoa confirma o mesmo valor', () => {
  const caro = { ...OK, price_cost: '2000.00' }; assert.equal(avaliar(caro).custo, 'custo igual ao preço'); assert.deepEqual(avaliar(caro, { conferido: (_, c) => (c === 'custo' ? '2000' : null) }), {});
  assert.equal(avaliar({ ...OK, price_cost: '1.00' }).custo, 'custo muito baixo');
  const p = { ...OK, weight_kg: '0.2000', dimensions: '{"height_cm":20,"width_cm":14,"depth_cm":7}' }; assert.deepEqual(Object.keys(avaliar(p)), ['peso', 'medidas']);
  assert.match(avaliar(p, { conferido: (_, c) => (c === 'peso' ? '0.3' : null) }).peso, /padrão/); // confirmado com outro valor não vale
  assert.match(avaliar({ ...OK, name: 'Película 3D', dimensions: p.dimensions }).medidas, /película/);
});
test('avaliar: aparelho com IMEI e kit não pedem custo; kit com peças pesadas não pede peso; vídeo da família serve; link quebrado aparece', () => {
  assert.equal(avaliar({ ...OK, categoria: 'Smartphones', price_cost: null }).custo, undefined); assert.equal(avaliar({ ...OK, unidades: 2, price_cost: null }).custo, undefined);
  const kit = { ...OK, is_combo: 1, price_cost: null, weight_kg: null }; assert.deepEqual(avaliar(kit, { pecas: [{ peso: 1, q: 2, dimensions: '{}' }] }), {}); assert.equal(avaliar(kit, { pecas: [{ peso: 0, q: 2 }] }).peso, 'sem peso');
  assert.equal(avaliar({ ...OK, video_url: '' }, { familiaTemVideo: true }).video, undefined); assert.equal(avaliar(OK, { videoQuebrado: true }).video, 'link do vídeo não abre');
  assert.equal(avaliar({ ...OK, price_cost: null }, { custoDasPecas: true }).custo, undefined);
  assert.equal(avaliar(OK, { avisos: [{ campo: 'outro', texto: 'contar' }] }).outro, 'contar');
});
test('validar: vírgula, gramas, medidas, NCM e avisos de valor estranho', () => {
  assert.equal(validar('custo', '1.234,50', OK).novo, '123450'); assert.equal(validar('custo', '4,87', OK).aviso, null); assert.match(validar('custo', '25', OK).aviso, /não é menor/);
  assert.equal(validar('peso', '85', OK).novo, '0.085'); assert.match(validar('peso', '8500', OK).aviso, /Antes eram 85 g/); assert.throws(() => validar('peso', '0', OK));
  assert.equal(validar('medidas', { a: '17', l: '8', c: '1,5' }, OK).novo, '17x8x1.5'); assert.throws(() => validar('medidas', { a: '17', l: '', c: '1' }, OK));
  assert.equal(validar('ncm', '8544.42.00', OK).novo, '85444200'); assert.throws(() => validar('ncm', '123', OK));
});
function mundo() {
  const p = { ...OK, price_cost: null, weight_kg: '0.2000' }; const log = []; const avisos = []; const sqls = [];
  const pool = { async query(sql, a = []) {
    sqls.push(sql);
    if (/^SELECT p\.id, p\.sku/.test(sql.trim())) return [[{ ...p }]];
    if (/^INSERT INTO mdv_pendencias \(/.test(sql)) { log.push({ id: log.length + 1, product_id: a[0], sku: a[1], campo: a[2], antes: a[3], depois: a[4], por: a[5], estado: a[6], nota: a[7], tentativas: 0, reaberto: 0 }); return [{}]; }
    if (/SELECT product_id, campo, depois, reaberto/.test(sql)) return [log];
    if (/WHERE estado = 'pendente'/.test(sql)) return [log.filter((l) => l.estado === 'pendente')];
    if (/SET estado = 'feito', nota/.test(sql)) { const l = log.find((x) => x.id === a[1]); l.estado = 'feito'; l.nota = a[0]; return [{}]; }
    if (/SET tentativas = \?/.test(sql)) { for (const id of a.slice(3)) { const l = log.find((x) => x.id === id); l.tentativas = a[0]; l.nota = a[1]; l.estado = a[2]; } return [{}]; }
    if (/^UPDATE products SET weight_kg/.test(sql)) { p.weight_kg = String(a[0]); return [{}]; }
    if (/FROM shopee_products/.test(sql)) return [[{ conta: 'primary', item: 7 }]];
    if (/FROM tiktok_shop_products/.test(sql)) return [[{ id: 't1' }]];
    if (/FROM mdv_pendencias_links WHERE hash/.test(sql)) return [mundo.link ? [{ id: 1, nome: 'Ana' }] : []];
    return [[]];
  } };
  const puts = []; let falhar = false; const anuncios = [];
  const bling = { async get(c) { return c.startsWith('produtos/fornecedores') ? { status: 200, json: { data: [{ id: 5, precoCusto: 0, precoCompra: 3.2, padrao: true, fornecedor: { id: 0 } }] } } : { status: 200, json: { data: { id: 99, nome: 'Cabo', estoque: { minimo: 2, saldoVirtualTotal: 3 }, midia: { imagens: { internas: [{ link: 'https://s3/a' }] } } } } }; },
    async put(c, b) { puts.push([c, b]); return falhar ? { status: 400, json: { error: { description: 'recusado' } } } : { status: 200, json: {} }; } };
  const manualCost = { async updateCost(id, b) { assert.equal(b.expected_cost_cents, null); p.price_cost = String(b.cost_cents); return { ok: true }; } };
  const clientes = { shopee: { ler: async () => ({ item_id: 7, item_status: 'NORMAL' }), editar: async (c, it, x) => { anuncios.push(['shopee', x]); } }, tiktok: async (m, r, x) => { anuncios.push(['tiktok', x]); } };
  const api = createPendencias({ pool, bling, manualCost, enviarArquivo: async () => ({}), pausaMs: 0, clientes, avisar: async (g, l) => { avisos.push([g, l.join('\n')]); }, logger: { warn() {}, error() {} } });
  return { api, log, puts, avisos, anuncios, falha: (v) => { falhar = v; }, p, sqls };
}
test('salvar grava no MdV na hora; o agente leva custo, peso e anúncios, sem saldo e sem mexer no preço de compra nem na foto', async () => {
  const m = mundo();
  let r = await m.api.salvar({ productId: 'p1', campo: 'custo', valor: '4,87' }, 'Ana'); assert.equal(m.p.price_cost, '487'); assert.equal(r.item.pend.custo, undefined); assert.ok(r.item.pend.peso);
  r = await m.api.salvar({ productId: 'p1', campo: 'peso', valor: '85' }, 'Ana'); assert.deepEqual(r.item.pend, {}); assert.deepEqual(m.log.map((l) => [l.campo, l.antes, l.depois, l.por, l.estado]), [['custo', '', '487', 'Ana', 'pendente'], ['peso', '0.2', '0.085', 'Ana', 'pendente']]);
  const x = await m.api.rodada(); assert.equal(x.produtos, 1);
  assert.equal(m.puts[0][0], 'produtos/99'); assert.equal(m.puts[0][1].pesoBruto, 0.085); assert.ok(!JSON.stringify(m.puts[0][1]).includes('saldo')); assert.equal(m.puts[0][1].estoque.minimo, 2); assert.deepEqual(m.puts[0][1].midia.imagens.imagensURL, [{ link: 'https://s3/a' }]);
  assert.equal(m.puts[1][0], 'produtos/fornecedores/5'); assert.equal(m.puts[1][1].precoCusto, 4.87); assert.equal(m.puts[1][1].precoCompra, 3.2);
  assert.deepEqual(m.anuncios, [['shopee', { weight: 0.085 }], ['tiktok', { package_weight: { unit: 'KILOGRAM', value: '0.085' } }]]); assert.ok(m.log.every((l) => l.estado === 'feito'));
});
test('valor estranho pede confirmação; "está certo" tira da lista sem mexer no Bling', async () => {
  const m = mundo(); await assert.rejects(m.api.salvar({ productId: 'p1', campo: 'custo', valor: '30' }), (e) => e.code === 'confirmar' && e.statusCode === 409); assert.equal(m.log.length, 0);
  const r = await m.api.salvar({ productId: 'p1', campo: 'peso', certo: true }); assert.equal(r.item.pend.peso, undefined); assert.equal(m.log[0].estado, 'feito'); await m.api.rodada(); assert.equal(m.puts.length, 0);
});
test('Bling recusou: tenta 6 vezes, avisa uma vez e fica como erro', async () => {
  const m = mundo(); m.falha(true); await m.api.salvar({ productId: 'p1', campo: 'peso', valor: '85' }); for (let i = 0; i < 8; i++) await m.api.rodada();
  assert.equal(m.log[0].estado, 'erro'); assert.equal(m.log[0].tentativas, 6); assert.equal(m.avisos.length, 1); assert.match(m.avisos[0][1], /X1[\s\S]*recusado/);
});
test('rotas: sem link vale só administrador; link cancelado ou errado não entra; criar link é só do administrador', async () => {
  const m = mundo(); const rotas = {}; const f = (v) => (u, o, h) => { rotas[`${v} ${u}`] = { o, h }; }; const trava = async (req, reply) => reply.code(401).send({ error: 'admin' });
  m.api.register({ get: f('GET'), post: f('POST') }, { requireAdminBearerToken: trava });
  const rep = () => { const r = { st: 200, code(c) { r.st = c; return r; }, send(b) { r.b = b; return r; }, header() { return r; } }; return r; }; const pre = rotas['GET /pendencias/lista'].o.preHandler;
  let r = rep(); await pre({ headers: {} }, r); assert.equal(r.st, 401); mundo.link = false; r = rep(); await pre({ headers: { 'x-pendencias': 'a'.repeat(32) } }, r); assert.equal(r.st, 401); assert.match(r.b.error, /não vale mais/);
  mundo.link = true; r = rep(); const req = { headers: { 'x-pendencias': 'a'.repeat(32) } }; await pre(req, r); assert.equal(r.st, 200); assert.equal(req.pendPor, 'Ana');
  for (const k of Object.keys(rotas)) if (k.includes('/admin/')) assert.equal(rotas[k].o.preHandler, trava); else assert.equal(rotas[k].o.preHandler, pre);
  assert.throws(() => m.api.register({ get() {}, post() {} }, {}));
});
test('tela: rota do admin protegida, rota do link, menu e módulo no deploy', () => {
  const l = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(l('routes/index.tsx'), /path: "\/admin\/pendencias"[\s\S]{0,160}requireAdmin=\{true\}/); assert.match(l('routes/index.tsx'), /path: "\/pendencias"/); assert.match(l('layouts/AdminLayout.tsx'), /'\/admin\/pendencias'/);
  assert.match(l('pages/admin/PendenciasPage.tsx'), /x\.estoque > 0 \|\| !!x\.pend\.outro/); // contagem de prateleira aparece mesmo com estoque zerado
  assert.match(l('scripts/deploy-entrada-conferencia.cjs'), /pendenciasCadastro\.cjs/); assert.match(l('services/entradaConferenciaServer.cjs'), /pendenciasCadastro\.cjs/);
});

test('medida padrão entra na lista mesmo com o peso certo, sai quando a pessoa confirma, e avisa se tem anúncio pausado', () => {
  const p = { ...OK, dimensions: '{"height_cm":20,"width_cm":14,"depth_cm":7}' };
  assert.equal(avaliar(p).medidas, 'medida padrão, conferir'); assert.match(avaliar(p, { pausados: 2 }).medidas, /2 anúncios pausados/);
  assert.deepEqual(avaliar(p, { conferido: (_, c) => (c === 'medidas' ? '20x14x7' : null) }), {});
});
