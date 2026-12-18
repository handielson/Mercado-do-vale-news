'use strict';

// budget-classifier-phone-v1 (18/12/2026, nó "Vendas - Preparar Busca"): conversa do Diego (+55 87 8815-8681, 18/12 10:18)
// — "Queria célula / Na faixa 900 / A mim reais no máximo / Ae / Me manda modelos". O classificador entendeu certo
// ("celulares até R$ 900") e o teto saiu R$ 900, mas o pedido genérico de celular barato só olhava o texto do cliente:
// "célula" (erro de digitação) não é palavra de celular e "a mim", "ae", "modelos" derrubavam a regra.
// Resultado: busca por texto "celulares até R$ 900", 0 produtos, e o robô respondeu "não consegui confirmar" e chamou atendente.
// Agora: com teto de preço lido, se a busca do classificador é só "celular + teto" (sem marca, modelo ou acessório no texto
// do cliente), vale como pedido genérico de celular barato: lista os celulares do mais barato dentro do teto.
const MARK = 'budget-classifier-phone-v1';
const NODE = 'Vendas - Preparar Busca';
const NODES = [NODE];

const OLD = 'const genericCheapPhoneRequestV1 = (cheapIntentV1 || promoIntentV1 || budgetPhoneIntentV1) && meaningfulTokens.length > 0';
const NEW = String.raw`// ${MARK}: a busca do classificador "celulares até R$ 900" vale como pedido genérico quando o texto do cliente
// não cita marca, modelo nem acessório (ex.: "Queria célula na faixa 900 ... me manda modelos").
const classifierQueryTokensV1 = normalize(classifiedSearchQuery).split(' ').map((token) => token.trim()).filter((token) => token && !stopwords.has(token));
const budgetClassifierPhoneV1 = budgetPhoneIntentV1 && classifierQueryTokensV1.length > 0
  && classifierQueryTokensV1.some((token) => genericPhoneWords.has(token))
  && classifierQueryTokensV1.every((token) => genericPhoneWords.has(token) || priceIntentWordsV1.has(token)
    || cheapFillerWordsV2.has(token) || /^\d+(?:[.,]\d+)?$/.test(token))
  && !/\b(?:xiaomi|redmi|poco|samsung|galaxy|motorola|moto|realme|iphone|apple|infinix|tecno|oukitel|hotwav|note|plus|ultra|tablets?|ipads?|acessorios?|capas?|capinhas?|peliculas?|carregador(?:es)?|cabos?|fones?|fontes?|relogios?|smartwatch\w*|caixas? de som)\b/.test(normalized)
  && !/\b[a-z]{1,3}\d{1,3}[a-z]?\b/.test(normalized);
const genericCheapPhoneRequestV1 = budgetClassifierPhoneV1 || (cheapIntentV1 || promoIntentV1 || budgetPhoneIntentV1) && meaningfulTokens.length > 0`;

function patchCode(code) {
  if (code.includes(MARK)) return code;
  const n = code.split(OLD).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho encontrado ${n} vezes`);
  const next = code.replace(OLD, () => NEW);
  new Function('$json', '$getWorkflowStaticData', next); // sintaxe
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
