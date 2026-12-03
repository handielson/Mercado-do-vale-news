'use strict';

// model-variant-v1 (03/12/2026). Caso real: cliente 74 8857-2493, execuções 79214 e 79251.
// 79214 (02/12 21:46) "C85 é o pro?": o "Vendas - Verificar Pos Lista" casou a pergunta com o item da lista pelo termo do classificador
//   ("C85", sem o "pro") e respondeu "Temos sim 😊 / C85 5G…". O C85 Pró existe, mas está com estoque 0.
// 79251 (03/12 11:22) "Sim" (resposta a "Você estava procurando a versão Pro?"): o classificador entendeu "Realme C85 Pro", mas o
//   "Vendas - Contexto Produtos" não achou o nome exato e caiu no casamento por código (model-token-match-v1: "c85"), que ignora a
//   variante → mandou o orçamento do C85 5G como se fosse o pedido.
// Regras:
// 1) Pergunta sobre item da lista ("X é o pro?", "tem o X pro?"): a variante (pro, plus, max, ultra, lite, neo) que o cliente diz
//    também precisa estar no nome. Se nenhum item da lista tem → "No momento não temos o X Pro em estoque 😕 / O que temos é:" e os
//    itens, sem "Temos sim". Se algum tem, responde só com ele.
// 2) Busca por modelo que só casa pelo código: se o pedido tem variante e o aparelho achado não tem, avisa antes do orçamento
//    ("O Realme C85 Pro está esgotado no momento 😕 O que temos é o C85 5G:"); "esgotado" só quando o produto com a variante existe com
//    estoque 0, senão "não temos". Se algum achado tem a variante, fica só ele.
const MARK = 'model-variant-v1';
const POS = 'Vendas - Verificar Pos Lista';
const CONTEXTO = 'Vendas - Contexto Produtos';
const NODES = [POS, CONTEXTO];
const VARIANTS = 'pro|plus|max|ultra|lite|neo';

const P_ANCHOR = 'if (modelQuestionOptionsV345.length > 0) {\n  for (const item of modelQuestionOptionsV345) {';
const P_BLOCK = String.raw`// ${MARK}: a variante dita pelo cliente ("C85 é o pro?") também precisa estar no nome do item.
let variantMissingLabelV1 = '';
try {
  const variantTextV1 = normalize(source.conversation || source.classificacaoMensagem || '');
  const variantAskedV1 = isModelQuestionV345 ? [...new Set([...variantTextV1.matchAll(/\b(?:o|a|versao|modelo|[a-z]{0,2}\d{1,3}[a-z]{0,2})\s+(${VARIANTS})\b/g)]
    .map((m) => m[1]))].filter((v) => !modelQuestionTokensV345.includes(v)) : [];
  if (variantAskedV1.length && modelQuestionOptionsV345.length) {
    const hasVariantV1 = (o) => variantAskedV1.every((v) => new RegExp('\\b' + v + '\\b').test(normalize(o?.name || '')));
    const withVariantV1 = modelQuestionOptionsV345.filter(hasVariantV1);
    if (withVariantV1.length) modelQuestionOptionsV345.splice(0, modelQuestionOptionsV345.length, ...withVariantV1);
    else variantMissingLabelV1 = [...modelQuestionQueryV345.split(' '), ...variantAskedV1].filter(Boolean)
      .map((w) => /\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
} catch (_) {}
` + P_ANCHOR;
const P_OLD_YES = "        'Temos sim 😊',";
const P_NEW_YES = "        variantMissingLabelV1 ? 'No momento não temos o ' + variantMissingLabelV1 + ' em estoque 😕' + lineBreak + 'O que temos é:' : 'Temos sim 😊', // " + MARK;

