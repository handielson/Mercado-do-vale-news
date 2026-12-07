// variation-color-change-v1 (07/12/2026, pedido do dono): trocar a cor de uma variação já cadastrada
// (ex.: POCO0002-03 Azul -> Preto) atualiza tudo que guarda a cor, não só specs.color:
//   - nome da variação ("Modelo - Cor / RAM / Armazenamento - SKU");
//   - slug (link do site);
//   - fotos que eram as fotos da cor antiga do modelo (model_color_images) viram as da cor nova;
//   - bloqueia quando a família já tem outra variação ativa com a mesma cor/RAM/armazenamento
//     (era isso que deixava duas "Preto" na página do modelo e na lista de produtos).
// Usado pela API (PUT /products/:id, services/variationColorChangeServer.cjs) e pelo formulário (ProductForm).
export const VARIATION_COLOR_CHANGE_MARK = 'variation-color-change-v1';

const fold = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const memoryKey = (value) => fold(value).replace(/\s+/g, '');
const conditionKey = (value) => { const v = fold(value); return !v || v === 'novo' || v === 'new' ? 'new' : v; };
const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function parseSpecs(value) {
  if (!value) return {};
  if (typeof value === 'string') { try { return JSON.parse(value) || {}; } catch { return {}; } }
  return typeof value === 'object' ? value : {};
}

export function parseImages(value) {
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  if (typeof value === 'string' && value.trim()) { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed.filter(Boolean).map(String) : []; } catch { return []; } }
  return [];
}

export function slugifyColorText(value) {
  return fold(value).replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

export function variationColorChanged(previousColor, nextColor) {
  const before = fold(previousColor), after = fold(nextColor);
  return Boolean(before && after && before !== after);
}

function hasColorToken(text, color) {
  if (!text || !color) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(color)}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(String(text));
}

