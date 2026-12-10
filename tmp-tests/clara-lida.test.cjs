'use strict';
// clara-lida-v1 (10/12/2026): pedido do dono — "❓ Não entendi o que fazer… apague essas mensagens depois que eu ler".
// A pergunta da Clara e o comando que ela não entendeu ficam como 'lido' e saem do grupo depois de alguns minutos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createClaraServer } = require('../services/claraComandosServer.cjs');
const { createGrupoLimpeza } = require('../services/grupoLimpeza.cjs');
const { RE_NAO_ENTENDI } = require('../services/claraComandos.cjs');

const G = '120363000000000002@g.us';
const DONO = '5587900000001@s.whatsapp.net';

function poolFalso() {
  const linhas = [];
  return { linhas, async query(sql, p = []) {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^INSERT IGNORE INTO agent_group_cleanup/i.test(s)) { linhas.push({ wa_message_id: p[1], from_me: p[2], participant: p[3], tipo: p[4], nums: p[5], titulo: p[7] }); return [{ affectedRows: 1 }]; }
    if (/FROM agent_monitor_groups/.test(s)) return [[{ setor: 'precisa', group_jid: G }]];
    if (/^INSERT IGNORE INTO clara_command_log/i.test(s)) return [{ affectedRows: 1 }];
    return [[]];
  } };
}

test('"❓ Não entendi": a resposta da Clara e o comando do dono ficam guardados como lido', async () => {
  const pool = poolFalso();
  const monitor = { authorize: () => true, enqueueCommand: async () => {}, trava: { estado: async () => ({ travado: false }) } };
  let n = 0; const textos = [];
  const srv = createClaraServer({ pool, monitor, fimDoDiaAuto: false, logger: { warn() {}, error() {}, info() {} },
    findAdminByIdentity: async ({ remoteJid }) => (remoteJid === DONO ? { phone: '5587900000001', label: 'dono' } : null),
    sendText: async (_d, t) => { textos.push(t); return { ok: true, body: { key: { id: `CLARA${++n}` } } }; }, call: async () => ({ status: 200 }), fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
  const r = await srv.handleWebhook({ event: 'messages.upsert', data: { key: { remoteJid: G, fromMe: false, id: 'DONO1', participant: DONO },
    messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: 'xpto' } } });
  assert.equal(r.acao, 'perguntar', JSON.stringify(r));
  assert.match(textos[0], RE_NAO_ENTENDI);
  assert.deepEqual(pool.linhas.map((x) => [x.wa_message_id, x.tipo, x.from_me, x.participant, x.titulo]),
    [['CLARA1', 'lido', 1, null, 'clara-nao-entendi'], ['DONO1', 'lido', 0, DONO, 'clara-nao-entendi']]);
});

test('apagarLidas: só as lidas com mais de N minutos, e marca como apagada', async () => {
  const sqls = []; const apagados = [];
  const pool = { query: async (sql, p) => {
    sqls.push([sql.replace(/\s+/g, ' '), p]);
    if (/tipo = 'lido'/.test(sql)) return [[{ id: 1, group_jid: G, wa_message_id: 'CLARA1', from_me: 1, participant: null }, { id: 2, group_jid: G, wa_message_id: 'DONO1', from_me: 0, participant: DONO }]];
    return [[]];
  } };
  const fetchImpl = async (url, o) => { apagados.push(JSON.parse(o.body)); return { ok: true, json: async () => ({}) }; };
  const g = createGrupoLimpeza({ pool, fetchImpl, evolution: { url: 'http://evo', key: 'k', instance: 'i' }, logger: { warn() {} } });
  const r = await g.apagarLidas({ minutos: 15 });
  assert.equal(r.apagadas, 2);
  assert.deepEqual(apagados.map((x) => [x.id, x.fromMe, x.participant || null]), [['CLARA1', true, null], ['DONO1', false, DONO]]);
  assert.ok(sqls.some(([s]) => /tipo = 'lido' AND tentativas < \? AND created_at < NOW\(\) - INTERVAL 15 MINUTE/.test(s)));
  assert.equal(sqls.filter(([s]) => /SET estado = 'apagada'/.test(s)).length, 2);
});
