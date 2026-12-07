// family-sku-pattern-v1 (v1.2.1006) / entry-family-sku-v1 (v1.2.1007): um gerador só para o SKU de variação nova.
// Famílias antigas usam "prefixo + RAM + armazenamento + letra da cor" (Poco C85: PC856128P, PC858256V).
// Tela da família, Entrada e a varredura de SKUs automáticos usam esta regra; sem padrão na família devolve ''
// e quem chama segue o automático de antes ("SKU do pai-NN").
const clean = value => String(value ?? '').trim();
const skuKey = value => clean(value).toLocaleUpperCase('pt-BR');
const colorKey = value => clean(value).toLocaleLowerCase('pt-BR');
const digits = value => (clean(value).match(/\d+/g) || []).join('');

function readSpecs(product) {
  let specs = product?.specs;
  if (typeof specs === 'string') { try { specs = JSON.parse(specs); } catch { specs = null; } }
  return specs && typeof specs === 'object' ? specs : {};
}

/** SKU automático do sistema que não diz nada (pai placeholder "MODELO-<hex>" + número). */
export function isPlaceholderFamilySku(sku) {
  return /^MODELO-[0-9A-F]+-\d+$/i.test(clean(sku));
}

/** SKU automático "SKU do pai-NN" (inclui o placeholder MODELO-…-NN). */
export function isAutomaticFamilySku(sku, parentSku) {
  const value = skuKey(sku);
  const base = skuKey(parentSku);
  return isPlaceholderFamilySku(value) || (Boolean(base) && new RegExp(`^${base.replace(/[^A-Z0-9]/g, m => `\\${m}`)}-\\d{2,}$`).test(value));
}

/** Prefixo e letras de cor que a família já usa (só irmãs salvas, com id, no padrão). */
export function familySkuPattern(products) {
  const prefixes = new Map();
  const letters = new Map();
  for (const product of products || []) {
    const specs = readSpecs(product);
    const sku = skuKey(product?.sku);
    const memory = digits(specs.ram_fisica || specs.ram) + digits(specs.storage);
    if (!product?.id || !sku || memory.length < 3 || !clean(specs.color)) continue;
    const match = sku.match(new RegExp(`^([A-Z][A-Z0-9]*?)${memory}([A-Z]{1,3})$`));
    if (!match) continue;
    prefixes.set(match[1], (prefixes.get(match[1]) || 0) + 1);
    if (!letters.has(colorKey(specs.color))) letters.set(colorKey(specs.color), match[2]);
  }
  const prefix = [...prefixes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  return { prefix, letters };
}

/**
 * SKU no padrão da família para a cor/memória pedida; '' quando a família não tem padrão,
 * a cor não tem letra conhecida ou o SKU já existe entre os produtos informados (mesmo inativo).
 */
export function suggestFamilyPatternSku(products, { color, ram, storage }) {
  const { prefix, letters } = familySkuPattern(products);
  const letter = letters.get(colorKey(color));
  const memory = digits(ram) + digits(storage);
  if (!prefix || !letter || memory.length < 3) return '';
  const sku = `${prefix}${memory}${letter}`;
  const used = new Set((products || []).map(product => skuKey(product?.sku)).filter(Boolean));
  return used.has(sku) ? '' : sku;
}

/** Nome da variação: "Poco C85 - Verde / 6GB / 128GB - PC856128V" (o mesmo da tela da família). */
export function familyVariationName(baseName, { color, ram, storage }, sku) {
  const attributes = [clean(color), clean(ram), clean(storage)].filter(Boolean).join(' / ');
  return [clean(baseName), attributes, clean(sku)].filter(Boolean).join(' - ');
}
