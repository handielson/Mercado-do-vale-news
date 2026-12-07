'use strict';

// sales-recommendation-top-v1 (07/12/2026, proposta #208 aprovada pelo dono; caso final 9159).
// "O melhor que vc tem", "qual o mais completo", "o mais top", "o top", "o mais caro" são pedidos de RECOMENDAÇÃO:
// o robô indica UM aparelho em estoque (o de maior nível) no formato do card do aparelho em foco, em vez da lista geral
// terminando em "Qual modelo voce quer ver em mais detalhes?".
// Critério (determinístico, sempre do catálogo na hora): entre os celulares novos com estoque que já passaram pelos filtros
// do pedido (marca/linha/memória/teto de preço), o de MAIOR preço à vista; empate → mais RAM → mais armazenamento → nome.
// Não usa o "⭐ Nossa indicação" (bot_focus): ele é o destaque comercial escolhido no painel (hoje o Realme C73, de entrada),
// não o topo de linha. RAM primeiro também não serve: poria o Poco X8 5G 12/256 acima do Poco X8 Pro 8/256.
// - "Vendas - Preparar Busca": marca o pedido (salesRecommendationV1) e manda para a categoria de celulares.
// - "Vendas - Contexto Produtos": reduz a lista ao aparelho escolhido (só a configuração dele, todas as cores em estoque) e
//   monta o card: "O mais completo que temos hoje é o X 👇", 📱 nome — memória, 🎨 cores (1 cor → "Cor disponível"),
//   💰 à vista no PIX, 💳 12x; fotos das cores em estoque e o vídeo só desse aparelho (salesOfferCardV1, como a oferta aceita);
//   2+ cores → pergunta a cor; 1 cor → passo de depois da escolha da cor (selectedItemSaleCallV1 do Pos Lista) e pedido pronto.
// - "Vendas - Catalogo sem IA": o card não ganha o "Segue a lista atualizada de celulares".
// "Me manda a lista", "quero ver todos", "quais celulares" continuam com a lista inteira.
const MARK = 'sales-recommendation-top-v1';
const PREP = 'Vendas - Preparar Busca';
const CTX = 'Vendas - Contexto Produtos';
const CAT = 'Vendas - Catalogo sem IA';
const POS = 'Vendas - Verificar Pos Lista';
const NODES = [PREP, CTX, CAT];

const replace1 = (text, oldText, newText, label) => {
  if (text.split(oldText).length !== 2) throw new Error(MARK + ' ' + label + ': âncora não encontrada (ou repetida)');
  return text.replace(oldText, () => newText);
};

// ---------- Preparar Busca ----------
const PREP_OLD = 'return preparedResultFamilyLineV1;';
const PREP_NEW = [
  '// ' + MARK + ': "o melhor que vc tem", "o mais completo", "o mais top", "o mais caro" → indicação de UM aparelho (não a lista).',
  'try {',
  '  const outR = preparedResultFamilyLineV1[0].json;',
  "  const textR = String(rawText || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\\s]/g, ' ').replace(/\\s+/g, ' ').trim();",
  '  const askR = /\\b(?:o|a|um|uma|qual|quais|seu|teu|me (?:indica|recomenda|manda|mostra))\\s+(?:e\\s+|eh\\s+)?(?:o\\s+|a\\s+)?(?:melhor(?:zinho)?|mais (?:completo|completa|top|caro|cara|potente|avancado|avancada|forte|sofisticado)|top(?: de linha)?|topo de linha)\\b/.test(textR)',
  '    || /\\b(?:mais completo|mais top|top de linha|topo de linha)\\b/.test(textR);',
  '  const featureR = /\\b(?:camera|cameras|foto|fotos|bateria|tela|memoria|armazenamento|preco|precos|valor|valores|custo|beneficio|barato|baratos|barata|em conta|desconto|promo|promocao|pagamento|parcela|parcelas|entrega|frete|garantia|capa|capas|capinha|pelicula|carregador|fone|fones|cabo|acessorios?|relogio|smartwatch|tablet|ipad|payjoy|aprovad[oa]|aprovacao|entrada)\\b/.test(textR);',
  '  const listR = /\\b(?:lista|catalogo|todos|todas|tudo|opcoes|quais (?:os |as )?(?:modelos|celulares|aparelhos))\\b/.test(textR);',
  '  const negR = /\\b(?:nao|nem)\\b.{0,25}\\b(?:melhor|completo|top|caro)\\b/.test(textR);',
  '  if (askR && !featureR && !listR && !negR && !outR.specificDeviceModelRequest && !outR.accessoryRequest && !outR.tabletCatalogV1',
  '    && !outR.payjoyApprovedListV1 && !outR.salesCheapestFirstV1 && (!outR.productCategoryId || outR.productCategoryId === SMARTPHONES_CATEGORY_ID)) {',
  "    Object.assign(outR, { salesRecommendationV1: true, productCategoryId: SMARTPHONES_CATEGORY_ID, productSearchTerm: 'smartphones',",
  "      productSearchKind: 'categoria', explicitPhoneDeviceRequest: true });",
  '  }',
  '} catch (_) {}',
  PREP_PLACEHOLDER(),
].join('\n');
function PREP_PLACEHOLDER() { return 'return preparedResultFamilyLineV1;'; }

