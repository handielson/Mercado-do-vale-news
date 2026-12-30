'use strict';
// marca-completa-v1 (30/12/2026): "tem xiaomi?", "vcs tem samsung", "quero ver realme" → todos os aparelhos da marca em estoque, no formato da lista
// (iam para a IA com no máximo 6; depois de outra lista, saíam sem lista). O aviso das outras marcas é o de outras-marcas-v1.
// grupo-xiaomi-v1 (30/12/2026, dono: "xiaomi e pocophone tem que andar junto"): Xiaomi, Redmi e POCO/Pocophone são uma marca só na lista, no aviso e no complemento.
// Só pergunta de marca sem modelo, sem filtro e sem outro assunto; o resto segue como antes. Os dois nós são compartilhados (WhatsApp e Meta).
const BUSCA = 'Vendas - Preparar Busca';
const CONTEXTO = 'Vendas - Contexto Produtos';
const NODES = [BUSCA, CONTEXTO];
const MARK = 'marca-completa-v1';

// Lista branca: toda palavra além da marca tem que ser de pedido/cumprimento. Palavra desconhecida = outro assunto.
const perguntaDeMarca = function perguntaDeMarcaV1(texto, buscaClassificada, normaliza) {
  const marcas = { xiaomi: 'xiaomi', redmi: 'xiaomi', poco: 'xiaomi', pocophone: 'xiaomi', pocofone: 'xiaomi', samsung: 'samsung', galaxy: 'samsung', motorola: 'motorola', moto: 'motorola', realme: 'realme', infinix: 'infinix', iphone: 'iphone', iphones: 'iphone', apple: 'iphone' };
  const livres = new Set(('a o as os e um uma uns umas de do da dos das no na nos nas em com por para pra que q se me mim eu vc vcs voce voces ce ces tu ai aqui la hoje agora ainda tambem tb so algum alguns alguma algumas outro '
    + 'tem temos teria tens ter tiver tenha tenham possui vende vendem vendendo trabalha trabalham quero queria gostaria preciso procuro procurando busco buscando interesse interessado interessada tenho estou to ta esta sou '
    + 'ver olhar conhecer saber comprar pegar escolher manda mande mandar envia envie enviar mostra mostre mostrar passa passe passar pode podem poderia consegue '
    + 'qual quais quanto quantos custa custam valor valores preco precos lista tabela catalogo opcao opcoes modelo modelos linha marca marcas celular celulares cel aparelho aparelhos smartphone smartphones telefone telefones '
    + 'disponivel disponiveis estoque loja venda vender todos todas tudo '
    + 'oi oie ola opa bom boa dia tarde noite bem blz beleza favor pfv pf pff obrigado obrigada obg amigo amiga moco moca sim ok certo entao ne sera').split(' '));
  const palavras = normaliza(texto).split(' ').filter(Boolean);
  if (!palavras.length || palavras.length > 25 || /\d/.test(palavras.join(' '))) return false;
  // "não" só na pergunta "vocês não têm X?"
  const semNao = [];
  for (let i = 0; i < palavras.length; i += 1) {
    if (palavras[i] !== 'nao') { semNao.push(palavras[i]); continue; }
    if (!/^(?:tem|teria|vende|vendem|trabalha|trabalham)$/.test(palavras[i + 1] || '') || !/\?/.test(String(texto))) return false;
  }
  const citadas = new Set(semNao.map((p) => marcas[p]).filter(Boolean));
  // "note" só acompanha a marca ("redmi note"): sozinho pode ser notebook ou modelo.
  const resto = semNao.filter((p, i) => !marcas[p] && !livres.has(p) && !(p === 'note' && /^(?:redmi|realme)$/.test(semNao[i - 1] || '')));
  if (citadas.size === 1) return resto.length === 0;
  if (citadas.size > 1 || resto.length !== 1) return false;
  // marca escrita errada ("sansung"): só se o classificador entendeu apenas a marca e a grafia é próxima.
  const lida = normaliza(buscaClassificada).split(' ').filter((p) => p && !livres.has(p));
  if (lida.length !== 1 || !marcas[lida[0]] || resto[0].length < 4) return false;
  const a = resto[0], b = lida[0]; let linha = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) { const nova = [i]; for (let j = 1; j <= b.length; j += 1) nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); linha = nova; }
  return linha[b.length] <= 2;
};

