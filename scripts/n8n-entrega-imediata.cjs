'use strict';
// entrega-imediata-v1 (26/12/2026, dono: "faça as correções"). Conversa real: execuções 83841 e 83843.
// 1. "Jardim Petrópolis?" é o bairro, não uma pergunta (o classificador já dizia que era o campo).
// 2. O robô sabe que a entrega de smartphone em Petrolina e Juazeiro é grátis e imediata; fora do horário, sai quando a loja abrir.
// 3. A promessa de "confirmar com a equipe" avisa o dono (API: services/botMonitorApi.cjs, promessa-equipe-v1).
// 4. "Quais são as opções de entrega?" responde as duas: entrega ou retirada na loja.
// 5. Bairro sem aparelho escolhido → confirma a entrega e pergunta qual modelo a pessoa procura.
// Nós compartilhados: vale para WhatsApp, Messenger e Instagram.
const MARK = 'entrega-imediata-v1';
const POS = 'Vendas - Verificar Pos Lista';
const POLITICA = 'Entrega - Politica';
const GERAL = 'Agente Geral - Atendimento';
const NODES = [POS, POLITICA, GERAL];

// Horário cadastrado da loja (Recife) → { status, texto } para completar "a entrega é grátis e ...".
const entregaQuando = function entregaQuandoV1(businessHours, date) {
  let hours = businessHours;
  if (typeof hours === 'string') { try { hours = JSON.parse(hours); } catch { hours = null; } }
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const pt = { sunday: 'domingo', monday: 'segunda', tuesday: 'terça', wednesday: 'quarta', thursday: 'quinta', friday: 'sexta', saturday: 'sábado' };
  const valid = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
  const min = (v) => { const [h, m] = String(v).split(':').map(Number); return h * 60 + m; };
  const isOpen = (d) => d?.isOpen === true && valid(d.openTime) && valid(d.closeTime);
  if (!hours || typeof hours !== 'object' || !days.some((d) => isOpen(hours[d]))) return { status: 'desconhecido', abre: '', texto: 'imediata no horário da loja' };
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Recife', weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date || new Date()).map((p) => [p.type, p.value]));
  const key = String(parts.weekday).toLowerCase();
  const today = hours[key];
  const now = Number(parts.hour) * 60 + Number(parts.minute);
  let abre = '';
  if (isOpen(today) && now < min(today.openTime)) abre = 'hoje às ' + today.openTime;
  else if (isOpen(today) && now < min(today.closeTime)) {
    const lunch = today.hasLunchBreak === true && valid(today.lunchStart) && valid(today.lunchEnd) && now >= min(today.lunchStart) && now < min(today.lunchEnd);
    if (!lunch) return { status: 'aberta', abre: '', texto: 'imediata' };
    return { status: 'almoco', abre: 'hoje às ' + today.lunchEnd, texto: 'sai assim que a loja reabrir, hoje às ' + today.lunchEnd };
  } else {
    for (let i = 1; i <= 7 && !abre; i += 1) {
      const next = days[(days.indexOf(key) + i) % 7];
      if (isOpen(hours[next])) abre = (i === 1 ? 'amanhã (' + pt[next] + ')' : pt[next]) + ' às ' + hours[next].openTime;
    }
  }
  return { status: 'fechada', abre, texto: 'sai assim que a loja abrir, ' + abre };
};

// "Jardim Petrópolis?\nJardim Petrópolis" → "Jardim Petrópolis".
const bairroInformado = function bairroInformadoV1(text) {
  const plain = (v) => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const seen = new Set();
  return String(text || '').split(/\n+/)
    .map((l) => l.replace(/[?？!.,;\s]+$/g, '').replace(/\s+/g, ' ').trim()
      .replace(/^(?:(?:é|eh|e|fica|moro|seria|aqui)\s+)*(?:(?:no|na|em|para o|para a|pro|pra)\s+)?(?:bairro\s+(?:é\s+|do\s+|da\s+)?)?/i, ''))
    .filter((l) => l && !seen.has(plain(l)) && seen.add(plain(l)))
    .map((l) => (l === l.toLowerCase() ? l.replace(/(^|\s)(\S)(\S*)/g, (m, s, a, b) => (/^(?:de|da|do|das|dos|e)$/.test(a + b) && s ? m : s + a.toUpperCase() + b)) : l))
    .join(', ').slice(0, 80);
};
// Cidade fora da entrega própria citada no lugar do bairro: não promete nada, a IA trata.
const OUTRA_CIDADE = '\\b(?:itaberaba|casa nova|sobradinho|curaca|remanso|sento se|senhor do bonfim|bonfim|jaguarari|uaua|campo formoso|jacobina|irece|paulo afonso|feira de santana|salvador|lagoa grande|santa maria da boa vista|oroco|cabrobo|dormentes|afranio|santa filomena|ouricuri|araripina|trindade|salgueiro|parnamirim|floresta|petrolandia|serra talhada|arcoverde|garanhuns|caruaru|recife|outra cidade)\\b';

