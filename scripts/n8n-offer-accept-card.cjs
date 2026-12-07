'use strict';

// offer-accept-card-v1 + inbound-replay-guard-v1 (07/12/2026, caso do final 1939).
// Conversa real: a Vera das Vendas (proposta #206, aprovada) ofereceu "📱 Redmi 15 — 8 GB de RAM / 256 GB ... Quer que eu te
// conte mais sobre ele?". A cliente respondeu "Sim" e:
// 1) a mesma mensagem (mesmo id do WhatsApp) chegou 2x ao n8n (a mdv-api reiniciou às 15:10:46 UTC no meio do repasse e a
//    Evolution reenviou 14 s depois). As 2 execuções (79700 e 79701) responderam, cada uma com
//    "... 8 GB de RAM e 256 GB de armazenamento" (frase repetida);
// 2) o classificador entendeu "Redmi 15", mas o "Vendas - Contexto Produtos" não confirmou o modelo: o filtro de rede "4g"
//    herdado da lista anterior (Redmi Note 15 4G) era conferido no produto AGRUPADO, que não traz specs → "Redmi 15" sem
//    "4G" no nome nunca batia → status requested_model_not_confirmed_* → resposta livre da IA, sem card, foto nem vídeo.
// Correção:
// - Verificar Cliente marca a hora em que a execução chegou ao registro da entrada; a Rajada para a execução quando a mesma
//   mensagem já estava registrada antes disso (desde o envio dela). O reenvio do deploy (interrupted-replay-v1) troca o
//   messageTimestamp para "agora", então continua passando.
// - O produto agrupado usa as specs da linha do cadastro para conferir a rede.
// - "Sim" (ou "quero", "pode mandar"...) para a última mensagem da loja que ofereceu UM aparelho (nome + memória + pergunta)
//   → card do aparelho em lista com emoji (preço no Pix, cartão 12x, cores, memória, câmera, bateria, tela), uma foto de
//   cada cor em estoque, o vídeo dele (products.video_url) e a pergunta final, sem texto da IA.
const OFFER_MARK = 'offer-accept-card-v1';
const REPLAY_MARK = 'inbound-replay-guard-v1';
const NODES = ['Controle Bot - Verificar Cliente', 'Rajada - Juntar mensagens', 'Vendas - Contexto Produtos', 'Dividir mensagens'];

const replace1 = (text, oldText, newText, label) => {
  if (text.split(oldText).length !== 2) throw new Error(label + ': âncora não encontrada (ou repetida)');
  return text.replace(oldText, () => newText);
};

// ---------- Controle Bot - Verificar Cliente ----------
const VC_OLD = "const baseOutput = {\n  ...source,\n  n8nBotBlocked: false,";
const VC_NEW = "const baseOutput = {\n  ...source,\n  // " + REPLAY_MARK + ": hora em que esta execução chegou ao registro da entrada (mesma mensagem entregue 2x).\n  inboundReceivedAtV1: new Date().toISOString(),\n  n8nBotBlocked: false,";
function patchVerificar(code) {
  if (code.includes(REPLAY_MARK)) return code;
  return replace1(code, VC_OLD, VC_NEW, REPLAY_MARK + ' Verificar Cliente');
}

// ---------- Rajada - Juntar mensagens ----------
const RJ_OLD = "if (ownIndexV1 < 0) return passV1({ burstReasonV1: 'propria_nao_encontrada' });\n";
const RJ_NEW = RJ_OLD + [
  '// ' + REPLAY_MARK + ' (07/12/2026, caso 1939): a mesma mensagem (mesmo id do WhatsApp) entregue 2x abria 2 execuções e o cliente',
  '// recebia 2 respostas. Já registrada (depois do envio dela) antes desta execução chegar ao registro = outra execução cuida dela.',
  "const receivedAtV1 = Date.parse(String(sourceV1.inboundReceivedAtV1 || '')) || 0;",
  'const sentAtV1 = Math.floor(Number(sourceV1.conversationEventVersion || 0) / 1000) || 0;',
  'if (receivedAtV1 && sentAtV1 && sourceV1.messageEdited !== true && rowsV1.some((row) => isInV1(row)',
  "  && String(row?.wa_message_id || '').trim() === ownIdV1 && atV1(row) >= sentAtV1 - 2000 && atV1(row) < receivedAtV1 - 1000)) return [];",
  '',
].join('\n');
function patchJuntar(code) {
  if (code.includes(REPLAY_MARK)) return code;
  return replace1(code, RJ_OLD, RJ_NEW, REPLAY_MARK + ' Rajada');
}

