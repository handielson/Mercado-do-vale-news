'use strict';

// installment-focus-quote-v1 (23/12/2026), conversa do Tiago (+55 87 8815-3595, 23/12 16:02–16:11). Dono: "faltou enviar a tabela".
// O cliente pediu o C85 5G e perguntou 3 vezes como fica em 10x; a tabela de parcelas não saiu nenhuma vez:
//  1) "No cartão em 10 como fica" → sem o "x", não era lido como pedido de parcelamento → saiu a lista de formas de pagamento;
//  2) "10x" sozinho (depois de falar de cartão) → idem;
//  3) "10x cartão de crédito" → foi lido, mas a tabela só saía com uma lista de celulares aberta no estado. A lista era da véspera
//     (24 h) → a IA respondeu "preciso consultar a tabela da maquininha", promessa que ninguém cumpre.
// Agora, no "Vendas - Verificar Pos Lista" (o mesmo nó atende WhatsApp, Messenger e Instagram):
//  - "cartão em 10", "10 vezes no cartão" e "10x" sozinho, com cartão na conversa recente, são pedido de parcelamento;
//  - sem lista aberta, o aparelho é o último citado na conversa (3 h), casado com o catálogo de celulares; preço e parcelas saem
//    do fluxo de hoje (priceGuard + taxas da maquininha);
//  - aparelho em dúvida (nenhum, ou 2+ na última citação) → pergunta qual modelo, em vez de prometer consultar.
// PayJoy/boleto, quantidade, entrega e cadastro seguem como antes.
const MARK = 'installment-focus-quote-v1';
const POS = 'Vendas - Verificar Pos Lista';
const NODES = [POS];

/** Número de parcelas dito sem o "x" ou sozinho. Pura; vai para o nó como texto. */
function shortInstallmentV1(normalized, recentTexts, step) {
  if (/^awaiting_(?:card_installment|quantity|memory|customer|delivery|pickup)/.test(String(step || ''))) return 0;
  const t = String(normalized || '').replace(/\bimagem recebida\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || /\b(?:payjoy|boleto|carne|quinzen\w*)\b/.test(t)) return 0;
  const cardWord = /\b(?:cartao|credito|parcel\w*)\b/;
  if (cardWord.test(t)) {
    const m = t.match(/\b(1[0-2]|[1-9])\s*(?:x|vezes|vzs?|parcelas?)\b/)
      || t.match(/\bem (1[0-2]|[2-9])\b(?!\s*(?:\d|gb|mp|mil|reais|real|horas?|dias?|min\w*|meses|unidades?|de)\b)/);
    return m ? Number(m[1]) : 0;
  }
  const bare = t.match(/^(?:(?:e|em|no|por|pode ser|quero|seria|como fica|quanto fica|fica quanto) )*(1[0-2]|[2-9])\s*(?:x|vezes|vzs?|parcelas)(?: (?:como|quanto) (?:fica|sai|ficaria|da))?$/);
  return bare && (recentTexts || []).some((r) => cardWord.test(r)) ? Number(bare[1]) : 0;
}

/** Último aparelho citado: { name } | { ambiguous: true } | null. texts: do mais novo para o mais antigo, normalizados. */
function lastPhoneNameV1(texts, names, norm) {
  const keys = [...new Map(names.map((n) => [norm(n), n]).filter(([k]) => k.length >= 3)).entries()];
  for (const text of texts) {
    const pad = ' ' + text + ' ';
    let hits = keys.filter(([k]) => pad.includes(' ' + k + ' '));
    hits = hits.filter(([k]) => !hits.some(([o]) => o !== k && (' ' + o + ' ').includes(' ' + k + ' ')));
    if (hits.length === 1) return { name: hits[0][1] };
    if (hits.length > 1) return { ambiguous: true };
    // código sem o resto do nome ("c85", "a07"): serve se só um celular tem esse código
    const codes = (text.match(/\b[a-z]{1,2}\d{2,3}[a-z]?\b/g) || []).filter((w) => !/^(?:gb|mp|hz)/.test(w));
    if (codes.length) {
      const byCode = keys.filter(([k]) => codes.every((c) => k.split(' ').includes(c)));
      if (byCode.length === 1) return { name: byCode[0][1] };
      return { ambiguous: true };
    }
  }
  return null;
}

