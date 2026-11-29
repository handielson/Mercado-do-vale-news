// shopee-brand-search-v2: a busca de marca acha a marca do produto mesmo fora da 1ª página (segue next_offset da Shopee).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { patch, NEW, MARK } = require('../scripts/patch-shopee-brand-search.cjs');

// roda o trecho novo isolado, com uma Shopee falsa
function runner(pages) {
  const calls = [];
  const body = NEW.replace(/^      case 'brand_list': \{/, '').replace(/\n      \}$/, '');
  const fn = new Function('query', 'creds', 'shopeeCatalogGetVps', 'encodeShopeeCatalogParamsVps', 'clampShopeeCatalogIntVps', 'firstShopeeCatalogStringVps',
    `return (async () => { let result; switch ('brand_list') { case 'brand_list': {${body}} } return result; })();`);
  const get = async (p, c, params) => { const q = Object.fromEntries(new URLSearchParams(params)); calls.push(q); return { status: 200, ok: true, data: pages[q.offset] || { error: '', response: { brand_list: [] } } }; };
  const enc = (o) => { const s = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v)); return s.toString(); };
  const clamp = (v, f, mi, ma) => { const n = Number.parseInt(String(v ?? ''), 10); return Number.isFinite(n) ? Math.max(mi, Math.min(ma, n)) : f; };
  const first = (...vs) => { for (const v of vs) { if (typeof v === 'string' && v.trim()) return v.trim(); if (typeof v === 'number' && Number.isFinite(v)) return String(v); } return ''; };
  return { calls, run: (query) => fn(query, {}, get, enc, clamp, first) };
}
const marcas = (nomes) => nomes.map((n, i) => ({ brand_id: i + 1, original_brand_name: n, display_brand_name: n }));

test('acha a marca na 3ª página seguindo o next_offset e manda brand_name', async () => {
  const pages = {
    0: { error: '', response: { brand_list: marcas(Array.from({ length: 100 }, (_, i) => `Marca ${i}`)), has_next_page: true, next_offset: 100 } },
    100: { error: '', response: { brand_list: marcas(Array.from({ length: 100 }, (_, i) => `Outra ${i}`)), has_next_page: true, next_offset: 200 } },
    200: { error: '', response: { brand_list: [{ brand_id: 999, original_brand_name: 'XIAOMI', display_brand_name: 'Xiaomi' }], has_next_page: false } },
  };
  const r = runner(pages);
  const res = await r.run({ category_id: '100', brand_name: 'xiaomi' });
  assert.deepEqual(res.data.response.brand_list.map((b) => b.brand_id), [999]);
  assert.deepEqual(r.calls.map((c) => c.offset), ['0', '100', '200']);
  assert.equal(r.calls[0].brand_name, 'xiaomi');
  assert.equal(r.calls[0].page_size, '100');
});

test('sem nome de marca: uma página só, como antes (20 por padrão)', async () => {
  const r = runner({ 0: { error: '', response: { brand_list: marcas(['A', 'B']), has_next_page: true, next_offset: 20 } } });
  const res = await r.run({ category_id: '100' });
  assert.equal(r.calls.length, 1); assert.equal(r.calls[0].page_size, '20'); assert.equal(res.data.response.brand_list.length, 2);
});

test('não acha: devolve o que juntou; erro da Shopee volta direto; não entra em loop com offset repetido', async () => {
  const r = runner({ 0: { error: '', response: { brand_list: marcas(Array.from({ length: 100 }, (_, i) => `M${i}`)), has_next_page: true, next_offset: 0 } } });
  const res = await r.run({ category_id: '1', brand_name: 'Samsung' });
  assert.equal(r.calls.length, 1); assert.equal(res.data.response.brand_list.length, 100);
  const e = runner({ 0: { error: 'error_auth', message: 'token' } });
  assert.equal((await e.run({ category_id: '1', brand_name: 'Xiaomi' })).data.error, 'error_auth');
});

test('patch: aplica uma vez nos arquivos do servidor e não repete', () => {
  for (const f of ['vps_server.cjs', 'server.js']) {
    const src = fs.readFileSync(f, 'utf8');
    if (src.includes(MARK)) { assert.equal(patch(src), src); continue; }
    const out = patch(src);
    assert.ok(out.includes(MARK)); assert.equal(patch(out), out);
  }
});