const trocasPos = [
  ["const collectionNameControlV2 = activeState?.step === 'awaiting_customer_full_name'\n",
    `// ${MARK}: "Jardim Petrópolis?" é o bairro com dúvida na escrita, não uma pergunta.
const neighborhoodWithMarkV1 = activeState?.step === 'awaiting_delivery_neighborhood' && collectionTrustedAddressV2 && normalized.split(' ').length <= 12
  && !/\\b(?:que|qual|quais|quando|quanto|quantos|quanta|como|onde|porque|horas?|prazo|demora|chega|entreg\\w*|frete|taxa|cobra\\w*|gratis|hoje|hj|agora|amanha|voces?|vcs?|faz|fazem|atende\\w*|loja)\\b/.test(normalized);
const entregaQuandoV1 = ${entregaQuando.toString()};
const bairroInformadoV1 = ${bairroInformado.toString()};
const outraCidadeV1 = new RegExp(${JSON.stringify(OUTRA_CIDADE)}).test(normalized);
const guiaEntregaV1 = async () => 'Fato da loja: em Petrolina-PE e Juazeiro-BA a entrega de smartphone e gratis e ' + entregaQuandoV1((await getCompanySettings()).business_hours).texto
  + '. Diga isso se a conversa for sobre entrega ou prazo, e nunca diga que vai confirmar o prazo com a equipe. Para outra cidade, nao prometa entrega, frete nem prazo. ';
const collectionNameControlV2 = activeState?.step === 'awaiting_customer_full_name'
`],
  ['(collectionNameControlV2 || collectionQuestionV1 || (', '(collectionNameControlV2 || (collectionQuestionV1 && !neighborhoodWithMarkV1) || ('],
  ["+ '. Nao invente horario de entrega: consulte o cadastro da loja e solicite confirmacao da equipe para prazo especifico. '\n", "+ '. ' + await guiaEntregaV1()\n"],
  ["  activeState.step = metaSalesV1 ? 'awaiting_delivery_address_text' : 'awaiting_delivery_location';\n  activeState.orderDraft = { ...(activeState.orderDraft || {}), fulfillment: 'delivery', deliveryNeighborhood: text };\n",
    `  activeState.step = metaSalesV1 ? 'awaiting_delivery_address_text' : 'awaiting_delivery_location';
  activeState.orderDraft = { ...(activeState.orderDraft || {}), fulfillment: 'delivery', deliveryNeighborhood: bairroInformadoV1(text) || text };
`],
  ["if (!activeState || !Array.isArray(activeState.options) || activeState.options.length === 0) {\n  if (wantsPhoto || wantsPhotoFromAI) {\n",
    `// ${MARK}: sem aparelho escolhido, confirma a entrega e pergunta o modelo (localização e endereço só depois da escolha).
// Fica antes da saída "sem lista": quem pergunta da entrega sem ter visto lista nenhuma também é atendido aqui.
if (activeState?.step === 'awaiting_delivery_neighborhood' && collectionTrustedAddressV2 && !collectionHasLocationV1 && !wantsPhoto && !wantsPhotoFromAI
  && !activeState.orderDraft?.productId && !activeState.selectedOptionNumber) {
  const bairroV1 = bairroInformadoV1(text) || text;
  if (outraCidadeV1) {
    return [{ json: { ...source, output: '', salesPostListHandled: false, salesPostListStep: activeState.step, orderDraft: activeState.orderDraft, collectionInterruption: 'question',
      aiResponseGuidance: 'O cliente informou um lugar fora de Petrolina-PE e Juazeiro-BA. ' + await guiaEntregaV1() + 'Diga que a entrega gratis e so nessas duas cidades e pergunte qual aparelho ele procura.' } }];
  }
  const localV1 = contactDeliveryAssumptionV401(remoteJid);
  const cidadeV1 = /\\bjuazeiro\\b/.test(normalized) ? 'Juazeiro-BA' : /\\bpetrolina\\b/.test(normalized) ? 'Petrolina-PE' : localV1.label;
  const soCidadeV1 = /^(?:(?:em|moro|eu|aqui|de)\\s+)*(?:petrolina|juazeiro)(?:\\s+(?:pe|ba|pernambuco|bahia))?$/.test(normalized);
  const ondeV1 = soCidadeV1 || !cidadeV1 ? (cidadeV1 || bairroV1) : bairroV1.replace(/[,\\s-]*(?:em\\s+)?(?:petrolina|juazeiro)(?:[\\s,/-]*(?:pe|ba))?$/i, '') + ', em ' + cidadeV1;
  const quandoV1 = entregaQuandoV1((await getCompanySettings()).business_hours);
  const temListaV1 = Array.isArray(activeState.options) && activeState.options.length > 0;
  const rascunhoV1 = { ...(activeState.orderDraft || {}), fulfillment: 'delivery', deliveryNeighborhood: bairroV1 };
  if (temListaV1) {
    activeState.step = 'awaiting_product_choice';
    activeState.orderDraft = rascunhoV1;
    activeState.updatedAt = new Date(now).toISOString();
  } else delete staticData.salesPostList[remoteJid];
  return [{ json: { ...source, salesPostListHandled: true, salesPostListStep: temListaV1 ? activeState.step : '', orderDraft: rascunhoV1,
    output: withGreeting('Para ' + ondeV1 + ', a entrega de smartphone é grátis e ' + quandoV1.texto + '. 🛵' + lineBreak + lineBreak
      + (temListaV1 ? 'Qual modelo da lista você quer? 😊' : 'Qual aparelho você procura? 😊')) } }];
}
if (!activeState || !Array.isArray(activeState.options) || activeState.options.length === 0) {
  if (wantsPhoto || wantsPhotoFromAI) {
`],
];
const trocasPolitica = [
  ["const output = assumption.label\n  ? ['Para smartphones, a entrega é gratuita em toda Petrolina-PE e Juazeiro-BA. 🛵', 'Pelo seu DDD '",
    `// ${MARK}: as duas opções, com o prazo de agora pelo horário cadastrado da loja.
const entregaQuandoV1 = ${entregaQuando.toString()};
const configV1 = Array.isArray(source.salesCompanySettingsPayloadV1) ? source.salesCompanySettingsPayloadV1[0] : (source.salesCompanySettingsPayloadV1?.rows?.[0] || source.salesCompanySettingsPayloadV1);
const quandoV1 = entregaQuandoV1(configV1?.business_hours);
const opcoesV1 = ['Você pode receber em casa ou retirar na loja. 😊', '', '🛵 *Entrega:* grátis para smartphones em toda Petrolina-PE e Juazeiro-BA. '
  + (quandoV1.status === 'aberta' ? 'É imediata.' : quandoV1.status === 'desconhecido' ? 'É imediata no horário da loja.' : quandoV1.texto.charAt(0).toUpperCase() + quandoV1.texto.slice(1) + '.'),
  '🏪 *Retirada:* na loja, no horário de atendimento.', ''];
const output = assumption.label
  ? [...opcoesV1, 'Pelo seu DDD '`],
  [": ['Para smartphones, a entrega é gratuita em Petrolina-PE e Juazeiro-BA. 🛵', 'Me envie", ": [...opcoesV1, 'Me envie"],
  ["? ['Vamos chamar um motoboy para fazer a sua entrega e já já te confirmo, tá bom? 😊🛵',",
    "? [['fechada', 'almoco'].includes(quandoV1.status) ? 'Vamos chamar um motoboy assim que a loja abrir, ' + quandoV1.abre + '. 😊🛵' : 'Vamos chamar um motoboy para fazer a sua entrega e já já te confirmo, tá bom? 😊🛵',"],
];
const REGRA_GERAL = `

REGRA DE ENTREGA (${MARK}):
- Em Petrolina-PE e Juazeiro-BA a entrega de smartphone é grátis e imediata, no horário da loja. Fora do horário, sai assim que a loja abrir.
- Se perguntarem de entrega ou prazo nessas cidades, responda isso na hora. Nunca diga que vai confirmar ou consultar o prazo com a equipe.
- O cliente também pode retirar na loja.
- Para outra cidade, ou produto que não é smartphone, não prometa frete nem prazo.`;

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const achar = (nome) => { const n = next.nodes.filter((x) => x.name === nome); if (n.length !== 1) throw Error(`${MARK}: nó ${nome} (${n.length})`); return n[0].parameters; };
  for (const [nome, trocas] of [[POS, trocasPos], [POLITICA, trocasPolitica]]) {
    const p = achar(nome);
    if (p.jsCode.includes(MARK)) continue;
    for (const [de, para] of trocas) {
      const n = p.jsCode.split(de).length - 1;
      if (n !== 1) throw Error(`${MARK}: âncora (${n}) em ${nome}: ${de.slice(0, 70)}`);
      p.jsCode = p.jsCode.replace(de, () => para);
    }
  }
  const geral = achar(GERAL).options;
  if (typeof geral?.systemMessage !== 'string') throw Error(`${MARK}: instrução do ${GERAL}`);
  if (!geral.systemMessage.includes(MARK)) geral.systemMessage = geral.systemMessage.trimEnd() + REGRA_GERAL;
  return next;
}
module.exports = { patchWorkflow, NODES, MARK, entregaQuando, bairroInformado };
