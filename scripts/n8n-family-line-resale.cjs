'use strict';

// family-line-list-v1 + used-offer-guard-v1 (02/12/2026). Caso real: cliente 87 8188-5266, execuções 79167 e 79172.
// ERRO 1 (79167): "Opa / manda o modelo aí do chão… / E os valores aí" (áudio) virou busca do termo "modelo do chão" → sem resultado
//   (search_inconclusive) → handoff "Não consegui confirmar qual modelo" → robô pausado, e "Manda os modelos redimi note / E valores"
//   e "Mandar todos modelos" ficaram sem resposta. Mesmo sem a pausa, "redimi" não era reconhecido (busca vazia → handoff) e
//   "redmi note" (linha, sem número) era tratado como modelo exato → "Não encontrei esse modelo".
//   Regra ("Vendas - Preparar Busca"): erro de grafia de marca vira a marca certa (redimi → redmi); pedido de linha/família sem número
//   de modelo (redmi note, redmi, poco, realme, xiaomi…) lista todos os celulares em estoque da linha, com memória se dita;
//   "todos os modelos" sem família, logo depois de pedir uma família (30 min), continua na família; pedido genérico de
//   "modelos + valores" sem marca/modelo reconhecível manda a lista de celulares em vez de chamar atendente.
// ERRO 2 (79172): "Vou vender um agora" (revendedor) caiu no fallback e o Agente Geral respondeu "não compra celulares usados".
//   Regra: a política de usados só sai quando o cliente oferece claramente um aparelho dele (vender o meu, troca, entrada, usado,
//   avaliação…). Fora disso ("Dividir mensagens") a frase sai e, se não sobra nada, vai uma pergunta curta de venda.
//   O prompt do Agente Geral ganha a mesma regra.
const MARK = 'family-line-list-v1';
const MARK2 = 'used-offer-guard-v1';
const PREP = 'Vendas - Preparar Busca';
const SPLIT = 'Dividir mensagens';
const AGENT = 'Agente Geral - Atendimento';
const NODES = [PREP, SPLIT, AGENT];

const OLD_NORMALIZE = "const normalize = (value) => String(value || '')\n  .normalize('NFD')\n  .replace(/[\\u0300-\\u036f]/g, '')\n  .toLowerCase()\n  .replace(/[^a-z0-9\\s]/g, ' ')\n  .replace(/\\s+/g, ' ')\n  .trim();";
const NEW_NORMALIZE = String.raw`// ${MARK}: erro de grafia de marca/linha vira o nome certo (redimi → redmi, xiomi → xiaomi, redmi not → redmi note).
const brandTypoFixV1 = (value) => String(value || '')
  .replace(/\b(?:redimi|redime|redimy|redmy|redmii|redimii|rendmi|remdi|redemi|hedmi|redme|redimin)\b/g, 'redmi')
  .replace(/\b(?:xiomi|xaomi|xiaome|xiami|shaomi|xiaommi|xioami|chaomi)\b/g, 'xiaomi')
  .replace(/\b(?:pocco|poko|pocoo)\b/g, 'poco')
  .replace(/\b(?:realmi|reaumi|rialme|realmy)\b/g, 'realme')
  .replace(/\b(redmi|realme)\s+(?:not|noti|nouti|nout|notes|noty)\b/g, '$1 note');
const normalize = (value) => brandTypoFixV1(String(value || '')
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9\s]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim());`;

