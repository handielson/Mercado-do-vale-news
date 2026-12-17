'use strict';
// paridade-canais-v1 (17/12/2026, dono: "quero que fiquem iguais, so mudando onde citar as plataformas, e vamos criar
// uma regra que quando alterar um fluxo, que seja alterado nas 2").
// O que este patch iguala no robô (n8n "Mercado do Vale - Bot WhatsApp Producao"):
//  1. Áudio: o Meta entra na mesma transcrição do WhatsApp (Audio - Precisa transcrever? → OpenAI → Resolver transcricao).
//  2. Imagem: um nó só para os 2 canais ("WhatsApp - Preparar print PayJoy", nome antigo mantido): a visão (celular, produto, comprovante,
//     defeito, PayJoy) e o print depois da oferta valem também no Meta. Saem as cópias "Meta - Preparar print PayJoy",
//     "Meta - Imagem sem contexto?" e o desvio "Meta - Preparar contato?".
//  3. Textos: onde cita a plataforma, usa o nome do canal da conversa (WhatsApp / Instagram / Messenger).
//  4. Lembrete de 10 min depois da lista de celulares: o Meta devolve "followups" e a API do Meta agenda.
//  5. Print recusado por conflito de estado: mesma proteção nos 2 canais (Estado Conversa - Restaurar).
// A trava que impede voltar a divergir: scripts/lib/n8n-paridade-canais.cjs (todo deploy do bot).
const assert = require('node:assert/strict');
const { CANAL_NOME_CODE, assertParidadeCanais } = require('./lib/n8n-paridade-canais.cjs');

const MARK = 'paridade-canais-v1';
const NOMES = Object.freeze({
  // os nomes ficam (testes e scripts antigos usam); a nota do nó diz que ele serve aos 2 canais
  imagem: 'WhatsApp - Preparar print PayJoy', semContexto: 'WhatsApp - Imagem sem contexto?',
  metaImagem: 'Meta - Preparar print PayJoy', metaSemContexto: 'Meta - Imagem sem contexto?', metaContato: 'Meta - Preparar contato?',
});
const REMOVIDOS = [NOMES.metaImagem, NOMES.metaSemContexto, NOMES.metaContato];

function once(text, old, next, onde) {
  const n = String(text).split(old).length - 1;
  assert.equal(n, 1, `${MARK}: âncora ${n}x em ${onde}: ${old.slice(0, 70)}`);
  return text.replace(old, () => next);
}
const node = (w, name) => { const n = w.nodes.find(x => x.name === name); assert.ok(n, `${MARK}: falta o nó ${name}`); return n; };

function patchNormalizer(code) {
  let c = once(code, "if(!conversation || conversation.length>20000)throw new Error('unsupported_meta_text');",
`// ${MARK}: áudio vai para a mesma transcrição do WhatsApp ("Audio - Precisa transcrever?"); bytes só da API.
const audio=input.metaAudio;
const audioMime=typeof audio?.mimeType==='string'?audio.mimeType.toLowerCase():'';
let audioBase64=typeof audio?.data==='string'?audio.data.replace(/\\s+/g,''):'';
if(!/^(?:audio\\/(?:mp4|m4a|x-m4a|aac|mpeg|mp3|ogg|opus|wav|x-wav|webm)|video\\/mp4)$/.test(audioMime)||!audioBase64||audioBase64.length>16*1024*1024
 ||audioBase64.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(audioBase64))audioBase64='';
const audioExt=/mpeg|mp3/.test(audioMime)?'mp3':/wav/.test(audioMime)?'wav':/webm/.test(audioMime)?'webm':/ogg|opus/.test(audioMime)?'ogg':'mp4';
const hasAudio=Boolean(audioBase64)&&!originalCaption&&!imageReceived;
if(!hasAudio&&(!conversation || conversation.length>20000))throw new Error('unsupported_meta_text');`, 'Meta - Normalizar entrada');
  c = once(c, "fromMe:false,messageType:'conversation',conversation,",
    "fromMe:false,messageType:hasAudio?'audioMessage':'conversation',conversation:hasAudio?'':conversation,\n" +
    " ...(hasAudio?{needsAudioTranscription:true,audioBase64,audioMimeType:audioMime==='video/mp4'?'audio/mp4':audioMime,audioFileName:'meta-audio.'+audioExt,audioExtension:audioExt,audioTranscribed:false,audioTranscriptionFailed:false,originalMessageType:'audio'}:{}),",
    'Meta - Normalizar entrada');
  return c;
}

