'use strict';
// shopee-kit-stock-skip-v1 (07/12/2026): o envio de estoque do Bling para a Shopee pula anúncio "Kit" (tag.kit = true),
// que não aceita update_stock ("is not mpsku"); vira sucesso com "pulado: kit (estoque vem do avulso <SKU>)" no aviso.
// Uso: node deploy-vps-server-only.cjs --shopee-kit-stock-only   (ou --shopee-kit-stock-check)
// O server.js de produção é diferente do git: patch por âncora (cada uma precisa existir uma vez só), backup pelo deploy padrão.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'shopee-kit-stock-skip-v1';

const ANCORA_FUNCAO = 'async function syncShopeeStockFromBlingTargetsVps(stockTargets = []) {\n';
const ANCORA_CREDS = "      const creds = await getShopeeCatalogCredentialsVps(connectionId === 'primary' ? undefined : connectionId);\n" +
  "      const result = await shopeeCatalogPostVps('/api/v2/product/update_stock', creds, {\n        item_id: itemId,\n        stock_list: stockList,\n";
const CREDS_LINHA = "      const creds = await getShopeeCatalogCredentialsVps(connectionId === 'primary' ? undefined : connectionId);\n";
const ANCORA_RESPOSTA = '        stockRecoveryApplied: Boolean(vpsStockResult.recovered),\n        shopeeStockSync: marketplaceStockSync.shopee,\n';

const BLOCO_MODULO = `// ${MARK}: anúncio "Kit" da Shopee não aceita update_stock (o estoque vem do avulso); só GET, cache de 6 h.
const shopeeKitStockSkipVps = require('./services/shopeeKitStockSkip.cjs').createShopeeKitStockSkip({
  logger: console,
  getItemBaseInfo: (creds, itemIds) => shopeeCatalogGetVps('/api/v2/product/get_item_base_info', creds, \`item_id_list=\${itemIds.join(',')}\`),
  getKitItemInfo: (creds, itemId) => shopeeCatalogGetVps('/api/v2/product/get_kit_item_info', creds, \`item_id=\${itemId}\`),
});

`;
const BLOCO_KIT = `      // ${MARK}: kit = a Shopee calcula o estoque pelo avulso; pula sem falha. Sem informação de kit = segue como antes.
      const kitInfo = await Promise.resolve().then(() => shopeeKitStockSkipVps.check({ connectionId, itemId, creds })).catch(() => null);
      if (kitInfo?.kit) {
        (results.skipped_kits ||= []).push({ connection_id: connectionId, item_id: itemId, product_ids: stockRows.map((row) => row.product_id), component_skus: kitInfo.componentSkus || [], note: kitInfo.note });
        console.info(\`[bling-stock] Shopee \${connectionId === 'primary' ? '' : \`loja \${String(connectionId).slice(0, 8)} \`}\${itemId}: \${kitInfo.note}\`);
        continue;
      }
`;
const BLOCO_RESPOSTA = `        note: (marketplaceStockSync.shopee?.skipped_kits || []).length ? \`Shopee: \${marketplaceStockSync.shopee.skipped_kits.map((kit) => [kit.connection_id && kit.connection_id !== 'primary' ? \`loja \${String(kit.connection_id).slice(0, 8)}\` : '', kit.item_id, kit.note].filter(Boolean).join(' ')).join(' | ')}\`.slice(0, 990) : undefined, // ${MARK}\n`;

function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  for (const [nome, a] of [['função', ANCORA_FUNCAO], ['creds/update_stock', ANCORA_CREDS], ['resposta do webhook', ANCORA_RESPOSTA]]) {
    const n = next.split(a).length - 1;
    if (n !== 1) throw Error(`${MARK}: âncora ${nome} (${n})`);
  }
  if (!/async function shopeeCatalogGetVps\(/.test(next)) throw Error(`${MARK}: shopeeCatalogGetVps não existe`);
  const inicio = next.indexOf(ANCORA_FUNCAO);
  if (next.indexOf(ANCORA_CREDS) < inicio) throw Error(`${MARK}: update_stock fora da função`);
  next = next.replace(ANCORA_FUNCAO, () => BLOCO_MODULO + ANCORA_FUNCAO);
  next = next.replace(ANCORA_CREDS, () => CREDS_LINHA + BLOCO_KIT + ANCORA_CREDS.slice(CREDS_LINHA.length));
  next = next.replace(ANCORA_RESPOSTA, () => ANCORA_RESPOSTA + BLOCO_RESPOSTA);
  return next;
}

const MODULES = ['services/shopeeKitStockSkip.cjs', 'services/blingStockWebhookQueue.cjs'];

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'shopee-kit-stock' });
}

module.exports = { patch, deploy, MODULES, MARK };
