'use strict';
// telegram-sem-grupo-v1 (26/12/2026, dono: "quero tirar esse grupo do whatsapp e jogar para o telegram").
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBotMonitorApi } = require('../services/botMonitorApi.cjs');
const { registerTelegramAgentes, createTelegramAgentes } = require('../services/telegramAgentes.cjs');
const { sendWithDivisor, setGroupRedirect } = require('../services/marketplaceSalesGroup.cjs');
const P = '120363000000000001@g.us', R = '120363000000000002@g.us', V = '120363000000000003@g.us';
const GRUPOS = { precisa: P, sistema: P, kits: P, resultados: R, atendimento: R, marketplaces: V };
const quieto = { warn() {}, error() {}, info() {} };

function cena({ telegramOk = true, ativo = true, config } = {}) {
  const zap = [], bot = [];
  const pool = { async query(sql, p = []) {
    if (/CREATE TABLE/.test(sql)) return [[]];
    if (/SELECT group_jid FROM agent_monitor_groups/.test(sql)) return [GRUPOS[p[0]] ? [{ group_jid: GRUPOS[p[0]] }] : []];
    if (/grupos_so_telegram/.test(sql)) return [config === undefined ? [] : [{ valor: JSON.stringify(config) }]];
    if (/FROM n8n_bot_admin_numbers/.test(sql)) return [[{ phone: '5587900000000' }]];
    throw new Error('sql ' + sql.slice(0, 60));
  } };
  let agora = 1e6;
  const fetchImpl = async (url, o) => { const b = JSON.parse(o.body); zap.push({ para: b.number, texto: b.text }); return { ok: true, json: async () => ({ key: { id: 'X' + zap.length } }) }; };
  const monitor = createBotMonitorApi({ pool, key: 'k'.repeat(40), fetchImpl, divisorDelayMs: 0, now: () => (agora += 60e3), evolution: { url: 'https://e', key: 'k', instance: 'b' } });
  const clara = { store: { groups: async () => new Map([[P, 'estoque'], [R, 'resultados']]) }, limpeza: { limpar: async () => ({ ok: true }), resolver: async () => ({ ok: true, apagadas: 0 }) } };
  const t = registerTelegramAgentes({ get() {}, post() {} }, { pool, requireAdminBearerToken() {}, monitor, clara, logger: quieto });
  t.pendencia; // o envio real é trocado abaixo
  monitor.telegram = { ...monitor.telegram, ativo: async () => ativo, pendencia: async (texto, o) => { if (!telegramOk) return { ok: false, sent: 0 }; bot.push({ texto, setor: o?.setor }); return { ok: true, sent: 1 }; }, link: async () => 'https://t.me/x' };
  return { monitor, zap, bot };
}

test('Precisa de você, Sistema e Kits (mesmo grupo) vão só para o bot; nada no WhatsApp', async () => {
  const { monitor, zap, bot } = cena();
  for (const grupo of ['precisa', 'sistema', 'kits']) assert.equal((await monitor.alert({ text: `Aviso de ${grupo}`, grupo })).grupo, 'telegram');
  assert.deepEqual(bot.map((b) => b.setor), ['precisa', 'precisa', 'precisa']);
  assert.equal(zap.length, 0, 'nem o aviso curto');
});
test('Vendas continua no WhatsApp', async () => {
  const { monitor, zap, bot } = cena();
  await monitor.alert({ text: 'Venda', grupo: 'marketplaces' });
  await monitor.alert({ text: '🚀 Publicado (#1)', grupo: 'resultados' });
  assert.equal(zap.filter((z) => z.para === V && z.texto === 'Venda').length, 1);
  assert.ok(!zap.some((z) => z.para === R), 'Resultados não posta mais no WhatsApp');
  assert.equal(bot.length, 1);
});
test('telegram-sem-grupo-v2: Resultados (e quem cai no mesmo grupo) vai só para o bot, como resultado', async () => {
  const { monitor, zap, bot } = cena();
  for (const grupo of ['resultados', 'atendimento']) assert.equal((await monitor.alert({ text: `🚀 Publicado ${grupo} (#1)`, grupo })).grupo, 'telegram');
  assert.deepEqual(bot.map((b) => b.setor), ['resultados', 'resultados']);
  assert.equal(zap.length, 0);
  const um = cena({ config: ['precisa'] });
  await um.monitor.alert({ text: '🚀 Publicado (#2)', grupo: 'resultados' });
  assert.ok(um.zap.some((z) => z.para === R), 'dá para voltar só o Resultados');
});
test('Telegram fora do ar ou sem pareamento: vai inteiro no privado, nunca no grupo', async () => {
  for (const o of [{ telegramOk: false }, { ativo: false }]) {
    const { monitor, zap } = cena(o);
    const r = await monitor.alert({ text: 'Falha importante', grupo: 'precisa' });
    assert.equal(r.fallback, 'privado');
    assert.ok(zap.length && zap.every((z) => z.para === '5587900000000' && /Falha importante/.test(z.texto)));
  }
});
test('aviso de segurança (privado: true) continua chegando também no privado', async () => {
  const { monitor, zap, bot } = cena();
  await monitor.alert({ text: '🚨 Invasão', grupo: 'precisa', privado: true });
  assert.equal(bot.length, 1);
  assert.deepEqual(zap.map((z) => z.para), ['5587900000000']);
});
test('dá para voltar sem deploy: grupos_so_telegram = []', async () => {
  const { monitor, zap } = cena({ config: [] });
  await monitor.alert({ text: 'Aviso', grupo: 'precisa' });
  assert.ok(zap.some((z) => z.para === P));
});
test('quem posta direto no grupo (Estela) é desviado; sem Telegram cai no privado; outro grupo segue', async () => {
  const posts = []; const post = async (jid, t) => { posts.push([jid, t]); return { ok: true }; };
  const { zap } = cena(); // aqui o bot real não tem token: vale o privado
  const r = await sendWithDivisor(post, P, '📦 *Estela do Estoque*\n\nDivergência', { divisorDelayMs: 0, logger: quieto });
  assert.equal(r.ok, true); assert.equal(posts.length, 0);
  assert.ok(zap.some((z) => /Estela/.test(z.texto) && z.para === '5587900000000'));
  await sendWithDivisor(post, V, 'Venda', { divisorDelayMs: 0, logger: quieto });
  assert.equal(posts[0][0], V);
  setGroupRedirect(null);
});

