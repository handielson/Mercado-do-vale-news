// brand-warranty-phone-v1 (08/12/2026): garantia da marca com valor próprio para celulares e tablets (front).
// Mesma regra de services/brandWarranty.cjs (servidor); tmp-tests/brand-warranty.test.cjs confere as duas.
// brands.warranty_days_phone vazio (null) = celular/tablet usa a garantia padrão da marca.
export const PHONE_CATEGORY_RE = /^(celular(?:es)?|smartphones?|tablets?)(?:\b|$)/;
export const MAX_DAYS = 3650;

export function normalizeText(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
}
export function isPhoneCategoryName(name) { return PHONE_CATEGORY_RE.test(normalizeText(name)); }
export function phoneDays(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_DAYS ? n : null;
}
/** Dias de garantia da marca para um produto da categoria informada (null se a marca não tem dias). */
export function brandWarrantyDays(brand, categoryName) {
  if (!brand) return null;
  const phone = phoneDays(brand.warranty_days_phone);
  if (phone !== null && isPhoneCategoryName(categoryName)) return phone;
  const days = brand.warranty_days == null || brand.warranty_days === '' ? null : Number(brand.warranty_days);
  return Number.isFinite(days) ? days : null;
}
/** Texto da coluna Garantia da página Marcas: "90 dias · celular 365 dias". */
export function brandWarrantyLabel(brand) {
  const base = `${Number(brand?.warranty_days) || 90} dias`;
  const phone = phoneDays(brand?.warranty_days_phone);
  return phone === null ? base : `${base} · celular ${phone} dias`;
}
/** Busca da página Marcas: nome ou slug, sem acento e sem maiúscula. */
export function filterBrands(brands, query) {
  const q = normalizeText(query);
  const list = Array.isArray(brands) ? brands : [];
  if (!q) return list;
  return list.filter(b => normalizeText(b?.name).includes(q) || normalizeText(b?.slug).includes(q));
}
