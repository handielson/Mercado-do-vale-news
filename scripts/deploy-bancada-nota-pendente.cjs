'use strict';
// bancada-nota-pendente-v1 (26/12/2026, dono: "colocar ele para aparecer e informar que está pendente de nota fiscal").
// A venda da Shopee que ainda espera a NF-e leva invoice_pending; a Bancada mostra no topo, com aviso próprio.
// Uso: node deploy-vps-server-only.cjs --bancada-nota-pendente-check   (e depois --bancada-nota-pendente-only)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'bancada-nota-pendente-v1';
const MODULES = ['services/marketplaceSalesStore.cjs'];
const CAMPOS = "          'shipping_carrier',\n          'payment_method',\n        ].join(','),";
const PUSH = '    sales.push(...(detail?.data?.response?.order_list || []).map(normalizeMobileShopeeOrderVps));';
const INICIO = '  if (!orderNumbers.length) return [];\n  orderNumbers = [...new Set(orderNumbers)];\n  const sales = [];';
const TROCAS = [
  [CAMPOS, "          'shipping_carrier',\n          'payment_method',\n          'invoice_data',\n        ].join(','),"],
  [INICIO, `${INICIO}
  // ${MARK}: loja de pessoa física não emite NF-e, então só a conta principal e as lojas com CNPJ entram.
  let emiteNfe = normalizedConnectionId === 'primary';
  if (!emiteNfe) {
    const [lojas] = await pool.query('SELECT seller_type FROM shopee_shop_connections WHERE id = ? LIMIT 1', [normalizedConnectionId]).catch(() => [[]]);
    emiteNfe = lojas?.[0]?.seller_type === 'business';
  }`],
  [PUSH, `    sales.push(...(detail?.data?.response?.order_list || []).map((order) => {
      const sale = normalizeMobileShopeeOrderVps(order);
      const nota = order?.invoice_data;
      if (emiteNfe && (order?.order_status === 'INVOICE_PENDING'
        || (order?.order_status === 'READY_TO_SHIP' && nota && !nota.access_key && String(nota.status || '').toLowerCase() === 'pending'))) sale.invoice_pending = true;
      return sale;
    }));`],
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
const deploy = (ctx) => openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'bancada-nota-pendente' });
module.exports = { patch, deploy, MARK, MODULES };
