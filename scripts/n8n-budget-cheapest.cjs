'use strict';

// budget-cheapest-v1 (03/12/2026). Caso real: cliente 74 8862-1769, execução 79341 (20:43).
// Rajada "Quero receber a lista atualizada de celulares." / "Boa noite" / "Tem célula até 750 reais": o teto de R$ 750 foi lido
// (maxPriceCents 75000), mas o "Vendas - Contexto Produtos" só usa a lista de reserva (structured-filter-fallback-v1) quando NENHUM
// produto passa no filtro de preço. Passaram 3 cadastros até R$ 750, todos sem estoque → lista vazia → search_inconclusive →
// "Não consegui confirmar uma opção agora; um atendente vai conferir para você".
// Regras:
// 1) A reserva vale quando nenhum produto DISPONÍVEL (estoque > 0, ativo, visível) passa nos filtros, não só quando nenhum cadastro passa.
// 2) Com teto de preço e nada disponível na faixa: "Até R$ 750 não temos celular disponível no momento 😕" / "As opções mais em conta
//    que temos são:" + os 3 celulares mais baratos em estoque (Pix e cartão), do menor preço. Nunca atendente só por falta na faixa.
// 3) Com produto na faixa: continua listando só os da faixa (sem mudança). "A lista atualizada" na mesma rajada não muda isso: a faixa
//    de preço tem prioridade.
const MARK = 'budget-cheapest-v1';
const CONTEXTO = 'Vendas - Contexto Produtos';
const NODES = [CONTEXTO];

const OLD_FALLBACK = 'const structuredFilterFallbackV1 = hasStructuredPreferenceV288 && structuredFilteredRowsV288.length === 0 && Array.isArray(rows) && rows.length > 0;';
const NEW_FALLBACK = String.raw`// ${MARK}: a reserva vale quando nada DISPONÍVEL passa nos filtros (cadastro sem estoque na faixa não conta).
const availableRowV1 = (p) => toNumber(p?.stock_quantity) > 0 && String(p?.status || 'active').toLowerCase() === 'active' && p?.offer_visibility !== 'hidden';
const structuredFilterFallbackV1 = hasStructuredPreferenceV288 && !structuredFilteredRowsV288.some(availableRowV1) && Array.isArray(rows) && rows.some(availableRowV1);
const budgetFallbackV1 = structuredFilterFallbackV1 && maxPriceCentsV288 > 0;
const budgetIntroV1 = 'Até R$ ' + (maxPriceCentsV288 / 100).toLocaleString('pt-BR', { minimumFractionDigits: maxPriceCentsV288 % 100 ? 2 : 0, maximumFractionDigits: 2 })
  + ' não temos celular disponível no momento 😕[[BR]]As opções mais em conta que temos são:';`;
const OLD_SORT = 'if (base.salesCheapestFirstV1) {\n';
const NEW_SORT = 'if (base.salesCheapestFirstV1 || budgetFallbackV1) { // ' + MARK + '\n';
const OLD_LIMIT = 'const productsLimit = base.salesCheapestFirstV1 ? Math.min(productsSource.length, 8) :';
const NEW_LIMIT = 'const productsLimit = budgetFallbackV1 ? Math.min(productsSource.length, 3) : base.salesCheapestFirstV1 ? Math.min(productsSource.length, 8) :';
const OLD_ORDER = 'if (base.salesCheapestFirstV1) return toNumber(a.priceCents) - toNumber(b.priceCents);';
const NEW_ORDER = 'if (base.salesCheapestFirstV1 || budgetFallbackV1) return toNumber(a.priceCents) - toNumber(b.priceCents);';
const OLD_TITLE = "(base.salesCheapestFirstV1 ? '📱 Celulares mais em conta' : '')";
const NEW_TITLE = "(base.salesCheapestFirstV1 || budgetFallbackV1 ? '📱 Celulares mais em conta' : '')";
const OLD_INTRO = "  : (structuredFilterFallbackV1\n    ? 'Nao encontrei um celular com todas essas caracteristicas no estoque atual. Vou te encaminhar o que temos hoje em estoque:'";
const NEW_INTRO = "  : (structuredFilterFallbackV1\n    ? (budgetFallbackV1 ? budgetIntroV1 : 'Nao encontrei um celular com todas essas caracteristicas no estoque atual. Vou te encaminhar o que temos hoje em estoque:')";

function replace(code, oldText, newText, label, times = 1) {
  const n = code.split(oldText).length - 1;
  if (n !== times) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes (esperado ${times})`);
  return code.split(oldText).join(newText);
}

function patchContexto(code) {
  if (code.includes(MARK)) return code;
  let next = replace(code, OLD_FALLBACK, NEW_FALLBACK, 'reserva');
  next = replace(next, OLD_SORT, NEW_SORT, 'ordem');
  next = replace(next, OLD_LIMIT, NEW_LIMIT, 'limite');
  next = replace(next, OLD_ORDER, NEW_ORDER, 'ordem da lista');
  next = replace(next, OLD_TITLE, NEW_TITLE, 'título', 2);
  next = replace(next, OLD_INTRO, NEW_INTRO, 'introdução');
  new Function('$', '$json', '$input', '$getWorkflowStaticData', next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === CONTEXTO);
  if (!node) throw new Error(`${MARK}: nó ${CONTEXTO} não encontrado`);
  node.parameters.jsCode = patchContexto(node.parameters.jsCode);
  return next;
}

module.exports = { MARK, NODES, CONTEXTO, patchWorkflow };
