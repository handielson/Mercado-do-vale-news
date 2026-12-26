'use strict';
// bling-saida-429-v1: a baixa de estoque da venda no Bling não se perde no limite de chamadas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fetchBling429, ESPERAS_MS } = require('../services/blingStockRetry.cjs');
const { patch, MARK } = require('../scripts/deploy-bling-saida-429.cjs');

function cena(statuses) {
  let n = 0; const esperas = [];
  const fetchImpl = async () => { const status = statuses[Math.min(n, statuses.length - 1)]; n += 1; return { status, ok: status < 300, text: async () => '' }; };
  return { opts: { fetchImpl, sleep: async (t) => { esperas.push(t); }, random: () => 0 }, chamadas: () => n, esperas };
}
test('429 e depois ok: lança uma vez só', async () => {
  const c = cena([429, 429, 200]);
  assert.equal((await fetchBling429('u', {}, c.opts)).status, 200);
  assert.equal(c.chamadas(), 3);
  assert.deepEqual(c.esperas, ESPERAS_MS.slice(0, 2));
});
test('429 sempre: desiste e devolve o 429 para a venda registrar a falha', async () => {
  const c = cena([429]);
  assert.equal((await fetchBling429('u', {}, c.opts)).status, 429);
  assert.equal(c.chamadas(), ESPERAS_MS.length + 1);
});
test('erro 500 e erro de rede não repetem (poderia baixar em dobro)', async () => {
  const c = cena([500, 200]);
  assert.equal((await fetchBling429('u', {}, c.opts)).status, 500);
  assert.equal(c.chamadas(), 1);
  let n = 0;
  await assert.rejects(fetchBling429('u', {}, { fetchImpl: async () => { n += 1; throw new Error('rede'); } }), /rede/);
  assert.equal(n, 1);
});
test('os dois server usam a nova tentativa no stock-sync, e o patch é idempotente', () => {
  for (const f of ['vps_server.js', 'vps_server.cjs']) {
    const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const ini = s.indexOf("if (resource === 'stock-sync')");
    const bloco = s.slice(ini, s.indexOf("if (resource === 'sync-prices-vps')", ini));
    assert.ok(bloco.includes(MARK), f);
    assert.equal(bloco.split('fetchBling429(').length - 1, 2, f);
    assert.equal(/await fetch\(/.test(bloco), false, f);
    assert.equal(patch(s), s.replace(/\r\n/g, '\n'), f);
  }
});
