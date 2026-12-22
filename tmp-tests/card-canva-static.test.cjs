'use strict';
// card-canva-v1 (dono 21/12/2026: "colocar um botão para atualizar fotos e video no canva nos cards dos produtos").
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
test('card do produto: botão na galeria e no menu do celular atualizam fotos e vídeo do Canva', () => {
  const s = fs.readFileSync('components/products/ProductCard.tsx', 'utf8');
  assert.match(s, /data-card-canva/);
  assert.equal(s.split('Atualizar fotos e vídeo do Canva').length - 1, 3, 'título, aria-label e menu');
  assert.match(s, /await atualizarDoCanva\(product\.id\)/);
  const srv = fs.readFileSync('services/entradaConferenciaServer.cjs', 'utf8');
  assert.match(srv, /fastify\.post\('\/admin\/produtos\/canva', opts/);
  assert.match(srv, /fastify\.get\('\/admin\/produtos\/canva', opts/);
});
