'use strict';

// sales-top-memory-v1 (01/12/2026, nó "Vendas - Contexto Produtos"): decisão do dono "memória boa → sempre mandar as maiores que temos".
// Caso real (execução 78846, 01/12 ~14:22): "Mande para mim as opções de celular disponíveis de memória boa" → o robô mandou as
// 23 opções, inclusive 4/128.
// Regra (objetiva, calculada no catálogo do momento, depois dos outros filtros — teto de preço, NFC, rede):
//   entre os celulares ativos, com estoque e visíveis, ficam só as versões com a MAIOR RAM disponível OU o MAIOR armazenamento
//   disponível. Ex.: se o maior é 12 GB de RAM e 512 GB, entram todos os 12 GB (qualquer armazenamento) e todos os 512 GB.
// Vale para pedidos como "memória boa/grande/maior/melhor", "mais memória", "muita memória", "cabe muita coisa",
// "bastante espaço/armazenamento". Não vale quando o cliente diz a memória (8/256 etc.), pede um modelo específico ou acessório.
const MARK = 'sales-top-memory-v1';
const NODE = 'Vendas - Contexto Produtos';
const NODES = [NODE];

const ANCHOR = 'if (structuredFilterFallbackV1) structuredFilteredRowsV288 = rows;\n';
const BLOCK = ANCHOR + String.raw`// ${MARK}: "memória boa" → só as versões com a maior RAM ou o maior armazenamento em estoque (depois dos outros filtros).
const topMemoryTextV1 = normalizeStructuredV288([base.productSearchOriginalText, base.conversation].filter(Boolean).join(' '))
  .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
const topMemoryRequestV1 = !unavailableSpecificModelRawV1 && !phoneMemoryFilterRequestV155
  && base.specificDeviceModelRequest !== true && base.accessoryRequest !== true
  && /\bmemorias? (?:boas?|bo|grandes?|maior(?:es)?|alta|melhor(?:es)?|top|boa mesmo)\b|\b(?:boa|bastante|grande|maior|mais|muita|melhor|alta) memoria\b|\bcab(?:e|a|em|er|endo) muita coisa\b|\b(?:muito|mais|maior|grande|bastante|bom) (?:espaco|armazenamento)\b|\barmazenamento (?:grande|bom|maior|alto)\b/.test(topMemoryTextV1);
let topMemoryInfoV1 = null;
if (topMemoryRequestV1) {
  const poolV1 = structuredFilteredRowsV288.filter((p) => String(p?.status || '').toLowerCase() === 'active'
    && toNumber(p?.stock_quantity) > 0 && p?.offer_visibility !== 'hidden');
  const memV1 = (p) => getPhysicalMemoryPartsV155(p);
  const maxRamV1 = Math.max(0, ...poolV1.map((p) => memV1(p).ramGb || 0));
  const maxStorageV1 = Math.max(0, ...poolV1.map((p) => memV1(p).storageGb || 0));
  const topV1 = poolV1.filter((p) => { const m = memV1(p); return (maxRamV1 > 0 && m.ramGb === maxRamV1) || (maxStorageV1 > 0 && m.storageGb === maxStorageV1); });
  if (topV1.length) {
    structuredFilteredRowsV288 = topV1;
    topMemoryInfoV1 = { maxRamGb: maxRamV1, maxStorageGb: maxStorageV1, count: topV1.length };
  }
}
`;

function patchCode(code) {
  if (code.includes(MARK)) return code;
  const n = code.split(ANCHOR).length - 1;
  if (n !== 1) throw new Error(`${MARK}: âncora encontrada ${n} vezes`);
  for (const name of ['const getPhysicalMemoryPartsV155', 'const normalizeStructuredV288', 'const toNumber', 'unavailableSpecificModelRawV1', 'const phoneMemoryFilterRequestV155']) {
    if (!code.includes(name) || code.indexOf(name) > code.indexOf(ANCHOR)) throw new Error(`${MARK}: ${name} precisa existir antes`);
  }
  const next = code.replace(ANCHOR, () => BLOCK);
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
