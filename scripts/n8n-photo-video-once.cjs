'use strict';

// photo-video-once-v1 (01/12/2026, nó "Vendas - Verificar Pos Lista"), caso Regina (01/12): pediu a foto "desse Redmi 15C"
// e a lista tinha o 15C em duas versões (4/256 e 8/256). O robô mandou a ficha técnica duas vezes e fechou com
// "me diga o numero e a cor", confuso. Regras do dono:
//   1. Foto de um celular específico: manda também o vídeo do produto, como a página do produto faz: o do próprio SKU ou,
//      sem ele, o de outra variação do mesmo modelo (conferido em /check-video).
//   2. Ficha técnica e fotos não se repetem (mesma imagem, uma vez só).
//   3. Um modelo só: o fechamento pergunta se é ele ou outro da lista. Vários modelos: sem vídeo, fechamento de antes.
const MARK = 'photo-video-once-v1';
const NODE = 'Vendas - Verificar Pos Lista';
const NODES = [NODE];

// photo-video-once-v2 (01/12): vídeo como na página do produto (próprio SKU ou variação do mesmo modelo, via /check-video).
const MARK2 = 'photo-video-once-v2';
const VIDEO_FN = String.raw`// ${MARK2}
async function productVideoMessageV1(item, selectedOption) {
  // Igual à página do produto: vídeo do próprio SKU; sem ele, o de outra variação do MESMO modelo (mesmo model_id e nome),
  // preferindo a mesma cor e depois a mesma memória. Todo vídeo é conferido em /check-video (arquivo existe de verdade).
  try {
    const apiV1 = 'https://api.xiaomipetrolina.com.br';
    const getV1 = (url) => helpers.httpRequest({ method: 'GET', url, headers: { Accept: 'application/json' }, json: true, timeout: 8000 });
    const rowsV1 = (payload) => Array.isArray(payload) ? payload : (Array.isArray(payload?.rows) ? payload.rows : []);
    const keyV1 = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const checkV1 = async (sku) => {
      try {
        const r = await getV1(apiV1 + '/check-video?sku=' + encodeURIComponent(sku));
        const url = String(r?.url || '').trim();
        return r?.exists === true && /^https:\/\/\S+\.mp4$/i.test(url) ? url : '';
      } catch (_) { return ''; }
    };
    const sku = String(item?.sku || '').trim();
    if (!sku) return null;
    let url = await checkV1(sku);
    if (!url) {
      const product = rowsV1(await getV1(apiV1 + '/products?status=active&compact=true&limit=1&sku=' + encodeURIComponent(sku)))
        .find((candidate) => keyV1(candidate?.sku) === keyV1(sku));
      const modelId = String(product?.model_id || '').trim();
      const nameKey = keyV1(product?.name);
      if (product && modelId && modelId !== '0' && nameKey.length >= 4) {
        const color = keyV1(product?.specs?.color || product?.specs?.cor || item?.color);
        const memory = keyV1(product?.specs?.ram) + '/' + keyV1(product?.specs?.storage);
        const siblings = rowsV1(await getV1(apiV1 + '/products?status=active&compact=true&limit=50&model_id=' + encodeURIComponent(modelId)))
          .filter((candidate) => String(candidate?.model_id || '').trim() === modelId && keyV1(candidate?.sku) !== keyV1(sku) && candidate?.sku)
          .filter((candidate) => { const n = keyV1(candidate?.name); return n === nameKey || n.startsWith(nameKey + ' ') || nameKey.startsWith(n + ' '); })
          .map((candidate) => ({ sku: String(candidate.sku).trim(),
            score: (keyV1(candidate?.specs?.color || candidate?.specs?.cor) === color ? 2 : 0)
              + (keyV1(candidate?.specs?.ram) + '/' + keyV1(candidate?.specs?.storage) === memory ? 1 : 0)
              + (candidate?.video_url || candidate?.marketing_video_url ? 4 : 0) }))
          .sort((x, y) => y.score - x.score)
          .slice(0, 6);
        for (const sibling of siblings) { url = await checkV1(sibling.sku); if (url) break; }
      }
    }
    if (!url) return null;
    return { type: 'video', mediaUrl: url, mimetype: 'video/mp4',
      fileName: 'video-' + (keyV1(selectedOption?.name).replace(/\s+/g, '-') || 'produto') + '.mp4',
      caption: 'Vídeo do ' + String(selectedOption?.name || 'aparelho').trim(), delayMs: 1200 };
  } catch (_) {}
  return null;
}
`;

const FN_ANCHOR = 'async function buildPhotoMessages(item, selectedOption) {';
const FN_NEW = String.raw`// ${MARK}: vídeo do produto quando o cliente pede a foto de um celular específico.
var skipVideoV1 = false;
${VIDEO_FN}async function buildPhotoMessages(item, selectedOption) {
  const messages = await buildPhotoMessagesBaseV1(item, selectedOption);
  if (skipVideoV1 || wantsBlueprintOnlyV309 || !messages.some((message) => message?.type === 'image')) return messages;
  const video = await productVideoMessageV1(item, selectedOption);
  return video ? [...messages, video] : messages;
}
async function withVideoV1(messages, items, selectedOption) {
  if (!messages.some((message) => message?.type === 'image')) return messages;
  for (const item of uniqueColorItems(items || []).slice(0, 2)) {
    const video = await productVideoMessageV1(item, selectedOption);
    if (!video) continue;
    let last = -1; messages.forEach((message, index) => { if (message?.type === 'image') last = index; });
    video.delayMs = Number(messages[last]?.delayMs || 1200) + 4500;
    return [...messages.slice(0, last + 1), video, ...messages.slice(last + 1)];
  }
  return messages;
}
async function buildPhotoMessagesBaseV1(item, selectedOption) {`;

