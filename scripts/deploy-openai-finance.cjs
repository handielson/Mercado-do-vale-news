'use strict';
const avisoManutencao = require('./lib/aviso-manutencao.cjs'); // aviso-manutencao-v1: avisa o Doutor Davi (CCE) antes de reiniciar a API
const fs=require('node:fs'),path=require('node:path');
const hook="require('./services/openAiFinanceServer.cjs').registerOpenAiFinanceRoutes(fastify, { pool, requireAdminBearerToken });";
function patch(source){
 let next=source.replace(/\r\n/g,'\n');
 if(!next.includes(hook)){
  const anchor='async function requireSyncKeyOrCustomer(request, reply) {';
  if(next.split(anchor).length!==2||!next.includes('async function requireAdminBearerToken(request, reply)'))throw Error('Admin authentication anchor drift');
  next=next.replace(anchor,hook+'\n\n'+anchor);
 }
 const old='    openai_official_remaining_credit_usd: openAiOfficialMonthCostUsd == null\n      ? null\n      : Number((creditBalanceUsd - openAiOfficialMonthCostUsd).toFixed(6)),';
 const replacement='    openai_official_remaining_credit_usd: null,';
 if(next.includes(old)){
  if(next.split(old).length!==2)throw Error('Balance anchor ambiguous');next=next.replace(old,replacement);
 }else if(!next.includes(replacement))throw Error('Balance anchor drift');
 return next;
}
async function deploy({appDir,apiProc,exec,root,read,write,checkOnly=false,patchSource=patch,moduleFiles=['services/openAiFinanceServer.cjs'],backupSlug='openai-finance'}){
 if(appDir!=='/var/www/mdv-api'||apiProc.name!=='mdv-api')throw Error('Unexpected API target');
 if(!/^[a-z0-9-]+$/.test(backupSlug)||moduleFiles.some(file=>!/^services\/[a-zA-Z0-9]+\.(cjs|mjs)$/.test(file)))throw Error('Invalid deployment paths');
 const staged=[];
 // .mjs fica .next.mjs na preparação: node --check de ESM com nome .cjs falha (variation-color-change-v1)
 const nextName=file=>file+(file.endsWith('.mjs')?'.next.mjs':'.next.cjs');
 for(const file of ['server.js','vps_server.js','vps_server.cjs']){const original=await read(appDir+'/'+file);staged.push({file,original,content:patchSource(original)});}
 for(const moduleFile of moduleFiles){
 const exists=(await exec(`if [ -f ${appDir}/${moduleFile} ]; then printf yes; fi`)).trim()==='yes';
 staged.unshift({file:moduleFile,original:exists?await read(appDir+'/'+moduleFile):null,content:fs.readFileSync(path.join(root,moduleFile),'utf8')});
 }
 if(checkOnly){console.log(JSON.stringify({checkOnly:true,target:appDir,files:staged.map(item=>({file:item.file,changed:item.original!==item.content}))}));return;}
 const backup=appDir+'/backups/'+backupSlug+'-'+Date.now();await exec('mkdir -p '+backup+'/services');
 for(const item of staged){await write(appDir+'/'+nextName(item.file),item.content);await exec('node --check '+appDir+'/'+nextName(item.file));}
 for(const item of staged)if(item.original!==null&&await read(appDir+'/'+item.file)!==item.original)throw Error('Remote API changed during staging');
 for(const item of staged)if(item.original!==null)await exec('cp -p '+appDir+'/'+item.file+' '+backup+'/'+item.file);
 try{
  for(const item of staged)await exec('mv '+appDir+'/'+nextName(item.file)+' '+appDir+'/'+item.file);
  avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-openai-finance.cjs)' });
  console.log((await exec('pm2 restart mdv-api')).trim());
  for(const item of staged)if(await read(appDir+'/'+item.file)!==item.content)throw Error('Remote readback mismatch');
  console.log('API backup: '+backup);
 }catch(error){avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-openai-finance.cjs, voltando o backup)' });for(const item of staged)if(item.original!==null)await exec('cp -p '+backup+'/'+item.file+' '+appDir+'/'+item.file);await exec('pm2 restart mdv-api');throw error;}
}
module.exports={patch,deploy};
