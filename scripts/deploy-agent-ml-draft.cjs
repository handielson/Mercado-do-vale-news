'use strict';
// agent-ml-draft-v1 (06/12/2026): aprovado pelo dono — rotas do monitor ML para a equipe de anúncios (Parte A, só rascunho):
// GET candidatos/base/referencia e POST categoria/custos/validar em /agent/monitor/ml/*, chave do monitor (x-agent-key).
// Nada publica no ML: só GET e /items/validate (tmp-tests/agent-ml-draft.test.cjs).
// Uso: node deploy-vps-server-only.cjs --agent-ml-draft-only   (ou --agent-ml-draft-check para só conferir)
// Só ACRESCENTA duas linhas logo depois do registro das rotas do monitor do robô (a mesma âncora do sales-today);
// nenhuma rota existente muda. Os serviços do ML que ele usa (mercadoLivrePublication.cjs, mercadoLivreServer.cjs) não mudam.
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'agent-ml-draft-v1';
const ANCHOR = "const botMonitorApiVps = require('./services/botMonitorApi.cjs').registerBotMonitorRoutes(fastify, { pool });";
// agent-ml-mural-v1 (07/12): o mural do ML é registrado pelo módulo da equipe; o deploy leva os dois.
// agent-ml-descricao-v1 (07/12): a Débora da Descrição também é registrada pelo módulo da equipe.
// agent-ml-video-v1 (07/12): o vídeo do produto (base e descrição) vem do módulo de vídeo, que vai junto.
// agent-ml-certificacao-v1 (09/12): o módulo de certificação e avisos de anúncio vai junto.
// kit-um-produto-v1 (08/12): o mercadoLivrePublication.cjs vai junto (regra do kit de um produto e o estoque dele).
const MODULES = ['services/agentMercadoLivreDraft.cjs', 'services/agentMercadoLivreMural.cjs', 'services/agentMercadoLivreDescricao.cjs', 'services/agentMercadoLivreVideo.cjs', 'services/agentMercadoLivrePublish.cjs', 'services/mercadoLivrePublication.cjs', 'services/agentMercadoLivreCertificacao.cjs', 'services/agentMarcaProibida.cjs', 'services/agentMercadoLivreFlex.cjs'];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`agent ml draft anchor drift (${n})`);
  return next.replace(ANCHOR, () => `${ANCHOR}
// ${MARK}: rotas do monitor ML da equipe de anúncios (candidatos, base, categoria, referência, custos, validate), sem publicar e sem dado de cliente.
require('./services/agentMercadoLivreDraft.cjs').registerAgentMlDraftRoutes(fastify, { pool, authorize: botMonitorApiVps.authorize });`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'agent-ml-draft' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
