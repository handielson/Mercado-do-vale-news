'use strict';

// soldout-wording-v1 (03/12/2026, regra do dono 13:04), em cima do model-variant-v1 e do finish-then-answer-v1.
// Regra: modelo pedido com estoque 0 em TODAS as variações → a resposta diz só que ele está esgotado (ou que não temos, se nem existe
// no cadastro), sem cor, memória ou preço dele. Cor/variação só aparece quando o esgotado é parcial (isso continua com as regras de
// cor/configuração que já existem: "a configuração solicitada está sem estoque…", "essa cor não está mais disponível…").
// O que muda:
// 1) "Vendas - Verificar Pos Lista" ("C85 é o pro?" sem o Pro na lista): consulta o catálogo e diz "O C85 Pro está esgotado no
//    momento 😕 O que temos é:" quando o Pro existe só com estoque 0; "No momento não temos o C85 Pro 😕" quando nem existe; e, se o
//    Pro tem estoque mas não estava na lista, não diz que não tem ("Na lista que te mandei não tem o C85 Pro. O que tem nela é:").
//    O nome do modelo esgotado sai sem memória.
// 2) "Vendas - Contexto Produtos": o aviso do model-variant-v1 e a resposta curta do finish-then-answer-v1 ("No momento não temos o
//    iPhone 15 256GB…") saem sem a memória do modelo esgotado ("o iPhone 15"), e dizem "está esgotado" quando o modelo existe no
//    cadastro só com estoque 0.
const MARK = 'soldout-wording-v1';
const POS = 'Vendas - Verificar Pos Lista';
const CONTEXTO = 'Vendas - Contexto Produtos';
const NODES = [POS, CONTEXTO];

const P_OLD1 = "let variantMissingLabelV1 = '';";
const P_NEW1 = "let variantMissingLabelV1 = ''; let variantAskedListV1 = []; // " + MARK;
const P_OLD2 = '  if (variantAskedV1.length && modelQuestionOptionsV345.length) {';
const P_NEW2 = '  variantAskedListV1 = variantAskedV1;\n' + P_OLD2;
const P_OLD3 = 'if (modelQuestionOptionsV345.length > 0) {\n  for (const item of modelQuestionOptionsV345) {';
const P_NEW3 = String.raw`// ${MARK}: esgotado em todas as variações → só "está esgotado", sem cor/memória/preço dele.
let variantMissingLineV1 = '';
if (variantMissingLabelV1) {
  const labelV1 = variantMissingLabelV1.replace(/\b\d+\s*(?:GB|TB)\b/gi, '').replace(/\s+/g, ' ').trim();
  let catalogStateV1 = '';
  try {
    const codeQueryV1 = modelQuestionTokensV345.filter((t) => /\d/.test(t)).join(' ') || modelQuestionQueryV345;
    const res = await helpers.httpRequest({ method: 'GET', url: 'https://api.xiaomipetrolina.com.br/products?status=active&compact=true&limit=50&search='
      + encodeURIComponent(codeQueryV1) + '&_t=' + Date.now(), headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' }, json: true, timeout: 3500 });
    const rowsV1 = Array.isArray(res) ? res : (Array.isArray(res?.rows) ? res.rows : []);
    const sameV1 = rowsV1.filter((r) => { const n = normalize(r?.name || r?.model_name || '');
      // só aparelhos: capa/película "para Realme C85 Pró" não conta como o C85 Pro
      if (/\b(?:capa|capas|capinha|pelicula|peliculas|case|carregador|cabo|fone|fones|suporte|controle|fonte|lampada|drive|para)\b/.test(n)) return false;
      return modelQuestionTokensV345.every((t) => n.includes(t)) && variantAskedListV1.every((v) => new RegExp('\\b' + v + '\\b').test(n)); });
    catalogStateV1 = sameV1.some((r) => Number(r.stock_quantity) > 0) ? 'in_stock' : (sameV1.length ? 'sold_out' : 'missing');
  } catch (_) {}
  variantMissingLineV1 = catalogStateV1 === 'sold_out' ? 'O ' + labelV1 + ' está esgotado no momento 😕' + lineBreak + 'O que temos é:'
    : catalogStateV1 === 'in_stock' ? 'Na lista que te mandei não tem o ' + labelV1 + '. O que tem nela é:'
    : 'No momento não temos o ' + labelV1 + ' 😕' + lineBreak + 'O que temos é:';
}
` + P_OLD3;
const P_OLD4 = "        variantMissingLabelV1 ? 'No momento não temos o ' + variantMissingLabelV1 + ' em estoque 😕' + lineBreak + 'O que temos é:' : 'Temos sim 😊', // model-variant-v1";
const P_NEW4 = "        variantMissingLabelV1 ? variantMissingLineV1 : 'Temos sim 😊', // model-variant-v1 + " + MARK;

