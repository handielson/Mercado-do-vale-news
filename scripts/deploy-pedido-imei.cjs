'use strict';
// pedido-imei-reserva-v1 (24/12/2026). Uso: node deploy-vps-server-only.cjs --pedido-imei-check   (e depois --pedido-imei-only)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'pedido-imei-reserva-v1';
const MODULES = ['services/orderUnitReservation.cjs'];
const FN = "fastify.post('/stock-locations/order-reservations/consume',";
const WEBHOOK = "    await processOrderReservation(order.id, 'consume', 'Pagamento Mercado Pago aprovado', 'Pagamento confirmado pelo webhook do Mercado Pago.');\n";
const CARTAO = "    await processOrderReservation(order.id, 'consume', 'Pagamento Mercado Pago aprovado', 'Cartão aprovado pelo checkout seguro.');\n";
const CHAMA = '    await reserveOrderUnitsVps(order.id);\n';
const TROCAS = [
  [FN, `// ${MARK}: separa o IMEI do pedido pago pelo site. Falha aqui não desfaz o pagamento; o Concluído completa o que faltar.
async function reserveOrderUnitsVps(orderId) {
  try {
    const produtos = await require('./services/orderUnitReservation.cjs').reserveOrderUnits(pool, orderId);
    for (const productId of produtos) await syncProductStock(productId);
  } catch (error) {
    console.error('[pedido-imei] reserva do aparelho falhou:', orderId, error?.message || error);
  }
}

${FN}`],
  [WEBHOOK, WEBHOOK + CHAMA],
  [CARTAO, CARTAO + CHAMA],
];
function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  for (const [de, para] of TROCAS) {
    const n = next.split(de).length - 1;
    if (n !== 1) throw Error(`${MARK}: âncora (${n}) ${de.slice(0, 70)}`);
    next = next.replace(de, () => para);
  }
  return next;
}
const deploy = (ctx) => openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'pedido-imei' });
module.exports = { patch, deploy, MARK, MODULES };
