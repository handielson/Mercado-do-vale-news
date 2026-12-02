'use strict';

// memory-list-all-brands-v1 (02/12/2026, nó "Vendas - Contexto Produtos"): "o bot não enviou o realme com 512gb".
// Caso real (execução 79112, 02/12 ~11:30): rajada "Quero receber a lista atualizada de celulares." / "Poco X8 Pró 512, 12 ram" /
// "Qual valor e condições de parcelamento". O robô montou a lista "Celulares com 12GB de RAM e 512GB de armazenamento", mas como
// havia um modelo no texto (Poco X8 Pro) a lista ficou só com a família Poco X8 — o Realme 14 5G 12/512 (em estoque, passou no
// filtro de memória) ficou de fora.
// Regra: quando o cliente pede a LISTA/catálogo e diz a memória, além do modelo citado entram TODOS os celulares em estoque com a
// memória pedida (qualquer marca), depois do modelo citado. Pedido só de modelo (sem pedir a lista), lista sem memória, "memória boa"
// e os outros filtros: sem mudança.
const MARK = 'memory-list-all-brands-v1';
const NODE = 'Vendas - Contexto Produtos';
const NODES = [NODE];

const ANCHOR = "    : sortedProducts);\n// cheapest-promo-accessory-v1";
const BLOCK = String.raw`    : sortedProducts);
// ${MARK}: pediu a lista + memória + citou um modelo → entram também os celulares de outras marcas/modelos com a memória pedida.
let memoryListAllBrandsAppliedV1 = false;
try {
  const listTextV1 = String(base.conversation || base.productSearchOriginalText || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const asksListV1 = !/\b(?:nao|nunca)\b.{0,35}\b(?:lista|catalogo)\b/.test(listTextV1)
    && (/\b(?:lista|catalogo)\b/.test(listTextV1) || /\b(?:celulares|aparelhos|modelos|opcoes)\b.{0,35}\b(?:disponiveis|em estoque)\b/.test(listTextV1));
  if (asksListV1 && base.phoneMemoryFilterRequest === true && (requestedRamGbV155.length > 0 || requestedStorageGbV155.length > 0) && requestedDeviceModelQuery && matchingRequestedModelProducts.length > 0 && !base.salesCheapestFirstV1) {
    const inListV1 = new Set(productsSource.map((product) => String(product.id)));
    const memoryOkV1 = (product) => {
      const parts = Number(product.ramGb) > 0 || Number(product.storageGb) > 0
        ? { ramGb: Number(product.ramGb) || 0, storageGb: Number(product.storageGb) || 0 } : getPhysicalMemoryPartsV155(product);
      return (requestedRamGbV155.length === 0 || requestedRamGbV155.includes(parts.ramGb))
        && (requestedStorageGbV155.length === 0 || requestedStorageGbV155.includes(parts.storageGb));
    };
    const extraV1 = primaryDeviceProducts.filter((product) => !inListV1.has(String(product.id)) && memoryOkV1(product)
      && toNumber(product.stock_quantity ?? product.stock ?? 1) > 0);
    if (extraV1.length) { productsSource = [...productsSource, ...extraV1]; memoryListAllBrandsAppliedV1 = true; }
  }
} catch (_) {}
// cheapest-promo-accessory-v1`;

const OLD_LIMIT = "(isCompleteCategoryRequest || unavailableRequestedDevice ? productsSource.length : 6)";
const NEW_LIMIT = "(isCompleteCategoryRequest || unavailableRequestedDevice || memoryListAllBrandsAppliedV1 ? productsSource.length : 6)";

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchCode(code) {
  if (code.includes(MARK)) return code;
  for (const name of ['const getPhysicalMemoryPartsV155', 'const requestedRamGbV155', 'const requestedStorageGbV155', 'const primaryDeviceProducts', 'const matchingRequestedModelProducts =']) {
    if (!code.includes(name) || code.indexOf(name) > code.indexOf(ANCHOR)) throw new Error(`${MARK}: ${name} precisa existir antes`);
  }
  let next = once(code, ANCHOR, BLOCK, 'escolha da lista');
  next = once(next, OLD_LIMIT, NEW_LIMIT, 'limite de opções');
  new Function('$', '$json', '$input', '$getWorkflowStaticData', next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === NODE);
  if (!node) throw new Error(`${MARK}: nó ${NODE} não encontrado`);
  node.parameters.jsCode = patchCode(node.parameters.jsCode);
  return next;
}

module.exports = { MARK, NODE, NODES, patchWorkflow, patchCode };
