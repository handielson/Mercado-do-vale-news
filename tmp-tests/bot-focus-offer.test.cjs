// bot-focus-offer-v1 (07/12/2026): oferta de UM aparelho por fora do fluxo do robô → aparelho em foco no estado do robô
// (n8n_bot_client_controls.conversation_state.salesPostList). Sem dado pessoal: telefones e catálogo de teste.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { detectOfferText, buildFocusState, createBotFocusOffer } = require('../services/botFocusOffer.cjs');
const { createBotMonitorApi } = require('../services/botMonitorApi.cjs');
const { patch, FOCO_MARK } = require('../scripts/deploy-bot-monitor.cjs');

const row = (id, name, sku, color, ram, storage, price, stock, extra = {}) => ({ id, name, sku, slug: sku.toLowerCase(), price_retail: price, price_promo: null,
  promo_start: null, promo_end: null, stock_quantity: stock, category_id: 'cat-cel', specs: JSON.stringify({ color, ram, storage }), images: JSON.stringify(['https://img/' + sku + '.jpg']), ...extra });
const CATALOGO = [
  row('p1', 'Poco X8 Pro 5G', 'PX8P8256P', 'Preto', '8GB', '256GB', '266000.00', 1),
  row('p2', 'Poco X8 Pro 5G', 'PX85G8256A', 'Amarelo', '8GB', '256GB', '266000.00', 1),
  row('p3', 'Poco X8 Pro 5G', 'PX85G12512P', 'Preto', '12GB', '512GB', '286000.00', 0),
  row('p4', 'Poco X8 5G', 'PX85G8256P', 'Preto', '8GB', '256GB', '220000.00', 2),
  row('r1', 'Redmi 15', 'R158256P', 'Preto', '8GB', '256GB', '134900.00', 2),
  row('r2', 'Redmi 15', 'R158256R', 'Roxo', '8GB', '256GB', '134900.00', 1),
  row('r3', 'Redmi 15', 'R158256R', 'Roxo', '8GB', '256GB', '134900.00', 1, { id: 'r3' }),
  row('r4', 'Redmi 15', 'R158256T', 'Titânio', '8GB', '256GB', '134900.00', 1),
  row('r5', 'Redmi 15', 'R156128P', 'Preto', '6GB', '128GB', '99900.00', 0),
  row('u1', 'Redmi 15', 'R158256U', 'Preto', '8GB', '256GB', '90000.00', 1, { condition: 'used' }),
];
const TAXAS = [{ method: 'credit', channel: 'presencial', installments: 12, applied_fee_pct: 11.9, operator_fee_pct: 3 }];

