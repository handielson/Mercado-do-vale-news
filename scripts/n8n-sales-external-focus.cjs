'use strict';

// sales-external-focus-v1 (07/12/2026, pedido do dono; casos finais 1939 e 9159).
// Oferta de UM aparelho que sai por fora do fluxo do robô (Vera pelo painel, card do coordenador, equipe à mão) agora grava o
// aparelho em foco no estado do robô pela API (services/botFocusOffer.cjs): conversation_state.salesPostList com 1 opção, o
// mesmo estado que o card do aparelho (salesOfferCardV1 / sales-recommendation-top-v1) deixa no "Vendas - Contexto Produtos".
// Faltava o robô saber responder curto a esse estado (nem o card do próprio robô respondia "Preto": caía em
// "Não encontrei esse número na lista"). No "Vendas - Verificar Pos Lista", com 1 opção esperando a escolha:
// - cor em estoque ("Preto", "o roxo", "amarela") → escolhe a opção 1 e segue o passo de depois da cor
//   (escassez, entrega/retirada e "Posso separar o seu? … *SIM*");
// - cor que não existe em estoque → avisa e mostra as cores disponíveis;
// - "sim", "quero", "esse" com a cor pendente (externalFocusV1.aguardando = 'cor' ou a última mensagem perguntou a cor) →
//   pergunta a cor (2+ cores) ou usa a única;
// - pedido novo e explícito (lista, outro modelo, memória, preço, foto, pagamento, entrega, nova_busca) segue o fluxo de hoje.
// - o estado com externalFocusV1 não é apagado pelo sales-list-delivered-v1 (a oferta já saiu; nem sempre tem "à vista no pix").
// O estado com aguardando 'confirmacao' já chega em awaiting_purchase_confirmation (o "sim" segue a confirmação de hoje).
const MARK = 'sales-external-focus-v1';
const POS = 'Vendas - Verificar Pos Lista';
const NODES = [POS];

const ANCHOR_BLOCK = 'const selectedNumber = requestedQuantity\n';
const ANCHOR_CHAIN = '|| deterministicBareListNumberV416 ||';
// sales-list-delivered-v1 apaga estado de lista recém-criado sem "à vista no pix" no histórico; o foco externo só é gravado
// depois que a mensagem saiu (Evolution aceitou), e a oferta da Vera/equipe nem sempre tem essa frase.
const ANCHOR_DELIVERED = "  if (listStateV1?.flow === 'sales_post_list' && listStateV1?.step === 'awaiting_product_choice'\n";
const NEW_DELIVERED = "  if (listStateV1?.flow === 'sales_post_list' && listStateV1?.step === 'awaiting_product_choice' && !listStateV1?.externalFocusV1 // " + MARK + "\n";