const BUSCA_FIM = '\nreturn preparedResultFamilyLineV1;';
const BUSCA_BLOCO = `
// ${MARK}: pergunta só da marca → o Contexto Produtos lista todos os aparelhos dela.
try {
  const outM = preparedResultFamilyLineV1[0].json;
  const soMarcaV1 = (${perguntaDeMarca.toString()})(rawText, classifiedSearchQuery, normalize);
  // grupo-xiaomi-v1: "redmi e poco" não é modelo; pedido de Redmi ou POCO sem modelo vale para o grupo inteiro ("redmi note" continua sendo a linha).
  if (outM.requestedDeviceBrand === 'xiaomi' && !source.outrasMarcasPedidoV1?.modo && !outM.payjoyApprovedListV1 && !outM.modelAliasNoticeV1) {
    if (soMarcaV1 && !/\\bnote\\b/.test(normalized)) Object.assign(outM, { specificDeviceModelRequest: false, requestedDeviceModelQuery: '', requestedDeviceModelLabel: '' });
    // com filtro (memória, NFC, 5G, preço) continua a parte pedida: "redmi 256gb" são os Redmi (v1.2.945).
    const comFiltroV1 = outM.phoneMemoryFilterRequest || outM.phoneNfcFilterRequest || outM.phone5gFilterRequest || Number(outM.maxPriceCents) > 0 || (outM.requestedRamGb || []).length || (outM.requestedStorageGb || []).length;
    if (!comFiltroV1 && !outM.specificDeviceModelRequest && !outM.requestedDeviceModelQuery && ['poco', 'redmi'].includes(outM.requestedDeviceFamily)) outM.requestedDeviceFamily = '';
  }
  if (!source.outrasMarcasPedidoV1?.modo && outM.requestedDeviceBrand && !(outM.requestedDeviceFamiliesMetaV1 || []).length && outM.productCategoryId === SMARTPHONES_CATEGORY_ID
    && !outM.specificDeviceModelRequest && !outM.requestedDeviceModelQuery && !outM.accessoryRequest && !outM.tabletCatalogV1 && !outM.payjoyApprovedListV1
    && !outM.salesCheapestFirstV1 && !outM.salesRecommendationV1 && !outM.modelAliasNoticeV1 && !outM.photoCatalogRequestedV1
    && !outM.phoneMemoryFilterRequest && !outM.phoneNfcFilterRequest && !outM.phone5gFilterRequest && !outM.requestedNetwork
    && !(outM.requestedRamGb || []).length && !(outM.requestedStorageGb || []).length && !(Number(outM.maxPriceCents) > 0)
    && !outM.cameraPriority && !outM.cameraMinMpx && !outM.screenPriority && !outM.screenType && !outM.screenMinHz
    && !['escolher_item', 'pedir_foto', 'pedir_ficha'].includes(String(source.salesFlowAction || ''))
    && soMarcaV1) {
    outM.marcaCompletaV1 = true;
    // "galaxy" e "moto" são o nome da marca, não uma linha: o cadastro nem sempre repete a palavra ("A07").
    if (['galaxy', 'moto'].includes(outM.requestedDeviceFamily)) outM.requestedDeviceFamily = '';
  }
} catch (_) {}`;

