'use strict';
// vitrine-leve-v1 + bling-busca-429-v1 (17/12/2026, dono: "faça a melhoria").
// - services/productReadPrivacy.cjs: lista da loja com ?vitrine=1 sai sem catalog_description (dobrava o tamanho, ≈4 MB).
// - server.js (rota /api/bling resource=products): limite de pedidos do Bling (429) responde 429 com Retry-After,
//   em vez de cair na busca solta e devolver 500 (LEY-1564 parou na Entrada por isso).
// Uso: node deploy-vps-server-only.cjs --vitrine-leve-only   (ou --vitrine-leve-check)
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'bling-busca-429-v1';
const ANCHOR = '      const nameData = byName.ok ? (nameBody.json || { data: [] }) : { data: [] };';
const BLOCK = `      // ${MARK} (17/12/2026, LEY-1564): o Bling pediu para esperar → 429 com Retry-After (a tela espera e tenta), não 500
      if (byName.status === 429 || bySku.status === 429) {
        reply.header('Retry-After', byName.headers.get('retry-after') || bySku.headers.get('retry-after') || '2');
        return reply.code(429).send({ error: 'bling_rate_limited', message: 'O Bling pediu para esperar. Tente de novo em alguns segundos.' });
      }
`;
const MODULES = ['services/productReadPrivacy.cjs'];

/** server.js tem a âncora 1x; vps_server.js/.cjs podem não ter (ficam como estão). */
function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  const n = s.split(ANCHOR).length - 1;
  if (n === 0) return s;
  if (n !== 1) throw Error(`${MARK}: âncora ${n}x`);
  return s.replace(ANCHOR, () => `${BLOCK}${ANCHOR}`);
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'vitrine-leve' });
}

module.exports = { patch, deploy, MARK, ANCHOR, MODULES };
