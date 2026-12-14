'use strict';
// pre-cadastro-v1 (13/12/2026): produto novo de nota de compra entra no Bling INATIVO ("aguardando conferência"), sem estoque e sem preço.
//   POST /agent/monitor/produtos/pre-cadastro {modo: validar|criar, origem, itens}
// Uso: node deploy-vps-server-only.cjs --pre-cadastro-only   (ou --pre-cadastro-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'pre-cadastro-v2'; // v2: cliente do Bling com PUT (modo 'foto')
const MARK_V1 = '// pre-cadastro-v1:';
const FIM = '}).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });\n';
const ANCHOR = '// kits-auto-v2: kit aprovado pelo dono';
const NEEDS = ['async function getBlingProductDetailAuthHeaderVps', 'async function readBlingProxyResponse', 'botMonitorApiVps'];
const MODULES = ['services/preCadastroBling.cjs', 'services/blingMidia.cjs']; // bling-midia-v1
const BLOCO = `// ${MARK}: produto novo de nota de compra → Bling inativo, sem estoque (aguardando conferência).
require('./services/preCadastroBling.cjs').createPreCadastro({ pool, logger: console, bling: {
  get: async (path) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };
    return readBlingProxyResponse(await fetch(\`https://api.bling.com.br/Api/v3/\${path}\`, { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })); },
  post: async (path, body) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };
    return readBlingProxyResponse(await fetch(\`https://api.bling.com.br/Api/v3/\${path}\`, { method: 'POST', headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) })); },
  put: async (path, body) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };
    return readBlingProxyResponse(await fetch(\`https://api.bling.com.br/Api/v3/\${path}\`, { method: 'PUT', headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) })); },
} }).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const i = next.indexOf(MARK_V1);
  if (i >= 0) { // troca o bloco v1 (sem PUT) pelo v2
    const j = next.indexOf(FIM, i); if (j < 0) throw Error(`${MARK}: fim do bloco v1 não achado`);
    return next.slice(0, i) + BLOCO + next.slice(j + FIM.length);
  }
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do kits-auto-v2 (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'pre-cadastro' }); }
module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
