'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { createSeoGsc } = require('../services/seoSearchConsole.cjs');

test('seo-gsc-v1: token da conta de serviço (guardado) e consulta do Search Console em números', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsc-'));
  const keyPath = path.join(dir, 'k.json');
  fs.writeFileSync(keyPath, JSON.stringify({ client_email: 'x@y.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
  const chamadas = [];
  const fetchImpl = async (url, op) => {
    chamadas.push(String(url));
    if (/oauth2/.test(url)) return { ok: true, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
    assert.equal(op.headers.authorization, 'Bearer tok');
    const b = JSON.parse(op.body); assert.deepEqual(b.dimensions, ['query']);
    return { ok: true, json: async () => ({ rows: [{ keys: ['mercado do vale'], clicks: 10, impressions: 415, ctr: 0.0241, position: 7.08 }] }) };
  };
  const g = createSeoGsc({ keyPath, fetchImpl });
  const r = await g.consulta({ inicio: '2026-11-09', fim: '2026-12-07', dim: 'query' });
  assert.deepEqual(r.linhas[0], { chave: ['mercado do vale'], cliques: 10, impressoes: 415, ctr: 2.41, posicao: 7.1 });
  await g.consulta({ inicio: '2026-11-09', fim: '2026-12-07', dim: 'query' });
  assert.equal(chamadas.filter((u) => /oauth2/.test(u)).length, 1, 'token reaproveitado');
  await assert.rejects(g.consulta({ inicio: '2026-12-07', fim: '2026-11-09' }), /inválidos/);
  fs.rmSync(dir, { recursive: true, force: true });
});
