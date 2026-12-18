'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMetaAttendanceReplies, replyConfig, eligibleEvent, normalizeResponse } = require('../services/metaAttendanceReplies.cjs');
const NOW = Date.parse('2026-10-18T15:00:00Z');
const KEY = 'a'.repeat(64);
const stamp = offset => new Date(NOW + offset).toISOString();
const runtime = { enabled: 1, activation_at: stamp(-60000), activation_event_id: 10 };
const event = extra => ({ eventKey: KEY, conversationKey: 'instagram:ig:user:dm', channel: 'instagram', accountId: 'ig',
  participantId: 'user', providerEventId: 'inbound', surface: 'dm', eventType: 'message', status: 'captured', isEcho: false,
  occurredAt: stamp(-10000), text: 'Tem Xiaomi?', ...extra });
const response = (e = event()) => ({ eventKey: e.eventKey, conversationKey: e.conversationKey, messages: [{ type: 'text', text: 'Temos estas opções.' }] });
const enabledEnv = { META_ATTENDANCE_REPLIES_ENABLED: 'true', META_ATTENDANCE_N8N_URL: 'https://n8n.mercadodovale.com.br/webhook/meta-attendance', META_ATTENDANCE_N8N_KEY: 'synthetic-key-for-tests-only-1234567890' };

