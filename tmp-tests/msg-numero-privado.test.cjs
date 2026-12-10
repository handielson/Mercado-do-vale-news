'use strict';
// msg-numero-privado-v1 (10/12/2026): a cópia no privado leva o mesmo "🔢 Nº" do grupo.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBotMonitorApi } = require('../services/botMonitorApi.cjs');
const { setMessageNumberer } = require('../services/marketplaceSalesGroup.cjs');
const KEY = 'k'.repeat(32);

test('msg-numero-privado-v1: privado=true manda o texto com o Nº do grupo', async () => {
  const envios = [];
  const pool = { async query(sql, params) {
    if (/CREATE TABLE IF NOT EXISTS agent_monitor_groups/.test(sql)) return [[]];
    if (/FROM agent_monitor_groups/.test(sql)) return [[{ group_jid: '120363000000000002@g.us' }]];
    if (/n8n_bot_admin_numbers/.test(sql)) return [[{ phone: '5587999990000' }]];
    throw new Error(`sql inesperado: ${sql}`);
  } };
  const fetchImpl = async (url, opt) => { envios.push(JSON.parse(opt.body)); return { ok: true, json: async () => ({}) }; };
  setMessageNumberer(async () => 1180);
  try {
    const api = createBotMonitorApi({ pool, key: KEY, fetchImpl, divisorDelayMs: 0, evolution: { url: 'https://e', key: 'k', instance: 'bot' } });
    await api.alert({ text: '📧 Shopee: anúncio excluído', grupo: 'sistema', privado: true });
  } finally { setMessageNumberer(null); }
  const grupo = envios.find((e) => /@g\.us$/.test(e.number) && e.text !== '----------------------------');
  const privado = envios.find((e) => e.number === '5587999990000');
  assert.match(grupo.text, /🔢 Nº 1180$/);
  assert.equal(privado.text, grupo.text);
});
