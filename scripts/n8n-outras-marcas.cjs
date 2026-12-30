'use strict';
// outras-marcas-v1 (30/12/2026): pediu uma marca → depois da lista dela, avisa (uma vez por conversa) que há outras marcas em estoque.
// "Sim" / "manda as outras" → complemento: só as outras marcas, com a numeração seguindo a da primeira lista (as duas continuam valendo).
// "lista completa" / "todos" → a lista completa. Os cinco nós são compartilhados: vale para WhatsApp e Facebook/Instagram.
const POS = 'Vendas - Verificar Pos Lista';
const RESOLVER = 'Resolver Acao de Conversacao';
const BUSCA = 'Vendas - Preparar Busca';
const CONTEXTO = 'Vendas - Contexto Produtos';
const CATALOGO = 'Vendas - Catalogo sem IA';
const NODES = [POS, RESOLVER, BUSCA, CONTEXTO, CATALOGO];
const MARK = 'outras-marcas-v1';

// Lê a resposta do cliente à oferta. Devolve 'outras', 'todas' ou ''.
const pedidoOutrasMarcas = function pedidoOutrasMarcasV1(texto, lista, recentes, agora, payjoy) {
  const oferta = lista && lista.outrasMarcasV1;
  if (!oferta || oferta.encerrada || !oferta.marca && !(oferta.familias || []).length || lista.flow !== 'sales_post_list') return '';
  if (Number(lista.expiresAt || 0) && Number(lista.expiresAt) <= agora) return '';
  if (!['awaiting_product_choice', 'awaiting_color', 'awaiting_memory'].includes(String(lista.step || ''))) return '';
  const limpa = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const t = limpa(texto);
  if (!t || /\d/.test(t) || t.split(' ').length > 14 || /\b(?:nao|nem|nunca)\b/.test(t)) return '';
  // outro assunto, outro produto, filtro ou uma marca citada: segue o caminho normal.
  if (/\b(?:capas?|capinhas?|peliculas?|carregador(?:es)?|fones?|cabos?|acessorios?|relogios?|smartwatch(?:es)?|tablets?|ipads?|caixas?|entregas?|frete|pix|cartao|parcelas?|parcelado|boleto|payjoy|garantia|loja|endereco|atendente|vendedor|fotos?|videos?|cor|cores|memorias?|camera|bateria|tela|nfc|barat[oa]s?|car[oa]s?|precos?|valor(?:es)?|promoc(?:ao|oes)|ofertas?|em conta|usad[oa]s?|seminov[oa]s?)\b/.test(t)) return '';
  if (/\b(?:xiaomi|xiomi|redmi|redimi|poco|samsung|galaxy|motorola|moto|realme|infinix|tecno|oukitel|hotwav|apple|iphones?|lg|nokia|honor|huawei|oppo|vivo|jovi|asus)\b/.test(t)) return '';
  const linhas = Array.isArray(recentes) ? recentes : [];
  const saida = (r) => String(r && r.direction || '') === 'outbound';
  const fala = (r) => limpa(r && (r.text ?? r.message_text));
  let enviada = -1;
  linhas.forEach((r, i) => { if (saida(r) && /temos celulares de outras marcas/.test(fala(r))) enviada = i; });
  if (/\b(?:lista|tabela|catalogo|grade)\s+(?:completa|inteira|toda|geral)\b|\btod[oa]s\s+(?:(?:os|as)\s+)?(?:celulares|aparelhos|modelos|marcas|smartphones)\b|^(?:(?:sim|quero|manda|mande|me|envia|envie|pode|mandar|enviar|ver)\s+)*(?:tod[oa]s|tudo|a completa|completa)(?:\s+(?:por favor|pfv|pf))?$/.test(t)) return enviada >= 0 ? 'todas' : '';
  if (/\boutr[oa]s?\s+(?:marcas?|celulares|celular|aparelhos?|modelos?|opcoes|opcao)\b|\b(?:as|os)\s+(?:outr[oa]s|demais)\b|^(?:(?:sim|quero|manda|mande|me|envia|envie|pode|mandar|enviar|ver)\s+)*outr[oa]s(?:\s+(?:por favor|pfv|pf))?$/.test(t)) return 'outras';
  // "sim" curto: só com a oferta entregue, sem outra pergunta da loja depois dela e sem PayJoy mais nova esperando resposta.
  if (enviada < 0 || String(lista.step) !== 'awaiting_product_choice' || lista.orderDraft || Number(lista.selectedOptionNumber || 0) > 0) return '';
  if (payjoy && payjoy.status === 'awaiting_link_confirmation' && Number(payjoy.updatedAt || 0) > Number(oferta.em || 0)) return '';
  // "Qual modelo você quer ver?" não se responde com "sim"; "gostou de algum?" sim (aí não dá para saber: segue o caminho normal).
  const perguntas = linhas.slice(enviada + 1).filter(saida).flatMap((r) => String(r.text ?? r.message_text ?? '').match(/[^.!?\n]*\?/g) || []);
  if (perguntas.some((p) => !/\b(?:qual|quais)\b/.test(limpa(p)))) return '';
  return /^(?:sim|s|ss|siim+|simm+|quero|claro|pode|ok|okay|manda|mande|envia|envie|bora|aham|uhum|isso|com certeza|por favor|gostaria|queria)(?:\s+(?:sim|quero|queria|ver|pode|ser|mandar|manda|mande|enviar|envia|envie|me|claro|por favor|pfv|pf|ai|obrigad[oa]|gostaria|de))*$/.test(t) ? 'outras' : '';
};

