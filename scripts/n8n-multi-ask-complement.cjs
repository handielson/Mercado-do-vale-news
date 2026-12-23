'use strict';

// multi-ask-complement-v1 (23/12/2026), conversa do Tiago (+55 87 8815-3595, 23/12 16:02). Dono: "Responda logo e na sequência corrija".
// "C85 5g" / "Foto" / "Garantia quanto tempo" (3 mensagens em 13 s): a rajada juntou tudo, a regra da garantia respondeu e a foto sumiu.
// Cada especialista responde um assunto só. Agora, no "Dividir mensagens" (última etapa, comum a WhatsApp, Messenger e Instagram):
// quando o cliente pede 2+ coisas (foto, preço, garantia, parcelas) de UM celular e a resposta atendeu só parte, o que faltou vai junto.
// - o aparelho é o citado na mensagem (ou o último da conversa, 3 h), casado com o catálogo e em estoque; em dúvida, não acrescenta nada;
// - fica de fora: acessório, PayJoy/boleto, defeito/troca, e resposta que está perguntando algo ou chamando a equipe;
// - falha de rede = sai a resposta de hoje, sem o complemento.
const { shortInstallmentV1, lastPhoneNameV1 } = require('./n8n-installment-focus-quote.cjs');
const MARK = 'multi-ask-complement-v1';
const SPLIT = 'Dividir mensagens';
const NODES = [SPLIT];

/** O que foi pedido, o que a resposta já traz e o que falta. Pura. conv/out: texto cru; hasMedia: a resposta já leva foto/vídeo. */
function pendingAsksV1(conv, out, hasMedia, norm, shortInstallment, recent) {
  const c = norm(String(conv || '').replace(/\[[^\]]*recebid[^\]]*\]/gi, ' ')), o = norm(out);
  if (!c || /\b(?:payjoy|boleto|carne|defeito|quebrou|quebrad\w*|troca|trocar|conserto|assistencia|capas?|capinhas?|peliculas?|carregador(?:es)?|fones?|cabos?|suporte|relogios?|smartwatch|chip)\b/.test(c)) return null;
  if (/\b(?:qual (?:modelo|cor|memoria|versao)|quais (?:cores|modelos)|nao encontrei|nao temos|esgotad\w*|atendente|equipe|fora do ar)\b/.test(o)) return null;
  const nx = c.match(/\b(1[0-2]|[2-9])\s*x\b/);
  const n = shortInstallment(c, recent, '') || (nx && /\b(?:cartao|credito|parcel\w*|fica|sai|quanto)\b/.test(c) ? Number(nx[1]) : 0);
  const asks = {
    foto: /\b(?:fotos?|imagem|imagens|videos?)\b/.test(c),
    garantia: /\bgarantias?\b/.test(c),
    parcelas: n > 0 || /\b(?:tabela|parcelas|parcelamento|parcelad[oa])\b/.test(c),
    preco: /\b(?:precos?|valor(?:es)?|quanto (?:custa|e|ta|esta)|qual o valor)\b/.test(c),
  };
  const done = { foto: hasMedia, garantia: /\bgarantia\b/.test(o), parcelas: (o.match(/\b\d{1,2}x de\b/g) || []).length >= 6, preco: /R\$/.test(String(out || '')) };
  const asked = Object.keys(asks).filter((k) => asks[k]);
  const missing = asked.filter((k) => !done[k]);
  if (asked.length < 2 || !missing.length || missing.length === asked.length) return null;
  return { missing, hasPrice: done.preco };
}

