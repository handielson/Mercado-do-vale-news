'use strict';
// ml-qualidade-v1 (10/12/2026): pedido do dono — "tem como retornar com a nota do próprio anúncio de acordo com a plataforma?".
// A nota de qualidade do ML (GET /item/{id}/performance) vai na rota da descrição (qualidadeMl) e numa rota própria.
const test = require('node:test');
const assert = require('node:assert/strict');
const { qualidadePelaNota, qualidadeNoMl } = require('../services/agentMercadoLivreVideo.cjs');
const { createAgentMlDescricao } = require('../services/agentMercadoLivreDescricao.cjs');

const PERF = { entity_id: 'MLB1001', score: 62, level: 'Standard', level_wording: 'Satisfatória', calculated_at: '2026-12-10T12:00:00Z',
  buckets: [
    { key: 'CHARACTERISTICS', title: 'Ficha técnica', variables: [{ key: 'ATTRS', title: 'Atributos', rules: [
      { key: 'A1', status: 'PENDING', wordings: { title: 'Complete a ficha técnica' } }, { key: 'A2', status: 'COMPLETED', wordings: { title: 'Ok' } }] }] },
    { key: 'PICTURES', title: 'Fotos', variables: [{ key: 'UP_SHORTS', title: 'Clip', rules: [{ key: 'UP_HAS_SHORTS', status: 'PENDING', wordings: { title: 'Adicione um clip' } }] }] },
  ] };

test('qualidadePelaNota: nota, nível e o que falta', () => {
  const q = qualidadePelaNota(PERF);
  assert.equal(q.score, 62);
  assert.equal(q.nivel, 'Satisfatória');
  assert.equal(q.calculadoEm, Date.parse('2026-12-10T12:00:00Z'));
  assert.deepEqual(q.pendentes, [{ titulo: 'Complete a ficha técnica', grupo: 'Ficha técnica' }, { titulo: 'Adicione um clip', grupo: 'Fotos' }]);
  assert.deepEqual(qualidadePelaNota({}), { score: null, nivel: null, calculadoEm: null, pendentes: [] });
});

test('qualidadeNoMl: 404 vira motivo; 429 sobe', async () => {
  const q = await qualidadeNoMl(async () => { throw Object.assign(new Error('x'), { remoteStatus: 404 }); }, 'MLB1');
  assert.equal(q.score, null); assert.match(q.motivo, /404/);
  await assert.rejects(qualidadeNoMl(async () => { throw Object.assign(new Error('x'), { remoteStatus: 429 }); }, 'MLB1'));
});

test('rota qualidade: só GET em /item/{id}/performance, cache de 30 min e fresco=1 lê de novo', async () => {
  const calls = []; let agora = 1000;
  const api = createAgentMlDescricao({ pool: { query: async () => [[]] }, request: async (r, o) => { calls.push([r, o?.method]); return PERF; }, now: () => agora, espera: async () => {}, espacoMs: 0 });
  const a = await api.qualidade({ itemId: 'MLB-1001' });
  assert.equal(a.itemId, 'MLB1001'); assert.equal(a.score, 62);
  const b = await api.qualidade({ itemId: 'MLB1001' });
  assert.equal(b.cache, true);
  await api.qualidade({ itemId: 'MLB1001', fresco: '1' });
  assert.deepEqual(calls, [['/item/MLB1001/performance', 'GET'], ['/item/MLB1001/performance', 'GET']]);
  await assert.rejects(api.qualidade({ itemId: 'xyz' }), /itemId/);
});