function bot() {
  const msgs = [], ch = [];
  const pool = { async query(sql, p = []) {
    if (/CREATE TABLE/.test(sql)) return [{}];
    if (/^SELECT token/.test(sql)) return [[{ token: '1:a', bot: 'b', segredo: 's' }]];
    if (/^SELECT chat_id, nome/.test(sql)) return [[{ chat_id: 5, nome: 'x' }]];
    if (/^SELECT 1 FROM/.test(sql)) return [[{ 1: 1 }]];
    if (/^INSERT INTO telegram_agentes_msgs/.test(sql)) { msgs.push({ id: msgs.length + 1, chat_id: p[0], message_id: p[1], nums: p[2], html: p[3], estado: p[4] }); return [{}]; }
    if (/estado = 'aviso'/.test(sql)) return [msgs.filter((m) => m.estado === 'aviso')];
    if (/^SELECT id, estado, nums/.test(sql)) return [msgs.filter((m) => m.message_id === p[1])];
    if (/estado = 'fixada'/.test(sql)) return [[]];
    if (/SET estado = 'apagada'/.test(sql)) { msgs.find((m) => m.id === p[0]).estado = 'apagada'; return [{}]; }
    return [[]];
  } };
  let mid = 10;
  const t = createTelegramAgentes({ pool, logger: quieto, enqueue: async () => {}, fetchImpl: async (u, o) => { const metodo = u.split('/').pop(); ch.push({ metodo, c: JSON.parse(o.body) }); return { json: async () => ({ ok: true, result: metodo === 'sendMessage' ? { message_id: ++mid } : {} }) }; } });
  return { t, msgs, ch, apagadas: () => ch.filter((x) => x.metodo === 'deleteMessage').map((x) => x.c.message_id) };
}
const responder = (t, texto, alvo, orig = 'aviso') => t.mensagem({ chat: { id: 5 }, message_id: 99, text: texto, reply_to_message: { message_id: alvo, text: orig, from: { is_bot: true } } });

test('"ok" respondendo um aviso apaga o aviso e o ok; proposta aberta fica', async () => {
  const b = bot();
  await b.t.pendencia('🔔 *Alice* (1 aviso)\nn8n: HTTP 502');
  await b.t.pendencia('Nova proposta #77\naprovar ou recusar');
  assert.deepEqual(b.msgs.map((m) => m.estado), ['aviso', 'aberta']);
  await responder(b.t, 'Ok', 11);
  assert.deepEqual(b.apagadas(), [11, 99]);
  await responder(b.t, 'ok', 12);
  assert.deepEqual(b.apagadas(), [11, 99]);
  assert.match(b.ch.at(-1).c.text, /#77 ainda espera/);
});
test('falha que se resolveu some do bot; aviso com vários assuntos e proposta ficam', async () => {
  const b = bot();
  await b.t.pendencia('🔔 *Alice* (1 aviso)\nNão criei o kit 10 de CTT473B');
  await b.t.pendencia('🔔 *Alice* (2 avisos)\nNão criei o kit 10 de CTT473B\nOutro');
  await b.t.pendencia('Nova proposta #78 kit 10 de CTT473B');
  assert.equal(await b.t.resolvidas(['kit 10 de CTT473B']), 1);
  assert.deepEqual(b.apagadas(), [11]);
  assert.equal(await b.t.resolvidas(['x']), 0);
});