function patchImagem(code) {
  let c = once(code, "const source=$json||{};\n",
`const source=$json||{};
// ${MARK}: um nó só para a imagem do cliente nos 2 canais (antes eram 2 cópias e só a do WhatsApp evoluía).
const metaV2=Boolean(source.metaAttendance);
const imgRecebidaV2=source.whatsappImageReceived===true||source.metaImageReceived===true;
const legendaV2=String((metaV2?source.metaOriginalCaption:source.whatsappOriginalCaption)||'').trim();
${CANAL_NOME_CODE}
`, NOMES.imagem);
  c = once(c, 'que um cliente mandou no WhatsApp de uma loja de celulares', 'que um cliente mandou na conversa com uma loja de celulares', NOMES.imagem);
  c = once(c, "async function mediaV1(id){\n if(!id)return null;", "async function mediaV1(id){\n if(!id||metaV2)return null; // Meta: os bytes só vêm da API", NOMES.imagem);
  c = once(c, "'Cliente mandou comprovante de pagamento pelo WhatsApp (o robô", "'Cliente mandou comprovante de pagamento pelo '+canalNomeV1+' (o robô", NOMES.imagem);
  c = once(c, "const tel=String(source.remoteJid||'')", "const tel=metaV2?'':String(source.remoteJid||'')", NOMES.imagem);
  c = once(c, "'💳 Comprovante recebido no WhatsApp'", "'💳 Comprovante recebido no '+canalNomeV1", NOMES.imagem);
  c = once(c, "if(source.metaAttendance || source.whatsappImageReceived!==true){", "if(imgRecebidaV2!==true){", NOMES.imagem);
  c = once(c, "const caption=String(source.whatsappOriginalCaption||'');", "const caption=legendaV2;", NOMES.imagem);
  return c;
}

function patchPosLista(code) {
  let c = code;
  // o nome do canal fica no topo do nó (o código usa os textos bem depois)
  c = `${CANAL_NOME_CODE}\n${c}`;
  c = once(c, "não consigo mandar todas as fotos de uma vez pelo WhatsApp. 😊'", "não consigo mandar todas as fotos de uma vez pelo ' + canalNomeV1 + '. 😊'", 'Vendas - Verificar Pos Lista');
  c = once(c, "'Obrigado. Agora me envie sua localização pelo WhatsApp usando", "'Obrigado. Agora me envie sua localização pelo ' + canalNomeV1 + ' usando", 'Vendas - Verificar Pos Lista');
  c = once(c, "'Me envie os 8 números do CEP. Se preferir, mande sua localização pelo WhatsApp.'",
    "(metaSalesV1 ? 'Me envie os 8 números do CEP.' : 'Me envie os 8 números do CEP. Se preferir, mande sua localização pelo ' + canalNomeV1 + '.')", 'Vendas - Verificar Pos Lista');
  c = once(c, "'Ainda preciso da localização enviada pelo WhatsApp.", "'Ainda preciso da localização enviada pelo ' + canalNomeV1 + '.", 'Vendas - Verificar Pos Lista');
  return c;
}

function patchAgregar(code) {
  let c = once(code, "if (messages.length > 100) throw new Error('too_many_meta_messages');",
`if (messages.length > 100) throw new Error('too_many_meta_messages');
// ${MARK}: mesmo lembrete do WhatsApp ("Follow-up Lista - Ultimo bloco?"); a API do Meta agenda depois de enviar tudo.
const ultimoV1 = $input.all().map(item => item.json || {}).sort((a,b)=>Number(a.messageIndex||0)-Number(b.messageIndex||0)).at(-1) || {};
const followups = ultimoV1.phoneCatalogFollowupEligible === true && Boolean(ultimoV1.phoneCatalogFollowupToken) ? [{kind:'phone_catalog'}] : [];`, 'Meta - Agregar resposta');
  c = once(c, " messages,blocked:false,", " messages,followups,blocked:false,", 'Meta - Agregar resposta');
  return c;
}

function trocarTexto(params, old, next, onde) {
  const s = JSON.stringify(params);
  const o = JSON.stringify(old).slice(1, -1), n = JSON.stringify(next).slice(1, -1);
  return JSON.parse(once(s, o, n, onde));
}

