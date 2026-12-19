// limpar-avisos-v1: botão "Limpar todas" nos avisos de venda (dono 19/12: "colocar a opção de limpar todas").
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync('components/admin/SaleAlerts.tsx', 'utf8');
assert.ok(src.includes('onClick={() => setAlerts([])}') && src.includes('Limpar todas ('), 'botão limpar todas');
assert.ok(src.includes('alerts.length > 1 &&'), 'só aparece com 2 ou mais');
console.log('avisos de venda com limpar todas');
