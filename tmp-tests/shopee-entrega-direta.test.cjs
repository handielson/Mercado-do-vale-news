'use strict';
// shopee-entrega-direta-v1 (18/12/2026): Entrega Direta prepara o envio por coleta (pickup), Correios continua dropoff.
const test = require('node:test');
const assert = require('node:assert/strict');
const { escolherModoEnvio } = require('../services/shopeeShipMode.cjs');
const { patch, MARK } = require('../scripts/deploy-shopee-entrega-direta.cjs');

test('Correios (dropoff) continua igual', () => {
  assert.deepEqual(escolherModoEnvio({ info_needed: { dropoff: [] } }).payload, { dropoff: {} });
  assert.deepEqual(escolherModoEnvio({ info_needed: { dropoff: [], pickup: ['address_id'] }, pickup: { address_list: [{ address_id: 1 }] } }).payload, { dropoff: {} });
});
test('Entrega Direta (pickup): endereço de coleta e horário recomendado', () => {
  const r = escolherModoEnvio({ info_needed: { pickup: ['address_id', 'pickup_time_id'] }, pickup: { address_list: [
    { address_id: 10, address_flag: ['default_address'], time_slot_list: [{ pickup_time_id: 'a' }] },
    { address_id: 20, address_flag: ['pickup_address'], time_slot_list: [{ date: 1, pickup_time_id: 'x' }, { date: 2, pickup_time_id: 'y', flags: ['recommended'] }] },
  ] } });
  assert.equal(r.modo, 'pickup');
  assert.deepEqual(r.payload, { pickup: { address_id: 20, pickup_time_id: 'y' } });
});
test('pickup sem horário quando a Shopee pede horário: erro claro (tenta de novo)', () => {
  const r = escolherModoEnvio({ info_needed: { pickup: ['address_id', 'pickup_time_id'] }, pickup: { address_list: [{ address_id: 20, address_flag: ['pickup_address'], time_slot_list: [] }] } });
  assert.equal(r.error, 'ship_order_pickup_sem_horario');
});
test('pickup sem endereço e rastreio próprio: erro claro', () => {
  assert.equal(escolherModoEnvio({ info_needed: { pickup: ['address_id'] }, pickup: { address_list: [] } }).error, 'ship_order_pickup_sem_endereco');
  assert.equal(escolherModoEnvio({ info_needed: { non_integrated: ['tracking_no'] } }).error, 'ship_order_non_integrated');
});
test('sem resposta da Shopee: como antes (dropoff)', () => {
  assert.deepEqual(escolherModoEnvio(null).payload, { dropoff: {} });
});
test('patch do server.js: troca o dropoff fixo pelo modo da Shopee, 1 vez e idempotente', () => {
  const base = `        const shipOrderPayload = {\n          order_sn: orderSn,\n          dropoff: {},\n          ...(isSplitOrder ? { package_number: resolvedPackageNumber } : {}),\n        };\n`;
  const out = patch(`antes\n${base}depois`);
  assert.match(out, new RegExp(MARK));
  assert.match(out, /get_shipping_parameter/);
  assert.match(out, /escolherModoEnvio/);
  assert.doesNotMatch(out, /dropoff: \{\},\n/);
  assert.equal(patch(out), out);
  assert.equal(patch('sem a âncora'), 'sem a âncora');
});
