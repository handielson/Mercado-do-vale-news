'use strict';
// conversa-escolha-entrega-v1 (26/12/2026, dono: "Temos que corrigir todos os pontos"). Conversa real: execuções 83683 a 83703.
// 1. "quero essa a 17" virava o nº 17 da lista; com um A17 na lista, o robô pergunta qual dos dois.
// 2. "Não um a 17" era lido só como "não"; agora já mostra o modelo citado.
// 3. "S" vale como "sim".
// 4. "Receber" / "Em casa" vale como entrega (é o que o próprio robô oferece).
// 5. "S" + "N 40" confirma o endereço e guarda o número; não pergunta o número de novo.
// 6. "Azul" + "Essa" segundos depois: só a primeira execução responde, sem mandar o card duas vezes.
// 1 a 5 ficam no nó compartilhado (WhatsApp e Facebook/Instagram). O 6 é da rajada do WhatsApp; no Meta a fila da API já responde uma de cada vez.
const MARK = 'conversa-escolha-entrega-v1';
const POS = 'Vendas - Verificar Pos Lista';
const RAJADA = 'Rajada - Juntar mensagens';
const ENVIO = 'Controle Bot - Aplicar mensagem atual';
const NODES = [POS, RAJADA, ENVIO];

// Código de modelo (letra + número: A17, C73) citado na mensagem → { pick } certo, { ask } quando também é o nº de outro item da lista.
const modeloCitado = function modeloCitadoV1(normalized, options, ctx) {
  const list = Array.isArray(options) ? options : [];
  if (list.length < 2) return null;
  const words = String(normalized || '').split(' ').filter(Boolean);
  const byNumber = (n) => list.find((o, i) => Number(o?.number || i + 1) === n) || null;
  const numberOf = (o) => Number(o?.number || list.indexOf(o) + 1);
  const key = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/);
  if (ctx?.asked && /^(?:(?:e|eh|quero|sim) )*(?:o |a )?primeir[oa]$/.test(normalized) && byNumber(ctx.asked.model)) return { pick: ctx.asked.model };
  if (ctx?.asked && /^(?:(?:e|eh|quero|sim) )*(?:o |a )?segund[oa]$/.test(normalized) && byNumber(ctx.asked.number)) return { pick: ctx.asked.number };
  const found = new Map();
  for (let i = 0; i < words.length; i++) {
    let letter = '', digits = '', before = '', after = '', attached = false;
    const joined = words[i].match(/^([a-z])(\d{1,3})$/);
    if (joined) { [, letter, digits] = joined; before = words[i - 1] || ''; after = words[i + 1] || ''; attached = true; }
    else if (/^[a-z]$/.test(words[i]) && /^\d{1,3}$/.test(words[i + 1] || '')) { letter = words[i]; digits = words[i + 1]; before = words[i - 1] || ''; after = words[i + 2] || ''; }
    else continue;
    if (/^[neosd]$/.test(letter) || /^(?:numero|opcao|item|n)$/.test(before)) continue;
    if (/^(?:reais|real|mil|x|vezes|parcelas|gb|g|mb|cm|km|anos|dias|horas|h|unidades?|pessoas?)$/.test(after)) continue;
    const code = letter + digits;
    const hits = list.filter((o) => key(o?.name).includes(code));
    if (hits.length !== 1) continue;
    const other = byNumber(Number(digits));
    const sure = attached || letter !== 'a' || !other || other === hits[0]
      || /^(?:um|uma|o|do|no|pelo|esse|este|samsung|galaxy|modelo|celular|aparelho)$/.test(before)
      || (ctx?.rejects && Number(ctx.selected || 0) === Number(digits))
      || (ctx?.asked && ctx.asked.model === numberOf(hits[0]));
    found.set(code, sure ? { pick: numberOf(hits[0]) } : { ask: { model: numberOf(hits[0]), number: Number(digits) } });
  }
  return found.size === 1 ? [...found.values()][0] : null;
};

