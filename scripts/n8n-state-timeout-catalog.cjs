'use strict';

// state-timeout-catalog-v1 (19/12/2026), cliente +55 87 9186-4929 (Aldair, 19/12 16:08): "Quero receber a lista de celulares atualizada".
// O robô montou a lista inteira (listar_catalogo), mas a gravação do estado da conversa na API ("Estado Conversa - Persistir")
// demorou mais de 30 s e deu timeout. Sem resposta da API, "Estado Conversa - Restaurar" devolve nada ("nenhuma resposta pode
// descrever um estado que a API recusou") — e o cliente ficou sem nada.
// Timeout não é recusa. Agora: se a API não respondeu (erro de transporte, sem "control"/"conversationStateWrite") e a resposta é só a
// lista de celulares (sem pedido, PayJoy ou atendimento humano), a lista sai assim mesmo. O envio continua passando pela checagem de
// mensagem atual. Recusa de verdade da API (applied:false) segue como antes. Vale para WhatsApp e Facebook/Instagram (mesmo nó).
const MARK = 'state-timeout-catalog-v1';
const NODE = 'Estado Conversa - Restaurar';
const NODES = [NODE];

const OLD = `if (!control || !write || typeof write.applied !== 'boolean') {
  restorePersistedStateV1();
  return [];
}`;
const NEW = `if (!control || !write || typeof write.applied !== 'boolean') {
  restorePersistedStateV1();
  // ${MARK}: a API não respondeu (timeout/erro de rede) — não é recusa. Lista de celulares pura sai assim mesmo.
  const transportErrorV1 = Boolean(persisted.error) && !control && !write;
  const catalogOnlyV1 = (String(prepared.conversationAction || '') === 'listar_catalogo' || Boolean(prepared.deterministicCatalogOutput))
    && String(prepared.output || '').trim() && !prepared.orderDraft && !prepared.payjoyCalculation && !prepared.salesOrderNeedsHandoff
    && !prepared.productSpecialistHandoffRequested && !prepared.humanHandoffPaused
    && !(prepared.n8nBotControl || {}).blocked && !(prepared.n8nBotControl || {}).human_handoff_active;
  if (transportErrorV1 && catalogOnlyV1) return [{ json: { ...prepared, conversationStateRebase: false, catalogDeliveredWithoutStateV1: true } }];
  return [];
}`;

function patchCode(code) {
  if (code.includes(MARK)) return code;
  const n = code.split(OLD).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho encontrado ${n} vezes`);
  const next = code.replace(OLD, () => NEW);
  new Function('$json', '$', '$getWorkflowStaticData', '$runIndex', next); // sintaxe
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
