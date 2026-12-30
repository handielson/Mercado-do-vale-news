'use strict';
// marca-do-cadastro-v1 (30/12/2026, dono: "tem que fazer pela marca ... porque os novos que entrarem ja pega pela marca").
// A marca do aparelho é SEMPRE o campo marca do cadastro (products.brand; sem ele, a marca do modelo). Marca nova cadastrada já vale na pergunta,
// na lista, no aviso, no complemento e na ordem: a lista de marcas chega em company-settings?view=bot (phone_brands), lida a cada mensagem.
// Fixo no fluxo só o vocabulário do cliente: redmi/poco/pocophone = Xiaomi, galaxy = Samsung, moto = Motorola, iphone = Apple, e as marcas que
// podem ser pedidas mesmo sem cadastro (para responder "não temos"). Nós compartilhados: vale para WhatsApp e Facebook/Instagram.
const { perguntaDeMarca } = require('./n8n-marca-completa.cjs');
const POS = 'Vendas - Verificar Pos Lista';
const PARSE = 'Parse Classificacao';
const RESOLVER = 'Resolver Acao de Conversacao';
const BUSCA = 'Vendas - Preparar Busca';
const CONTEXTO = 'Vendas - Contexto Produtos';
const NODES = [PARSE, POS, RESOLVER, BUSCA, CONTEXTO];
const MARK = 'marca-do-cadastro-v1';

// Marca do cadastro citada num texto (para os nós que só precisam saber se há marca).
const citaMarca = function citaMarcaV1(texto, marcas) {
  const n = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const t = ' ' + n(texto) + ' ';
  return (Array.isArray(marcas) ? marcas : []).some((m) => n(m) && t.includes(' ' + n(m) + ' '));
};

// Marca do cadastro que não está no vocabulário fixo. Nome que é palavra comum só vale se for mesmo pedido de celular.
const marcaNova = function marcaNovaV1(texto, busca, intencao, marcas, normaliza, conhecida, pergunta) {
  const t = ' ' + normaliza(texto) + ' ', q = ' ' + normaliza(busca) + ' ';
  if (/ (?:capas?|capinhas?|peliculas?|carregador(?:es)?|cabos?|fontes?|fones?|acessorios?|relogios?|smartwatch\w*|tablets?|ipads?|caixas?|controles?|chips?|receptor(?:es)?|cart(?:ao|oes)|televis\w*|tv|notebooks?) /.test(t)) return null;
  for (const nome of Array.isArray(marcas) ? marcas : []) {
    const frase = normaliza(nome); if (!frase || conhecida(frase)) continue;
    const chave = frase.replace(/ /g, ''), citada = t.includes(' ' + frase + ' ');
    const marca = { chave, frase, nome: String(nome).trim() };
    // "celular da X", "aparelho X", "marca X" (mas não "meu celular X")
    if (citada && new RegExp(' (?:celular(?:es)?|aparelhos?|smartphones?|telefones?|marca|modelos?) (?:(?:d[aeo]s?|marca) )*' + frase + ' ').test(t)
      && !new RegExp(' (?:meu|minha|meus|seu|sua) (?:\\w+ )?(?:d[aeo] )?' + frase + ' ').test(t)) return marca;
    if (intencao !== 'vendas_produtos' || !q.includes(' ' + frase + ' ')) continue;
    // o classificador entendeu um pedido dessa marca: só da marca, marca + modelo ou marca + filtro; ou a grafia chegou perto.
    const resto = q.replace(' ' + frase + ' ', ' ').trim();
    if (citada && (pergunta(texto, busca, normaliza, { [frase]: chave }) || (pergunta('tem ' + (resto || 'celular') + ' xiaomi', '', normaliza) && pergunta(String(texto).replace(/\d+\s*(?:gb|g|tb|reais)?/gi, ' '), '', normaliza, { [frase]: chave }))
      || new RegExp(' ' + frase + ' (?:[a-z]+ )?[a-z]{0,3}\\d').test(t))) return marca;
    if (!citada && frase.length >= 5 && pergunta(texto, busca, normaliza, { [frase]: chave })) return marca;
  }
  return null;
};

