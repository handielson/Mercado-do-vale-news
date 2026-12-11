// telegram-agentes-v1: avisos dos agentes no Telegram com botões (dono: "para parar de ter que escrever").
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTelegramAgentes, registerTelegramAgentes, paraTelegram, botoesDe, opcoesDe, propostasDe } = require('../services/telegramAgentes.cjs');

const TOKEN = '123456789:AAEhBP0av28zW9-ABCDEFGHIJKLMNOPQRSTU';
function poolFalso() {
  const st = { cfg: null, chats: new Map(), msgs: [] };
  return { st, async query(sql, p = []) {
    if (/^CREATE TABLE/.test(sql)) return [{}];
    if (/^SELECT token, bot, segredo, codigo/.test(sql)) return [st.cfg ? [{ ...st.cfg, expira: st.cfg.expira }] : []];
    if (/^INSERT INTO telegram_agentes_config/.test(sql)) { st.cfg = { ...(st.cfg || {}), token: p[0], bot: p[1], segredo: p[2] }; return [{}]; }
    if (/SET codigo = \?, codigo_expira/.test(sql)) { st.cfg.codigo = p[0]; st.cfg.expira = Math.floor(Date.now() / 1000) + 600; return [{}]; }
    if (/SET codigo = NULL/.test(sql)) { st.cfg.codigo = null; return [{}]; }
    if (/^SELECT chat_id, nome FROM telegram_agentes_chats/.test(sql)) return [[...st.chats.values()].filter((c) => c.ativo)];
    if (/^SELECT 1 FROM telegram_agentes_chats/.test(sql)) return [st.chats.get(String(p[0]))?.ativo ? [{ 1: 1 }] : []];
    if (/^INSERT INTO telegram_agentes_chats/.test(sql)) { st.chats.set(String(p[0]), { chat_id: p[0], nome: p[1], ativo: 1 }); return [{}]; }
    if (/SET ativo = 0/.test(sql)) { const c = st.chats.get(String(p[0])); if (c) c.ativo = 0; return [{}]; }
    if (/^INSERT INTO telegram_agentes_msgs/.test(sql)) { st.msgs.push({ id: st.msgs.length + 1, chat_id: p[0], message_id: p[1], nums: p[2], html: p[3], estado: p[4] || 'aberta' }); return [{}]; }
    if (/^SELECT id, html FROM telegram_agentes_msgs/.test(sql)) return [st.msgs.filter((m) => String(m.chat_id) === String(p[0]) && m.message_id === p[1])];
    if (/^SELECT id, chat_id, message_id, nums, html FROM telegram_agentes_msgs/.test(sql)) return [st.msgs.filter((m) => ['aberta', 'fila'].includes(m.estado))];
    if (/SET estado = 'fila'/.test(sql)) { st.msgs.find((m) => m.id === p[0]).estado = 'fila'; return [{}]; }
    if (/^SELECT id, chat_id, message_id FROM telegram_agentes_msgs WHERE estado = 'status'/.test(sql)) return [st.msgs.filter((m) => m.estado === 'status')];
    if (/^SELECT html FROM telegram_agentes_msgs WHERE chat_id = \? AND nums = \?/.test(sql)) return [st.msgs.filter((m) => String(m.chat_id) === String(p[0]) && String(m.nums) === String(p[1]) && !/Resposta do comando/.test(m.html)).sort((a, b) => b.html.length - a.html.length).slice(0, 1)];
    if (/^SELECT id, nums, html(, message_id)? FROM telegram_agentes_msgs WHERE chat_id/.test(sql)) return [st.msgs.filter((m) => String(m.chat_id) === String(p[0]) && ['aberta', 'fila'].includes(m.estado))];
    if (/^SELECT MAX\(message_id\)/.test(sql)) { const l = st.msgs.filter((m) => String(m.chat_id) === String(p[0]) && m.estado === 'limpeza'); return [[{ m: l.length ? Math.max(...l.map((m) => m.message_id)) : null }]]; }
    if (/SET estado = 'apagada' WHERE chat_id/.test(sql)) { for (const m of st.msgs) if (String(m.chat_id) === String(p[0]) && !['apagada', 'decidida', 'limpeza', 'fixada'].includes(m.estado) && !(p[1] || []).includes(m.message_id)) m.estado = 'apagada'; return [{}]; }
    if (/^SELECT message_id FROM telegram_agentes_msgs WHERE chat_id = \? AND nums = \?/.test(sql)) return [st.msgs.filter((m) => String(m.chat_id) === String(p[0]) && m.nums === p[1] && ['aberta', 'fila'].includes(m.estado)).reverse()];
    if (/^SELECT message_id FROM telegram_agentes_msgs WHERE chat_id = \? AND estado = 'fixada'/.test(sql)) return [st.msgs.filter((m) => String(m.chat_id) === String(p[0]) && m.estado === 'fixada')];
    if (/SET estado = 'apagada'/.test(sql)) { st.msgs.find((m) => m.id === p[0]).estado = 'apagada'; return [{}]; }
    if (/SET estado = 'decidida'/.test(sql)) { st.msgs.find((m) => m.id === p[0]).estado = 'decidida'; return [{}]; }
    throw new Error(`sql? ${sql.slice(0, 80)}`);
  } };
}
function tgFalso() {
  const chamadas = []; let mid = 100;
  const fetchImpl = async (url, op) => {
    const metodo = url.split('/').pop(); const corpo = JSON.parse(op.body || '{}');
    assert.ok(url.includes(`/bot${TOKEN}/`), 'usa o token salvo');
    chamadas.push({ metodo, corpo });
    const r = metodo === 'getMe' ? { username: 'MdvAgentesBot' } : metodo === 'sendMessage' ? { message_id: ++mid } : metodo === 'getWebhookInfo' ? { url: 'x' } : true;
    return { json: async () => ({ ok: true, result: r }) };
  };
  return { chamadas, fetchImpl };
}
async function montar() {
  const pool = poolFalso(); const tg = tgFalso(); const fila = [];
  const t = createTelegramAgentes({ pool, fetchImpl: tg.fetchImpl, logger: { warn() {}, error() {} }, enqueue: async (c, a) => fila.push({ ...c, origem: a.origem }), setorDe: async (jid) => ({ P: 'precisa', R: 'resultados', V: 'vendas' }[jid] || null) });
  await t.salvarToken({ token: TOKEN });
  const { link } = await t.parear();
  const codigo = link.split('start=')[1];
  const seg = pool.st.cfg.segredo;
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { chat: { id: 555 }, from: { first_name: 'Handielson' }, text: `/start ${codigo}` } });
  return { pool, tg, fila, t, seg };
}

