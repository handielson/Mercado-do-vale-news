'use strict';
// combos-auto-v1 + combos-foto-v1 (09/12/2026, dono: "um agente para criar combinações de vendas, como película + capa do mesmo modelo
// de celular"; "no Bling isso é uma composição"): rotas da Cora dos Combos (painel do CCE), chave do monitor.
//   GET /agent/monitor/combos/sugestoes · POST /agent/monitor/combos/criar · POST /agent/monitor/combos/foto · POST /agent/monitor/combos/foto-dono
// Uso: node deploy-vps-server-only.cjs --combos-auto-only   (ou --combos-auto-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'combos-auto-v1';
const ANCHOR = '// kits-auto-v2: kit aprovado pelo dono';
const NEEDS = ['async function getBlingProductDetailAuthHeaderVps', 'async function readBlingProxyResponse', 'const UPLOADS_DIR', 'botMonitorApiVps'];
const MODULES = ['services/comboAuto.cjs', 'services/pesoKit.cjs', 'services/blingMidia.cjs']; // bling-midia-v1
const BLOCO = `// ${MARK}: Cora dos Combos — película + capa do mesmo celular: sugestões, foto principal (montada ou do dono) e composição no Bling.
{ let sharpCombos = null; try { sharpCombos = require('sharp'); } catch { sharpCombos = null; }
  require('./services/comboAuto.cjs').createComboAuto({ pool, logger: console, sharp: sharpCombos, uploadsDir: UPLOADS_DIR, bling: {
    get: async (path) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };
      return readBlingProxyResponse(await fetch(\`https://api.bling.com.br/Api/v3/\${path}\`, { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })); },
    post: async (path, body) => { const auth = await getBlingProductDetailAuthHeaderVps({ headers: {} }); if (!auth) return { status: 401 };
      return readBlingProxyResponse(await fetch(\`https://api.bling.com.br/Api/v3/\${path}\`, { method: 'POST', headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) })); },
  } }).register(fastify, { authorize: (h) => botMonitorApiVps.authorize(h) }); }
`;

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do kits-auto-v2 (${n})`);
  for (const x of NEEDS) if (!next.includes(x)) throw Error(`${MARK}: falta ${x} no server.js`);
  return next.replace(ANCHOR, () => BLOCO + ANCHOR);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'combos-auto' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
