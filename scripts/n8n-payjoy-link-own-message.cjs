'use strict';

// payjoy-link-own-message-v1 (04/12/2026, pedido do dono 17:39, caso 87 8809-7315): o link da PayJoy sai numa mensagem SÓ dele,
// inteiro, logo depois do "Claro! 😊 / Você faz a análise ... pelo link abaixo: 👇" (fica fácil de tocar/copiar).
// Antes o link ia na mesma mensagem do texto ("||" = quebra de linha); agora vai depois de "|||" (= nova mensagem), nos 3 caminhos de
// "Pagamento - Politica" (pedido do link, aceite depois da lista, resposta do cartão).
const MARK = 'payjoy-link-own-message-v1';
const PAGAMENTO = 'Pagamento - Politica';
const NODES = [PAGAMENTO];
const OLD = "pelo link abaixo: 👇||' + officialLink + '|||";
const NEW = "pelo link abaixo: 👇|||' + officialLink + '|||";

function patchPagamento(code) {
  if (code.includes(MARK)) return code;
  const n = code.split(OLD).length - 1;
  if (n !== 3) throw new Error(`${MARK}: texto do link encontrado ${n} vezes (esperado 3)`);
  if (/officialLink \+ '(?!\|\|\|)/.test(code.split(OLD).join(NEW))) throw new Error(`${MARK}: sobrou link sem mensagem própria`);
  const next = '// ' + MARK + ': o link da PayJoy vai numa mensagem só dele.\n' + code.split(OLD).join(NEW);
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
module.exports = { MARK, NODES, PAGAMENTO, OLD, NEW, patchWorkflow };