// ---------- Vendas - Contexto Produtos ----------
const CP_SAME_OLD = 'const sameRequestedModelV1=product=>matchesRequestedModelIdentityV1({...product,name:withoutColorSuffix(product.name,getColor(product))},base.requestedDeviceModelQuery,base.requestedNetwork,base.requestedDeviceBrand,base.requestedDeviceFamily);';
const CP_SAME_NEW = [
  '// ' + OFFER_MARK + ': o produto agrupado (variants/productIds) não traz specs; a rede (4G/5G) é conferida na linha do cadastro.',
  'const withRowSpecsV1=product=>{if(!product||product.specs||product.custom_fields)return product;',
  ' const ids=new Set([product.id,...(product.productIds||[]),...(product.variants||[]).map(v=>v&&v.productId)].filter(Boolean).map(String));',
  ' const row=(Array.isArray(rows)?rows:[]).find(r=>r&&ids.has(String(r.id))&&(r.specs||r.custom_fields));',
  ' return row?{...product,specs:row.specs,custom_fields:row.custom_fields}:product;};',
  'const sameRequestedModelV1=product=>matchesRequestedModelIdentityV1({...withRowSpecsV1(product),name:withoutColorSuffix(product.name,getColor(product))},base.requestedDeviceModelQuery,base.requestedNetwork,base.requestedDeviceBrand,base.requestedDeviceFamily);',
].join('\n');
const CP_RET_OLD = "return [{\n  json: {\n    ...base,\n    productLookupSource: 'https://api.xiaomipetrolina.com.br/products',";
const CP_RET_NEW = "const contextResultV1 = [{\n  json: {\n    ...base,\n    productLookupSource: 'https://api.xiaomipetrolina.com.br/products',";
const CP_END_OLD = "    output: '',\n  },\n}];\n";
const CP_CARD = String.raw`
// offer-accept-card-v1 (07/12/2026, caso 1939): "Sim" para a oferta de UM aparelho (última mensagem da loja com o nome, a memória
// e uma pergunta) → card do aparelho em lista com emoji + foto de cada cor em estoque + vídeo dele + pergunta final.
// Antes ia para a IA em texto corrido, sem card, foto nem vídeo.
try {
  const resultV1 = contextResultV1[0].json;
  const plainV1 = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const saidV1 = plainV1(base.conversation || '').replace(/[^a-z0-9]+/g, ' ').trim();
  const yesV1 = /^(?:sim|s|ss|quero|pode|claro|manda|mande|me manda|isso|ok|okay|beleza|blz|bora|aham|uhum|com certeza|por favor|quero sim|sim quero|pode sim|pode mandar|pode falar|pode contar|me conta|me fala|conta|quero saber|quero ver|tenho interesse|gostaria|sim por favor|sim pfv|sim pf|sim claro|claro que sim)(?: (?:sim|quero|pode|por favor|pfv|pf|claro|obrigad[ao]|mais|sobre ele|dele|mais sobre ele|me conta|me fala))*$/;
  const recentV1 = Array.isArray(base.recentMessages) ? base.recentMessages : [];
  let lastOutV1 = null;
  for (let i = recentV1.length - 1; i >= 0; i--) {
    if (String(recentV1[i]?.direction || '') === 'outbound') { lastOutV1 = recentV1[i]; break; }
  }
  const offerV1 = plainV1(lastOutV1?.text ?? lastOutV1?.message_text ?? '');
  const offerAgeV1 = Date.now() - (Date.parse(String(lastOutV1?.created_at || '')) || 0);
  const productV1 = products.length === 1 ? products[0] : null;
  const nameRegexV1 = (name) => {
    const n = plainV1(name).replace(/[^a-z0-9]+/g, ' ').trim();
    return n.length >= 3 ? new RegExp('(?:^|[^a-z0-9])' + n.split(' ').join('[^a-z0-9]+') + '(?![a-z0-9])') : null;
  };
  const namedV1 = (name) => { const re = nameRegexV1(name); return Boolean(re && re.test(offerV1)); };
  if (productV1 && !base.payjoyApprovedListV1 && !base.metaAttendance && !unavailableRequestedDevice && resultV1.salesAvailabilityStatus === 'confirmed_products_available'
    && saidV1 && saidV1.split(' ').length <= 6 && yesV1.test(saidV1)
    && offerV1.includes('?') && offerAgeV1 >= 0 && offerAgeV1 <= 24 * 3600 * 1000 && namedV1(productV1.name)
    && !sortedProducts.some((other) => plainV1(other?.name) !== plainV1(productV1.name) && namedV1(other?.name))) {
    const memPartsV1 = (o) => {
      const m = String(o?.memory || '').match(/(\d+)\s*GB\s*\/\s*(\d+)\s*(GB|TB)/i);
      return m ? { ram: Number(m[1]), sto: Number(m[2]) * (/tb/i.test(m[3]) ? 1024 : 1) } : { ram: Number(o?.ramGb || 0), sto: Number(o?.storageGb || 0) };
    };
    const afterNameV1 = offerV1.slice(Math.max(0, offerV1.search(nameRegexV1(productV1.name))));
    const askedV1 = afterNameV1.match(/(\d{1,2})\s*gb(?:\s*(?:de\s*)?ram)?\s*(?:\/|\+|,|e|-)?\s*(\d{2,4})\s*(gb|tb)\b/);
    const optionsV1 = Array.isArray(productV1.memoryOptions) && productV1.memoryOptions.length ? productV1.memoryOptions : [productV1];
    const optionV1 = askedV1
      ? optionsV1.find((o) => memPartsV1(o).ram === Number(askedV1[1]) && memPartsV1(o).sto === Number(askedV1[2]) * (askedV1[3] === 'tb' ? 1024 : 1))
      : (optionsV1.length === 1 ? optionsV1[0] : null);
    const variantsV1 = optionV1 ? (Array.isArray(optionV1.variants) && optionV1.variants.length ? optionV1.variants
      : (productV1.variants || []).filter((v) => !v?.memory || plainV1(v.memory) === plainV1(optionV1.memory)))
      .filter((v) => v && toNumber(v.stock) > 0) : [];
    if (optionV1 && variantsV1.length) {
      const idsV1 = new Set(variantsV1.map((v) => String(v.productId || '')).filter(Boolean));
      const rowsV1 = (Array.isArray(rows) ? rows : []).filter((r) => r && idsV1.has(String(r.id)));
      const specsV1 = { ...((rowsV1[0] && rowsV1[0].model_template_values) || {}), ...((rowsV1[0] && rowsV1[0].specs) || {}) };
      const factsV1 = optionV1.verifiedSalesFacts || productV1.verifiedSalesFacts || {};
      const numV1 = (v) => { const n = Number(String(v ?? '').replace(',', '.').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };
      const ptV1 = (n) => Number(n).toLocaleString('pt-BR');
      const colorsV1 = [...new Set(variantsV1.map((v) => String(v.color || '').trim()).filter(Boolean))];
      const memV1 = memPartsV1(optionV1);
      const cameraV1 = numV1(factsV1.mainCameraMp) || numV1(specsV1.cam_principal_mpx);
      const selfieV1 = numV1(specsV1.cam_selfie_mpx);
      const batteryV1 = numV1(factsV1.batteryMah) || numV1(specsV1.battery_mah);
      const inchesV1 = numV1(factsV1.screenInches) || numV1(specsV1.display);
      const panelV1 = (String(factsV1.displayType || '').match(/AMOLED|OLED|IPS\s*LCD|LCD\s*IPS|LCD/i)?.[0]
        || String(specsV1.tipo_de_tela || '').match(/AMOLED|OLED|IPS\s*LCD|LCD\s*IPS|LCD/i)?.[0] || '').toUpperCase().replace(/\s+/g, ' ');
      const hzV1 = numV1(factsV1.refreshRateHz) || numV1(specsV1.celular_fps_display);
      const titleV1 = '📱 *' + productV1.name + '*';
      const linesV1 = [titleV1, pixPriceLineV826(optionV1)];
      if (optionV1.card) linesV1.push('💳 Cartão: 12x de ' + optionV1.card.installment + ' (' + optionV1.card.total + ')');
      if (colorsV1.length) linesV1.push('🎨 Cores: ' + colorsV1.join(', '));
      const specLinesV1 = [];
      if (memV1.ram && memV1.sto) specLinesV1.push('💾 Memória: ' + memV1.ram + 'GB RAM + ' + (memV1.sto >= 1024 ? memV1.sto / 1024 + 'TB' : memV1.sto + 'GB'));
      if (cameraV1) specLinesV1.push('📸 Câmera: ' + ptV1(cameraV1) + 'MP' + (selfieV1 ? ' · Selfie ' + ptV1(selfieV1) + 'MP' : ''));
      if (batteryV1) specLinesV1.push('🔋 Bateria: ' + ptV1(batteryV1) + ' mAh');
      if (inchesV1) specLinesV1.push('🖥️ Tela: ' + ptV1(inchesV1) + '"' + (panelV1 ? ' ' + panelV1 : '') + (hzV1 ? ' · ' + hzV1 + 'Hz' : ''));
      if (specLinesV1.length) linesV1.push('', ...specLinesV1);
      const mediaV1 = [];
      const seenV1 = new Set();
      for (const variant of variantsV1) {
        const url = (Array.isArray(variant.images) ? variant.images : []).find((item) => /^https:\/\//.test(String(item || '')));
        if (!url || seenV1.has(url)) continue;
        seenV1.add(url);
        const png = /\.png(?:$|[?#])/i.test(url);
        mediaV1.push({ type: 'image', mediaUrl: url, mimetype: png ? 'image/png' : 'image/jpeg', fileName: 'produto.' + (png ? 'png' : 'jpg'),
          caption: productV1.name + (variant.color ? ' · ' + variant.color : ''), delayMs: 1500 });
        if (mediaV1.length >= 3) break;
      }
      const videoRowV1 = variantsV1.map((v) => rowsV1.find((r) => String(r.id) === String(v.productId)))
        .find((r) => r && /^https:\/\/\S+\.mp4$/i.test(String(r.video_url || r.marketing_video_url || '')));
      if (videoRowV1) mediaV1.push({ type: 'video', mediaUrl: String(videoRowV1.video_url || videoRowV1.marketing_video_url), mimetype: 'video/mp4',
        fileName: 'produto.mp4', caption: 'Vídeo do ' + productV1.name, delayMs: 2500 });
      Object.assign(resultV1, {
        deterministicCatalogOutput: linesV1.join('[[BR]]'),
        specificProductBlueprintMedia: null,
        salesOfferCardV1: { marker: titleV1, media: mediaV1,
          closing: 'Gostou? 😊[[BR]]' + (colorsV1.length > 1 ? 'Me diz a cor que você prefere e eu separo o seu.' : 'Posso separar o seu?') },
      });
    }
  }
} catch (_) {}
return contextResultV1;
`;
function patchContexto(code) {
  if (code.includes(OFFER_MARK)) return code;
  let next = replace1(code, CP_SAME_OLD, CP_SAME_NEW, OFFER_MARK + ' modelo');
  next = replace1(next, CP_RET_OLD, CP_RET_NEW, OFFER_MARK + ' retorno');
  if (!next.endsWith(CP_END_OLD) || next.split(CP_END_OLD).length !== 2) throw new Error(OFFER_MARK + ': fim do Contexto Produtos não encontrado');
  return next + CP_CARD.replace(/^\n/, '');
}