function patchWorkflow(input) {
  assert.ok(Array.isArray(input?.nodes) && input.connections, 'Workflow required');
  const w = structuredClone(input);
  if (!w.nodes.some(n => n.name === NOMES.metaImagem)) return w; // já aplicado
  // 1. áudio
  const norm = node(w, 'Meta - Normalizar entrada');
  norm.parameters.jsCode = patchNormalizer(norm.parameters.jsCode);
  assert.deepEqual(w.connections['Meta - Normalizar entrada'].main, [[{ node: 'switc Mensagens', type: 'main', index: 0 }]], `${MARK}: saída do normalizador mudou`);
  w.connections['Meta - Normalizar entrada'].main = [[{ node: 'Audio - Precisa transcrever?', type: 'main', index: 0 }]];
  const resolver = node(w, 'Audio - Resolver transcricao');
  resolver.parameters.jsCode = once(resolver.parameters.jsCode, "const original = $('Dados').first().json || {};",
    `// ${MARK}: o item que entrou na transcrição (WhatsApp: "Dados"; Meta: "Meta - Normalizar entrada").\nconst original = $('Audio - Precisa transcrever?').first().json || {};`, 'Audio - Resolver transcricao');
  // 2. imagem: um nó só
  const img = node(w, NOMES.imagem);
  img.notes = 'Compartilhado: WhatsApp e Facebook/Instagram (paridade-canais-v1). Regra nova de imagem entra aqui, nos 2 canais.';
  img.notesInFlow = true;
  const semCtx = node(w, NOMES.semContexto);
  semCtx.notes = 'Compartilhado: WhatsApp e Facebook/Instagram (paridade-canais-v1).';
  semCtx.notesInFlow = true;
  img.parameters.jsCode = patchImagem(img.parameters.jsCode);
  assert.deepEqual(w.connections['Controle Bot - Bloqueado?'].main[1], [{ node: NOMES.metaContato, type: 'main', index: 0 }], `${MARK}: saída do bloqueio mudou`);
  w.connections['Controle Bot - Bloqueado?'].main[1] = [{ node: NOMES.imagem, type: 'main', index: 0 }];
  for (const nome of REMOVIDOS) { delete w.connections[nome]; }
  w.nodes = w.nodes.filter(n => !REMOVIDOS.includes(n.name));
  for (const [origem, outputs] of Object.entries(w.connections)) for (const groups of Object.values(outputs))
    for (const group of groups || []) for (const e of group || []) assert.ok(!REMOVIDOS.includes(e.node), `${MARK}: ${origem} ainda aponta para ${e.node}`);
  // 3. textos com a plataforma
  const pos = node(w, 'Vendas - Verificar Pos Lista');
  pos.parameters.jsCode = patchPosLista(pos.parameters.jsCode);
  const geral = node(w, 'Agente Geral - Atendimento');
  geral.parameters = trocarTexto(geral.parameters, 'nao realiza nem envia essa analise pelo WhatsApp.', 'nao realiza nem envia essa analise por mensagem.', geral.name);
  const esp = node(w, 'Especialista - Vendas');
  esp.parameters = trocarTexto(esp.parameters, 'Separe mensagens de WhatsApp com exatamente [[MSG]].', 'Separe as mensagens com exatamente [[MSG]].', esp.name);
  // 4. lembrete de 10 min no Meta
  const agr = node(w, 'Meta - Agregar resposta');
  agr.parameters.jsCode = patchAgregar(agr.parameters.jsCode);
  // 5. print recusado por conflito de estado: os 2 canais
  const rest = node(w, 'Estado Conversa - Restaurar');
  rest.parameters.jsCode = once(rest.parameters.jsCode, "if(write.reason==='revision_conflict' && prepared.whatsappImageReceived===true){",
    `if(write.reason==='revision_conflict' && (prepared.whatsappImageReceived===true||prepared.metaImageReceived===true)){ // ${MARK}`, rest.name);
  for (const n of w.nodes) if (n.parameters?.jsCode) new Function('$json', '$input', '$', '$getWorkflowStaticData', '$execution', '$env', 'helpers', '$runIndex', n.parameters.jsCode);
  assertParidadeCanais(w);
  return w;
}

// ("Controle Bot - Bloqueado?" muda só a ligação, não o nó)
const NODES_ALTERADOS = Object.freeze(['Meta - Normalizar entrada', 'Audio - Resolver transcricao', NOMES.imagem, NOMES.semContexto,
  'Vendas - Verificar Pos Lista', 'Agente Geral - Atendimento', 'Especialista - Vendas', 'Meta - Agregar resposta', 'Estado Conversa - Restaurar']);

module.exports = { MARK, NOMES, REMOVIDOS, NODES_ALTERADOS, patchWorkflow, patchNormalizer, patchImagem, patchPosLista, patchAgregar };
