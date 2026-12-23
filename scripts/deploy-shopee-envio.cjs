'use strict';
// shopee-envio-v1: o pedido da Shopee passa a guardar a transportadora (details.shipping_carrier), e o grupo destaca a Entrega Direta.
// Uso: node deploy-vps-server-only.cjs --shopee-envio-only   (ou --shopee-envio-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'shopee-envio-v1';
const ANCHOR = "      ship_by_date: order?.ship_by_date || null,\n    },\n  };\n}\n";
const INICIO = 'function normalizeMobileShopeeOrderVps(order) {';
const MODULES = ['services/shopeeEnvio.cjs', 'services/marketplaceSalesGroup.cjs'];
function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  const i = s.indexOf(INICIO), j = s.indexOf(ANCHOR, i);
  if (i < 0 || j < 0 || j - i > 2500 || s.indexOf(INICIO, i + 1) >= 0) throw Error(`${MARK}: normalizeMobileShopeeOrderVps não encontrada`);
  return s.slice(0, j) + `      shipping_carrier: String(order?.shipping_carrier || order?.checkout_shipping_carrier || ''), // ${MARK}\n` + s.slice(j);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'shopee-envio' }); }
module.exports = { patch, deploy, MARK, MODULES };