function worker({ enabled = true, paused = false, echo = false, conversationPaused = false, newer = false, ready = false, planning = false, sendResult, eventPatch = {}, mediaResult, dueFollowups = [], engineResponse, pauseDuringDownload = false } = {}) {
  const e = event({...eventPatch,...(echo ? { isEcho: true, eventType: 'message_echo', status: 'ignored' } : {})});
  const row = { id: 11, event_key: KEY, received_at: stamp(-9000), normalized_event: JSON.stringify(e) };
  const calls = { send: [], engine: [], media: [], sql: [], unknownSql: [], released: 0, followups: [], followupUpdates: [], preferences: [] };
  const jobs = new Map();
  if (ready || planning) jobs.set(KEY, { status: ready ? 'ready' : 'planning', response_json: JSON.stringify(response(e)) });
  const blocks = [];
  const db = {
    release() { calls.released++; },
    async query(sql, args = []) {
      const s = sql.replace(/\s+/g, ' ').trim(); calls.sql.push(s);
      if (s.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (s.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
      if (s.startsWith('SELECT * FROM meta_attendance_runtime')) return [[{ ...runtime, enabled: enabled ? 1 : 0 }]];
      if (s.startsWith('SELECT paused FROM n8n_bot_global_control')) return [[{ paused: paused ? 1 : 0 }]];
      if (s.startsWith('SELECT e.* FROM meta_attendance_events e JOIN meta_attendance_runtime')) return [[]];
      if (s.startsWith("UPDATE meta_attendance_outbox SET status='result_unknown'")) return [{ affectedRows: 0 }];
      if (s.startsWith('UPDATE meta_attendance_jobs j SET')) return [{ affectedRows: 0 }];
      if (s.startsWith('SELECT e.*,j.response_json')) return [jobs.get(KEY)?.status === 'ready' ? [{ ...row, response_json: jobs.get(KEY).response_json }] : []];
      if (s.startsWith('SELECT e.* FROM meta_attendance_events e LEFT JOIN')) return [!jobs.has(KEY) && !echo ? [row] : []];
      if (s.startsWith('INSERT IGNORE INTO meta_attendance_conversations')) return [{ affectedRows: 1 }];
      if (s.startsWith('SELECT paused_until,paused_by,handoff_event_key')) return [[{ paused_until: conversationPaused ? stamp(60000) : null, paused_by: 'human', handoff_event_key: null }]];
      if (s.startsWith('SELECT id FROM meta_attendance_events WHERE conversation_key')) return [newer ? [{ id: 12 }] : []];
      if (s.startsWith('INSERT IGNORE INTO meta_attendance_jobs')) {
        if (jobs.has(KEY)) return [{ affectedRows: 0 }];
        jobs.set(KEY, { status: 'planning' }); return [{ affectedRows: 1 }];
      }
      if (s.startsWith("UPDATE meta_attendance_jobs SET status='ready'")) { Object.assign(jobs.get(KEY), { status: 'ready', response_json: args[0] }); return [{ affectedRows: 1 }]; }
      if (s.startsWith('INSERT IGNORE INTO meta_attendance_outbox')) { if (!blocks.some(b => b.block_index === args[1])) blocks.push({ block_index: args[1], message_json: args[2], status: 'pending' }); return [{ affectedRows: 1 }]; }
      if (s.startsWith('SELECT * FROM meta_attendance_outbox WHERE')) return [[...blocks]];
      if (s.startsWith("UPDATE meta_attendance_outbox SET status='sending'")) { const b = blocks.find(b => b.block_index === args[1]); if (b.status !== 'pending') return [{ affectedRows: 0 }]; b.status = 'sending'; return [{ affectedRows: 1 }]; }
      if (s.startsWith('UPDATE meta_attendance_outbox SET status=?')) { Object.assign(blocks.find(b => b.block_index === args[4]), { status: args[0], provider_message_id: args[1], error_code: args[2] }); return [{ affectedRows: 1 }]; }
      if (s.startsWith("UPDATE meta_attendance_outbox SET status='suppressed'")) { blocks.filter(b => b.status === 'pending').forEach(b => { b.status = 'suppressed'; }); return [{ affectedRows: 1 }]; }
      if (s.startsWith("UPDATE meta_attendance_jobs SET status='suppressed'")) { jobs.get(KEY).status = 'suppressed'; return [{ affectedRows: 1 }]; }
      if (s.startsWith("UPDATE meta_attendance_jobs SET status='completed'")) { jobs.get(KEY).status = 'completed'; return [{ affectedRows: 1 }]; }
      if (s.startsWith('UPDATE meta_attendance_jobs SET status=?')) { jobs.get(KEY).status = args[0]; return [{ affectedRows: 1 }]; }
      if (s.startsWith("UPDATE meta_attendance_jobs SET status='failed'")) { for (const j of jobs.values()) if (j.status === 'planning') j.status = 'failed'; return [{ affectedRows: 1 }]; }
      // paridade-canais-v1: lembrete depois da lista (mesmo do WhatsApp)
      if (s.startsWith('CREATE TABLE IF NOT EXISTS meta_attendance_followups')) return [{}];
      if (s.startsWith('SELECT f.*,e.id AS anchor_id')) return [dueFollowups.filter(f => f.status === 'pending').map(f => ({ ...f, anchor_id: 11, anchor_received_at: stamp(-600000), normalized_event: JSON.stringify(e) }))];
      if (s.startsWith("UPDATE meta_attendance_followups SET status='cancelled',cancel_reason='nova_lista'")) return [{ affectedRows: 0 }];
      if (s.startsWith('INSERT INTO meta_attendance_followups')) { calls.followups.push({ conversation: args[0], eventKey: args[1], kind: args[2], delayMinutes: args[3] }); return [{ affectedRows: 1 }]; }
      if (s.startsWith('SELECT sales_preferences FROM meta_attendance_conversations')) return [[{ sales_preferences: {} }]];
      if (s.startsWith('UPDATE meta_attendance_conversations SET sales_preferences=?')) { calls.preferences.push(JSON.parse(args[0])); return [{ affectedRows: 1 }]; }
      if (s.startsWith("UPDATE meta_attendance_followups SET status='cancelled',cancel_reason=?")) { const f = dueFollowups.find(f => f.id === args[1]); if (f) f.status = 'cancelled:' + args[0]; calls.followupUpdates.push(['cancelled', args[0]]); return [{ affectedRows: 1 }]; }
      if (s.startsWith('SELECT paused_until FROM meta_attendance_conversations')) return [[{ paused_until: conversationPaused ? stamp(60000) : null }]];
      if (s.startsWith("UPDATE meta_attendance_followups SET status='sending'")) { const f = dueFollowups.find(f => f.id === args[0]); if (!f || f.status !== 'pending') return [{ affectedRows: 0 }]; f.status = 'sending'; return [{ affectedRows: 1 }]; }
      if (s.startsWith('SELECT COUNT(*) AS n FROM meta_attendance_outbox')) return [[{ n: blocks.filter(b => b.block_index >= 900).length }]];
      if (s.startsWith('INSERT INTO meta_attendance_outbox')) { blocks.push({ block_index: args[1], message_json: args[2], status: 'sending' }); return [{ affectedRows: 1 }]; }
      if (s.startsWith('UPDATE meta_attendance_followups SET status=?')) { const f = dueFollowups.find(f => f.id === args[3]); if (f) f.status = args[0]; calls.followupUpdates.push([args[0], args[1]]); return [{ affectedRows: 1 }]; }
      calls.unknownSql.push(s); throw new Error('Mock SQL not implemented');
    },
  };
  const service = createMetaAttendanceReplies({ pool: { ...db, getConnection: async () => db }, env: enabledEnv, now: () => NOW,
    media: { download: async input => { calls.media.push(input); if(pauseDuringDownload)conversationPaused=true; return mediaResult || {ok:true,data:'c3ludGhldGlj',mimeType:'image/png'}; } },
    fetch: async (url, init) => { calls.engine.push({ url, init }); return { ok: true, json: async () => engineResponse ? engineResponse(e) : response(e) }; },
    transport: { send: async input => { calls.send.push(input); return (typeof sendResult === 'function' ? sendResult(input) : sendResult) || { ok: true, status: 'sent', providerMessageId: 'outbound' }; } },
  });
  return { service, calls, jobs, blocks, row: { ...row, event: e } };
}

test('reply flags require explicit true and eligibility excludes stale/historical/non-DM events', () => {
  assert.equal(replyConfig({ META_ATTENDANCE_REPLIES_ENABLED: '1' }).enabled, false);
  assert.equal(eligibleEvent(event(), runtime, stamp(-9000), NOW), true);
  for (const e of [event({ isEcho: true }), event({ surface: 'comment' }), event({ status: 'ignored' }), event({ channel: 'whatsapp' }),
    event({ occurredAt: stamp(1) }), event({ occurredAt: stamp(-1200000) }), event({ occurredAt: stamp(-61000) }), event({ participantId: '' })]) {
    assert.equal(eligibleEvent(e, runtime, stamp(-9000), NOW), false);
  }
  assert.equal(eligibleEvent(event(), { ...runtime, enabled: 0 }, stamp(-9000), NOW), false);
  assert.equal(eligibleEvent(event(), runtime, stamp(-61000), NOW), false);
});

test('engine response must bind to exact event/conversation and supports blocked suppression', () => {
  const e = event();
  for (const invalid of [null, { ...response(e), eventKey: 'foreign' }, { ...response(e), conversationKey: 'foreign' }, { ...response(e), messages: [{}] }, { ...response(e), messages: [{ type: 'text', text: {} }] }]) {
    assert.throws(() => normalizeResponse(invalid, e), error => error.statusCode === 400);
  }
  assert.deepEqual(normalizeResponse({ ...response(e), blocked: true }, e), []);
});

test('normalization preserves Unicode and image captions in ordered blocks while stripping injected recipient fields', () => {
  const e = event();
  const blocks = normalizeResponse({ ...response(e), messages: [
    { type: 'text', text: '🌿'.repeat(901), recipientId: 'foreign' },
    { type: 'image', url: 'https://imagens.xiaomipetrolina.com.br/a.jpg', text: 'Legenda', recipient: 'foreign' },
  ] }, e);
  assert.deepEqual(blocks.map(b => b.type), ['text', 'text', 'image', 'text']);
  assert.equal([...blocks[0].text].length, 900);
  assert.equal(blocks[1].text, '🌿');
  assert.equal(blocks[3].text, 'Legenda');
  assert.ok(blocks.every(b => !('recipient' in b) && !('recipientId' in b)));
  assert.throws(() => normalizeResponse({ ...response(e), messages: Array(101).fill({ type: 'text', text: 'x' }) }, e));
  assert.throws(() => normalizeResponse({ ...response(e), messages: [{ type: 'text', text: 'x'.repeat(50001) }] }, e));
});

test('worker disabled through environment performs no queries, engine calls or sends', async () => {
  let queried = false, sent = false;
  const service = createMetaAttendanceReplies({ pool: { getConnection: async () => { queried = true; throw Error('unexpected'); } }, env: {}, transport: { send: async () => { sent = true; } } });
  await service.tick();
  assert.equal(queried, false); assert.equal(sent, false);
});

test('runtime disable, global pause, human handoff, newer inbound and echoes prevent worker send', async () => {
  for (const config of [{ enabled: false }, { paused: true }, { conversationPaused: true }, { newer: true }, { echo: true }]) {
    const { service, calls } = worker(config);
    await service.tick();
    assert.equal(calls.send.length, 0, JSON.stringify(config));
    assert.equal(calls.engine.length, 0, JSON.stringify(config));
    assert.deepEqual(calls.unknownSql, []);
    assert.equal(calls.released, 1);
  }
});

test('worker persists outbox, emits trusted event and does not repeat on second tick', async () => {
  const { service, calls, jobs, blocks } = worker();
  await service.tick(); await service.tick();
  assert.deepEqual(calls.unknownSql, []);
  assert.equal(calls.engine.length, 1);
  assert.equal(calls.send.length, 1);
  assert.equal(calls.send[0].event.participantId, 'user');
  assert.equal(calls.send[0].event.activationAt, runtime.activation_at);
  assert.equal(calls.send[0].event.receivedAt, stamp(-9000));
  assert.equal(jobs.get(KEY).status, 'completed');
  assert.equal(blocks[0].status, 'sent');
  const input = JSON.parse(calls.engine[0].init.body);
  assert.equal(input.metaAttendance.eventKey, KEY);
  assert.ok(Number.isSafeInteger(input.conversationEventVersion));
  assert.equal(calls.engine[0].init.redirect, 'error');
});

test('ambiguous send becomes durable unknown and next tick never repeats POST', async () => {
  const { service, calls, jobs, blocks } = worker({ sendResult: { ok: false, status: 'result_unknown', code: 'meta_send_result_unknown' } });
  await service.tick(); await service.tick();
  assert.deepEqual(calls.unknownSql, []);
  assert.equal(calls.send.length, 1);
  assert.equal(jobs.get(KEY).status, 'result_unknown');
  assert.equal(blocks[0].status, 'result_unknown');
});

test('a ready reply is rechecked against global pause before any send', async () => {
  const { service, calls, jobs, blocks } = worker({ ready: true, paused: true });
  await service.tick();
  assert.deepEqual(calls.unknownSql, []);
  assert.equal(calls.engine.length, 0); assert.equal(calls.send.length, 0);
  assert.equal(jobs.get(KEY).status, 'suppressed');
  assert.equal(blocks[0].status, 'suppressed');
});

test('ready recovery skips a block whose provider receipt is already persisted', async () => {
  const { service, calls, jobs, blocks } = worker({ ready: true });
  blocks.push({ block_index: 0, message_json: JSON.stringify({ type: 'text', text: 'Already sent' }), status: 'sent', provider_message_id: 'known-receipt' });
  await service.tick();
  assert.deepEqual(calls.unknownSql, []);
  assert.equal(calls.send.length, 0);
  assert.equal(calls.engine.length, 0);
  assert.equal(jobs.get(KEY).status, 'completed');
  assert.equal(blocks[0].provider_message_id, 'known-receipt');
});

test('canSend rejects echo event itself even if a caller incorrectly supplies it as ready', async () => {
  const { service, calls, row } = worker({ echo: true });
  assert.equal(await service.canSend(row, response(row.event)), false);
  assert.equal(calls.send.length, 0);
  assert.deepEqual(calls.unknownSql, []);
});

test('orphaned planning after process restart receives terminal failure instead of staying stuck', async () => {
  const { service, calls, jobs } = worker({ planning: true });
  await service.tick();
  assert.deepEqual(calls.unknownSql, []);
  assert.equal(calls.send.length, 0);
  assert.equal(jobs.get(KEY).status, 'failed');
});

test('image-only Meta message reaches shared engine with downloaded print and no signed URL in its payload', async () => {
  for(const channel of ['instagram','messenger']){
    const {service,calls,jobs}=worker({eventPatch:{channel,text:'',attachments:[{type:'image',url:'https://lookaside.fbsbx.com/image?secret=synthetic'}]}});
    await service.tick();await service.tick();
    assert.equal(calls.media.length,1);assert.equal(calls.engine.length,1);assert.equal(calls.send.length,1);
    const body=JSON.parse(calls.engine[0].init.body);
    assert.deepEqual(body.payjoyImage,{data:'c3ludGhldGlj',mimeType:'image/png'});
    assert.doesNotMatch(calls.engine[0].init.body,/lookaside|secret=/);
    assert.equal(jobs.get(KEY).status,'completed');assert.deepEqual(calls.unknownSql,[]);
  }
});

test('global/human pause, historical and superseded events prevent image download and OCR', async () => {
  for(const config of [{paused:true},{conversationPaused:true},{newer:true},{enabled:false},{eventPatch:{occurredAt:stamp(-61000)}}]){
    const eventPatch={text:'',attachments:[{type:'image',url:'https://lookaside.fbsbx.com/image'}],...config.eventPatch};
    const {service,calls}=worker({...config,eventPatch});await service.tick();
    assert.equal(calls.media.length,0);assert.equal(calls.engine.length,0);assert.equal(calls.send.length,0);
  }
});

test('expired/unsupported media delegates to the canonical unavailable branch without image bytes, allowing old approval to be cleared',async()=>{
  const {service,calls}=worker({eventPatch:{text:'',attachments:[{type:'image',url:'https://lookaside.fbsbx.com/expired'}]},mediaResult:{ok:false,code:'media_unavailable'}});
  await service.tick();assert.equal(calls.media.length,1);assert.equal(calls.engine.length,1);assert.equal(calls.send.length,1);
  assert.deepEqual(JSON.parse(calls.engine[0].init.body).payjoyImage,{data:'',mimeType:''});
});

test('manual pause arriving during image download stops before OCR',async()=>{
  const {service,calls}=worker({eventPatch:{text:'',attachments:[{type:'image',url:'https://lookaside.fbsbx.com/x'}]},pauseDuringDownload:true});
  await service.tick();assert.equal(calls.media.length,1);assert.equal(calls.engine.length,0);assert.equal(calls.send.length,0);
});

test('multiple images use unavailable-image branch without download, and non-image files keep text fallback',async()=>{
  for(const attachments of [[{type:'image'},{type:'image'}],[{type:'file'}]]){
    const {service,calls}=worker({eventPatch:{text:'',attachments}});await service.tick();
    assert.equal(calls.engine.length,attachments[0].type==='image'?1:0);assert.equal(calls.media.length,0);assert.equal(calls.send.length,1);
  }
});

test('PayJoy approval state is accepted only for its claimed Meta conversation and uses existing revision CAS',async()=>{
  const updates=[];const e=event();
  const db={query:async(sql,args)=>{
    if(sql.startsWith('SELECT * FROM meta_attendance_events'))return [[{event_key:KEY,normalized_event:e}]];
    if(sql.startsWith('SELECT status FROM meta_attendance_jobs'))return [[{status:'planning'}]];
    if(sql.startsWith('INSERT IGNORE INTO meta_attendance_conversations'))return [{affectedRows:1}];
    if(sql.startsWith('UPDATE meta_attendance_conversations SET conversation_state=')){updates.push(args);return [{affectedRows:1}];}
    if(sql.startsWith('SELECT * FROM meta_attendance_conversations'))return [[{conversation_state:JSON.parse(updates.at(-1)?.[0]||'{}'),state_revision:1,state_event_version:99,sales_preferences:{}}]];
    if(sql.startsWith('SELECT normalized_event')||sql.startsWith('SELECT o.message_json'))return [[]];
    if(sql.startsWith('SELECT paused FROM'))return [[{paused:0}]];
    throw Error('Unexpected SQL');
  }};
  const service=createMetaAttendanceReplies({pool:db,transport:{}});
  const state={payjoyByJid:{status:'approved',approvedAmountCents:160000,entryPercentBp:1400,updatedAt:NOW,expiresAt:NOW+10000}};
  const saved=await service.operate('state',KEY,{conversationState:state,expectedRevision:0,eventVersion:99});
  assert.equal(saved.conversationStateWrite.applied,true);assert.deepEqual(saved.control.conversation_state,state);
  assert.equal(updates[0][2],require('node:crypto').createHash('sha256').update(e.conversationKey).digest('hex'));
  await assert.rejects(service.operate('state',KEY,{conversationState:{foreignKey:{}},expectedRevision:1,eventVersion:100}),/invalid_conversation_state/);
});

// meta-split-product-boundary-v1: Facebook/Instagram não podem receber produto cortado no meio.
test('lista longa para Facebook/Instagram só quebra entre produtos', () => {
  const { splitMetaText } = require('../services/metaAttendanceReplies.cjs');
  const sep = '━━━━━━━━━━━━━━━━━━━━━━';
  const item = (n, name) => `${n}. ${name}\n   ✨ Tela IPS LCD de 6,67", bateria de 6.300 mAh, câmera de 50 MP e carregamento de 45 W.\n   📱 8GB/256GB\n      💰 R$ 1.190,00 à vista no PIX\n      💳 Cartão: 12x de R$ 110,97 (total R$ 1.331,61)\n      🎨 Cores: Verde, Branco`;
  const brands = [['Xiaomi / Redmi', 1], ['POCO', 8], ['Realme', 15]];
  const text = ['📱 Orçamento', ...brands.map(([brand, start]) => [`🏷️ *${brand}*`, ...Array.from({ length: 7 }, (_, i) => item(start + i, `${brand} ${start + i}`))].join(`\n${sep}\n`))].join('\n\n');
  const parts = splitMetaText(text);
  assert.ok(parts.length > 1);
  for (const part of parts) {
    assert.ok([...part].length <= 900, 'limite do Instagram');
    assert.match(part, /🎨 Cores: Verde, Branco$/, 'termina no fim de um produto');
    assert.ok(!/^ent|^[a-z]/.test(part), 'não começa no meio de uma palavra');
  }
  for (let n = 1; n <= 21; n++) {
    const holders = parts.filter(part => new RegExp(`^${n}\\. `, 'm').test(part));
    assert.equal(holders.length, 1, `item ${n} inteiro em uma mensagem`);
    assert.match(holders[0], new RegExp(`${n}\\. [\\s\\S]*?carregamento de 45 W\\.[\\s\\S]*?Cores`), `item ${n} completo`);
  }
  for (const [brand, start] of brands) {
    const holder = parts.find(part => part.includes(`🏷️ *${brand}*`));
    assert.match(holder, new RegExp(`🏷️ \\*${brand.replace('/', '\\/')}\\*\\n(?:━+\\n)?${start}\\. `), 'marca fica junto do primeiro item');
  }
  assert.deepEqual(splitMetaText('Oi! Tudo bem?'), ['Oi! Tudo bem?']);
});


// paridade-canais-v1 (17/12/2026): o Facebook/Instagram segue as mesmas regras do WhatsApp.
const { AUDIO_FALLBACK_TEXT, FOLLOWUP_KINDS, BURST_WAIT_SECONDS } = require('../services/metaAttendanceReplies.cjs');
const { PHONE_LIST_FOLLOWUP_MESSAGE } = require('../services/autoresponderCatalogPreferences.cjs');

test('paridade: áudio do Meta vai para a transcrição do n8n (como no WhatsApp), sem URL assinada', async () => {
  const { service, calls, jobs } = worker({ eventPatch: { text: '', attachments: [{ type: 'audio', url: 'https://cdn.fbsbx.com/v/audioclip-1.mp4' }] },
    mediaResult: { ok: true, data: 'AAAAGGZ0eXBtcDQy', mimeType: 'audio/mp4', fileName: 'meta-audio.mp4' } });
  await service.tick();
  assert.equal(calls.media.length, 1); assert.equal(calls.media[0].attachment.type, 'audio'); assert.equal(calls.engine.length, 1);
  const body = JSON.parse(calls.engine[0].init.body);
  assert.deepEqual(body.metaAudio, { data: 'AAAAGGZ0eXBtcDQy', mimeType: 'audio/mp4', fileName: 'meta-audio.mp4' });
  assert.doesNotMatch(calls.engine[0].init.body, /fbsbx/);
  assert.equal(jobs.get(KEY).status, 'completed'); assert.deepEqual(calls.unknownSql, []);
});

test('paridade: áudio do Meta que não baixa responde o mesmo texto do WhatsApp', async () => {
  const { service, calls } = worker({ eventPatch: { text: '', attachments: [{ type: 'audio', url: 'https://cdn.fbsbx.com/v/x.mp4' }] }, mediaResult: { ok: false, code: 'media_download_failed' } });
  await service.tick();
  assert.equal(calls.engine.length, 0); assert.equal(calls.send.length, 1);
  assert.equal(calls.send[0].message.text, AUDIO_FALLBACK_TEXT);
  assert.equal(AUDIO_FALLBACK_TEXT, 'Recebi seu audio, mas ainda nao consegui transcrever por aqui. Pode me mandar em texto?');
});

test('paridade: lista de celulares agenda o lembrete de 10 min (mesmo texto do WhatsApp) e ativa preferências', async () => {
  const { service, calls, jobs } = worker({ engineResponse: e => ({ ...response(e), followups: [{ kind: 'phone_catalog' }] }) });
  await service.tick();
  assert.equal(jobs.get(KEY).status, 'completed');
  assert.deepEqual(calls.followups.map(f => [f.kind, f.delayMinutes, f.eventKey]), [['phone_catalog', 10, KEY]]);
  assert.equal(calls.preferences[0].active, true); assert.equal(calls.preferences[0].family, 'smartphone');
  assert.equal(FOLLOWUP_KINDS.phone_catalog.text, PHONE_LIST_FOLLOWUP_MESSAGE);
  assert.deepEqual(calls.unknownSql, []);
});

test('paridade: resposta sem lista não agenda lembrete', async () => {
  const { service, calls } = worker({});
  await service.tick();
  assert.deepEqual(calls.followups, []);
});

test('paridade: lembrete vencido sai pelo Meta e fica na saída do robô (o eco não pausa como se fosse o dono)', async () => {
  const due = [{ id: 7, conversation_hash: 'c'.repeat(64), event_key: KEY, kind: 'phone_catalog', status: 'pending' }];
  const { service, calls, blocks } = worker({ ready: true, dueFollowups: due });
  await service.tick();
  const lembrete = calls.send.find(x => x.message.text === PHONE_LIST_FOLLOWUP_MESSAGE);
  assert.ok(lembrete, 'lembrete enviado'); assert.equal(due[0].status, 'sent');
  const bloco = blocks.find(b => b.block_index === 900);
  assert.equal(bloco.status, 'sent'); assert.equal(bloco.provider_message_id, 'outbound');
});

test('paridade: lembrete cancela com mensagem nova, pausa do dono ou robô pausado (como no WhatsApp)', async () => {
  for (const [config, motivo] of [[{ newer: true }, 'nova_atividade'], [{ conversationPaused: true }, 'atendimento_humano'], [{ paused: true }, 'robo_desligado']]) {
    const due = [{ id: 8, conversation_hash: 'c'.repeat(64), event_key: KEY, kind: 'phone_catalog', status: 'pending' }];
    const { service, calls } = worker({ ...config, ready: true, dueFollowups: due });
    await service.tick();
    assert.equal(due[0].status, 'cancelled:' + motivo, JSON.stringify(config));
    assert.equal(calls.send.filter(x => x.message.text === PHONE_LIST_FOLLOWUP_MESSAGE).length, 0);
  }
});

test('paridade: rajada espera 10 s antes de responder (WhatsApp: Rajada - Aguardar 10s)', async () => {
  assert.equal(BURST_WAIT_SECONDS, 10);
  const { service, calls } = worker({});
  await service.tick();
  assert.ok(calls.sql.some(q => q.includes('INTERVAL 10 SECOND') && q.includes('LEFT JOIN meta_attendance_jobs')));
});

// meta-video-v1 + meta-resposta-automatica-v1 (18/12/2026)
const { AUTO_REPLY_SECONDS } = require('../services/metaAttendanceReplies.cjs');
test('meta-video-v1: "image" com .mp4 vira bloco de vídeo', () => {
  const e = event();
  const blocks = normalizeResponse({ eventKey: e.eventKey, conversationKey: e.conversationKey, messages: [
    { type: 'image', url: 'https://videos.mercadodovale.com.br/REAL0001-01.mp4' }, { type: 'text', text: 'Realme C73 8GB/256GB' }] }, e);
  assert.deepEqual(blocks, [{ type: 'video', url: 'https://videos.mercadodovale.com.br/REAL0001-01.mp4' }, { type: 'text', text: 'Realme C73 8GB/256GB' }]);
});
test('meta-video-v1: mídia recusada não para o resto da lista', async () => {
  const { service, calls, jobs } = worker({
    engineResponse: e => ({ eventKey: e.eventKey, conversationKey: e.conversationKey, messages: [
      { type: 'text', text: 'Nossa indicação' }, { type: 'image', url: 'https://videos.mercadodovale.com.br/REAL0001-01.mp4' }, { type: 'text', text: 'Realme C73 8GB/256GB' }] }),
    sendResult: input => input.message.type === 'video' ? { ok: false, status: 'rejected', code: 'invalid_message' } : undefined,
  });
  await service.tick();
  assert.deepEqual(calls.send.map(c => c.message.type), ['text', 'video', 'text']);
  assert.equal(calls.send[2].message.text, 'Realme C73 8GB/256GB');
  assert.equal(jobs.get(KEY).status, 'completed');
  assert.ok(AUTO_REPLY_SECONDS >= 5);
});

function echoTick(perto) {
  const e = event({ isEcho: true, eventType: 'message_echo', status: 'ignored', text: 'Olá, Danilo! Gostaríamos de fazer um acompanhamento. Você tem alguma pergunta?', providerEventId: 'auto-1' });
  const sql = [];
  const db = { release() {}, query: async (q, args = []) => { const s = q.replace(/\s+/g, ' ').trim(); sql.push([s, args]);
    if (s.includes('GET_LOCK')) return [[{ acquired: 1 }]];
    if (s.startsWith('SELECT * FROM meta_attendance_runtime')) return [[runtime]];
    if (s.startsWith('SELECT e.* FROM meta_attendance_events e JOIN meta_attendance_runtime')) return [[{ id: 12, received_at: stamp(-5000), normalized_event: JSON.stringify(e) }]];
    if (s.startsWith("SELECT id FROM meta_attendance_events WHERE conversation_key=? AND surface='dm' AND event_type='message' AND ABS")) return [perto ? [{ id: 11 }] : []];
    if (s.startsWith('SELECT 1 FROM meta_attendance_outbox')) return [[]];
    if (/^SELECT .*FROM meta_attendance_(events|jobs|followups)/.test(s) || s.startsWith('SELECT f.*')) return [[]];
    if (s.startsWith('SELECT')) return [[]];
    return [{ affectedRows: 1 }]; } };
  const service = createMetaAttendanceReplies({ pool: { ...db, getConnection: async () => db }, env: enabledEnv, now: () => NOW, transport: { send: async () => ({ ok: true }) }, media: { download: async () => ({ ok: false }) } });
  return { service, sql };
}
test('meta-resposta-automatica-v1: mensagem automática do Meta no mesmo segundo do cliente não pausa o robô', async () => {
  const { service, sql } = echoTick(true);
  await service.tick();
  assert.ok(sql.some(([s, a]) => s.startsWith('INSERT IGNORE INTO meta_attendance_jobs') && s.includes("'meta_auto_reply'")), 'marcada como automática');
  assert.ok(!sql.some(([s]) => s.includes('SET paused_until=DATE_ADD')), 'não pausou');
  // e não conta como "mensagem mais nova" na hora de responder o cliente
  const fonte = require('node:fs').readFileSync(require.resolve('../services/metaAttendanceReplies.cjs'), 'utf8');
  assert.equal((fonte.match(/ja\.error_code='meta_auto_reply'/g) || []).length, 2);
});
test('meta-resposta-automatica-v1: resposta de gente (sem cliente nos últimos segundos) continua pausando 2 h', async () => {
  const { service, sql } = echoTick(false);
  await service.tick();
  assert.ok(sql.some(([s]) => s.includes('SET paused_until=DATE_ADD(CURRENT_TIMESTAMP(3),INTERVAL 2 HOUR)')));
  assert.ok(!sql.some(([s]) => s.includes("'meta_auto_reply'")));
});
