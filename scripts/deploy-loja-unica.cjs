'use strict';
// loja-unica-v1 (22/12/2026, dono: "junta tudo na loja certa e excluir a outra"): só existe uma "Loja Principal" e um "Deposito".
// Antes, cada company_id diferente em products criava uma cópia da loja quando a API ligava, e parte do saldo ia para a cópia.
// Uso: node deploy-vps-server-only.cjs --loja-unica-only   (ou --loja-unica-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'loja-unica-v1';
const antigo = (code) => `    'SELECT id FROM stock_deposits WHERE company_id = ? AND code = ? LIMIT 1',\n    [targetCompanyId, '${code}']`;
const novo = (code) => `    // ${MARK}: um depósito por código, qualquer que seja a empresa gravada no produto\n    'SELECT id FROM stock_deposits WHERE code = ? ORDER BY is_active DESC, created_at ASC, id ASC LIMIT 1',\n    ['${code}']`;
function patch(source) {
  let s = String(source).replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return s;
  for (const code of ['LOJA-PRINCIPAL', 'DEPOSITO']) {
    const n = s.split(antigo(code)).length - 1;
    if (n !== 1) throw Error(`${MARK}: busca do ${code} ${n}x`);
    s = s.replace(antigo(code), () => novo(code));
  }
  return s;
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: [], backupSlug: 'loja-unica' }); }
module.exports = { patch, deploy, MARK };
