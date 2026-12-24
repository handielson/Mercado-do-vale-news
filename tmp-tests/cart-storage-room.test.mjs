// carrinho-espaco-v1 (23/12/2026): com o navegador cheio de cache do catálogo, o carrinho tem que salvar mesmo assim.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { purgeCatalogCache, writeCatalogCache, saveCartWithRoom } from '../utils/catalogStorage.js';

class FakeStorage {
  constructor(max) { this.max = max; this.m = new Map(); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  removeItem(k) { this.m.delete(k); }
  setItem(k, v) { let t = k.length + v.length; for (const [a, b] of this.m) if (a !== k) t += a.length + b.length; if (t > this.max) throw new Error('QuotaExceededError'); this.m.set(k, v); }
}
const page = (n, at) => JSON.stringify({ data: 'x'.repeat(n), timestamp: at });

test('navegador cheio: o cache do catálogo sai e o carrinho salva', () => {
  const s = new FakeStorage(1000);
  s.setItem('@mv:catalog:v7:a', 'x'.repeat(480)); s.setItem('@mv:section_products:v10:b', 'x'.repeat(460)); s.setItem('outro', 'fica');
  assert.throws(() => s.setItem('cart', 'c'.repeat(300)));
  assert.equal(saveCartWithRoom(s, 'cart', 'c'.repeat(300)), true);
  assert.equal(s.getItem('cart').length, 300); assert.equal(s.getItem('outro'), 'fica');
});
test('sem espaço nem depois de limpar: devolve false (a tela avisa o cliente)', () => {
  assert.equal(saveCartWithRoom(new FakeStorage(10), 'cart', 'c'.repeat(300)), false);
});
test('cache respeita o teto, tira o mais velho e apaga as versões antigas', () => {
  const s = new FakeStorage(1e6);
  s.setItem('@mv:catalog:v3:velho', 'x'); s.setItem('mercado_do_vale_cart', '[1]');
  writeCatalogCache(s, '@mv:catalog:v10:1', page(300, 1), 800); writeCatalogCache(s, '@mv:catalog:v10:2', page(300, 2), 800);
  writeCatalogCache(s, '@mv:section_products:v10:3', page(300, 3), 800);
  assert.equal(s.getItem('@mv:catalog:v3:velho'), null); assert.equal(s.getItem('@mv:catalog:v10:1'), null);
  assert.ok(s.getItem('@mv:catalog:v10:2') && s.getItem('@mv:section_products:v10:3')); assert.equal(s.getItem('mercado_do_vale_cart'), '[1]');
  assert.equal(writeCatalogCache(s, '@mv:catalog:v10:gigante', page(5000, 4), 800), false);
});
test('onlyOld não mexe na versão atual', () => {
  const s = new FakeStorage(1e6); s.setItem('@mv:catalog:v10:a', '1'); s.setItem('@mv:section_products:v4:b', '1');
  assert.equal(purgeCatalogCache(s, { onlyOld: true }), 1); assert.equal(s.getItem('@mv:catalog:v10:a'), '1');
});
test('contratos: versão do cache, carrinho com Pix, login sem dica de senha, modal sem campo interno', () => {
  const r = f => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const u = r('utils/catalogStorage.js');
  for (const f of ['services/catalogService.ts', 'services/catalogSectionsService.ts']) {
    const k = r(f).match(/CACHE_KEY_PREFIX = '([^']+)'/)[1]; assert.ok(u.includes(`'${k}'`), `${f}: atualizar CURRENT em catalogStorage.js para ${k}`);
    assert.doesNotMatch(r(f), /storage\.setItem\(cacheKey/);
  }
  assert.match(r('contexts/CartContext.tsx'), /saveCartWithRoom\(/);
  assert.equal(r('pages/store/CartPage.tsx').split('Pagar com Pix').length - 1, 2);
  assert.doesNotMatch(r('pages/auth/ClienteLoginPage.tsx'), /primeiros d[ií]gitos|padr[ãa]o:/i);
  assert.match(r('components/catalog/ProductDetailsModal.tsx'), /isPublicSpecValue\(value/);
  assert.ok(r('components/catalog/ModernProductCard.tsx').split('>no Pix<').length - 1 >= 3);
});
