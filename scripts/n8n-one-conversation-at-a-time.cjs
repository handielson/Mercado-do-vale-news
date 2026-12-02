'use strict';

// one-conversation-at-a-time-v1 (02/12/2026). Caso real: cliente 87 9203-6415, execuções 79177 (lista) e 79178 ("Ah nao é no boleto nao neh").
// A lista saía em ~11 partes (uma a cada ~12 s). A pergunta chegou no meio; a execução da lista continuou TUDO (catalog-finish-send-v1:
// texto novo curto = continua, e as fotos/vídeo da indicação também contam como catálogo) e a execução da pergunta respondeu ao mesmo
// tempo → indicação, fotos, vídeo e o texto da PayJoy se intercalaram.
// Regras:
// 1) "Controle Bot - Registrar Saida" grava no source_node quanto falta do envio em andamento: " [resto N lista L]" (N = itens que faltam,
//    L = partes da lista 🏷️ que faltam). O começo "Controle Bot - Registrar Saida" não muda.
// 2) "Controle Bot - Aplicar mensagem atual", execução antiga: com mensagem nova de verdade do cliente (não é "ok"/emoji/"?"/"cadê" nem
//    continuação da compra), termina só as partes da lista (bloco em andamento) e deixa de fora indicação, fotos, vídeo e pergunta final.
// 3) Execução nova: antes da 1ª mensagem, se outra execução está no meio de um envio para o mesmo cliente (saída há menos de 45 s com o
//    marcador), espera esse envio acabar (≈14 s por parte que falta, no máximo 150 s) e só então responde. Uma conversa por vez.
const MARK = 'one-conversation-at-a-time-v1';
const APPLY = 'Controle Bot - Aplicar mensagem atual';
const LOG = 'Controle Bot - Registrar Saida';
const NODES = [APPLY, LOG];

const SOURCE_EXPR = "={{'Controle Bot - Registrar Saida' + ($('Dividir mensagens').isExecuted && Number($json.messageIndex) > 0 && $('Dividir mensagens').all().some(i => Number(i.json.messageIndex) > Number($json.messageIndex)) ? ' [resto ' + $('Dividir mensagens').all().filter(i => Number(i.json.messageIndex) > Number($json.messageIndex)).length + ' lista ' + $('Dividir mensagens').all().filter(i => Number(i.json.messageIndex) > Number($json.messageIndex) && i.json.messageType !== 'image' && String(i.json.message || '').includes('🏷️') && !String(i.json.message || '').includes('⭐')).length + ']' : '')}}";

// texto novo "de verdade" (não é confirmação curta, "?", "cadê", "por favor"): 12+ letras/números e não continua a compra.
const SUBSTANTIVE_FN = String.raw`const substantiveNewTextV1 = (normalizedText, continues) => !continues && String(normalizedText || '').replace(/[^a-z0-9]/g, '').length >= 12;
const listPartItemV1 = (item) => String(item?.messageType || '') !== 'image' && String(item?.message || '').includes('🏷️') && !String(item?.message || '').includes('⭐');`;

const OLD_FINISH = "    if (catalogItemV1 && !cancelsV344 && latestTextV344.replace(/[^a-z0-9]/g, '').length <= 25) return true;";
const NEW_FINISH = `    // ${MARK}: com pergunta nova de verdade no meio, termina só as partes da lista; indicação, fotos, vídeo e pergunta final ficam de fora.
    if (catalogItemV1 && !cancelsV344 && latestTextV344.replace(/[^a-z0-9]/g, '').length <= 25)
      return !substantiveNewTextV1(latestTextV344, continuesPhoneShoppingV344) || listPartItemV1(originalV344);`;

const OLD_RETURN = 'return originals\n  .filter((item, index) => {';
const NEW_RETURN = String.raw`${SUBSTANTIVE_FN}
// ${MARK}: outra execução ainda está enviando para este cliente → a 1ª mensagem desta espera o envio dela acabar.
const holdMsV1 = (() => {
  try {
    const first = originals[0]?.json || {};
    if ((Number(first.messageIndex) || 0) !== 1) return 0;
    try { if ($('switc Mensagens').first().json.metaAttendance) return 0; } catch (_) {}
    const rows = Array.isArray(checks[0]?.json?.rows) ? checks[0].json.rows : [];
    const ownId = String(first.inboundWaMessageId || '').trim();
    const at = (row) => Date.parse(String(row?.created_at || '')) || 0;
    const ownRow = rows.find((row) => String(row?.direction || '') === 'inbound' && String(row?.wa_message_id || '').trim() === ownId);
    const lastOut = [...rows].reverse().find((row) => String(row?.direction || '') === 'outbound');
    if (!ownId || !ownRow || !lastOut) return 0;
    const mark = String(lastOut.source_node || '').match(/^Controle Bot - Registrar Saida \[resto (\d+) lista (\d+)\]/);
    const age = Date.now() - at(lastOut);
    if (!mark || age < 0 || age > 45000 || at(lastOut) < at(ownRow) - 180000) return 0;
    const ownText = String(ownRow.message_text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const continues = /\b(?:foto|fotos|imagem|imagens|preco|precos|valor|valores|celular|celulares|smartphone|smartphones|modelo|modelos|lista|catalogo|opcoes|redmi|xiaomi|poco|realme|iphone|samsung|note)\b/.test(ownText);
    if (/\b(?:cancela|cancelar|desista|desisti|esquece|nao quero|pare|parar)\b/.test(ownText)) return 0;
    const left = substantiveNewTextV1(ownText, continues) ? Number(mark[2]) : Number(mark[1]);
    return left > 0 ? Math.min(150000, Math.max(0, left * 14000 + 4000 - age)) : 0;
  } catch (_) { return 0; }
})();
const resultV1 = originals
  .filter((item, index) => {`;

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchApply(code) {
  if (code.includes(MARK)) return code;
  for (const name of ['const checks = $input.all();', 'const originals = ', 'catalog-finish-send-v1', 'const continuesPhoneShoppingV344']) if (!code.includes(name)) throw new Error(`${MARK}: ${name} ausente`);
  let next = once(code, OLD_FINISH, NEW_FINISH, 'catalog-finish-send-v1');
  next = once(next, OLD_RETURN, NEW_RETURN, 'return originals');
  if (!/\n  \.map\(\(item\) => \(\{ json: item\.json \}\)\);\s*$/.test(next)) throw new Error(`${MARK}: fim do código inesperado`);
  next = next.replace(/\s*$/, '\n') + `// ${MARK}: espera fora do filtro; sem espera a saída continua síncrona.
if (holdMsV1 > 0) return new Promise((resolve) => setTimeout(() => resolve(resultV1), holdMsV1));
return resultV1;
`;
  new Function('$', '$json', '$input', '$getWorkflowStaticData', next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const get = (name) => { const node = next.nodes.find((n) => n.name === name); if (!node) throw new Error(`${MARK}: nó ${name} não encontrado`); return node; };
  get(APPLY).parameters.jsCode = patchApply(get(APPLY).parameters.jsCode);
  const param = get(LOG).parameters.bodyParameters.parameters.find((p) => p.name === 'sourceNode');
  if (!param) throw new Error(`${MARK}: sourceNode ausente`);
  if (param.value !== SOURCE_EXPR) {
    if (param.value !== 'Controle Bot - Registrar Saida') throw new Error(`${MARK}: sourceNode inesperado`);
    param.value = SOURCE_EXPR;
  }
  return next;
}

module.exports = { MARK, NODES, APPLY, LOG, SOURCE_EXPR, patchWorkflow, patchApply };
