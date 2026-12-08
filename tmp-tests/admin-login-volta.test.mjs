// admin-login-volta-v1 (08/12/2026): depois do login admin, volta para location.state.from (só /admin…), senão /admin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adminLoginDestino } from '../utils/adminLoginRedirect.mjs';

test('volta para a página pedida pelo QR (Location do react-router ou texto)', () => {
  assert.equal(adminLoginDestino({ pathname: '/admin/devolucao/ML2000019711574184', search: '', hash: '' }), '/admin/devolucao/ML2000019711574184');
  assert.equal(adminLoginDestino({ pathname: '/admin/vendas', search: '?x=1', hash: '#a' }), '/admin/vendas?x=1#a');
  assert.equal(adminLoginDestino('/admin'), '/admin');
});

test('nada fora do admin: sem redirecionamento aberto', () => {
  for (const ruim of [undefined, null, '', 'https://evil.com', '//evil.com', '/administrador', '/produto/x', '/admin\\evil', '/admin/login',
    '/admin/login?x', { pathname: 'https://evil.com/admin' }, { pathname: '//evil.com' }, 42]) {
    assert.equal(adminLoginDestino(ruim), '/admin', String(JSON.stringify(ruim)));
  }
});

test('AdminLoginPage usa o destino nas duas saídas do login', () => {
  const src = readFileSync(new URL('../pages/auth/AdminLoginPage.tsx', import.meta.url), 'utf8');
  assert.match(src, /adminLoginDestino\(\(location\.state/);
  assert.equal((src.match(/navigate\(destino, \{ replace: true \}\)/g) || []).length, 2);
  assert.doesNotMatch(src, /navigate\('\/admin'\)/);
});