const BLOCK = String.raw`// ${MARK}: resposta curta ao aparelho em foco (1 opção no estado, vinda do card do robô ou da oferta por fora do fluxo).
let focusSingleNumberV1 = 0;
const focusSingleReplyV1 = (() => {
  try {
    if (activeState?.flow !== 'sales_post_list' || activeState?.step !== 'awaiting_product_choice') return null;
    if (!Array.isArray(activeState.options) || activeState.options.length !== 1) return null;
    if (source.metaAttendance || activeState.payjoyCatalogModeV1 || aiAction === 'nova_busca') return null;
    const optF = activeState.options[0];
    const wordsF = normalized.split(' ').filter(Boolean);
    if (!wordsF.length || wordsF.length > 6 || /\d/.test(normalized)) return null;
    if (/\b(?:lista|catalogo|todos|todas|outros?|outras?|opcoes|modelos?|celulares|quais|preco|precos|valor|valores|foto|fotos|imagem|video|link|garantia|parcel\w*|cartao|pix|dinheiro|boleto|entrega|entregar|retirar|retirada|payjoy|memoria|gb|camera|bateria|tela|redmi|poco|xiaomi|realme|samsung|motorola|iphone|oukitel|infinix|tecno)\b/.test(normalized)) return null;
    const baseF = { preta: 'preto', pretas: 'preto', pretos: 'preto', branca: 'branco', brancas: 'branco', brancos: 'branco', azuis: 'azul',
      verdes: 'verde', roxa: 'roxo', roxas: 'roxo', roxos: 'roxo', cinzas: 'cinza', dourada: 'dourado', douradas: 'dourado', dourados: 'dourado',
      amarela: 'amarelo', amarelas: 'amarelo', amarelos: 'amarelo', rosas: 'rosa', vermelha: 'vermelho', vermelhas: 'vermelho', vermelhos: 'vermelho',
      prateado: 'prata', prateada: 'prata', titanio: 'titanio', lilas: 'lilas' };
    const keyF = (value) => { const k = normalize(value); return baseF[k] || k; };
    const seenF = new Set();
    const stockF = (Array.isArray(optF.colors) ? optF.colors : []).filter((c) => {
      const k = keyF(c?.color);
      if (!k || seenF.has(k) || (c.stock !== undefined && c.stock !== null && !(Number(String(c.stock).replace(',', '.')) > 0))) return false;
      seenF.add(k); return true;
    });
    const textKeysF = wordsF.map(keyF);
    const hitF = stockF.find((c) => { const k = keyF(c.color); return textKeysF.includes(k) || (k.includes(' ') && (' ' + textKeysF.join(' ') + ' ').includes(' ' + k + ' ')); });
    if (hitF) { focusSingleNumberV1 = Number(optF.number || 1); return null; }
    const colorsLineF = '🎨 ' + joinPt(stockF.map((c) => titleCase(c.color)));
    const knownF = ['preto', 'branco', 'azul', 'verde', 'roxo', 'rosa', 'cinza', 'prata', 'dourado', 'amarelo', 'vermelho', 'laranja', 'grafite',
      'titanio', 'lilas', 'bege', 'marrom', 'menta', 'coral', 'violeta', 'lavanda', 'champagne', 'bronze', 'cobre', 'creme', 'vinho', 'turquesa'];
    const otherF = textKeysF.find((k) => knownF.includes(k));
    const replyF = (message) => [{ json: { ...source, salesPostListHandled: true, salesPostListStep: activeState.step,
      externalFocusReplyV1: true, output: withGreeting(message) } }];
    if (otherF && stockF.length) {
      activeState.updatedAt = new Date(now).toISOString();
      return replyF('No momento não temos o ' + optF.name + ' na cor ' + titleCase(otherF) + ' 😕' + lineBreak + 'Cores disponíveis:' + lineBreak + colorsLineF
        + lineBreak + 'Qual você prefere?');
    }
    const yesF = /^(?:sim|s|ss|sss|quero|esse|essa|isso|pode|pode ser|ok|blz|beleza|bora|fechado|gostei|vou querer|perfeito|claro|aham|uhum)(?: (?:sim|quero|esse|essa|esse ai|mesmo|ele|ela|por favor|pfv|pf|claro|pode|isso|ai|obrigad[ao]))*$/.test(normalized);
    if (!yesF || !stockF.length) return null;
    const recentF = Array.isArray(source.recentMessages) ? source.recentMessages : [];
    let lastOutF = null;
    for (let i = recentF.length - 1; i >= 0; i--) if (String(recentF[i]?.direction || '') === 'outbound') { lastOutF = recentF[i]; break; }
    const askedColorF = activeState.externalFocusV1?.aguardando === 'cor'
      || /\b(?:cor que voce prefere|qual cor|qual a cor|qual das cores|quais cores)\b/.test(normalize(lastOutF?.text ?? lastOutF?.message_text ?? ''));
    if (!askedColorF) return null;
    if (stockF.length === 1) { focusSingleNumberV1 = Number(optF.number || 1); return null; }
    activeState.updatedAt = new Date(now).toISOString();
    return replyF('Qual cor você prefere? 😊' + lineBreak + colorsLineF);
  } catch (_) { return null; }
})();
if (focusSingleReplyV1) return focusSingleReplyV1;
`;

const replace1 = (text, oldText, newText, label) => {
  if (text.split(oldText).length !== 2) throw new Error(MARK + ' ' + label + ': âncora não encontrada (ou repetida)');
  return text.replace(oldText, () => newText);
};

function patchCode(code) {
  if (code.includes(MARK)) return code;
  let next = replace1(code, ANCHOR_BLOCK, BLOCK + ANCHOR_BLOCK, 'bloco');
  next = replace1(next, ANCHOR_CHAIN, '|| deterministicBareListNumberV416 || focusSingleNumberV1 ||', 'seleção');
  next = replace1(next, ANCHOR_DELIVERED, NEW_DELIVERED, 'lista entregue');
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === POS);
  if (!node) throw new Error(MARK + ': nó ausente ' + POS);
  node.parameters.jsCode = patchCode(node.parameters.jsCode);
  return next;
}

module.exports = { MARK, NODES, patchWorkflow, patchCode };
