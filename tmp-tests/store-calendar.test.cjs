'use strict';
// calendario-loja-v1: o robô segue o calendário da loja (feriados, exceções em que abre e dias em que fecha).
const test = require('node:test');
const assert = require('node:assert/strict');
const { applyStoreCalendar, closedHoliday, nationalHoliday } = require('../services/storeCalendar.cjs');
const { selectBotCompanySettings } = require('../services/companySettingsBotView.cjs');
const { entregaQuando } = require('../scripts/n8n-entrega-imediata.cjs');
const util = { isOpen: true, openTime: '08:00', closeTime: '18:00', hasLunchBreak: true, lunchStart: '12:00', lunchEnd: '14:00' };
const HORAS = { monday: util, tuesday: util, wednesday: util, thursday: util, friday: util, saturday: { ...util, closeTime: '14:00', hasLunchBreak: false }, sunday: { ...util, isOpen: false } };
const at = (s) => new Date(s + '-03:00');
const loja = (extra = {}) => ({ business_hours: JSON.stringify(HORAS), holiday_overrides: '[]', local_holidays: '[]', ...extra });
const entrega = (s, extra) => entregaQuando(selectBotCompanySettings(loja(extra), at(s)).business_hours, at(s)).texto;

test('mesmos feriados nacionais que o site usa (BrasilAPI 2026 e 2027)', () => {
  const brasilApi = ['2026-01-01', '2026-02-16', '2026-02-17', '2026-04-03', '2026-04-05', '2026-04-21', '2026-05-01', '2026-06-04', '2026-09-07', '2026-10-12', '2026-11-02', '2026-11-15', '2026-11-20', '2026-12-25',
    '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-26', '2027-03-28', '2027-04-21', '2027-05-01', '2027-05-27', '2027-09-07', '2027-10-12', '2027-11-02', '2027-11-15', '2027-11-20', '2027-12-25'];
  const meus = [];
  for (let t = Date.parse('2026-01-01T12:00:00Z'); t < Date.parse('2028-01-01T00:00:00Z'); t += 864e5) { const d = new Date(t).toISOString().slice(0, 10); if (nationalHoliday(d)) meus.push(d); }
  assert.deepEqual(meus, brasilApi);
});
test('1º de janeiro (sexta): entrega sai no sábado; na véspera à noite também', () => {
  assert.equal(entrega('2027-01-01T10:00:00'), 'sai assim que a loja abrir, amanhã (sábado) às 08:00');
  assert.equal(entrega('2026-12-31T19:00:00'), 'sai assim que a loja abrir, sábado às 08:00');
  assert.equal(entrega('2026-12-31T10:00:00'), 'imediata');
  assert.equal(entrega('2027-01-02T09:00:00'), 'imediata');
});
test('feriado em que a loja abre e dia em que a loja fecha, como marcado no Admin', () => {
  assert.equal(entrega('2027-01-01T10:00:00', { holiday_overrides: '["2027-01-01"]' }), 'imediata');
  assert.equal(entrega('2026-12-28T10:00:00', { local_holidays: '[{"date":"2026-12-28","label":"Balanço"}]' }), 'sai assim que a loja abrir, amanhã (terça) às 08:00');
  assert.equal(closedHoliday(loja({ local_holidays: [{ date: '2026-12-28', label: 'Balanço' }] }), '2026-12-28'), 'Balanço');
});
test('sem feriado na semana nada muda; mantém o tipo; cadastro vazio não quebra', () => {
  const txt = JSON.stringify(HORAS);
  assert.equal(applyStoreCalendar({ business_hours: txt }, at('2026-12-07T10:00:00')), txt);
  assert.equal(applyStoreCalendar({ business_hours: HORAS }, at('2026-12-07T10:00:00')), HORAS);
  const obj = applyStoreCalendar({ business_hours: HORAS }, at('2026-12-26T12:00:00'));
  assert.deepEqual([obj.friday.isOpen, obj.friday.holiday, obj.friday.holidayDate, obj.monday.isOpen], [false, 'Confraternização Universal', '2027-01-01', true]);
  assert.equal(HORAS.friday.isOpen, true, 'não altera o original');
  for (const v of [null, undefined, '', 'x', '[]']) assert.equal(applyStoreCalendar({ business_hours: v, holiday_overrides: 'x', local_holidays: 'x' }), v);
});
