'use strict';
// clima-tv-v1 e video-tv-v1 (30/12/2026)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createClimaTv, noMomento, sensacao } = require('../services/climaTv.cjs');
const { createTvLoja } = require('../services/tvLoja.cjs');
const H = 3600e3; const T0 = Date.parse('2026-12-30T17:00:00Z');
const prev = (ts) => ({ properties: { timeseries: ts.map(([h, t, ur]) => ({ time: new Date(T0 + h * H).toISOString(), data: { instant: { details: { air_temperature: t, relative_humidity: ur } } } })) } });

test('sensação: índice de calor; ar seco quase igual, úmido sobe, fresco não muda', () => {
  assert.equal(Math.round(sensacao(36.5, 25)), 36);
  assert.equal(Math.round(sensacao(32.2, 70)), 41); // tabela do NWS: 90 °F e 70% = 105/106 °F
  assert.equal(sensacao(22, 60), 22);
});
test('noMomento: entre as duas horas; fora da previsão = nada', () => {
  assert.equal(noMomento(prev([[0, 30, 40], [1, 34, 40]]), T0 + H / 2).temp, 32);
  assert.equal(noMomento(prev([[0, 30, 40], [1, 34, 40]]), T0 + 2 * H), null);
  assert.equal(noMomento({}, T0), null);
});
test('clima: não segura o catálogo, guarda 20 min, erro mantém o último e some depois de 3 h', async () => {
  let n = T0 + 60e3; let ok = true; let chamadas = 0; let ua = '';
  const c = createClimaTv({ agora: () => n, fetchImpl: async (u, o) => { chamadas++; ua = o.headers['User-Agent']; if (!ok) throw new Error('fora'); return { ok: true, json: async () => prev([[0, 36, 25], [1, 36, 25], [2, 36, 25], [3, 36, 25], [4, 36, 25], [5, 36, 25]]) }; } });
  assert.deepEqual(c.ler(), []); await c.esperar();
  assert.deepEqual(c.ler().map((x) => [x.cidade, x.temp]), [['Petrolina', 36], ['Juazeiro', 36]]);
  assert.equal(chamadas, 2); assert.match(ua, /mercadodovale/);
  ok = false; n += 21 * 60e3; assert.equal(c.ler().length, 2); await c.esperar(); assert.equal(chamadas, 4);
  n += 60e3; c.ler(); await c.esperar(); assert.equal(chamadas, 4); // espera 5 min depois do erro
  n += 3 * H; assert.deepEqual(c.ler(), []);
});
test('catálogo da TV leva o clima', async () => {
  const tv = createTvLoja({ pool: { query: async () => [[]] }, gerarCatalogo: async () => ({ marcas: [] }), clima: { ler: () => [{ cidade: 'Petrolina', temp: 36, sensacao: 36 }] } });
  assert.equal((await tv.catalogoComProg()).clima[0].temp, 36);
});
test('página: vídeo só pelo VideoTv (solta o anterior antes de abrir); clima fora da foto da ficha', () => {
  const s = fs.readFileSync(require.resolve('../pages/display/TvLojaPage.tsx'), 'utf8');
  assert.equal((s.match(/<video /g) || []).length, 1);
  assert.equal((s.match(/<VideoTv /g) || []).length, 2);
  assert.match(s, /removeAttribute\('src'\); v\.load\(\)/);
  assert.match(s, /cat=\{cat\} semClima/);
});