const OLD_RETURN = '\nreturn [{\n  json: {\n    ...source,\n    productSearchTerm,';
const NEW_RETURN = '\nconst preparedResultFamilyLineV1 = [{\n  json: {\n    ...source,\n    productSearchTerm,';
const TAIL = String.raw`
// ${MARK}: pedido de linha/família (sem número de modelo) lista a linha toda; "todos os modelos" continua na família pedida antes.
try {
  const outV1 = preparedResultFamilyLineV1[0].json;
  // tira só a memória (8/256, 256gb, 8 de ram, ram 8, 128 de armazenamento); "ram" solto não puxa o número do modelo ("note 15 8gb ram").
  const memStripV1 = (t) => t.replace(/\b\d{1,2} ?(?:gb|g)? ?\/ ?\d{2,4} ?(?:gb|g|tb)?\b/g, '#').replace(/\b\d{1,2} ?(?:gb|g)? ?(?:de )?ram\b/g, '#')
    .replace(/\bram (?:de )?\d{1,2}\b/g, '#').replace(/\b\d{2,4} de (?:armazenamento|memoria)\b/g, '#').replace(/\b\d{1,4} ?(?:gb|g|tb|t|gigas?)\b/g, '#');
  const lineOfV1 = (value) => {
    const t = normalize(value);
    if (!t) return null;
    const found = [...t.matchAll(/\b(redmi note|realme note|redmi|poco|realme|xiaomi|samsung|galaxy|motorola|moto|infinix)\b/g)].map((m) => m[1]);
    if (!found.length) return null;
    const brandOfV1 = { 'redmi note': 'xiaomi', redmi: 'xiaomi', poco: 'xiaomi', xiaomi: 'xiaomi', 'realme note': 'realme', realme: 'realme',
      samsung: 'samsung', galaxy: 'samsung', motorola: 'motorola', moto: 'motorola', infinix: 'infinix' };
    const familyOfV1 = { 'redmi note': 'redmi note', redmi: 'redmi', poco: 'poco', 'realme note': 'realme note' };
    const families = [...new Set(found.map((f) => familyOfV1[f] || ''))].filter(Boolean);
    const brands = [...new Set(found.map((f) => brandOfV1[f]))];
    if (brands.length !== 1 || families.length > 1) return null;
    // número de modelo (Note 15, 15C, X8, C85…) → é modelo, não linha; memória (256gb, 8/256, 12 de ram) não conta.
    if (/\d/.test(memStripV1(t))) return null;
    // "poco x", "redmi note pro", "moto g"… sem número também é modelo/sub-linha: fica como antes.
    if (/\b(?:redminote|realmenote|redmi|poco|realme|galaxy|moto)\s+(?:pro|plus|ultra|max|lite|neo|[acmxsfgz])\b/.test(t.replace(/\b(redmi|realme) note\b/g, '$1note'))) return null;
    const family = families[0] || '';
    const labels = { 'redmi note': 'Redmi Note', redmi: 'Redmi', poco: 'Poco', 'realme note': 'Realme Note' };
    const brandLabels = { xiaomi: 'Xiaomi', realme: 'Realme', samsung: 'Samsung', motorola: 'Motorola', infinix: 'Infinix' };
    return { brand: brands[0], family, label: family ? labels[family] : brandLabels[brands[0]] };
  };
  const nowTextV1 = normalize([rawText, classifiedSearchQuery].filter(Boolean).join(' '));
  const blockedV1 = outV1.accessoryRequest || outV1.tabletCatalogV1 || outV1.payjoyApprovedListV1 || outV1.salesCheapestFirstV1
    || String(source.salesFlowAction || '') === 'escolher_item' || (Array.isArray(outV1.requestedDeviceFamiliesMetaV1) && outV1.requestedDeviceFamiliesMetaV1.length);
  const allModelsAskV1 = /\b(?:tod[oa]s?|tudo)\b.{0,25}\b(?:modelos?|aparelhos?|celulares?|opcoes|que (?:tem|tiver))\b|\b(?:manda|mande|mandar|envia|envie|enviar|mostra|mostrar|passa|ver)\b.{0,20}\b(?:os|as)\s+(?:modelos|aparelhos|celulares|opcoes)\b|\bquais (?:os )?(?:modelos|aparelhos|celulares)\b/.test(nowTextV1);
  const valuesAskV1 = /\b(?:valor|valores|preco|precos|quanto)\b/.test(nowTextV1);
  let lineV1 = blockedV1 ? null : lineOfV1([rawText, classifiedSearchQuery].filter(Boolean).join(' '));
  let inheritedV1 = false;
  if (!blockedV1 && !lineV1 && allModelsAskV1 && !outV1.requestedDeviceBrand && !outV1.specificDeviceModelRequest && !/\d/.test(memStripV1(nowTextV1))) {
    const currentLinesV1 = new Set(String(rawText).split(/\n+/).map(normalize).filter(Boolean));
    const rowsV1 = (Array.isArray(source.recentMessages) ? source.recentMessages : [])
      .filter((row) => String(row?.direction || '').toLowerCase() === 'inbound' && !currentLinesV1.has(normalize(row?.text ?? row?.message_text)))
      .filter((row) => { const at = Date.parse(String(row?.created_at || '')); return Number.isFinite(at) && Date.now() - at <= 30 * 60 * 1000; })
      .slice(-6).reverse();
    for (const row of rowsV1) {
      const line = lineOfV1(row?.text ?? row?.message_text);
      if (line) { lineV1 = line; inheritedV1 = true; break; }
      if (/\d/.test(memStripV1(normalize(row?.text ?? row?.message_text))) && /\b(?:redmi|poco|realme|xiaomi|samsung|galaxy|moto|motorola|iphone|infinix|note)\b/.test(normalize(row?.text ?? row?.message_text))) break;
    }
  }
  const modelQueryNoDigitsV1 = !outV1.specificDeviceModelRequest || !/\d/.test(memStripV1(String(outV1.requestedDeviceModelQuery || '')));
  if (lineV1 && modelQueryNoDigitsV1 && (inheritedV1 || outV1.specificDeviceModelRequest || !outV1.requestedDeviceBrand || lineV1.family)) {
    Object.assign(outV1, {
      requestedDeviceBrand: lineV1.brand, requestedDeviceBrandLabel: { xiaomi: 'Xiaomi', realme: 'Realme', samsung: 'Samsung', motorola: 'Motorola', infinix: 'Infinix' }[lineV1.brand] || lineV1.brand,
      requestedDeviceFamily: lineV1.family, specificDeviceModelRequest: false, requestedDeviceModelQuery: '', requestedDeviceModelLabel: '',
      productCategoryId: SMARTPHONES_CATEGORY_ID, productSearchTerm: 'smartphones', productSearchKind: 'categoria',
      explicitPhoneDeviceRequest: true, familyLineRequestV1: lineV1.label, familyLineInheritedV1: inheritedV1,
    });
    if (inheritedV1) { outV1.requestedRamGb = []; outV1.requestedStorageGb = []; outV1.phoneMemoryFilterRequest = false; outV1.memoryFilterLabel = ''; }
    else if (outV1.requestedRamGb.length || outV1.requestedStorageGb.length) outV1.phoneMemoryFilterRequest = true;
  } else if (!blockedV1 && !lineV1 && !outV1.productCategoryId && !outV1.requestedDeviceBrand && !outV1.specificDeviceModelRequest
    && !/\d/.test(memStripV1(nowTextV1)) && !/\b(?:acessorios?|capas?|capinhas?|peliculas?|carregador(?:es)?|cabos?|fones?|fontes?|relogios?|smartwatch\w*|caixas? de som|tablets?|ipads?|iphones?|apple)\b/.test(nowTextV1)
    && (allModelsAskV1 || (/\bmodelos?\b/.test(nowTextV1) && valuesAskV1 && /\b(?:manda|mande|mandar|envia|envie|enviar|mostra|mostrar|passa|me passa|quais|ver)\b/.test(nowTextV1)))) {
    // pedido genérico de "modelos + valores" sem marca/modelo reconhecível: manda a lista de celulares (não chama atendente).
    Object.assign(outV1, { productCategoryId: SMARTPHONES_CATEGORY_ID, productSearchTerm: 'smartphones', productSearchKind: 'categoria',
      explicitPhoneDeviceRequest: true, familyLineRequestV1: 'todos' });
  }
} catch (_) {}
return preparedResultFamilyLineV1;
`;

