'use strict';
// similares-esgotado-v1 (24/12/2026, dono: "3 sim"): modelo pedido sem estoque → avisa e oferece até 3 parecidos em estoque,
// numerados e com preço, em vez de só "está esgotado" (IA) ou da lista inteira.
// note-sem-marca-v1: "note 17" sem dizer a marca acha o Redmi/Realme Note 17; "256 gb e 8 ram" não atrapalha o nome do modelo.
// Nós compartilhados: vale para WhatsApp e Facebook/Instagram.
const CONTEXTO = 'Vendas - Contexto Produtos';
const CATALOGO = 'Vendas - Catalogo sem IA';
const PRONTO = 'Vendas - Catalogo pronto?';
const NODES = [CONTEXTO, CATALOGO, PRONTO];
const MARK = 'similares-esgotado-v1';

/** Até 3 configurações: primeiro o mesmo modelo, depois as de memória e preço mais próximos (mesma marca desempata). */
const escolheSimilares = function escolheSimilaresV1({ pool, mesmoModelo, ram, storage, precoRef, marca }) {
  const n = (v) => Number(v) || 0;
  const chave = (p) => [String(p.modelName || p.name || '').toLowerCase().trim(), n(p.ramGb), n(p.storageGb)].join('|');
  const grupos = new Map();
  for (const p of pool) {
    if (!p || n(p.stock) <= 0 || n(p.priceCents) <= 0 || (p.condition && p.condition !== 'new')) continue;
    if (!grupos.has(chave(p))) grupos.set(chave(p), []);
    grupos.get(chave(p)).push(p);
  }
  const lista = [...grupos.values()].map((itens) => {
    const p = itens[0];
    const mesmo = Boolean(mesmoModelo(p));
    const nota = (storage && n(p.storageGb) ? Math.abs(Math.log2(n(p.storageGb) / storage)) * 2 : 0)
      + (ram && n(p.ramGb) ? Math.abs(n(p.ramGb) - ram) / 4 : 0)
      + (precoRef ? Math.abs(n(p.priceCents) - precoRef) / precoRef * 4 : 0)
      + (marca && String(p.brand || '').toLowerCase() !== marca ? 0.5 : 0);
    const longe = Boolean(precoRef) && Math.abs(n(p.priceCents) - precoRef) / precoRef > 0.4;
    return { itens, mesmo, nota, longe, preco: n(p.priceCents) };
  }).filter((g) => g.mesmo || !g.longe);
  lista.sort((a, b) => Number(b.mesmo) - Number(a.mesmo) || a.nota - b.nota || a.preco - b.preco);
  return lista.slice(0, 3).flatMap((g) => g.itens);
};