// perguntaDeMarca com marcas extras ({ frase: chave }); o resto da regra é a mesma da marca-completa-v1.
const PERGUNTA = (() => {
  let s = perguntaDeMarca.toString();
  const t = (de, para) => { if (s.split(de).length !== 2) throw Error(`${MARK}: perguntaDeMarca mudou (${de.slice(0, 40)})`); s = s.replace(de, () => para); };
  t('(texto, buscaClassificada, normaliza)', '(texto, buscaClassificada, normaliza, extras = {})');
  t("apple: 'iphone' };", "apple: 'iphone' };\n  const juntaV2 = (v) => Object.entries(extras).reduce((a, [frase, chave]) => (' ' + a + ' ').split(' ' + frase + ' ').join(' ' + chave + ' ').trim(), normaliza(v));\n  for (const chave of Object.values(extras)) marcas[chave] = chave;");
  t("algumas outro '", "algumas outro outros outra outras '");
  t("const palavras = normaliza(texto).split(' ')", "const palavras = juntaV2(texto).split(' ')");
  t("const lida = normaliza(buscaClassificada).split(' ')", "const lida = juntaV2(buscaClassificada).split(' ')");
  return s;
})();

const MARCAS_SRC = (fonte) => `(Array.isArray(${fonte}?.phone_brands) && ${fonte}.phone_brands.length ? ${fonte}.phone_brands : ((() => { try { return $getWorkflowStaticData('global').phoneBrandsV1?.marcas || []; } catch (_) { return []; } })()))`;

