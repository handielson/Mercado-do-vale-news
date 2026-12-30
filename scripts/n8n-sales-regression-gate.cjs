'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const tests=['tmp-tests/n8n-sales-end-to-end.test.cjs','tmp-tests/n8n-sales-variant-contract.test.cjs',
  'tmp-tests/n8n-sales-catalog-timeout-guard.test.cjs',
  'tmp-tests/n8n-sales-conversation-contract.test.cjs','tmp-tests/n8n-sales-order-contract.test.cjs',
  'tmp-tests/n8n-conversation-state-api-static.test.mjs','tmp-tests/n8n-admin-handoff-relay-static.test.mjs',
  'tmp-tests/n8n-payjoy-contextual-intent.test.cjs','tmp-tests/n8n-payjoy-knowledge.test.cjs',
  // regra do dono (01/12/2026): conversa real que deu errado vira teste permanente
  'tmp-tests/n8n-real-conversation-regressions.test.cjs',
  // llm-loop-guard-v1 (13/12/2026): IA em loop não chega ao cliente; lista prometida vai junto
  'tmp-tests/n8n-llm-loop-guard.test.cjs',
  // brand-order-v1 (13/12/2026): a lista do WhatsApp segue a ordem única das marcas (Samsung primeiro)
  'tmp-tests/n8n-brand-order.test.cjs',
  // payjoy-fora-v1 (14/12/2026): PayJoy fora do ar → aviso no lugar do fluxo; boleto "fora do ar" na lista
  'tmp-tests/n8n-payjoy-fora.test.cjs',
  // outras-marcas-v1 (30/12/2026): depois da lista de uma marca, avisa das outras; "sim" traz só o complemento
  'tmp-tests/n8n-outras-marcas.test.cjs',
  // marca-completa-v1 (30/12/2026): "tem xiaomi?" lista todos os aparelhos da marca (antes no máximo 6)
  'tmp-tests/n8n-marca-completa.test.cjs',
  // marca-do-cadastro-v1 (30/12/2026): a marca vem do campo do cadastro; marca nova funciona sem mexer no fluxo
  'tmp-tests/n8n-marca-do-cadastro.test.cjs',
  // regex-limpa-v1 + memoria-citada-v1 (30/12/2026): nenhuma regex com barra perdida; "128 gb", "8/256" e "o de 256" levam à opção certa
  'tmp-tests/n8n-regex-memoria.test.cjs'];
function fingerprint(workflow){return crypto.createHash('sha256').update(JSON.stringify({nodes:workflow.nodes,connections:workflow.connections})).digest('hex');}
function runGate(snapshot,{stdio='inherit'}={}){
  if(!snapshot)throw new Error('Informe --snapshot com o candidato exato. A suite nao altera automaticamente o workflow nem ignora testes.');
  const absolute=path.resolve(root,snapshot);
  const workflow=JSON.parse(fs.readFileSync(absolute,'utf8'));
  if(!Array.isArray(workflow.nodes)||!workflow.connections)throw new Error('Snapshot de workflow invalido');
  const digest=fingerprint(workflow);
  const attendance=workflow.nodes.some(n=>JSON.stringify(n).includes('attendance-'));
  const selectedTests=attendance?[...tests,'tmp-tests/n8n-attendance-flow-contract.test.cjs',
    'tmp-tests/n8n-attendance-policy-fixes.test.cjs','tmp-tests/n8n-attendance-sales-fixes.test.cjs',
    'tmp-tests/n8n-attendance-recovery-fixes.test.cjs','tmp-tests/n8n-attendance-multiturn.test.cjs']:tests;
  const continuity=workflow.nodes.some(n=>JSON.stringify(n).includes('payjoy-link-continuity-v1'));
  const configuration=workflow.nodes.some(n=>JSON.stringify(n).includes('sales-model-configuration-v1'));
  const payjoyAvailability=workflow.nodes.some(n=>n.name==='Pagamento - Politica'&&n.parameters?.jsCode?.includes('payjoy-availability-question-v1'));
  const usedCondition=workflow.nodes.some(n=>n.name==='Vendas - Contexto Produtos'&&n.parameters?.jsCode?.includes('used-condition-list-v1'));
  const candidateTests=[...selectedTests,...(usedCondition?['tmp-tests/n8n-used-condition-list.test.cjs']:[]),...(continuity?['tmp-tests/n8n-payjoy-link-continuity.test.cjs']:[]),...(configuration?['tmp-tests/n8n-sales-model-configuration.test.cjs']:[]),...(payjoyAvailability?['tmp-tests/n8n-payjoy-availability-patch.test.cjs']:[])];
  if(workflow.nodes.some(n=>n.name==='PayJoy - Lista aprovada?'))candidateTests.push('tmp-tests/n8n-payjoy-approved-list.test.cjs');
  const result=spawnSync(process.execPath,['--test',...candidateTests],{cwd:root,stdio,
    env:{...process.env,MDV_MODEL_CONFIGURATION_EXACT:'1',MDV_PAYJOY_CONTINUITY_EXACT:'1',MDV_ATTENDANCE_SNAPSHOT:absolute,MDV_N8N_SALES_SNAPSHOT:absolute,MDV_SALES_VARIANT_SNAPSHOT:absolute,MDV_PAYJOY_WORKFLOW_SNAPSHOT:absolute}});
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error('Regressao detectada no candidato '+digest+'; publicacao bloqueada.');
  if(fingerprint(JSON.parse(fs.readFileSync(absolute,'utf8')))!==digest)throw new Error('Candidato mudou durante os testes; execute a suite novamente.');
  return {validated:true,sha256:digest,testFiles:candidateTests.length};
}
module.exports={runGate,fingerprint,tests};
if(require.main===module){try{
  const args=process.argv.slice(2);
  if(args.length!==2||args[0]!=='--snapshot')throw new Error('Uso: npm run test:n8n-sales -- --snapshot caminho-do-candidato.json');
  console.log(JSON.stringify(runGate(args[1]),null,2));
}catch(error){console.error(error.message);process.exitCode=1;}}