// "S N 40", "sim, número 40 casa", "n 40" → { yes, number }.
const numeroNaConfirmacao = function numeroNaConfirmacaoV1(normalized) {
  const m = String(normalized || '').match(/^(sim|s+|isso|correto|correta|certo|certa|confere|confirmo|esta certo|esta correta|ta certo|pode ser)?\s*(?:e\s+)?(?:(?:o|a)\s+)?(?:(?:numero|num|nr|n|no|casa)\s+(?:da casa\s+)?(?:e\s+|eh\s+)?)?(\d{1,5}) ?([a-z])?(?:\s+((?:casa|ap|apt|apto|apartamento|bloco|bl|fundos|quadra|qd|lote|lt|perto|proximo|ao lado|em frente)\b.*))?$/);
  return m ? { yes: Boolean(m[1]), number: m[2] + (m[3] ? m[3].toUpperCase() : '') + (m[4] ? ', ' + m[4] : '') } : null;
};

const TROCAS_POS = [
  ["const text = String(source.conversation || source.text || '').trim();\nconst normalized = normalize(text);",
    `const text = String(source.conversation || source.text || '').trim();
// ${MARK}: "S" / "ss" = "sim".
const normalizedBaseV1 = normalize(text);
const normalized = /^(?:s+|sim+)$/.test(normalizedBaseV1) ? 'sim' : normalizedBaseV1;`],
  ["const deliveryChoice = () => fulfillmentChoiceV2('entrega|entregar|delivery|motoboy|mandar|enviar')\n",
    `const deliveryChoice = () => (fulfillmentChoiceV2('entrega|entregar|delivery|motoboy|mandar|enviar')
  // ${MARK}: o robô oferece "receber em casa"; a resposta "receber" / "em casa" é entrega.
  || (fulfillmentChoiceV2('receber|recebo|casa') && !/\\b(?:quando|quanto tempo|que dia|que horas|demora)\\b/.test(normalized)))
`],
  ["  && !fulfillmentChoiceV2('entrega|entregar|delivery|motoboy|mandar|enviar');",
    "  && !fulfillmentChoiceV2('entrega|entregar|delivery|motoboy|mandar|enviar|casa');"],
  ['const collectionIsInterruptionV1 = collectingFieldV1 && !collectionHasLocationV1 && !metaAddressPaymentConfirmationV1\n',
    `// ${MARK}: resposta direta ao "esse endereço está correto?", com ou sem o número da casa junto.
const numeroNaConfirmacaoV1 = ${numeroNaConfirmacao.toString()};
const addressNumberReplyV1 = activeState?.step === 'awaiting_delivery_address_confirmation' && Object.keys(activeState.orderDraft?.deliveryAddress || {}).length
  ? numeroNaConfirmacaoV1(normalized) : null;
const addressPlainReplyV1 = activeState?.step === 'awaiting_delivery_address_confirmation'
  && /^(?:sim|isso|correto|correta|certo|certa|confere|confirmo|esta certo|esta correta|ta certo|pode ser|nao|errado|errada|nao confere)$/.test(normalized);
const collectionIsInterruptionV1 = collectingFieldV1 && !collectionHasLocationV1 && !metaAddressPaymentConfirmationV1 && !addressNumberReplyV1 && !addressPlainReplyV1
`],
  ['$/.test(normalized) || metaAddressPaymentConfirmationV1;', '$/.test(normalized) || metaAddressPaymentConfirmationV1 || Boolean(addressNumberReplyV1?.yes);'],
  ['    delete activeState.orderDraft.deliveryFreight;\n    activeState.updatedAt = new Date(now).toISOString();\n    const retryV401 =',
    '    delete activeState.orderDraft.deliveryFreight;\n    delete activeState.orderDraft.deliveryNumberComplement;\n    activeState.updatedAt = new Date(now).toISOString();\n    const retryV401 ='],
  ['  if (!confirmsAddressV401) {\n    const addressV401 = activeState.orderDraft?.deliveryAddress || {};\n',
    `  if (addressNumberReplyV1) activeState.orderDraft = { ...activeState.orderDraft, deliveryNumberComplement: addressNumberReplyV1.number };
  if (!confirmsAddressV401) {
    const addressV401 = { ...(activeState.orderDraft?.deliveryAddress || {}), ...(activeState.orderDraft?.deliveryNumberComplement ? { number: activeState.orderDraft.deliveryNumberComplement } : {}) };
    if (addressNumberReplyV1) {
      activeState.updatedAt = new Date(now).toISOString();
      return [{ json: { ...source, salesPostListHandled: true, salesPostListStep: activeState.step, orderDraft: activeState.orderDraft,
        output: 'Anotei o número ' + addressNumberReplyV1.number + '. 😊' + lineBreak + addressText(addressV401) + lineBreak + lineBreak + 'Esse endereço está correto? Responda sim ou não.' } }];
    }
`],
  ["  if (hasSelectedProductV401) {\n    activeState.step = 'awaiting_delivery_number_complement';\n",
    `  if (hasSelectedProductV401 && activeState.orderDraft.deliveryNumberComplement) {
    // ${MARK}: o número já veio; vai direto para o pagamento.
    activeState.step = metaSalesV1 && ['pix', 'cash'].includes(activeState.orderDraft?.paymentMethod) ? 'awaiting_order_confirmation' : 'awaiting_payment_method';
    const requoteV1 = await guardDraftQuote();
    if (requoteV1) return requoteV1;
    return [{ json: { ...source, salesPostListHandled: true, salesPostListStep: activeState.step, orderDraft: activeState.orderDraft,
      output: 'Endereço confirmado. 😊' + lineBreak + addressText({ ...addressV401, number: activeState.orderDraft.deliveryNumberComplement }) + lineBreak + lineBreak
        + deliveryPolicyLineV401(freightV401) + lineBreak + lineBreak
        + (activeState.step === 'awaiting_order_confirmation' ? orderSummary(activeState.orderDraft) : paymentPrompt()) } }];
  }
  if (hasSelectedProductV401) {
    activeState.step = 'awaiting_delivery_number_complement';
`],
  // declaração de função: o passo do endereço, mais acima, também usa.
  ['const guardDraftQuote = async () => {\n', 'async function guardDraftQuote() {\n'],
  ['const hasOrderDraft = Boolean(activeState?.orderDraft?.productId);\n',
    `// ${MARK}: "a 17" pode ser o A17 ou o nº 17; e "não, um A17" já é um pedido novo.
const modeloCitadoV1 = ${modeloCitado.toString()};
const choiceActionV1 = ['', 'indefinido', 'escolher_item', 'selecionar_item_lista', 'pedir_foto'].includes(String(source.salesFlowAction || '').trim());
const choiceStepV1 = activeState?.flow === 'sales_post_list'
  && ['awaiting_product_choice', 'awaiting_color', 'awaiting_memory', 'awaiting_purchase_confirmation'].includes(String(activeState?.step || ''));
const choiceRejectsV1 = activeState?.step === 'awaiting_purchase_confirmation' && /^(?:nao|ainda nao|quero outro)\\b/.test(normalized);
const modelChoiceV1 = choiceStepV1 && choiceActionV1 ? modeloCitadoV1(normalized, activeState.options, { asked: activeState.modelNumberAskedV1,
  rejects: choiceRejectsV1, selected: activeState.selectedOptionNumber }) : null;
const choiceAiNumberV1 = ['escolher_item', 'selecionar_item_lista'].includes(String(source.salesFlowAction || '').trim()) ? Number(source.salesFlowItemNumber || 0) : 0;
// O item da IA só vale contra um "não" se a mensagem citar o nome ou o número dele.
const choiceNamedV1 = (() => { const o = (activeState?.options || []).find((x, i) => Number(x?.number || i + 1) === choiceAiNumberV1); const w = normalized.split(' ');
  return Boolean(o) && (w.includes(String(choiceAiNumberV1)) || normalize(o.name).split(' ').filter((k) => /\\d/.test(k) || k.length > 3).some((k) => w.includes(k))); })();
const choiceNewItemV1 = Number(modelChoiceV1?.pick || 0)
  || (choiceAiNumberV1 > 0 && choiceAiNumberV1 !== Number(activeState?.selectedOptionNumber || 0) && choiceNamedV1 ? choiceAiNumberV1 : 0);
if (choiceRejectsV1 && (choiceNewItemV1 || modelChoiceV1?.ask)) {
  activeState.step = 'awaiting_product_choice';
  delete activeState.orderDraft;
  delete activeState.selectedOptionNumber;
  delete activeState.selectedColor;
  delete activeState.selectedOptionSummarySentV245;
  activeState.updatedAt = new Date(now).toISOString();
}
if (modelChoiceV1?.ask) {
  const askOptionV1 = (n) => { const o = activeState.options.find((x, i) => Number(x?.number || i + 1) === n) || {}; return '*' + [o.name, o.memory].filter(Boolean).join(' ') + '* (nº ' + n + ')'; };
  activeState.modelNumberAskedV1 = modelChoiceV1.ask;
  activeState.step = 'awaiting_product_choice';
  activeState.updatedAt = new Date(now).toISOString();
  return [{ json: { ...source, salesPostListHandled: true, salesPostListStep: activeState.step,
    output: withGreeting('Só para eu não errar 😊' + lineBreak + 'Você quer qual?' + lineBreak + lineBreak
      + '📱 ' + askOptionV1(modelChoiceV1.ask.model) + lineBreak + '📱 ' + askOptionV1(modelChoiceV1.ask.number)) } }];
}
if (modelChoiceV1?.pick) delete activeState.modelNumberAskedV1;
const hasOrderDraft = Boolean(activeState?.orderDraft?.productId);
`],
  ["const aiAction = String(source.salesFlowAction || '').trim();\nconst aiSelectedNumber = Number(source.salesFlowItemNumber || 0);\n",
    `const aiAction = modelChoiceV1?.pick && String(source.salesFlowAction || '').trim() !== 'pedir_foto' ? 'escolher_item' : String(source.salesFlowAction || '').trim();
const aiSelectedNumber = Number(modelChoiceV1?.pick || source.salesFlowItemNumber || 0);
`],
  ['  ...(Array.isArray(source.salesFlowItemNumbers) ? source.salesFlowItemNumbers : []),\n',
    '  ...(!modelChoiceV1?.pick && Array.isArray(source.salesFlowItemNumbers) ? source.salesFlowItemNumbers : []),\n'],
];
const TROCAS_RAJADA = [
  ['const newerV1 = rowsV1.slice(ownIndexV1 + 1).find((row) => isInV1(row) && textV1(row)\n',
    `// ${MARK}: "essa" logo depois da escolha ("Azul" / "Essa") só reforça; quem responde é a execução da escolha, uma vez só.
const reinforcesV1 = (i) => {
  const plain = (row) => textV1(row).normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\\s]/g, ' ').replace(/\\s+/g, ' ').trim();
  const weak = (row) => /^(?:ess[ea]|est[ea]|isso)(?: (?:mesm[oa]|ai|aqui|cor))*$/.test(plain(row));
  if (i < 1 || !isInV1(rowsV1[i]) || !weak(rowsV1[i])) return false;
  const prev = rowsV1[i - 1];
  if (!isInV1(prev) || !textV1(prev) || atV1(rowsV1[i]) - atV1(prev) > 30000) return false;
  if (String(prev?.message_type || '') === 'imageMessage' || /[?\\[]/.test(textV1(prev)) || textV1(prev).length > 40
    || /^(?:oi+|ola|opa|bom dia|boa tarde|boa noite|tudo bem)\\b/.test(plain(prev))) return false;
  return weak(prev) ? reinforcesV1(i - 1) : true;
};
if (reinforcesV1(ownIndexV1)) return [];
const newerV1 = rowsV1.slice(ownIndexV1 + 1).find((row) => isInV1(row) && textV1(row) && !reinforcesV1(rowsV1.indexOf(row))
`],
];
const TROCAS_ENVIO = [['|aguardo|pode ser|isso)[\\s!.,?]*)+$/', '|aguardo|pode ser|isso|ess[ea]|est[ea]|mesm[oa])[\\s!.,?]*)+$/']];

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  for (const [nome, trocas] of [[POS, TROCAS_POS], [RAJADA, TROCAS_RAJADA], [ENVIO, TROCAS_ENVIO]]) {
    const achados = next.nodes.filter((n) => n.name === nome);
    if (achados.length !== 1) throw Error(`${MARK}: nó ${nome} (${achados.length})`);
    const p = achados[0].parameters;
    if (p.jsCode.includes(MARK)) continue;
    for (const [de, para] of trocas) {
      const n = p.jsCode.split(de).length - 1;
      if (n !== 1) throw Error(`${MARK}: âncora (${n}) em ${nome}: ${de.slice(0, 70)}`);
      p.jsCode = p.jsCode.replace(de, () => para);
    }
    if (nome === ENVIO) p.jsCode = p.jsCode.trimEnd() + `\n// ${MARK}: "essa" / "esse mesmo" não derruba a resposta da escolha.`;
  }
  return next;
}
module.exports = { patchWorkflow, NODES, MARK, modeloCitado, numeroNaConfirmacao };
