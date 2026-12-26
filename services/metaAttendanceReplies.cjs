'use strict';
const { createHash } = require('node:crypto');
const { extractCatalogPreferences, normalizePreferenceState, PHONE_LIST_FOLLOWUP_MESSAGE } = require('./autoresponderCatalogPreferences.cjs');
const { createMetaAttendanceTransport } = require('./metaAttendanceTransport.cjs');
const { createMetaAttendanceMedia } = require('./metaAttendanceMedia.cjs');
const hash = value => createHash('sha256').update(value).digest('hex');
const json = value => typeof value === 'string' ? JSON.parse(value) : (value || {});
const bad = code => Object.assign(new Error(code), { statusCode: 400 });
const ms = value => new Date(value || 0).getTime();
// paridade-canais-v1 (17/12/2026, dono: "quero que fiquem iguais"): mesmas regras do WhatsApp.
// - áudio: mesmo texto do WhatsApp quando não dá para ouvir (n8n "Dados"/"Audio - Resolver transcricao");
// - lembrete depois da lista de celulares: mesmo texto e mesmo prazo do WhatsApp (server.js scheduleN8nPhoneCatalogFollowup);
// - rajada: espera 10 s como o WhatsApp ("Rajada - Aguardar 10s").
const AUDIO_FALLBACK_TEXT = 'Recebi seu audio, mas ainda nao consegui transcrever por aqui. Pode me mandar em texto?';
const FOLLOWUP_KINDS = Object.freeze({ phone_catalog: { delayMinutes: 10, text: PHONE_LIST_FOLLOWUP_MESSAGE } });
const BURST_WAIT_SECONDS = 10;
const AUTO_REPLY_SECONDS = 10; // meta-resposta-automatica-v1
const FOLLOWUP_BLOCK_BASE = 900;

function replyConfig(env = process.env) {
  return { enabled: env.META_ATTENDANCE_REPLIES_ENABLED === 'true',
    n8nUrl: env.META_ATTENDANCE_N8N_URL || '', n8nKey: env.META_ATTENDANCE_N8N_KEY || '' };
}
function eligibleEvent(event, runtime, receivedAt, now = Date.now()) {
  return runtime?.enabled === 1 || runtime?.enabled === true
    ? event?.surface === 'dm' && event.eventType === 'message' && event.status === 'captured' && event.isEcho === false
      && ['instagram','messenger'].includes(event.channel) && Boolean(event.conversationKey && event.participantId)
      && Number.isFinite(ms(event.occurredAt)) && ms(event.occurredAt) >= ms(runtime.activation_at)
      && ms(receivedAt) >= ms(runtime.activation_at) && ms(event.occurredAt) <= now
      && now - ms(event.occurredAt) < 20 * 60 * 1000
    : false;
}
// meta-split-product-boundary-v1: a lista não pode ser cortada no meio de um produto.
// Corta em blocos (marca + item, cada item "N. ..." até o separador seguinte); só quebra
// um bloco sozinho maior que o limite por linha, depois por espaço e, em último caso, no limite.
const META_TEXT_LIMIT = 900;
const len = value => [...value].length;
const isSeparator = line => /^\s*[━─—_=\-]{3,}\s*$/.test(line);
const isBrand = line => /^\s*🏷️/.test(line);
const isItem = line => /^\s*\d{1,3}\.\s/.test(line);
function hardSplit(value, limit) {
  const out = [];
  let rest = value;
  while (len(rest) > limit) {
    const points = [...rest];
    const head = points.slice(0, limit).join('');
    const cut = Math.max(head.lastIndexOf('\n'), head.lastIndexOf(' '));
    const piece = cut > 0 ? head.slice(0, cut) : head;
    out.push(piece.trimEnd());
    rest = rest.slice(piece.length).replace(/^[ \n]+/, '');
  }
  if (rest.trim()) out.push(rest.trimEnd());
  return out;
}
function splitMetaText(text, limit = META_TEXT_LIMIT) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  if (len(clean) <= limit) return [clean];
  const units = [];
  let current = [];
  let onlyHeader = false;
  for (const line of clean.split('\n')) {
    const startsUnit = (isBrand(line) || isItem(line) || (!line.trim() && current.length && !onlyHeader)) && current.length && !(isItem(line) && onlyHeader);
    if (startsUnit) { units.push(current.join('\n')); current = []; onlyHeader = false; }
    if (!line.trim() && !current.length) continue;
    current.push(line);
    if (isBrand(line)) onlyHeader = true;
    else if (line.trim() && !isSeparator(line)) onlyHeader = false;
  }
  if (current.length) units.push(current.join('\n'));
  const chunks = [];
  let chunk = '';
  for (const unit of units.map(value => value.trim()).filter(Boolean)) {
    const joined = chunk ? chunk + '\n' + unit : unit;
    if (len(joined) <= limit) { chunk = joined; continue; }
    if (chunk) chunks.push(chunk);
    if (len(unit) <= limit) { chunk = unit; continue; }
    const pieces = hardSplit(unit, limit);
    chunks.push(...pieces.slice(0, -1));
    chunk = pieces.at(-1) || '';
  }
  if (chunk) chunks.push(chunk);
  // Separators only divide products inside one message: never at the start or the end of one.
  return chunks.map(value => value.replace(/^(?:\s*[━─—_=\-]{3,}\s*\n)+/, '').replace(/(?:\n\s*[━─—_=\-]{3,}\s*)+$/, '').trim()).filter(Boolean);
}

