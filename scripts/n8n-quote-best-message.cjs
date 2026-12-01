'use strict';

// quote-best-message-v1 (01/12/2026, nó "Dividir mensagens"): ajuste da quote-when-needed-v1.
// Caso real (Vanusa, 01/12 ~14:23): rajada "Precisa de que" / "Onde fica essa lojo" / "Loja" — o robô marcou "Loja",
// que sozinha não diz nada. Regra do dono: na rajada, marcar a mensagem que melhor representa a pergunta respondida,
// que é a PRIMEIRA pergunta de verdade; nunca marcar mensagem curta sem conteúdo ("Loja", "Sim", "ok", "?", emoji,
// "[Imagem recebida]"). Sem pergunta, vale a última mensagem com conteúdo (como antes). Marcar outra mensagem que não
// a atual exige o id dela (vem das linhas da rajada, wa_message_id); sem id confiável, não marca outra.
const MARK = 'quote-best-message-v1';
const NODE = 'Dividir mensagens';
const NODES = [NODE];

const ANCHOR = "  } catch (_) { return { quote: false }; }\n})();";
const BLOCK = String.raw`
// ${MARK}: na rajada, marcar a primeira pergunta de verdade (com id confiável); nunca mensagem curta sem conteúdo.
const quoteTargetV2 = (() => {
  try {
    if (!quoteNeedV1.quote) return null;
    const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const stop = new Set(['sim', 'nao', 'ok', 'okay', 'blz', 'beleza', 'certo', 'ta', 'oi', 'ola', 'opa', 'bom', 'boa', 'dia', 'tarde',
      'noite', 'obrigado', 'obrigada', 'obg', 'vlw', 'valeu', 'loja', 'entendi', 'show', 'top', 'hum', 'hmm', 'aham', 'isso', 'pronto',
      'e', 'ai', 'mas', 'eu', 'tb', 'tambem', 'ja', 'fiz', 'aqui', 'la', 'oie', 'oii']);
    const words = (text) => plain(text).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
    const meaningful = (text) => {
      const t = String(text || '').trim();
      if (!t || /^\[[^\]]*\]$/.test(t)) return false;
      const w = words(t);
      if (!w.length) return false;
      if (w.every((x) => stop.has(x) || /^(?:k+|rs+|ha+|he+|hu+)$/.test(x))) return false;
      return !(w.length === 1 && w[0].length <= 2);
    };
    const question = (text) => /\?/.test(String(text || ''))
      || /\b(?:que|qual|quais|quanto|quantos|quanta|onde|como|quando|tem|teria|pode|posso|podem|precisa|preciso|aceita|aceitam|faz|fazem|vende|vendem|cade|porque|qto|qnto)\b/.test(plain(text));
    const own = { id: inboundWaMessageId, text: quoteNeedV1.text };
    const fallback = meaningful(own.text) ? own : null;
    if (!quoteNeedV1.many) return fallback;
    let rows = [];
    try { rows = $('Rajada - Buscar mensagens').first().json.rows || []; } catch (_) { return fallback; }
    if (!Array.isArray(rows)) return fallback;
    const isIn = (row) => String(row?.direction || '') === 'inbound';
    const ownIdx = rows.findIndex((row) => isIn(row) && String(row?.wa_message_id || '').trim() === inboundWaMessageId);
    if (ownIdx < 0) return fallback;
    let a = ownIdx; let b = ownIdx;
    while (a > 0 && isIn(rows[a - 1])) a -= 1;
    while (b < rows.length - 1 && isIn(rows[b + 1])) b += 1;
    let burstParts = new Set();
    try { burstParts = new Set(String($('Rajada - Juntar mensagens').first().json.burstConversationV1 || '').split('\n').map((s) => s.trim()).filter(Boolean)); } catch (_) {}
    const candidates = rows.slice(a, b + 1)
      .map((row) => ({ id: String(row?.wa_message_id || '').trim(), text: String(row?.message_text || '').trim() }))
      .filter((row) => row.id && row.text && burstParts.has(row.text) && meaningful(row.text));
    if (!candidates.length) return null;
    return candidates.find((row) => question(row.text)) || candidates[candidates.length - 1];
  } catch (_) { return null; }
})();`;

const OLD_ID = "(quoteNeedV1.quote ? inboundWaMessageId : '')";
const NEW_ID = "(quoteTargetV2 ? quoteTargetV2.id : '')";
const OLD_TEXT = "(quoteNeedV1.quote ? quoteNeedV1.text : '')";
const NEW_TEXT = "(quoteTargetV2 ? quoteTargetV2.text : '')";

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchCode(code) {
  if (code.includes(MARK)) return code;
  if (!code.includes('quote-when-needed-v1')) throw new Error(`${MARK}: precisa da quote-when-needed-v1 no fluxo`);
  let next = once(code, ANCHOR, ANCHOR + BLOCK, 'fim do quoteNeedV1');
  next = once(next, OLD_ID, NEW_ID, 'id marcado');
  next = once(next, OLD_TEXT, NEW_TEXT, 'texto marcado');
  new Function('$json', '$', next);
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
