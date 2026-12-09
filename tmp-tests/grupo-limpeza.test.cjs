'use strict';
// grupo-limpeza-v1 (08/12/2026): pedido do dono — "podemos apagar as mensagens respondidas no grupo, para não encher".
// Proposta decidida = some do grupo o aviso dela (+ divisor), o comando do dono e as respostas. Aviso de sistema fica.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGrupoLimpeza, numerosDoAviso, numeroDaRespostaClara } = require('../services/grupoLimpeza.cjs');
const { sendWithDivisor, DIVISOR } = require('../services/marketplaceSalesGroup.cjs');
const { createClaraServer } = require('../services/claraComandosServer.cjs');

const G = '120363000000000002@g.us';
const DONO = '5587900000001@s.whatsapp.net';

// MySQL de mentira: só o que o módulo usa (agent_group_cleanup + grupos da Clara)
function poolFalso() {
  const linhas = []; let seq = 0;
  const pool = {
    linhas,
    async query(sql, p = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (/^CREATE TABLE/i.test(s)) return [{}];
      if (/^INSERT IGNORE INTO agent_group_cleanup/i.test(s)) {
        if (linhas.some((l) => l.wa_message_id === p[1])) return [{ affectedRows: 0 }];
        linhas.push({ id: ++seq, group_jid: p[0], wa_message_id: p[1], from_me: p[2], participant: p[3], tipo: p[4], nums: p[5], tentativas: 0, erro: null, estado: 'aguarda', velha: false });
        return [{ affectedRows: 1 }];
      }
      if (/SET estado = 'expirada'/.test(s)) { for (const l of linhas) if (l.estado === 'aguarda' && l.velha) l.estado = 'expirada'; return [{}]; }
      if (/^SELECT id, group_jid, wa_message_id/.test(s)) return [linhas.filter((l) => l.estado === 'aguarda' && l.tentativas < p[0]).map((l) => ({ ...l }))];
      if (/SET estado = 'apagada'/.test(s)) { const l = linhas.find((x) => x.id === p[0]); l.estado = 'apagada'; l.erro = null; return [{}]; }
      if (/SET tentativas = tentativas \+ 1/.test(s)) {
        const l = linhas.find((x) => x.id === p[3]); l.tentativas++; l.erro = p[0];
        l.estado = p[1] ? 'sumiu' : l.tentativas >= p[2] ? 'falhou' : 'aguarda'; return [{}];
      }
      if (/^SELECT COUNT\(\*\) AS n FROM agent_group_cleanup/.test(s)) return [[{ n: linhas.filter((l) => l.estado === 'aguarda').length }]];
      if (/FROM agent_monitor_groups/.test(s)) return [[{ setor: 'sistema', group_jid: G }]];
      if (/stock_audit_config|marketplace_group_config/.test(s)) return [[]];
      if (/^(INSERT|DELETE).*clara_group_messages/i.test(s)) return [{ affectedRows: 1 }];
      if (/^INSERT IGNORE INTO clara_command_log/i.test(s)) return [{ affectedRows: 1 }];
      return [[]];
    },
  };
  return pool;
}
function evoFalsa(respostas = {}) {
  const apagados = [];
  const fetchImpl = async (url, op) => {
    const b = JSON.parse(op.body);
    apagados.push({ url: String(url), metodo: op.method, ...b });
    const st = respostas[b.id] || 200;
    return { ok: st < 300, status: st, json: async () => (st < 300 ? { ok: true } : { response: { message: [st === 500 ? 'Error: item-not-found' : 'Error: not-authorized'] } }) };
  };
  return { apagados, fetchImpl };
}
const EVO = { url: 'https://evo.x', key: 'k', instance: 'bot' };

const ALICE_2 = '🔔 *Alice dos Alertas* · Sistema (2 avisos)\n\n📣 *Regina* · Nova proposta #210\nAnúncio para o ML: Película\n\n🖋️ *Débora* · Proposta pronta para aprovar #241\nDescrição melhor';
const SISTEMA = '🔔 *Alice dos Alertas* · Sistema (1 aviso)\n\n• 🩺 *Doutor Davi*: API MdV: Fora';
const RESPOSTA_SERVIDOR = '🔔 *Alice dos Alertas*\nResposta do comando (07:57:40)\n\n✅\nAprovada #210: Película 3D';

