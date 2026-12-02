'use strict';

// finish-then-answer-v1 (02/12/2026), em cima do one-conversation-at-a-time-v1. Caso real: cliente 87 9998-7571, execuções 79183/79184.
// 79183 mandou "não temos esse modelo" + a lista + a indicação do Realme C73. Na última peça (o vídeo da indicação) a cliente perguntou
// "É o iPhone só me interessa, o de 256 gigas, tá por quanto?" → o vídeo foi cortado (catalog-finish-send-v1: texto novo longo
// interrompe). 79184 montou a MESMA resposta (não temos + lista inteira de novo); a 1ª peça era igual à enviada há 3 min e o
// burst-dedupe/recent-dup-v2 descartou → o laço de envio parou e a pergunta ficou sem resposta.
// Regras:
// 1) "Controle Bot - Aplicar mensagem atual": envio de catálogo/indicação em andamento termina inteiro (lista, indicação, fotos e
//    vídeo), qualquer que seja a mensagem nova (menos cancelamento e atendimento humano). A resposta nova espera (regra 2).
// 2) A resposta nova espera tudo o que falta do envio da outra execução ([resto N]), ≈14 s por peça, no máximo 200 s.
// 3) "Vendas - Contexto Produtos": modelo pedido que não temos, quando a lista "não encontrei esse modelo / o que temos hoje" já foi
//    enviada a este cliente nos últimos 30 min → resposta curta "não temos o X", sem mandar a lista de novo.
const MARK = 'finish-then-answer-v1';
const APPLY = 'Controle Bot - Aplicar mensagem atual';
const CONTEXTO = 'Vendas - Contexto Produtos';
const NODES = [APPLY, CONTEXTO];

const A_OLD1 = "    if (catalogItemV1 && !cancelsV344 && latestTextV344.replace(/[^a-z0-9]/g, '').length <= 25)\n      return !substantiveNewTextV1(latestTextV344, continuesPhoneShoppingV344) || listPartItemV1(originalV344);";
const A_NEW1 = `    // ${MARK}: envio de catálogo/indicação em andamento termina inteiro (a resposta nova espera); só cancelamento interrompe.
    if (catalogItemV1 && !cancelsV344) return true;`;
const A_OLD2 = 'const left = substantiveNewTextV1(ownText, continues) ? Number(mark[2]) : Number(mark[1]);';
const A_NEW2 = `const left = Number(mark[1]); // ${MARK}: a outra execução termina tudo o que falta`;
const A_OLD3 = 'return left > 0 ? Math.min(150000, Math.max(0, left * 14000 + 4000 - age)) : 0;';
const A_NEW3 = 'return left > 0 ? Math.min(200000, Math.max(0, left * 14000 + 4000 - age)) : 0;';

const C_OLD = '      const text = deterministicCatalogOutputV322;\n      if (!text || !modelTokensMissingV1.length) return text;';
const C_NEW = String.raw`      const text = deterministicCatalogOutputV322;
      // ${MARK}: modelo que não temos pedido de novo logo depois da lista "não encontrei / o que temos hoje" → resposta curta, sem lista.
      try {
        if (text && salesAvailabilityStatusV322 === 'requested_model_not_confirmed_with_alternatives' && unavailableRequestedDevice && requestedDeviceModelQuery) {
          const plainV1 = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
          const sentListV1 = (Array.isArray(base.recentMessages) ? base.recentMessages : []).some((row) => String(row?.direction || '') === 'outbound'
            && /nao encontrei esse modelo no estoque atual/.test(plainV1(row?.text ?? row?.message_text))
            && Date.now() - (Date.parse(String(row?.created_at || '')) || 0) <= 30 * 60 * 1000);
          if (sentListV1) {
            const labelV1 = String(requestedDeviceModelLabel || requestedDeviceModelQuery).trim().split(/\s+/)
              .map((w) => /^iphone$/i.test(w) ? 'iPhone' : /^\d+\s*(?:gb|tb)$/i.test(w) ? w.toUpperCase().replace(/\s+/g, '') : /^\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
              .join(' ').replace(/\b(\d+)\s+(GB|TB)\b/g, '$1$2');
            return 'No momento não temos o ' + labelV1 + ' em estoque 😕[[BR]]Os celulares disponíveis hoje são os da lista que te mandei acima. Quer que eu te indique algum deles? 😊';
          }
        }
      } catch (_) {}
      if (!text || !modelTokensMissingV1.length) return text;`;

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchApply(code) {
  if (code.includes(MARK)) return code;
  if (!code.includes('one-conversation-at-a-time-v1')) throw new Error(`${MARK}: precisa do one-conversation-at-a-time-v1 antes`);
  let next = once(code, A_OLD1, A_NEW1, 'fim do catálogo');
  next = once(next, A_OLD2, A_NEW2, 'quanto falta');
  next = once(next, A_OLD3, A_NEW3, 'limite da espera');
  new Function('$', '$json', '$input', '$getWorkflowStaticData', next);
  return next;
}

function patchContexto(code) {
  if (code.includes(MARK)) return code;
  for (const name of ['const unavailableRequestedDevice =', 'const salesAvailabilityStatusV322 =', 'const requestedDeviceModelLabel =']) if (!code.includes(name)) throw new Error(`${MARK}: ${name} ausente`);
  const next = once(code, C_OLD, C_NEW, 'deterministicCatalogOutput');
  new Function('$', '$json', '$input', '$getWorkflowStaticData', next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const get = (name) => { const node = next.nodes.find((n) => n.name === name); if (!node) throw new Error(`${MARK}: nó ${name} não encontrado`); return node; };
  get(APPLY).parameters.jsCode = patchApply(get(APPLY).parameters.jsCode);
  get(CONTEXTO).parameters.jsCode = patchContexto(get(CONTEXTO).parameters.jsCode);
  return next;
}

module.exports = { MARK, NODES, APPLY, CONTEXTO, patchWorkflow };
