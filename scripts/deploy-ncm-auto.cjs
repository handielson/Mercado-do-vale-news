'use strict';
// ncm-auto-v1 (09/12/2026, dono: "ajuste pela api todos que forem aparecendo"): acerta o NCM de película/capa fora do tipo no Bling e no MdV.
//   POST /agent/monitor/ncm/ajustar {modo: simular|aplicar, limite} · GET /agent/monitor/ncm/ajustes
// Uso: node deploy-vps-server-only.cjs --ncm-auto-only   (ou --ncm-auto-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'ncm-auto-v1';
const ANCHOR = '// kits-auto-v2: kit aprovado pelo dono';
const NEEDS = ['async function getBlingProductDetailAuthHeaderVps', 'async function readBlingProxyResponse', 'botMonitorApiVps'];
const MODULES = ['services/ncmAuto.cjs', 'services/comboAuto.cjs', 'services/blingMidia.cjs']; // bling-midia-v1
const BLOCO = `// ${MARK}: NCM de película/capa fora do tipo → corrigido no Bling (GET + PUT só da tributação) e no MdV; chamado pela Cora.
require('./services/ncmAuto.cjs').createNcmAuto({ pool, logger: console, bling: {
  get: async (path) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };
    return readBlingProxyResponse(await fetch(\`https://api.bling.com.br/Api/v3/\${path}\`, { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })); },
  put: async (path, body) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };
    return readBlingProxyResponse(await fetch(\`https://api.bling.com.br/Api/v3/\${path}\`, { method: 'PUT', headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) })); },
} }).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) });
`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do kits-auto-v2 (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'ncm-auto' }); }
module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
