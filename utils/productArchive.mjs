// product-archive-v1: status 'archived' (cadastro que não volta). Mesma regra de utils/localProductVisibility.ts
// (archived/deleted ou SKU ARCH-), usada pela lista do admin, pelo card da família e pelas telas públicas.
export const ARCHIVED_STATUS = 'archived';

export function isArchivedProduct(product) {
  const status = String(product?.status || '').trim().toLowerCase();
  return ['archived', 'deleted'].includes(status) || /^ARCH-/i.test(String(product?.sku || '').trim());
}

// "Todos" esconde arquivado; "Arquivado" mostra só eles; os outros filtros são por igualdade.
export function visibleProductsForStatusFilter(products = [], status = 'all') {
  const list = Array.isArray(products) ? products : [];
  if (status === ARCHIVED_STATUS) return list.filter(isArchivedProduct);
  const visible = list.filter(product => !isArchivedProduct(product));
  return !status || status === 'all' ? visible : visible.filter(product => product.status === status);
}

// Site, catálogo e robô: inativo e arquivado nunca aparecem como disponíveis.
export function isUnavailableProductStatus(status) {
  return ['inactive', 'inativo', 'archived', 'deleted'].includes(String(status || '').trim().toLowerCase());
}