test('texto do WhatsApp vira HTML do Telegram sem as instruções de responder no grupo', () => {
  const h = paraTelegram('🔔 *Alice* · Precisa de você\n<x>\n↩️ Responda esta mensagem com *aprovar* ou *recusar*\n🔢 Nº 1273');
  assert.match(h, /<b>Alice<\/b>/); assert.match(h, /&lt;x&gt;/); assert.doesNotMatch(h, /Responda/); assert.match(h, /Nº 1273/);
});

test('botões: 1 proposta = aprovar/recusar; atributo = opções; várias = só o painel', () => {
  const um = botoesDe('📥 #587 Descrição precisa de ajuda\nResponda com aprovar ou recusar');
  assert.deepEqual(um.inline_keyboard[0].map((b) => b.callback_data), ['a:587', 'r:587']);
  assert.deepEqual(um.inline_keyboard[1].map((b) => b.callback_data), ['n:587', 'j:587']);
  assert.equal(um.inline_keyboard[2][0].url, 'https://servidor.mercadodovale.com.br/agentes.html?p=587', 'abre já na proposta');
  const ops = 'Nova proposta #383\nComo usar\n1. Conecte o cabo\n2. Ligue\n\n🔢 Escolha o atributo que falta:\n\nTipo de conexão (pode escrever outro valor):\n1. Coaxial\n2. HDMI\n3. USB\n\nResponda com o número da opção ou aprovar';
  assert.deepEqual(opcoesDe(ops).map((o) => o.rotulo), ['Coaxial', 'HDMI', 'USB']);
  assert.equal(botoesDe(ops).inline_keyboard[0][0].callback_data, 'o:383:1');
  assert.ok(botoesDe(ops).inline_keyboard.some((l) => l[0].callback_data === 'e:383'), 'pode escrever');
  const anatel = botoesDe('Nova proposta #620\n⚠️ Precisa de você: atributos obrigatórios sem valor: Nr. de Homologação Anatel.\nAinda não dá para aprovar (precisa de ajuda)');
  assert.deepEqual(anatel.inline_keyboard.map((l) => l.map((b) => b.callback_data || 'url')), [['e:620'], ['r:620'], ['n:620', 'j:620'], ['url']]);
  const varios = botoesDe('Esperando você: #587, #593, #601 decidir');
  assert.equal(varios.inline_keyboard.length, 1); assert.ok(varios.inline_keyboard[0][0].url);
  assert.deepEqual(propostasDe('#1 e #22 e #1'), [1, 22]);
});

