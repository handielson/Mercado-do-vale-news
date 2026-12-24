'use strict';
// pos-lista-loop-guard-v1 (24/12/2026): sem entender a resposta depois da lista, o robô repetia pós-lista → resolver → pós-lista
// sem parar (até 3.210 voltas, 58 min, cliente sem resposta). Na segunda volta ele sai e responde pelo atendimento geral.
// taxas-uma-vez-v1: a tabela de taxas é buscada uma vez por lista, não uma vez por produto (eram 166).
// lista-completa-mais-marca-v1: "quero a lista de celulares" + "quais Xiaomi vocês têm?" em mensagens juntas → lista completa (saía só a marca).
// Os três nós são compartilhados: vale para WhatsApp e Facebook/Instagram.
const RESOLVER = 'Resolver Acao de Conversacao';
const TAXAS = 'Vendas - Buscar Taxas';
const BUSCA = 'Vendas - Preparar Busca';
const NODES = [RESOLVER, TAXAS, BUSCA];
const MARK_LISTA = 'lista-completa-mais-marca-v1';
const MARK = 'pos-lista-loop-guard-v1';
const ACTIONS = ['selecionar_item_lista', 'pedir_foto_item', 'calcular_parcelamento', 'buscar_cep', 'continuar_pedido'];
const TROCAS = [
  ["const action = allowedActions.has(String(decision.acao || '')) ? String(decision.acao) : 'perguntar_esclarecimento';",
    `const actionBaseV1 = allowedActions.has(String(decision.acao || '')) ? String(decision.acao) : 'perguntar_esclarecimento';
// ${MARK}: a pós-lista já voltou para cá sem resolver; repetir daria a mesma resposta para sempre.
const posListaLoopV1 = (typeof $runIndex === 'number' ? $runIndex : 0) >= 1 && ${JSON.stringify(ACTIONS)}.includes(actionBaseV1);
const action = posListaLoopV1 ? 'perguntar_esclarecimento' : actionBaseV1;`],
  ['    conversationDecision: decision,',
    `    conversationDecision: posListaLoopV1 ? { ...decision, acao: action, motivo: '${MARK}' } : decision,
    ...(posListaLoopV1 ? { aiResponseGuidance: 'O cliente respondeu no meio de um atendimento e a mensagem não casou com um item da lista. Responda à mensagem atual usando o histórico, siga de onde a conversa parou e faça no máximo uma pergunta curta. Se ele não quiser o produto, aceite sem insistir. Não repita a lista e não invente preço, prazo ou estoque.' } : {}),`],
];

// Só vale com mensagens separadas: "lista de celulares da Xiaomi" numa mensagem só continua sendo a lista da marca.
const pedeListaCompleta = function pedeListaCompletaV1(texto, out) {
  const limpa = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const linhas = String(texto || '').split(/\n+/).map(limpa).filter(Boolean);
  const familias = Array.isArray(out.requestedDeviceFamiliesMetaV1) ? out.requestedDeviceFamiliesMetaV1 : [];
  if (linhas.length < 2 || (!out.requestedDeviceBrand && !out.requestedDeviceFamily && !familias.length)) return false;
  if (out.specificDeviceModelRequest || out.requestedDeviceModelQuery || out.accessoryRequest || out.tabletCatalogV1 || out.payjoyApprovedListV1
    || out.salesCheapestFirstV1 || out.salesRecommendationV1 || out.phoneMemoryFilterRequest || out.phoneNfcFilterRequest || out.phone5gFilterRequest
    || out.modelAliasNoticeV1 || out.structuredPhoneComparison || Number(out.maxPriceCents) > 0) return false;
  if (/\d|\b(?:nao|nem|so|somente|apenas)\b/.test(linhas.join(' '))) return false;
  const marca = /\b(?:xiaomi|xiomi|redmi|redimi|poco|samsung|galaxy|motorola|moto|realme|infinix|tecno|oukitel|hotwav|apple|iphones?|lg|nokia|honor|huawei|oppo|vivo|jovi|asus)\b/;
  const lista = /\b(?:lista|tabela|catalogo|todos os (?:celulares|aparelhos|modelos|smartphones)|quais (?:sao )?(?:os )?(?:celulares|aparelhos|smartphones))\b/;
  const outroProduto = /\b(?:capas?|capinhas?|peliculas?|carregador(?:es)?|fones?|cabos?|acessorios?|relogios?|smartwatch(?:es)?|tablets?|ipads?|caixas?|entregas?|pagamentos?|parcelas?)\b/;
  return linhas.some((l) => lista.test(l) && !marca.test(l) && !outroProduto.test(l));
};
const BUSCA_FIM = '\nreturn preparedResultFamilyLineV1;';
const BUSCA_BLOCO = `
// ${MARK_LISTA}: pediu a lista e, noutra mensagem, perguntou de uma marca → lista completa.
try {
  const outL = preparedResultFamilyLineV1[0].json;
  const pedeListaCompletaV1 = ${pedeListaCompleta.toString()};
  if (pedeListaCompletaV1(rawText, outL)) Object.assign(outL, { requestedDeviceBrand: '', requestedDeviceBrandLabel: '', requestedDeviceFamily: '',
    requestedDeviceFamiliesMetaV1: [], familyLineRequestV1: undefined, productCategoryId: SMARTPHONES_CATEGORY_ID, productSearchTerm: 'smartphones',
    productSearchKind: 'categoria', explicitPhoneDeviceRequest: true, listaCompletaMaisMarcaV1: true });
} catch (_) {}`;

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const achar = (nome) => { const n = next.nodes.filter((x) => x.name === nome); if (n.length !== 1) throw Error(`${MARK}: nó ${nome} (${n.length})`); return n[0]; };
  const resolver = achar(RESOLVER);
  if (!resolver.parameters.jsCode.includes(MARK)) for (const [de, para] of TROCAS) {
    const n = resolver.parameters.jsCode.split(de).length - 1;
    if (n !== 1) throw Error(`${MARK}: âncora (${n}) ${de.slice(0, 50)}`);
    resolver.parameters.jsCode = resolver.parameters.jsCode.replace(de, () => para);
  }
  achar(TAXAS).executeOnce = true;
  const busca = achar(BUSCA);
  if (!busca.parameters.jsCode.includes(MARK_LISTA)) {
    if (!busca.parameters.jsCode.trimEnd().endsWith(BUSCA_FIM)) throw Error(`${MARK_LISTA}: fim do nó mudou`);
    busca.parameters.jsCode = busca.parameters.jsCode.trimEnd().slice(0, -BUSCA_FIM.length) + BUSCA_BLOCO + BUSCA_FIM;
  }
  return next;
}
module.exports = { patchWorkflow, NODES, MARK, MARK_LISTA, ACTIONS, pedeListaCompleta };
