'use strict';
// agent-ml-mural-v1 (07/12/2026): mural do Mercado Livre no escritório (painel 1.37.0).
// Rota só de leitura GET /agent/monitor/ml/mural: reputação, anúncios por status, perguntas sem resposta (só quantidade e idade).
// Cache de 10 min; parte que falha vira "sem dado agora" sem derrubar o resto; nada de texto de pergunta nem dado de cliente.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMuralMl, registerMuralMlRoutes, CACHE_MURAL_MS, corDoNivel } = require('../services/agentMercadoLivreMural.cjs');
const { MODULES } = require('../scripts/deploy-agent-ml-draft.cjs');

const SELLER = '123456';
const USER = { id: 123456, nickname: 'LOJA', email: 'dono@x.com', phone: { number: '87999999999' }, address: { city: 'Petrolina' }, identification: { number: '12345678900' },
  seller_reputation: { level_id: '5_green', power_seller_status: null,
    transactions: { canceled: 28, completed: 131, period: 'historic', ratings: { negative: 0, neutral: 1, positive: 0 }, total: 159 },
    metrics: { sales: { period: '365 days', completed: 131 }, claims: { period: '365 days', rate: 0.0125, value: 2 },
      delayed_handling_time: { period: '365 days', rate: 0.0538, value: 7 }, cancellations: { period: '365 days', rate: 0.0062, value: 1 } } } };
const TOTAIS = { 'status=active': 621, 'status=paused': 182, 'status=closed': 3, 'status=under_review': 0, 'status=paused&sub_status=waiting_for_patch': 1, 'status=paused&sub_status=out_of_stock': 160 };
const PERGUNTAS = { total: 2, limit: 1, questions: [{ id: 9, date_created: '2026-12-06T20:00:00.000-04:00', text: 'meu cpf é 123 e meu zap 87999', from: { id: 777, nickname: 'CLIENTE' }, status: 'UNANSWERED' }] };

function fakeMl({ falhar = {} } = {}) {
  const calls = [];
  const request = async (resource, options = {}) => {
    calls.push({ resource, method: options.method || 'GET' });
    for (const [pedaco, st] of Object.entries(falhar)) if (resource.includes(pedaco)) throw Object.assign(new Error(`Mercado Livre API ${st}: {"segredo":"abc"}`), { remoteStatus: st });
    if (resource === `/users/${SELLER}`) return USER;
    if (resource.startsWith(`/users/${SELLER}/items/search?`)) {
      const q = new URLSearchParams(resource.split('?')[1]);
      const chave = ['status', 'sub_status'].filter((k) => q.get(k)).map((k) => `${k}=${q.get(k)}`).join('&');
      assert.equal(q.get('limit'), '0', 'só a contagem');
      return { paging: { total: TOTAIS[chave] ?? 0 }, results: [] };
    }
    if (resource.startsWith('/questions/search?')) return PERGUNTAS;
    throw new Error(`rota inesperada ${resource}`);
  };
  return { calls, request };
}
const fakePool = () => ({ query: async (sql) => (/mercado_livre_settings/.test(sql) ? [[{ user_id: SELLER }]] : [[]]) });

test('cor do termômetro: 1_red..5_green viram cor e nível; desconhecido = null', () => {
  assert.deepEqual(corDoNivel('5_green'), { nivel: 5, cor: 'verde' });
  assert.deepEqual(corDoNivel('4_light_green'), { nivel: 4, cor: 'verde-claro' });
  assert.deepEqual(corDoNivel('3_yellow'), { nivel: 3, cor: 'amarelo' });
  assert.deepEqual(corDoNivel('2_orange'), { nivel: 2, cor: 'laranja' });
  assert.deepEqual(corDoNivel('1_red'), { nivel: 1, cor: 'vermelho' });
  assert.deepEqual(corDoNivel(null), { nivel: null, cor: null });
});

test('mural: conta, anúncios e perguntas com os números do ML (só GET, só contagem)', async () => {
  let agora = Date.parse('2026-12-07T13:00:00Z');
  const ml = fakeMl();
  const api = createMuralMl({ pool: fakePool(), request: ml.request, now: () => agora });
  const m = await api.mural();
  assert.equal(m.atualizadoEm, agora);
  assert.deepEqual(m.conta, { ok: true, nivel: 5, cor: 'verde', levelId: '5_green', mercadoLider: null,
    reclamacoes: { pct: 1.25, qtd: 2 }, atrasos: { pct: 5.38, qtd: 7 }, cancelamentos: { pct: 0.62, qtd: 1 }, periodo: '365 days',
    vendasConcluidas: { qtd: 131, periodo: '365 days' } });
  assert.deepEqual(m.anuncios, { ok: true, ativos: 621, pausados: 182, fechados: 3, emRevisao: 0, aCorrigir: 1, semEstoque: 160 });
  assert.deepEqual(m.perguntas, { ok: true, semResposta: 2, maisAntigaEm: Date.parse('2026-12-07T00:00:00Z') });
  assert.ok(ml.calls.every((c) => c.method === 'GET'));
  const q = ml.calls.find((c) => c.resource.startsWith('/questions/search?')).resource;
  assert.match(q, /seller_id=123456/); assert.match(q, /status=UNANSWERED/); assert.match(q, /sort_types=ASC/);
});