// ---------- Contexto Produtos ----------
const PICK_OLD = 'const productsLimit = budgetFallbackV1 ?';
const PICK_NEW = [
  '// ' + MARK + ': pedido de recomendação → só o aparelho de maior nível em estoque (maior preço à vista; empate: RAM, armazenamento, nome).',
  'let salesRecommendationPickV1 = null;',
  'try {',
  '  if (base.salesRecommendationV1 === true && !base.payjoyApprovedListV1 && !base.salesCheapestFirstV1 && !budgetFallbackV1 && !requestedDeviceModelQuery) {',
  '    const recPhonesV1 = productsSource.filter((item) => item && isSmartphoneProduct(item) && !isAccessoryProduct(item) && toNumber(item.stock) > 0',
  "      && (!item.condition || item.condition === 'new') && toNumber(item.priceCents) > 0);",
  '    const recSortedV1 = [...recPhonesV1].sort((a, b) => toNumber(b.priceCents) - toNumber(a.priceCents)',
  '      || toNumber(b.ramGb) - toNumber(a.ramGb) || toNumber(b.storageGb) - toNumber(a.storageGb)',
  "      || String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));",
  '    if (recSortedV1.length) {',
  '      salesRecommendationPickV1 = recSortedV1[0];',
  '      productsSource = [salesRecommendationPickV1];',
  '    }',
  '  }',
  '} catch (_) { salesRecommendationPickV1 = null; }',
  PICK_OLD,
].join('\n');

const SUPPRESS_OLD = 'const suppressRepeatedCatalogV342 = !base.payjoyApprovedListV1 && (function';
const SUPPRESS_NEW = '// ' + MARK + ': a indicação de um aparelho não é a lista repetida.\nconst suppressRepeatedCatalogV342 = !base.payjoyApprovedListV1 && !salesRecommendationPickV1 && (function';

