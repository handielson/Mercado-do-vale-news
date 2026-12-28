import { generateCatalogGroupKey } from './productGroupingCore.js';

// Read-only presentation: never copy a fallback into the product's stored images.
export function productImageList(images, imageUrl) {
  if (typeof images === 'string') {
    try { images = JSON.parse(images); } catch { images = [images]; }
  }
  return [...new Set([...(Array.isArray(images) ? images : []), imageUrl]
    .filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()))];
}

export function resolveProductFamilyImages(product, candidates = [], selectedVariation = false, { parentFirst = false } = {}) {
  if (!product) return [];
  const key = generateCatalogGroupKey(product);
  const family = [product, ...candidates.filter(candidate => generateCatalogGroupKey(candidate) === key)]
    .filter((item, index, items) => items.findIndex(other => other.id === item.id) === index);
  const parentImages = family.map(item => productImageList(item.parent_images, item.parent_image_url)).find(images => images.length) || [];
  let specs = product.specs;
  if (typeof specs === 'string') { try { specs = JSON.parse(specs); } catch { specs = {}; } }
  const ownImages = productImageList(product.images, product.image_url);
  const inherits = specs?._inherit_parent_images === true;
  if (!parentFirst && selectedVariation && !inherits && ownImages.length) return ownImages;
  // fotos-sem-mistura-v1 (dono, 28/12/2026: "as fotos estão se misturando nas variações"): variação sem foto própria nunca mostra as fotos
  // das irmãs. Vale a foto da mesma cor (outra memória); senão, só a capa do pai. Antes vinham todas as do pai (azul, branca, roxa na rosa).
  if (!parentFirst && selectedVariation && !inherits && product.parent_id) {
    const colorOf = item => {
      let own = item.specs;
      if (typeof own === 'string') { try { own = JSON.parse(own); } catch { own = {}; } }
      return String(own?.color || own?.cor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    };
    const color = colorOf(product);
    const sameColor = color && family.filter(item => item.id !== product.id && colorOf(item) === color)
      .map(item => productImageList(item.images, item.image_url)).find(images => images.length);
    return sameColor || parentImages.slice(0, 1);
  }
  if (parentImages.length) return parentImages;
  if (selectedVariation && ownImages.length) return ownImages;
  // Stable legacy cover regardless of selected color, inventory order or price.
  const fallback = [...family].sort((a, b) => String(a.id).localeCompare(String(b.id)))
    .map(item => productImageList(item.images, item.image_url)).find(images => images.length);
  return fallback || [];
}