test('token: confere no getMe, liga o webhook com segredo; parear pelo link /start', async () => {
  const { pool, tg } = await montar();
  assert.equal(pool.st.cfg.bot, 'MdvAgentesBot');
  const wh = tg.chamadas.find((c) => c.metodo === 'setWebhook');
  assert.equal(wh.corpo.url, 'https://api.xiaomipetrolina.com.br/telegram/agentes/webhook');
  assert.equal(wh.corpo.secret_token.length, 48);
  assert.equal(pool.st.chats.get('555').nome, 'Handielson');
  assert.equal(pool.st.cfg.codigo, null, 'o código só vale uma vez');
});

test('webhook com segredo errado é recusado; chat não pareado não aperta botão', async () => {
  const { t, fila, seg } = await montar();
  await assert.rejects(t.webhook({ 'x-telegram-bot-api-secret-token': 'x'.repeat(48) }, {}), /segredo/);
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { callback_query: { id: '1', data: 'a:587', message: { chat: { id: 999 }, message_id: 1 } } });
  assert.equal(fila.length, 0);
});

test('espelho: só Precisa de você e Resultados; aprovar, recusar com motivo, escrever motivo e opção viram comando', async () => {
  const { t, fila, tg, pool, seg } = await montar();
  assert.equal(await t.espelhar({ jid: 'V', text: 'venda #1 aprovar' }), 0, 'grupo de vendas não vai');
  assert.equal(await t.espelhar({ jid: 'R', text: '🚀 Descrição corrigida no ML (#663)\nhttps://x' }), 1);
  assert.equal(pool.st.msgs.pop().estado, 'resultado', 'resultado com link fica (não sai na limpeza)');
  assert.equal(await t.espelhar({ jid: 'P', text: '📥 #587 precisa de você', textoNumerado: '📥 #587 precisa de você\n\n🔢 Nº 1300' }), 1);
  const env = tg.chamadas.filter((c) => c.metodo === 'sendMessage').pop();
  assert.match(env.corpo.text, /Nº 1300/);
  const msgId = 103;
  const cb = (data) => t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { callback_query: { id: 'q', data, message: { chat: { id: 555 }, message_id: msgId } } });
  await cb('a:587');
  assert.deepEqual(fila.pop(), { action: 'aprovar', target: '587', origem: 'telegram' });
  assert.match(tg.chamadas.filter((c) => c.metodo === 'editMessageText').pop().corpo.text, /Aprovando #587/);
  await cb('r:587');
  assert.equal(tg.chamadas.filter((c) => c.metodo === 'editMessageReplyMarkup').pop().corpo.reply_markup.inline_keyboard[0][1].callback_data, 'm:587:1');
  await cb('m:587:2');
  assert.deepEqual(fila.pop(), { action: 'recusar', target: '587 Título ruim', origem: 'telegram' });
  await cb('w:587');
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { chat: { id: 555 }, text: 'cor errada' } });
  assert.deepEqual(fila.pop(), { action: 'recusar', target: '587 cor errada', origem: 'telegram' });
  await cb('n:587');
  assert.match(fila.pop().target, /^587: Analise a fundo/);
  await cb('j:587');
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { chat: { id: 555 }, text: 'calcule a parcela de 6x' } });
  assert.deepEqual(fila.pop(), { action: 'ajustar', target: '587: calcule a parcela de 6x', origem: 'telegram' });
  await cb('e:620');
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { chat: { id: 555 }, text: '12345-67-8901' } });
  assert.deepEqual(fila.pop(), { action: 'opcao', target: '620 =12345-67-8901', origem: 'telegram' });
  await cb('o:383:2');
  assert.deepEqual(fila.pop(), { action: 'opcao', target: '383 2', origem: 'telegram' });
  assert.equal(await t.decididas([587]), 1);
  assert.equal(pool.st.msgs[0].estado, 'decidida');
  assert.equal(tg.chamadas.filter((c) => c.metodo === 'deleteMessage').pop().corpo.message_id, 103, 'decidida sai do chat');
});