const CARD_OLD = 'return contextResultV1;';
const cardNew = (saleCallSource) => [
  '// ' + MARK + ': card da indicação (formato do aparelho em foco), fotos das cores em estoque e o vídeo só dele.',
  'try {',
  '  const recResultV1 = contextResultV1[0].json;',
  '  const recProductV1 = products.length === 1 ? products[0] : null;',
  '  const recOptionV1 = recProductV1 ? ((recProductV1.memoryOptions || [])[0] || recProductV1) : null;',
  "  if (salesRecommendationPickV1 && recOptionV1 && recResultV1.salesAvailabilityStatus === 'confirmed_products_available' && !unavailableRequestedDevice",
  '    && !base.payjoyApprovedListV1 && !base.metaAttendance) {',
  '    const recVariantsV1 = (Array.isArray(recOptionV1.variants) && recOptionV1.variants.length ? recOptionV1.variants : [recOptionV1])',
  '      .filter((v) => v && toNumber(v.stock) > 0);',
  "    const recColorsV1 = [...new Set(recVariantsV1.map((v) => String(v.color || '').trim()).filter(Boolean))];",
  "    const recMemoryV1 = String(recOptionV1.memory || '').trim();",
  "    const recTitleV1 = '📱 ' + recProductV1.name + (recMemoryV1 ? ' — ' + recMemoryV1 : '');",
  "    const recLinesV1 = ['O mais completo que temos hoje é o ' + recProductV1.name + ' 👇', recTitleV1];",
  "    if (recColorsV1.length === 1) recLinesV1.push('🎨 Cor disponível: ' + recColorsV1[0]);",
  "    else if (recColorsV1.length) recLinesV1.push('🎨 Cores: ' + (recColorsV1.length === 2 ? recColorsV1.join(' ou ') : recColorsV1.slice(0, -1).join(', ') + ' ou ' + recColorsV1[recColorsV1.length - 1]));",
  '    recLinesV1.push(pixPriceLineV826(recOptionV1));',
  "    if (recOptionV1.card) recLinesV1.push('💳 12x de ' + recOptionV1.card.installment);",
  '    const recMediaV1 = [];',
  '    const recSeenV1 = new Set();',
  '    for (const variant of recVariantsV1) {',
  "      const url = (Array.isArray(variant.images) ? variant.images : []).find((item) => /^https:\\/\\//.test(String(item || '')));",
  '      if (!url || recSeenV1.has(url)) continue;',
  '      recSeenV1.add(url);',
  "      const png = /\\.png(?:$|[?#])/i.test(url);",
  "      recMediaV1.push({ type: 'image', mediaUrl: url, mimetype: png ? 'image/png' : 'image/jpeg', fileName: 'produto.' + (png ? 'png' : 'jpg'),",
  "        caption: recProductV1.name + (variant.color ? ' · ' + variant.color : ''), delayMs: 1500 });",
  '      if (recMediaV1.length >= 3) break;',
  '    }',
  "    const recIdsV1 = new Set(recVariantsV1.map((v) => String(v.productId || '')).filter(Boolean));",
  '    const recVideoRowV1 = (Array.isArray(rows) ? rows : []).find((r) => r && recIdsV1.has(String(r.id))',
  "      && /^https:\\/\\/\\S+\\.mp4$/i.test(String(r.video_url || r.marketing_video_url || '')));",
  "    if (recVideoRowV1) recMediaV1.push({ type: 'video', mediaUrl: String(recVideoRowV1.video_url || recVideoRowV1.marketing_video_url), mimetype: 'video/mp4',",
  "      fileName: 'produto.mp4', caption: 'Vídeo do ' + recProductV1.name, delayMs: 2500 });",
  '    // 1 cor (card-single-color-v1): o mesmo passo de depois da escolha da cor no Pos Lista (selected-item-card-v1).',
  '    const recSaleCallV1 = (function () {',
  '      ' + saleCallSource.split('\n').join('\n      '),
  '      return selectedItemSaleCallV1;',
  '    })();',
  "    let recClosingV1 = 'Gostou? 😊[[BR]]' + (recColorsV1.length > 1 ? 'Me diz a cor que você prefere e eu separo o seu.' : 'Posso separar o seu?');",
  '    if (recColorsV1.length === 1) {',
  "      const jidV1 = String(base.remoteJid || '');",
  "      const listV1 = jidV1 ? ($getWorkflowStaticData('global').salesPostList || {})[jidV1] : null;",
  "      const chosenV1 = recVariantsV1.find((v) => String(v.color || '').trim() === recColorsV1[0]) || recVariantsV1[0];",
  "      if (listV1 && listV1.flow === 'sales_post_list' && Array.isArray(listV1.options) && listV1.options.length === 1) {",
  "        listV1.step = 'awaiting_purchase_confirmation';",
  '        listV1.selectedOptionNumber = Number(listV1.options[0].number || 1);',
  '        listV1.selectedColor = chosenV1.color;',
  '        listV1.orderDraft = { productId: chosenV1.productId, productIds: recOptionV1.productIds || [chosenV1.productId],',
  "          sku: chosenV1.sku || recOptionV1.sku || '', promoEnd: chosenV1.promoEnd ?? recOptionV1.promoEnd ?? null, name: recProductV1.name,",
  "          memory: chosenV1.memory || recOptionV1.memory || '', color: chosenV1.color, price: chosenV1.price || recOptionV1.price || '',",
  "          unitPriceCents: Number(chosenV1.priceCents || recOptionV1.priceCents || 0), url: chosenV1.url || recOptionV1.url || '', quantity: 1 };",
  '        listV1.updatedAt = new Date().toISOString();',
  "        const dddV1 = (() => { const d = jidV1.replace(/\\D/g, ''); return (d.startsWith('55') && d.length >= 12 ? d.slice(2) : d).slice(0, 2); })();",
  '        const stockV1 = recVariantsV1.reduce((sum, v) => sum + Math.max(0, toNumber(v.stock)), 0);',
  "        recClosingV1 = recSaleCallV1(stockV1, true, ['87', '74'].includes(dddV1)).split('\\n').join('[[BR]]');",
  '      }',
  '    }',
  '    Object.assign(recResultV1, {',
  "      deterministicCatalogOutput: recLinesV1.join('[[BR]]'),",
  '      specificProductBlueprintMedia: null,',
  '      salesFocusMediaV2: [],',
  '      salesRecommendationCardV1: { name: recProductV1.name, memory: recMemoryV1, colors: recColorsV1 },',
  '      salesOfferCardV1: { marker: recTitleV1, media: recMediaV1, closing: recClosingV1 },',
  '    });',
  '  }',
  '} catch (_) {}',
  CARD_OLD,
].join('\n');