const TROCAS = {
  [PARSE]: [
    ['const genericPurchaseInquiryV1 = genericPurchaseV1 && !specificProductV1 && !explicitHumanRequestV1;',
      `// ${MARK}: "quero comprar um <marca>" cita o produto, para qualquer marca de celular do cadastro.
const marcaCadastroCitadaV1 = intencao === 'vendas_produtos' && (${citaMarca.toString()})(source.conversation, ${MARCAS_SRC('null')});
const genericPurchaseInquiryV1 = genericPurchaseV1 && !specificProductV1 && !marcaCadastroCitadaV1 && !explicitHumanRequestV1;`],
  ],
  [POS]: [
    ['staticData.salesPostList = staticData.salesPostList || {};\n// payjoy-approved-list-v1:above-approved',
      `staticData.salesPostList = staticData.salesPostList || {};
// ${MARK}: marcas dos celulares ativos, vindas do cadastro; a cópia guardada serve aos nós que rodam antes desta consulta.
if (Array.isArray(companySettingsPayloadV375.phone_brands) && companySettingsPayloadV375.phone_brands.length) staticData.phoneBrandsV1 = { em: Date.now(), marcas: companySettingsPayloadV375.phone_brands };
const marcaCadastroCitadaV1 = (texto) => (${citaMarca.toString()})(texto, staticData.phoneBrandsV1?.marcas);
// payjoy-approved-list-v1:above-approved`],
    ['  if (/\\b(?:xiaomi|xiomi|redmi|redimi|poco|samsung|', '  if (/\\b(?:xiaomi|xiomi|redmi|redimi|poco|pocophone|pocofone|samsung|'],
    ["  const modoOutrasV1 = source.intencao === 'pedido_humano' ? '' :", "  const modoOutrasV1 = source.intencao === 'pedido_humano' || (marcaCadastroCitadaV1(source.conversation) && !/^\\s*(?:sim|s|ss|claro|ok|quero|pode)\\b/i.test(String(source.conversation || ''))) ? '' :"],
    ["  || (String(source.intencao || '') === 'vendas_produtos' && /\\b(?:preco|valor|quanto|redmi|poco|iphone|samsung|realme|motorola)\\b/.test(normalized));",
      "  || (String(source.intencao || '') === 'vendas_produtos' && (/\\b(?:preco|valor|quanto|redmi|poco|iphone|samsung|realme|motorola)\\b/.test(normalized) || marcaCadastroCitadaV1(normalized)));"],
    ["/\\b(?:redmi|poco|iphone|samsung|realme|motorola)\\b/i.test(String(row?.text || '')));", "(/\\b(?:redmi|poco|iphone|samsung|realme|motorola)\\b/i.test(String(row?.text || '')) || options.some((option) => option?.name && normalize(row?.text).includes(normalize(option.name)))));"],
    ['|redmi|poco|xiaomi|realme|samsung|motorola|iphone|oukitel|infinix|tecno)\\b/.test(normalized)) return null;', '|redmi|poco|xiaomi|realme|samsung|motorola|iphone|oukitel|infinix|tecno)\\b/.test(normalized) || marcaCadastroCitadaV1(normalized)) return null;'],
    ['  const genericBrandV421 = /^(?:poco|redmi|xiaomi|realme|samsung|motorola|moto|infinix|tecno)s?$/.test(normalizedPhotoQueryV421);',
      '  const genericBrandV421 = /^(?:poco|redmi|xiaomi|realme|samsung|motorola|moto|infinix|tecno)s?$/.test(normalizedPhotoQueryV421) || (staticData.phoneBrandsV1?.marcas || []).some((m) => normalize(m) === normalizedPhotoQueryV421);'],
  ],
  [RESOLVER]: [
    ["const catalogSendRequestV337 = /\\b(?:enviar|envio|envia|mande|manda)\\b/.test(deliveryIntentTextV337) && /", "const catalogSendRequestV337 = /\\b(?:enviar|envio|envia|mande|manda)\\b/.test(deliveryIntentTextV337) && (marcaCadastroCitadaV1 || /"],
    ['|xiaomi|redmi|poco|samsung|motorola|iphone)\\b/.test(deliveryIntentTextV337);', '|xiaomi|redmi|poco|samsung|motorola|iphone)\\b/.test(deliveryIntentTextV337));'],
    ['const explicitPhone5gContextV338 = /', 'const explicitPhone5gContextV338 = marcaCadastroCitadaV1 || /'],
    ['const selectedOtherBrandV1 = /', "const selectedOtherBrandV1 = ((typeof marcaCadastroCitadaV1 !== 'undefined' && marcaCadastroCitadaV1) || /"],
    ['oukitel|realme|poco|redmi|xiaomi)\\b/.test(selectedTextV1)', 'oukitel|realme|poco|redmi|xiaomi)\\b/.test(selectedTextV1))'],
  ],
  [BUSCA]: [
    ['const meaningfulTokens = normalized\n', `// ${MARK}: marca do cadastro fora do vocabulário fixo entra aqui, só quando o cliente pediu mesmo um celular dela.
const perguntaDeMarcaV2 = ${PERGUNTA};
const marcaCadastroV1 = source.requestedDeviceBrand || detectDeviceBrand(rawText) ? null : (${marcaNova.toString()})(rawText, classifiedSearchQuery, String(source.intencao || ''),
  ${MARCAS_SRC('source.salesCompanySettingsPayloadV1')}, normalize, (frase) => Boolean(detectDeviceBrand(frase)), perguntaDeMarcaV2);
if (marcaCadastroV1) { deviceBrandAliases[marcaCadastroV1.chave] = [marcaCadastroV1.frase]; deviceBrandLabels[marcaCadastroV1.chave] = marcaCadastroV1.nome; }
const meaningfulTokens = normalized
`],
    ['const requestedDeviceBrand = String(source.requestedDeviceBrand || detectDeviceBrand(', "const requestedDeviceBrand = String(source.requestedDeviceBrand || (marcaCadastroV1 && marcaCadastroV1.chave) || detectDeviceBrand("],
    ['const brandAliasesForModel = Object.values(deviceBrandAliases).flat();', "const brandAliasesForModel = Object.values(deviceBrandAliases).flat().flatMap((alias) => alias.split(' '));"],
    ['  ? (requestedDeviceModelStartV1 ? requestedDeviceModelTextV1.slice(requestedDeviceModelStartV1.index) : requestedDeviceModelTextV1)',
      "  ? (marcaCadastroV1 ? (' ' + requestedDeviceModelTextV1 + ' ').replace(' ' + marcaCadastroV1.frase + ' ', ' ').trim() || requestedDeviceModelTextV1 // o nome do modelo no cadastro não repete a marca\n    : requestedDeviceModelStartV1 ? requestedDeviceModelTextV1.slice(requestedDeviceModelStartV1.index) : requestedDeviceModelTextV1)"],
    ['|motorola|moto|infinix)\\b/g)].map((m) => m[1]);\n', "|motorola|moto|infinix)\\b/g)].map((m) => m[1]);\n    if (!found.length && marcaCadastroV1 && (' ' + t + ' ').includes(' ' + marcaCadastroV1.frase + ' ')) found.push(marcaCadastroV1.chave); // " + MARK + '\n'],
    // "poco até 1500": o número é o teto de preço, não um modelo
    [".replace(/\\b\\d{1,4} ?(?:gb|g|tb|t|gigas?)\\b/g, '#');\n  const lineOfV1", ".replace(/\\b\\d{1,4} ?(?:gb|g|tb|t|gigas?)\\b/g, '#')\n    .replace(Number(salesFilterPatchV288.maxPriceCents || 0) > 0 ? /\\b(?:ate|no maximo|maximo|max|abaixo d[eoa]s?|menos d[eoa]s?|na faixa d[eoa]s?|faixa d[eoa]s?|por volta d[eoa]s?|uns|r) (?:d[eo] )?(?:r )?(?:\\d{1,3} \\d{3}|\\d{1,6})(?: \\d{2})?(?: (?:mil|reais|conto))?\\b/g : /$^/, '#');\n  const lineOfV1"],
    ['const brands = [...new Set(found.map((f) => brandOfV1[f]))];', 'const brands = [...new Set(found.map((f) => brandOfV1[f] || f))];'],
    ['label: family ? labels[family] : brandLabels[brands[0]] };', 'label: family ? labels[family] : brandLabels[brands[0]] || deviceBrandLabels[brands[0]] };'],
    ["infinix: 'Infinix' }[lineV1.brand] || lineV1.brand,", "infinix: 'Infinix' }[lineV1.brand] || deviceBrandLabels[lineV1.brand] || lineV1.brand,"],
    ['return linhas.some((l) => lista.test(l) && !marca.test(l) &&', "return linhas.some((l) => lista.test(l) && !marca.test(l) && !l.includes(limpa(out.requestedDeviceBrandLabel) || '-') &&"],
    ["  if (outM.requestedDeviceBrand === 'xiaomi' && !source.outrasMarcasPedidoV1?.modo", "  if (outM.requestedDeviceBrand && !source.outrasMarcasPedidoV1?.modo"],
    // (na v1.2.1322 o \\b saiu como caractere de controle; aqui fica certo)
    [/ {4}if \(soMarcaV1 && !\/(?:\x08|\\b)note(?:\x08|\\b)\/\.test\(normalized\)\) Object\.assign/, "    if (soMarcaV1 && (outM.requestedDeviceBrand === 'xiaomi' || marcaCadastroV1) && !/\\bnote\\b/.test(normalized)) Object.assign"],
    ["    if (!comFiltroV1 && !outM.specificDeviceModelRequest && !outM.requestedDeviceModelQuery && ['poco', 'redmi'].includes(outM.requestedDeviceFamily)) outM.requestedDeviceFamily = '';",
      `    // ${MARK}: "redmi 256gb", "poco até 1500", "galaxy" = a marca inteira (+ filtro). Família só fica para linha de verdade ("redmi note").
    if (!outM.specificDeviceModelRequest && !outM.requestedDeviceModelQuery && ['poco', 'redmi', 'galaxy', 'moto'].includes(outM.requestedDeviceFamily)) outM.requestedDeviceFamily = '';`],
  ],
  [CONTEXTO]: [
    ["const searchText = normalize([base.productSearchTerm,", `// ${MARK}: a marca do aparelho é o campo marca do cadastro (reserva: marca do modelo). O nome do produto nunca decide a marca.
const marcaChaveV1 = (valor) => { const n = normalize(valor);
  if (/\\b(?:xiaomi|redmi|poco|pocophone|pocofone)\\b/.test(n)) return 'xiaomi';
  if (/\\b(?:apple|iphone)\\b/.test(n)) return 'iphone';
  if (/\\b(?:samsung|galaxy)\\b/.test(n)) return 'samsung';
  if (/\\b(?:motorola|moto)\\b/.test(n)) return 'motorola';
  return n.replace(/ /g, ''); };
const marcaDoCadastroV1 = (product) => String(product?.brand || '').trim() || String(base.salesCompanySettingsPayloadV1?.phone_model_brands?.[String(product?.model_id || product?.modelId || '')] || '').trim();
const searchText = normalize([base.productSearchTerm,`],
    ['const isSmartphoneProduct = (product) => {\n', "const isSmartphoneProduct = (product) => {\n  if (String(product?.category_id || product?.categoryId || '') === '8b7c4852-c195-4527-8fd7-c3cc2debda42') return true; // " + MARK + ': categoria, não o nome\n'],
    ["      brand: product.brand || '',\n      sku:", "      brand: marcaDoCadastroV1(product),\n      categoryId: String(product.category_id || product.categoryId || ''),\n      sku:"],
    [/  if \(requestedDeviceFamiliesMetaV1\.length\) \{\n    const name = normalize[\s\S]*?\n  return aliases\.some\(\(alias\) => new RegExp\('\\\\b' \+ alias \+ '\\\\b'\)\.test\(text\)\);\n\};/,
      `  const marca = marcaChaveV1(product.brand);
  if (requestedDeviceFamiliesMetaV1.length) return requestedDeviceFamiliesMetaV1.some((family) => marcaChaveV1(family) === marca);
  if (!requestedDeviceBrand || marca !== requestedDeviceBrand) return false;
  if (!requestedDeviceFamilyV365) return true;
  // linha dentro da marca ("redmi note", "realme note"): aí sim é o nome; o cadastro às vezes não repete a marca ("Note 80").
  const linha = requestedDeviceFamilyV365.replace(/^(?:redmi|realme) (?=note$)/, '');
  return new RegExp('\\\\b' + linha + '\\\\b').test(normalize([product.name, product.originalName].filter(Boolean).join(' ')));
};`],
    ['(isCompleteCategoryRequest || marcaCompletaV1 ||', '(isCompleteCategoryRequest || marcaCompletaV1 || (requestedDeviceBrand && !requestedDeviceModelQuery) ||'],
    [/const outrasForaDaMarcaV1 = [\s\S]*?\n\}\);\n/, `const outrasForaDaMarcaV1 = (pedido) => { const pedidas = ((pedido.familias || []).length ? pedido.familias : [pedido.marca]).filter(Boolean).map(marcaChaveV1);
  return pedidas.length ? primaryDeviceProducts.filter((product) => !isAccessoryProduct(product) && toNumber(product.stock) > 0 && !pedidas.includes(marcaChaveV1(product.brand))) : []; };
`],
    [/const brandOrderKeyV1 = \(s\) => \{[\s\S]*?\n\};\n/, 'const brandOrderKeyV1 = marcaChaveV1;\n'],
    [/const quoteBrandGroupV227 = \(product\) => \{[^\n]*\n(?:  const primeiro[^\n]*\n)?/, 'const quoteBrandGroupV227 = (product) => { const g = quoteBrandGroupBaseV1(product); return { label: g.label, rank: brandOrderRankV1(g.label, g.rank) }; };\n'],
    [/const quoteBrandGroupBaseV1 = \(product\) => \{[\s\S]*?\n\};\n/, `const marcaNomesV1 = new Map();
const quoteBrandGroupBaseV1 = (product) => {
  const nome = marcaDoCadastroV1(product), chave = marcaChaveV1(nome);
  if (!chave) return { label: 'Outras marcas', rank: 99 };
  // só o nome para o cliente: cita POCO quando há algum em estoque
  if (chave === 'xiaomi') return { label: sortedProducts.some((item) => /\\bpoco\\b/.test(normalize([item?.name, item?.originalName].filter(Boolean).join(' ')))) ? 'Xiaomi/POCO' : 'Xiaomi / Redmi', rank: 50 };
  if (chave === 'iphone') return { label: 'Apple / iPhone', rank: 50 };
  if (!marcaNomesV1.has(chave)) marcaNomesV1.set(chave, nome); // "REALME" e "Realme" são a mesma marca
  return { label: marcaNomesV1.get(chave), rank: 50 };
};
`],
    [/    const chaveGrupo = [^\n]*\n/, ''],
    ['new Set(products.map((product) => chaveGrupo(quoteBrandGroupV227(product).label)));', 'new Set(products.map((product) => quoteBrandGroupV227(product).label));'],
    ['const nome = chaveGrupo(g.label);', 'const nome = g.label;'],
  ],
};
TROCAS[RESOLVER].push(['\nconst safeJsonParse = (value) => {', `\n// ${MARK}: marca de celular do cadastro citada num pedido de produto.
const marcaCadastroCitadaV1 = String($json.intencao || '') === 'vendas_produtos' && (${citaMarca.toString()})(text, ${MARCAS_SRC('$json.salesCompanySettingsPayloadV1')});
const safeJsonParse = (value) => {`]);

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const achar = (nome) => { const n = next.nodes.filter((x) => x.name === nome); if (n.length !== 1) throw Error(`${MARK}: nó ${nome} (${n.length})`); return n[0].parameters; };
  if (!achar(CONTEXTO).jsCode.includes('marca-completa-v1')) throw Error(`${MARK}: precisa do marca-completa-v1 antes`);
  for (const nome of NODES) {
    const p = achar(nome); if (p.jsCode.includes(MARK)) continue;
    for (const [de, para] of TROCAS[nome]) {
      const n = de instanceof RegExp ? (p.jsCode.match(new RegExp(de.source, 'g')) || []).length : p.jsCode.split(de).length - 1;
      if (n !== 1) throw Error(`${MARK}: âncora (${n}) em ${nome}: ${String(de).trim().slice(0, 70)}`);
      p.jsCode = p.jsCode.replace(de, () => para);
    }
    if (nome === BUSCA) { // a pergunta de marca passa a aceitar a marca do cadastro
      const i = p.jsCode.lastIndexOf('const soMarcaV1 = ('), f = ')(rawText, classifiedSearchQuery, normalize);', j = p.jsCode.indexOf(f, i);
      if (i < 0 || j < 0) throw Error(`${MARK}: soMarcaV1`);
      p.jsCode = p.jsCode.slice(0, i) + 'const soMarcaV1 = perguntaDeMarcaV2(rawText, classifiedSearchQuery, normalize, marcaCadastroV1 ? { [marcaCadastroV1.frase]: marcaCadastroV1.chave } : {});' + p.jsCode.slice(j + f.length);
    }
    new Function('$json', '$input', '$', '$getWorkflowStaticData', '$execution', '$runIndex', 'helpers', 'return (async()=>{' + p.jsCode + '\n})'); // sintaxe
  }
  return next;
}
module.exports = { patchWorkflow, NODES, MARK, citaMarca, marcaNova, PERGUNTA };