const CTX = [
  ['const unavailableRequestedDevice = unavailableRequestedModel || unavailableRequestedBrand;',
    `const unavailableRequestedDevice = unavailableRequestedModel || unavailableRequestedBrand;
// ${MARK}: pergunta só da marca e ela tem estoque → lista inteira da marca, sem IA. Sem estoque, segue como antes.
const marcaCompletaV1 = base.marcaCompletaV1 === true && prefersSmartphones && matchingRequestedBrandProducts.length > 0 && !unavailableRequestedDevice && !requestedDeviceModelQuery;`],
  ['(isCompleteCategoryRequest || unavailableRequestedDevice || memoryListAllBrandsAppliedV1 ?', '(isCompleteCategoryRequest || marcaCompletaV1 || unavailableRequestedDevice || memoryListAllBrandsAppliedV1 ?'],
  // a lista de outra marca já enviada não é repetição desta; a da mesma marca só não repete se acabou de sair (30 min)
  ['const suppressRepeatedCatalogV342 = !base.outrasMarcasPedidoV1?.modo &&',
    `const mesmaMarcaAgoraV1 = marcaCompletaV1 && outrasListaAntesV1?.outrasMarcasV1?.marca === requestedDeviceBrand
  && String(outrasListaAntesV1.outrasMarcasV1.familia || '') === requestedDeviceFamilyV365 && Date.now() - (Date.parse(outrasListaAntesV1.createdAt || '') || 0) < 30 * 60 * 1000;
const suppressRepeatedCatalogV342 = marcaCompletaV1 ? Boolean(mesmaMarcaAgoraV1 && catalogAlreadyPresentedV340) : !base.outrasMarcasPedidoV1?.modo &&`],
  ['    (isCompleteCategoryRequest && prefersSmartphones && products.length > 0 ||', '    ((isCompleteCategoryRequest || marcaCompletaV1) && prefersSmartphones && products.length > 0 ||'],
  ['    outrasComplementoV1, // outras-marcas-v1', `    ...(marcaCompletaV1 ? { productSearchKind: 'categoria' } : {}), // ${MARK}: sai pela lista pronta, sem IA\n    outrasComplementoV1, // outras-marcas-v1`],
  // grupo-xiaomi-v1: no pedido de duas marcas do Meta, "poco" também é o grupo
  ["      family === 'poco' ? /\\bpoco\\b/.test(name) :", "      family === 'poco' ? /\\b(?:poco|xiaomi|redmi)\\b/.test(name + ' ' + brand) :"],
  ["!pedido.familias.some((f) => f === 'poco' ? tem('poco', nome) : tem(f, tudo))", "!pedido.familias.some((f) => f === 'poco' ? ['poco', 'xiaomi', 'redmi'].some((g) => tem(g, tudo)) : tem(f, tudo))"],
  ["if (pedido.familia) return !tem(pedido.familia, nome);", "if (pedido.familia && pedido.marca !== 'xiaomi') return !tem(pedido.familia, nome); // grupo-xiaomi-v1: o grupo nunca é \"outra marca\" dele mesmo"],
  // na lista, POCO fica sempre colado em Xiaomi / Redmi, mesmo se a ordem das marcas separar os dois
  ['return { label: g.label, rank: brandOrderRankV1(g.label, g.rank) }; };',
    `const rank = brandOrderRankV1(g.label, g.rank); if (!['POCO', 'Xiaomi / Redmi'].includes(g.label)) return { label: g.label, rank };
  const primeiro = Math.min(brandOrderRankV1('Xiaomi / Redmi', 1), brandOrderRankV1('POCO', 2)); return { label: g.label, rank: rank === primeiro ? rank : primeiro + 0.5 }; };`],
  // no aviso, um nome só
  ['const naLista = new Set(products.map((product) => quoteBrandGroupV227(product).label));',
    `const chaveGrupo = (label) => ['POCO', 'Xiaomi / Redmi'].includes(label) ? 'Xiaomi/POCO' : label; // grupo-xiaomi-v1
    const naLista = new Set(products.map((product) => chaveGrupo(quoteBrandGroupV227(product).label)));`],
  ['if (!naLista.has(g.label) && !grupos.has(g.label)) grupos.set(g.label, g.rank); }',
    'const nome = chaveGrupo(g.label); if (!naLista.has(nome) && !(grupos.get(nome) <= g.rank)) grupos.set(nome, g.rank); }'],
];
// "pocophone", "pocofone", "poco phone" e "poco fone" são POCO; "shaomi" e parecidos já viram Xiaomi aqui.
const GRAFIA = ["  .replace(/\\b(?:pocco|poko|pocoo)\\b/g, 'poco')", "  .replace(/\\b(?:pocco|poko|pocoo)\\b/g, 'poco')\n  .replace(/\\bpoco ?(?:ph|f)on[ei]s?\\b(?! (?:de ouvido|bluetooth|sem fio))/g, 'poco') // grupo-xiaomi-v1\n  .replace(/\\b(?:xiomy|xiaomy|xaiomi|shiaomi|ziaomi|xiaomii)\\b/g, 'xiaomi')"];
function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const achar = (nome) => { const n = next.nodes.filter((x) => x.name === nome); if (n.length !== 1) throw Error(`${MARK}: nó ${nome} (${n.length})`); return n[0].parameters; };
  const busca = achar(BUSCA), ctx = achar(CONTEXTO);
  if (!ctx.jsCode.includes('outras-marcas-v1')) throw Error(`${MARK}: precisa do outras-marcas-v1 antes`);
  if (!busca.jsCode.includes(MARK)) {
    if (!busca.jsCode.trimEnd().endsWith(BUSCA_FIM)) throw Error(`${MARK}: fim do nó ${BUSCA} mudou`);
    if (busca.jsCode.split(GRAFIA[0]).length !== 2) throw Error(`${MARK}: âncora das grafias`);
    busca.jsCode = busca.jsCode.replace(GRAFIA[0], () => GRAFIA[1]).trimEnd().slice(0, -BUSCA_FIM.length) + BUSCA_BLOCO + BUSCA_FIM;
  }
  if (!ctx.jsCode.includes(MARK)) for (const [de, para] of CTX) {
    const n = ctx.jsCode.split(de).length - 1;
    if (n !== 1) throw Error(`${MARK}: âncora (${n}) ${de.trim().slice(0, 60)}`);
    ctx.jsCode = ctx.jsCode.replace(de, () => para);
  }
  return next;
}
module.exports = { patchWorkflow, NODES, MARK, perguntaDeMarca };
