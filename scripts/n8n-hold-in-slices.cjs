'use strict';

// hold-in-slices-v1 (03/12/2026), corrige o finish-then-answer-v1. O nó Code roda no task runner com limite de 60 s por tarefa; a espera
// de até 200 s dentro do "Controle Bot - Aplicar mensagem atual" estourou ("Task execution timed out after 60 seconds") em 79220, 79221,
// 79222, 79223 e 79229 → a resposta da execução nova não saiu (ex.: "Tem iPhone 11", 07:44).
// Regras:
// 1) A espera vira 2 fatias de no máximo 40 s, em 2 nós Code seguidos do caminho de envio: "Aplicar mensagem atual" (1ª fatia) e
//    "Controle Bot - Restaurar Saida" (2ª fatia, recebe o que sobrou em holdLeftMsV1). Total máximo 80 s; depois disso responde mesmo
//    que o outro envio não tenha acabado (melhor responder do que deixar o cliente sem resposta).
// 2) Só espera se algo desta execução vai sair. A saudação repetida na 1ª peça não é descartada (descartar a 1ª peça para o laço de
//    envio e a resposta inteira some: 79229 "Tem iPhone 11").
// 3) "Não precisa", "pode parar", "já comprei/achei" também param o envio de catálogo em andamento (caso de 03/12 06:43: a cliente
//    disse "Ah sim, não precisa, obrigada!" e a lista continuou saindo).
const MARK = 'hold-in-slices-v1';
const APPLY = 'Controle Bot - Aplicar mensagem atual';
const RESTORE = 'Controle Bot - Restaurar Saida';
const NODES = [APPLY, RESTORE];
const SLICE_MS = 40000;

const A_OLD_END = "if (holdMsV1 > 0) return new Promise((resolve) => setTimeout(() => resolve(resultV1), holdMsV1));\nreturn resultV1;\n";
const A_NEW_END = `// ${MARK}: cada nó Code tem 60 s no task runner → no máximo ${SLICE_MS / 1000} s aqui; o resto vai para o "${RESTORE}".
const holdTotalV1 = resultV1.length ? holdMsV1 : 0; // nada para enviar → não espera
const holdSliceV1 = Math.min(${SLICE_MS}, Math.max(0, holdTotalV1));
const holdLeftV1 = Math.min(${SLICE_MS}, Math.max(0, holdTotalV1 - holdSliceV1));
const resultSlicedV1 = holdLeftV1 > 0 ? resultV1.map((item) => ({ json: { ...item.json, holdLeftMsV1: holdLeftV1 } })) : resultV1;
if (holdSliceV1 > 0) return new Promise((resolve) => setTimeout(() => resolve(resultSlicedV1), holdSliceV1));
return resultSlicedV1;
`;
const A_OLD_CAP = 'return left > 0 ? Math.min(200000, Math.max(0, left * 14000 + 4000 - age)) : 0;';
const A_NEW_CAP = `return left > 0 ? Math.min(${2 * SLICE_MS}, Math.max(0, left * 14000 + 4000 - age)) : 0; // ${MARK}: 2 fatias`;
const A_OLD_FINISH = '    if (catalogItemV1 && !cancelsV344) return true;';
const A_NEW_FINISH = `    // ${MARK}: "não precisa", "pode parar", "já comprei/achei" também param o catálogo em andamento.
    const stopsCatalogV1 = /\\bnao precisa\\b(?!\\s+(?:de|da|do|ter|pagar|dar)\\b)|\\bpode parar\\b|\\bja (?:comprei|achei|vi tudo)\\b/.test(latestTextV344);
    if (catalogItemV1 && !cancelsV344 && !stopsCatalogV1) return true;
    if (catalogItemV1 && stopsCatalogV1) return false;`;

const A_OLD_OWN = "    if (/\\b(?:cancela|cancelar|desista|desisti|esquece|nao quero|pare|parar)\\b/.test(ownText)) return 0;";
const A_NEW_OWN = A_OLD_OWN + `
    if (/\\bnao precisa\\b(?!\\s+(?:de|da|do|ter|pagar|dar)\\b)|\\bpode parar\\b|\\bja (?:comprei|achei|vi tudo)\\b/.test(ownText)) return 0; // ${MARK}: a outra para`;

const A_OLD_DEDUPE = '    if (burstAlreadyDeliveredV1(originalV344, rowsV344)) return false; // burst-dedupe-v1';
const A_NEW_DEDUPE = `    // ${MARK}: a saudação repetida na 1ª peça não pode derrubar a resposta inteira (sem a 1ª peça o laço de envio para; 79229).
    const greetingFirstV1 = (Number(originalV344.messageIndex) || 0) === 1 && (Number(originalV344.totalMessages) || 0) > 1
      && /^(?:bom dia|boa tarde|boa noite|ola|oi)\\b[^\\n]{0,45}$/i.test(String(originalV344.message || '').trim());
    if (!greetingFirstV1 && burstAlreadyDeliveredV1(originalV344, rowsV344)) return false; // burst-dedupe-v1`;

const R_OLD = "return $('Loop - Enviar mensagens em ordem').all()\n  .map((item) => ({ json: item.json }));";
const R_NEW = `// ${MARK}: 2ª fatia da espera (o "${APPLY}" deixa em holdLeftMsV1 o que faltou esperar).
const itemsV1 = $('Loop - Enviar mensagens em ordem').all()
  .map((item) => ({ json: item.json }));
let holdLeftV1 = 0;
try { holdLeftV1 = Number($('${APPLY}').first().json.holdLeftMsV1) || 0; } catch (_) {}
holdLeftV1 = Math.min(${SLICE_MS}, Math.max(0, holdLeftV1));
if (holdLeftV1 > 0) return new Promise((resolve) => setTimeout(() => resolve(itemsV1), holdLeftV1));
return itemsV1;`;

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchApply(code) {
  if (code.includes(MARK)) return code;
  if (!code.includes('finish-then-answer-v1')) throw new Error(`${MARK}: precisa do finish-then-answer-v1 antes`);
  let next = once(code, A_OLD_END, A_NEW_END, 'fim com espera');
  next = once(next, A_OLD_CAP, A_NEW_CAP, 'limite da espera');
  next = once(next, A_OLD_FINISH, A_NEW_FINISH, 'fim do catálogo');
  next = once(next, A_OLD_OWN, A_NEW_OWN, 'cancelamento na espera');
  next = once(next, A_OLD_DEDUPE, A_NEW_DEDUPE, 'saudação repetida');
  new Function('$', '$json', '$input', '$getWorkflowStaticData', next);
  return next;
}

function patchRestore(code) {
  if (code.includes(MARK)) return code;
  const next = once(code, R_OLD, R_NEW, 'Restaurar Saida');
  new Function('$', '$json', '$input', '$getWorkflowStaticData', next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const get = (name) => { const node = next.nodes.find((n) => n.name === name); if (!node) throw new Error(`${MARK}: nó ${name} não encontrado`); return node; };
  get(APPLY).parameters.jsCode = patchApply(get(APPLY).parameters.jsCode);
  get(RESTORE).parameters.jsCode = patchRestore(get(RESTORE).parameters.jsCode);
  return next;
}

module.exports = { MARK, NODES, APPLY, RESTORE, SLICE_MS, patchWorkflow };