const C_OLD_MATCH = 'const matchingRequestedModelProducts = matchingRequestedModelProductsByNameV1.length ? matchingRequestedModelProductsByNameV1 : modelTokenMatchesV1;';
const C_NEW_MATCH = String.raw`// ${MARK}: casamento só pelo código ("c85") não pode ignorar a variante pedida ("c85 pro").
const variantAskedCtxV1 = !matchingRequestedModelProductsByNameV1.length && modelTokenMatchesV1.length
  ? [...new Set([...normalize(requestedDeviceModelQuery).matchAll(/\b(${VARIANTS})\b/g)].map((m) => m[1]))] : [];
const variantOkCtxV1 = (p) => variantAskedCtxV1.every((v) => new RegExp('\\b' + v + '\\b').test(normalize(withoutColorSuffix(p.name, getColor(p)))));
const variantMatchesCtxV1 = variantAskedCtxV1.length ? modelTokenMatchesV1.filter(variantOkCtxV1) : modelTokenMatchesV1;
const variantMissingCtxV1 = variantAskedCtxV1.length > 0 && variantMatchesCtxV1.length === 0;
const matchingRequestedModelProducts = matchingRequestedModelProductsByNameV1.length ? matchingRequestedModelProductsByNameV1
  : (variantMatchesCtxV1.length ? variantMatchesCtxV1 : modelTokenMatchesV1);
const variantPrefixWrapV1 = (text) => {
  try {
    if (!variantMissingCtxV1 || !text || /^No momento não temos/.test(String(text))) return text;
    const label = String(requestedDeviceModelLabel || requestedDeviceModelQuery).trim().split(/\s+/)
      .map((w) => /\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    const soldOut = (Array.isArray(rows) ? rows : []).some((r) => r && toNumber(r.stock_quantity ?? r.stock ?? 0) <= 0
      && modelTokensV1.some((t) => modelTokenWordsV1(r).includes(t)) && variantOkCtxV1(r));
    const names = [...new Set(modelTokenMatchesV1.map((p) => withoutColorSuffix(p.name, getColor(p)).trim()).filter(Boolean))];
    return (soldOut ? 'O ' + label + ' está esgotado no momento 😕' : 'No momento não temos o ' + label + ' em estoque 😕')
      + ' O que temos é ' + (names.length === 1 ? 'o ' + names[0] + ':' : ':') + '[[MSG]]' + text;
  } catch (_) { return text; }
};`;
const C_OLD_OUT_OPEN = '    deterministicCatalogOutput: (() => {';
const C_NEW_OUT_OPEN = `    deterministicCatalogOutput: variantPrefixWrapV1((() => { // ${MARK}`;
const C_OLD_OUT_CLOSE = '    })(),\n    requestedConfigurationUnavailable:';
const C_NEW_OUT_CLOSE = '    })()),\n    requestedConfigurationUnavailable:';

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}
const compile = (code) => new Function('$', '$json', '$input', '$getWorkflowStaticData', 'return (async () => {' + code + '\n})();');

function patchPos(code) {
  if (code.includes(MARK)) return code;
  for (const name of ['const isModelQuestionV345', 'const modelQuestionQueryV345', 'const normalize =']) if (!code.includes(name)) throw new Error(`${MARK}: ${name} ausente`);
  let next = once(code, P_ANCHOR, P_BLOCK, 'pergunta sobre item');
  next = once(next, P_OLD_YES, P_NEW_YES, 'Temos sim');
  compile(next);
  return next;
}

function patchContexto(code) {
  if (code.includes(MARK)) return code;
  for (const name of ['const modelTokenMatchesV1', 'const modelTokenWordsV1', 'const requestedDeviceModelLabel =', 'const rows =']) if (!code.includes(name)) throw new Error(`${MARK}: ${name} ausente`);
  let next = once(code, C_OLD_MATCH, C_NEW_MATCH, 'casamento por código');
  next = once(next, C_OLD_OUT_OPEN, C_NEW_OUT_OPEN, 'saída (abre)');
  next = once(next, C_OLD_OUT_CLOSE, C_NEW_OUT_CLOSE, 'saída (fecha)');
  compile(next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const get = (name) => { const node = next.nodes.find((n) => n.name === name); if (!node) throw new Error(`${MARK}: nó ${name} não encontrado`); return node; };
  get(POS).parameters.jsCode = patchPos(get(POS).parameters.jsCode);
  get(CONTEXTO).parameters.jsCode = patchContexto(get(CONTEXTO).parameters.jsCode);
  return next;
}

module.exports = { MARK, NODES, POS, CONTEXTO, patchWorkflow };
