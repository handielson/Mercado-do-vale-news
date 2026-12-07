'use strict';

// card-single-color-v1 (07/12/2026), regra do dono: "só pergunta a cor se tiver mais de 1 opção; se não tiver, já envia a cor
// disponível". Conta as cores com estoque > 0 no card do aparelho:
// - 2 ou mais: como antes (foto de cada uma, até 3, e "Me diz a cor que você prefere...");
// - 1: foto dessa cor, "🎨 Cor disponível: <cor>" e, no lugar da pergunta da cor, o mesmo passo que o fluxo já usa depois da
//   escolha da cor (selected-item-card-v1: escassez + entrega + "Posso separar o seu? É só responder *SIM* 👇"), com o estado
//   em awaiting_purchase_confirmation e o rascunho do pedido iguais aos do "Vendas - Verificar Pos Lista";
// - 0: nada muda (o fluxo de esgotado cuida).
// Vale para o card de oferta aceita (offer-accept-card-v1) e para o card do aparelho em foco (sales-focus-product-v2), que não
// pergunta cor: nele só a linha da cor muda. A "Vendas - Verificar Pos Lista" já escolhia sozinha quando há 1 cor.
const MARK = 'card-single-color-v1';
const NODE = 'Vendas - Contexto Produtos';
const POS_NODE = 'Vendas - Verificar Pos Lista';
const NODES = [NODE];

const replace1 = (text, oldText, newText, label) => {
  if (text.split(oldText).length !== 2) throw new Error(MARK + ' ' + label + ': âncora não encontrada (ou repetida)');
  return text.replace(oldText, () => newText);
};

const FOCUS_OLD = "    if (focusOptionV1.colors?.length) focusLinesV1.push('🎨 Cores: ' + focusOptionV1.colors.join(', '));";
const FOCUS_NEW = [
  '    // ' + MARK + ': uma cor só com estoque → "Cor disponível".',
  "    const focusStockColorsV1 = [...new Set((Array.isArray(focusOptionV1.variants) && focusOptionV1.variants.length ? focusOptionV1.variants : [focusOptionV1])",
  "      .filter((variant) => toNumber(variant.stock) > 0).map((variant) => String(variant.color || '').trim()).filter(Boolean))];",
  "    if (focusStockColorsV1.length === 1) focusLinesV1.push('🎨 Cor disponível: ' + focusStockColorsV1[0]);",
  "    else if (focusOptionV1.colors?.length) focusLinesV1.push('🎨 Cores: ' + focusOptionV1.colors.join(', '));",
].join('\n');

const OFFER_COLOR_OLD = "      if (colorsV1.length) linesV1.push('🎨 Cores: ' + colorsV1.join(', '));";
const OFFER_COLOR_NEW = [
  '      // ' + MARK + ': uma cor só com estoque → "Cor disponível", sem perguntar a cor.',
  "      if (colorsV1.length === 1) linesV1.push('🎨 Cor disponível: ' + colorsV1[0]);",
  "      else if (colorsV1.length) linesV1.push('🎨 Cores: ' + colorsV1.join(', '));",
].join('\n');

const OFFER_ASSIGN_OLD = '      Object.assign(resultV1, {';
const offerAssignNew = (saleCallSource) => [
  '      // ' + MARK + ': com 1 cor, o próximo passo é o mesmo de depois da escolha da cor no "Vendas - Verificar Pos Lista"',
  '      // (selected-item-card-v1): estado awaiting_purchase_confirmation + rascunho do pedido + chamada para separar.',
  '      ' + saleCallSource.split('\n').join('\n      '),
  "      let singleColorCallV1 = '';",
  '      if (colorsV1.length === 1) {',
  "        const jidV1 = String(base.remoteJid || '');",
  "        const listV1 = jidV1 ? ($getWorkflowStaticData('global').salesPostList || {})[jidV1] : null;",
  '        const chosenV1 = variantsV1.find((v) => String(v.color || \'\').trim() === colorsV1[0]) || variantsV1[0];',
  "        if (listV1 && listV1.flow === 'sales_post_list' && Array.isArray(listV1.options) && listV1.options.length === 1) {",
  "          listV1.step = 'awaiting_purchase_confirmation';",
  '          listV1.selectedOptionNumber = Number(listV1.options[0].number || 1);',
  '          listV1.selectedColor = chosenV1.color;',
  '          listV1.orderDraft = { productId: chosenV1.productId, productIds: optionV1.productIds || [chosenV1.productId],',
  "            sku: chosenV1.sku || optionV1.sku || '', promoEnd: chosenV1.promoEnd ?? optionV1.promoEnd ?? null, name: productV1.name,",
  "            memory: chosenV1.memory || optionV1.memory || '', color: chosenV1.color, price: chosenV1.price || optionV1.price || '',",
  "            unitPriceCents: Number(chosenV1.priceCents || optionV1.priceCents || 0), url: chosenV1.url || optionV1.url || '', quantity: 1 };",
  '          listV1.updatedAt = new Date().toISOString();',
  '          const dddV1 = (() => { const d = jidV1.replace(/\\D/g, \'\'); return (d.startsWith(\'55\') && d.length >= 12 ? d.slice(2) : d).slice(0, 2); })();',
  "          const stockV1 = variantsV1.filter((v) => String(v.color || '').trim() === colorsV1[0]).reduce((sum, v) => sum + Math.max(0, toNumber(v.stock)), 0);",
  "          singleColorCallV1 = selectedItemSaleCallV1(stockV1, true, ['87', '74'].includes(dddV1)).split('\\n').join('[[BR]]');",
  '        }',
  '      }',
  OFFER_ASSIGN_OLD,
].join('\n');
const OFFER_CLOSING_OLD = "          closing: 'Gostou? 😊[[BR]]' + (colorsV1.length > 1 ? 'Me diz a cor que você prefere e eu separo o seu.' : 'Posso separar o seu?') },";
const OFFER_CLOSING_NEW = "          closing: singleColorCallV1 || ('Gostou? 😊[[BR]]' + (colorsV1.length > 1 ? 'Me diz a cor que você prefere e eu separo o seu.' : 'Posso separar o seu?')) },";

function saleCallFrom(posCode) {
  const start = posCode.indexOf('function selectedItemSaleCallV1(');
  const end = start < 0 ? -1 : posCode.indexOf('\n}\n', start);
  if (start < 0 || end < 0) throw new Error(MARK + ': selectedItemSaleCallV1 não encontrada no ' + POS_NODE);
  return posCode.slice(start, end + 2);
}
function patchContexto(code, posCode) {
  if (code.includes(MARK)) return code;
  let next = replace1(code, FOCUS_OLD, FOCUS_NEW, 'foco');
  next = replace1(next, OFFER_COLOR_OLD, OFFER_COLOR_NEW, 'cor da oferta');
  next = replace1(next, OFFER_CLOSING_OLD, OFFER_CLOSING_NEW, 'pergunta da oferta');
  return replace1(next, OFFER_ASSIGN_OLD, offerAssignNew(saleCallFrom(posCode)), 'passo da oferta');
}
function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === NODE);
  const pos = next.nodes.find((n) => n.name === POS_NODE);
  if (!node || !pos) throw new Error(MARK + ': nó ausente');
  node.parameters.jsCode = patchContexto(node.parameters.jsCode, pos.parameters.jsCode);
  return next;
}
module.exports = { MARK, NODES, patchWorkflow, patchContexto };