function normalizeResponse(response, event) {
  if (!response || response.eventKey !== event.eventKey || response.conversationKey !== event.conversationKey
    || !Array.isArray(response.messages) || response.messages.length > 100) throw bad('invalid_engine_response');
  if (response.blocked === true) return [];
  const blocks = [];
  for (const message of response.messages) {
    if (!message || !['text','image','video'].includes(message.type)) throw bad('invalid_engine_message');
    const text = message.text == null ? '' : message.text;
    if (typeof text !== 'string' || text.length > 50000) throw bad('invalid_engine_text');
    if (message.type === 'image' || message.type === 'video') {
      if (typeof message.url !== 'string') throw bad('invalid_engine_image');
      // meta-video-v1: o n8n manda o vídeo da indicação como "image" com .mp4
      const video = message.type === 'video' || /\.mp4(?:[?#]|$)/i.test(message.url);
      blocks.push({type:video?'video':'image',url:message.url});
    }
    // Instagram's smaller text limit applies to both channels (900 Unicode code points).
    for (const part of splitMetaText(text)) blocks.push({type:'text',text:part});
  }
  if (blocks.length > 150) throw bad('too_many_reply_blocks');
  return blocks;
}

let onTextSent=null;
function setOnTextSent(fn){onTextSent=typeof fn==='function'?fn:null;}
function createMetaAttendanceReplies({pool, fetch: fetchImpl = globalThis.fetch, env = process.env, now = Date.now, transport: suppliedTransport, media: suppliedMedia} = {}) {
  const media = suppliedMedia || createMetaAttendanceMedia({fetch:fetchImpl});
  const transport = suppliedTransport || createMetaAttendanceTransport({ fetch: fetchImpl,
    graphVersion:env.META_GRAPH_API_VERSION,appId:env.META_APP_ID,appSecret:env.META_APP_SECRET,
    encryptionKey:env.META_TOKEN_ENCRYPTION_KEY,now,
    loadConnection: async()=> (await pool.query('SELECT * FROM meta_marketing_connections WHERE id=1'))[0][0] });
  async function globalPaused(db=pool) {
    const [rows] = await db.query("SELECT paused FROM n8n_bot_global_control WHERE control_key='main' LIMIT 1");
    return Number(rows[0]?.paused || 0) === 1;
  }
  async function runtime(db=pool) { return (await db.query('SELECT * FROM meta_attendance_runtime WHERE id=1'))[0][0]; }
  async function eventFor(key,db=pool) {
    if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) throw bad('invalid_event_key');
    const [rows] = await db.query('SELECT * FROM meta_attendance_events WHERE event_key=? LIMIT 1',[key]);
    if (!rows[0]) throw bad('event_not_found');
    return {...rows[0],event:json(rows[0].normalized_event)};
  }
  async function ensureConversation(event,db=pool) {
    const key=hash(event.conversationKey);
    await db.query(`INSERT IGNORE INTO meta_attendance_conversations
      (conversation_hash,conversation_key,channel,account_id,participant_id) VALUES (?,?,?,?,?)`,
      [key,event.conversationKey,event.channel,event.accountId,event.participantId]);
    return key;
  }
  async function context(event,db=pool) {
    const key=await ensureConversation(event,db);
    const [[row]]=await db.query('SELECT * FROM meta_attendance_conversations WHERE conversation_hash=?',[key]);
    const [inbound]=await db.query(`SELECT normalized_event,received_at FROM meta_attendance_events e
      WHERE conversation_key=? AND surface='dm' AND event_type IN ('message','message_echo')
      AND NOT (event_type='message_echo' AND EXISTS (SELECT 1 FROM meta_attendance_outbox o JOIN meta_attendance_events origin ON origin.event_key=o.event_key
        WHERE o.provider_message_id=e.provider_event_id AND o.status='sent' AND origin.channel=e.channel AND origin.account_id=e.account_id))
      ORDER BY id DESC LIMIT 30`,[event.conversationKey]);
    const [outbound]=await db.query(`SELECT o.message_json,o.updated_at FROM meta_attendance_outbox o
      JOIN meta_attendance_jobs j ON j.event_key=o.event_key WHERE j.conversation_hash=? AND o.status='sent'
      ORDER BY o.updated_at DESC LIMIT 30`,[key]);
    const recent=[...inbound.map(r=>{const e=json(r.normalized_event);return {role:e.isEcho?'Atendente humano':'Cliente',text:e.text||'',direction:e.isEcho?'outbound':'inbound',source_node:e.isEcho?'meta-manual':'meta-inbound',created_at:r.received_at};}),
      ...outbound.map(r=>({role:'Loja',text:json(r.message_json).text||'[Imagem do produto]',direction:'outbound',source_node:'meta-bot',created_at:r.updated_at}))]
      .filter(r=>r.text).sort((a,b)=>ms(a.created_at)-ms(b.created_at)).slice(-30);
    const paused=ms(row.paused_until)>now();
    return {ok:true,metaAttendanceOk:true,globalPaused:await globalPaused(db),resetPending:false,
      memorySessionKey:'meta:'+event.conversationKey,humanHandoffPaused:paused,
      control:{remote_jid:'meta:'+event.conversationKey,phone:'',blocked:false,human_handoff_active:paused,
        human_handoff_until:row.paused_until,human_handoff_by:row.paused_by,
        conversation_state:json(row.conversation_state),conversation_state_revision:Number(row.state_revision),
        conversation_state_event_version:Number(row.state_event_version),sales_preferences:json(row.sales_preferences),reset_count:0},
      recentMessages:recent,conversationHistory:recent.map(r=>r.role+': '+r.text.slice(0,1500)).join('\n')};
  }
  async function operate(operation,eventKey,body={}) {
    const row=await eventFor(eventKey), event=row.event;
    const [jobs]=await pool.query("SELECT status FROM meta_attendance_jobs WHERE event_key=? AND status='planning'",[eventKey]);
    if (!jobs.length) throw bad('event_not_claimed');
    if (event.status!=='captured'||event.surface!=='dm'||event.isEcho) throw bad('invalid_claimed_event');
    if (operation==='context') return context(event);
    if (operation==='log'||operation==='reset') return {ok:true,metaAttendanceOk:true};
    const conversationHash=await ensureConversation(event);
    if (operation==='handoff') {
      const seconds=Math.min(86400,Math.max(300,Number(body.durationSeconds)||7200));
      await pool.query(`UPDATE meta_attendance_conversations SET paused_until=GREATEST(COALESCE(paused_until,CURRENT_TIMESTAMP(3)),DATE_ADD(CURRENT_TIMESTAMP(3),INTERVAL ? SECOND)),
        paused_by='bot-handoff',handoff_event_key=? WHERE conversation_hash=?`,[seconds,eventKey,conversationHash]);
      return {...await context(event),adminNotification:{notified:false,reason:'meta_inbox_handoff'}};
    }
    if (operation==='preferences') {
      const [[current]]=await pool.query('SELECT sales_preferences FROM meta_attendance_conversations WHERE conversation_hash=?',[conversationHash]);
      const [brands]=await pool.query("SELECT DISTINCT brand FROM products WHERE status='active' AND stock_quantity>0 AND (is_parent=0 OR is_parent IS NULL) AND brand IS NOT NULL");
      const merged=extractCatalogPreferences(String(body.message||'').slice(0,20000),json(current.sales_preferences),brands.map(b=>b.brand));
      await pool.query('UPDATE meta_attendance_conversations SET sales_preferences=? WHERE conversation_hash=?',[JSON.stringify(merged.state),conversationHash]);
      return {ok:true,metaAttendanceOk:true,recognized:merged.recognized,patch:merged.patch,preferences:merged.state};
    }
    if (operation==='state') {
      const state=json(body.conversationState);
      if(!state||Array.isArray(state)||typeof state!=='object'||Object.keys(state).some(k=>!['salesPostList','pendingDeviceClarification','payjoyByJid'].includes(k))
        || Buffer.byteLength(JSON.stringify(state))>512*1024)throw bad('invalid_conversation_state');
      const revision=Number(body.expectedRevision),version=Number(body.eventVersion);
      if(!Number.isSafeInteger(revision)||revision<0||!Number.isSafeInteger(version)||version<=0)throw bad('invalid_state_revision');
      const [saved]=await pool.query(`UPDATE meta_attendance_conversations SET conversation_state=?,state_revision=state_revision+1,state_event_version=?
        WHERE conversation_hash=? AND state_revision=? AND state_event_version<?`,[JSON.stringify(state),version,conversationHash,revision,version]);
      const result=await context(event);
      const stale=Number(result.control.conversation_state_event_version)>=version;
      return {...result,conversationStateWrite:saved.affectedRows?{applied:true,revision:result.control.conversation_state_revision,eventVersion:version}
        :{applied:false,reason:stale?'stale_or_duplicate_event':'revision_conflict',currentRevision:result.control.conversation_state_revision}};
    }
    if(operation==='freshness')return {ok:true,metaAttendanceOk:true,rows:[]};
    throw bad('unknown_operation');
  }
  async function canSend(row,response,db=pool) {
    const r=await runtime(db);
    if(!replyConfig(env).enabled||!r?.enabled||Number(row.id)<=Number(r.activation_event_id)||await globalPaused(db))return false;
    const e=row.event;
    if(!eligibleEvent(e,r,row.received_at,now()))return false;
    const key=await ensureConversation(e,db);
    const [[c]]=await db.query('SELECT paused_until,paused_by,handoff_event_key FROM meta_attendance_conversations WHERE conversation_hash=?',[key]);
    if(ms(c.paused_until)>now() && !(c.paused_by==='bot-handoff'&&c.handoff_event_key===e.eventKey&&response.allowHandoffResponse===true))return false;
    const [newer]=await db.query(`SELECT id FROM meta_attendance_events WHERE conversation_key=? AND id>? AND surface='dm'
      AND (event_type='message' OR (event_type='message_echo' AND NOT EXISTS
        (SELECT 1 FROM meta_attendance_outbox o JOIN meta_attendance_events origin ON origin.event_key=o.event_key
          WHERE o.provider_message_id=meta_attendance_events.provider_event_id AND o.status='sent'
          AND origin.channel=meta_attendance_events.channel AND origin.account_id=meta_attendance_events.account_id) AND NOT EXISTS (SELECT 1 FROM meta_attendance_jobs ja WHERE ja.event_key=meta_attendance_events.event_key AND ja.error_code='meta_auto_reply'))) LIMIT 1`,[e.conversationKey,row.id]);
    return newer.length===0;
  }
  async function inspectEchoes(db=pool) {
    // Sender echoes from a human take precedence over queued or generated bot replies.
    const [echoes]=await db.query(`SELECT e.* FROM meta_attendance_events e JOIN meta_attendance_runtime r ON r.id=1
      LEFT JOIN meta_attendance_jobs j ON j.event_key=e.event_key WHERE e.id>r.activation_event_id
      AND e.surface='dm' AND e.event_type='message_echo' AND j.event_key IS NULL
      AND e.received_at<DATE_SUB(CURRENT_TIMESTAMP(3),INTERVAL 3 SECOND) ORDER BY e.id LIMIT 50`);
    for(const row of echoes){const event=json(row.normalized_event),key=await ensureConversation(event,db);
      // meta-resposta-automatica-v1 (18/12/2026): "Olá, X! Gostaríamos de fazer um acompanhamento..." é resposta automática
      // do Meta (anúncio/Business Suite), no mesmo segundo que o cliente. Gente não responde em segundos: não pausa o robô.
      const [perto]=await db.query(`SELECT id FROM meta_attendance_events WHERE conversation_key=? AND surface='dm' AND event_type='message'
        AND ABS(TIMESTAMPDIFF(MICROSECOND,received_at,?))<=?*1000000 LIMIT 1`,[event.conversationKey,row.received_at,AUTO_REPLY_SECONDS]);
      const [ja]=await db.query(`SELECT 1 FROM meta_attendance_outbox o JOIN meta_attendance_events origin ON origin.event_key=o.event_key
        WHERE o.provider_message_id=? AND o.status='sent' AND origin.channel=? AND origin.account_id=? LIMIT 1`,[event.providerEventId,event.channel,event.accountId]);
      if(!ja.length&&perto.length){await db.query("INSERT IGNORE INTO meta_attendance_jobs(event_key,conversation_hash,inbox_id,status,error_code) VALUES (?,?,?,'suppressed','meta_auto_reply')",[event.eventKey,key,row.id]);continue;}
      const [sent]=await db.query(`SELECT 1 FROM meta_attendance_outbox o JOIN meta_attendance_events origin ON origin.event_key=o.event_key
        WHERE o.provider_message_id=? AND o.status='sent' AND origin.channel=? AND origin.account_id=? LIMIT 1`,[event.providerEventId,event.channel,event.accountId]);
      if(!sent.length)await db.query(`UPDATE meta_attendance_conversations SET paused_until=DATE_ADD(CURRENT_TIMESTAMP(3),INTERVAL 2 HOUR),paused_by='human',handoff_event_key=NULL WHERE conversation_hash=?`,[key]);
      await db.query("INSERT IGNORE INTO meta_attendance_jobs(event_key,conversation_hash,inbox_id,status,error_code) VALUES (?,?,?,'suppressed',?)",[event.eventKey,key,row.id,sent.length?'bot_echo':'human_reply']);
    }
  }
  async function sendReady(row,response,db=pool) {
    const blocks=normalizeResponse(response,row.event);
    for(let index=0;index<blocks.length;index++)await db.query('INSERT IGNORE INTO meta_attendance_outbox(event_key,block_index,message_json) VALUES (?,?,?)',[row.event.eventKey,index,JSON.stringify(blocks[index])]);
    const [outbox]=await db.query('SELECT * FROM meta_attendance_outbox WHERE event_key=? ORDER BY block_index',[row.event.eventKey]);
    for(const block of outbox){
      if(block.status==='sent')continue;
      if(block.status!=='pending')return;
      if(!await canSend(row,response,db)){
        await db.query("UPDATE meta_attendance_outbox SET status='suppressed',error_code='paused_stale_or_disabled' WHERE event_key=? AND status='pending'",[row.event.eventKey]);
        await db.query("UPDATE meta_attendance_jobs SET status='suppressed',error_code='paused_stale_or_disabled' WHERE event_key=?",[row.event.eventKey]);return;
      }
      const [claimed]=await db.query("UPDATE meta_attendance_outbox SET status='sending' WHERE event_key=? AND block_index=? AND status='pending'",[row.event.eventKey,block.block_index]);
      if(!claimed.affectedRows)return;
      const r=await runtime(db);
      let result;
      try{result=await transport.send({event:{...row.event,receivedAt:new Date(row.received_at).toISOString(),activationAt:new Date(r.activation_at).toISOString()},message:json(block.message_json)});}
      catch{result={ok:false,status:'result_unknown',code:'meta_send_result_unknown'};}
      const status=result.ok?'sent':result.status==='result_unknown'?'result_unknown':'failed';
      await db.query('UPDATE meta_attendance_outbox SET status=?,provider_message_id=?,error_code=? WHERE event_key=? AND block_index=?',
        [status,result.ok?result.providerMessageId:null,result.ok?null:String(result.code||'send_failed').slice(0,80),row.event.eventKey,block.block_index]);
      // promessa-equipe-v1: texto que saiu para o cliente → o monitor vê se o robô prometeu consultar a equipe (não atrasa o envio)
      if(result.ok&&onTextSent&&json(block.message_json).type==='text')Promise.resolve().then(()=>onTextSent({event:row.event,text:json(block.message_json).text})).catch(()=>{});
      // meta-video-v1: foto/vídeo recusado não para a lista no meio; o texto que vem depois continua saindo
      if(!result.ok&&status==='failed'&&['image','video'].includes(json(block.message_json).type))continue;
      if(!result.ok){await db.query('UPDATE meta_attendance_jobs SET status=?,error_code=? WHERE event_key=?',[status==='result_unknown'?'result_unknown':'failed',String(result.code||'send_failed').slice(0,80),row.event.eventKey]);return;}
    }
    await db.query("UPDATE meta_attendance_jobs SET status='completed' WHERE event_key=?",[row.event.eventKey]);
    await scheduleFollowups(row,response,db).catch(()=>{});
  }
  let followupTableReady=false;
  async function ensureFollowupTable(db=pool){
    if(followupTableReady)return;
    await db.query(`CREATE TABLE IF NOT EXISTS meta_attendance_followups (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      conversation_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      event_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      kind VARCHAR(32) NOT NULL,
      due_at TIMESTAMP(3) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'pending',
      cancel_reason VARCHAR(40) NULL,
      provider_message_id VARCHAR(255) NULL,
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      KEY idx_meta_followups_due (status,due_at),
      KEY idx_meta_followups_conv (conversation_hash,status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    followupTableReady=true;
  }
  async function scheduleFollowups(row,response,db=pool){
    const wanted=(Array.isArray(response?.followups)?response.followups:[]).filter(f=>f&&FOLLOWUP_KINDS[f.kind]).slice(0,1);
    if(!wanted.length)return;
    await ensureFollowupTable(db);
    const key=await ensureConversation(row.event,db);
    for(const f of wanted){
      await db.query("UPDATE meta_attendance_followups SET status='cancelled',cancel_reason='nova_lista' WHERE conversation_hash=? AND kind=? AND status='pending'",[key,f.kind]);
      await db.query("INSERT INTO meta_attendance_followups(conversation_hash,event_key,kind,due_at,status) VALUES (?,?,?,DATE_ADD(CURRENT_TIMESTAMP(3),INTERVAL ? MINUTE),'pending')",
        [key,row.event.eventKey,f.kind,FOLLOWUP_KINDS[f.kind].delayMinutes]);
      if(f.kind==='phone_catalog'){
        // igual ao WhatsApp: depois da lista, a próxima fala do cliente é lida como preferência de celular
        const [[c]]=await db.query('SELECT sales_preferences FROM meta_attendance_conversations WHERE conversation_hash=?',[key]);
        const next=normalizePreferenceState({...json(c?.sales_preferences),active:true,family:'smartphone',updatedAt:new Date(now()).toISOString()});
        await db.query('UPDATE meta_attendance_conversations SET sales_preferences=? WHERE conversation_hash=?',[JSON.stringify(next),key]);
      }
    }
  }
  async function runDueFollowups(db=pool){
    await ensureFollowupTable(db);
    const [due]=await db.query(`SELECT f.*,e.id AS anchor_id,e.received_at AS anchor_received_at,e.normalized_event
      FROM meta_attendance_followups f JOIN meta_attendance_events e ON e.event_key=f.event_key
      WHERE f.status='pending' AND f.due_at<=CURRENT_TIMESTAMP(3) ORDER BY f.due_at LIMIT 5`);
    const sent=[],cancelled=[];
    for(const job of due){
      const event=json(job.normalized_event);
      const cancel=async reason=>{await db.query("UPDATE meta_attendance_followups SET status='cancelled',cancel_reason=? WHERE id=? AND status='pending'",[reason,job.id]);cancelled.push(job.id);};
      const r=await runtime(db);
      if(!replyConfig(env).enabled||!r?.enabled||await globalPaused(db)){await cancel('robo_desligado');continue;}
      const [[c]]=await db.query('SELECT paused_until FROM meta_attendance_conversations WHERE conversation_hash=?',[job.conversation_hash]);
      if(ms(c?.paused_until)>now()){await cancel('atendimento_humano');continue;}
      // qualquer mensagem nova do cliente ou do atendente depois da lista cancela (WhatsApp: nova_atividade)
      const [newer]=await db.query(`SELECT id FROM meta_attendance_events WHERE conversation_key=? AND id>? AND surface='dm'
        AND (event_type='message' OR (event_type='message_echo' AND NOT EXISTS
          (SELECT 1 FROM meta_attendance_outbox o JOIN meta_attendance_events origin ON origin.event_key=o.event_key
            WHERE o.provider_message_id=meta_attendance_events.provider_event_id AND o.status='sent'
            AND origin.channel=meta_attendance_events.channel AND origin.account_id=meta_attendance_events.account_id) AND NOT EXISTS (SELECT 1 FROM meta_attendance_jobs ja WHERE ja.event_key=meta_attendance_events.event_key AND ja.error_code='meta_auto_reply'))) LIMIT 1`,[event.conversationKey,job.anchor_id]);
      if(newer.length){await cancel('nova_atividade');continue;}
      const [claim]=await db.query("UPDATE meta_attendance_followups SET status='sending' WHERE id=? AND status='pending'",[job.id]);
      if(!claim.affectedRows)continue;
      const [[{n}]]=await db.query('SELECT COUNT(*) AS n FROM meta_attendance_outbox WHERE event_key=? AND block_index>=?',[job.event_key,FOLLOWUP_BLOCK_BASE]);
      const blockIndex=FOLLOWUP_BLOCK_BASE+Number(n),message={type:'text',text:FOLLOWUP_KINDS[job.kind].text};
      // na saída do robô: o eco da Meta é reconhecido como mensagem do robô, não pausa como se fosse o dono
      await db.query("INSERT INTO meta_attendance_outbox(event_key,block_index,message_json,status) VALUES (?,?,?,'sending')",[job.event_key,blockIndex,JSON.stringify(message)]);
      let result;
      try{result=await transport.send({event:{...event,receivedAt:new Date(job.anchor_received_at).toISOString(),activationAt:new Date(r.activation_at).toISOString()},message});}
      catch{result={ok:false,status:'result_unknown',code:'meta_send_result_unknown'};}
      const status=result.ok?'sent':result.status==='result_unknown'?'result_unknown':'failed';
      await db.query('UPDATE meta_attendance_outbox SET status=?,provider_message_id=?,error_code=? WHERE event_key=? AND block_index=?',
        [status,result.ok?result.providerMessageId:null,result.ok?null:String(result.code||'send_failed').slice(0,80),job.event_key,blockIndex]);
      await db.query('UPDATE meta_attendance_followups SET status=?,provider_message_id=?,cancel_reason=? WHERE id=?',
        [result.ok?'sent':'failed',result.ok?result.providerMessageId:null,result.ok?null:String(result.code||'send_failed').slice(0,40),job.id]);
      if(result.ok)sent.push(job.id);
    }
    return {sent,cancelled};
  }
  async function tick() {
    const config=replyConfig(env);
    if(!config.enabled||!/^https:\/\/n8n\.mercadodovale\.com\.br\/webhook\/meta-attendance$/.test(config.n8nUrl)||config.n8nKey.length<32)return;
    const db=await pool.getConnection();let locked=false;
    try{
      const [[lock]]=await db.query("SELECT GET_LOCK('mdv.meta.attendance.worker',0) AS acquired");locked=Number(lock.acquired)===1;if(!locked)return;
      const r=await runtime(db);if(!r?.enabled)return;
      await db.query("UPDATE meta_attendance_jobs SET status='failed',error_code='interrupted_planning' WHERE status='planning'");
      await inspectEchoes(db);
      // After a crash, a send may have reached Meta. Never retry a sending block blindly.
      await db.query("UPDATE meta_attendance_outbox SET status='result_unknown',error_code='interrupted_send' WHERE status='sending'");
      await db.query("UPDATE meta_attendance_jobs j SET j.status='result_unknown',j.error_code='interrupted_send' WHERE j.status='ready' AND EXISTS (SELECT 1 FROM meta_attendance_outbox o WHERE o.event_key=j.event_key AND o.status='result_unknown')");
      await runDueFollowups(db).catch(()=>{});
      const [ready]=await db.query("SELECT e.*,j.response_json FROM meta_attendance_jobs j JOIN meta_attendance_events e ON e.event_key=j.event_key WHERE j.status='ready' ORDER BY e.id LIMIT 1");
      if(ready.length){const row={...ready[0],event:json(ready[0].normalized_event)};await sendReady(row,json(row.response_json),db);return;}
      const [pending]=await db.query(`SELECT e.* FROM meta_attendance_events e LEFT JOIN meta_attendance_jobs j ON j.event_key=e.event_key
        WHERE e.id>? AND e.surface='dm' AND e.event_type='message' AND e.status='captured' AND j.event_key IS NULL
        AND e.received_at<DATE_SUB(CURRENT_TIMESTAMP(3),INTERVAL ${BURST_WAIT_SECONDS} SECOND) ORDER BY e.id LIMIT 1`,[r.activation_event_id]);
      if(!pending.length)return;
      const row={...pending[0],event:json(pending[0].normalized_event)},event=row.event;
      const key=await ensureConversation(event,db);
      const [insert]=await db.query("INSERT IGNORE INTO meta_attendance_jobs(event_key,conversation_hash,inbox_id,status) VALUES (?,?,?,'planning')",[event.eventKey,key,row.id]);
      if(!insert.affectedRows)return;
      if(!await canSend(row,{},db)){await db.query("UPDATE meta_attendance_jobs SET status='suppressed',error_code='paused_stale_or_disabled' WHERE event_key=?",[event.eventKey]);return;}
      // Group bursts in the event's text using the canonical inbox; newer messages cancel this attempt before send.
      let response, payjoyImage;
      const images=(Array.isArray(event.attachments)?event.attachments:[]).filter(a=>a.type==='image');
      const audios=(Array.isArray(event.attachments)?event.attachments:[]).filter(a=>a.type==='audio');
      let metaAudio;
      const fallback=text=>({eventKey:event.eventKey,conversationKey:event.conversationKey,messages:[{type:'text',text}]});
      // Empty image metadata follows the canonical reader's unavailable branch.
      // It clears a previous approval instead of letting a later question reuse it.
      if(images.length>1)payjoyImage={data:'',mimeType:''};
      else if(images.length===1){
        const downloaded=await media.download({event,attachment:images[0]});
        if(downloaded.ok)payjoyImage={data:downloaded.data,mimeType:downloaded.mimeType};
        else payjoyImage={data:'',mimeType:''};
      }
      // paridade-canais-v1: áudio vai para a mesma transcrição do WhatsApp no n8n.
      if(!images.length&&audios.length===1){
        const downloaded=await media.download({event,attachment:audios[0]});
        if(downloaded.ok)metaAudio={data:downloaded.data,mimeType:downloaded.mimeType,fileName:downloaded.fileName};
        else response=fallback(AUDIO_FALLBACK_TEXT);
      }
      if(!response&&!payjoyImage&&!metaAudio&&!String(event.text||'').trim())response=fallback('Recebi seu arquivo 😊 Para eu conferir direitinho por aqui, pode me mandar sua dúvida também em texto?');
      if(!response){
        // Recheck after network download: a manual answer/newer event must stop OCR too.
        if(!await canSend(row,{},db)){
          await db.query("UPDATE meta_attendance_jobs SET status='suppressed',error_code='paused_stale_or_disabled' WHERE event_key=?",[event.eventKey]);return;
        }
        const result=await fetchImpl(config.n8nUrl,{method:'POST',headers:{'Content-Type':'application/json','x-mdv-meta-key':config.n8nKey},
          // Signed CDN URLs stay in the trusted inbox; n8n receives only the bounded image.
          body:JSON.stringify({metaAttendance:{...event,attachments:undefined},...(payjoyImage?{payjoyImage}:{}),...(metaAudio?{metaAudio}:{}),conversationEventVersion:ms(row.received_at)*1000+Number(row.id)%1000}),
          signal:AbortSignal.timeout(150000),redirect:'error'});
        if(!result.ok)throw Error('engine_unavailable');
        response=await result.json();normalizeResponse(response,event);
      }
      await db.query("UPDATE meta_attendance_jobs SET status='ready',response_json=? WHERE event_key=? AND status='planning'",[JSON.stringify(response),event.eventKey]);
      await sendReady(row,response,db);
    }catch{
      // No customer payloads or upstream exceptions enter logs.
      if(locked)await db.query("UPDATE meta_attendance_jobs SET status='failed',error_code='engine_or_storage_failed' WHERE status='planning'").catch(()=>{});
    }finally{if(locked)await db.query("SELECT RELEASE_LOCK('mdv.meta.attendance.worker')").catch(()=>{});db.release();}
  }
  return {operate,tick,context,canSend,normalizeResponse,scheduleFollowups,runDueFollowups};
}
module.exports={createMetaAttendanceReplies,setOnTextSent,replyConfig,eligibleEvent,normalizeResponse,splitMetaText,AUDIO_FALLBACK_TEXT,FOLLOWUP_KINDS,BURST_WAIT_SECONDS,AUTO_REPLY_SECONDS};