/** Mensagens que completam a resposta. get(url) → JSON. */
async function complementV1({ need, texts, get, norm, lastPhoneName }) {
  const API = 'https://api.xiaomipetrolina.com.br';
  const list = (p) => (Array.isArray(p) ? p : (Array.isArray(p?.rows) ? p.rows : []));
  const nameOf = (r) => String(r?.model_name || r?.name || '').replace(/\s+/g, ' ').trim();
  const brl = (cents) => (Math.round(cents) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const catalog = list(await get(API + '/products?status=active&compact=true&limit=500&category=8b7c4852-c195-4527-8fd7-c3cc2debda42&_t=' + Date.now()));
  const focus = lastPhoneName(texts, catalog.map(nameOf), norm);
  if (!focus?.name) return [];
  const when = (v) => { const t = String(v || '').trim(); return t ? Date.parse(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(t) ? t.replace(' ', 'T') + 'Z' : t) : NaN; };
  const cents = (r) => {
    if (r.price_effective != null && r.price_effective !== '') return Math.round(Number(r.price_effective));
    const promo = Number(r.price_promo || 0), retail = Number(r.price_retail || 0);
    const on = promo > 0 && promo < retail && (!r.promo_start || when(r.promo_start) <= Date.now()) && (!r.promo_end || when(r.promo_end) >= Date.now());
    return Math.round(on ? promo : retail);
  };
  const condition = (r) => String(r?.specs?.condition ?? r?.specs?.condicao ?? r?.condition ?? '').trim().toLowerCase();
  const rows = catalog.filter((r) => norm(nameOf(r)) === norm(focus.name) && Number(r.stock_quantity) > 0 && Number(r.is_parent || 0) !== 1
    && Number(r.hide_from_catalog || 0) !== 1 && r.offer_visibility !== 'hidden' && ['', 'new', 'novo'].includes(condition(r)) && cents(r) > 0);
  if (!rows.length) return [];
  const mem = (r) => [r.specs?.ram, r.specs?.storage].filter(Boolean).map((v) => String(v).replace(/\s+/g, '')).join('/');
  const color = (r) => String(r.specs?.color || r.specs?.cor || '').trim();
  const configs = [...new Map(rows.map((r) => [mem(r) + '|' + cents(r), { mem: mem(r), cents: cents(r) }])).values()];
  const wantsCard = need.missing.includes('preco') || (need.missing.includes('foto') && !need.hasPrice);
  let fees = [];
  if (wantsCard || need.missing.includes('parcelas')) {
    try {
      fees = list(await get(API + '/payment-fees')).filter((f) => f.channel === 'presencial' && f.applied_fee_pct != null && Number(f.applied_fee_pct) >= 0)
        .sort((a, b) => Number(a.applied_fee_pct) - Number(b.applied_fee_pct));
    } catch (_) {}
  }
  const plan = (base, n) => { const fee = fees.find((f) => Number(f.installments) === n); if (!fee) return null;
    const total = Math.round(base * (1 + Number(fee.applied_fee_pct) / 100)); return { total, each: Math.round(total / n) }; };
  const out = [];
  if (wantsCard) {
    const blocks = ['📱 *' + focus.name + '*'];
    for (const c of configs.slice(0, 4)) {
      const p = plan(c.cents, 12);
      const colors = [...new Set(rows.filter((r) => mem(r) === c.mem && cents(r) === c.cents).map(color).filter(Boolean))];
      blocks.push([c.mem ? '💾 ' + c.mem : '', '💰 ' + brl(c.cents) + ' à vista no PIX', p ? '💳 Cartão: 12x de ' + brl(p.each) + ' (' + brl(p.total) + ')' : '',
        colors.length ? '🎨 ' + (colors.length > 1 ? 'Cores: ' : 'Cor: ') + colors.join(', ') : ''].filter(Boolean).join('\n'));
    }
    out.push({ type: 'text', text: blocks.join('\n\n'), delayMs: 1500 });
  }
  if (need.missing.includes('foto')) {
    const ok = (u) => /^https:\/\/(?:api\.xiaomipetrolina\.com\.br\/images\/|imagens\.xiaomipetrolina\.com\.br\/)/i.test(String(u || ''));
    const seen = new Set();
    for (const r of rows) {
      const url = (Array.isArray(r.images) ? r.images : []).find((u) => ok(u) && u !== r.blueprint_image_url);
      if (!url || seen.has(norm(color(r))) || seen.has(url) || out.filter((m) => m.type === 'image').length >= 3) continue;
      seen.add(norm(color(r))); seen.add(url);
      const ext = (String(url).split(/[?#]/)[0].toLowerCase().match(/\.(png|webp|gif)$/) || [])[1] || 'jpg';
      out.push({ type: 'image', mediaUrl: url, caption: focus.name + (mem(r) ? ' ' + mem(r) : '') + (color(r) ? ' · ' + color(r) : ''),
        mimetype: 'image/' + (ext === 'jpg' ? 'jpeg' : ext), fileName: 'produto.' + ext, delayMs: 1500 });
    }
    const sheet = rows.map((r) => r.blueprint_image_url).find(ok);
    if (sheet) out.push({ type: 'image', mediaUrl: sheet, caption: 'Ficha técnica • ' + focus.name, mimetype: 'image/jpeg', fileName: 'ficha-tecnica.jpg', delayMs: 1500 });
    for (const r of rows.slice(0, 2)) {
      try { const v = await get(API + '/check-video?sku=' + encodeURIComponent(r.sku || ''));
        if (v?.exists === true && /^https:\/\/\S+\.mp4$/i.test(String(v.url || ''))) { out.push({ type: 'video', mediaUrl: v.url, caption: 'Vídeo do ' + focus.name, mimetype: 'video/mp4', fileName: 'video.mp4', delayMs: 2500 }); break; }
      } catch (_) {}
    }
  }
  if (need.missing.includes('garantia')) {
    try {
      const type = String(rows[0].warranty_type || 'brand').toLowerCase();
      const brand = list(await get(API + '/brands')).find((b) => norm(b.name) === norm(rows[0].brand));
      const days = Number(brand?.warranty_days_phone || brand?.warranty_days || 0);
      if (type === 'brand' && !rows[0].warranty_template_id && days > 0) out.push({ type: 'text', delayMs: 1500,
        text: 'O ' + focus.name + ' tem ' + (days === 365 ? '1 ano' : days + ' dias') + ' de garantia ' + (/\brealme\b/.test(norm(rows[0].brand)) ? 'pelo fabricante' : 'pela loja') + '. 😊' });
    } catch (_) {}
  }
  if (need.missing.includes('parcelas') && configs.length === 1) {
    const plans = Array.from({ length: 12 }, (_, i) => plan(configs[0].cents, i + 1));
    if (plans.every(Boolean)) out.push({ type: 'text', delayMs: 1500, text: [focus.name, configs[0].mem].filter(Boolean).join(' - ') + ':\n'
      + plans.map((p, i) => (i + 1) + 'x de ' + brl(p.each) + (p.each === p.total ? '' : ' (' + brl(p.total) + ')')).join('\n') });
  }
  return out;
}

const HELPERS = `// ${MARK}: o cliente pediu 2+ coisas de um celular e a resposta atendeu só parte → o que faltou vai junto.
const pendingAsksV1 = ${pendingAsksV1.toString()};
const complementV1 = ${complementV1.toString()};
const shortInstallmentV1 = ${shortInstallmentV1.toString()};
const lastPhoneNameV1 = ${lastPhoneNameV1.toString()};
const deliverV1 = (raw) => {
  const plainV1 = () => courtesyV1(finalizeItems(raw));
  try {
    if (typeof helpers === 'undefined' || !helpers?.httpRequest) return plainV1();
    const normA = (v) => String(v || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\\s]/g, ' ').replace(/\\s+/g, ' ').trim();
    const convA = String(courtesyControlV1?.conversation || source.conversation || '');
    const outA = raw.map((m) => (typeof m === 'string' ? m : String(m?.text || m?.caption || ''))).join('\\n');
    const rowsA = (Array.isArray(courtesyControlV1?.recentMessages) ? courtesyControlV1.recentMessages : [])
      .map((r) => ({ text: normA(r?.text ?? r?.message_text ?? ''), at: Date.parse(String(r?.created_at || '')) || 0 }));
    const need = pendingAsksV1(convA, outA, raw.some((m) => m && typeof m === 'object' && m.mediaUrl), normA, shortInstallmentV1,
      rowsA.filter((r) => Date.now() - r.at <= 30 * 60 * 1000).slice(-8).map((r) => r.text));
    if (!need) return plainV1();
    const textsA = [normA(convA), ...rowsA.filter((r) => Date.now() - r.at <= 3 * 3600 * 1000).reverse().map((r) => r.text)];
    const get = (url) => helpers.httpRequest({ method: 'GET', url, json: true, timeout: 6000, headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' } });
    return complementV1({ need, texts: textsA, get, norm: normA, lastPhoneName: lastPhoneNameV1 })
      .then((extra) => courtesyV1(finalizeItems([...raw, ...extra])), () => plainV1());
  } catch (_) { return plainV1(); }
};
`;
const ANCHOR = 'if (Array.isArray($json.messages)) {\n';
const OLD_A = '  return courtesyV1(finalizeItems(messages));';
const OLD_B = 'return courtesyV1(finalizeItems([...parts, ...suffix]));';

function once(text, search, replacement, label) {
  const count = text.split(search).length - 1;
  if (count !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${count}x`);
  return text.replace(search, () => replacement);
}
function patchCode(code) {
  if (code.includes(MARK)) return code;
  let next = once(code, OLD_A, '  return deliverV1(messages);', 'saída messages');
  next = once(next, OLD_B, 'return deliverV1([...parts, ...suffix]);', 'saída texto');
  return once(next, ANCHOR, HELPERS + ANCHOR, 'âncora');
}
function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === SPLIT);
  if (!node) throw new Error(`${MARK}: nó ${SPLIT} não encontrado`);
  node.parameters.jsCode = patchCode(node.parameters.jsCode);
  new Function('$input', '$', '$json', node.parameters.jsCode); // sintaxe
  return next;
}
module.exports = { MARK, NODES, SPLIT, patchWorkflow, patchCode, pendingAsksV1, complementV1 };
