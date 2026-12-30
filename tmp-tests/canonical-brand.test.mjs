// marca-unica-v1 (30/12/2026): escrita errada de marca não volta pela importação do Bling nem pelo cadastro.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { canonicalBrand } from '../utils/canonicalBrand.mjs';
test('genérica em qualquer escrita', () => { for (const m of ['Génerica', 'GENERICO', 'Genérico', 'generica', 'Importado', 'IMPORTADA', 'Diversos', 'Sem marca', 'Generic']) assert.equal(canonicalBrand(m), 'Genérica', m); });
test('linhas da Xiaomi viram Xiaomi', () => { for (const m of ['Poco', 'POCO', 'Pocophone', 'Redmi', 'Mi', 'xiomi', 'Xiaomi Redmi']) assert.equal(canonicalBrand(m), 'Xiaomi', m); });
test('iPhone: acessório é Genérica, aparelho é Apple', () => { assert.equal(canonicalBrand('Iphone', 'Capa de silicone para iPhone 13'), 'Genérica'); assert.equal(canonicalBrand('iPhone', 'iPhone 13 128GB'), 'Apple'); });
test('as outras marcas não mudam', () => { for (const m of ['Samsung', 'Minimen', 'Miniso', 'Midea', 'XIAOZHUZI', 'Oukitel', 'Apple', 'Geonav', 'Diversey', 'Lcx']) assert.equal(canonicalBrand(m), m); assert.equal(canonicalBrand(''), ''); assert.equal(canonicalBrand(null), ''); });
test('a importação e o cadastro usam a regra', () => {
  const b = fs.readFileSync('services/blingService.ts', 'utf8'); assert.equal(b.split('canonicalBrand(').length - 1, 3); assert.equal(/'Diversos'/.test(b), false);
  assert.match(fs.readFileSync('services/brands.ts', 'utf8'), /canonicalBrand\(input\.name\)/);
});