const SPLIT_ANCHOR = 'const parts = String(storeAddressFixV1(text))';
const SPLIT_BLOCK = String.raw`// ${MARK2}: "não compramos usados" só quando o cliente oferece claramente um aparelho dele (vender o meu, troca, entrada, usado…).
const usedOfferGuardV1 = (raw) => {
  try {
    const out = String(raw || '');
    const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const policy = /\bnao (?:compra|compramos|comprar)\b[^.!?|]{0,40}\busad|\b(?:nao|nem) (?:aceita|aceitamos|aceitar)\b[^.!?|]{0,40}\b(?:usad\w*|entrada|troca)\b|\bsomente com (?:celulares|aparelhos) novos\b|\bnao trabalhamos com (?:celulares |aparelhos )?usad/;
    if (!policy.test(plain(out))) return out;
    let conv = '';
    try { conv = String($('Controle Bot - Aplicar Controle').first().json.conversation || ''); } catch (_) {}
    if (!conv) conv = String(source.conversation || $json.conversation || '');
    const c = plain(conv);
    const offers = /\b(?:usad[oa]s?|seminov[oa]s?|semi nov[oa]s?|troca|trocar|troco|trocam|como entrada|de entrada|na entrada|dar de entrada|avali\w*)\b/.test(c)
      || /\b(?:o|um|meu|minha)\s+(?:meu|minha|celular|aparelho|telefone|iphone|redmi|poco|samsung|galaxy|moto|motorola|realme|xiaomi)\b[^.!?\n]{0,30}\b(?:entrada|troca|vend\w*|compr\w*|pag\w*)\b/.test(c)
      || /\b(?:vender|vendo|vende|repassar|repasso|passar)\s+(?:o\s+|a\s+|esse\s+|este\s+)?(?:meu|minha|meus|minhas)\b/.test(c)
      || /\b(?:quero|queria|posso|da pra|tem como|gostaria de)\s+(?:te\s+|lhe\s+|pra voces\s+|pra vcs\s+|a voces\s+)?vender\b/.test(c)
      || /\bvoces? (?:compra|compram|pega|pegam|aceita|aceitam)\b|\bvcs? (?:compra|compram|pega|pegam|aceita|aceitam)\b|\bquanto (?:voces?|vcs?|tu|c)?\s*(?:paga|pagam|da|dao|me da|me paga)\b/.test(c);
    // perguntou se é novo/lacrado: "trabalhamos só com novos" é a resposta certa.
    if (offers || /\b(?:nov[oa]s?|lacrad[oa]s?|zerad[oa]s?|recondicionad[oa]s?|vitrine)\b/.test(c)) return out;
    const name = String(savedName || '').trim().split(/\s+/)[0] || '';
    const nameOk = /^[A-Za-zÀ-ÿ'-]{2,12}$/.test(name) ? name.charAt(0).toUpperCase() + name.slice(1).toLowerCase() : '';
    const kept = out.split('|||').map((part) => part.split(/(?<=[.!?…])\s+|\|\||\[\[BR\]\]|\n/)
      .filter((piece) => !policy.test(plain(piece)) && !/\b(?:usad[oa]s?|como entrada|na troca)\b/.test(plain(piece))).join(' ').trim())
      .filter((part) => plain(part).replace(/\b(?:entendi|certo|ok|beleza|show|perfeito|claro|opa|oi|ola|bom dia|boa tarde|boa noite)\b/g, '')
        .replace(new RegExp('\\b' + plain(nameOk || '§') + '\\b', 'g'), '').replace(/[^a-z]/g, '').length >= 12);
    if (kept.length) return kept.join('|||');
    return 'Show' + (nameOk ? ', ' + nameOk : '') + '! 😊 Quer que eu te mande os modelos disponíveis com os valores à vista?';
  } catch (_) { return raw; }
};
const parts = String(storeAddressFixV1(usedOfferGuardV1(text)))`;

