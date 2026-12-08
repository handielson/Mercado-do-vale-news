'use strict';
// brand-warranty-phone-v1 (08/12/2026): garantia da marca com valor próprio para celulares e tablets.
// Pedido do dono: "quero que essa garantia pegue somente em celulares e não em tudo que for samsung".
// brands.warranty_days        = garantia padrão da marca (acessórios e o resto).
// brands.warranty_days_phone  = garantia para celulares e tablets (NULL = usa a padrão).
// Celular/tablet = categoria do próprio produto começa com Celular(es)/Smartphone(s)/Tablet(s),
// a mesma regra de isSmartphoneCategory (services/smartphonePriceGroupsCore.cjs).
// Fonte única no servidor. O front usa utils/brandWarranty.mjs (mesma regra; tmp-tests/brand-warranty.test.cjs confere).
const MARK = 'brand-warranty-phone-v1';
const PHONE_CATEGORY_RE = /^(celular(?:es)?|smartphones?|tablets?)(?:\b|$)/;
// Mesma regra em SQL (MySQL 8, REGEXP do ICU). [^a-z0-9] faz o papel do \b depois da palavra.
const PHONE_CATEGORY_SQL_RE = '^(celular|celulares|smartphone|smartphones|tablet|tablets)([^a-z0-9]|$)';
const MAX_DAYS = 3650;

function text(value) { return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' '); }
function isPhoneCategoryName(name) { return PHONE_CATEGORY_RE.test(text(name)); }
function phoneDays(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_DAYS ? n : null;
}
/** Dias de garantia da marca para um produto da categoria informada (null se a marca não tem dias). */
function brandWarrantyDays(brand, categoryName) {
  if (!brand) return null;
  const phone = phoneDays(brand.warranty_days_phone);
  if (phone !== null && isPhoneCategoryName(categoryName)) return phone;
  const days = brand.warranty_days == null || brand.warranty_days === '' ? null : Number(brand.warranty_days);
  return Number.isFinite(days) ? days : null;
}
/** Expressão SQL da garantia da marca para a linha de produto `alias` (products / p). */
function brandWarrantySql(alias = 'p') {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) throw new Error(`${MARK}: alias inválido`);
  return `(SELECT CASE WHEN bw.warranty_days_phone IS NOT NULL AND EXISTS (SELECT 1 FROM categories bwc WHERE bwc.id = ${alias}.category_id AND LOWER(TRIM(bwc.name)) REGEXP '${PHONE_CATEGORY_SQL_RE}') THEN bw.warranty_days_phone ELSE bw.warranty_days END FROM brands bw WHERE CAST(bw.id AS CHAR) = ${alias}.brand OR bw.name = ${alias}.brand LIMIT 1)`;
}
/** Campo do cadastro da marca (POST/PUT /brands): { provided, value }. Vazio = NULL (usa a padrão). */
function brandPhoneDaysInput(body) {
  if (!body || !Object.prototype.hasOwnProperty.call(body, 'warranty_days_phone')) return { provided: false, value: null };
  const raw = body.warranty_days_phone;
  if (raw === null || raw === undefined || raw === '') return { provided: true, value: null };
  const value = phoneDays(raw);
  if (value === null) throw Object.assign(new Error(`Garantia para celulares e tablets: use de 1 a ${MAX_DAYS} dias ou deixe vazio.`), { statusCode: 400 });
  return { provided: true, value };
}

module.exports = { MARK, PHONE_CATEGORY_RE, PHONE_CATEGORY_SQL_RE, MAX_DAYS, isPhoneCategoryName, phoneDays, brandWarrantyDays, brandWarrantySql, brandPhoneDaysInput };