function replaceColorToken(text, previousColor, nextColor) {
  return String(text).replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(previousColor)}(?=$|[^\\p{L}\\p{N}])`, 'giu'), (_, lead) => `${lead}${nextColor}`);
}

// Nome padrão da família: "Poco C95 Pro - Verde / 8GB / 256GB - POCO0002-01".
export function renameVariationForColor({ name, previousColor, nextColor, specs = {}, sku, modelName }) {
  const current = String(name || '').trim();
  if (current && hasColorToken(current, previousColor)) return replaceColorToken(current, previousColor, nextColor);
  if (current && hasColorToken(current, nextColor)) return current;
  const base = String(modelName || current.split(' - ')[0] || '').trim();
  if (!base) return current;
  const config = [nextColor, specs.ram, specs.storage].map((part) => String(part || '').trim()).filter(Boolean).join(' / ');
  return [base, config, String(sku || '').trim()].filter(Boolean).join(' - ');
}

export function reslugVariationForColor({ slug, previousColor, nextColor }) {
  const current = String(slug || '').trim();
  const before = slugifyColorText(previousColor), after = slugifyColorText(nextColor);
  if (!current || !before || !after) return current || null;
  const parts = current.split('-');
  const beforeParts = before.split('-');
  for (let index = 0; index + beforeParts.length <= parts.length; index += 1) {
    if (beforeParts.every((part, offset) => parts[index + offset] === part)) {
      return [...parts.slice(0, index), ...after.split('-'), ...parts.slice(index + beforeParts.length)].join('-');
    }
  }
  return current;
}

const modelColorPrefix = (modelId, colorId) => (modelId && colorId ? `/model-color/${modelId}/${colorId}-` : null);

// Fotos da cor antiga do modelo saem e entram as da cor nova; foto própria (enviada à mão) fica, com aviso.
export function swapVariationColorImages({ images, modelId, previousColorId, nextColorId, nextColorImages = [] }) {
  const current = parseImages(images);
  const nextSet = parseImages(nextColorImages);
  const oldPrefix = modelColorPrefix(modelId, previousColorId);
  const newPrefix = modelColorPrefix(modelId, nextColorId);
  const isOld = (url) => Boolean(oldPrefix && url.includes(oldPrefix));
  const isNew = (url) => Boolean((newPrefix && url.includes(newPrefix)) || nextSet.includes(url));
  const oldCount = current.filter(isOld).length;
  if (oldCount > 0 && nextSet.length) {
    const own = current.filter((url) => !isOld(url) && !nextSet.includes(url));
    return { images: [...nextSet, ...own], swapped: true, warning: null };
  }
  if (oldCount > 0) {
    return { images: current, swapped: false, warning: 'A foto continua da cor antiga: o modelo não tem foto da cor nova. Cadastre a foto da cor nova no modelo.' };
  }
  if (current.length && !current.some(isNew)) {
    return { images: current, swapped: false, suggestion: nextSet[0] || null,
      warning: nextSet.length ? 'A foto desta variação não é a foto padrão da cor nova e pode estar com a cor antiga. Use a foto da cor nova do modelo.' : 'Confira a foto: ela pode estar com a cor antiga.' };
  }
  if (!current.length && nextSet.length) return { images: nextSet, swapped: true, warning: null };
  return { images: current, swapped: false, warning: null };
}

export function isActiveVariation(product) {
  const status = fold(product?.status || 'active');
  return !['inactive', 'archived', 'deleted', 'draft'].includes(status) && !/^arch-/i.test(String(product?.sku || ''));
}

export function findSameConfigurationSibling({ productId, parentId, specs = {}, siblings = [] }) {
  if (!parentId) return null;
  const key = [fold(specs.color), memoryKey(specs.ram), memoryKey(specs.storage), conditionKey(specs.condition)].join('|');
  return siblings.find((sibling) => {
    if (!sibling || String(sibling.id) === String(productId)) return false;
    if (String(sibling.parent_id || '') !== String(parentId)) return false;
    if (Number(sibling.is_parent) === 1 || !isActiveVariation(sibling)) return false;
    const other = parseSpecs(sibling.specs);
    return [fold(other.color), memoryKey(other.ram), memoryKey(other.storage), conditionKey(other.condition)].join('|') === key;
  }) || null;
}

export function duplicateColorMessage(sibling, specs = {}) {
  const config = [specs.color, [specs.ram, specs.storage].filter(Boolean).join('/')].filter(Boolean).join(' ');
  return `Já existe a variação ${config} nesta família (${sibling?.sku || sibling?.id}). Trocar a cor deixaria duas variações iguais. `
    + 'Passe o aparelho para a variação que já existe ou inative a outra antes de trocar a cor.';
}

/**
 * before: produto gravado (name, slug, sku, specs, images, parent_id, model_id)
 * incoming: o que a tela mandou salvar
 * siblings: outras variações do mesmo pai
 * colorIds: { [nome da cor normalizado]: id }   nextColorImages: fotos da cor nova no modelo
 */
export function planVariationColorChange({ before, incoming, siblings = [], colorIds = {}, nextColorImages = [], modelName }) {
  const beforeSpecs = parseSpecs(before?.specs);
  const nextSpecs = { ...beforeSpecs, ...parseSpecs(incoming?.specs) };
  const previousColor = String(beforeSpecs.color || '').trim();
  const nextColor = String(nextSpecs.color || '').trim();
  if (!variationColorChanged(previousColor, nextColor) || Number(before?.is_parent) === 1) return { changed: false };
  const parentId = incoming?.parent_id ?? before?.parent_id ?? null;
  const productId = before?.id || incoming?.id;
  const conflict = findSameConfigurationSibling({ productId, parentId, specs: nextSpecs, siblings });
  if (conflict) return { changed: true, previousColor, nextColor, conflict, error: duplicateColorMessage(conflict, nextSpecs) };
  const modelId = incoming?.model_id || before?.model_id || null;
  const sku = before?.sku || incoming?.sku || '';
  const name = renameVariationForColor({ name: incoming?.name ?? before?.name, previousColor, nextColor, specs: nextSpecs, sku, modelName });
  const slug = reslugVariationForColor({ slug: incoming?.slug ?? before?.slug, previousColor, nextColor });
  const media = swapVariationColorImages({
    images: incoming?.images ?? before?.images, modelId,
    previousColorId: colorIds[fold(previousColor)], nextColorId: colorIds[fold(nextColor)], nextColorImages,
  });
  const warnings = media.warning ? [media.warning] : [];
  return { changed: true, previousColor, nextColor, conflict: null, patch: { name, slug, images: media.images }, warnings, suggestion: media.suggestion || null, swappedImages: media.swapped };
}

export function colorKey(value) { return fold(value); }
