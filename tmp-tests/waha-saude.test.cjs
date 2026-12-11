// waha-saude-v1: o retrato do monitor (Doutor Davi) traz o WAHA, lido do JSON do vigia da VPS.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBotMonitorApi } = require('../services/botMonitorApi.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'waha-saude-'));
const f = path.join(dir, 'waha-saude.json');

test('lê status, RAM, pico e último reinício do vigia', () => {
  fs.writeFileSync(f, JSON.stringify({ em: '2026-12-11T02:35:00Z', status: 'WORKING', ramMiB: 2881, picoRam24hMiB: 3100, livreVpsMiB: 7800,
    iniciadoEm: '2026-12-11T02:30:24Z', falhasSeguidas: 0, ultimoReinicio: { em: '2026-12-11T07:00:00Z', ok: true, segundos: 56, tentativas: 1 } }));
  const w = createBotMonitorApi({ pool: {}, key: 'k'.repeat(40), fetchImpl: null, wahaSaudePath: f }).wahaSaude();
  assert.equal(w.status, 'WORKING');
  assert.equal(w.ram_mib, 2881);
  assert.equal(w.pico_ram_24h_mib, 3100);
  assert.equal(w.livre_vps_mib, 7800);
  assert.deepEqual(w.ultimo_reinicio, { em: '2026-12-11T07:00:00Z', ok: true, segundos: 56, tentativas: 1 });
});

test('sem arquivo ou arquivo quebrado = desconhecido (não derruba o retrato)', () => {
  const api = createBotMonitorApi({ pool: {}, key: 'k'.repeat(40), fetchImpl: null, wahaSaudePath: path.join(dir, 'nao-existe.json') });
  assert.equal(api.wahaSaude().status, 'desconhecido');
  fs.writeFileSync(f, '{quebrado');
  assert.equal(createBotMonitorApi({ pool: {}, key: 'k'.repeat(40), fetchImpl: null, wahaSaudePath: f }).wahaSaude().status, 'desconhecido');
});

test('o snapshot manda o campo waha', () => {
  const src = fs.readFileSync(path.join(__dirname, '../services/botMonitorApi.cjs'), 'utf8');
  assert.match(src, /waha: wahaSaude\(\)/);
});