const AGENT_OLD = 'Se o cliente perguntar quanto pagamos no aparelho dele ou oferecer vender um usado, explique essa política com educação.';
const AGENT_NEW = AGENT_OLD + ' ' + MARK2 + ': só fale dessa política quando o cliente oferecer claramente um aparelho DELE para a loja comprar, trocar ou pegar como entrada (ex.: "quero vender meu celular", "aceita meu celular na troca", "compra usado?"). "Vou vender um agora", "vou revender", "é pra revenda" ou "tenho cliente" de quem pediu modelos e valores é revendedor/comprador: NÃO é oferta de usado; siga a venda normalmente ou pergunte de forma curta se quer a lista com os valores.';

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchPrep(code) {
  if (code.includes(MARK)) return code;
  for (const name of ['const SMARTPHONES_CATEGORY_ID', 'const rawText', 'const classifiedSearchQuery']) if (!code.includes(name)) throw new Error(`${MARK}: ${name} ausente`);
  let next = once(code, OLD_NORMALIZE, NEW_NORMALIZE, 'normalize');
  next = once(next, OLD_RETURN, NEW_RETURN, 'return final');
  if (!/\}\];\s*$/.test(next)) throw new Error(`${MARK}: fim do código inesperado`);
  next = next.replace(/\s*$/, '\n') + TAIL;
  new Function('$', '$json', '$input', '$getWorkflowStaticData', next);
  return next;
}

function patchSplit(code) {
  if (code.includes(MARK2)) return code;
  for (const name of ['const savedName', 'let source = {}']) if (!code.includes(name)) throw new Error(`${MARK2}: ${name} ausente`);
  const next = once(code, SPLIT_ANCHOR, SPLIT_BLOCK, 'parts');
  new Function('$', '$json', '$input', '$getWorkflowStaticData', next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const get = (name) => { const node = next.nodes.find((n) => n.name === name); if (!node) throw new Error(`${MARK}: nó ${name} não encontrado`); return node; };
  get(PREP).parameters.jsCode = patchPrep(get(PREP).parameters.jsCode);
  get(SPLIT).parameters.jsCode = patchSplit(get(SPLIT).parameters.jsCode);
  const agent = get(AGENT);
  const msg = agent.parameters.options.systemMessage;
  if (!msg.includes(MARK2)) agent.parameters.options.systemMessage = once(msg, AGENT_OLD, AGENT_NEW, 'prompt do Agente Geral');
  return next;
}

module.exports = { MARK, MARK2, NODES, PREP, SPLIT, AGENT, patchWorkflow, patchPrep, patchSplit };
