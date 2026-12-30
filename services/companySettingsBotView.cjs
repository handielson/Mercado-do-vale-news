// Opt-in projection at the data source: bot calls never load UI images/templates.
const { applyStoreCalendar } = require('./storeCalendar.cjs');
const BOT_FIELDS = Object.freeze([
  'company_name', 'name', 'address', 'address_zip_code', 'address_street',
  'address_number', 'address_complement', 'address_neighborhood', 'address_city',
  'address_state', 'address_lat', 'address_lng', 'business_hours',
  'holiday_overrides', 'local_holidays', 'pix_key', 'pix_beneficiary_name',
  'phone_brands', 'phone_model_brands',
]);
// marca-do-cadastro-v1 (30/12/2026): o robô reconhece as marcas dos celulares ativos do cadastro, sem lista fixa no fluxo.
// phone_brands: marcas distintas (products.brand; sem ela, a marca do modelo). phone_model_brands: só os modelos com produto sem marca (reserva).
const SMARTPHONES = '8b7c4852-c195-4527-8fd7-c3cc2debda42';
const CELULARES_ATIVOS = `FROM products p LEFT JOIN models m ON m.id=p.model_id LEFT JOIN brands b ON b.id=m.brand_id WHERE p.status='active' AND p.category_id='${SMARTPHONES}'`;
const COMPUTED = Object.freeze({
  phone_brands: `(SELECT JSON_ARRAYAGG(marcas.marca) FROM (SELECT DISTINCT COALESCE(NULLIF(TRIM(p.brand),''),NULLIF(TRIM(b.name),'')) AS marca ${CELULARES_ATIVOS} HAVING marca IS NOT NULL ORDER BY marca) marcas)`,
  phone_model_brands: `(SELECT JSON_OBJECTAGG(sem.model_id,sem.marca) FROM (SELECT DISTINCT p.model_id, TRIM(b.name) AS marca ${CELULARES_ATIVOS} AND NULLIF(TRIM(p.brand),'') IS NULL AND NULLIF(TRIM(b.name),'') IS NOT NULL) sem)`,
});
function companySettingsReadSql(view) {
  return view === 'bot'
    ? `SELECT ${BOT_FIELDS.map(field => COMPUTED[field] ? COMPUTED[field] + ' AS ' + field : '`' + field + '`').join(', ')} FROM company_settings LIMIT 1`
    : 'SELECT * FROM company_settings LIMIT 1';
}
function selectBotCompanySettings(row, now) {
  if (!row) return null;
  const view = Object.fromEntries(BOT_FIELDS.filter(field => Object.hasOwn(row, field)).map(field => [field, row[field]]));
  // calendario-loja-v1: feriado do calendário da loja sai como dia fechado para o robô.
  if (Object.hasOwn(view, 'business_hours')) view.business_hours = applyStoreCalendar(view, now);
  return view;
}
module.exports = { BOT_FIELDS, COMPUTED, companySettingsReadSql, selectBotCompanySettings };