// banco de teste: products (só novos, ativos, sem pai), payment_fees e n8n_bot_client_controls com revisão
function fakePool(controls = {}) {
  const writes = [];
  const products = (sql, params) => {
    let list = CATALOGO.filter((r) => !r.condition || r.condition === 'new');
    if (/AND id = \?/.test(sql)) list = list.filter((r) => r.id === params[0]);
    if (/AND sku = \?/.test(sql)) list = list.filter((r) => r.sku === params[0]);
    if (/AND name = \?/.test(sql)) list = list.filter((r) => r.name.toLowerCase() === String(params[0]).toLowerCase());
    if (/stock_quantity > 0/.test(sql)) list = list.filter((r) => Number(r.stock_quantity) > 0);
    return [list.map((r) => ({ ...r }))];
  };
  const query = async (sql, params = []) => {
    if (/FROM products/.test(sql)) return products(sql, params);
    if (/FROM payment_fees/.test(sql)) return [TAXAS];
    if (/SELECT conversation_state, conversation_state_revision FROM n8n_bot_client_controls/.test(sql)) {
      const c = controls[params[0]]; return [c ? [{ ...c }] : []];
    }
    if (/^UPDATE n8n_bot_client_controls SET conversation_state/.test(sql.trim())) {
      controls[params[2]] = { ...controls[params[2]], conversation_state: params[0], conversation_state_revision: params[1] }; writes.push(['update', params[2]]); return [{}];
    }
    if (/INSERT INTO n8n_bot_client_controls \(id, remote_jid, phone, conversation_state/.test(sql)) {
      controls[params[1]] = { conversation_state: params[3], conversation_state_revision: params[4], phone: params[2] }; writes.push(['insert', params[1]]); return [{}];
    }
    if (/^SELECT phone FROM n8n_bot_messages/.test(sql.trim())) return [[{ phone: '5500000000099' }]];
    if (/INSERT INTO n8n_bot_messages/.test(sql)) return [{}];
    if (/agent_monitor_settings/.test(sql)) return [[]]; // trava de emergência (destravada)
    throw new Error('SQL inesperado: ' + sql.slice(0, 80));
  };
  const conn = { query, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {} };
  return { query, getConnection: async () => conn, controls, writes };
}
const quiet = { info: () => {} };
const JID = '5500000000021@s.whatsapp.net';
const stateOf = (pool, jid = JID) => JSON.parse(pool.controls[jid].conversation_state);

const CARD_A = 'Sobre o mais completo que você perguntou 😊\n\nO mais completo que temos hoje é o Poco X8 Pro 5G 👇\n📱 Poco X8 Pro 5G — 8GB/256GB\n🎨 Cores: Preto ou Amarelo\n💰 R$ 2.660,00 à vista no PIX\n💳 12x de R$ 248,05';
const CARD_B = '📱 *Redmi 15*\n💰 R$ 1.349,00 à vista no PIX\n💳 Cartão: 12x de R$ 125,79 (R$ 1.509,53)\n🎨 Cores: Preto, Roxo, Titânio\n\n💾 Memória: 8GB RAM + 256GB\n📸 Câmera: 50MP · Selfie 8MP';
const OFERTA_VERA = 'Oi! 😊\n\nO Redmi Note 14 Pro está esgotado.\n\nTemos uma opção de 256 GB na faixa de preço que você buscava:\n📱 Redmi 15 — 8 GB de RAM / 256 GB\n💰 R$ 1.349,00 à vista\n💳 12x de R$ 125,79 no cartão\n\nQuer que eu te conte mais sobre ele?';

test('detecção: card "📱 modelo — RAM/ROM", card "📱 *modelo*" + memória, oferta com pergunta; aguardando pela pergunta', () => {
  assert.deepEqual(detectOfferText(CARD_A), { modelo: 'Poco X8 Pro 5G', ram: 8, rom: 256, tipo: 'card', aguardando: null });
  assert.deepEqual(detectOfferText(CARD_B), { modelo: 'Redmi 15', ram: 8, rom: 256, tipo: 'card', aguardando: null });
  assert.deepEqual(detectOfferText(OFERTA_VERA), { modelo: 'Redmi 15', ram: 8, rom: 256, tipo: 'oferta', aguardando: null });
  assert.deepEqual(detectOfferText('Temos o Poco X8 Pro 5G 8GB/256GB nas cores Preto ou Amarelo. Qual cor você prefere?'), { modelo: null, ram: 8, rom: 256, tipo: 'oferta', aguardando: 'cor' });
  assert.deepEqual(detectOfferText('Temos o Redmi 15 8/256 por R$ 1.349. Posso separar o seu?'), { modelo: null, ram: 8, rom: 256, tipo: 'oferta', aguardando: 'confirmacao' });
});

test('detecção: lista, duas memórias, dois modelos no card, data e texto sem aparelho não são oferta de um aparelho', () => {
  for (const t of ['15. Poco X8 Pro 5G\n📱 8GB/256GB\n💰 R$ 2.660,00', '1. Redmi 15 8GB/256GB\n2. Poco X8 8GB/256GB\nQual prefere?',
    'Temos o Redmi 15 em 6GB/128GB e 8GB/256GB, qual prefere?', '📱 Redmi 15 — 8GB/256GB\n📱 Poco X8 5G — 8GB/256GB',
    'Chega dia 07/12, quer?', 'Gostou? 😊\nMe diz a cor que você prefere e eu separo o seu.', 'Temos o Redmi 15 8GB/256GB.', '']) {
    assert.equal(detectOfferText(t), null, t);
  }
});

test('estado: 1 opção (cores em estoque, preço, 12x e ids), TTL de 24 h, marcador externalFocusV1; confirmação com 1 cor já monta o pedido', () => {
  const now = Date.parse('2026-12-07T18:30:00Z');
  const s = buildFocusState(CATALOGO.filter((r) => r.name === 'Redmi 15' && /8GB/.test(r.specs) && !r.condition), { tipo: 'card', aguardando: 'cor', taxas: TAXAS, now });
  assert.equal(s.flow, 'sales_post_list');
  assert.equal(s.step, 'awaiting_product_choice');
  assert.equal(s.expiresAt, now + 86400000);
  assert.equal(s.options.length, 1);
  const o = s.options[0];
  assert.equal(o.name, 'Redmi 15');
  assert.equal(o.memory, '8GB/256GB');
  assert.equal(o.priceCents, 134900);
  assert.equal(o.price.replace(/ /g, ' '), 'R$ 1.349,00');
  assert.deepEqual(o.colors.map((c) => [c.color, c.stock]), [['Preto', 2], ['Roxo', 2], ['Titânio', 1]], 'SKU repetido soma o estoque da cor');
  assert.equal(o.card.installment.replace(/ /g, ' '), 'R$ 125,79');
  assert.deepEqual(o.memoryOptions[0].colors, ['Preto', 'Roxo', 'Titânio']);
  assert.deepEqual(s.externalFocusV1, { origem: 'agente', tipo: 'card', aguardando: 'cor', sku: 'R158256P', productId: 'r1', at: new Date(now).toISOString() });
  const one = buildFocusState(CATALOGO.filter((r) => r.sku === 'PX8P8256P'), { aguardando: 'confirmacao', taxas: TAXAS, now });
  assert.equal(one.step, 'awaiting_purchase_confirmation');
  assert.deepEqual([one.selectedColor, one.orderDraft.color, one.orderDraft.quantity, one.orderDraft.productId], ['Preto', 'Preto', 1, 'p1']);
  const many = buildFocusState(CATALOGO.filter((r) => /^p[12]$/.test(r.id)), { aguardando: 'confirmacao', taxas: TAXAS, now });
  assert.equal(many.step, 'awaiting_product_choice', '2+ cores: a cor ainda falta');
  assert.equal(many.externalFocusV1.aguardando, 'cor');
  assert.equal(buildFocusState(CATALOGO.filter((r) => r.id === 'p3'), {}), null, 'sem estoque não grava');
});

test('foco explícito (sku ou productId) grava no estado do robô: revisão +1, guarda o PayJoy, tira a dúvida de modelo pendente', async () => {
  const pool = fakePool({ [JID]: { conversation_state: JSON.stringify({ salesPostList: { flow: 'sales_post_list', options: [{}, {}] },
    pendingDeviceClarification: { a: 1 }, payjoyByJid: { status: 'x' } }), conversation_state_revision: 13 } });
  const foco = createBotFocusOffer({ pool, logger: quiet });
  const r = await foco.registrar({ remoteJid: JID, foco: { sku: 'R158256R', tipo: 'oferta', aguardando: 'cor' } });
  assert.deepEqual(r, { gravado: true, sku: 'R158256R', aguardando: 'cor', revisao: 14 });
  const st = stateOf(pool);
  assert.equal(st.salesPostList.options.length, 1);
  assert.equal(st.salesPostList.options[0].name, 'Redmi 15');
  assert.deepEqual(st.salesPostList.options[0].colors.map((c) => c.color), ['Preto', 'Roxo', 'Titânio']);
  assert.equal(st.salesPostList.externalFocusV1.sku, 'R158256R', 'o SKU indicado fica no marcador');
  assert.deepEqual(st.payjoyByJid, { status: 'x' });
  assert.equal(st.pendingDeviceClarification, undefined);
  assert.equal((await foco.registrar({ remoteJid: JID, foco: { productId: 'p1', tipo: 'card' } })).sku, 'PX8P8256P');
  assert.equal(stateOf(pool).salesPostList.options[0].name, 'Poco X8 Pro 5G');
  assert.deepEqual(await foco.registrar({ remoteJid: JID, foco: { sku: 'NAOEXISTE' } }), { gravado: false, motivo: 'produto não encontrado no catálogo' });
  assert.deepEqual(await foco.registrar({ remoteJid: JID, foco: {} }), { gravado: false, motivo: 'foco sem sku nem productId' });
  assert.deepEqual(await foco.registrar({ remoteJid: 'g@g.us', foco: { sku: 'R158256R' } }), { gravado: false, motivo: 'conversa inválida' });
  const nova = fakePool();
  await createBotFocusOffer({ pool: nova, logger: quiet }).registrar({ remoteJid: JID, foco: { sku: 'PX8P8256P' } });
  assert.deepEqual(nova.writes, [['insert', JID]], 'conversa sem controle ganha a linha com revisão 1');
  assert.equal(nova.controls[JID].conversation_state_revision, 1);
});

test('sem foco: card e oferta detectados pelo catálogo; na dúvida não grava', async () => {
  const pool = fakePool();
  const foco = createBotFocusOffer({ pool, logger: quiet });
  assert.deepEqual(await foco.registrar({ remoteJid: JID, text: CARD_A }), { gravado: true, sku: 'PX8P8256P', aguardando: 'cor', revisao: 1 });
  assert.deepEqual(await foco.registrar({ remoteJid: JID, text: CARD_B }), { gravado: true, sku: 'R158256P', aguardando: 'cor', revisao: 2 });
  assert.deepEqual(await foco.registrar({ remoteJid: JID, text: OFERTA_VERA }), { gravado: true, sku: 'R158256P', aguardando: null, revisao: 3 });
  assert.equal(stateOf(pool).salesPostList.externalFocusV1.tipo, 'oferta');
  // nome + memória + pergunta: o nome mais longo vence ("Poco X8 Pro 5G" não vira "Poco X8 5G")
  assert.equal((await foco.registrar({ remoteJid: JID, text: 'Temos o Poco X8 Pro 5G 8GB/256GB. Qual cor você prefere?' })).sku, 'PX8P8256P');
  const antes = pool.writes.length;
  for (const t of ['Temos o Poco X8 5G e o Redmi 15, os dois com 8GB/256GB. Qual prefere?', 'Temos um Xiaomi 8GB/256GB ótimo, quer?',
    '📱 Galaxy S99 — 8GB/256GB', 'Oi! Tudo bem?']) {
    assert.equal((await foco.registrar({ remoteJid: JID, text: t })).gravado, false, t);
  }
  assert.equal(pool.writes.length, antes, 'nada gravado na dúvida');
});

test('/agent/monitor/send: manda, registra e grava o foco do painel; erro no foco não derruba o envio', async () => {
  const pool = fakePool();
  const envios = [];
  const fetchImpl = async (url, opt) => { envios.push(JSON.parse(opt.body)); return { ok: true, json: async () => ({ key: { id: 'W1' } }) }; };
  const api = createBotMonitorApi({ pool, key: 'm'.repeat(40), fetchImpl, evolution: { url: 'https://e', key: 'k', instance: 'bot' } });
  const r = await api.sendToCustomer({ remote_jid: JID, text: 'Temos o Redmi 15 pra você 😊 Quer que eu separe?', foco: { sku: 'R158256T', tipo: 'oferta', aguardando: 'confirmacao' } });
  assert.deepEqual(r, { ok: true, foco: { gravado: true, sku: 'R158256T', aguardando: 'cor', revisao: 1 } }, 'Redmi 15 tem 3 cores: a cor ainda falta');
  assert.equal(envios.length, 1);
  const semFoco = await api.sendToCustomer({ remote_jid: JID, text: CARD_A });
  assert.equal(semFoco.foco.sku, 'PX8P8256P');
  const quebrado = createBotMonitorApi({ pool, key: 'm'.repeat(40), fetchImpl, evolution: { url: 'https://e', key: 'k', instance: 'bot' },
    focusOffer: { registrar: async () => { throw new Error('banco fora'); } } });
  assert.deepEqual(await quebrado.sendToCustomer({ remote_jid: JID, text: CARD_A }), { ok: true, foco: { gravado: false, motivo: 'falha ao gravar o foco' } });
});

test('/n8n-bot/messages/log e mensagem manual da equipe: foco explícito ou agente/equipe; saída do robô e mídia sem texto não', async () => {
  const pool = fakePool();
  const foco = createBotFocusOffer({ pool, logger: quiet });
  assert.equal((await foco.fromLog({ direction: 'outbound', remoteJid: JID, message: 'Poco X8 Pro 5G · Preto', sourceNode: 'agente-servidor-aprovado',
    foco: { sku: 'PX8P8256P', tipo: 'card', aguardando: 'cor' } })).gravado, true);
  assert.equal((await foco.fromLog({ direction: 'outbound', remoteJid: JID, message: CARD_A, sourceNode: 'Controle Bot - Registrar Saida' })).motivo, 'origem do robô');
  assert.equal((await foco.fromLog({ direction: 'inbound', remoteJid: JID, message: CARD_A, sourceNode: 'agente-servidor-aprovado' })).motivo, 'direcao');
  assert.equal((await foco.fromLog({ direction: 'outbound', remoteJid: JID, message: CARD_B, sourceNode: 'agente-servidor-aprovado' })).sku, 'R158256P');
  assert.equal((await foco.fromManual({ remoteJid: JID, message: 'Temos o Redmi 15 8/256 por R$ 1.349. Posso separar o seu?', handoffBy: 'whatsapp-manual' })).sku, 'R158256P');
  assert.equal((await foco.fromManual({ remoteJid: JID, message: '[Imagem enviada pelo atendente]', handoffBy: 'whatsapp-manual' })).gravado, false);
  assert.equal((await foco.fromManual({ remoteJid: JID, message: CARD_A, handoffBy: 'painel' })).gravado, false);
});

test('deploy: ganchos do foco em /n8n-bot/messages/log e na mensagem manual, uma vez, no repositório e sobre o servidor', () => {
  for (const f of ['vps_server.js', 'vps_server.cjs']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.equal(patch(src), src, f + ' já tem o gancho (idempotente)');
    assert.equal(src.split(FOCO_MARK).length - 1, 2, f);
    const log = src.indexOf("botMonitorApiVps.focoFromLog(req.body || {})");
    assert.ok(log > src.indexOf("fastify.post('/n8n-bot/messages/log'") && log > src.indexOf('const loggedMessage = await insertN8nBotMessage'), f + ': depois do registro');
    const manual = src.indexOf('botMonitorApiVps.focoFromManual({ remoteJid: identity.remoteJid, message, handoffBy })');
    assert.ok(manual > src.indexOf("fastify.post('/n8n-bot/client-control/handoff'") && manual > src.indexOf('bot-monitor-commands-v2'), f + ': depois do comando dos agentes');
  }
});
