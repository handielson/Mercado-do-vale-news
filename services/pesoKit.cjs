'use strict';
// peso-kit-pelicula-v1 (23/12/2026). Dono: a película pesa 23 g.
// Correção: dentro do kit, cada película conta 23 g e a embalagem conta uma vez só.
// Por quê: o kit somava o peso BRUTO de cada peça (uma embalagem por película): 3 películas + capa davam 1,036 kg.
const LIQUIDO_PELICULA = 0.023; // kg, medido pelo dono
const BRUTO_PELICULA = 0.1; // kg, película avulsa já embalada (como no cadastro da P3DRA5)
const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;
/** Película de celular (tablet e rolo/caixa de hidrogel ficam com o peso do cadastro). */
const ehPelicula = (nome) => /^\s*pel[ií]cula/i.test(String(nome || '').normalize('NFC')) && !/tablet|\bpad\b|hidrogel|m[aá]quina/i.test(String(nome || ''));

/** Peso bruto do kit em kg. itens: [{ nome, peso (bruto da peça), q }]. Sem película = soma normal. Pura. */
function pesoBrutoKit(itens = []) {
  const q = (i) => Math.max(1, Math.trunc(Number(i.q) || 1));
  const pel = itens.filter((i) => ehPelicula(i.nome)).reduce((s, i) => s + q(i), 0);
  const outros = itens.filter((i) => !ehPelicula(i.nome)).reduce((s, i) => s + (Number(i.peso) || 0) * q(i), 0);
  if (!pel) return r3(outros);
  // a embalagem vem da outra peça; kit só de películas leva a embalagem de uma
  return r3(outros > 0 ? outros + pel * LIQUIDO_PELICULA : BRUTO_PELICULA + (pel - 1) * LIQUIDO_PELICULA);
}
/** Peso líquido do kit em kg. itens: [{ nome, peso (líquido da peça), q }]. Pura. */
function pesoLiquidoKit(itens = []) {
  return r3(itens.reduce((s, i) => s + (ehPelicula(i.nome) ? LIQUIDO_PELICULA : (Number(i.peso) || 0)) * Math.max(1, Math.trunc(Number(i.q) || 1)), 0));
}
module.exports = { pesoBrutoKit, pesoLiquidoKit, ehPelicula, LIQUIDO_PELICULA, BRUTO_PELICULA };
