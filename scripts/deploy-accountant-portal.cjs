const avisoManutencao = require('./lib/aviso-manutencao.cjs'); // aviso-manutencao-v1: avisa o Doutor Davi (CCE) antes de reiniciar a API
const path = require('node:path');

const files = [
  'services/accountingHistoryCore.cjs',
  'services/accountantPortalCore.cjs', 'services/accountantPortalServer.cjs',
  'services/accountantSaleDetails.cjs', 'services/blingFiscalImportCore.cjs',
  'services/blingFiscalPersistence.cjs', 'services/blingFiscalAutomation.cjs',
  'services/fiscalDocumentArchive.cjs', 'services/fiscalNfceAccessKey.cjs',
  'services/danfeNfceCore.cjs', 'services/fiscalNfceDanfeRead.cjs',
];

// Exact anchors make a divergent runtime fail before any replacement.
function patchServer(source) {
  const extra = source.includes('maxDocuments = 25, skipDocument') ? ', maxDocuments = 25, skipDocument' : '';
  const oldSignature = `async function fetchBlingFiscalDocumentsForMigrationVps(request, { from, to${extra} }) {`;
  const signature = `async function fetchBlingFiscalDocumentsForMigrationVps(request, { from, to, includeXml = false${extra} }) {`;
  const anchor = '    getDetail: (type, id) => read(type, null, null, id),';
  const addition = "    getXml: includeXml ? async detail => (await downloadBlingNfeXmlVps(detail)).toString('utf8') : undefined,";
  for (const marker of [source.includes(signature) ? signature : oldSignature, anchor]) {
    if (source.split(marker).length !== 2) throw new Error('Unexpected Bling import anchor');
  }
  if (!source.includes('async function downloadBlingNfeXmlVps(')) throw new Error('XML download helper missing');
  source = source.replace(oldSignature, signature);
  if (!source.includes(addition)) source = source.replace(anchor, anchor + '\n' + addition);
  return source;
}

