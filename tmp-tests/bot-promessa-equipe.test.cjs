'use strict';
// promessa-equipe-v1: quando o robô promete consultar a equipe, o dono é avisado (WhatsApp e Facebook/Instagram).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createBotMonitorApi, prometeuEquipe } = require('../services/botMonitorApi.cjs');

test('reconhece a promessa, com frases reais do robô', () => {
  for (const t of ['Jardim Petrópolis, certo!\nVou confirmar com a equipe o prazo de entrega para esse bairro e te retorno com a informação.',
    'Poxa, Ramon, sinto muito pelo problema.\nVou verificar com a equipe como podemos ajudar com o aparelho.', 'Para confirmar o prazo, preciso consultar a equipe.',
    'Não consigo confirmar se já foi embalado. Vou pedir para a equipe verificar e te avisar por aqui.', 'Vou pedir a um atendente que confira para você. 😊',
    'ainda não consegui confirmar se temos esse fone. Um atendente precisa verificar para você.', 'Vou confirmar se fazemos esse serviço e te retorno com a informação certinha.'])
    assert.equal(prometeuEquipe(t), true, t);
  for (const t of ['Eu sou a Val, da equipe do Mercado do Vale.\nComo posso ajudar?', 'Sugiro verificar com a equipe da loja antes de ir.', 'Qual é o bairro da entrega?',
    'Prontinho 😊 Vou encaminhar sua conversa para nossa equipe.', 'Para Centro, em Petrolina-PE, a entrega de smartphone é grátis e imediata. 🛵\n\nQual aparelho você procura? 😊',
    'Vou te enviar a lista. Quer confirmar o pedido?', 'A equipe do Mercado do Vale deseja a você um novo ciclo'])
    assert.equal(prometeuEquipe(t), false, t);
});
function cena() {
  const bot = [], zap = [];
  const pool = { query: async (sql) => (/contact_name, message_text/.test(sql) ? [[{ contact_name: 'Fulana', message_text: 'Jardim Petrópolis' }]] : /group_jid FROM agent_monitor_groups/.test(sql) ? [[{ group_jid: '1@g.us' }]] : [[]]) };
  const api = createBotMonitorApi({ pool, key: 'k'.repeat(32), fetchImpl: async (u, o) => { zap.push(o.body); return { ok: true, json: async () => ({}) }; }, evolution: { url: 'https://e', key: 'k', instance: 'i' } });
  api.telegram = { semGrupo: async () => 'precisa', ativo: async () => true, pendencia: async (texto, o) => { bot.push({ texto, setor: o.setor }); return { ok: true, sent: 1 }; } };
  return { api, bot, zap };
}
test('WhatsApp: o aviso vai para o Telegram com quem, o que pediu e o que o robô disse', async () => {
  const { api, bot, zap } = cena();
  const msg = 'Vou confirmar com a equipe o prazo de entrega para esse bairro e te retorno com a informação.';
  await api.deliveryAlertFromLog({ direction: 'outbound', remoteJid: '5587900001234@s.whatsapp.net', message: msg, sourceNode: 'Controle Bot - Registrar Saida' });
  assert.equal(bot.length, 1);
  assert.equal(bot[0].setor, 'precisa');
  assert.match(bot[0].texto, /Cliente esperando resposta da equipe\*\n\n👤 Fulana · \(87\) 90000-1234\n💬 Cliente: "Jardim Petrópolis"\n🤖 Robô: "Vou confirmar com a equipe/);
  assert.match(bot[0].texto, /https:\/\/wa\.me\/5587900001234/);
  assert.equal(zap.length, 0, 'nada no WhatsApp');
  assert.equal((await api.deliveryAlertFromLog({ direction: 'outbound', remoteJid: '5587900001234@s.whatsapp.net', message: msg, source_node: 'whatsapp-manual-handoff' })).skipped, 'texto', 'digitada pela equipe não avisa');
  assert.equal(bot.length, 1);
});
test('Facebook/Instagram: mesmo aviso, com o canal; e o envio chama o gancho', async () => {
  const { api, bot } = cena();
  await api.promessaMeta({ event: { channel: 'instagram', text: 'entrega quando?' }, text: 'Preciso consultar a equipe.' });
  assert.match(bot[0].texto, /👤 Instagram\n💬 Cliente: "entrega quando\?"[\s\S]*Responda pelo Instagram/);
  assert.equal((await api.promessaMeta({ event: {}, text: 'Oi! Tudo bem?' })).skipped, 'texto');
  const src = fs.readFileSync(path.join(__dirname, '../services/metaAttendanceReplies.cjs'), 'utf8');
  assert.match(src, /result\.ok&&onTextSent&&/);
  assert.match(fs.readFileSync(path.join(__dirname, '../services/botMonitorApi.cjs'), 'utf8'), /setOnTextSent\?\.\(\(sent\) => api\.promessaMeta\(sent\)\)/);
});
