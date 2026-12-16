// seo-h1-v1: o HTML que o Google recebe tem um H1 (genérico no index; nome do produto na página de produto).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('seo-h1-v1: index.html tem o H1 dentro do #root e o servidor troca pelo nome do produto', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.match(html, /<div id="root">\s*<!--[^>]*-->\s*<h1 id="seo-h1"/);
  for (const f of ['../vps_server.cjs', '../vps_server.js']) {
    const s = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(s, /\.replace\(\/<h1 id="seo-h1"\(\[\^>\]\*\)>\[\\s\\S\]\*\?<\\\/h1>\/, \(_m, attrs\) => `<h1 id="seo-h1"\$\{attrs\}>\$\{escapeSeoHtml\(product\.name \|\| title\)\}<\/h1>`\)/);
  }
  const re = /<h1 id="seo-h1"([^>]*)>[\s\S]*?<\/h1>/;
  const out = html.replace(re, (_m, a) => `<h1 id="seo-h1"${a}>Capa X</h1>`);
  assert.match(out, /<h1 id="seo-h1"[^>]*>Capa X<\/h1>/);
});