// ---------- Catalogo sem IA ----------
const CAT_OLD = "  throw new Error('Catalogo direto sem consulta confirmada');\n}";
const CAT_NEW = CAT_OLD + "\n// " + MARK + ": a indicação de UM aparelho não é lista: sai sem o \"Segue a lista atualizada de celulares\".\n"
  + "if (source.salesRecommendationCardV1) return [{ json: { ...source, output: catalog, requiresSpecialistHandoff: false } }];";

function saleCallFrom(posCode) {
  const start = posCode.indexOf('function selectedItemSaleCallV1(');
  const end = start < 0 ? -1 : posCode.indexOf('\n}\n', start);
  if (start < 0 || end < 0) throw new Error(MARK + ': selectedItemSaleCallV1 não encontrada no ' + POS);
  return posCode.slice(start, end + 2);
}
function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const get = (name) => { const node = next.nodes.find((n) => n.name === name); if (!node) throw new Error(MARK + ': nó ausente ' + name); return node; };
  const prep = get(PREP), ctx = get(CTX), cat = get(CAT), pos = get(POS);
  if (!prep.parameters.jsCode.includes(MARK)) prep.parameters.jsCode = replace1(prep.parameters.jsCode, PREP_OLD, PREP_NEW, 'preparar');
  if (!ctx.parameters.jsCode.includes(MARK)) {
    let code = replace1(ctx.parameters.jsCode, PICK_OLD, PICK_NEW, 'escolha');
    code = replace1(code, SUPPRESS_OLD, SUPPRESS_NEW, 'lista repetida');
    ctx.parameters.jsCode = replace1(code, CARD_OLD, cardNew(saleCallFrom(pos.parameters.jsCode)), 'card');
  }
  if (!cat.parameters.jsCode.includes(MARK)) cat.parameters.jsCode = replace1(cat.parameters.jsCode, CAT_OLD, CAT_NEW, 'catalogo sem IA');
  return next;
}
module.exports = { MARK, NODES, patchWorkflow };
