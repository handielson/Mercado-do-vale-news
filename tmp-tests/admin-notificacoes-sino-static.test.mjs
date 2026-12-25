// admin-notificacoes-v1 (10/12/2026): sino de notificações em todas as páginas do admin, com prévia e link.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const layout = fs.readFileSync(new URL('../layouts/AdminLayout.tsx', import.meta.url), 'utf8');
const sino = fs.readFileSync(new URL('../components/admin/NotificationBell.tsx', import.meta.url), 'utf8');
test('admin-notificacoes-v1: sino no layout do admin, com abas, prévia, link e marcar como lida', () => {
  assert.match(layout, /<NotificationBell \/>/);
  assert.match(sino, /\/admin\/notificacoes\?aba=/);
  assert.match(sino, /\/admin\/notificacoes\/lidas/);
  assert.match(sino, /Precisa de você/); assert.match(sino, /Resultados/);
  assert.match(sino, /n\.previa/); assert.match(sino, /setVendo\(n\)/); assert.match(sino, /<PropostaAgente/); assert.doesNotMatch(sino, /window\.open/); // 25/12: abre o aviso no admin
  assert.match(sino, /Marcar todas como lidas/);
});
