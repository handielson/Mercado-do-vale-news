'use strict';
// stock-write-off-v2: baixa administrativa de celular só no MdV (units.status = 'written_off' + unit_events), sem Bling.
// Também: devolução de itens marca o aparelho com IMEI (restored[].serialized) para o PDV não mandar entrada ao Bling.
// Uso: node deploy-vps-server-only.cjs --stock-write-offs-v2-check   (só confere, não muda nada)
//      node deploy-vps-server-only.cjs --stock-write-offs-v2-only    (backup de units + migração do enum + módulos + pm2 restart)
const MARK = 'stock-write-off-v2';
const ANCHOR = "  getDefaultCompanyId: getDefaultStockCompanyId,\n}).register(fastify, { preHandler: requireSyncKeyOrAdmin });";
const MODULES = [
  'services/unitStatusSchema.cjs',
  'services/unitLocation.cjs',
  'services/unitTimeline.cjs',
  'services/stockWriteOffs.cjs',
  'services/saleReturnServer.cjs',
];

// Avisa a sincronização MdV -> Bling dos celulares (phone-bling-sync-v1), se ela existir neste server.js.
function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  if (!next.includes('stock-write-off-v1')) throw Error(`${MARK}: bloco stock-write-off-v1 não encontrado`);
  const n = next.split(ANCHOR).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora do registro das baixas (${n})`);
  return next.replace(ANCHOR, () => `  getDefaultCompanyId: getDefaultStockCompanyId,
  // ${MARK}: depois da baixa de celular, avisa a sincronização de celulares (o vigia de units também pega em ~15 s).
  notifyPhoneStatusChange: (productIds, reason) => (typeof getPhoneBlingStockSyncVps === 'function'
    ? getPhoneBlingStockSyncVps()?.enqueue?.(productIds, reason) : undefined),
}).register(fastify, { preHandler: requireSyncKeyOrAdmin });`);
}

// Migração do enum units.status, com backup da tabela antes e conferência de que nenhum status mudou.
function migrationScript(appDir, backup) {
  return `require('dotenv').config({path:'${appDir}/.env',quiet:true});
const fs=require('fs'),mysql=require('mysql2/promise');
(async()=>{const db=await mysql.createConnection({host:process.env.DB_HOST,user:process.env.DB_USER,password:process.env.DB_PASS,database:process.env.DB_NAME});
try{const [columns]=await db.query("SHOW FULL COLUMNS FROM units LIKE 'status'");const [before]=await db.query('SELECT status,COUNT(*) AS n FROM units GROUP BY status ORDER BY status');
fs.writeFileSync('${backup}/status-schema-before.json',JSON.stringify({columns,counts:before},null,2));
const r=await require('${appDir}/services/unitStatusSchema.cjs.next.cjs').ensureUnitStatusSchema(db);
const [after]=await db.query('SELECT status,COUNT(*) AS n FROM units GROUP BY status ORDER BY status');if(JSON.stringify(before)!==JSON.stringify(after))throw new Error('Status dos aparelhos mudou durante a migração');
const [updated]=await db.query("SHOW FULL COLUMNS FROM units LIKE 'status'");if(!/'written_off'/.test(updated[0].Type))throw new Error('written_off não entrou no enum');
console.log(JSON.stringify({changed:r.changed,schema:updated[0].Type,unitStatesPreserved:true}));}finally{await db.end();}})().catch(e=>{console.error(e.message);process.exitCode=1});`;
}

async function deploy(ctx) {
  const { appDir, apiProc, exec, root, write, checkOnly = false } = ctx;
  if (appDir !== '/var/www/mdv-api' || apiProc.name !== 'mdv-api') throw Error('Unexpected API target');
  const fs = require('node:fs'); const path = require('node:path');
  if (!checkOnly) {
    // 1) backup da tabela units (dados) antes de mexer no enum
    const backup = `${appDir}/backups/stock-write-offs-v2-db-${Date.now()}`;
    await exec(`mkdir -p ${backup} && chmod 700 ${backup}`);
    await exec(`cd ${appDir} && set -a && . ./.env && set +a && MYSQL_PWD="$DB_PASS" mysqldump --single-transaction --no-tablespaces --skip-triggers -h "$DB_HOST" -u "$DB_USER" "$DB_NAME" units stock_write_offs > ${backup}/units-stock_write_offs.sql && chmod 600 ${backup}/units-stock_write_offs.sql && test -s ${backup}/units-stock_write_offs.sql`);
    console.log('Backup units: ' + backup);
    // 2) migração do enum com o módulo novo (arquivo temporário .next.cjs; o definitivo entra no passo 3)
    await write(`${appDir}/services/unitStatusSchema.cjs.next.cjs`, fs.readFileSync(path.join(root, 'services/unitStatusSchema.cjs'), 'utf8'));
    try {
      await exec(`node --check ${appDir}/services/unitStatusSchema.cjs.next.cjs`);
      console.log((await exec(`cd ${appDir} && node -e "eval(Buffer.from('${Buffer.from(migrationScript(appDir, backup)).toString('base64')}','base64').toString())"`)).trim());
    } finally { await exec(`rm -f ${appDir}/services/unitStatusSchema.cjs.next.cjs`); }
  }
  // 3) módulos + registro no server.js (backup, node --check, pm2 restart e rollback do padrão)
  return require('./deploy-openai-finance.cjs').deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'stock-write-offs-v2' });
}

module.exports = { patch, deploy, MARK, MODULES, migrationScript };