test('quais mensagens são de proposta: aviso (1 ou várias), resposta do comando; sistema e erro da Lia não', () => {
  assert.deepEqual(numerosDoAviso(ALICE_2), [210, 241]);
  assert.deepEqual(numerosDoAviso(RESPOSTA_SERVIDOR), [210]);
  assert.deepEqual(numerosDoAviso(SISTEMA), []);
  assert.deepEqual(numerosDoAviso('🚀 *Lia*: Não publiquei a #210: descrição com nota 4,8'), []);
  assert.deepEqual(numerosDoAviso('Proposta em análise #230\nRobô errou'), [230]);
  assert.equal(numeroDaRespostaClara('🗂️ *Clara dos Comandos*\n✅ Pronto: #210 aprovada.\n\n📝 Você escreveu'), 210);
  assert.equal(numeroDaRespostaClara('🗂️ *Clara dos Comandos*\n⚠️ Não consegui aprovar a #210.'), null, 'falha fica no grupo');
});

test('decidida: apaga o que só fala dela; aviso com 2 propostas espera as 2; comando do dono vai com o participante', async () => {
  const pool = poolFalso(); const evo = evoFalsa();
  const l = createGrupoLimpeza({ pool, fetchImpl: evo.fetchImpl, evolution: EVO, logger: { warn() {} } });
  await l.registrar({ grupo: G, id: 'AV1', nums: [210, 241], tipo: 'aviso' });
  await l.registrar({ grupo: G, id: 'DV1', nums: [210, 241], tipo: 'divisor' });
  await l.registrar({ grupo: G, id: 'CMD1', nums: [210], tipo: 'comando', fromMe: false, participant: DONO });
  await l.registrar({ grupo: G, id: 'CL1', nums: [210], tipo: 'resposta' });
  assert.equal(await l.registrar({ grupo: G, id: 'X', nums: [], tipo: 'aviso' }), false, 'sem proposta não guarda');
  assert.equal(await l.registrar({ grupo: '5587@s.whatsapp.net', id: 'Y', nums: [1], tipo: 'aviso' }), false, 'só grupo');
  assert.equal(await l.registrar({ grupo: G, id: 'alerta-123-abcd', nums: [1], tipo: 'aviso' }), false, 'id inventado não serve');

  let r = await l.limpar({ decididas: [210] });
  assert.equal(r.apagadas, 2); assert.equal(r.aguardando, 2);
  assert.deepEqual(evo.apagados.map((x) => x.id), ['CMD1', 'CL1']);
  const cmd = evo.apagados[0];
  assert.equal(cmd.metodo, 'DELETE'); assert.match(cmd.url, /\/chat\/deleteMessageForEveryone\/bot$/);
  assert.equal(cmd.fromMe, false); assert.equal(cmd.participant, DONO); assert.equal(cmd.remoteJid, G);
  assert.equal(evo.apagados[1].fromMe, true); assert.equal(evo.apagados[1].participant, undefined);

  r = await l.limpar({ decididas: [210, 241] });
  assert.equal(r.apagadas, 2); assert.equal(r.aguardando, 0);
  assert.deepEqual(evo.apagados.slice(2).map((x) => x.id), ['AV1', 'DV1']);
  r = await l.limpar({ decididas: [210, 241] });
  assert.equal(r.apagadas, 0, 'não apaga de novo');
});

test('falha do WhatsApp: tenta até 3 vezes; "item-not-found" (já apagada à mão) não insiste; velha (> 48 h) expira', async () => {
  const pool = poolFalso(); const evo = evoFalsa({ SEMADMIN: 400, SUMIU: 500 });
  const l = createGrupoLimpeza({ pool, fetchImpl: evo.fetchImpl, evolution: EVO, logger: { warn() {} } });
  await l.registrar({ grupo: G, id: 'SEMADMIN', nums: [5], tipo: 'comando', fromMe: false, participant: DONO });
  await l.registrar({ grupo: G, id: 'SUMIU', nums: [5], tipo: 'aviso' });
  await l.registrar({ grupo: G, id: 'VELHA', nums: [5], tipo: 'aviso' });
  pool.linhas.find((x) => x.wa_message_id === 'VELHA').velha = true;
  for (let i = 0; i < 4; i++) await l.limpar({ decididas: [5] });
  const est = Object.fromEntries(pool.linhas.map((x) => [x.wa_message_id, x.estado]));
  assert.deepEqual(est, { SEMADMIN: 'falhou', SUMIU: 'sumiu', VELHA: 'expirada' });
  assert.equal(evo.apagados.filter((x) => x.id === 'SEMADMIN').length, 3);
  assert.equal(evo.apagados.filter((x) => x.id === 'SUMIU').length, 1);
  assert.equal(evo.apagados.filter((x) => x.id === 'VELHA').length, 0);
  await assert.rejects(() => l.limpar({ decididas: 'x' }), /lista/);
});

