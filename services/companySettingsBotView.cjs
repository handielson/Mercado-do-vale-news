// Opt-in projection at the data source: bot calls never load UI images/templates.
const { applyStoreCalendar } = require('./storeCalendar.cjs');
const BOT_FIELDS = Object.freeze([
  'company_name', 'name', 'address', 'address_zip_code', 'address_street',
  'address_number', 'address_complement', 'address_neighborhood', 'address_city',
  'address_state', 'address_lat', 'address_lng', 'business_hours',
  'holiday_overrides', 'local_holidays', 'pix_key', 'pix_beneficiary_name',
]);
function companySettingsReadSql(view) {
  return view === 'bot'
    ? `SELECT ${BOT_FIELDS.map(field => '`' + field + '`').join(', ')} FROM company_settings LIMIT 1`
    : 'SELECT * FROM company_settings LIMIT 1';
}
function selectBotCompanySettings(row, now) {
  if (!row) return null;
  const view = Object.fromEntries(BOT_FIELDS.filter(field => Object.hasOwn(row, field)).map(field => [field, row[field]]));
  // calendario-loja-v1: feriado do calendário da loja sai como dia fechado para o robô.
  if (Object.hasOwn(view, 'business_hours')) view.business_hours = applyStoreCalendar(view, now);
  return view;
}
module.exports = { BOT_FIELDS, companySettingsReadSql, selectBotCompanySettings };