test('registro: espelha o onGroupSent da Clara e tira os botões quando o painel limpa', async () => {
  const pool = poolFalso(); const rotas = [];
  const fastify = { get: (u) => rotas.push(u), post: (u) => rotas.push(u) };
  let viu = 0, limpou = 0;
  const monitor = { onGroupSent: async () => { viu++; }, enqueueCommand: async () => ({}) };
  const clara = { store: { groups: async () => new Map([['P', 'precisa']]) }, limpeza: { limpar: async () => { limpou++; return { ok: true }; } } };
  registerTelegramAgentes(fastify, { pool, requireAdminBearerToken: () => {}, monitor, clara, logger: { warn() {}, error() {} } });
  await monitor.onGroupSent({ jid: 'P', text: 'x' });
  assert.equal(viu, 1, 'a Clara continua recebendo');
  assert.deepEqual(await clara.limpeza.limpar({ decididas: [1] }), { ok: true }); assert.equal(limpou, 1);
  assert.ok(rotas.includes('/telegram/agentes/webhook') && rotas.includes('/admin/telegram/token'));
});

test('deploy: 1 linha depois da Clara; rodar de novo não duplica', () => {
  const { patch, ANCHOR, MARK } = require('../scripts/deploy-telegram-agentes.cjs');
  const src = `async function requireAdminBearerToken(r) {}\nconst botMonitorApiVps = 1;\n${ANCHOR}\nfim\n`;
  const p1 = patch(src);
  assert.match(p1, new RegExp(`${MARK}[\\s\\S]*registerTelegramAgentes\\(fastify, \\{ pool, requireAdminBearerToken, monitor: botMonitorApiVps, clara: claraComandosVps \\}\\);\\nfim`));
  assert.equal(patch(p1), p1);
});

test('telegram-pendencias-v1: pendência vai com botões; o aviso curto do WhatsApp não volta para o Telegram; rota do painel', async () => {
  const { t, tg, pool } = await montar();
  assert.equal(await t.ativo(), true);
  assert.equal(await t.link(), 'https://t.me/MdvAgentesBot');
  const r = await t.pendencia('Nova proposta #651\nDescrição precisa de ajuda\naprovar ou recusar\n\n🔢 Nº 1400');
  assert.deepEqual(r, { ok: true, sent: 1 });
  const env = tg.chamadas.filter((c) => c.metodo === 'sendMessage').pop();
  assert.equal(env.corpo.reply_markup.inline_keyboard[0][0].callback_data, 'a:651');
  assert.match(env.corpo.text, /Nº 1400/);
  assert.equal(pool.st.msgs.pop().nums, '651');
  assert.equal(await t.espelhar({ jid: 'P', text: '📥 *Pendência nova no Telegram*\n#651 x\n👉 Abra o bot: https://t.me/x' }), 0);
  assert.equal(await t.espelhar({ jid: 'R', text: '📊 *Resultado novo no Telegram*\n#663 x' }), 0);
  await t.pendencia('🚀 Descrição corrigida (#663)', { setor: 'resultados' });
  assert.equal(pool.st.msgs.pop().estado, 'resultado', 'resultado fica no chat');
  const rotas = {}; const monitor = { onGroupSent: null, enqueueCommand: async () => ({}), authorize: (h) => h['x-agent-key'] === 'k' };
  const clara = { store: { groups: async () => new Map() }, limpeza: { limpar: async () => ({}) } };
  registerTelegramAgentes({ get: () => {}, post: (u, a, b) => { rotas[u] = b || a; } }, { pool: poolFalso(), requireAdminBearerToken: () => {}, monitor, clara, logger: { warn() {}, error() {} } });
  assert.equal(typeof monitor.telegram.pendencia, 'function');
  const rep = { code(c) { this.c = c; return this; }, send(x) { return { c: this.c, ...x }; } };
  assert.equal((await rotas['/agent/monitor/telegram/pendencias']({ headers: {}, body: {} }, rep)).c, 401);
});