const CLEAN_DE = "const clean=value=>normalize(value).replace(/\\+/g,' plus ')";
const CLEAN_PARA = "const clean=value=>normalize(value).replace(/\\+/g,' plus ')/* note-sem-marca-v1 */.replace(/\\b\\d{1,2}\\s*(?:gb?\\s*)?(?:de\\s+)?(?:memoria\\s+)?ram\\b/g,' ').replace(/\\bram\\s+(?:de\\s+)?\\d{1,2}\\b/g,' ').replace(/\\be\\b(?=\\s*$)/g,' ').replace(/\\b(?:(?:2|3|4|6|8|12|16)\\s+)?(?:64|128|256|512)\\s*$/,(m,pos,all)=>/\\d/.test(all.slice(0,pos))?' ':m.replace(/\\s*\\d+\\s*$/,' '))";
const PREFIXO_DE = "(/^(?:m|x|c)\\d/.test(requested)?['poco']:[]));";
const PREFIXO_PARA = "(/^(?:m|x|c)\\d/.test(requested)?['poco']:/^note\\d/.test(requested)?['redmi','realme']:[]));";
const ANTES = '// cheapest-promo-accessory-v1: celulares do menor preço primeiro (até 8 opções), sem acessórios.';
const BLOCO = `// ${MARK}: pediu um modelo que está sem estoque → até 3 parecidos (mesmo modelo em outra memória primeiro).
let similaresEsgotadoV1 = null;
try {
  const textoS = String(base.conversation || base.productSearchOriginalText || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase();
  const temMemoriaS = (p) => { const m = Number(p.ramGb) > 0 || Number(p.storageGb) > 0 ? p : getPhysicalMemoryPartsV155(p);
    return (!requestedStorageValuesV246.length || requestedStorageValuesV246.includes(Number(m.storageGb))) && (!requestedRamValuesV246.length || requestedRamValuesV246.includes(Number(m.ramGb))); };
  // achou o modelo só pelo código ("c81 pro"), mas não com a memória pedida: também é "não temos essa versão".
  const outraMemoriaS = !variantMissingCtxV1 && modelTokensV1.length === 1 && matchingRequestedModelProducts.length > 0
    && (requestedStorageValuesV246.length + requestedRamValuesV246.length) > 0 && !matchingRequestedModelProducts.some(temMemoriaS);
  const mesmoModeloS = (p) => sameRequestedModelV1(p) || (outraMemoriaS && matchingRequestedModelProducts.includes(p));
  const podeS = requestedDeviceModelQuery && (matchingRequestedModelProducts.length === 0 || outraMemoriaS) && prefersSmartphones
    && !base.payjoyApprovedListV1 && !base.salesCheapestFirstV1 && !budgetFallbackV1 && !base.modelAliasNoticeV1 && !base.accessoryRequest && !base.tabletCatalogV1
    && !/\\b(?:lista|tabela|catalogo|todos|todas)\\b/.test(textoS);
  const linhasS = podeS ? (Array.isArray(rows) ? rows : []).filter((r) => r && String(r.status || 'active') === 'active' && isSmartphoneProduct(r) && !isAccessoryProduct(r)
    && toNumber(r.stock_quantity ?? r.stock ?? 0) <= 0 && (sameRequestedModelV1(r)
      || (modelTokensV1.length === 1 && (!requestedDeviceBrand || productMatchesRequestedBrand(r)) && modelTokenWordsV1(r).includes(modelTokensV1[0])
        && [...normalize(requestedDeviceModelQuery).matchAll(/\\b(pro|plus|max|ultra|lite|neo)\\b/g)].every((m) => new RegExp('\\\\b' + m[1] + '\\\\b').test(normalize(r.name)))))) : [];
  if (podeS && (linhasS.length || sameModelConfigurationAlternativeV1 || outraMemoriaS)) {
    const ramS = requestedRamValuesV246[0] || 0;
    const storageS = requestedStorageValuesV246[0] || 0;
    const iguaisS = linhasS.filter((r) => { const m = getPhysicalMemoryPartsV155(r); return (!ramS || m.ramGb === ramS) && (!storageS || m.storageGb === storageS); });
    const refS = iguaisS[0] || linhasS[0] || null;
    const memS = refS ? getPhysicalMemoryPartsV155(refS) : { ramGb: 0, storageGb: 0 };
    const igualS = sameModelProductsV1[0] || (outraMemoriaS ? matchingRequestedModelProducts[0] : null);
    const nomeS = String((igualS && (igualS.modelName || withoutColorSuffix(igualS.name, getColor(igualS))))
      || (refS && (refS.model_name || withoutColorSuffix(refS.name, getColor(refS)))) || '').replace(/\\s*-\\s.*$/, '').trim();
    const escolheS = ${escolheSimilares.toString()};
    const escolhidosS = escolheS({ pool: primaryDeviceProducts, mesmoModelo: mesmoModeloS, ram: ramS || memS.ramGb, storage: storageS || memS.storageGb,
      precoRef: (refS && toNumber(refS.price_retail)) || toNumber(igualS && igualS.priceCents), marca: String((refS && refS.brand) || (igualS && igualS.brand) || '').toLowerCase() });
    if (nomeS && escolhidosS.length) {
      const memoriaS = [ramS ? ramS + 'GB' : '', storageS ? (storageS >= 1024 ? storageS / 1024 + 'TB' : storageS + 'GB') : ''].filter(Boolean).join('/');
      const quantosS = new Set(escolhidosS.map((p) => [p.modelName || p.name, p.ramGb, p.storageGb].join('|'))).size;
      similaresEsgotadoV1 = { intro: (iguaisS.length ? 'O ' + nomeS + (memoriaS ? ' de ' + memoriaS : '') + ' está esgotado no momento 😕' : 'Não temos o ' + nomeS + (memoriaS ? ' de ' + memoriaS : '') + ' no momento 😕')
        + '[[BR]]Mas olha ' + (quantosS === 1 ? 'esta opção parecida que temos' : 'estas opções parecidas que temos') + ' em estoque 👇' };
      productsSource = escolhidosS;
    }
  }
} catch (_) { similaresEsgotadoV1 = null; }
${ANTES}`;
// "note 17 8/256" chega como "note 17 8 256" (sem GB): lê a memória do fim do texto.
const MEM_DE = ".map((match) => memoryCapacityToGbV155(match[1] + match[2])).filter((value) => value > 0);\nconst requestedStorageValuesV246";
const MEM_PARA = `.map((match) => memoryCapacityToGbV155(match[1] + match[2])).filter((value) => value > 0);
if (!requestedMemoryValuesV246.length) { // ${MARK}
  const fimM = String(requestedDeviceModelQuery || '').match(/^(.*?)\\b(?:(2|3|4|6|8|12|16)\\s+)?(64|128|256|512)\\s*$/);
  if (fimM && /\\d/.test(fimM[1])) requestedMemoryValuesV246.push(...[fimM[2], fimM[3]].filter(Boolean).map(Number));
  else if (fimM && fimM[2]) requestedMemoryValuesV246.push(Number(fimM[3]));
}
const requestedStorageValuesV246`;
const FECHA = "Qual dessas você prefere? 😊";
const TROCAS = [
  [CLEAN_DE, CLEAN_PARA],
  [MEM_DE, MEM_PARA],
  [PREFIXO_DE, PREFIXO_PARA],
  [ANTES, BLOCO],
  ['const productsLimit = budgetFallbackV1 ?', `const productsLimit = similaresEsgotadoV1 ? productsSource.length /* ${MARK} */ : budgetFallbackV1 ?`],
  ['if (base.payjoyApprovedListV1) products.sort(', `if (similaresEsgotadoV1) { // ${MARK}: o mesmo modelo é a opção 1
  const ordemS = new Map(productsSource.map((p, i) => [String(p.id), i]));
  const posS = (p) => Math.min(...[p.id, ...(p.productIds || [])].map((id) => ordemS.get(String(id)) ?? 99));
  products.sort((a, b) => posS(a) - posS(b));
}
if (base.payjoyApprovedListV1) products.sort(`],
  ['if (focusIdsV1.size && products.length > 1 &&', 'if (!similaresEsgotadoV1 && focusIdsV1.size && products.length > 1 &&'],
  ['const suppressRepeatedCatalogV342 = !base.payjoyApprovedListV1 &&', 'const suppressRepeatedCatalogV342 = !similaresEsgotadoV1 && !base.payjoyApprovedListV1 &&'],
  ['  : (!base.payjoyApprovedListV1 && isDirectPriceQuestion &&', '  : (!similaresEsgotadoV1 && !base.payjoyApprovedListV1 && isDirectPriceQuestion &&'],
  ['const fallbackCatalogIntroV1 = sameModelConfigurationAlternativeV1', 'const fallbackCatalogIntroV1 = similaresEsgotadoV1 ? similaresEsgotadoV1.intro : sameModelConfigurationAlternativeV1'],
  ["const deterministicCatalogOutputV322 = base.payjoyApprovedListV1", `if (similaresEsgotadoV1) { // ${MARK}: fecha perguntando qual das opções
  const fimS = finalQuoteMessages.length - 1;
  if (/^(?:Qual modelo voce quer|De qual modelo)/.test(String(finalQuoteMessages[fimS] || ''))) finalQuoteMessages.splice(fimS, 1);
  finalQuoteMessages.push(products.length > 1 ? '${FECHA}' : 'Quer ver mais detalhes do ' + products[0].name + '? 😊');
}
const deterministicCatalogOutputV322 = base.payjoyApprovedListV1`],
  ["deterministicCatalogOutput: modelAliasWrapV1(variantPrefixWrapV1((() => {", "similaresEsgotadoV1: Boolean(similaresEsgotadoV1),\n    deterministicCatalogOutput: similaresEsgotadoV1 ? deterministicCatalogOutputV322 : modelAliasWrapV1(variantPrefixWrapV1((() => {"],
];
const CAT_DE = "if (source.salesAvailabilityStatus !== 'confirmed_products_available' || !catalog) {";
const PRONTO_DE = '$json.payjoyApprovedListV1 === true || (';

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const achar = (nome) => { const n = next.nodes.filter((x) => x.name === nome); if (n.length !== 1) throw Error(`${MARK}: nó ${nome} (${n.length})`); return n[0]; };
  const troca = (texto, de, para) => { const n = texto.split(de).length - 1; if (n !== 1) throw Error(`${MARK}: âncora (${n}) ${de.slice(0, 60)}`); return texto.replace(de, () => para); };
  const c = achar(CONTEXTO).parameters;
  if (!c.jsCode.includes(MARK)) {
    for (const [de, para] of TROCAS) c.jsCode = troca(c.jsCode, de, para);
  }
  const k = achar(CATALOGO).parameters;
  if (!k.jsCode.includes(MARK)) k.jsCode = troca(k.jsCode, CAT_DE, `// ${MARK}: o texto já vem completo do Contexto Produtos.\nif (source.similaresEsgotadoV1 === true && catalog) return [{ json: { ...source, output: catalog, requiresSpecialistHandoff: false } }];\n${CAT_DE}`);
  const regra = achar(PRONTO).parameters.conditions.conditions[0];
  if (!regra.leftValue.includes('similaresEsgotadoV1')) regra.leftValue = troca(regra.leftValue, PRONTO_DE, `$json.similaresEsgotadoV1 === true || ${PRONTO_DE}`);
  return next;
}
module.exports = { patchWorkflow, NODES, MARK, escolheSimilares };
