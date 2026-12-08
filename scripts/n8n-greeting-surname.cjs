'use strict';

// greeting-surname-v1 (08/12/2026, pedido do dono: "ajuste o sobrenome"): no teste das 10:07 o robô mandou
// "Bom dia, Handielson! Tudo bem? 😊" e, sozinho na mensagem seguinte, "Amorim! 😊".
// Causa: a IA abriu com "Olá, Handielson Amorim! 😊"; a saudação de cortesia (greeting-courtesy-v1, nó "Dividir mensagens")
// tira a saudação da IA para pôr a dela, mas a regra só reconhecia o PRIMEIRO nome e sobrava o sobrenome.
// Agora a regra também consome o resto do nome salvo (sobrenomes), em qualquer ordem e caixa.
const MARK = 'greeting-surname-v1';
const DIVIDIR = 'Dividir mensagens';
const NODES = [DIVIDIR];

const OLD = "+ (courtesyFirstNameV1 ? '(?:\\\\s*,?\\\\s*' + escapeGreetingRegex(courtesyFirstNameV1) + ')?' : '')";
const NEW = "+ (courtesyFirstNameV1 ? '(?:\\\\s*,?\\\\s*' + escapeGreetingRegex(courtesyFirstNameV1) + courtesyRestNameV1 + ')?' : '')";
const REST = `
// ${MARK}: sobrenomes do nome salvo também saem junto com a saudação da IA ("Olá, Handielson Amorim!" não deixa "Amorim!" sozinho)
const courtesyRestNameV1 = (() => {
  const words = String(savedName || '').trim().split(/\\s+/).slice(1).filter((w) => /^[A-Za-zÀ-ÿ'-]{2,20}$/.test(w)).slice(0, 4);
  return words.length ? '(?:\\\\s+(?:' + words.map(escapeGreetingRegex).join('|') + '))*' : '';
})();
const courtesyLineV1 =`;

function once(text, search, replacement, label) {
  const count = text.split(search).length - 1;
  if (count !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${count}x`);
  return text.replace(search, () => replacement);
}

function patchDividir(code) {
  if (String(code).includes(MARK)) return code;
  let next = once(code, OLD, NEW, 'regra da saudação com o primeiro nome');
  next = once(next, '\nconst courtesyLineV1 =', REST, 'linha de cortesia');
  return next;
}

function patchWorkflow(workflow) {
  const out = structuredClone(workflow);
  const node = out.nodes.find((n) => n.name === DIVIDIR);
  if (!node) throw new Error(`${MARK}: nó ${DIVIDIR} não existe`);
  node.parameters.jsCode = patchDividir(node.parameters.jsCode);
  return out;
}

module.exports = { MARK, NODES, OLD, NEW, patchWorkflow, patchDividir };