const POS_ANCORA = '// meta-payjoy-pos-list-yield-v2: let the canonical payment resolver handle grounded PayJoy turns.';
const POS_BLOCO = `// ${MARK}: resposta à oferta das outras marcas vai direto para a lista (o resolver confirma a ação).
delete source.outrasMarcasPedidoV1;
{
  const listaOutrasV1 = staticData.salesPostList[String(source.remoteJid || '')];
  const modoOutrasV1 = source.intencao === 'pedido_humano' ? '' : (${pedidoOutrasMarcas.toString()})(source.conversation, listaOutrasV1, source.recentMessages, Date.now(), staticData.payjoyByJid?.[String(source.remoteJid || '')]);
  if (modoOutrasV1) return [{ json: { ...source, salesPostListHandled: false, output: '', needsDeliveryCepLookup: false, needsPaymentOptionsLookup: false, messages: undefined,
    outrasMarcasPedidoV1: { modo: modoOutrasV1, marca: listaOutrasV1.outrasMarcasV1.marca || '', familia: listaOutrasV1.outrasMarcasV1.familia || '', familias: listaOutrasV1.outrasMarcasV1.familias || [] } } }];
}
`;

const RESOLVER_ANCORA = `const normalize = (value) => String(value || '')`;
const RESOLVER_BLOCO = `// ${MARK}: o cliente aceitou ver as outras marcas (ou pediu a lista completa) depois da lista de uma marca.
if ($json.outrasMarcasPedidoV1?.modo) return [{ json: { ...source, ...$json,
  remoteJid, conversation: text, conversationAction: 'listar_catalogo', conversationIntent: 'catalogo_outras_marcas',
  salesRequestKind: 'categoria', salesCategoryName: 'smartphones', salesCategoryId: '8b7c4852-c195-4527-8fd7-c3cc2debda42', salesSearchQuery: '',
  salesPostListAction: '', salesFlowAction: '', salesFlowItemNumber: 0, requestedColor: '', requestedMemory: '', requestedNfc: '', requestedNetwork: '',
  productSearchTerm: 'smartphones', productSearchOriginalText: text, paymentQuestion: false, directOutput: '', output: '', messages: undefined } }];

`;

