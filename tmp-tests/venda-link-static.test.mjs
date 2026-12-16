// venda-link-v1: o "Ver no sistema" do aviso de venda abre a própria venda.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const ler = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
test('venda-link-v1: link por canal e páginas que abrem a venda', () => {
  const a = ler('components/admin/SaleAlerts.tsx');
  assert.match(a, /<Link to=\{linkDaVenda\(alert\)\}/);
  assert.match(a, /'pdv'\) return `\/admin\/sales\?sale=\$\{id\}`/);
  assert.match(a, /'online'\) return `\/admin\/pedidos-online\?pedido=\$\{id\}`/);
  assert.match(a, /return `\/admin\/sales\?pedido=\$\{id\}`/);
  assert.doesNotMatch(a, /settings\/shopee'|settings\/tiktok-shop'/);
  assert.match(ler('pages/admin/sales/SalesPage.tsx'), /searchParams\.get\('pedido'\)[\s\S]*setSelectedMarketplaceSale\(venda\)/);
  assert.match(ler('pages/admin/orders/OnlineOrdersPage.tsx'), /get\('pedido'\) \|\| ''/);
});
