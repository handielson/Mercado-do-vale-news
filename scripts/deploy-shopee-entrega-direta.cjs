'use strict';
// shopee-entrega-direta-v1 (18/12/2026): "Preparar envio" da Shopee usa o modo que a Shopee pede (Entrega Direta = coleta).
// - services/shopeeShipMode.cjs: escolhe dropoff/pickup pelo get_shipping_parameter.
// - server.js (ação ship_order de /api/shopee-actions): troca o dropoff fixo pelo modo escolhido.
// Uso: node deploy-vps-server-only.cjs --shopee-entrega-direta-only   (ou --shopee-entrega-direta-check)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'shopee-entrega-direta-v1';
const ANCHOR = `        const shipOrderPayload = {
          order_sn: orderSn,
          dropoff: {},
          ...(isSplitOrder ? { package_number: resolvedPackageNumber } : {}),
        };
`;
const BLOCK = `        // ${MARK} (18/12/2026): modo de envio pedido pela Shopee (Correios = dropoff; Entrega Direta = coleta na loja)
        const shipParamResult = await shopeeCatalogGetVps('/api/v2/logistics/get_shipping_parameter', creds, encodeShopeeCatalogParamsVps({
          order_sn: orderSn,
          ...(isSplitOrder ? { package_number: resolvedPackageNumber } : {}),
        })).catch(() => null);
        const shipMode = require('./services/shopeeShipMode.cjs').escolherModoEnvio(shipParamResult?.data?.error ? null : shipParamResult?.data?.response);
        if (shipMode.error) {
          return reply.code(200).send({ error: shipMode.error, message: shipMode.message,
            details: { package_number: resolvedPackageNumber, info_needed: shipParamResult?.data?.response?.info_needed || null } });
        }
        const shipOrderPayload = {
          order_sn: orderSn,
          ...shipMode.payload,
          ...(isSplitOrder ? { package_number: resolvedPackageNumber } : {}),
        };
`;
const MODULES = ['services/shopeeShipMode.cjs'];

/** server.js tem a âncora 1x; vps_server.js/.cjs podem não ter (ficam como estão). */
function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  const n = s.split(ANCHOR).length - 1;
  if (n === 0) return s;
  if (n !== 1) throw Error(`${MARK}: âncora ${n}x`);
  return s.replace(ANCHOR, () => BLOCK);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'shopee-entrega-direta' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