const BUSCA_FIM = '\nreturn preparedResultFamilyLineV1;';
const BUSCA_BLOCO = `
// ${MARK}: outras marcas / lista completa → categoria inteira, sem marca nem filtro herdado.
if (source.outrasMarcasPedidoV1?.modo) Object.assign(preparedResultFamilyLineV1[0].json, {
  productSearchTerm: 'smartphones', productSearchKind: 'categoria', productCategoryId: SMARTPHONES_CATEGORY_ID, tabletCatalogV1: false,
  salesFilters: {}, maxPriceCents: 0, cameraPriority: false, cameraMinMpx: 0, screenPriority: false, screenType: '', screenMinHz: 0,
  salesCheapestFirstV1: false, salesCatalogIntentV1: '', requestedDeviceBrand: '', requestedDeviceBrandLabel: '', requestedDeviceFamily: '',
  requestedDeviceFamiliesMetaV1: [], familyLineRequestV1: undefined, needsDeviceClarification: false, explicitPhoneDeviceRequest: true, accessoryRequest: false,
  phoneMemoryFilterRequest: false, phoneNfcFilterRequest: false, requestedNfc: '', phone5gFilterRequest: false, requestedNetwork: '',
  requestedRamGb: [], requestedStorageGb: [], memoryFilterLabel: '', specificDeviceModelRequest: false, requestedDeviceModelQuery: '', requestedDeviceModelLabel: '',
  salesRecommendationV1: false, salesRecommendationSpecsV1: false, modelAliasNoticeV1: undefined, modelAliasSoldOutV1: undefined });`;

