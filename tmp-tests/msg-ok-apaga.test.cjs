'use strict';
// msg-ok-v1 (10/12/2026, dono: "essas mensagens eu quero que apague quando eu responder ok na mensagem").
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGrupoLimpeza } = require('../services/grupoLimpeza.cjs');
const { createClara, interpretar, RE_OK, norm } = require('../services/claraComandos.cjs');

const G = '120363000000000002@g.us';
const DONO = '5587900000001@s.whatsapp.net';

function montar(linhas) {
  const apagadas = [];
  const pool = { async query(sql, p = []) {
    const s = sql.replace(/\s+/g, ' ');
    if (/^ ?(CREATE|ALTER)/i.test(s)) return [{}];
    if (/wa_message_id = \? AND estado = 'aguarda'/.test(s)) return [linhas.filter((l) => l.group_jid === p[0] && l.wa_message_id === p[1] && l.estado === 'aguarda')];
    if (/titulo = '—'/.test(s)) return [linhas.filter((l) => l.group_jid === p[0] && l.id > p[1] && l.id <= p[2] && l.titulo === '—' && l.estado === 'aguarda')];
    if (/SET estado = 'apagada'/.test(s)) { linhas.find((l) => l.id === p[0]).estado = 'apagada'; return [{}]; }
    return [[]];
  } };
  const fetchImpl = async (url, opt) => { apagadas.push(JSON.parse(opt.body)); return { ok: true, json: async () => ({}) }; };
  const l = createGrupoLimpeza({ pool, fetchImpl, evolution: { url: 'http://evo', key: 'k', instance: 'i' }, logger: { warn() {} } });
  return { l, apagadas, linhas };
}
const linha = (id, wid, tipo, titulo = 'x') => ({ id, group_jid: G, wa_message_id: wid, from_me: 1, participant: null, tipo, titulo, estado: 'aguarda' });

test('msg-ok-v1: "ok" reconhecido (ok, Ok!, okay) e continua sendo conversa para o resto', () => {
  for (const t of ['ok', 'Ok!', 'OK.', 'okay', 'okk']) assert.ok(RE_OK.test(norm(t)), t);
  for (const t of ['ok pode aprovar', 'blz', 'sim']) assert.ok(!RE_OK.test(norm(t)), t);
  assert.equal(interpretar('ok').acao, 'ignorar');
});

test('msg-ok-v1: ok citando aviso do dia apaga aviso, divisor e o "ok"', async () => {
  const { l, apagadas } = montar([linha(1, 'AV1', 'dia', '📧 Shopee'), linha(2, 'DIV1', 'dia', '—'), linha(3, 'OUTRO', 'dia')]);
  const r = await l.apagarPorOk({ grupo: G, citadoId: 'AV1', okId: 'OK1', participant: DONO });
  assert.deepEqual(r, { ok: true, apagadas: 3 });
  assert.deepEqual(apagadas.map((a) => [a.id, a.fromMe]), [['AV1', true], ['DIV1', true], ['OK1', false]]);
  assert.equal(apagadas[2].participant, DONO);
});

test('msg-ok-v1: proposta com #N (tipo aviso) não sai por ok; mensagem desconhecida também não', async () => {
  const { l, apagadas } = montar([linha(1, 'P1', 'aviso')]);
  assert.equal((await l.apagarPorOk({ grupo: G, citadoId: 'P1', okId: 'OK1' })).motivo, 'proposta');
  assert.equal((await l.apagarPorOk({ grupo: G, citadoId: 'NADA', okId: 'OK2' })).motivo, 'nao_registrado');
  assert.equal(apagadas.length, 0);
});

test('msg-ok-v1: a Clara chama apagarPorOk quando o dono responde ok citando, sem responder no grupo', async () => {
  const log = new Map(); const grupo = []; const chamadas = [];
  const store = {
    groups: async () => new Map([[G, 'sistema']]),
    claim: async (id) => (log.has(id) ? false : (log.set(id, {}), true)),
    finish: async (id, f) => { log.set(id, f); },
    findGroupMessage: async () => null, lastNotice: async () => null, pendingQuestion: async () => null,
    apagarPorOk: async (x) => { chamadas.push(x); return { ok: true, apagadas: 3 }; },
  };
  const clara = createClara({ store, logger: { warn() {}, error() {} }, ai: { ligada: false },
    findAdmin: async (j) => (j === DONO ? { phone: '5587900000001' } : null), sendGroup: async (j, t) => { grupo.push(t); } });
  const body = { event: 'messages.upsert', data: { key: { remoteJid: G, id: 'OK9', participant: DONO }, messageTimestamp: 1,
    message: { extendedTextMessage: { text: 'Ok', contextInfo: { stanzaId: 'AV9', quotedMessage: { conversation: '📧 Shopee: aviso' } } } } } };
  const r = await clara.handleWebhook(body);
  assert.equal(r.acao, 'ok');
  assert.deepEqual(chamadas, [{ grupo: G, citadoId: 'AV9', okId: 'OK9', participant: DONO }]);
  assert.equal(grupo.length, 0);
  assert.equal(log.get('OK9').resultado, 'apagou');
});
