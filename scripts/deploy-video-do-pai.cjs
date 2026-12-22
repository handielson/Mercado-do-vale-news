'use strict';
// video-do-pai-v1 (22/12/2026, dono: "BMG-07 porque não apareceu o video?"): a página da loja abre numa cor, e o vídeo do Canva
// fica no produto pai. A checagem /check-video de uma variação sem vídeo próprio devolve o vídeo do pai.
// Uso: node deploy-vps-server-only.cjs --video-do-pai-only   (ou --video-do-pai-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'video-do-pai-v1';
const ANTIGO = "      `SELECT video_url FROM products\n        WHERE (sku = ? OR UPPER(REPLACE(TRIM(sku), ' ', '')) = UPPER(REPLACE(?, ' ', '')))\n          AND video_url LIKE 'https://videos.mercadodovale.com.br/%'\n        LIMIT 1`,";
const NOVO = "      // " + MARK + ": variação sem vídeo próprio usa o do produto pai\n      `SELECT COALESCE(NULLIF(TRIM(v.video_url), ''), pai.video_url) AS video_url FROM products v\n        LEFT JOIN products pai ON pai.id = v.parent_id\n        WHERE (v.sku = ? OR UPPER(REPLACE(TRIM(v.sku), ' ', '')) = UPPER(REPLACE(?, ' ', '')))\n          AND COALESCE(NULLIF(TRIM(v.video_url), ''), pai.video_url) LIKE 'https://videos.mercadodovale.com.br/%'\n        LIMIT 1`,";
function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK) || !s.includes('async function findLinkedProductVideoUrl(')) return s; // cópias antigas não têm a função
  const n = s.split(ANTIGO).length - 1;
  if (n !== 1) throw Error(`${MARK}: consulta do vídeo ${n}x`);
  return s.replace(ANTIGO, () => NOVO);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: [], backupSlug: 'video-do-pai' }); }
module.exports = { patch, deploy, MARK };