const CTX = [
  // 1. complemento: tira as marcas que ele já recebeu
  ['// cheapest-promo-accessory-v1: celulares do menor preço primeiro (até 8 opções), sem acessórios.',
    `// ${MARK}: celulares em estoque das outras marcas (mesma regra de marca da lista pedida).
const outrasListaAntesV1 = (() => { try { const l = $getWorkflowStaticData('global').salesPostList?.[String(base.remoteJid || '')];
  return l && l.flow === 'sales_post_list' && (!Number(l.expiresAt || 0) || Number(l.expiresAt) > Date.now()) ? l : null; } catch (_) { return null; } })();
const outrasForaDaMarcaV1 = (pedido) => primaryDeviceProducts.filter((product) => {
  if (isAccessoryProduct(product) || toNumber(product.stock) <= 0) return false; // primaryDeviceProducts: só a categoria de celulares
  const nome = normalize([product.name, product.originalName].filter(Boolean).join(' '));
  const tudo = normalize([product.name, product.brand, product.category].filter(Boolean).join(' '));
  const tem = (palavra, texto) => new RegExp('\\\\b' + palavra + '\\\\b').test(texto);
  if ((pedido.familias || []).length) return !pedido.familias.some((f) => f === 'poco' ? tem('poco', nome) : tem(f, tudo));
  if (pedido.familia) return !tem(pedido.familia, nome);
  return Boolean(pedido.marca) && !(brandAliases[pedido.marca] || [pedido.marca]).some((alias) => tem(alias, tudo));
});
let outrasComplementoV1 = false;
if (base.outrasMarcasPedidoV1?.modo === 'outras') {
  const restantes = outrasForaDaMarcaV1(base.outrasMarcasPedidoV1);
  if (restantes.length) { productsSource = restantes; outrasComplementoV1 = true; }
}
// a numeração do complemento continua a da primeira lista: "3" segue sendo o 3 que ele já viu.
const outrasInicioV1 = outrasComplementoV1 && Array.isArray(outrasListaAntesV1?.options)
  ? outrasListaAntesV1.options.reduce((maior, o) => Math.max(maior, Number(o?.number) || 0), 0) : 0;
// cheapest-promo-accessory-v1: celulares do menor preço primeiro (até 8 opções), sem acessórios.`],
  // 2. numeração
  ['      ...buildChunkedQuoteMessages(newV1, 0, true, false, \'\'),', '      ...buildChunkedQuoteMessages(newV1, outrasInicioV1, true, false, \'\'),'],
  ['buildChunkedQuoteMessages(usedV1, newV1.length, newV1.length === 0,', 'buildChunkedQuoteMessages(usedV1, outrasInicioV1 + newV1.length, newV1.length === 0,'],
  ["    messages = buildChunkedQuoteMessages(products, 0, true, false, '');", "    messages = buildChunkedQuoteMessages(products, outrasInicioV1, true, false, '');"],
  ["'', (focusIndexV1 + 1) + '. ' + focusTitleV2", "'', (outrasInicioV1 + focusIndexV1 + 1) + '. ' + focusTitleV2"],
  // 3. lista pedida agora não é repetição
  ['const suppressRepeatedCatalogV342 = !similaresEsgotadoV1 &&', 'const suppressRepeatedCatalogV342 = !base.outrasMarcasPedidoV1?.modo && !similaresEsgotadoV1 &&'],
  // 4. oferta, uma mensagem própria logo depois da lista
  ['\ntry {\n  const staticData = $getWorkflowStaticData(\'global\');\n  staticData.salesPostList = staticData.salesPostList || {};\n  let remoteJid = base.remoteJid || \'\';',
    `
// ${MARK}: lista de uma marca (sem modelo nem filtro) → avisa que há outras marcas. Uma vez por conversa.
let outrasEstadoV1 = null;
try {
  const antes = outrasListaAntesV1?.outrasMarcasV1 || null;
  const pedido = { marca: requestedDeviceBrand, familia: requestedDeviceFamilyV365, familias: requestedDeviceFamiliesMetaV1 };
  if (base.outrasMarcasPedidoV1?.modo) outrasEstadoV1 = { em: Number(antes?.em) || Date.now(), encerrada: true };
  else if ((pedido.marca || pedido.familias.length) && prefersSmartphones && products.length > 0 && finalQuoteMessages === quoteMessages && !requestedDeviceModelQuery
    && !unavailableRequestedDevice && !similaresEsgotadoV1 && !salesRecommendationPickV1 && !base.payjoyApprovedListV1 && !base.salesCheapestFirstV1 && !budgetFallbackV1
    && !base.tabletCatalogV1 && !base.accessoryRequest && !base.modelAliasNoticeV1 && !hasStructuredPreferenceV288 && !phoneMemoryFilterRequestV155
    && !phoneNfcFilterRequestV228 && !phone5gFilterRequestV338 && !memoryListAllBrandsAppliedV1 && !products.some((product) => isQuoteAccessoryProduct(product))) {
    const ofertaRe = /temos celulares de outras marcas/i;
    const recentes = Array.isArray(base.recentMessages) ? base.recentMessages : [];
    const quando = (r) => Date.parse(String(r?.created_at || '')) || 0;
    const noHistorico = recentes.some((r) => String(r?.direction || '') === 'outbound' && ofertaRe.test(String(r?.text ?? r?.message_text ?? '')));
    // o histórico alcança a oferta anterior e ela não está lá = não foi entregue; pode oferecer.
    const alcanca = antes?.em && recentes.some((r) => quando(r) > 0 && quando(r) < Number(antes.em) - 1000);
    const jaOfereceu = noHistorico || Boolean(antes?.em && !alcanca);
    const naLista = new Set(products.map((product) => quoteBrandGroupV227(product).label));
    const grupos = new Map();
    for (const product of outrasForaDaMarcaV1(pedido)) { const g = quoteBrandGroupV227(product); if (!naLista.has(g.label) && !grupos.has(g.label)) grupos.set(g.label, g.rank); }
    const marcas = [...grupos.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], 'pt-BR')).map(([label]) => label);
    outrasEstadoV1 = { ...pedido, em: Number(antes?.em) || 0 };
    if (marcas.length && !jaOfereceu) {
      const nomes = marcas.length === 1 ? marcas[0] : marcas.slice(0, -1).join(', ') + ' e ' + marcas[marcas.length - 1];
      const oferta = '📱 Também temos celulares de outras marcas: ' + nomes + '.[[BR]]Quer ver? É só responder *SIM* que eu envio. 😊';
      const ultima = String(finalQuoteMessages[finalQuoteMessages.length - 1] || '');
      finalQuoteMessages.splice(/^(?:Qual modelo voce quer|De qual modelo|⭐)/.test(ultima) ? finalQuoteMessages.length - 1 : finalQuoteMessages.length, 0, oferta);
      outrasEstadoV1.em = Date.now();
    }
  } else if (antes?.em) outrasEstadoV1 = { em: Number(antes.em), encerrada: true };
} catch (_) {}

try {
  const staticData = $getWorkflowStaticData('global');
  staticData.salesPostList = staticData.salesPostList || {};
  let remoteJid = base.remoteJid || '';`],
  // 5. estado: a oferta e as opções das duas listas
  ["      step: 'awaiting_product_choice',\n      preparedForInboundWaMessageId:", "      step: 'awaiting_product_choice',\n      ...(outrasEstadoV1 ? { outrasMarcasV1: outrasEstadoV1 } : {}),\n      preparedForInboundWaMessageId:"],
  ['      options: products.map((product, index) => ({\n        number: index + 1,', '      options: [...(outrasInicioV1 ? outrasListaAntesV1.options : []), ...products.map((product, index) => ({\n        number: outrasInicioV1 + index + 1,'],
  ["            blueprintImageUrl: variant.blueprintImageUrl || product.blueprintImageUrl || '',\n          })),\n      })),\n    };",
    "            blueprintImageUrl: variant.blueprintImageUrl || product.blueprintImageUrl || '',\n          })),\n      }))],\n    };"],
  // 6. avisa o nó seguinte para trocar a frase de abertura
  ['    productLookupSource: \'https://api.xiaomipetrolina.com.br/products\',\n    productLookupFound: products.length > 0,', "    outrasComplementoV1, // " + MARK + "\n    productLookupSource: 'https://api.xiaomipetrolina.com.br/products',\n    productLookupFound: products.length > 0,"],
];
const CATALOGO_TROCA = ["const intro = 'Segue a lista atualizada de celulares disponíveis. 📱[[BR]][[BR]]';",
  "const intro = source.outrasComplementoV1 === true ? 'Seguem os celulares das outras marcas. 📱[[BR]][[BR]]' /* " + MARK + " */ : 'Segue a lista atualizada de celulares disponíveis. 📱[[BR]][[BR]]';"];

