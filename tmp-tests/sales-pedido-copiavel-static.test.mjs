// copiar-pedido-v1 (10/12/2026): o número do pedido na lista de vendas copia com um clique (desktop e celular), sem abrir os detalhes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../pages/admin/sales/SalesPage.tsx', import.meta.url), 'utf8');

test('copiar-pedido-v1: número do pedido copiável nas duas listas', () => {
  assert.equal((src.match(/<PedidoCopiavel id=\{row\.displayId\} \/>/g) || []).length, 2, 'tabela e cartão do celular');
  assert.match(src, /navigator\.clipboard\?\.writeText/);
  assert.match(src, /document\.execCommand\('copy'\)/, 'plano B sem clipboard (http ou navegador antigo)');
  assert.match(src, /e\.stopPropagation\(\)/, 'clicar no número não abre os detalhes');
  assert.match(src, /Pedido \$\{id\} copiado/);
  assert.ok(!/font-mono text-slate-600" title=\{row\.displayId\}>\s*\{row\.displayId\}/.test(src), 'texto solto antigo não volta');
});