test('telegram-menu-v1: menu com /agentes; pedir a situação vira o comando status; só a última situação fica', async () => {
  const { t, tg, fila, seg, pool } = await montar();
  assert.ok(tg.chamadas.some((c) => c.metodo === 'setMyCommands' && c.corpo.commands[0].command === 'agentes'), 'menu configurado ao salvar o token');
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { chat: { id: 555 }, text: '/agentes' } });
  assert.deepEqual(fila.pop(), { action: 'status', target: '', origem: 'telegram' });
  await t.pendencia('Resposta do comando\n✅ Débora\nNada para aprovar.', { setor: 'status' });
  await t.pendencia('Resposta do comando\n✅ Débora\nNada para aprovar.', { setor: 'status' });
  assert.equal(pool.st.msgs.filter((m) => m.estado === 'status').length, 1);
  assert.ok(tg.chamadas.some((c) => c.metodo === 'deleteMessage'), 'a situação velha sai');
});

test('telegram-limpar-v1: /pendencias apaga o chat desde a última limpeza e reenvia só o aberto (1 por proposta); /limpar só apaga', async () => {
  const { t, tg, seg, pool } = await montar();
  assert.ok(tg.chamadas.some((c) => c.metodo === 'setMyCommands' && c.corpo.commands.some((x) => x.command === 'pendencias') && c.corpo.commands.some((x) => x.command === 'limpar')));
  await t.pendencia('📥 Proposta #701 — anúncio pronto\nResponda: agentes aprovar 701', {});
  await t.pendencia('⏰ Lembrete #701 ainda espera\nResponda: agentes aprovar 701', {});
  await t.pendencia('📊 Publicado #702 link', { setor: 'resultados' });
  const antes = tg.chamadas.length;
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { message_id: 250, chat: { id: 555 }, text: '/pendencias' } });
  const novas = tg.chamadas.slice(antes);
  const del = novas.filter((c) => c.metodo === 'deleteMessages');
  assert.ok(del.length >= 1 && del.flatMap((c) => c.corpo.message_ids).includes(250), 'apaga até a mensagem do comando');
  const env = novas.filter((c) => c.metodo === 'sendMessage');
  assert.equal(env.length, 2, '1 reenvio (#701, a mais nova) + o aviso');
  assert.match(env[0].corpo.text, /Lembrete #701/);
  assert.match(env[1].corpo.text, /1 pendência/);
  assert.equal(pool.st.msgs.filter((m) => m.estado === 'aberta').length, 1);
  const antes2 = tg.chamadas.length;
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { message_id: 260, chat: { id: 555 }, text: '/limpar' } });
  const d2 = tg.chamadas.slice(antes2).filter((c) => c.metodo === 'deleteMessages').flatMap((c) => c.corpo.message_ids);
  assert.equal(Math.min(...d2), 251, 'começa depois da última limpeza');
  assert.equal(pool.st.msgs.filter((m) => m.estado === 'aberta').length, 0);
});