test('divisor: sendWithDivisor entrega a resposta do divisor (para guardar o id dele)', async () => {
  const enviados = []; let visto = null;
  const post = async (jid, t) => { enviados.push(t); return { ok: true, json: async () => ({ key: { id: t === DIVISOR ? 'DIV9' : 'AV9' } }) }; };
  await sendWithDivisor(post, G, 'Aviso', { divisorDelayMs: 0, logger: { warn() {} }, onDivisor: async (d) => { visto = (await d.json()).key.id; } });
  assert.deepEqual(enviados, ['Aviso', DIVISOR]); assert.equal(visto, 'DIV9');
});

test('Clara: aviso de proposta enviado pela API, resposta "✅ Pronto" e o comando do dono ficam guardados; aviso de sistema não', async () => {
  const pool = poolFalso();
  const monitor = { authorize: () => true, enqueueCommand: async () => {}, trava: { estado: async () => ({ travado: false }) } };
  const srv = createClaraServer({ pool, monitor, logger: { warn() {}, error() {} }, findAdminByIdentity: async () => null,
    sendText: async () => ({ ok: true, body: { key: { id: 'CLARA1' } } }), call: async () => ({ status: 200 }), fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
  await monitor.onGroupSent({ jid: G, text: ALICE_2, id: 'AV1', divisorId: 'DV1' });
  await monitor.onGroupSent({ jid: G, text: SISTEMA, id: 'SIS1', divisorId: 'DV2' });
  await monitor.onGroupSent({ jid: '120363000000000077@g.us', text: ALICE_2, id: 'FORA', divisorId: null });
  assert.deepEqual(pool.linhas.map((x) => [x.wa_message_id, x.tipo, x.nums]), [['AV1', 'aviso', '210,241'], ['DV1', 'divisor', '210,241']]);
  // o comando do dono: o store da Clara grava e a limpeza guarda com o participante
  await srv.limpeza.registrar({ grupo: G, id: 'CMD9', nums: [210], tipo: 'comando', fromMe: false, participant: DONO });
  assert.equal(pool.linhas.at(-1).participant, DONO);
});

test('fluxo da Clara: "aprovar #210" do dono → comando e resposta guardados para apagar', async () => {
  const pool = poolFalso();
  const monitor = { authorize: () => true, enqueueCommand: async () => {}, trava: { estado: async () => ({ travado: false }) } };
  let n = 0;
  const srv = createClaraServer({ pool, monitor, logger: { warn() {}, error() {}, info() {} },
    findAdminByIdentity: async ({ remoteJid }) => (remoteJid === DONO ? { phone: '5587900000001', label: 'dono' } : null),
    sendText: async () => ({ ok: true, body: { key: { id: `CLARA${++n}` } } }), call: async () => ({ status: 200 }), fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
  const r = await srv.handleWebhook({ event: 'messages.upsert', data: { key: { remoteJid: G, fromMe: false, id: 'DONO1', participant: DONO },
    messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: 'aprovar #210' } } });
  assert.equal(r.acao, 'aprovar', JSON.stringify(r));
  const guardadas = pool.linhas.map((x) => [x.wa_message_id, x.tipo, x.nums, x.from_me, x.participant]);
  assert.deepEqual(guardadas, [['CLARA1', 'resposta', '210', 1, null], ['DONO1', 'comando', '210', 0, DONO]]);
});

test('grupo-resolvido-v1: aviso de falha resolvida sai do grupo (e o divisor logo depois)', async () => {
  const { createGrupoLimpeza } = require('../services/grupoLimpeza.cjs');
  const apagados = []; const sqls = [];
  const pool = { query: async (sql, params) => {
    sqls.push([sql, params]);
    if (/FROM agent_group_cleanup\s+WHERE estado = 'aguarda' AND tipo = 'dia'/.test(sql)) return [[{ id: 10, group_jid: 'g@g.us', wa_message_id: 'A1', from_me: 1, titulo: '• Sabrina: 📦 Não criei o kit 10 de CTT473B no Bling.' }]];
    if (/WHERE id = \? AND group_jid = \? AND titulo = '—'/.test(sql)) return [[{ id: 11, group_jid: 'g@g.us', wa_message_id: 'D1', from_me: 1 }]];
    return [[]];
  } };
  const fetchImpl = async (url, o) => { apagados.push(JSON.parse(o.body).id); return { ok: true, json: async () => ({}) }; };
  const g = createGrupoLimpeza({ pool, fetchImpl, evolution: { url: 'http://evo', key: 'k', instance: 'i' }, logger: { warn() {} } });
  const r = await g.resolver({ contem: ['kit 10 de CTT473B'] });
  assert.equal(r.apagadas, 2);
  assert.deepEqual(apagados, ['A1', 'D1']);
  const sel = sqls.find(([s]) => /titulo LIKE/.test(s));
  assert.deepEqual(sel[1], ['%kit 10 de CTT473B%']);
  assert.equal((await g.resolver({ contem: ['abc'] })).apagadas, 0, 'trecho curto não apaga nada');
});
