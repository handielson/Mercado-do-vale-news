'use strict';
// nao-postar-pilhas-v1, fila-botoes-v1 e proposta-no-admin-v1 (25/12/2026). Uso: node deploy-vps-server-only.cjs --nao-postar-pilhas-check   (e depois --nao-postar-pilhas-only)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MODULES = ['services/naoPostar.cjs', 'services/agentMercadoLivreDraft.cjs', 'services/agentMercadoLivrePublish.cjs', 'services/agentShopeeDraft.cjs',
  'services/agentTikTokDraft.cjs', 'services/kitAutoServer.cjs', 'services/kitBlingCreate.cjs', 'services/entradaConferenciaServer.cjs', 'services/adminNotifications.cjs'];
const deploy = (ctx) => openAiFinance.deploy({ ...ctx, patchSource: (s) => s, moduleFiles: MODULES, backupSlug: 'nao-postar-pilhas' });
module.exports = { deploy, MODULES };