async function deployAccountantPortal({ appDir, apiProc, exec, upload, root, checkOnly = false }) {
  if (appDir !== '/var/www/mdv-api' || apiProc.name !== 'mdv-api') throw new Error('Unexpected API target');
  const backup = `${appDir}/backups/accountant-portal-${Date.now()}`;
  const run = source => exec(`cd ${appDir} && node -e "eval(Buffer.from('${Buffer.from(source).toString('base64')}','base64').toString())"`);
  const entries = ['server.js','vps_server.js','vps_server.cjs'];
  const dbSetup = `const fs=require('fs'); require('dotenv').config({quiet:true});
    const db=await require('mysql2/promise').createConnection({host:process.env.DB_HOST,user:process.env.DB_USER,password:process.env.DB_PASS,database:process.env.DB_NAME,dateStrings:true});`;
  await run(`(async()=>{${dbSetup}
    for(const file of ['server.js','vps_server.js']) (${patchServer.toString()})(fs.readFileSync(file,'utf8'));
    const expected={sale_items:['product_name','product_sku','quantity','unit_price','total','created_at'],order_items:['product_name','product_sku','quantity','unit_price','subtotal','created_at'],orders:['company_id'],company_fiscal_documents:['id','profile_id','access_key'],mobile_sale_events:['details_json']};
    for(const [table,required] of Object.entries(expected)){const [rows]=await db.query('SHOW COLUMNS FROM '+table);const names=rows.map(r=>r.Field);if(required.some(c=>!names.includes(c)))throw new Error('Schema mismatch: '+table);}
    await db.end();console.log('Accountant runtime anchors and database schema verified');
  })().catch(e=>{console.error(e.message);process.exit(1)});`);
  if (checkOnly) { console.log('Accountant preflight passed (read only)'); return; }
  await exec(`mkdir -p ${backup}/services ${appDir}/migrations && chmod 700 ${backup}`);
  for (const file of [...files,...entries,'package.json','package-lock.json']) {
    await exec(`if test -f ${appDir}/${file}; then cp -p ${appDir}/${file} ${backup}/${file}; fi`);
  }
  // A protected snapshot precedes the additive migration. Existing fiscal rows are untouched.
  await run(`(async()=>{${dbSetup}
    const snapshot={};await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');await db.beginTransaction();
    for(const table of ['company_fiscal_documents','company_fiscal_document_xmls']){
      const [exists]=await db.query('SHOW TABLES LIKE ?',[table]);if(!exists.length)continue;
      const [schema]=await db.query('SHOW CREATE TABLE '+table);const [rows]=await db.query('SELECT * FROM '+table);snapshot[table]={schema:schema[0]['Create Table'],rows};
    }
    fs.writeFileSync('${backup}/fiscal-archive-snapshot.json',JSON.stringify(snapshot),{mode:0o600});await db.commit();await db.end();
  })().catch(e=>{console.error(e.message);process.exit(1)});`);
  for (const file of files) {
    await upload(path.join(root,file),`${appDir}/${file}.next.cjs`);
    await exec(`node --check ${appDir}/${file}.next.cjs`);
  }
  await run(`const fs=require('fs');for(const file of ${JSON.stringify(entries)}) fs.writeFileSync(file+'.next.cjs',(${patchServer.toString()})(fs.readFileSync(file==='vps_server.cjs'?'server.js':file,'utf8')));`);
  for (const file of entries) await exec(`node --check ${appDir}/${file}.next.cjs`);
  await exec(`cd ${appDir} && npm install --save-exact @alexssmusica/node-pdf-nfe@1.2.24 @xmldom/xmldom@0.9.12 --omit=dev --no-audit --no-fund`);
  const migration='migrations/027_fiscal_document_xml_archive.sql';
  await upload(path.join(root,migration),`${appDir}/${migration}`);
  await run(`(async()=>{${dbSetup}
    const sql=fs.readFileSync('${migration}','utf8').replace(/--[^\\n]*/g,'');
    for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await db.query(statement);
    const [cols]=await db.query('SHOW COLUMNS FROM company_fiscal_document_xmls');if(!cols.some(c=>c.Field==='xml_sha256'))throw new Error('Archive migration missing');
    await db.end(); await import('@alexssmusica/node-pdf-nfe');console.log('Archive migration and PDF dependency verified');
  })().catch(e=>{console.error(e.message);process.exit(1)});`);
  try {
    for (const file of [...files,...entries]) await exec(`mv ${appDir}/${file}.next.cjs ${appDir}/${file}`);
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-accountant-portal.cjs)' });
    await exec('pm2 restart mdv-api');
    await run(`(async()=>{for(let i=0;i<20;i++){try{const r=await fetch('http://127.0.0.1:4000/status');const s=await r.json();if(r.ok&&s.mysql?.ok){console.log('API and MySQL healthy');return;}}catch{}await new Promise(r=>setTimeout(r,1000));}throw new Error('API health check failed');})().catch(e=>{console.error(e.message);process.exit(1)});`);
  } catch (error) {
    for (const file of [...files,...entries]) await exec(`if test -f ${backup}/${file}; then cp -p ${backup}/${file} ${appDir}/${file}; fi`);
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-accountant-portal.cjs)' });
    await exec('pm2 restart mdv-api');
    throw error;
  }
  console.log(`Accountant API deployed; backup: ${backup}`);
}

const fiscalSyncFiles = ['services/accountingHistoryCore.cjs', 'services/accountantPortalServer.cjs', 'services/blingFiscalImportCore.cjs', 'services/fiscalDocumentArchive.cjs', 'services/blingFiscalPersistence.cjs', 'services/blingFiscalAutomation.cjs'];

