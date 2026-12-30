'use strict';
// regex-limpa-v1 + memoria-citada-v1 (30/12/2026, dono autorizou): duas regras do pós-lista nunca rodaram porque o script perdeu as barras
// (\b virou backspace, \d virou "d"). Ligadas agora: "128 gb" depois de escolher = mesma escolha; "outro", "foto", "parcela"... não repetem o card.
// E a memória citada leva à opção certa da lista enviada: "o de 256" troca para a mesma linha com 256GB, sem virar número de opção.
// Também: replace(/s+/g) apagava a letra "s" ("Note 80S" = "Note 80") ao agrupar aparelho sem modelo. Nós compartilhados: WhatsApp e Meta.
const POS = 'Vendas - Verificar Pos Lista';
const CONTEXTO = 'Vendas - Contexto Produtos';
const PARCELAS = 'Vendas - Resolver Parcelamento';
const CONTROLE = 'Controle Bot - Aplicar Controle';
const NODES = [CONTROLE, POS, CONTEXTO, PARCELAS];
const MARK = 'memoria-citada-v1';

// Mensagem que só fala da memória. Qualquer outra palavra ou número (preço, quantidade, outro modelo) → null.
const memoriaCitada = function memoriaCitadaV1(texto, conhecidas) {
  let t = ' ' + String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[!.,;?]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  if (t.length < 4 || t.length > 70) return null;
  // palavras do aparelho em foco ("note 17", "preto") não atrapalham
  for (const p of conhecidas) t = t.split(' ' + p + ' ').join('  ').replace(/ +/g, ' ');
  let ram = 0, sto = 0;
  const tira = (re, fn) => { let achou = false; t = t.replace(re, (...m) => { if (achou) return m[0]; achou = true; fn(m); return ' '; }); return achou; };
  const gb = (n, u) => Number(n) * (/^t/.test(u || '') ? 1024 : 1);
  if (!tira(/ (\d{1,2}) ?(?:gb|g|gigas?)? ?(?:\/|\+| e | de ram e ) ?(64|128|256|512|1024|1|2) ?(gb|g|gigas?|tb|tera)? /, (m) => { ram = Number(m[1]); sto = gb(m[2], m[3]); })
    && !tira(/ (64|128|256|512|1024) ?(?:gb|g|gigas?)? /, (m) => { sto = Number(m[1]); })
    && !tira(/ ([12]) ?(?:tb|tera) /, (m) => { sto = Number(m[1]) * 1024; })
    && !tira(/ (\d{1,2}) ?(?:gb|gigas?) /, (m) => { ram = Number(m[1]); })) return null;
  if (ram > 24 || (sto && sto < 64)) return null;
  const livres = new Set(('nao sim eu e o a os as um uma esse essa este esta isso de do da com no na em pra para que quero queria prefiro gostaria vou querer pode ser seria manda ver tem teria '
    + 'to tou estou precisando preciso procurando modelo versao opcao memoria memorias ram armazenamento interna gb giga gigas mesmo mesma so somente apenas por favor pfv pf ai ta ok certo entao').split(' '));
  return t.split(' ').filter(Boolean).every((p) => livres.has(p)) ? { ram, sto, soNumero: /^\s*\d+\s*$/.test(String(texto || '')) } : null;
};
const memoriaConfere = function memoriaConfereV1(pedido, memoria) {
  const m = String(memoria || '').match(/^\s*(\d+)\s*GB\s*\/\s*(\d+)\s*(GB|TB)\s*$/i); if (!m) return false;
  return (!pedido.ram || Number(m[1]) === pedido.ram) && (!pedido.sto || Number(m[2]) * (/tb/i.test(m[3]) ? 1024 : 1) === pedido.sto);
};

