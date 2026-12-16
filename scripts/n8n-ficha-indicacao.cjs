'use strict';

// ficha-indicacao-v1 (16/12/2026, dono: "a imagem com as características na indicação do n8n e com as outras, vi que não enviou para o
// mesmo cliente a foto com as descrições de outro aparelho que ele pediu"; caso Alexandro 87 9666-9296, execuções 81211 e 81226).
// Correção: a ficha técnica (blueprint, a imagem com as características) vai junto:
//  1) na ⭐ indicação do fim da lista (Vendas - Contexto Produtos): a ficha antes das fotos das cores e do vídeo;
//  2) no card do aparelho escolhido (Vendas - Verificar Pos Lista, buildSelectedItemCardV1, ex.: "Manda do Samsung A17"): a ficha logo
//     depois da foto com o preço.
// Por quê: o cliente recebia só a foto da cor (e o vídeo) e ficava sem as características do aparelho.
const MARK = 'ficha-indicacao-v1';
const NODE_CTX = 'Vendas - Contexto Produtos';
const NODE_POS = 'Vendas - Verificar Pos Lista';
const NODES = [NODE_CTX, NODE_POS];

const CTX_BEFORE = '    const seenMediaV2 = new Set();\n';
const CTX_AFTER = CTX_BEFORE
  + "    { // " + MARK + ": ficha técnica da indicação antes das fotos\n"
  + "      const fichaV1 = [focusOptionV1.blueprintImageUrl, ...focusVariantsV2.map((v) => v && v.blueprintImageUrl), ...((focusOptionV1.variants || []).map((v) => v && v.blueprintImageUrl)), focusProductV1.blueprintImageUrl]\n"
  + "        .map((u) => String(u || '').trim()).find((u) => /^https:\\/\\/(api|imagens)\\.xiaomipetrolina\\.com\\.br\\//.test(u)) || '';\n"
  + "      if (fichaV1) { seenMediaV2.add(fichaV1); salesFocusMediaV2.push({ type: 'image', mediaUrl: fichaV1, mimetype: /\\.png(?:$|[?#])/i.test(fichaV1) ? 'image/png' : 'image/jpeg',\n"
  + "        fileName: 'blueprint-modelo.' + (/\\.png(?:$|[?#])/i.test(fichaV1) ? 'png' : 'jpg'), caption: 'Ficha técnica • ' + focusProductV1.name, delayMs: 1500 }); }\n"
  + "    }\n";

const POS_BEFORE = "  messages.push({ type: 'text', text: selectedItemSaleCallV1(Number(item.stock || 0), item.smartphone !== false, item.inArea === true), delayMs: 5000 });";
const POS_AFTER = "  { // " + MARK + ": ficha técnica do aparelho escolhido logo depois da foto com o preço\n"
  + "    const fichaV1 = normalizeBlueprintUrlV309(item.blueprintImageUrl) || normalizeBlueprintUrlV309(product?.blueprint_image_url);\n"
  + "    if (fichaV1 && fichaV1 !== image) { const extV1 = fichaV1.split(/[?#]/, 1)[0].toLowerCase().match(/\\.(png|webp)$/)?.[1] || 'jpg';\n"
  + "      messages.push({ type: 'image', mediaUrl: fichaV1, caption: 'Ficha técnica • ' + item.name, mimetype: extV1 === 'jpg' ? 'image/jpeg' : 'image/' + extV1, fileName: 'blueprint-modelo.' + extV1, delayMs: 1500 }); }\n"
  + "  }\n" + POS_BEFORE;

function once(code, a, b, label) {
  if (code.includes(MARK)) return code;
  const n = code.split(a).length - 1;
  if (n !== 1) throw new Error(`${MARK} ${label}: âncora encontrada ${n} vezes`);
  return code.replace(a, () => b);
}
function patchWorkflow(workflow) {
  const wf = JSON.parse(JSON.stringify(workflow));
  const ctx = wf.nodes.find((x) => x.name === NODE_CTX); const pos = wf.nodes.find((x) => x.name === NODE_POS);
  if (!ctx || !pos) throw new Error(`${MARK}: nó ausente`);
  ctx.parameters.jsCode = once(ctx.parameters.jsCode, CTX_BEFORE, CTX_AFTER, 'contexto');
  pos.parameters.jsCode = once(pos.parameters.jsCode, POS_BEFORE, POS_AFTER, 'pos lista');
  return wf;
}
module.exports = { MARK, NODES, NODE_CTX, NODE_POS, patchWorkflow };
