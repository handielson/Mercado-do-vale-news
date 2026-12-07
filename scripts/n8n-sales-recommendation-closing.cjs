'use strict';

// sales-recommendation-closing-v1 (07/12/2026, pedido do dono; proposta #209).
// O card do "mais completo" (sales-recommendation-top-v1 + sales-recommendation-specs-v1) fecha, depois das mídias, com o texto
// que o dono aprovou na #209 quando há mais de 1 cor:
//   Qual cor você prefere?
//   Eu separo o seu 😊
// (antes: "Gostou? 😊 / Me diz a cor que você prefere e eu separo o seu.").
// Com 1 cor só continua o passo de confirmação de hoje ("Posso separar o seu? … SIM", selectedItemSaleCallV1).
// Só este card: o fechamento do "Sim" à oferta (offer-accept-card-v1) e a pergunta do foco externo (sales-external-focus-v1)
// são textos separados e ficam como estão.
const MARK = 'sales-recommendation-closing-v1';
const CTX = 'Vendas - Contexto Produtos';
const NODES = [CTX];
const OLD = "    let recClosingV1 = 'Gostou? 😊[[BR]]' + (recColorsV1.length > 1 ? 'Me diz a cor que você prefere e eu separo o seu.' : 'Posso separar o seu?');";
const NEW = "    // " + MARK + ": fechamento aprovado pelo dono na #209 (2+ cores); 1 cor segue para a confirmação abaixo.\n"
  + "    let recClosingV1 = recColorsV1.length > 1 ? 'Qual cor você prefere?[[BR]]Eu separo o seu 😊' : 'Gostou? 😊[[BR]]Posso separar o seu?';";

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === CTX);
  if (!node?.parameters?.jsCode) throw new Error(MARK + ': nó ausente ' + CTX);
  const code = node.parameters.jsCode;
  if (code.includes(MARK)) return next;
  if (code.split(OLD).length !== 2) throw new Error(MARK + ': âncora do fechamento não encontrada (ou repetida)');
  node.parameters.jsCode = code.replace(OLD, () => NEW);
  return next;
}
module.exports = { MARK, NODES, patchWorkflow };