const C_OLD1 = "      .map((w) => /\\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');";
const C_NEW1 = "      .map((w) => /\\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ')\n      .replace(/\\b\\d+\\s*(?:GB|TB)\\b/gi, '').replace(/\\s+/g, ' ').trim(); // " + MARK + ': sem a memória do esgotado';
const C_OLD2 = ".join(' ').replace(/\\b(\\d+)\\s+(GB|TB)\\b/g, '$1$2');";
const C_NEW2 = ".join(' ').replace(/\\b\\d+\\s*(?:GB|TB)\\b/gi, '').replace(/\\s+/g, ' ').trim(); // " + MARK + ': sem a memória do esgotado';
const C_OLD3 = "            return 'No momento não temos o ' + labelV1 + ' em estoque 😕[[BR]]";
const C_NEW3 = "            const soldOutV2 = (Array.isArray(rows) ? rows : []).some((r) => r && toNumber(r.stock_quantity ?? r.stock ?? 0) <= 0 && sameRequestedModelV1(r)); // " + MARK + "\n"
  + "            return (soldOutV2 ? 'O ' + labelV1 + ' está esgotado no momento 😕' : 'No momento não temos o ' + labelV1 + ' em estoque 😕') + '[[BR]]";

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}
const compile = (code) => new Function('$', '$json', '$input', '$getWorkflowStaticData', 'helpers', 'return (async () => {' + code + '\n})();');

function patchPos(code) {
  if (code.includes(MARK)) return code;
  if (!code.includes('model-variant-v1')) throw new Error(`${MARK}: precisa do model-variant-v1 antes`);
  let next = once(code, P_OLD1, P_NEW1, 'label');
  next = once(next, P_OLD2, P_NEW2, 'variantes');
  next = once(next, P_OLD3, P_NEW3, 'frase');
  next = once(next, P_OLD4, P_NEW4, 'resposta');
  compile(next);
  return next;
}

function patchContexto(code) {
  if (code.includes(MARK)) return code;
  if (!code.includes('model-variant-v1') || !code.includes('finish-then-answer-v1')) throw new Error(`${MARK}: precisa do model-variant-v1 e do finish-then-answer-v1`);
  let next = once(code, C_OLD1, C_NEW1, 'nome no aviso da variante');
  next = once(next, C_OLD2, C_NEW2, 'nome na resposta curta');
  next = once(next, C_OLD3, C_NEW3, 'esgotado na resposta curta');
  compile(next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const get = (name) => { const node = next.nodes.find((n) => n.name === name); if (!node) throw new Error(`${MARK}: nó ${name} não encontrado`); return node; };
  get(POS).parameters.jsCode = patchPos(get(POS).parameters.jsCode);
  get(CONTEXTO).parameters.jsCode = patchContexto(get(CONTEXTO).parameters.jsCode);
  return next;
}

module.exports = { MARK, NODES, POS, CONTEXTO, patchWorkflow };
