'use strict';
// variation-color-change-v1: no PUT /products/:id, trocar a cor de uma variação atualiza nome, slug e fotos
// (fotos da cor antiga do modelo -> fotos da cor nova) e bloqueia (409) quando a família já tem outra variação
// ativa com a mesma cor/RAM/armazenamento. Regra pura em services/variationColorChange.mjs (a mesma do formulário).
const MARK = 'variation-color-change-v1';
let corePromise = null;
const loadCore = () => (corePromise ||= import('./variationColorChange.mjs'));

async function planVariationColorChangeForPut(pool, productId, incoming) {
  if (!incoming || typeof incoming !== 'object' || !incoming.specs) return null;
  const core = await loadCore();
  const [rows] = await pool.query(
    'SELECT id, sku, name, slug, specs, images, parent_id, model_id, is_parent FROM products WHERE id=? LIMIT 1', [productId]);
  if (!rows.length) return null;
  const before = rows[0];
  const previousColor = core.parseSpecs(before.specs).color;
  const nextColor = core.parseSpecs(incoming.specs).color;
  if (!core.variationColorChanged(previousColor, nextColor) || Number(before.is_parent) === 1) return null;
  const parentId = incoming.parent_id ?? before.parent_id ?? null;
  const modelId = incoming.model_id || before.model_id || null;
  const [siblings] = parentId
    ? await pool.query('SELECT id, sku, status, parent_id, is_parent, specs FROM products WHERE parent_id=? AND id<>?', [parentId, productId])
    : [[]];
  const [colors] = await pool.query('SELECT id, name FROM colors');
  const colorIds = {};
  for (const color of colors) colorIds[core.colorKey(color.name)] = color.id;
  let nextColorImages = [];
  let modelName = null;
  if (modelId) {
    const nextColorId = colorIds[core.colorKey(nextColor)];
    if (nextColorId) {
      const [imageRows] = await pool.query('SELECT images, image_url FROM model_color_images WHERE model_id=? AND color_id=? LIMIT 1', [modelId, nextColorId]);
      if (imageRows.length) nextColorImages = core.parseImages(imageRows[0].images).length ? core.parseImages(imageRows[0].images) : core.parseImages(JSON.stringify([imageRows[0].image_url].filter(Boolean)));
    }
    const [models] = await pool.query('SELECT name FROM models WHERE id=? LIMIT 1', [modelId]);
    modelName = models[0]?.name || null;
  }
  const plan = core.planVariationColorChange({ before, incoming, siblings, colorIds, nextColorImages, modelName });
  if (plan.changed && !plan.conflict) {
    console.log(`[${MARK}] ${before.sku}: ${plan.previousColor} -> ${plan.nextColor} (nome/slug/fotos${plan.swappedImages ? ' trocadas' : ''})`);
  }
  return plan.changed ? plan : null;
}

module.exports = { planVariationColorChangeForPut, MARK };
