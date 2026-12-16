'use strict';
// vivi-canva-antes-v1 (dono 16/12/2026: "nos produtos que forem entrando agora, antes de gerar o vídeo, veja se no Canva tem,
// pois estou fazendo manualmente todos"). A Vivi (painel 1.121.0) usa a marca "entrada" e a rota do Canva abaixo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
test('pendentes trazem "entrada" e a Vivi tem rota para puxar o vídeo do Canva', () => {
  const s = fs.readFileSync('services/entradaConferenciaServer.cjs', 'utf8');
  assert.match(s, /EXISTS\(SELECT 1 FROM entrada_conferencias ec WHERE ec\.product_id = p\.id\) AS entrada/);
  assert.match(s, /entrada: !!Number\(r\.entrada\)/);
  assert.match(s, /'\/agent\/monitor\/video\/canva', agente\(\(req\) => midiaCanva\(\{ productId: \(req\.body \|\| \{\}\)\.productId, so: 'video' \}\)\)/);
});
