'use strict';

// budget-phrases-v1 (01/12/2026, nó "Vendas - Preparar Busca"): conversa do Gildson (01/12 12:18) — "Queria algo mais em
// conta abaixo dos 1.000 kkkkk" virou busca por texto "celular abaixo de 1000", achou 0 produtos e a IA chamou atendente.
// Três causas no mesmo nó:
// 1) o teto de preço só era lido com "ate/maximo/limite/orcamento/investir/gastar/faixa": "abaixo de", "menos de",
//    "na base de", "por volta de", "uns", "mil" ficavam de fora;
// 2) o valor era lido no texto já sem pontuação: "até 1.000" virava "ate 1 000" e o teto saía R$ 1,00;
// 3) o pedido genérico de celular barato exigia que TODA palavra fosse conhecida: "queria", "algo", "kkkkk" derrubavam,
//    e um teto de preço sozinho ("abaixo dos 1.000") não contava como pedido de celular barato.
// Agora: o valor é lido no texto original (com ponto/vírgula), as expressões de limite valem, frases aproximadas
// ("na base de", "por volta de", "uns") aceitam até 10% acima, número com unidade (128 GB, 12x, 50 MP) não vira teto,
// e teto + conversa de celular (ou lista de celulares já enviada) lista os celulares do mais barato dentro do teto.
const MARK = 'budget-phrases-v1';
const NODE = 'Vendas - Preparar Busca';
const NODES = [NODE];

const OLD_PHRASE = "const explicitBudgetPhraseV322 = normalizedFilterTextV288.match(/\\b(?:ate|maximo|limite|orcamento|investir|gastar|faixa)\\b[^0-9]{0,30}(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{1,6}(?:[.,]\\d{1,2})?)(?![\\d.])/i);";
const NEW_PHRASE = String.raw`// ${MARK}: lê o teto no texto original (com ponto e vírgula) e aceita as expressões comuns de limite.
const budgetTextV1 = rawFilterTextV288.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const budgetPhraseMatchV1 = budgetTextV1.match(/\b(no maximo|maximo|max|ate|limite|orcamento|investir|gastar|faixa|teto|abaixo d[eoa]s?|menos d[eoa]s?|(?:na )?bases? d[eoa]s?|por volta d[eoa]s?|em torno d[eoa]s?|cerca d[eoa]s?|mais ou menos|uns|umas)\b[^0-9]{0,20}?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,6}(?:,\d{1,2})?|mil\b)(\s*mil\b)?(?![\d.])(?!\s*(?:gb|g\b|tb|mp|hz|mah|x\b|w\b|pol|mes|dia|vez|parcela))/);
const budgetPhraseValueV1 = (() => {
  if (!budgetPhraseMatchV1) return 0;
  let value = budgetPhraseMatchV1[2] === 'mil' ? 1000 : Number(budgetPhraseMatchV1[2].replace(/\.(?=\d{3})/g, '').replace(',', '.'));
  if (budgetPhraseMatchV1[3]) value *= 1000;
  // aproximado ("na base de", "por volta de", "uns"): até 10% acima e só a partir de R$ 100 (evita "uns 15 dias");
  // firme ("até", "abaixo de", "no máximo"): a partir de R$ 10 (capinha até 50 reais).
  const approxV1 = /^(?:na )?bases? |^por volta|^em torno|^cerca|^mais ou menos|^uns|^umas/.test(budgetPhraseMatchV1[1]);
  if (approxV1) value = Math.round(value * 1.1);
  return Number.isFinite(value) && value >= (approxV1 ? 100 : 10) && value <= 100000 ? value : 0;
})();
const explicitBudgetPhraseV322 = budgetPhraseValueV1 ? [budgetPhraseMatchV1[0], String(budgetPhraseValueV1)] : null;`;

const OLD_FILLERS = '"tudo","certo","blz","beleza"]);';
const NEW_FILLERS = `"tudo","certo","blz","beleza","queria","quero","algo","alguma","algum","coisa","mas","base","bases","volta","torno","cerca","uns","umas","mil","maximo","max","limite","orcamento","teto","faixa"]); // ${MARK}`;

const OLD_GENERIC = [
  'const genericCheapPhoneRequestV1 = (cheapIntentV1 || promoIntentV1) && meaningfulTokens.length > 0',
  '  && meaningfulTokens.every((token) => genericPhoneWords.has(token) || priceIntentWordsV1.has(token)',
  '    || cheapFillerWordsV2.has(token) || /^\\d+(?:[.,]\\d+)?$/.test(token))',
  '  && (promoIntentV1 || meaningfulTokens.some((token) => genericPhoneWords.has(token)));',
].join('\n');
const NEW_GENERIC = String.raw`// ${MARK}: teto de preço também é pedido de celular barato; risada (kkk, rs, haha) não conta como palavra;
// com a lista de celulares já enviada nesta conversa, "algo mais em conta abaixo dos 1.000" não precisa repetir "celular".
const budgetPhoneIntentV1 = Number(salesFilterPatchV288.maxPriceCents || 0) > 0;
const laughTokenV1 = (token) => /^(?:k{2,}|(?:ha){2,}h?|(?:he){2,}h?|rs+)$/.test(token);
const phoneListContextV1 = String(source.salesConversationState?.categoriaId || '') === SMARTPHONES_CATEGORY_ID && source.salesConversationState?.ativo !== false;
const genericCheapPhoneRequestV1 = (cheapIntentV1 || promoIntentV1 || budgetPhoneIntentV1) && meaningfulTokens.length > 0
  && meaningfulTokens.every((token) => genericPhoneWords.has(token) || priceIntentWordsV1.has(token)
    || cheapFillerWordsV2.has(token) || laughTokenV1(token) || /^\d+(?:[.,]\d+)?$/.test(token))
  && (promoIntentV1 || phoneListContextV1 || meaningfulTokens.some((token) => genericPhoneWords.has(token)));`;

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchCode(code) {
  if (code.includes(MARK)) return code;
  let next = once(code, OLD_PHRASE, NEW_PHRASE, 'teto por expressão');
  next = once(next, OLD_FILLERS, NEW_FILLERS, 'palavras de ligação');
  next = once(next, OLD_GENERIC, NEW_GENERIC, 'pedido genérico de celular barato');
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
