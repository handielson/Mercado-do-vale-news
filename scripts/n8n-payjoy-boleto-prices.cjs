'use strict';

// payjoy-boleto-prices-v1 (01/12/2026, nó "Pagamento - Politica"): defeito "esses preços são no boleto".
// Caso real (execução 78849, 01/12 ~14:26): depois da lista, a cliente perguntou "esses preços são no boleto" e o robô
// respondeu "Sim! Temos financiamento de celulares pela PayJoy, com parcelas pagas por boleto ou Pix." (ramo genérico de
// "boleto" → link da PayJoy), dando a entender que os preços da lista valem no boleto.
// Regra: pergunta se os PREÇOS/VALORES valem no boleto → "os preços da lista são PIX à vista e cartão em até 12x; no boleto só
// pela PayJoy, com entrada e parcelas definidas pela análise de crédito" e depois OFERECE o link (awaiting_link_confirmation,
// igual aos outros ramos de oferta). Pedido explícito do link, aprovação/reprovação e o resto do fluxo da PayJoy não mudam.
const MARK = 'payjoy-boleto-prices-v1';
const NODE = 'Pagamento - Politica';
const NODES = [NODE];

const ANCHOR = '} else if (payjoyGenericBoletoQuestionV1) {';
const BRANCH = String.raw`} else if (/\bboletos?\b/.test(normalized) && /\b(?:precos?|valores?|valor da lista|precinhos?)\b/.test(normalized)
  && !payjoyExplicitLinkReplyV1 && !approved && !denied) {
  // ${MARK}: preços da lista não são "no boleto"; boleto só pela PayJoy (análise de crédito); depois oferece o link.
  remember('awaiting_link_confirmation');
  output = 'Os preços da lista são à vista no PIX ou no cartão de crédito em até 12x, como aparece em cada aparelho. 😊|||No boleto, a compra é só pelo financiamento da PayJoy: a entrada e as parcelas são definidas pela análise de crédito da PayJoy.|||Quer que eu envie o link para você fazer a análise?';
` + ANCHOR;

function patchCode(code) {
  if (code.includes(MARK)) return code;
  const n = code.split(ANCHOR).length - 1;
  if (n !== 1) throw new Error(`${MARK}: âncora encontrada ${n} vezes`);
  for (const name of ['payjoyExplicitLinkReplyV1', 'const remember', 'const approved', 'const denied']) {
    if (!code.includes(name) || code.indexOf(name) > code.indexOf(ANCHOR)) throw new Error(`${MARK}: ${name} precisa existir antes do ramo`);
  }
  const next = code.replace(ANCHOR, () => BRANCH);
  new Function('$', '$json', '$getWorkflowStaticData', next);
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
