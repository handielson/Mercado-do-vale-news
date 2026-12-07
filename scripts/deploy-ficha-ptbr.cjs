'use strict';
// ficha-ptbr-v1 (07/12/2026, pedido do dono): a ficha técnica grava em português do Brasil.
// Origem do inglês: a IA de cadastro de modelo (/models/generate-json, pesquisa na web em sites globais) devolvia
// itens da caixa, carregamento etc. em inglês; o modelo era salvo assim (POST/PUT /models) e os produtos copiavam
// a ficha do modelo (POST /products/batch, PUT /products/:id). Agora:
//  1) a IA é instruída a responder os valores em pt-BR;
//  2) tudo que grava ficha (modelo e produto) passa pelo dicionário determinístico services/fichaPtBr.cjs.
// Uso: node deploy-vps-server-only.cjs --ficha-ptbr-only   (ou --ficha-ptbr-check)
// O server.js de produção é diferente do git: patch por âncora (contagem exata), backup e md5 pelo deploy padrão.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'ficha-ptbr-v1';

const ANCORA_REQUIRE = "const { normalizeProductSpecsRam } = require('./services/physicalRamCore.cjs');\n";
const ANCORA_MODELO = 'template_values: body.template_values || {},';
const ANCORA_PRODUTO = 'jsonStr(normalizeProductSpecsRam(p.specs))';
const ANCORA_IA = "instructions: 'Voce gera somente JSON valido para cadastro de modelos no Mercado do Vale. Nao use markdown.',";

const NOVO_REQUIRE = ANCORA_REQUIRE + "const { traduzirFichaPtBr } = require('./services/fichaPtBr.cjs'); // " + MARK + ': ficha grava em pt-BR\n';
const NOVO_MODELO = 'template_values: traduzirFichaPtBr(body.template_values || {}),';
const NOVO_PRODUTO = 'jsonStr(traduzirFichaPtBr(normalizeProductSpecsRam(p.specs)))';
const NOVO_IA = "instructions: 'Voce gera somente JSON valido para cadastro de modelos no Mercado do Vale. Nao use markdown. "
  + MARK + ': valores de texto em portugues do Brasil (ex.: "Cabo USB Tipo-C", "Carregador", "Capa protetora", "Guia de inicio rapido", '
  + 'nunca "USB Type-C Cable", "Charger", "Protective Case", "Quick Start Guide"); mantenha termos tecnicos como NFC, Wi-Fi, Bluetooth, USB-C, AMOLED, Hz, mAh, MP, 5G.\',';

const ANCORAS = [
  ['require do dicionário', ANCORA_REQUIRE, NOVO_REQUIRE, 1],
  ['POST/PUT /models', ANCORA_MODELO, NOVO_MODELO, 2],
  ['POST /products/batch e PUT /products/:id', ANCORA_PRODUTO, NOVO_PRODUTO, 2],
  ['IA de cadastro de modelo', ANCORA_IA, NOVO_IA, 1],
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
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'ficha-ptbr' });
}

module.exports = { patch, deploy, MODULES, MARK, ANCORAS };

