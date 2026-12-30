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
test('tv-video-leve-v1: a TV recebe a cópia leve; vídeo do cadastro não muda; fora da TV e arquivo ruim são recusados', async () => {
  const os = require('node:os'); const path = require('node:path'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvv-'));
  const O = 'https://v/a.mp4'; const banco = {};
  const pool = { query: async (sql, p) => { if (/^INSERT/.test(sql)) { banco['videos-tv'] = p[0]; return [{}]; } if (/videos-tv/.test(sql)) return [banco['videos-tv'] ? [{ v: banco['videos-tv'] }] : []]; return [[]]; } };
  const cat = { marcas: [{ marca: 'X', modelos: [{ id: '1', video: O, variacoes: [] }, { id: '2', video: '', variacoes: [] }] }] };
  const tv = createTvLoja({ pool, uploadsDir: dir, gerarCatalogo: async () => cat, clima: { ler: () => [] } });
  assert.deepEqual((await tv.listarVideosTv()).videos, [{ original: O, assinatura: '', url: '' }]);
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(12000)]);
  await assert.rejects(tv.salvarVideoTv({ original: 'https://v/outro.mp4', assinatura: 'e', mp4: mp4.toString('base64') }), /fora da TV/);
  await assert.rejects(tv.salvarVideoTv({ original: O, assinatura: 'e', mp4: Buffer.alloc(12000).toString('base64') }), /inválido/);
  await tv.salvarVideoTv({ original: O, assinatura: 'e' });
  assert.equal((await tv.catalogoComProg()).marcas[0].modelos[0].video, O); // original já serve
  const r = await tv.salvarVideoTv({ original: O, assinatura: 'e2', mp4: mp4.toString('base64') });
  assert.equal((await tv.catalogoComProg()).marcas[0].modelos[0].video, r.url);
  assert.equal(cat.marcas[0].modelos[0].video, O);
  assert.equal((await tv.listarVideosTv()).videos[0].assinatura, 'e2');
  assert.equal(fs.readdirSync(path.join(dir, 'tv-videos')).length, 1);
  fs.rmSync(dir, { recursive: true });
});
