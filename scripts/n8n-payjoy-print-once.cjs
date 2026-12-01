'use strict';

// payjoy-print-once-v1 (01/12/2026): reclamação do dono "já pediu o print 3 vezes ao mesmo cliente em minutos".
// Regra: se o robô já pediu o print (ou perguntou se a imagem era o resultado da PayJoy) nas últimas 24 h, ou se o cliente
// já mandou uma imagem depois de falarmos da PayJoy, o robô não pede o print de novo: pede o valor aprovado e o % de
// entrada por texto. Se não der para ler a imagem, diz UMA vez que não conseguiu ver e pede os valores por texto.
// Nós: "Pagamento - Politica" (reescreve os pedidos de print da resposta) e "PayJoy - Calcular entrada do print"
// (mensagens de leitura falha). O resto do fluxo da PayJoy não muda.
const MARK = 'payjoy-print-once-v1';
const PAY = 'Pagamento - Politica';
const CALC = 'PayJoy - Calcular entrada do print';
const NODES = [PAY, CALC];

const HELPER = String.raw`// ${MARK}: não pedir o print de novo (já pedido, ou o cliente já mandou imagem depois de falarmos da PayJoy).
const payjoyPrintOnceV1 = ((recent) => {
  try {
    const now = Date.now();
    const rows = (Array.isArray(recent) ? recent : []).map((row) => ({ dir: String(row?.direction || '').toLowerCase(),
      text: String(row?.text ?? row?.message_text ?? '').trim(), at: Date.parse(String(row?.created_at || '')) || 0 }))
      .filter((row) => row.at > 0 && now - row.at < 86400000);
    const isImage = (row) => row.dir === 'inbound' && row.text === '[Imagem recebida]';
    const asked = rows.some((row) => row.dir === 'outbound'
      && /(?:envie|mande|enviar|me envie)[^.?!|]{0,40}\b(?:print|foto)\b|print leg[ií]vel|resultado da an[aá]lise da payjoy\?/i.test(row.text));
    const imageAfterOffer = rows.some((row) => isImage(row)
      && rows.some((out) => out.dir === 'outbound' && /payjoy/i.test(out.text) && out.at <= row.at));
    const saidCantSee = rows.some((row) => row.dir === 'outbound' && /n[aã]o consegui (?:ver|ler)/i.test(row.text));
    return { block: asked || imageAfterOffer, imageSeen: rows.some(isImage), saidCantSee };
  } catch (_) { return { block: false, imageSeen: false, saidCantSee: false }; }
})`;

const PAY_TOP = "const staticData = $getWorkflowStaticData('global');\nstaticData.payjoyByJid = staticData.payjoyByJid || {};";
const PAY_HELPER = PAY_TOP + '\n' + HELPER + "((() => { try { return source.recentMessages || $('Controle Bot - Aplicar Controle').first().json.recentMessages; } catch (_) { return source.recentMessages; } })());";

const OLD_ASK = "'Qual é o valor aprovado pela PayJoy? Envie um print legível do resultado ou informe o valor e o percentual de entrada. 😊'";
const NEW_ASK_PAY = "(payjoyPrintOnceV1.block ? 'Qual é o valor aprovado pela PayJoy e o percentual de entrada? Pode me informar por texto. 😊' : " + OLD_ASK + ")";

