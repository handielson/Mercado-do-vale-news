'use strict';

// focus-context-v1 (03/12/2026). Caso real: cliente 87 8838-5169, execuções 79272–79292 ("está perdendo o contexto").
// Causas:
// - 79280/79282/79283: "Esse modelo é versão global?" / "Tem um ano de garantia?" / "O modelo é esse": o ramo de garantia do
//   "Vendas - Verificar Pos Lista" só acha o produto pela lista ativa; não achou e pediu "me diga a marca e o modelo", mesmo com o
//   Poco X8 Pro 12/512 e a ficha técnica dele enviados minutos antes. Versão global e Anatel não tinham resposta nenhuma.
// - 79284: "Amigo o Cel é esse a marco e o modelo" virou busca "Poco X8 Pro 5G" sem memória → orçamento com o 8GB/256GB.
// - 79288/79290/79292: as perguntas repetidas de garantia montaram de novo "O Poco X8 Pro 5G tem 90 dias de garantia pela loja." e o
//   recent-dup-v2 descartou (igual a uma enviada há menos de 5 min, ANTES da pergunta) → o laço de envio parou → 23 min sem resposta.
// - 79273: duas execuções da mesma rajada; a saudação repetida passou (hold-in-slices-v1) e o resto foi descartado → saudação dupla.
//   79275: "Tarde" / "Boa" (cumprimento quebrado) logo depois da nossa saudação ganhou outra saudação.
// Regras:
// 1) Produto em foco = o último enviado (ficha técnica / indicação / orçamento, até 3 h), com a memória dele. "Esse modelo", "o cel é
//    esse", garantia, versão e Anatel usam esse produto quando a lista não resolve.
// 2) Versão: pelo cadastro (specs.version): "Sim, o Poco X8 Pro 5G 12/512 é versão Global ✅"; sem o campo → "vou confirmar com a equipe".
//    Anatel (regra do dono 03/12 14:27): "Sim, todos os nossos celulares são homologados pela Anatel ✅". Garantia continua pelo
//    cadastro (marca/categoria). Pergunta junta (versão + garantia) recebe as duas respostas.
// 3) "Vendas - Preparar Busca": referência a "esse/este modelo/celular" sem memória herda a memória do produto em foco.
// 4) "Controle Bot - Aplicar mensagem atual": mensagem igual só é "já entregue" se saiu DEPOIS da última mensagem do cliente;
//    se o cliente voltou a perguntar depois da nossa resposta, ele recebe resposta de novo. A saudação repetida da 1ª peça só passa se alguma peça seguinte ainda vai sair.
// 5) "Dividir mensagens": cumprimento só do cliente ("Tarde"/"Boa", "boa tarde") até 30 min depois da nossa saudação não ganha
//    outra saudação.
const MARK = 'focus-context-v1';
const POS = 'Vendas - Verificar Pos Lista';
const PREP = 'Vendas - Preparar Busca';
const APPLY = 'Controle Bot - Aplicar mensagem atual';
const SPLIT = 'Dividir mensagens';
const NODES = [POS, PREP, APPLY, SPLIT];
const ANATEL_TEXT = 'Sim, todos os nossos celulares são homologados pela Anatel ✅';

// produto em foco a partir das mensagens enviadas (texto do Registrar Saida)
const FOCUS_PARSE = String.raw`(rowsF) => {
  let name = '', ram = 0, sto = 0;
  for (const t of [...rowsF].reverse()) {
    if (!name) {
      const m = t.match(/Ficha t[eé]cnica\s*•\s*([^\n]+)/) || t.match(/Nossa indica[cç][aã]o:?\*?[\s\S]{0,12}?\d+\.\s*([^\n]+?)\s+(\d+)GB\/(\d+)GB/);
      if (m) { name = m[1].replace(/\s*\d+\s*GB\s*\/\s*\d+\s*GB.*$/i, '').trim(); if (m[3]) { ram = Number(m[2]); sto = Number(m[3]); } }
    }
    if (name && !sto) {
      const esc = name.replace(/[.*+?^$` + '${}' + String.raw`()|[\]\\]/g, '\\$&');
      const mm = t.match(new RegExp(esc + '[\\s\\S]{0,60}?(\\d+)GB\\/(\\d+)GB'));
      if (mm) { ram = Number(mm[1]); sto = Number(mm[2]); }
    }
    if (name && sto) break;
  }
  return { name, ram, sto };
}`;