test('telegram-completo-v1: resposta de comando sobre #N chega com a proposta inteira; o /pendencias também reenvia completo', async () => {
  const { t, tg, seg } = await montar();
  await t.pendencia('Sabrina da Seleção · Proposta em análise #636\nShopee: Controle Remoto LE-7019\nCorreção: X. Porquê: Y.', {});
  await t.pendencia('Resposta do comando (16:30)\n⏳ #636 ainda está em análise (Tipo de Conexão)', {});
  const ult = tg.chamadas.filter((c) => c.metodo === 'sendMessage').pop();
  assert.match(ult.corpo.text, /ainda está em análise[\s\S]*A proposta #636[\s\S]*Controle Remoto LE-7019/);
  const antes = tg.chamadas.length;
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { message_id: 300, chat: { id: 555 }, text: '/pendencias' } });
  const env = tg.chamadas.slice(antes).filter((c) => c.metodo === 'sendMessage');
  assert.match(env[0].corpo.text, /Controle Remoto LE-7019/);
  assert.equal((env[0].corpo.text.match(/A proposta #636/g) || []).length, 1, 'não repete a proposta duas vezes');
});

test('telegram-botoes-v2: aviso guardado sem a linha "Responda" (reenvio) continua com Aprovar/Recusar', () => {
  const html = '<b>Antônio Aplicador</b> · Nova proposta #641\nMercado Livre: IDs Int64\n\n✅ <b>Correção:</b>\nConferir.\n\n💡 <b>Por quê:</b>\n• x';
  const k = botoesDe(html.replace(/<[^>]+>/g, ''));
  const cb = k.inline_keyboard.flat().map((b) => b.callback_data).filter(Boolean);
  assert.ok(cb.includes('a:641') && cb.includes('r:641') && cb.includes('n:641') && cb.includes('j:641'));
  const res = botoesDe('📊 Publicado na Shopee: Controle #641 link');
  assert.equal(res.inline_keyboard.flat().filter((b) => b.callback_data).length, 0, 'resultado não ganha botões');
});

test('telegram-fixadas-v1: mensagem que ele fixou não é apagada pelo /limpar nem pela decisão, e a proposta fixada não é reenviada', async () => {
  const { t, tg, seg, pool } = await montar();
  await t.pendencia('📥 Nova proposta #801 — x', {});
  await t.pendencia('📥 Nova proposta #802 — y', {});
  const m801 = pool.st.msgs.find((m) => m.nums === '801').message_id;
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { message_id: 400, chat: { id: 555 }, pinned_message: { message_id: m801 } } });
  const antes = tg.chamadas.length;
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { message_id: 410, chat: { id: 555 }, text: '/pendencias' } });
  const nov = tg.chamadas.slice(antes);
  assert.ok(!nov.filter((c) => c.metodo === 'deleteMessages').flatMap((c) => c.corpo.message_ids).includes(m801), 'a fixada fica');
  const env = nov.filter((c) => c.metodo === 'sendMessage').map((c) => c.corpo.text);
  assert.ok(env.some((x) => /#802/.test(x)) && !env.some((x) => /#801/.test(x)), 'só reenvia a não fixada');
  const a2 = tg.chamadas.length;
  await t.decididas([801]);
  assert.ok(!tg.chamadas.slice(a2).some((c) => c.metodo === 'deleteMessage' && c.corpo.message_id === m801), 'decidida fixada não some (fica marcada)');
});

test('telegram-fixar-chat-v1: na limpeza o novo chega antes de apagar o velho (o chat nunca fica vazio)', async () => {
  const { t, tg, seg } = await montar();
  await t.pendencia('📥 Nova proposta #901 — x', {});
  const antes = tg.chamadas.length;
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { message_id: 500, chat: { id: 555 }, text: '/limpar' } });
  const nov = tg.chamadas.slice(antes).map((c) => c.metodo).filter((x) => x === 'sendMessage' || x === 'deleteMessages');
  assert.equal(nov[0], 'sendMessage', 'manda o aviso antes');
  assert.ok(nov.includes('deleteMessages'));
});

test('telegram-resposta-v1: resposta ao "Escreva o motivo" vale depois de reinício; "recusar N motivo" escrito também', async () => {
  const { t, seg, fila } = await montar();
  await t.pendencia('📥 Nova proposta #641 — x', {});
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { message_id: 600, chat: { id: 555 }, text: 'Já atendido, IDs como texto', reply_to_message: { text: '✍️ Escreva o motivo da recusa da #641:' } } });
  assert.deepEqual(fila.pop(), { action: 'recusar', target: '641 Já atendido, IDs como texto', origem: 'telegram' });
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { message_id: 601, chat: { id: 555 }, text: 'Recusar 641 - já atendido' } });
  assert.deepEqual(fila.pop(), { action: 'recusar', target: '641 já atendido', origem: 'telegram' });
  await t.webhook({ 'x-telegram-bot-api-secret-token': seg }, { message: { message_id: 602, chat: { id: 555 }, text: 'aprovar #586' } });
  assert.deepEqual(fila.pop(), { action: 'aprovar', target: '586', origem: 'telegram' });
});
