'use strict';
// marketplace-stock-autofix-v1: correção automática do estoque dos anúncios em todas as lojas conectadas (depois de cada
// rodada do Miguel) + saldo do Bling por SKU para anúncio sem ligação.
// Uso: node deploy-vps-server-only.cjs --stock-autofix-only   (ou --stock-autofix-check para só conferir o que mudaria)
// Só ACRESCENTA um bloco logo depois de "require('./services/agentsDailyReport.cjs').setMiguel(marketplaceStockCheckVps);".
// Nenhuma linha existente muda.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'marketplace-stock-autofix-v1';
const ANCHOR = "require('./services/agentsDailyReport.cjs').setMiguel(marketplaceStockCheckVps);";
const NEEDS = ['syncMarketplaceStockAfterLocalMutationVps', 'getShopeeCatalogCredentialsVps', 'shopeeCatalogPostVps',
  'getValidBlingAccessTokenForReconcileVps', 'getRemoteStockProductIdVps', 'getRemoteStockEntryValueVps', 'readBlingProxyResponse'];

const BLOCK = `
// ${MARK}: depois de cada rodada do Miguel, acerta sozinho o que tem número certo, em TODAS as lojas conectadas.
// Reenvio = o mesmo caminho do envio normal; anúncio Shopee sem ligação = a mesma chamada update_stock da rota
// /api/shopee-catalog, só para BAIXO até o saldo do Bling. Desliga com marketplace_stock_check_config.auto_fix = '0'.
const marketplaceStockAutoFixVps = require('./services/marketplaceStockAutoFix.cjs').createMarketplaceStockAutoFix({
  logger: console,
  getConfig: () => marketplaceStockCheckVps.config(),
  saveStatus: (status) => marketplaceStockCheckVps.setConfig('last_autofix', JSON.stringify(status)),
  resync: (ids, motivo) => syncMarketplaceStockAfterLocalMutationVps(ids, motivo || 'miguel_auto'),
  setShopeeStock: async ({ connection_id, item_id, model_id, stock }) => {
    const conn = String(connection_id || 'primary');
    const creds = await getShopeeCatalogCredentialsVps(conn === 'primary' ? undefined : conn);
    const r = await shopeeCatalogPostVps('/api/v2/product/update_stock', creds, {
      item_id: Number(item_id), stock_list: [{ model_id: Number(model_id) || 0, seller_stock: [{ stock: Math.max(0, Math.trunc(Number(stock) || 0)) }] }],
    });
    const falhas = r?.data?.response?.failure_list || [];
    if (!r?.ok || r?.data?.error || falhas.length) throw new Error(String(r?.data?.message || r?.data?.error || falhas.map((f) => f.failed_reason).join('; ') || 'update_stock falhou').slice(0, 200));
    return true;
  },
  notify: (text) => marketplaceSalesGroupVps.notice(text, { agente: 'miguel' }),
});
marketplaceStockCheckVps.onRunDone((findings) => marketplaceStockAutoFixVps.run(findings));
// Saldo do Bling por SKU (código) para anúncio sem ligação no MdV. Só leitura; ~3 chamadas/s no máximo.
marketplaceStockCheckVps.setBlingSkuReader(async (skus) => {
  const token = await getValidBlingAccessTokenForReconcileVps();
  const headers = { Authorization: \`Bearer \${token}\`, Accept: 'application/json' };
  const espera = (t) => new Promise((r) => setTimeout(r, t));
  const get = async (url) => {
    for (let tentativa = 0; ; tentativa += 1) {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
      const body = await readBlingProxyResponse(res);
      await espera(450);
      if (res.status === 429 && tentativa < 3) { await espera(1500 * (tentativa + 1)); continue; }
      if (!res.ok) throw new Error(\`Bling \${res.status}\`);
      return Array.isArray(body.json?.data) ? body.json.data : [];
    }
  };
  const idPorSku = new Map();
  const lista = [...new Set((skus || []).map((s) => String(s || '').trim()).filter(Boolean))];
  for (let i = 0; i < lista.length; i += 20) {
    const parte = lista.slice(i, i + 20);
    const qs = parte.map((c) => \`codigos[]=\${encodeURIComponent(c)}\`).join('&');
    for (const p of await get(\`https://api.bling.com.br/Api/v3/produtos?pagina=1&limite=100&\${qs}\`)) {
      const k = String(p.codigo || '').trim().toUpperCase();
      if (!k || !p.id) continue;
      idPorSku.set(k, idPorSku.has(k) ? null : String(p.id)); // código repetido no Bling = não chuta
    }
  }
  const ids = [...new Set([...idPorSku.values()].filter(Boolean))];
  const saldo = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const qs = ids.slice(i, i + 50).map((id) => \`idsProdutos[]=\${encodeURIComponent(id)}\`).join('&');
    for (const stock of await get(\`https://api.bling.com.br/Api/v3/estoques/saldos?\${qs}\`)) {
      const id = getRemoteStockProductIdVps(stock);
      if (!id) continue;
      const entry = getRemoteStockEntryValueVps(stock);
      saldo.set(String(id), entry.mode === 'total' ? entry.value : (saldo.get(String(id)) || 0) + entry.value);
    }
  }
  const out = new Map();
  for (const [k, id] of idPorSku) if (id && saldo.has(id)) out.set(k, saldo.get(id));
  return out;
});`;

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do Miguel (${n})`);
  if (!next.includes('marketplaceSalesGroupVps')) throw Error(`${MARK}: grupo de marketplaces não existe no server.js`);
  for (const fn of NEEDS) {
    if (!new RegExp(`function ${fn}\\b`).test(next)) throw Error(`${MARK}: função ${fn} não existe no server.js`);
  }
  return next.replace(ANCHOR, () => ANCHOR + BLOCK);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch,
    moduleFiles: ['services/marketplaceStockCheckCore.cjs', 'services/marketplaceStockCheckServer.cjs', 'services/marketplaceStockAutoFix.cjs', 'services/agentsDailyReport.cjs'],
    backupSlug: 'miguel-stock-autofix' });
}

module.exports = { patch, deploy, MARK, ANCHOR, BLOCK, NEEDS };
