'use strict';
const { deploy: deployModule } = require('./deploy-openai-finance.cjs');
const MODULES = ['services/blingMidia.cjs', 'services/pesoBlingPlantao.cjs', 'services/comboAuto.cjs'];
function patch(source) {
  let text = String(source).replace(/\r\n/g, '\n');
  const fiscalOld = 'const payload = { ...produto, tributacao: tributacaoNova };\n      delete payload.estoque;';
  const fiscalNew = "const payload = require('./services/blingMidia.cjs').paraPut(produto, { tributacao: tributacaoNova });";
  const dimsOld = `const payload = {
          ...produto,
          pesoBruto: updateData.pesoBruto !== undefined ? updateData.pesoBruto : produto.pesoBruto,
          dimensoes: {
            ...(produto.dimensoes || {}),
            ...(updateData.dimensoes || {}),
          },
        };
        delete payload.estoque;`;
  const dimsNew = `const payload = require('./services/blingMidia.cjs').paraPut(produto, {
          pesoBruto: updateData.pesoBruto !== undefined ? updateData.pesoBruto : produto.pesoBruto,
          dimensoes: {
            ...(produto.dimensoes || {}),
            ...(updateData.dimensoes || {}),
          },
        });`;
  for (const [old, next] of [[fiscalOld, fiscalNew], [dimsOld, dimsNew]]) {
    if (text.includes(next)) continue;
    if (text.split(old).length !== 2) throw Error('Âncora de atualização de produto Bling divergente');
    text = text.replace(old, next);
  }
  return text;
}
function deploy(ctx) { return deployModule({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'bling-links' }); }
module.exports = { patch, deploy, MODULES };
