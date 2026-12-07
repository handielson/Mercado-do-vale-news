'use strict';

// model-waiting-stock-v1 (prompt do "Especialista - Vendas"): quando o modelo pedido não está na lista que o cliente
// já recebeu (status requested_model_not_confirmed_after_catalog), o dono pediu a frase:
// "Esse modelo acabou e estamos esperando chegar, <nome>. Se quiser, me diga o que é mais importante para você —
//  como preço, câmera ou armazenamento — e te indico uma opção entre os modelos da lista."
// (antes: "Não encontrei iPhone confirmado na lista que você recebeu…"). Só muda essa linha do prompt.
const MARK = 'model-waiting-stock-v1';
const NODE = 'Especialista - Vendas';
const OLD = '- requested_model_not_confirmed_after_catalog: o modelo exato nao foi confirmado e a cliente ja recebeu a lista atual nesta conversa. Explique isso com naturalidade, sem reenviar a lista, sem dizer que ela aparecera em seguida e sem prometer estoque. Convide a cliente a dizer uma preferencia para eu indicar uma opcao da lista que ela ja recebeu.';
const NEW = `- requested_model_not_confirmed_after_catalog (${MARK}): o modelo pedido nao esta na lista atual e a cliente ja recebeu essa lista nesta conversa. Responda numa mensagem so, sem reenviar a lista e sem dizer que ela aparecera em seguida, seguindo este modelo (troque o nome pelo primeiro nome da cliente; sem nome, comece direto): "Esse modelo acabou e estamos esperando chegar, Nome 😕 Se quiser, me diga o que é mais importante para você — como preço 💰, câmera 📸 ou armazenamento 💾 — e te indico uma opção entre os modelos da lista 😊" Use esses emojis para deixar a conversa leve. Nao invente data de chegada nem prometa reserva.`;

// v2 (22/11 17h38): o dono pediu emoji para quebrar a formalidade.
const V1_QUOTE = '"Esse modelo acabou e estamos esperando chegar, Nome. Se quiser, me diga o que é mais importante para você — como preço, câmera ou armazenamento — e te indico uma opção entre os modelos da lista."';
const V2_QUOTE = '"Esse modelo acabou e estamos esperando chegar, Nome 😕 Se quiser, me diga o que é mais importante para você — como preço 💰, câmera 📸 ou armazenamento 💾 — e te indico uma opção entre os modelos da lista 😊" Use esses emojis para deixar a conversa leve.';
// v3 (07/12/2026, sold-out-list-no-restock-v1), pedido do dono:
// 1) "coloque em formato de lista e coloque quebra de linha quando precisar" (uma ideia por linha, lista com emoji);
// 2) "esperando chegar" sai: o robô só fala em reposição com dado real de reposição, e o n8n não tem nenhum
//    (a fila de compras purchase_queue_items do MdV não tem previsão de chegada e o workflow não a consulta).
//    Origem: propostas #120, #167, #188 e #201 da Quitéria (robô prometia reposição sem base).
const NO_RESTOCK_MARK = 'sold-out-list-no-restock-v1';
const V3_TEMPLATE = 'Esse modelo está esgotado no momento, Nome 😕[[BR]][[BR]]Se quiser, me diga o que é mais importante para você:[[BR]]💰 Preço[[BR]]📸 Câmera[[BR]]💾 Armazenamento[[BR]][[BR]]Aí eu te indico uma opção entre os modelos da lista 😊';
const V2_LINE_TAIL = `seguindo este modelo (troque o nome pelo primeiro nome da cliente; sem nome, comece direto): ${V2_QUOTE} Nao invente data de chegada nem prometa reserva.`;
const V3_LINE_TAIL = `seguindo exatamente este modelo, com as quebras [[BR]] onde estao (${NO_RESTOCK_MARK}; troque o nome pelo primeiro nome da cliente; sem nome, comece direto, sem a virgula e o nome): "${V3_TEMPLATE}" Uma ideia por linha; as 3 opcoes ficam uma por linha com o emoji na frente. Nunca diga que o modelo vai chegar, que esta a caminho, em reposicao ou que estamos esperando chegar: o sistema nao tem dado de reposicao para o robo. Nao invente data de chegada nem prometa reserva.`;
const V3_QUOTE = `"${V3_TEMPLATE}"`;
// Regra geral do mesmo fluxo de esgotado no Agente Geral - Atendimento (só reforço, sem mudar quando ele responde).
const GENERAL_NODE = 'Agente Geral - Atendimento';
const GENERAL_OLD = 'Para produto sem estoque, responda de forma humana e pergunte se o cliente quer a lista de celulares disponíveis.';
const GENERAL_NEW = `${GENERAL_OLD} Nunca diga que o produto vai chegar, que está a caminho, em reposição ou que estamos esperando chegar: o robô não tem dado de reposição (${NO_RESTOCK_MARK}).`;
const NODES = [NODE, GENERAL_NODE];

function patchPrompt(text) {
  if (text.includes(V3_QUOTE)) return text;
  let next = text;
  if (!next.includes(MARK)) {
    if (next.split(OLD).length !== 2) throw new Error(`${MARK}: linha do prompt não encontrada`);
    next = next.replace(OLD, () => NEW);
  }
  if (next.includes(V1_QUOTE)) next = next.replace(V1_QUOTE, () => V2_QUOTE);
  if (next.split(V2_LINE_TAIL).length !== 2) throw new Error(`${NO_RESTOCK_MARK}: frase v2 não encontrada`);
  return next.replace(V2_LINE_TAIL, () => V3_LINE_TAIL);
}
function patchGeneralPrompt(text) {
  if (text.includes(NO_RESTOCK_MARK)) return text;
  if (text.split(GENERAL_OLD).length !== 2) throw new Error(`${NO_RESTOCK_MARK}: frase do Agente Geral não encontrada`);
  return text.replace(GENERAL_OLD, () => GENERAL_NEW);
}
function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === NODE);
  node.parameters.options.systemMessage = patchPrompt(node.parameters.options.systemMessage);
  const general = next.nodes.find((n) => n.name === GENERAL_NODE);
  general.parameters.options.systemMessage = patchGeneralPrompt(general.parameters.options.systemMessage);
  return next;
}
module.exports = { MARK, NO_RESTOCK_MARK, NODE, GENERAL_NODE, NODES, OLD, V2_QUOTE, V3_QUOTE, V3_TEMPLATE, patchWorkflow, patchPrompt, patchGeneralPrompt };