const P_ANCHOR = 'const normalized = normalize(text);\n';
const P_BLOCK = P_ANCHOR + String.raw`// ${MARK}: produto em foco (último enviado) para "esse modelo", garantia, versão global e Anatel.
let globalReplyV1 = '';
let focusProductCacheV1;
const focusParseV1 = ${FOCUS_PARSE};
const resolveFocusProductV1 = async () => {
  if (focusProductCacheV1 !== undefined) return focusProductCacheV1;
  focusProductCacheV1 = null;
  try {
    const rowsF = (Array.isArray(source.recentMessages) ? source.recentMessages : [])
      .filter((r) => String(r?.direction || '') === 'outbound' && Date.now() - (Date.parse(String(r?.created_at || '')) || 0) <= 3 * 3600e3)
      .map((r) => String(r?.text ?? r?.message_text ?? ''));
    let { name, ram, sto } = focusParseV1(rowsF);
    if (!name) name = String(activeState?.focusedModelName || source.salesSearchQuery || '').replace(/\s*\d+\s*GB\s*\/\s*\d+\s*GB.*$/i, '').trim();
    if (!name) return null;
    const res = await helpers.httpRequest({ method: 'GET', url: 'https://api.xiaomipetrolina.com.br/products?status=active&compact=true&limit=50&search='
      + encodeURIComponent(name) + '&_t=' + Date.now(), headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' }, json: true, timeout: 3500 });
    const list = (Array.isArray(res) ? res : (Array.isArray(res?.rows) ? res.rows : [])).filter((r) => normalize(r?.name) === normalize(name));
    const memOk = (r) => !sto || (parseInt(r?.specs?.storage, 10) === sto && (!ram || parseInt(r?.specs?.ram, 10) === ram));
    const pick = list.filter(memOk).sort((a, b) => (Number(b.stock_quantity) > 0) - (Number(a.stock_quantity) > 0))[0] || (sto ? null : list[0]);
    if (pick) focusProductCacheV1 = { row: pick, name: String(pick.name), ram: ram || parseInt(pick?.specs?.ram, 10) || 0, sto: sto || parseInt(pick?.specs?.storage, 10) || 0 };
  } catch (_) {}
  return focusProductCacheV1;
};
if (/\b(?:global|versao (?:global|chinesa|china|nacional|brasileira|indiana|internacional)|anatel|homologad\w*|homologacao)\b/.test(normalized)) {
  const linesV1 = [];
  if (/\b(?:global|versao)\b/.test(normalized)) {
    const f = await resolveFocusProductV1();
    const version = String(f?.row?.specs?.version || f?.row?.specs?.versao || '').trim();
    const label = f ? f.name + (f.sto ? ' ' + f.ram + '/' + f.sto : '') : '';
    if (!f) linesV1.push('De qual aparelho você está falando?', 'Me diga o modelo que eu confirmo a versão. 😊');
    else if (version) linesV1.push(/global/i.test(version) ? 'Sim, o ' + label + ' é versão Global ✅' : 'O ' + label + ' é versão ' + version + '.');
    else linesV1.push('Vou confirmar a versão do ' + label + ' com a equipe e já te respondo. 😊');
  }
  if (/\b(?:anatel|homologad\w*|homologacao)\b/.test(normalized)) linesV1.push(${JSON.stringify(ANATEL_TEXT)});
  globalReplyV1 = linesV1.join('[[BR]]');
  if (!/\bgaranti/.test(normalized)) return [{ json: { ...source, salesPostListHandled: true, salesPostListStep: String(activeState?.step || ''),
    output: withGreeting(globalReplyV1) } }];
}
`;
const P_OLD_ANSWER = "    salesPostListStep: String(activeState?.step || ''), output: withGreeting(message),";
const P_NEW_ANSWER = "    salesPostListStep: String(activeState?.step || ''), output: withGreeting((globalReplyV1 ? globalReplyV1 + '[[BR]][[BR]]' : '') + message), // " + MARK;
const P_OLD_NOPRODUCT = '    if (!productV1) return answerV1(safeReplyV1);';
const P_NEW_NOPRODUCT = `    // ${MARK}: sem produto pela lista → o produto em foco (último enviado), antes de pedir marca e modelo.
    if (!productV1) {
      const focusV1 = await resolveFocusProductV1();
      if (focusV1?.row?.id) { const r = await mdvFetchV1('https://api.xiaomipetrolina.com.br/products/' + encodeURIComponent(focusV1.row.id)); if (r.ok) productV1 = await r.json(); }
    }
` + P_OLD_NOPRODUCT;

