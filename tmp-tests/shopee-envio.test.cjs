'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { envioEspecial } = require('../services/shopeeEnvio.cjs');
const { saleMessage, printMessage } = require('../services/marketplaceSalesGroup.cjs');
const { createConferenciaPdf, FORMATS } = require('../scripts/comprovante-conferencia.cjs');
const { patch, MARK } = require('../scripts/deploy-shopee-envio.cjs');
test('só o envio especial da Shopee ganha nome', () => {
  assert.equal(envioEspecial('Entrega Direta'), 'ENTREGA DIRETA');
  assert.equal(envioEspecial('', 'Shopee Flex'), 'SHOPEE FLEX');
  assert.equal(envioEspecial('Entrega Turbo'), 'ENTREGA TURBO');
  for (const c of ['Correios', 'Shopee Xpress', '', null]) assert.equal(envioEspecial(c), '');
});
const venda = (carrier) => ({ channel: 'shopee', external_id: '261223K40XAMR3', total_cents: 100, details: { items: [], shipping_carrier: carrier } });
test('grupo: linha na venda e na etiqueta; Correios fica como antes', () => {
  assert.match(saleMessage(venda('Entrega Direta'), { label: 'Shopee MV' }), /Pedido: 261223K40XAMR3\n🛵 \*ENTREGA DIRETA\*/);
  assert.doesNotMatch(saleMessage(venda('Correios'), { label: 'Shopee MV' }), /🛵/);
  assert.match(printMessage({ ok: true, label: 'Shopee MV', order: 'X', envio: 'ENTREGA DIRETA' }), /🧾 Pedido: X\n🛵 \*ENTREGA DIRETA\*/);
  assert.doesNotMatch(printMessage({ ok: true, label: 'Shopee MV', order: 'X' }), /🛵/);
});
test('comprovante: a faixa aumenta a folha só na Entrega Direta', async () => {
  const base = { marketplaceName: 'SHOPEE M', orderSn: 'X', separationCode: 'SM AMR3', buyerName: 'A', items: [{ name: 'Item', sku: 'S', quantity: 1 }] };
  const altura = async (d) => (await require('pdf-lib').PDFDocument.load(await createConferenciaPdf(d, FORMATS.comprovante))).getPage(0).getHeight();
  assert.ok(await altura({ ...base, envioEspecial: 'ENTREGA DIRETA' }) > await altura(base) + 25);
  assert.equal(await altura({ ...base, envioEspecial: '' }), await altura(base));
});
test('API guarda a transportadora no pedido', () => {
  for (const f of ['vps_server.js', 'vps_server.cjs']) { const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n'); assert.ok(s.includes(MARK)); assert.equal(patch(s), s); }
});
