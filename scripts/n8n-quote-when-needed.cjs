'use strict';

// quote-when-needed-v1 (01/12/2026, nó "Dividir mensagens"): regra do dono — responder MARCANDO a mensagem do cliente
// só quando precisa:
//   (a) o cliente mandou mais de uma mensagem antes desta resposta (rajada juntada, burstCountV1 >= 2), ou
//   (b) o cliente escreveu enquanto o robô ainda estava enviando (há mensagem do robô gravada DEPOIS da primeira mensagem
//       do cliente desta sequência — casos Gildson e Daysa, 01/12, que escreveram no meio da lista).
// Marca a mensagem do cliente que esta execução responde (a mais recente), só na primeira mensagem da resposta
// (a mesma regra quoted-customer-question-v2: nunca em imagem/vídeo/localização). Quem já define o que marcar
// (ex.: dúvida de garantia depois da lista) continua mandando. Canal Meta não marca.
const MARK = 'quote-when-needed-v1';
const NODE = 'Dividir mensagens';
const NODES = [NODE];

const ANCHOR = "const savedName = String($json.clienteNome || source.clienteNome || contact.clienteNome || '').trim();";
const BLOCK = String.raw`
// ${MARK}: marcar a mensagem do cliente só quando precisa (mais de uma mensagem, ou escreveu enquanto o robô enviava).
const quoteNeedV1 = (() => {
  try {
    if (source.metaAttendance || !inboundWaMessageId) return { quote: false };
    let control = {}; let burst = {};
    try { control = $('Controle Bot - Aplicar Controle').first().json || {}; } catch (_) {}
    try { burst = $('Rajada - Juntar mensagens').first().json || {}; } catch (_) {}
    const rows = (Array.isArray(control.recentMessages) ? control.recentMessages : [])
      .map((row) => ({ dir: String(row?.direction || '').toLowerCase(), at: Date.parse(String(row?.created_at || '')) || 0, text: String(row?.text ?? row?.message_text ?? '').trim() }))
      .filter((row) => row.at > 0).sort((a, b) => a.at - b.at);
    const ownText = String(source.conversation || control.conversation || '').trim();
    const lastInIdx = rows.map((row) => row.dir).lastIndexOf('inbound');
    if (lastInIdx < 0) return { quote: false };
    // última resposta de verdade do robô: mensagem dele que vem logo depois de uma do cliente, 10 s ou mais depois
    // (o robô sempre espera a rajada de 10 s antes de responder). O que veio antes disso já foi respondido.
    let answeredIdx = -1;
    for (let i = 1; i < lastInIdx; i++) {
      if (rows[i].dir === 'outbound' && rows[i - 1].dir === 'inbound' && rows[i].at - rows[i - 1].at >= 10000) answeredIdx = i;
    }
    const pending = rows.slice(answeredIdx + 1, lastInIdx + 1).filter((row) => row.dir === 'inbound')
      .filter((row) => rows[lastInIdx].at - row.at <= 180000);
    // interrompeu: o robô estava no meio de um envio (mandou algo até 30 s antes e continuou nos 10 s seguintes)
    const interleaved = pending.some((inb) => rows.some((row) => row.dir === 'outbound' && inb.at - row.at >= 0 && inb.at - row.at <= 30000)
      && rows.some((row) => row.dir === 'outbound' && row.at - inb.at > 0 && row.at - inb.at < 10000));
    const many = Number(burst.burstCountV1 || 0) >= 2;
    const text = ownText && !/^\[(?:imagem|audio|áudio|video|vídeo|documento|figurinha)[^\]]*\]$/i.test(ownText) ? ownText : '';
    return { quote: Boolean((many || interleaved) && text), text, many, interleaved };
  } catch (_) { return { quote: false }; }
})();`;

const OLD_QUOTE = [
  "  const replyToWaMessageIdV2 = String(message?.replyToWaMessageId || $json.replyToWaMessageId || '').trim();",
  "  const replyToTextV2 = String(message?.replyToText || $json.replyToText || '').trim();",
].join('\n');
const NEW_QUOTE = [
  `  // ${MARK}: sem marcação vinda de cima, marca a mensagem do cliente quando precisa.`,
  "  const replyToWaMessageIdV2 = String(message?.replyToWaMessageId || $json.replyToWaMessageId || (quoteNeedV1.quote ? inboundWaMessageId : '') || '').trim();",
  "  const replyToTextV2 = String(message?.replyToText || $json.replyToText || (quoteNeedV1.quote ? quoteNeedV1.text : '') || '').trim();",
].join('\n');

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchCode(code) {
  if (code.includes(MARK)) return code;
  let next = once(code, ANCHOR, ANCHOR + BLOCK, 'depois do nome salvo');
  next = once(next, OLD_QUOTE, NEW_QUOTE, 'marcação da primeira mensagem');
  new Function('$json', '$', next); // sintaxe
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