const ALL_OLD = '      messages: buildAllPhotoMessages(optionColorItems),';
const ALL_NEW = `      messages: await withVideoV1(buildAllPhotoMessages(optionColorItems), optionColorItems, option), // ${MARK}`;

const LOOP_OLD = '    const multiplePhotoMessagesV343 = [];';
const LOOP_NEW = `    const multiplePhotoMessagesV343 = [];
    // ${MARK}: vídeo só quando é um modelo só (o mesmo modelo em várias versões conta como um).
    const modelNamesV1 = [...new Set(requestedOptionsV343.map((item) => normalize(item?.name)).filter(Boolean))];
    skipVideoV1 = modelNamesV1.length !== 1;`;

const PUSH_OLD = '      multiplePhotoMessagesV343.push(...photoMessagesV343);';
const PUSH_NEW = `      photoMessagesV343.forEach((message) => { message.optionCaptionV1 = [selectedOptionV343.name, selectedOptionV343.memory, titleCase(photoVariantV343.color)].filter(Boolean).join(' - '); });
      multiplePhotoMessagesV343.push(...photoMessagesV343);`;

const CLOSE_OLD = "    multiplePhotoMessagesV343.push({ type: 'text', text: 'Se quiser continuar com algum deles, me diga o numero e a cor. 😊' });";
const CLOSE_NEW = `    // ${MARK}: a mesma imagem (ficha técnica, foto) e o mesmo aviso uma vez só; um vídeo só, depois das fotos.
    skipVideoV1 = false;
    {
      const seenV1 = new Set(); let videoV1 = false;
      const keptV1 = multiplePhotoMessagesV343.filter((message) => {
        if (message?.type === 'video') { if (modelNamesV1.length !== 1 || videoV1) return false; videoV1 = true; return true; }
        const key = message?.type === 'image' ? 'i:' + String(message.mediaUrl || '').split(/[?#]/, 1)[0]
          : (message?.type === 'text' ? 't:' + String(message.text || '') : '');
        if (!key) return true;
        if (seenV1.has(key)) return false;
        seenV1.add(key); return true;
      });
      if (modelNamesV1.length === 1) {
        keptV1.filter((message) => message?.type === 'image').forEach((message) => {
          message.caption = String(message.fileName || '').startsWith('blueprint-') ? 'Ficha técnica • ' + requestedOptionsV343[0].name : (message.optionCaptionV1 || message.caption || '');
        });
      }
      keptV1.forEach((message) => { delete message.optionCaptionV1; });
      multiplePhotoMessagesV343.splice(0, multiplePhotoMessagesV343.length,
        ...keptV1.filter((message) => message?.type !== 'video'), ...keptV1.filter((message) => message?.type === 'video'));
    }
    multiplePhotoMessagesV343.push({ type: 'text', text: modelNamesV1.length === 1
      ? 'Quer seguir com o ' + requestedOptionsV343[0].name + ' ou prefere ver outro da lista? 😊'
      : 'Se quiser continuar com algum deles, me diga o numero e a cor. 😊' });`;

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function checkSyntax(code) {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  new AsyncFunction('$input', '$', '$json', '$getWorkflowStaticData', 'helpers', code); // sintaxe
}

function upgradeVideo(code) {
  const start = code.indexOf('async function productVideoMessageV1');
  const marker = code.lastIndexOf('// ' + MARK2, start);
  const from = marker >= 0 && marker > start - 200 ? marker : start;
  const end = code.indexOf('async function buildPhotoMessages(item, selectedOption) {\n  const messages', start);
  if (start < 0 || end < 0) throw new Error(`${MARK2}: função do vídeo não encontrada`);
  return code.slice(0, from) + VIDEO_FN + code.slice(end);
}

function patchCode(code) {
  if (code.includes(MARK2)) return code;
  if (code.includes(MARK)) { const up = upgradeVideo(code); checkSyntax(up); return up; }
  let next = once(code, FN_ANCHOR, FN_NEW, 'buildPhotoMessages');
  next = once(next, ALL_OLD, ALL_NEW, 'fotos de todas as cores');
  next = once(next, LOOP_OLD, LOOP_NEW, 'início das fotos de vários itens');
  next = once(next, PUSH_OLD, PUSH_NEW, 'fotos de cada item');
  next = once(next, CLOSE_OLD, CLOSE_NEW, 'fechamento das fotos');
  checkSyntax(next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === NODE);
  if (!node) throw new Error(`${MARK}: nó ${NODE} não encontrado`);
  node.parameters.jsCode = patchCode(node.parameters.jsCode);
  return next;
}

module.exports = { MARK, MARK2, NODE, NODES, patchWorkflow, patchCode };