// pedidos de print da resposta final → versão sem print (só quando block)
const REWRITES = [
  ['Envie um print desse resultado ou me informe o valor aprovado e o percentual de entrada.', null],
  ['Pode enviar um print legível do resultado da PayJoy ou explicar o que apareceu na tela?', 'Pode me contar o que apareceu na tela?'],
  ['Envie um print da aprovação da PayJoy ou me informe o valor aprovado e o percentual de entrada.', 'Me informe o valor aprovado e o percentual de entrada.'],
  [' Se preferir, envie uma foto ou print da tela de aprovação. 📱', ''],
  ['Me envie uma foto ou print da tela de aprovação, ou me informe o valor aprovado e o percentual de entrada.', 'Me informe por texto o valor aprovado e o percentual de entrada.'],
  [' ou envie uma foto da tela de aprovação.', '.'],
];
const PAY_RETURN = 'return [{ json: { ...source, output, payjoyFollowupKind, payjoyNeedsHandoff, ...(payjoyFreshCalculationV1 ? { payjoyCalculation: payjoyFreshCalculationV1 } : {}) } }];';
const PAY_REWRITE = String.raw`// ${MARK}: sem novo pedido de print na resposta.
if (payjoyPrintOnceV1.block && typeof output === 'string') {
  const firstAskV1 = payjoyPrintOnceV1.imageSeen && !payjoyPrintOnceV1.saidCantSee
    ? 'Não consegui ver a imagem que você mandou. Quando tiver o resultado, me informe por texto o valor aprovado e o percentual de entrada.'
    : 'Quando tiver o resultado, me informe por texto o valor aprovado e o percentual de entrada.';
  for (const [from, to] of ${JSON.stringify(REWRITES)}) output = output.split(from).join(to === null ? firstAskV1 : to);
}
` + PAY_RETURN;

const CALC_SRC = "const source={...$('Controle Bot - Aplicar Controle').first().json};";
const CALC_HELPER = CALC_SRC + '\n' + HELPER + '(source.recentMessages);';
const OLD_UNREAD = "'Não consegui ler com segurança o resultado da PayJoy nesse print. Pode enviar uma imagem mais nítida ou informar o valor aprovado e o percentual de entrada? 😊'";
const NEW_UNREAD = "(payjoyPrintOnceV1.saidCantSee ? 'Me informe por texto o valor aprovado e o percentual de entrada que a PayJoy mostrou, por favor. 😊' : 'Não consegui ver com segurança o resultado da PayJoy nessa imagem. Me informe por texto o valor aprovado e o percentual de entrada, por favor. 😊')";
const OLD_PENDING = "'Esse print não confirma uma aprovação da PayJoy. Se já foi aprovado, envie a tela do resultado com o valor aprovado e o percentual de entrada. 😊'";
const NEW_PENDING = "'Essa imagem não mostra uma aprovação da PayJoy. Se já foi aprovado, me informe por texto o valor aprovado e o percentual de entrada. 😊'";
const NEW_ASK_CALC = "(payjoyPrintOnceV1.saidCantSee ? 'Me informe por texto o valor aprovado pela PayJoy e o percentual de entrada, por favor. 😊' : 'Não consegui ver o valor aprovado nessa imagem. Me informe por texto o valor aprovado e o percentual de entrada, por favor. 😊')";

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchPay(code) {
  if (code.includes(MARK)) return code;
  for (const [from] of REWRITES) if (!code.includes(from)) throw new Error(`${MARK}: pedido de print ausente: ${from}`);
  let next = once(code, PAY_TOP, PAY_HELPER, 'topo do Pagamento');
  next = once(next, OLD_ASK, NEW_ASK_PAY, 'pedido de valor no Pagamento');
  next = once(next, PAY_RETURN, PAY_REWRITE, 'retorno final do Pagamento');
  new Function('$', '$json', '$getWorkflowStaticData', next);
  return next;
}

function patchCalc(code) {
  if (code.includes(MARK)) return code;
  let next = once(code, CALC_SRC, CALC_HELPER, 'fonte do cálculo');
  next = once(next, OLD_UNREAD, NEW_UNREAD, 'print ilegível');
  next = once(next, OLD_PENDING, NEW_PENDING, 'print sem aprovação');
  next = once(next, OLD_ASK, NEW_ASK_CALC, 'valor aprovado ausente');
  new Function('$', '$json', '$getWorkflowStaticData', next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  for (const [name, fn] of [[PAY, patchPay], [CALC, patchCalc]]) {
    const node = next.nodes.find((n) => n.name === name);
    if (!node) throw new Error(`${MARK}: nó ${name} não encontrado`);
    node.parameters.jsCode = fn(node.parameters.jsCode);
  }
  return next;
}

module.exports = { MARK, NODES, PAY, CALC, patchWorkflow };