function troca(js, de, para, onde) {
  const n = js.split(de).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora (${n}) em ${onde}: ${de.trim().slice(0, 60)}`);
  return js.replace(de, () => para);
}
function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const achar = (nome) => { const n = next.nodes.filter((x) => x.name === nome); if (n.length !== 1) throw Error(`${MARK}: nó ${nome} (${n.length})`); return n[0].parameters; };
  const aplicar = (nome, fn) => { const p = achar(nome); if (!p.jsCode.includes(MARK)) p.jsCode = fn(p.jsCode); };
  aplicar(POS, (js) => troca(js, POS_ANCORA, POS_BLOCO + POS_ANCORA, POS));
  aplicar(RESOLVER, (js) => { // a 1ª ocorrência é a do topo do nó (as outras ficam dentro de funções, com recuo)
    const i = js.indexOf('\n' + RESOLVER_ANCORA); if (i < 0) throw Error(`${MARK}: âncora do resolver`);
    return js.slice(0, i + 1) + RESOLVER_BLOCO + js.slice(i + 1); });
  aplicar(BUSCA, (js) => { if (!js.trimEnd().endsWith(BUSCA_FIM)) throw Error(`${MARK}: fim do nó ${BUSCA} mudou`);
    return js.trimEnd().slice(0, -BUSCA_FIM.length) + BUSCA_BLOCO + BUSCA_FIM; });
  aplicar(CONTEXTO, (js) => CTX.reduce((atual, [de, para]) => troca(atual, de, para, CONTEXTO), js));
  aplicar(CATALOGO, (js) => troca(js, CATALOGO_TROCA[0], CATALOGO_TROCA[1], CATALOGO));
  return next;
}
module.exports = { patchWorkflow, NODES, MARK, pedidoOutrasMarcas };