function patchBlingFiscalSync(source) {
  const signature = 'async function fetchBlingFiscalDocumentsForMigrationVps(request, { from, to, includeXml = false';
  const register = "require('./services/accountantPortalServer.cjs').registerAccountantPortalRoutes(fastify, {";
  const startup = 'runMigrations().then(() => {';
  for (const marker of [signature, register, startup]) {
    if (source.split(marker).length !== 2) throw new Error('Unexpected fiscal sync runtime anchor');
  }
  if (!source.includes(signature + ', maxDocuments = 25, skipDocument })')) {
    source = source.replace(signature + ' })', signature + ', maxDocuments = 25, skipDocument })');
    const start = source.indexOf(signature), end = source.indexOf('\nfunction ', start);
    const block = source.slice(start, end);
    if (!block.includes('    maxDocuments: 25,')) throw new Error('Unexpected fiscal sync collector limit');
    source = source.slice(0, start) + block.replace('    maxDocuments: 25,', '    maxDocuments,\n    skipDocument,') + source.slice(end);
  }
  if (!source.includes('const blingFiscalAutomation =')) source = source.replace(register,
    "const blingFiscalAutomation = require('./services/blingFiscalAutomation.cjs').createBlingFiscalAutomation({\n  pool, fetchDocuments: fetchBlingFiscalDocumentsForMigrationVps,\n});\n" + register);
  if (!source.includes('  fiscalSyncStatus: blingFiscalAutomation.getStatus,')) source = source.replace('  importBlingDocuments: fetchBlingFiscalDocumentsForMigrationVps,', '  importBlingDocuments: fetchBlingFiscalDocumentsForMigrationVps,\n  fiscalSyncStatus: blingFiscalAutomation.getStatus,');
  if (!source.includes('  blingFiscalAutomation.start();')) source = source.replace(startup, startup + '\n  blingFiscalAutomation.start();');
  return source;
}

async function deployBlingFiscalSync({ appDir, apiProc, exec, upload, root, checkOnly = false }) {
  if (appDir !== '/var/www/mdv-api' || apiProc.name !== 'mdv-api') throw new Error('Unexpected API target');
  const entries = ['server.js', 'vps_server.js', 'vps_server.cjs'];
  const run = source => exec(`cd ${appDir} && node -e "eval(Buffer.from('${Buffer.from(source).toString('base64')}','base64').toString())"`);
  await run(`const fs=require('fs');for(const file of ${JSON.stringify(entries)}) (${patchBlingFiscalSync.toString()})(fs.readFileSync(file,'utf8'));console.log('Fiscal sync runtime anchors verified');`);
  if (checkOnly) return;
  const backup = `${appDir}/backups/bling-fiscal-sync-${Date.now()}`;
  await exec(`mkdir -p ${backup}/services && chmod 700 ${backup}`);
  for (const file of [...entries, ...fiscalSyncFiles]) await exec(`if test -f ${appDir}/${file}; then cp -p ${appDir}/${file} ${backup}/${file}; fi`);
  for (const file of fiscalSyncFiles) {
    await upload(path.join(root, file), `${appDir}/${file}.next.cjs`);
    await exec(`node --check ${appDir}/${file}.next.cjs`);
  }
  await run(`const fs=require('fs');for(const file of ${JSON.stringify(entries)}) fs.writeFileSync(file+'.next.cjs',(${patchBlingFiscalSync.toString()})(fs.readFileSync(file,'utf8')));`);
  for (const file of entries) await exec(`node --check ${appDir}/${file}.next.cjs`);
  try {
    for (const file of [...fiscalSyncFiles, ...entries]) await exec(`mv ${appDir}/${file}.next.cjs ${appDir}/${file}`);
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-accountant-portal.cjs)' });
    await exec('pm2 restart mdv-api');
    await run(`(async()=>{for(let i=0;i<20;i++){try{const r=await fetch('http://127.0.0.1:4000/status');const s=await r.json();if(r.ok&&s.mysql?.ok){console.log('Fiscal sync API and MySQL healthy');return;}}catch{}await new Promise(r=>setTimeout(r,1000));}throw new Error('API health check failed');})().catch(e=>{console.error(e.message);process.exit(1)});`);
  } catch (error) {
    for (const file of [...fiscalSyncFiles, ...entries]) await exec(`if test -f ${backup}/${file}; then cp -p ${backup}/${file} ${appDir}/${file}; fi`);
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-accountant-portal.cjs)' });
    await exec('pm2 restart mdv-api'); throw error;
  }
  console.log(`Bling fiscal sync deployed; backup: ${backup}`);
}

module.exports = { files, patchServer, deployAccountantPortal, fiscalSyncFiles, patchBlingFiscalSync, deployBlingFiscalSync };
