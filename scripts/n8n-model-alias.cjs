'use strict';

// model-alias-v1 (04/12/2026, regra do dono 10:58): "quando algum cliente perguntar por 'A17 Pró Max', que é da marca Hotwav, preciso
// que mande o 'C17 Plus'".
// Regras:
// 1) "Vendas - Preparar Busca" tem uma TABELA EDITÁVEL no topo (MODEL_ALIASES_V1): "modelo pedido → modelo nosso". Para acrescentar
//    outro, basta copiar uma linha da tabela no código do nó (n8n → Vendas - Preparar Busca), sem mexer no resto. Também aceita a mesma
//    tabela vinda das configurações da loja (campo bot_model_aliases), se um dia existir no admin.
// 2) Reconhece "A17 Pro Max", "A17 Pró Max", "a17 promax", "a 17 pro max", "a17 pm", "hotwav a17", "hotwav" (com ou sem A17).
//    Não pega "Galaxy A17", "Redmi A7 Pró", "Redmi A5" (A17 só vale com "pro max"; Hotwav sozinho vale).
// 4) "Vendas - Contexto Produtos": produto da categoria Smartphones conta como aparelho mesmo com marca fora da lista de palavras
//    (Oukitel). Antes o C17 Plus sumia de toda busca por modelo e só aparecia na lista completa.
// 3) A busca vira o modelo nosso (C17 Plus, orçamento normal com ficha/foto) e a resposta começa avisando, em linhas curtas:
//    "O A17 Pro Max da Hotwav nós não trabalhamos 😊" / "O equivalente que temos é o Oukitel C17 Plus:".
//    Se o C17 Plus estiver esgotado: "O equivalente seria o Oukitel C17 Plus, que está esgotado no momento 😕" / "Vou te mostrar o que
//    temos hoje em estoque:" + a lista em estoque (sem cor, memória ou preço do esgotado).
const MARK = 'model-alias-v1';
const PREP = 'Vendas - Preparar Busca';
const CONTEXTO = 'Vendas - Contexto Produtos';
const NODES = [PREP, CONTEXTO];

const TABLE = `// ${MARK}: TABELA EDITÁVEL "modelo pedido → modelo nosso" (regra do dono 04/12/2026).
// Para acrescentar outro modelo, copie uma linha e troque os textos:
//   pedidos: como o cliente costuma escrever (minúsculas, sem acento; "pro max" já cobre "promax", "pró max", "pm" depois do número);
//   nosso: nome do produto como está no cadastro; marca: marca do nosso; pedidoNome: como falar do modelo pedido na resposta.
const MODEL_ALIASES_V1 = [
  { pedidos: ['a17 pro max', 'hotwav'], nosso: 'C17 Plus', marca: 'Oukitel', pedidoNome: 'A17 Pro Max da Hotwav' },
];
`;

const P_ANCHOR = 'return preparedResultFamilyLineV1;';
const P_BLOCK = String.raw`// ${MARK}: modelo que não trabalhamos → o equivalente nosso da tabela MODEL_ALIASES_V1.
try {
  const outA = preparedResultFamilyLineV1[0].json;
  const tableA = [...MODEL_ALIASES_V1, ...(Array.isArray(source.salesCompanySettingsPayloadV1?.bot_model_aliases) ? source.salesCompanySettingsPayloadV1.bot_model_aliases : [])];
  const textA = normalize([rawText, classifiedSearchQuery].filter(Boolean).join(' '))
    .replace(/\ba\s+(\d{1,3})\b/g, 'a$1').replace(/\bpro\s*max\b|\bpromax\b/g, 'pro max').replace(/\b(a\d{1,3})\s+pm\b/g, '$1 pro max');
  const hitA = tableA.find((row) => Array.isArray(row?.pedidos) && row.pedidos.some((p) => {
    const phrase = normalize(p).replace(/\bpro\s*max\b|\bpromax\b/g, 'pro max');
    return phrase && new RegExp('\\b' + phrase.replace(/\s+/g, '\\s+') + '\\b').test(textA);
  }));
  if (hitA && hitA.nosso && !outA.accessoryRequest) {
    const ourA = String(hitA.nosso).trim();
    const fullA = [hitA.marca, ourA].filter(Boolean).join(' ');
    Object.assign(outA, {
      specificDeviceModelRequest: true, requestedDeviceModelQuery: normalize(ourA), requestedDeviceModelLabel: ourA,
      requestedDeviceBrand: '', requestedDeviceBrandLabel: '', requestedDeviceFamily: '', familyLineRequestV1: undefined,
      productCategoryId: SMARTPHONES_CATEGORY_ID, productSearchTerm: 'smartphones', productSearchKind: 'busca',
      requestedRamGb: [], requestedStorageGb: [], phoneMemoryFilterRequest: false, memoryFilterLabel: '', maxPriceCents: 0,
      // como em toda busca por modelo exato: não herda teto de preço de antes (senão o equivalente some da lista)
      salesFilters: { ...(outA.salesFilters || {}), maxPriceCents: 0, budgetMaxCents: null },
      modelAliasNoticeV1: 'O ' + (hitA.pedidoNome || 'modelo que você pediu') + ' nós não trabalhamos 😊[[BR]]O equivalente que temos é o ' + fullA + ':',
      modelAliasSoldOutV1: 'O ' + (hitA.pedidoNome || 'modelo que você pediu') + ' nós não trabalhamos 😊[[BR]]O equivalente seria o ' + fullA
        + ', que está esgotado no momento 😕[[BR]]Vou te mostrar o que temos hoje em estoque:',
    });
  }
} catch (_) {}
` + P_ANCHOR;

