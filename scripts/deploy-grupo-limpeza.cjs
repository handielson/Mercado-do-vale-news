'use strict';
// grupo-limpeza-v1 (08/12/2026): pedido do dono — "podemos apagar as mensagens respondidas no grupo, para não encher".
// Proposta decidida = sai do grupo o aviso (+ divisor), o comando do dono e as respostas (Clara e servidor).
// Rota nova POST /agent/monitor/grupo/limpar (chave do monitor), chamada pelo painel do servidor de casa.
// Uso: node deploy-vps-server-only.cjs --grupo-limpeza-only   (ou --grupo-limpeza-check para só conferir)
// Só troca os módulos; o server.js NÃO muda (Clara e monitor já estão ligados por clara-comandos-v1 e divisor-separado-v1).
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'grupo-limpeza-v1';
const ANCHORS = ['clara-comandos-v1', "require('./services/botMonitorApi.cjs')", 'claraComandosVps.register(fastify);'];
const MODULES = [
  'services/grupoLimpeza.cjs', // registro das mensagens + apagar para todos (Evolution)
  'services/claraComandosServer.cjs', // guarda aviso/divisor/comando/resposta; rota /agent/monitor/grupo/limpar
  'services/claraComandos.cjs', // participante do comando do dono e número da proposta no registro
  'services/botMonitorApi.cjs', // id do divisor junto com o aviso
  'services/marketplaceSalesGroup.cjs', // sendWithDivisor: onDivisor + gancho de registro (grupo-fim-do-dia-v1)
  'services/stockAuditServer.cjs', // grupo-fim-do-dia-v1: Estela devolve o id do envio
  'services/emailGcodeRascunhos.cjs', // email-gcode-previa-v1: rascunho + prévia do e-mail do G-Code (usado pelo claraComandosServer)
];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  for (const a of ANCHORS) if (!next.includes(a)) throw Error(`${MARK}: falta ${a} no server.js`);
  return next; // nada a mudar no server.js
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'grupo-limpeza' });
}

module.exports = { patch, deploy, MARK, ANCHORS, MODULES };