const R_ANCHOR = 'return preparedResultFamilyLineV1;';
const R_BLOCK = String.raw`// ${MARK}: "esse modelo", "o cel é esse" sem memória → herda a memória do produto em foco (último enviado).
try {
  const outF = preparedResultFamilyLineV1[0].json;
  const deicticF = /\b(?:esse|este|essa|desse|deste|nesse)\s+(?:modelo|celular|cel|aparelho|telefone)\b|\b(?:modelo|cel|celular|aparelho)\s+(?:e|eh)\s+esse\b/.test(normalized);
  if (deicticF && !(outF.requestedRamGb || []).length && !(outF.requestedStorageGb || []).length && !outF.accessoryRequest) {
    const rowsF = (Array.isArray(source.recentMessages) ? source.recentMessages : [])
      .filter((r) => String(r?.direction || '') === 'outbound' && Date.now() - (Date.parse(String(r?.created_at || '')) || 0) <= 3 * 3600e3)
      .map((r) => String(r?.text ?? r?.message_text ?? ''));
    const focusF = (${FOCUS_PARSE})(rowsF);
    const q = normalize(outF.requestedDeviceModelQuery || '');
    const n = normalize(focusF.name);
    if (focusF.sto && n && (!q || n.includes(q.replace(/^(?:xiaomi|realme|samsung|motorola)\s+/, '')) || q.includes(n))) {
      Object.assign(outF, { requestedRamGb: focusF.ram ? [focusF.ram] : [], requestedStorageGb: [focusF.sto], phoneMemoryFilterRequest: true,
        memoryFilterLabel: [focusF.ram ? focusF.ram + 'GB de RAM' : '', focusF.sto + 'GB de armazenamento'].filter(Boolean).join(' e '), focusFromHistoryV1: focusF.name });
      if (!q) Object.assign(outF, { specificDeviceModelRequest: true, requestedDeviceModelQuery: n, requestedDeviceModelLabel: n,
        productCategoryId: SMARTPHONES_CATEGORY_ID, productSearchTerm: 'smartphones' });
    }
  }
} catch (_) {}
` + R_ANCHOR;

const A_OLD_DUP = '    && nowV2 - at(row) <= 300000).length;';
const A_NEW_DUP = '    && nowV2 - at(row) <= 300000 && (ownIndex < 0 || at(row) >= at(rows[end]))).length; // ' + MARK + ': só o que saiu depois da última mensagem do cliente';
const A_OLD_GREET = '    if (!greetingFirstV1 && burstAlreadyDeliveredV1(originalV344, rowsV344)) return false; // burst-dedupe-v1';
const A_NEW_GREET = `    // ${MARK}: a saudação repetida só passa se alguma peça seguinte ainda vai sair (senão vira saudação dupla sozinha).
    const greetingKeepsV1 = greetingFirstV1 && burstPlanV1.some((p) => (Number(p.messageIndex) || 0) > 1 && !burstAlreadyDeliveredV1(p, rowsV344));
    if (!greetingKeepsV1 && burstAlreadyDeliveredV1(originalV344, rowsV344)) return false; // burst-dedupe-v1`;

const D_OLD_WORDS = "|val)\\b/g, ' ')";
const D_NEW_WORDS = "|val|bom|boa|bons|tarde|noite)\\b/g, ' ')";
const D_OLD_MID = 'const courtesyMidV2 = (items) => {\n  let out = items.map((item) => ({ json: { ...item.json } }));';
const D_NEW_MID = D_OLD_MID + `
  // ${MARK}: cumprimento só do cliente até 30 min depois da nossa saudação não ganha outra saudação.
  if (courtesyOnlyV2 && courtesyClientTextV1.trim() && (courtesyRecentV1 || []).some((row) => String(row?.direction || '').toLowerCase() === 'outbound'
    && /^\\s*(?:bom dia|boa tarde|boa noite)\\b/i.test(String(row?.text ?? row?.message_text ?? ''))
    && Date.now() - (Date.parse(String(row?.created_at || '')) || 0) <= 30 * 60 * 1000)) return [];`;

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}
const compileAsync = (code) => new Function('$', '$json', '$input', '$getWorkflowStaticData', 'helpers', 'return (async () => {' + code + '\n})();');

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const get = (name) => { const node = next.nodes.find((n) => n.name === name); if (!node) throw new Error(`${MARK}: nó ${name} não encontrado`); return node; };
  const pos = get(POS).parameters;
  if (!pos.jsCode.includes(MARK)) {
    let c = once(pos.jsCode, P_ANCHOR, P_BLOCK, 'normalized');
    c = once(c, P_OLD_ANSWER, P_NEW_ANSWER, 'answerV1');
    c = once(c, P_OLD_NOPRODUCT, P_NEW_NOPRODUCT, 'sem produto');
    compileAsync(c); pos.jsCode = c;
  }
  const prep = get(PREP).parameters;
  if (!prep.jsCode.includes(MARK)) { const c = once(prep.jsCode, R_ANCHOR, R_BLOCK, 'retorno'); new Function('$', '$json', '$getWorkflowStaticData', c); prep.jsCode = c; }
  const apply = get(APPLY).parameters;
  if (!apply.jsCode.includes(MARK)) { let c = once(apply.jsCode, A_OLD_DUP, A_NEW_DUP, 'recent-dup'); c = once(c, A_OLD_GREET, A_NEW_GREET, 'saudação'); new Function('$', '$json', '$input', c); apply.jsCode = c; }
  const split = get(SPLIT).parameters;
  if (!split.jsCode.includes(MARK)) { let c = once(split.jsCode, D_OLD_WORDS, D_NEW_WORDS, 'cumprimentos'); c = once(c, D_OLD_MID, D_NEW_MID, 'cumprimento no meio'); new Function('$', '$json', c); split.jsCode = c; }
  return next;
}

module.exports = { MARK, NODES, POS, PREP, APPLY, SPLIT, ANATEL_TEXT, patchWorkflow };
