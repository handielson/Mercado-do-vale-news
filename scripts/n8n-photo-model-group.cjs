'use strict';

// photo-model-group-v1 (16/12/2026, dono: "+55 87 9666-9296 nesse fluxo do n8n o bot se perdeu e não enviou as fotos, vamos enviar as fotos
// e corrigir"; execução 81218): o cliente pediu foto do "Redmi 17" e respondeu "Ambas" (4G e 5G). A lista tinha 5 versões (Redmi 17 4G
// 4/128, 4/256, 6/256 e Redmi 17 5G 4/128, 4/256) e a trava "até 3 modelos por vez" contava VERSÕES, não modelos: o robô repetiu a
// pergunta 3 vezes e não mandou nenhuma foto.
// Correção: a trava conta modelos (nome sem memória). Versões do mesmo modelo contam como um (como o photo-video-once-v1 já faz).
const MARK = 'photo-model-group-v1';
const NODE = 'Vendas - Verificar Pos Lista';
const NODES = [NODE];
const BEFORE = '    if (requestedOptionsV343.length > 3) {\n      return [{ json: { ...source, salesPostListHandled: true, salesPostListStep: activeState.step,\n        output: withGreeting(\'Posso enviar fotos e a ficha técnica de até 3 modelos por vez.';
const AFTER = '    if (new Set(requestedOptionsV343.map((item) => normalize(item.name))).size > 3) { // ' + MARK + ': conta modelos, não versões\n      return [{ json: { ...source, salesPostListHandled: true, salesPostListStep: activeState.step,\n        output: withGreeting(\'Posso enviar fotos e a ficha técnica de até 3 modelos por vez.';

function patchCode(code) {
  if (code.includes(MARK)) return code;
  const n = code.split(BEFORE).length - 1;
  if (n !== 1) throw new Error(`${MARK}: âncora encontrada ${n} vezes`);
  return code.replace(BEFORE, () => AFTER);
}
function patchWorkflow(workflow) {
  const wf = JSON.parse(JSON.stringify(workflow));
  const node = wf.nodes.find((x) => x.name === NODE);
  if (!node) throw new Error(`${MARK}: falta o nó ${NODE}`);
  node.parameters.jsCode = patchCode(node.parameters.jsCode);
  return wf;
}
module.exports = { MARK, NODE, NODES, patchCode, patchWorkflow };