test('mural: sem dado de cliente nem texto de pergunta (e-mail, telefone, documento, apelido de quem perguntou)', async () => {
  const api = createMuralMl({ pool: fakePool(), request: fakeMl().request, now: () => 1 });
  const s = JSON.stringify(await api.mural());
  assert.doesNotMatch(s, /cpf|zap|CLIENTE|777|dono@x|87999999999|12345678900|Petrolina|LOJA/);
});

test('mural: cache de 10 min (não martela o ML); depois disso consulta de novo', async () => {
  let agora = 1_000_000;
  const ml = fakeMl();
  const api = createMuralMl({ pool: fakePool(), request: ml.request, now: () => agora });
  await api.mural();
  const n = ml.calls.length;
  agora += CACHE_MURAL_MS - 1;
  const m2 = await api.mural();
  assert.equal(ml.calls.length, n, 'dentro dos 10 min não chama o ML');
  assert.equal(m2.cache, true);
  agora += 2;
  await api.mural();
  assert.equal(ml.calls.length, n * 2);
  assert.equal(CACHE_MURAL_MS, 10 * 60e3);
});

test('mural: parte que falha vira "sem dado agora" (com o status), sem derrubar as outras e sem detalhe do ML', async () => {
  const ml = fakeMl({ falhar: { '/questions/': 403, 'status=closed': 500 } });
  const api = createMuralMl({ pool: fakePool(), request: ml.request, now: () => 1 });
  const m = await api.mural();
  assert.equal(m.conta.ok, true);
  assert.deepEqual(m.perguntas, { ok: false, erro: 'sem dado agora', status: 403 });
  assert.equal(m.anuncios.ok, true); assert.equal(m.anuncios.ativos, 621); assert.equal(m.anuncios.fechados, null);
  assert.doesNotMatch(JSON.stringify(m), /segredo|abc/);
  const tudo = createMuralMl({ pool: fakePool(), request: async () => { throw Object.assign(new Error('x'), { remoteStatus: 503 }); }, now: () => 1 });
  const t = await tudo.mural();
  assert.equal(t.conta.ok, false); assert.equal(t.anuncios.ok, false); assert.equal(t.perguntas.ok, false);
  const semConta = createMuralMl({ pool: { query: async () => [[]] }, request: fakeMl().request, now: () => 1 });
  const s = await semConta.mural();
  assert.equal(s.conta.ok, false); assert.match(s.conta.motivo, /Conecte a conta principal/);
});

test('mural: MercadoLíder quando houver (platinum/gold/silver)', async () => {
  const ml = fakeMl();
  const req = async (r, o) => (r === `/users/${SELLER}` ? { ...USER, seller_reputation: { ...USER.seller_reputation, power_seller_status: 'platinum' } } : ml.request(r, o));
  const m = await createMuralMl({ pool: fakePool(), request: req, now: () => 1 }).mural();
  assert.equal(m.conta.mercadoLider, 'MercadoLíder Platinum');
});

test('rota: sem chave 401; com chave 200 no-store; nunca POST', async () => {
  const rotas = {};
  const ml = fakeMl();
  registerMuralMlRoutes({ get: (u, fn) => { rotas[`GET ${u}`] = fn; }, post: (u) => { throw new Error(`POST ${u}`); } }, { pool: fakePool(), authorize: (h) => h['x-agent-key'] === 'k', request: ml.request, now: () => 1 });
  const reply = () => { const r = { status: 200, headers: {}, body: null }; r.code = (s) => { r.status = s; return r; }; r.header = (k, v) => { r.headers[k] = v; return r; }; r.send = (b) => { r.body = b; return r; }; return r; };
  const r1 = reply(); await rotas['GET /agent/monitor/ml/mural']({ headers: {} }, r1);
  assert.equal(r1.status, 401); assert.equal(ml.calls.length, 0);
  const r2 = reply(); const out = await rotas['GET /agent/monitor/ml/mural']({ headers: { 'x-agent-key': 'k' } }, r2);
  assert.equal(r2.status, 200); assert.equal(r2.headers['Cache-Control'], 'no-store'); assert.equal(out.anuncios.ativos, 621);
});

test('deploy: o script da equipe leva também o módulo do mural', () => {
  assert.deepEqual(MODULES.slice(0, 2), ['services/agentMercadoLivreDraft.cjs', 'services/agentMercadoLivreMural.cjs']);
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'services', 'agentMercadoLivreDraft.cjs'), 'utf8');
  assert.match(src, /registerMuralMlRoutes\(fastify/);
});
