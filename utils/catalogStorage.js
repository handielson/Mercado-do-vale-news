// carrinho-espaco-v1 (23/12/2026): o catálogo guardado no navegador nunca pode tirar o espaço do carrinho.
// Correção: o cache do catálogo tem teto, apaga as versões antigas e sai da frente quando o carrinho precisa salvar.
// Por quê: o Chrome dá uns 5 milhões de caracteres por site; só a página inicial usava 4,3 milhões e as versões velhas (v2 a v9)
// ficavam para sempre. Com o espaço cheio, o carrinho não salvava e abria vazio, sem aviso.
export const CATALOG_CACHE_MAX_CHARS = 2_500_000;
const FAMILIES = ['@mv:catalog:', '@mv:section_products:'];
const CURRENT = ['@mv:catalog:v10:', '@mv:section_products:v10:'];
const isCatalogKey = key => FAMILIES.some(prefix => key.startsWith(prefix));
const isCurrentKey = key => CURRENT.some(prefix => key.startsWith(prefix));

function listKeys(storage) {
  const keys = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key) keys.push(key);
  }
  return keys;
}

const savedAt = value => Number((/"timestamp":(\d+)\}?$/.exec(value || '') || [])[1]) || 0;

/** Apaga o cache do catálogo. onlyOld = só as versões antigas. Devolve quantas chaves saíram. */
export function purgeCatalogCache(storage, { onlyOld = false } = {}) {
  let removed = 0;
  for (const key of listKeys(storage)) {
    if (!isCatalogKey(key) || (onlyOld && isCurrentKey(key))) continue;
    storage.removeItem(key);
    removed += 1;
  }
  return removed;
}

/** Guarda uma página do catálogo dentro do teto; as mais velhas saem primeiro. Nunca lança erro. */
export function writeCatalogCache(storage, key, value, maxChars = CATALOG_CACHE_MAX_CHARS) {
  try {
    purgeCatalogCache(storage, { onlyOld: true });
    const size = key.length + value.length;
    storage.removeItem(key);
    if (size > maxChars) return false;
    const entries = listKeys(storage).filter(isCatalogKey).map(k => {
      const v = storage.getItem(k) || '';
      return { k, size: k.length + v.length, at: savedAt(v) };
    }).sort((a, b) => a.at - b.at);
    let total = entries.reduce((sum, entry) => sum + entry.size, 0);
    while (entries.length && total + size > maxChars) {
      const oldest = entries.shift();
      storage.removeItem(oldest.k);
      total -= oldest.size;
    }
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Salva o carrinho. Sem espaço, apaga o cache do catálogo e tenta de novo. false = não salvou (avisar o cliente). */
export function saveCartWithRoom(storage, key, value) {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    try {
      purgeCatalogCache(storage);
      storage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
}
