'use strict';

// burst-image-wins-v1 (01/12/2026, nó "Rajada - Juntar mensagens"): defeito do print da PayJoy perdido na rajada.
// Caso real (01/12 ~14:28): o robô pediu o print da PayJoy, a cliente mandou a imagem e, 4 s depois, "Já fiz".
// A rajada fazia a execução da imagem parar (havia mensagem mais nova) e seguia a do texto, que não tem a imagem
// (a Evolution não guarda mensagens; os bytes só existem na execução da imagem). O print nunca era lido.
// Regra nova: numa conversa em que o robô falou da PayJoy nas últimas 24 h, uma imagem sem legenda
// ("[Imagem recebida]") é dona da sua janela de 8 s: a execução DA IMAGEM segue e junta os textos dessa janela;
// as execuções dos textos da janela param. Mensagens depois da janela seguem a regra de sempre (a última responde)
// e não repetem o que a imagem já respondeu. Tudo é decidido só pelos horários gravados, então as duas execuções
// chegam à mesma conclusão (a da imagem lê o histórico 10 s depois dela, quando a janela de 8 s já fechou).
// Sem PayJoy no histórico, sem imagem, imagem com legenda, áudio e rajada só de textos: nada muda.
const MARK = 'burst-image-wins-v1';
const NODE = 'Rajada - Juntar mensagens';
const NODES = [NODE];

const OLD_NEWER = 'if (newerV1) return [];';
const NEW_NEWER = String.raw`// ${MARK}: imagem (print da PayJoy) é dona da janela de 8 s depois dela; a execução da imagem é quem responde.
const imgTextV1 = '[Imagem recebida]';
const isImgV1 = (row) => isInV1(row) && textV1(row) === imgTextV1;
const imgEndV1 = (idx) => {
  let end = idx;
  for (let k = idx + 1; k < rowsV1.length; k++) {
    const row = rowsV1[k];
    if (!isInV1(row) || atV1(row) - atV1(rowsV1[idx]) > 8000) break;
    end = k;
  }
  return end;
};
const imgOwnsV1 = (idx) => {
  if (!isImgV1(rowsV1[idx])) return false;
  const end = imgEndV1(idx);
  if (rowsV1.slice(idx + 1, end + 1).some(isImgV1)) return false;
  const at = atV1(rowsV1[idx]);
  return rowsV1.slice(0, idx).some((row) => !isInV1(row) && /payjoy/i.test(textV1(row))
    && at - atV1(row) >= 0 && at - atV1(row) < 86400000);
};
const imgOwnV1 = sourceV1.whatsappImageReceived === true && !sourceV1.metaAttendance && imgOwnsV1(ownIndexV1);
if (newerV1 && !imgOwnV1) return [];`;

const OLD_PARTS = 'const partsV1 = [];\nfor (const row of rowsV1.slice(startV1, ownIndexV1 + 1)) {';
const NEW_PARTS = String.raw`// ${MARK}: a imagem junta até o fim da janela; texto dentro da janela de uma imagem para; depois dela não repete.
let endV1 = imgOwnV1 ? imgEndV1(ownIndexV1) : ownIndexV1;
for (let k = ownIndexV1 - 1; k >= startV1; k--) {
  if (!imgOwnsV1(k)) continue;
  const end = imgEndV1(k);
  if (!imgOwnV1 && end >= ownIndexV1) return [];
  startV1 = Math.max(startV1, end + 1);
  break;
}
const partsV1 = [];
for (const row of rowsV1.slice(startV1, endV1 + 1)) {`;

const OLD_PASS = "const passV1 = (extra) => [{ json: { burstMergeV1: true, burstConversationV1: '', burstCountV1: 1, ...extra } }];";

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchCode(code) {
  if (code.includes(MARK)) return code;
  once(code, OLD_PASS, OLD_PASS, 'saída da rajada'); // âncora de conferência: formato da saída não muda
  let next = once(code, OLD_NEWER, NEW_NEWER, 'parar se houver mensagem mais nova');
  next = once(next, OLD_PARTS, NEW_PARTS, 'juntar as partes');
  next = once(next, "return passV1({ burstConversationV1: partsV1.join('\\n'), burstCountV1: partsV1.length, burstReasonV1: 'juntou' });",
    "return passV1({ burstConversationV1: partsV1.join('\\n'), burstCountV1: partsV1.length, burstReasonV1: imgOwnV1 ? 'imagem_juntou' : 'juntou' });",
    'retorno juntou');
  new Function('$', '$json', next); // sintaxe
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === NODE);
  if (!node) throw new Error(`${MARK}: nó ${NODE} não encontrado`);
  node.parameters.jsCode = patchCode(node.parameters.jsCode);
  return next;
}

module.exports = { MARK, NODE, NODES, patchWorkflow, patchCode };