const OLD_MATCH = 'const installmentQuoteMatchV1 = normalized.match(/\\b(1[0-2]|[1-9])\\s*x\\b/);';
const NEW_MATCH = `// ${MARK}
const shortInstallmentV1 = ${shortInstallmentV1.toString()};
const lastPhoneNameV1 = ${lastPhoneNameV1.toString()};
const quoteRowsV1 = (Array.isArray(source.recentMessages) ? source.recentMessages : []).map((row) => ({
  text: normalize(row?.text ?? row?.message_text ?? ''), at: Date.parse(String(row?.created_at || '')) || 0 }));
const shortInstallmentsV1 = shortInstallmentV1(normalized, quoteRowsV1.filter((row) => row.at && now - row.at <= 30 * 60 * 1000).slice(-8).map((row) => row.text), activeState?.step);
const installmentQuoteMatchV1 = normalized.match(/\\b(1[0-2]|[1-9])\\s*x\\b/) || (shortInstallmentsV1 ? ['', String(shortInstallmentsV1)] : null);`;

const OLD_REQUEST = "  || /\\b(?:valor|quanto|como)\\b.{0,35}\\bparcelad(?:o|a|os|as|amento)\\b/.test(normalized);\nif (installmentQuoteRequestV1 && activeState?.flow";
const NEW_REQUEST = `  || /\\b(?:valor|quanto|como)\\b.{0,35}\\bparcelad(?:o|a|os|as|amento)\\b/.test(normalized)
  || shortInstallmentsV1 > 0;
// ${MARK}: sem lista aberta, a tabela sai para o último aparelho citado na conversa.
if (installmentQuoteRequestV1 && installmentQuoteMatchV1 && !activeState && remoteJid
  && !/\\b(?:payjoy|boleto|carne|quinzen\\w*)\\b/.test(normalized)) {
  let focusQV1 = null, focusFailedQV1 = false;
  try {
    const payloadQV1 = await helpers.httpRequest({ method: 'GET', json: true, timeout: 5000, headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
      url: 'https://api.xiaomipetrolina.com.br/products?status=active&compact=true&limit=500&category=8b7c4852-c195-4527-8fd7-c3cc2debda42&_t=' + Date.now() });
    const catalogQV1 = (Array.isArray(payloadQV1) ? payloadQV1 : (Array.isArray(payloadQV1?.rows) ? payloadQV1.rows : []));
    const nameQV1 = (row) => String(row?.model_name || row?.name || '').replace(/\\s+/g, ' ').trim();
    const textsQV1 = [normalized, ...quoteRowsV1.filter((row) => row.at && now - row.at <= 3 * 3600 * 1000).reverse().map((row) => row.text)];
    focusQV1 = lastPhoneNameV1(textsQV1, catalogQV1.map(nameQV1), normalize);
    if (focusQV1?.name) {
      const memQV1 = (value) => { const m = String(value || '').replace(/\\s+/g, '').toUpperCase(); return /^\\d+$/.test(m) ? m + 'GB' : m; };
      const conditionQV1 = (row) => String(row?.specs?.condition ?? row?.specs?.condicao ?? row?.condition ?? '').trim().toLowerCase();
      const rowsQV1 = catalogQV1.filter((row) => normalize(nameQV1(row)) === normalize(focusQV1.name) && Number(row.stock_quantity) > 0
        && Number(row.is_parent || 0) !== 1 && Number(row.hide_from_catalog || 0) !== 1 && row.offer_visibility !== 'hidden'
        && ['', 'new', 'novo'].includes(conditionQV1(row)) && Number(row.price_retail) > 0 && row?.specs?.storage);
      if (rowsQV1.length) {
        const colorsQV1 = rowsQV1.map((row) => ({ productId: String(row.id), sku: row.sku || '', color: String(row.specs.color || row.specs.cor || ''),
          memory: [memQV1(row.specs.ram), memQV1(row.specs.storage)].filter(Boolean).join('/'), priceCents: Number(row.price_retail), price: formatMoney(Number(row.price_retail)),
          stock: Number(row.stock_quantity), images: (Array.isArray(row.images) ? row.images : []).slice(0, 3), blueprintImageUrl: String(row.blueprint_image_url || ''),
          url: row.slug ? 'https://mercadodovale.com.br/produto/' + row.slug : '' }));
        const memoriesQV1 = [...new Set(colorsQV1.map((item) => item.memory))];
        const headQV1 = colorsQV1[0];
        const optionQV1 = { number: 1, name: focusQV1.name, featureSummary: '', condition: 'new', conditionNote: '', memory: memoriesQV1.join(' / '),
          price: headQV1.price, priceCents: headQV1.priceCents, sku: headQV1.sku, productId: headQV1.productId, card: null, url: headQV1.url, colors: colorsQV1,
          memoryOptions: memoriesQV1.map((memory) => { const same = colorsQV1.filter((item) => item.memory === memory);
            return { memory, priceCents: same[0].priceCents, price: same[0].price, sku: same[0].sku, productId: same[0].productId, card: null, url: same[0].url,
              productIds: same.map((item) => item.productId), colors: same.map((item) => item.color) }; }) };
        const currentQV1 = await priceGuard.refresh(optionQV1);
        if (currentQV1.groups) {
          priceGuard.save(optionQV1, currentQV1);
          const atQV1 = new Date(now).toISOString();
          activeState = { flow: 'sales_post_list', step: 'awaiting_product_choice', preparedForInboundWaMessageId: '', photoChoiceOfferedV1: false,
            createdAt: atQV1, updatedAt: atQV1, expiresAt: now + 24 * 3600 * 1000, categoryId: '8b7c4852-c195-4527-8fd7-c3cc2debda42',
            filters: { nfc: '', network: '', ramGb: [], storageGb: [] }, options: [optionQV1], focusedModelName: optionQV1.name,
            externalFocusV1: { origem: 'parcelamento', tipo: 'card', aguardando: null, sku: headQV1.sku, productId: headQV1.productId, at: atQV1 } };
          staticData.salesPostList[remoteJid] = activeState;
        } else focusFailedQV1 = true;
      }
    }
  } catch (_) { focusFailedQV1 = true; }
  // Nunca "vou consultar a tabela": sem aparelho certo, pergunta qual é. Pergunta geral ("parcelam em 10x?") segue o fluxo de hoje.
  if (!activeState && !focusFailedQV1 && (!focusQV1 || focusQV1.ambiguous) && !/\\b(?:parcelam|parcela em|dividem|divide|aceitam?|fazem|faz)\\b/.test(normalized)) {
    return [{ json: { ...source, salesPostListHandled: true, needsPaymentOptionsLookup: false, salesPostListStep: '',
      output: withGreeting('Qual modelo você quer ver em ' + Number(installmentQuoteMatchV1[1]) + 'x? 😊' + lineBreak + 'Me diz o nome que eu já te mando a tabela.') } }];
  }
}
if (installmentQuoteRequestV1 && activeState?.flow`;

function once(text, search, replacement, label) {
  const count = text.split(search).length - 1;
  if (count !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${count}x`);
  return text.replace(search, () => replacement);
}
function patchCode(code) {
  if (code.includes(MARK)) return code;
  return once(once(code, OLD_MATCH, NEW_MATCH, 'quote match'), OLD_REQUEST, NEW_REQUEST, 'quote request');
}
function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === POS);
  if (!node) throw new Error(`${MARK}: nó ${POS} não encontrado`);
  node.parameters.jsCode = patchCode(node.parameters.jsCode);
  new Function('$input', '$', '$json', '$getWorkflowStaticData', 'helpers', `return (async () => { ${node.parameters.jsCode} })`); // sintaxe
  return next;
}

module.exports = { MARK, NODES, POS, patchWorkflow, patchCode, shortInstallmentV1, lastPhoneNameV1 };
