// entrada-qtd-zero-v1 (dono 18/12, LB-TWS33PRE): a Entrada aceita quantidade 0 (cadastra sem etiqueta); vazio continua pedindo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync('components/entrada/ConferenciaBlingPanel.tsx', 'utf8');
assert.ok(!src.includes("if (!(Number(l.quantidade) > 0)) return setErro"), 'quantidade 0 não pode dar erro');
assert.ok(src.includes("String(l.quantidade).trim() === '' || !(Number(l.quantidade) >= 0)"), 'vazio continua pedindo a quantidade');
assert.ok(src.includes('Math.max(0, Math.floor(quantidades[s] || 0))') && src.includes('prontos.filter(x => x.copias > 0)'), 'quantidade 0 não imprime etiqueta');
console.log('entrada aceita quantidade 0 sem etiqueta');