const C_ANCHOR = 'const variantPrefixWrapV1 = (text) => {';
const C_BLOCK = String.raw`// ${MARK}: aviso do modelo trocado pelo equivalente (tabela do "Vendas - Preparar Busca").
const modelAliasWrapV1 = (text) => {
  try {
    if (!text || !base.modelAliasNoticeV1) return text;
    const unavailableIntroV1 = 'Nao encontrei esse modelo no estoque atual. Vou te encaminhar o que temos hoje em estoque:';
    if (String(text).startsWith(unavailableIntroV1)) return base.modelAliasSoldOutV1 + String(text).slice(unavailableIntroV1.length);
    if (/^No momento não temos o |está esgotado no momento/.test(String(text))) return text;
    return base.modelAliasNoticeV1 + '[[MSG]]' + text;
  } catch (_) { return text; }
};
` + C_ANCHOR;
// Oukitel (e qualquer marca fora da lista de palavras de celular) com a categoria Smartphones também é aparelho: antes o C17 Plus
// ficava com prioridade 2 e sumia de toda busca por modelo (só aparecia na lista completa).
const C_OLD_PRIORITY = "  const category = categoryText(product);\n  if (['smartphone', 'smartphones', 'celular', 'celulares'].some((word) => category.includes(word))) return 0;";
const C_NEW_PRIORITY = "  const category = categoryText(product);\n  if (String(product?.category_id || product?.categoryId || '') === '8b7c4852-c195-4527-8fd7-c3cc2debda42') return 0; // " + MARK + ": categoria Smartphones\n  if (['smartphone', 'smartphones', 'celular', 'celulares'].some((word) => category.includes(word))) return 0;";
const C_OLD_OPEN = '    deterministicCatalogOutput: variantPrefixWrapV1((() => { // model-variant-v1';
const C_NEW_OPEN = '    deterministicCatalogOutput: modelAliasWrapV1(variantPrefixWrapV1((() => { // model-variant-v1 + ' + MARK;
const C_OLD_CLOSE = '    })()),\n    requestedConfigurationUnavailable:';
const C_NEW_CLOSE = '    })())),\n    requestedConfigurationUnavailable:';

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const get = (name) => { const node = next.nodes.find((n) => n.name === name); if (!node) throw new Error(`${MARK}: nó ${name} não encontrado`); return node; };
  const prep = get(PREP).parameters;
  if (!prep.jsCode.includes(MARK)) {
    let c = TABLE + prep.jsCode;
    c = once(c, P_ANCHOR, P_BLOCK, 'retorno');
    new Function('$', '$json', '$getWorkflowStaticData', c);
    prep.jsCode = c;
  }
  const ctx = get(CONTEXTO).parameters;
  if (!ctx.jsCode.includes(MARK)) {
    let c = once(ctx.jsCode, C_ANCHOR, C_BLOCK, 'aviso');
    c = once(c, C_OLD_PRIORITY, C_NEW_PRIORITY, 'prioridade');
    c = once(c, C_OLD_OPEN, C_NEW_OPEN, 'saída (abre)');
    c = once(c, C_OLD_CLOSE, C_NEW_CLOSE, 'saída (fecha)');
    new Function('$', '$json', '$input', '$getWorkflowStaticData', c);
    ctx.jsCode = c;
  }
  return next;
}

module.exports = { MARK, NODES, PREP, CONTEXTO, patchWorkflow };
