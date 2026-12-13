'use strict';
// visibilidade-familia-v1 (13/12/2026, dono: "está oculto, mais ainda sai na lista de vendas" — C17 Plus): ocultar/mostrar o PRODUTO PAI
// no admin vale para a família inteira. Antes só o pai ficava oculto e as variações (com estoque) continuavam no site, na lista de preços
// e na lista do robô, que leem hide_from_catalog de cada variação.
//   PATCH /products/:id/catalog-visibility {hide_from_catalog} → grava no produto e nas variações dele (parent_id = id).
// Uso: node deploy-vps-server-only.cjs --visibilidade-familia-only   (ou --visibilidade-familia-check)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'visibilidade-familia-v1';
const ANTES = `  const [result] = await pool.query(
    'UPDATE products SET hide_from_catalog=?, updated_at=CURRENT_TIMESTAMP WHERE id=?',
    [hide_from_catalog ? 1 : 0, req.params.id]
  );
  if (result.affectedRows === 0) return reply.code(404).send({ error: 'Not found' });
  return { ok: true, hide_from_catalog: Boolean(hide_from_catalog) };`;
const DEPOIS = `  // ${MARK}: o pai leva as variações junto (oculto no pai = oculto na família toda)
  const [result] = await pool.query(
    'UPDATE products SET hide_from_catalog=?, updated_at=CURRENT_TIMESTAMP WHERE id=?',
    [hide_from_catalog ? 1 : 0, req.params.id]
  );
  if (result.affectedRows === 0) return reply.code(404).send({ error: 'Not found' });
  const [familia] = await pool.query(
    'UPDATE products SET hide_from_catalog=?, updated_at=CURRENT_TIMESTAMP WHERE parent_id=?',
    [hide_from_catalog ? 1 : 0, req.params.id]
  );
  return { ok: true, hide_from_catalog: Boolean(hide_from_catalog), variacoes: Number(familia?.affectedRows || 0) };`;
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(ANTES).length - 1;
  if (n !== 1) throw Error(`${MARK}: trecho da rota catalog-visibility (${n})`);
  return next.replace(ANTES, () => DEPOIS);
}
function deploy(ctx) { return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: [], backupSlug: 'visibilidade-familia' }); }
module.exports = { patch, deploy, MARK, ANTES, DEPOIS };
