'use strict';

// payjoy-no-other-store-v1 (04/12/2026, pedido do dono 17:08): com o link novo da PayJoy a página não mostra mais a loja, então o
// texto do link perde a frase "Se a página mostrar outra loja, fale comigo antes de prosseguir." (3 lugares em "Pagamento - Politica":
// pedido do link, aceite depois da lista e resposta do cartão). O resto do texto fica igual:
// "Envie um print desse resultado ou me informe o valor aprovado e o percentual de entrada.
//  Com essas informações, calculo quanto você precisa ter de entrada sobre o valor aprovado pela PayJoy."
const MARK = 'payjoy-no-other-store-v1';
const PAGAMENTO = 'Pagamento - Politica';
const NODES = [PAGAMENTO];
const OLD = '||Se a página mostrar outra loja, fale comigo antes de prosseguir.';
const SPLIT_OLD = 'percentual de entrada. Com essas informações, calculo';
const SPLIT_NEW = 'percentual de entrada.||Com essas informações, calculo';

function patchPagamento(code) {
  if (code.includes(MARK)) return code;
  const n = code.split(OLD).length - 1;
  if (n !== 3) throw new Error(`${MARK}: frase da outra loja encontrada ${n} vezes (esperado 3)`);
  let next = code.split(OLD).join('');
  // uma ideia por linha: as duas frases do pedido do print em linhas separadas
  next = next.split(SPLIT_OLD).join(SPLIT_NEW);
  if (/outra loja/i.test(next)) throw new Error(`${MARK}: ainda sobrou "outra loja"`);
  next = '// ' + MARK + ': texto do link sem a frase de conferir a loja (o link novo da PayJoy não mostra a loja).\n' + next;
  new Function('$', '$json', '$input', '$getWorkflowStaticData', 'helpers', 'return (async () => {' + next + '\n})();');
  return next;
}
function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === PAGAMENTO);
  if (!node) throw new Error(`${MARK}: nó ${PAGAMENTO} não encontrado`);
  node.parameters.jsCode = patchPagamento(node.parameters.jsCode);
  return next;
}
module.exports = { MARK, NODES, PAGAMENTO, OLD, patchWorkflow };
