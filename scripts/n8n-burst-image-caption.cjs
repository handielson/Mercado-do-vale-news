'use strict';

// burst-image-caption-v1 (01/12/2026): pendência da v1.2.929 — print da PayJoy COM legenda numa rajada.
// O histórico (n8n_bot_messages) gravava só a legenda e message_type "conversation", então as outras execuções da rajada não
// sabiam que aquela linha era imagem e a regra "imagem vence a rajada" (burst-image-wins-v1) só valia para "[Imagem recebida]".
// Mudanças:
//   1. "Controle Bot - Registrar Entrada": imagem do WhatsApp (whatsappImageReceived) é gravada com message_type "imageMessage"
//      (o texto continua a legenda, ou "[Imagem recebida]"). Nada mais no fluxo lê esse campo; na API ele só aparece quando o
//      texto está vazio (nunca, aqui). Canal Meta não muda.
//   2. "Rajada - Juntar mensagens": linha com message_type "imageMessage" também é imagem. A legenda entra no texto juntado.
// Sem PayJoy no histórico (imagem com legenda comum), rajada só de textos, áudio e imagem sozinha: igual a antes.
const MARK = 'burst-image-caption-v1';
const LOG = 'Controle Bot - Registrar Entrada';
const MERGE = 'Rajada - Juntar mensagens';
const NODES = [LOG, MERGE];

const OLD_TYPE = "={{ $('Controle Bot - Verificar Cliente').first().json.messageType || 'text' }}";
const NEW_TYPE = "={{ /* " + MARK + " */ $('Controle Bot - Verificar Cliente').first().json.whatsappImageReceived === true ? 'imageMessage' : ($('Controle Bot - Verificar Cliente').first().json.messageType || 'text') }}";

const OLD_IMG = "const isImgV1 = (row) => isInV1(row) && textV1(row) === imgTextV1;";
const NEW_IMG = "// " + MARK + ": imagem com legenda também é imagem (message_type gravado pelo Registrar Entrada).\n"
  + "const isImgV1 = (row) => isInV1(row) && (textV1(row) === imgTextV1 || String(row?.message_type || '') === 'imageMessage');";

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const log = next.nodes.find((n) => n.name === LOG);
  const merge = next.nodes.find((n) => n.name === MERGE);
  if (!log || !merge) throw new Error(`${MARK}: nós ausentes`);
  if (!merge.parameters.jsCode.includes('burst-image-wins-v1')) throw new Error(`${MARK}: precisa da burst-image-wins-v1`);
  const param = log.parameters.bodyParameters.parameters.filter((p) => p.name === 'messageType');
  if (param.length !== 1) throw new Error(`${MARK}: parâmetro messageType encontrado ${param.length} vezes`);
  if (!param[0].value.includes(MARK)) {
    if (param[0].value !== OLD_TYPE) throw new Error(`${MARK}: messageType diferente do esperado`);
    param[0].value = NEW_TYPE;
  }
  if (!merge.parameters.jsCode.includes(MARK)) {
    const n = merge.parameters.jsCode.split(OLD_IMG).length - 1;
    if (n !== 1) throw new Error(`${MARK}: isImgV1 encontrado ${n} vezes`);
    merge.parameters.jsCode = merge.parameters.jsCode.replace(OLD_IMG, () => NEW_IMG);
    new Function('$', '$json', merge.parameters.jsCode);
  }
  return next;
}

module.exports = { MARK, NODES, LOG, MERGE, patchWorkflow };
