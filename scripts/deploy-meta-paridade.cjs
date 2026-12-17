'use strict';
// paridade-canais-v1 (17/12/2026, dono: "quero que fiquem iguais"): API do Meta com as mesmas regras do WhatsApp.
// - services/metaAttendanceReplies.cjs: áudio vai para a transcrição do n8n (mesmo texto quando não dá), rajada de 10 s,
//   lembrete de 10 min depois da lista de celulares (mesmo texto do WhatsApp), na saída do robô (o eco não pausa).
// - services/metaAttendanceMedia.cjs: baixa áudio (Instagram e Messenger, cdn.fbsbx.com) com conferência de assinatura.
// Publicar DEPOIS do n8n (scripts/deploy-n8n-paridade-canais.cjs --apply).
// Uso: node deploy-vps-server-only.cjs --meta-paridade-only   (ou --meta-paridade-check)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MODULES = ['services/metaAttendanceReplies.cjs', 'services/metaAttendanceMedia.cjs'];
const patch = source => source; // server.js não muda

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'meta-paridade' });
}

module.exports = { deploy, MODULES };
