'use strict';

// burst-question-model-number-v1 (19/12/2026), conversa do Natan (+55 64 9269-9672, 19/12 15:50–15:52).
// 1) "O poco 71 tá quanto,?" → "Não encontrei esse modelo" + lista inteira, mas o Poco C71 estava em estoque (item 16 da lista).
//    A busca por código (model-token-match-v1) só reconhece "c71"; "71" sozinho com a marca não casava.
//    Agora: marca + número sem a letra ("poco 71", "redmi 15", "realme 80") procura, entre os celulares DAQUELA marca, o código que
//    termina com esse número (C71, A15, 80S…). Número com unidade (128gb, 50mp, 6000mah…) não conta.
// 2) Depois da lista: "O poco c71 / Pode me mandar foto, / ?" (3 mensagens em 7 s). A rajada juntou as 3 e preparou as fotos do
//    Poco C71, mas a execução que respondeu era a do "?" — e a regra model-match-emoji-v1 ("emoji/sinal solto logo depois de outra
//    mensagem não ganha resposta própria") derrubou a resposta inteira. O cliente ficou sem as fotos.
//    Agora: se esta execução é a que juntou a rajada (2+ mensagens), o "?" final não derruba a resposta.
const MARK = 'burst-question-model-number-v1';
const APLICAR = 'Controle Bot - Aplicar mensagem atual';
const CONTEXTO = 'Vendas - Contexto Produtos';
const NODES = [APLICAR, CONTEXTO];

function once(text, search, replacement, label) {
  const count = text.split(search).length - 1;
  if (count !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${count}x`);
  return text.replace(search, () => replacement);
}

// ---- 1) marca + número ----
/** Códigos de modelo da marca pedida que terminam no número pedido ("poco 71" → ["c71"]). Pura; vai para o nó como texto. */
function brandNumberCodesV1(query, productNames) {
  const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const q = norm(query);
  const brands = ['poco', 'redmi', 'xiaomi', 'realme', 'samsung', 'galaxy', 'motorola', 'moto', 'infinix', 'tecno', 'oukitel', 'hotwav'];
  const asked = brands.filter((b) => new RegExp('\\b' + b + '\\b').test(q));
  if (!asked.length) return [];
  const nums = (q.match(/\b\d{2,3}\b/g) || []).filter((n) => !new RegExp('\\b' + n + '\\s*(?:gb|tb|mp|mah|hz|w|g|x)\\b').test(q));
  if (!nums.length) return [];
  const codes = new Set();
  for (const name of productNames) {
    const words = norm(name).split(/[^a-z0-9]+/);
    if (!asked.some((b) => words.includes(b) || (b === 'galaxy' && words.includes('samsung')) || (b === 'moto' && words.includes('motorola')))) continue;
    for (const w of words) for (const n of nums) if (new RegExp('^[a-z]{1,2}' + n + '[a-z]{0,3}$').test(w) || new RegExp('^' + n + '[a-z]{1,3}$').test(w)) codes.add(w);
  }
  return [...codes];
}

const OLD_CTX = 'const modelTokenWordsV1 = (product) => modelTokenNormV1(withoutColorSuffix(product.name, getColor(product))).split(/[^a-z0-9]+/);';
const NEW_CTX = `${OLD_CTX}
// ${MARK}: "poco 71" (sem a letra) → códigos da marca pedida que terminam em 71 (C71). Só quando nenhum código foi reconhecido.
const brandNumberCodesV1 = ${brandNumberCodesV1.toString()};
if (!modelTokensV1.length && requestedDeviceModelQuery) modelTokensV1.push(...brandNumberCodesV1(requestedDeviceModelQuery,
  primaryDeviceProducts.map((product) => withoutColorSuffix(product.name, getColor(product)))));`;

// ---- 2) "?" no fim da rajada ----
const OLD_APL = '    if (ownRowV1 && emojiOnlyV1(ownRowV1.message_text)) {';
const NEW_APL = `    // ${MARK}: esta execução juntou a rajada ("O poco c71 / Pode me mandar foto, / ?") → o "?" final não derruba a resposta.
    let burstAnswerV1 = false;
    try { burstAnswerV1 = Number($('Rajada - Juntar mensagens').first().json?.burstCountV1 || 0) > 1; } catch (_) {}
    if (ownRowV1 && !burstAnswerV1 && emojiOnlyV1(ownRowV1.message_text)) {`;

function patchContexto(code) { return code.includes(MARK) ? code : once(code, OLD_CTX, NEW_CTX, 'modelTokenWordsV1'); }
function patchAplicar(code) { return code.includes(MARK) ? code : once(code, OLD_APL, NEW_APL, 'emojiOnly own row'); }

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  for (const [name, fn] of [[CONTEXTO, patchContexto], [APLICAR, patchAplicar]]) {
    const node = next.nodes.find((n) => n.name === name);
    if (!node) throw new Error(`${MARK}: nó ${name} não encontrado`);
    node.parameters.jsCode = fn(node.parameters.jsCode);
    new Function('$input', '$', '$json', '$getWorkflowStaticData', `return (async () => { ${node.parameters.jsCode} })`); // sintaxe
  }
  return next;
}

module.exports = { MARK, NODES, APLICAR, CONTEXTO, patchWorkflow, patchContexto, patchAplicar, brandNumberCodesV1 };
