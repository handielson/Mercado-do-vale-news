'use strict';
// shopee-kit-stock-skip-v1 (07/12/2026): anúncio "Kit" da Shopee (get_item_base_info → tag.kit = true) não aceita
// update_stock: a Shopee responde "model_id=... is not mpsku" (code 350700014), porque o estoque do kit ela calcula
// sozinha pelo avulso (estoque do avulso ÷ quantidade do kit). Caso real: CBHDMI15MK2/MK5 (MV e Gláucia) e
// RCVP2K2/K5/K10 (MV) pararam 39 avisos do Bling depois de 40 tentativas cada, com o estoque já certo na Shopee.
// check() → { kit: true, componentSkus, note } | { kit: false } | null (sem informação = quem chama segue como antes).
// Só GET na Shopee. Cache de 6 h por loja + item; erro ou resposta sem tag não ficam no cache.
const MARK = 'shopee-kit-stock-skip-v1';
const TTL_PADRAO_MS = 6 * 60 * 60 * 1000;

const respostaOk = (r) => Boolean(r) && r.ok !== false && !r.data?.error;
const nota = (skus) => `pulado: kit (estoque vem do avulso${skus.length ? ` ${skus.join(', ')}` : ''})`;

function createShopeeKitStockSkip({ getItemBaseInfo, getKitItemInfo, ttlMs = TTL_PADRAO_MS, now = () => Date.now(), logger = console } = {}) {
  const cache = new Map();

  async function itemBase(creds, itemId) {
    const r = await getItemBaseInfo(creds, [itemId]);
    if (!respostaOk(r)) return null;
    return (r.data?.response?.item_list || []).find((i) => String(i?.item_id) === String(itemId)) || null;
  }

  async function skusDoAvulso(creds, itemId) {
    try {
      const r = await getKitItemInfo(creds, itemId);
      if (!respostaOk(r)) return [];
      const comps = [];
      for (const m of r.data?.response?.product_info?.model_list || []) for (const c of m?.component_list || []) if (c?.main_component !== false) comps.push(c);
      const skus = new Set();
      const semSku = new Set();
      for (const c of comps) {
        const sku = String(c.component_item_or_model_sku || '').trim();
        if (sku) skus.add(sku); else if (c.component_item_id) semSku.add(c.component_item_id);
      }
      for (const id of semSku) {
        const info = await itemBase(creds, id).catch(() => null);
        const sku = String(info?.item_sku || '').trim();
        if (sku) skus.add(sku);
      }
      return [...skus];
    } catch {
      return [];
    }
  }

  async function check({ connectionId = 'primary', itemId, creds } = {}) {
    const chave = `${connectionId || 'primary'}:${itemId}`;
    const guardado = cache.get(chave);
    if (guardado && now() - guardado.at < ttlMs) return guardado.value;
    let info;
    try {
      info = await itemBase(creds, itemId);
    } catch (error) {
      logger.warn?.(`[${MARK}] sem informação de kit do item ${itemId}: ${String(error?.message || error).slice(0, 120)}`);
      return null;
    }
    const kit = info?.tag?.kit;
    if (typeof kit !== 'boolean') return null;
    let value = { kit: false };
    if (kit) {
      const componentSkus = await skusDoAvulso(creds, itemId);
      value = { kit: true, componentSkus, note: nota(componentSkus) };
    }
    cache.set(chave, { at: now(), value });
    return value;
  }

  return { check, MARK };
}

module.exports = { createShopeeKitStockSkip, MARK, TTL_PADRAO_MS };
