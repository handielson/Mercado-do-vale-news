'use strict';
// variation-color-change-v1 (07/12/2026, pedido do dono): trocar a cor de uma variação atualiza nome, slug e fotos
// e bloqueia a segunda variação igual na família (caso POCO0002-03 Azul -> Preto, que deixou duas "Preto").
// Uso: node deploy-vps-server-only.cjs --variation-color-change-only   (ou --variation-color-change-check)
// O server.js de produção é diferente do git: patch por âncora (contagem exata), backup e md5 pelo deploy padrão.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'variation-color-change-v1';

const ANCORAS = [
  ['PUT /products/:id antes da gravação',
    '  await withSmartphonePriceWrite(pool, { ...p, id: req.params.id }, async (priceDb, controlledProduct) => {\n',
    '  // ' + MARK + ': trocar a cor atualiza nome/slug/fotos e não deixa duas variações iguais na família\n'
    + "  const colorChangePlan = await require('./services/variationColorChangeServer.cjs').planVariationColorChangeForPut(pool, req.params.id, p);\n"
    + "  if (colorChangePlan?.conflict) return reply.code(409).send({ error: colorChangePlan.error, code: 'variation_color_duplicate', conflict_sku: colorChangePlan.conflict.sku || null });\n"
    + '  if (colorChangePlan?.patch) p = { ...p, ...colorChangePlan.patch };\n'
    + '  await withSmartphonePriceWrite(pool, { ...p, id: req.params.id }, async (priceDb, controlledProduct) => {\n', 1],
  ['resposta do PUT /products/:id',
    '  }, { transactional: true });\n  return { ok: true };\n});\n\n// Delete product, its variations and their serialized inventory.\n',
    '  }, { transactional: true });\n  return colorChangePlan?.patch ? { ok: true, color_change: { from: colorChangePlan.previousColor, to: colorChangePlan.nextColor, ...colorChangePlan.patch, warnings: colorChangePlan.warnings || [] } } : { ok: true };\n});\n\n// Delete product, its variations and their serialized inventory.\n', 1],
];

function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  for (const [nome, ancora, , esperado] of ANCORAS) {
    const n = next.split(ancora).length - 1;
    if (n !== esperado) throw Error(`${MARK}: âncora ${nome} (${n}, esperado ${esperado})`);
  }
  for (const [, ancora, novo] of ANCORAS) next = next.split(ancora).join(novo);
  return next;
}

const MODULES = ['services/variationColorChange.mjs', 'services/variationColorChangeServer.cjs'];

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'variation-color-change' });
}

module.exports = { patch, deploy, MODULES, MARK, ANCORAS };
