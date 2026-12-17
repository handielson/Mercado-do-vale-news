'use strict';
// entrada-buscar-canva-v1 (dono 17/12/2026: "coloca la a opção de buscar no canva, assim quando eu colocar depois do cadastro ele vai la e pega").
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
test('Entrada: produto já no MdV tem o botão que puxa fotos e vídeo do Canva (variação usa o pai)', () => {
  const s = fs.readFileSync('components/entrada/ConferenciaBlingPanel.tsx', 'utf8');
  assert.match(s, /Buscar fotos e vídeo no Canva/);
  assert.match(s, /const alvo = String\(\(prod as any\)\?\.parent_id \|\| productId\)/);
  assert.match(s, /await entradaConferencia\.midia\(alvo\)/);
});