const TROCAS = {
  [CONTROLE]: [["$execution.id : '').replace(/D/g, '')", "$execution.id : '').replace(/\\D/g, '')"]],
  [CONTEXTO]: [['const normalizeKey = (value) => normalize(value).replace(/s+/g, \' \').trim();', 'const normalizeKey = (value) => normalize(value).replace(/\\s+/g, \' \').trim(); // ' + MARK + ': sem a barra, apagava a letra "s"']],
  [PARCELAS]: [['const normalizeKey = (value) => normalize(value).replace(/s+/g, \' \').trim();', 'const normalizeKey = (value) => normalize(value).replace(/\\s+/g, \' \').trim(); // ' + MARK]],
  [POS]: [
    ['const normalizeKey = (value) => normalize(value).replace(/s+/g, \' \').trim();', 'const normalizeKey = (value) => normalize(value).replace(/\\s+/g, \' \').trim();'],
    ['const modelChoiceV1 = choiceStepV1 && choiceActionV1 ?', 'let modelChoiceV1 = choiceStepV1 && choiceActionV1 ?'],
    ['const choiceAiNumberV1 = [', `// ${MARK}: "128 gb", "8/256", "o de 256" → a opção da lista enviada com essa memória (na dúvida, segue como antes).
const memoriaConfereV1 = ${memoriaConfere.toString()};
const memoriaFocoV1 = choiceStepV1 && ['awaiting_color', 'awaiting_purchase_confirmation'].includes(activeState.step)
  ? (activeState.options || []).find((o) => Number(o?.number) === Number(activeState.selectedOptionNumber)) || null : null;
const memoriaPedidoV1 = choiceStepV1 && activeState.step !== 'awaiting_memory' && !wantsPhoto && !modelChoiceV1?.ask
  ? (${memoriaCitada.toString()})(text, memoriaFocoV1 ? normalize([memoriaFocoV1.name, activeState.orderDraft?.color].filter(Boolean).join(' ')).split(' ') : []) : null;
// número solto que cabe na lista é o número da opção, não a memória
const memoriaValeV1 = Boolean(memoriaPedidoV1) && !(memoriaPedidoV1.soNumero && memoriaPedidoV1.sto <= Math.max(0, ...(activeState.options || []).map((o) => Number(o?.number) || 0)));
const memoriaMesmaV1 = memoriaValeV1 && Boolean(memoriaFocoV1) && memoriaConfereV1(memoriaPedidoV1, activeState.orderDraft?.memory || memoriaFocoV1.memory);
let memoriaNumeroV1 = 0;
if (memoriaValeV1 && !memoriaMesmaV1) {
  const candidatosV1 = (activeState.options || []).filter((o) => memoriaConfereV1(memoriaPedidoV1, o?.memory) && (!memoriaFocoV1 || normalize(o?.name) === normalize(memoriaFocoV1.name)));
  if (candidatosV1.length === 1) {
    memoriaNumeroV1 = Number(candidatosV1[0].number) || 0;
    modelChoiceV1 = { pick: memoriaNumeroV1 };
    if (memoriaFocoV1) { // trocou de versão: a escolha anterior sai
      activeState.step = 'awaiting_product_choice';
      for (const campo of ['orderDraft', 'selectedOptionNumber', 'selectedColor', 'selectedOptionSummarySentV245', 'pendingColorExactV1', 'selectedMemoryExactV1']) delete activeState[campo];
      activeState.updatedAt = new Date(now).toISOString();
    }
  }
}
const choiceAiNumberV1 = [`],
    ["['awaiting_memory', 'awaiting_color'].includes(activeState?.step) && (bareBudgetV288 || explicitPreferenceV288)) {", "['awaiting_memory', 'awaiting_color'].includes(activeState?.step) && !memoriaNumeroV1 && !memoriaMesmaV1 && (bareBudgetV288 || explicitPreferenceV288)) {"],
    ["const deterministicBareListNumberV416 = activeState?.flow === 'sales_post_list'\n", "const deterministicBareListNumberV416 = activeState?.flow === 'sales_post_list' && !memoriaValeV1\n"],
    ["if (aiAction === 'nova_busca' && !(activeState?.step", "if (aiAction === 'nova_busca' && !memoriaMesmaV1 && !(activeState?.step"],
    [/  const memoryTokensV1 = \[[^\n]*\n  const draftMemoryV1 = [^\n]*\n/, `  // ${MARK}: a leitura antiga da memória saiu com as barras perdidas e nunca valeu\n`],
    ['  const sameMemoryV1 = memoryTokensV1.length > 0 && memoryTokensV1.every((token) => draftMemoryV1.includes(token));', '  const sameMemoryV1 = memoriaMesmaV1;'],
    [/    && !\/\x08\(\?:outro\|outra\|outros\|outras\|mais barato\|mais barata\|diferente\|tambem\|tbm\|foto\|fotos\|video\|parcela\|parcelas\|entrega\|frete\)\x08\/\.test\(normalized\);/,
      '    && !/\\b(?:outro|outra|outros|outras|mais barato|mais barata|diferente|tambem|tbm|foto|fotos|video|parcela|parcelas|entrega|frete)\\b/.test(normalized);'],
  ],
};
function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  for (const nome of NODES) {
    const n = next.nodes.filter((x) => x.name === nome); if (n.length !== 1) throw Error(`${MARK}: nó ${nome} (${n.length})`);
    const p = n[0].parameters;
    if (nome === CONTROLE ? !p.jsCode.includes(TROCAS[CONTROLE][0][0]) && p.jsCode.includes(TROCAS[CONTROLE][0][1]) : p.jsCode.includes(MARK)) continue;
    for (const [de, para] of TROCAS[nome]) {
      const q = de instanceof RegExp ? (p.jsCode.match(new RegExp(de.source, 'g')) || []).length : p.jsCode.split(de).length - 1;
      if (q !== 1) throw Error(`${MARK}: âncora (${q}) em ${nome}: ${String(de).trim().slice(0, 70)}`);
      p.jsCode = p.jsCode.replace(de, () => para);
    }
    new Function('$json', '$input', '$', '$getWorkflowStaticData', '$execution', '$runIndex', 'helpers', 'return (async()=>{' + p.jsCode + '\n})');
  }
  return next;
}
module.exports = { patchWorkflow, NODES, MARK, memoriaCitada, memoriaConfere };
