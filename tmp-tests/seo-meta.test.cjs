'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { createSeoMeta, validar } = require('../services/seoMeta.cjs');
const { patch } = require('../scripts/deploy-seo-meta.cjs');

function poolFalso(linhas) {
  const sql = [];
  return { sql, query: async (q, p) => {
    sql.push(q);
    if (/^SELECT id, meta_title/.test(q)) return [[linhas.find((x) => x.id === p[0])].filter(Boolean)];
    if (/^UPDATE products/.test(q)) { const l = linhas.find((x) => x.id === p[2]); l.meta_title = p[0]; l.meta_description = p[1]; return [{ affectedRows: 1 }]; }
    if (/^SELECT p\.id, p\.name/.test(q)) { assert.ok(!/p\.specs[,\s]/.test(q.replace(/JSON_EXTRACT\(p\.specs/g, '')), 'nunca o specs inteiro'); return [linhas.filter((x) => p[0].includes(x.slug)).map((x) => ({ ...x, ram: '4GB', armazenamento: '128GB', cor: 'Preto', marca: 'Xiaomi', modelo: 'Poco C81 Pro', nfc: null }))]; }
    throw new Error(q);
  } };
}

test('seo-meta-v1: grava só se o antes confere, guarda backup e valida tamanho', async () => {
  const linhas = [{ id: 'a', slug: 'capa-a', name: 'Capa A', meta_title: null, meta_description: null }, { id: 'b', slug: 'b', meta_title: 'X título antigo', meta_description: null }];
  const pool = poolFalso(linhas);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seometa-'));
  const s = createSeoMeta({ pool, backupsDir: dir, now: () => 1e12 });
  const r = await s.gravar({ quem: 'antonio', itens: [
    { id: 'a', meta_title: 'Capa Redmi A1 Rosa com Proteção de Câmera', meta_description: 'Capa para Redmi A1 na cor rosa, com borda elevada que protege a câmera. Envio rápido pelo Mercado do Vale.', antes: { meta_title: null, meta_description: '' } },
    { id: 'b', meta_title: 'Título novo bom para o Google', meta_description: null, antes: { meta_title: 'outro', meta_description: null } },
    { id: 'a', meta_title: 'curto', antes: {} },
  ] });
  assert.equal(r.gravados, 1);
  assert.match(r.itens[1].motivo, /mudou no meio/); assert.match(r.itens[2].motivo, /título com 5 letras/);
  assert.equal(linhas[0].meta_title, 'Capa Redmi A1 Rosa com Proteção de Câmera');
  const bk = JSON.parse(fs.readFileSync(path.join(dir, r.backup), 'utf8'));
  assert.deepEqual(bk.antes, [{ id: 'a', meta_title: null, meta_description: null }]);
  assert.ok(!pool.sql.some((q) => /SELECT \*/.test(q)), 'sem SELECT *');
  assert.equal(validar({ id: 'x', meta_title: 'a<b título longo ok', antes: {} }), 'título com < ou >');
});

test('seo-meta-v2: devolve a ficha do celular (RAM, armazenamento, cor) sem o specs inteiro', async () => {
  const pool2 = poolFalso([{ id: 'p', slug: 'poco', name: 'Poco C81 Pro' }]);
  const s = createSeoMeta({ pool: pool2 });
  const r = await s.produtos({ slugs: 'poco' });
  assert.match(pool2.sql[0], /LEFT\(p\.description, 1500\) AS description/);
  assert.ok(!/p\.1500/.test(pool2.sql[0]));
  assert.deepEqual(r.produtos[0].ficha, { marca: 'Xiaomi', modelo: 'Poco C81 Pro', ram: '4GB', armazenamento: '128GB', cor: 'Preto' });
  assert.equal(r.produtos[0].ram, undefined);
});

test('seo-meta-v1: patch entra uma vez antes da Cora', () => {
  const src = 'const pool = 1; const botMonitorApiVps = 2;\n// combos-auto-v1: Cora dos Combos\n';
  const p = patch(src);
  assert.match(p, /seo-meta-v1[\s\S]*combos-auto-v1/); assert.equal(patch(p), p);
});
