'use strict';
// combos-familia-v1 (10/12/2026, dono: "faça nos kits e nos combos" / "cuidado para não dar anúncio duplicado"): o bling da Cora ganha PUT,
// para a cor nova do combo entrar como variação do produto pai da família (services/comboAuto.cjs juntarNaFamilia).
// Uso: node deploy-vps-server-only.cjs --combos-familia-only   (ou --combos-familia-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'combos-familia-v1';
const BLOCO_COMBOS = '// combos-auto-v1: Cora dos Combos';
const FIM = '\n  } }).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) }); }';
const PUT = `\n    put: async (path, body) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 }; // ${MARK}
      return readBlingProxyResponse(await fetch(\`https://api.bling.com.br/Api/v3/\${path}\`, { method: 'PUT', headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) })); },`;
const MODULES = ['services/comboAuto.cjs', 'services/pesoKit.cjs', 'services/agentShopeeDraft.cjs', 'services/blingMidia.cjs']; // bling-midia-v1

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const i = next.indexOf(BLOCO_COMBOS);
  if (i < 0 || next.indexOf(BLOCO_COMBOS, i + 1) >= 0) throw Error(`${MARK}: bloco da Cora não achado (ou repetido)`);
  const j = next.indexOf(FIM, i);
  if (j < 0 || j - i > 3000) throw Error(`${MARK}: fim do bloco da Cora não achado`);
  return next.slice(0, j) + PUT + next.slice(j);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'combos-familia' });
}

module.exports = { patch, deploy, MARK, MODULES };
