'use strict';
// ficha-ptbr-descricao-v1 (07/12/2026, decisão do dono): a descrição longa grava "Tipo-C" no lugar de "Type-C"
// (só esse termo; services/fichaPtBr.cjs traduzirDescricaoPtBr). Vale para produto (todas as gravações que passam por
// sanitizeDescription(p.description)) e para modelo (POST/PUT /models). Fica por cima do ficha-ptbr-v1.
// Uso: node deploy-vps-server-only.cjs --ficha-ptbr-descricao-only   (ou --ficha-ptbr-descricao-check)
// O server.js de produção é diferente do git: patch por âncora (contagem exata), backup e md5 pelo deploy padrão.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'ficha-ptbr-descricao-v1';

const ANCORAS = [
  ['require do dicionário (ficha-ptbr-v1)',
    "const { traduzirFichaPtBr } = require('./services/fichaPtBr.cjs'); // ficha-ptbr-v1: ficha grava em pt-BR\n",
    "const { traduzirFichaPtBr, traduzirDescricaoPtBr } = require('./services/fichaPtBr.cjs'); // ficha-ptbr-v1: ficha grava em pt-BR; " + MARK + ': descrição grava Tipo-C\n', 1],
  ['descrição do produto', 'sanitizeDescription(p.description)', 'traduzirDescricaoPtBr(sanitizeDescription(p.description))', 4],
  ['descrição do modelo (POST/PUT /models)', 'description: body.description || null,', 'description: traduzirDescricaoPtBr(body.description || null),', 2],
];

function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  for (const [nome, ancora, , esperado] of ANCORAS) {
    const n = next.split(ancora).length - 1;
    if (n !== esperado) throw Error(`${MARK}: âncora ${nome} (${n}, esperado ${esperado})`);
  }
  for (const [, ancora, novo] of ANCORAS) next = next.split(ancora).join(novo);
  return next;
}

const MODULES = ['services/fichaPtBr.cjs'];

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'ficha-ptbr-descricao' });
}

module.exports = { patch, deploy, MODULES, MARK, ANCORAS };
