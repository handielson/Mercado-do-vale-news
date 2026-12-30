'use strict';
// regex-limpa-v1 (30/12/2026): o código dos nós é gerado por texto; barra não dobrada vira outro caractere sem erro nenhum:
// \b → backspace, \d → "d", \s → "s". A regra fica no ar e nunca funciona. Todo deploy do bot passa por aqui (casSql).
const assert = require('node:assert/strict');
const LITERAL = /\/(?![*/\s])((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n])+)\/[gimsuy]*(?=[.,;)\s\]])/g;

function acharRegexQuebrada(workflow) {
  const achados = [];
  const visita = (valor, onde) => {
    if (typeof valor === 'string') {
      valor.split('\n').forEach((linha, i) => {
        const trecho = JSON.stringify(linha.trim()).slice(0, 140);
        if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(linha)) achados.push(`${onde}:${i + 1} caractere de controle ${trecho}`);
        for (const [, corpo] of linha.matchAll(LITERAL)) {
          const semEscape = corpo.replace(/\\./g, '\u0001'); // tira o que está escapado certo
          // (d{2,4})  s*gb  e regex inteira /s+/, /d+/, /D/: é classe que perdeu a barra
          if (/(?:^|[(|\u0001])[dsw]\{\d/.test(semEscape) || /[)\u0001][sw]\*/.test(semEscape) || /^\^?(?:[sdwSDW][+*]|[SDW])\$?$/.test(semEscape))
            achados.push(`${onde}:${i + 1} barra perdida ${trecho}`);
        }
      });
    } else if (valor && typeof valor === 'object') for (const k of Object.keys(valor)) visita(valor[k], onde + '.' + k);
  };
  for (const node of workflow.nodes) visita(node.parameters, node.name);
  return achados;
}
function assertRegexLimpa(workflow) {
  const achados = acharRegexQuebrada(workflow);
  assert.equal(achados.length, 0, 'Regex quebrada em nó do robô (dobre a barra no script que gera o código):\n- ' + achados.join('\n- '));
}
module.exports = { acharRegexQuebrada, assertRegexLimpa };
