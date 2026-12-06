'use strict';

// agent-commands-v3 (06/12/2026): o nó "Controle Bot - Comando Admin" também deixa passar "agentes ajustar 183: <pedido>"
// (painel do servidor 1.33.0: o agente refaz a proposta com o pedido do dono), com o pedido inteiro (até 600).
// Em cima da agent-commands-v2 (formas curtas); a API (bot-monitor-ajustar-v1) interpreta e guarda o texto todo.
const MARK = 'agent-commands-v3';
const NODE = 'Controle Bot - Comando Admin';
const NODES = [NODE];
const OLD = "const agentMatchV1 = agentTextV2.match(/^agentes?(?:\\s+(?:status|pausar|reativar|rodar|aprovar|recusar|reprovar|ajuda)(?:\\s+[\\s\\S]{1,300})?)?\\s*$/i)\n";
const NEW = `// ${MARK}: "agentes ajustar 183: calcule a parcela de 6x" (pedido inteiro, até 600).\n`
  + "const agentMatchV1 = agentTextV2.match(/^agentes?(?:\\s+(?:status|pausar|reativar|rodar|aprovar|recusar|reprovar|ajustar|ajuda)(?:\\s+[\\s\\S]{1,600})?)?\\s*$/i)\n";

function patchComando(code) {
  if (code.includes(MARK)) return code;
  if (code.split(OLD).length !== 2) throw new Error(`${MARK}: expressão da agent-commands-v2 não encontrada (publique a v2 antes)`);
  return code.replace(OLD, () => NEW);
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((item) => item.name === NODE);
  node.parameters.jsCode = patchComando(node.parameters.jsCode);
  return next;
}

module.exports = { MARK, NODE, NODES, patchWorkflow, patchComando };
