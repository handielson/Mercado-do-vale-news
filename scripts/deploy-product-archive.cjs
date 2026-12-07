'use strict';
// product-archive-v1 (07/12/2026, pedido do dono): status 'archived' de produto + rotas Arquivar/Desarquivar.
// Uso: node deploy-vps-server-only.cjs --product-archive-only   (ou --product-archive-check)
// 1) migração do ENUM products.status (ALGORITHM=INSTANT, só acrescenta 'archived' no fim), com backup do schema;
// 2) módulo services/productArchiveServer.cjs + registro por âncora no server.js de produção (md5/backup pelo deploy padrão).
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'product-archive-v1';
const ENUM_NOW = "enum('active','inactive','draft')";
const ENUM_NEXT = "enum('active','inactive','draft','archived')";

const ANCORAS = [
  ['registro antes da devolução de itens',
    "require('./services/saleReturnServer.cjs').registerSaleReturnRoutes(fastify, {\n",
    "require('./services/productArchiveServer.cjs').registerProductArchiveRoutes(fastify, { pool, getBearerAuthContext: getVpsBearerAuthContext }); // " + MARK + "\n"
    + "require('./services/saleReturnServer.cjs').registerSaleReturnRoutes(fastify, {\n", 1],
];

function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  for (const [nome, ancora, , esperado] of ANCORAS) {
    const n = next.split(ancora).length - 1;
    if (n !== esperado) throw Error(`${MARK}: âncora ${nome} (${n}, esperado ${esperado})`);
  }
  for (const [, ancora, novo] of ANCORAS) next = next.split(ancora).join(novo);
  return next;
}

const MODULES = ['services/productArchiveServer.cjs'];
const columnType = exec => exec(`mysql -N mercadodovale -e "SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='mercadodovale' AND TABLE_NAME='products' AND COLUMN_NAME='status'"`).then(out => String(out).trim());

async function migrate({ appDir, exec, checkOnly }) {
  const now = await columnType(exec);
  if (now === ENUM_NEXT) { console.log(`${MARK}: ENUM já tem 'archived'`); return; }
  if (now !== ENUM_NOW) throw Error(`${MARK}: ENUM inesperado em products.status: ${now}`);
  if (checkOnly) { console.log(`${MARK}: migração pendente (${now} -> ${ENUM_NEXT})`); return; }
  const backup = `${appDir}/backups/product-archive-schema-${Date.now()}.sql`;
  await exec(`mysql -N mercadodovale -e "SHOW CREATE TABLE products\\G" > ${backup} && chmod 600 ${backup}`);
  // Root pelo socket (log binário/gatilhos exigem), como as travas da v1.2.890. INSTANT: sem recriar a tabela.
  await exec(`mysql mercadodovale -e "ALTER TABLE products MODIFY COLUMN status ${ENUM_NEXT} NULL DEFAULT 'active', ALGORITHM=INSTANT"`);
  if (await columnType(exec) !== ENUM_NEXT) throw Error(`${MARK}: migração não confirmou`);
  console.log(`${MARK}: ENUM migrado; schema antes em ${backup}`);
}

async function deploy(ctx) {
  await migrate(ctx);
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'product-archive' });
}

module.exports = { patch, deploy, migrate, MODULES, MARK, ANCORAS, ENUM_NOW, ENUM_NEXT };