// ---------- Dividir mensagens ----------
const DV_OLD = "const escapeGreetingRegex = (value) =>";
const DV_NEW = [
  '// ' + OFFER_MARK + ': fotos e vídeo do aparelho aceito logo depois do card; a pergunta final vem por último.',
  'const offerCardV1 = $json.salesOfferCardV1;',
  'if (offerCardV1 && offerCardV1.marker && String(text).includes(String(offerCardV1.marker))) {',
  '  for (const media of (Array.isArray(offerCardV1.media) ? offerCardV1.media : []).slice(0, 4)) {',
  "    if (media && ['image', 'video'].includes(media.type) && /^https:\\/\\//.test(String(media.mediaUrl || ''))) suffix.push(media);",
  '  }',
  "  if (offerCardV1.closing) suffix.push({ type: 'text', text: String(offerCardV1.closing), delayMs: 2500 });",
  '}',
  DV_OLD,
].join('\n');
function patchDividir(code) {
  if (code.includes(OFFER_MARK)) return code;
  return replace1(code, DV_OLD, DV_NEW, OFFER_MARK + ' Dividir');
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = (name) => { const found = next.nodes.find((n) => n.name === name); if (!found) throw new Error('nó ausente: ' + name); return found; };
  node('Controle Bot - Verificar Cliente').parameters.jsCode = patchVerificar(node('Controle Bot - Verificar Cliente').parameters.jsCode);
  node('Rajada - Juntar mensagens').parameters.jsCode = patchJuntar(node('Rajada - Juntar mensagens').parameters.jsCode);
  node('Vendas - Contexto Produtos').parameters.jsCode = patchContexto(node('Vendas - Contexto Produtos').parameters.jsCode);
  node('Dividir mensagens').parameters.jsCode = patchDividir(node('Dividir mensagens').parameters.jsCode);
  return next;
}

module.exports = { OFFER_MARK, REPLAY_MARK, NODES, patchWorkflow, patchVerificar, patchJuntar, patchContexto, patchDividir };
