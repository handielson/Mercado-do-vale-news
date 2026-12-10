'use strict';

// fix-554-v1 — a PayJoy tem parcelas quinzenais. Só acrescenta, em "Pagamento - Politica":
//  1) a frase da frequência antes da explicação/oferta do link (a mensagem do link não muda);
//  2) na pergunta geral de parcelamento, o título e o card numa mensagem só, com linha em branco entre os blocos.

const MARK = 'fix-554-v1';
const NODE_PAGAMENTO = 'Pagamento - Politica';
const NODES = [NODE_PAGAMENTO];

const ANCHOR = '// payjoy-print-once-v1: sem novo pedido de print na resposta.\n';
const ADDITION = `// ${MARK}: sempre que explicar a PayJoy ou oferecer o link, dizer que as parcelas são quinzenais.
const quinzenalFix554 = '📅 Na PayJoy as parcelas são quinzenais (a cada 15 dias).';
if (/payjoy/i.test(output) && !/quinzena/i.test(output)) {
  output = output.replace(/E sobre a PayJoy: quer que|A aprovação e as condições dependem da análise de crédito da PayJoy\\. Você faz|A entrada, as parcelas e o custo total dependem|Quer que eu envie o link|Se quiser, posso enviar o link/,
    (found, at, all) => (at === 0 || all[at - 1] === '|' ? '' : '||') + quinzenalFix554 + '||' + found);
  if (output.includes('|||Via Boleto:')) {
    output = 'Estas são as formas de pagamento e parcelamento 👇[[BR]][[BR]]' + output
      .replace('|||Via Boleto:', '[[BR]][[BR]]Via Boleto:')
      .replace('Quer que eu envie o link', '||Quer que eu envie o link');
  }
}
`;

function once(code, before, after, label) {
  const count = code.split(before).length - 1;
  if (count !== 1) throw new Error(`${label}: âncora encontrada ${count} vezes`);
  return code.replace(before, () => after);
}

function patchPagamento(code) {
  if (code.includes(MARK)) return code;
  return once(code, ANCHOR, ADDITION + ANCHOR, 'frequência quinzenal');
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((item) => item.name === NODE_PAGAMENTO);
  if (!node?.parameters?.jsCode) throw new Error(`Code node ausente: ${NODE_PAGAMENTO}`);
  node.parameters.jsCode = patchPagamento(node.parameters.jsCode);
  return next;
}

module.exports = { MARK, NODES, patchWorkflow, patchPagamento };
