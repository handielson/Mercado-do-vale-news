'use strict';
// origem-bancada-v1 (22/12/2026, dono: "origem Bancada"): o histórico de estoque diz Bancada quando a movimentação sai da TV Box.
// Movimentações antigas da Bancada (created_by android + motivo "Distribuição pela Bancada") também aparecem certas.
// Uso: node deploy-vps-server-only.cjs --origem-bancada-only   (ou --origem-bancada-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'origem-bancada-v1';
const ANTIGO = "source_device: /android|mobile|celular/i.test(String(row.created_by || '')) ? 'mobile' : 'computer',";
const NOVO = "source_device: /bancada/i.test(`${row.created_by || ''} ${row.created_by === 'android' ? row.reason || '' : ''}`) ? 'bench' : /android|mobile|celular/i.test(String(row.created_by || '')) ? 'mobile' : 'computer', // origem-bancada-v1";
function patch(source) {
  const s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  const n = s.split(ANTIGO).length - 1;
  if (n !== 1) throw Error(`${MARK}: linha da origem ${n}x`);
  return s.replace(ANTIGO, () => NOVO);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: [], backupSlug: 'origem-bancada' }); }
module.exports = { patch, deploy, MARK, ANTIGO, NOVO };
