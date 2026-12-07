'use strict';

// agent-commands-v4 (07/12/2026, pedido do dono): o nó "Controle Bot - Comando Admin" também deixa passar
// "agentes manutencao n8n 10 deploy" e "agentes manutencao fim n8n" (com ou sem acento): aviso de manutenção ao
// Doutor Davi (painel do servidor 1.41.1). Em cima da agent-commands-v3; a API (bot-monitor-manutencao-v1) interpreta.
// Só passa daqui para a API; quem confere se o número é de admin é a API (n8n_bot_admin_numbers), igual às outras ações.
const MARK = 'agent-commands-v4';
const NODE = 'Controle Bot - Comando Admin';
const NODES = [NODE];
const OLD = "const agentMatchV1 = agentTextV2.match(/^agentes?(?:\\s+(?:status|pausar|reativar|rodar|aprovar|recusar|reprovar|ajustar|ajuda)(?:\\s+[\\s\\S]{1,600})?)?\\s*$/i)\n";
const NEW = `// ${MARK}: "agentes manutencao n8n 10 deploy" / "agentes manutencao fim n8n" (aviso de manutenção ao Doutor Davi).\n`
  + "const agentMatchV1 = agentTextV2.match(/^agentes?(?:\\s+(?:status|pausar|reativar|rodar|aprovar|recusar|reprovar|ajustar|manuten[cç][aã]o|ajuda)(?:\\s+[\\s\\S]{1,600})?)?\\s*$/i)\n";

function patchComando(code) {
  if (code.includes(MARK)) return code;
  if (code.split(OLD).length !== 2) throw new Error(`${MARK}: expressão da agent-commands-v3 não encontrada (publique a v3 antes)`);
  return code.replace(OLD, () => NEW);
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((item) => item.name === NODE);
  node.parameters.jsCode = patchComando(node.parameters.jsCode);
  return next;
}

module.exports = { MARK, NODE, NODES, patchWorkflow, patchComando };
