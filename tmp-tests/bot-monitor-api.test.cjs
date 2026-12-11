const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createBotMonitorApi, summarizeConversations, findDuplicates, responseTimes, clampHours, parseAgentCommand } = require('../services/botMonitorApi.cjs');
const { patch } = require('../scripts/deploy-bot-monitor.cjs');

const KEY = 'm'.repeat(40);

test('monitor: chave obrigatória e longa; sem MDV_MONITOR_KEY a rota fica desligada', () => {
  const api = createBotMonitorApi({ pool: {}, key: KEY, fetchImpl: null });
  assert.equal(api.authorize({ 'x-agent-key': KEY }), true);
  assert.equal(api.authorize({ 'x-agent-key': 'errada' }), false);
  assert.equal(api.authorize({}), false);
  assert.equal(createBotMonitorApi({ pool: {}, key: '' }).authorize({ 'x-agent-key': '' }), false);
  assert.equal(createBotMonitorApi({ pool: {}, key: 'curta' }).authorize({ 'x-agent-key': 'curta' }), false);
});

test('janela de horas fica entre 1 e 48 (padrão 24)', () => {
  assert.equal(clampHours(undefined), 24);
  assert.equal(clampHours('0'), 24);
  assert.equal(clampHours('6'), 6);
  assert.equal(clampHours('500'), 48);
});

const rows = [
  { remote_jid: '5587999990001@s.whatsapp.net', phone: '5587999990001', direction: 'inbound', message_text: 'tem capinha?', ts: 1000 },
  { remote_jid: '5587999990001@s.whatsapp.net', phone: '5587999990001', direction: 'outbound', message_text: 'Temos sim!', source_node: 'Controle Bot - Registrar Saida', ts: 1010 },
  { remote_jid: '5587999990001@s.whatsapp.net', phone: '5587999990001', direction: 'inbound', message_text: 'qual valor?', ts: 1100 },
  { remote_jid: '5587999990001@s.whatsapp.net', phone: '5587999990001', direction: 'inbound', message_text: '?', ts: 1200 },
  { remote_jid: '5587999990002@s.whatsapp.net', phone: '5587999990002', direction: 'inbound', message_text: 'oi', ts: 1300 },
  { remote_jid: '5587999990002@s.whatsapp.net', phone: '5587999990002', direction: 'outbound', message_text: 'Olá! Como posso ajudar?', ts: 1305 },
  { remote_jid: '5587999990002@s.whatsapp.net', phone: '5587999990002', direction: 'outbound', message_text: 'Olá! Como posso ajudar?', ts: 1330 },
  { remote_jid: '120363000@g.us', phone: null, direction: 'inbound', message_text: 'grupo', ts: 1400 },
];

test('resumo por conversa: conta o que o cliente mandou sem resposta e ignora grupos', () => {
  const list = summarizeConversations(rows);
  assert.equal(list.length, 2, 'grupo fica de fora');
  const a = list.find((c) => c.phone === '5587999990001');
  assert.equal(a.unanswered_in, 2);
  assert.equal(a.last_in_text, '?');
  assert.equal(a.last_out_at, 1010);
  const b = list.find((c) => c.phone === '5587999990002');
  assert.equal(b.unanswered_in, 0);
});

test('resposta repetida do robô em menos de 2 min vira suspeita de loop; marcador de mídia não conta', () => {
  const d = findDuplicates(rows);
  assert.equal(d.length, 1);
  assert.equal(d[0].gap_sec, 25);
  const midia = [
    { remote_jid: 'x', direction: 'outbound', message_text: '[Áudio enviado pelo atendente]', ts: 1 },
    { remote_jid: 'x', direction: 'outbound', message_text: '[Áudio enviado pelo atendente]', ts: 20 },
  ];
  assert.equal(findDuplicates(midia).length, 0);
});

test('nome do perfil vem da Evolution só para quem não tem nome, e fica guardado', async () => {
  const pedidos = [];
  const fetchImpl = async (url, opt) => { pedidos.push(JSON.parse(opt.body).where.remoteJid); return { json: async () => [{ pushName: 'Carla' }] }; };
  const pool = { async query(sql) {
    if (sql.includes('FROM n8n_bot_messages')) return [[{ remote_jid: 'j1', phone: '5587999990001', direction: 'inbound', message_text: 'oi', ts: 1 }]];
    if (sql.includes('n8n_bot_global_control')) return [[{ paused: 0 }]];
    return [[]];
  } };
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl, evolution: { url: 'https://e', key: 'k', instance: 'i' } });
  api.evolutionState = async () => ({});
  const s1 = await api.snapshot({});
  assert.equal(s1.conversations[0].contact_name, 'Carla');
  await api.snapshot({});
  assert.deepEqual(pedidos.filter((j) => j === 'j1').length, 1, 'cache evita pedir de novo');
});

test('tempo de resposta do robô usa a primeira mensagem do cliente até a próxima resposta', () => {
  const r = responseTimes(rows);
  assert.equal(r.samples, 2);
  assert.equal(r.p50_sec, 10);
  assert.equal(r.max_sec, 10);
});

test('snapshot junta controles, nome do cadastro e atendimentos abertos sem expor payload', async () => {
  const calls = [];
  const pool = { async query(sql, params) {
    calls.push(sql.replace(/\s+/g, ' '));
    if (sql.includes('FROM n8n_bot_messages')) return [rows];
    if (sql.includes('FROM n8n_bot_client_controls')) return [[{ remote_jid: '5587999990001@s.whatsapp.net', blocked: 0, handoff_until: 2000, human_handoff_by: 'loja' }]];
    if (sql.includes('FROM customers')) return [[{ name: 'João Silva', tail: '99990001' }]];
    if (sql.includes('FROM n8n_bot_handoffs')) return [[{ remote_jid: 'x@s.whatsapp.net', phone: '558700000000', status: 'open', requested_at: 900 }]];
    if (sql.includes('n8n_bot_global_control')) return [[{ paused: 0 }]];
    return [[]];
  } };
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl: null, now: () => 5000 * 1000 });
  const s = await api.snapshot({ horas: '12' });
  assert.equal(s.hours, 12);
  assert.equal(s.bot_paused, false);
  const a = s.conversations.find((c) => c.phone === '5587999990001');
  assert.equal(a.customer_name, 'João Silva');
  assert.equal(a.handoff_until, 2000);
  assert.equal(s.handoffs_open.length, 1);
  assert.ok(!JSON.stringify(s).includes('payload_json'));
  assert.ok(calls[0].includes("NOW() - INTERVAL ? HOUR"), 'janela pela hora do próprio MySQL');
  assert.ok(!calls.some((c) => /payload_json/.test(c)), 'não lê o payload bruto');
});

test('deploy: ganchos entram uma vez (rotas + comandos do admin), inclusive sobre a v1 já publicada', () => {
  const anchor = "require('./services/agentCostApi.cjs').registerAgentCostRoutes(fastify, { pool, manualCost: productManualCostVps });";
  const admin = "  const relayCommand = normalizeRelayCommand(req.body?.message || req.body?.command || '');\n  if (!identity || (!command.valid && !relayCommand)) return { handled: false, reply: '' };";
  const handoff = "  const handoffBy = String(body.handoffBy || 'whatsapp-manual').trim().slice(0, 120) || 'whatsapp-manual';\n";
  const log = '    return await insertN8nBotMessage(req.body || {});\n';
  const src = `a\n${anchor}\nb\n${admin}\nc\n${handoff}${log}`;
  const once = patch(src);
  assert.equal(patch(once), once, 'idempotente');
  assert.ok(once.includes("const botMonitorApiVps = require('./services/botMonitorApi.cjs').registerBotMonitorRoutes(fastify, { pool });"));
  assert.ok(once.indexOf('bot-monitor-commands-v1') > once.indexOf('const relayCommand'), 'comando antes do teste de comando válido');
  const v1 = `a\n${anchor}\n// bot-monitor-v1: x\nrequire('./services/botMonitorApi.cjs').registerBotMonitorRoutes(fastify, { pool });\nb\n${admin}\n${handoff}${log}`;
  const up = patch(v1);
  assert.equal(up.split('registerBotMonitorRoutes').length - 1, 1, 'v1 vira constante, sem registrar duas vezes');
  assert.throws(() => patch('sem gancho'), /anchor/);
});

test('o código do servidor no repositório registra a rota e os comandos do monitor', () => {
  for (const f of ['vps_server.js', 'vps_server.cjs']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.ok(src.includes("const botMonitorApiVps = require('./services/botMonitorApi.cjs').registerBotMonitorRoutes(fastify, { pool });"), f);
    assert.ok(src.includes('bot-monitor-commands-v1'), f);
    assert.ok(src.includes('bot-monitor-commands-v2'), f);
    assert.ok(src.includes('delivery-alert-v1'), f);
  }
});

test('comando "agentes ..." do admin: reconhece ações e ignora o resto', () => {
  assert.deepEqual(parseAgentCommand('agentes'), { action: 'status', target: '' });
  assert.deepEqual(parseAgentCommand('Agentes pausar Alertas'), { action: 'pausar', target: 'alertas' });
  assert.deepEqual(parseAgentCommand('agente aprovar 2'), { action: 'aprovar', target: '2' });
  assert.equal(parseAgentCommand('agentes vendem muito?'), null);
  assert.equal(parseAgentCommand('pausar'), null);
});

// bot-monitor-manutencao-v1 (07/12/2026): "agentes manutencao n8n 10 deploy" / "agentes manutencao fim n8n" vão para o painel
// (aviso de manutenção ao Doutor Davi); o motivo mantém maiúsculas; "manutenção" com acento vira a mesma ação.
test('comando "agentes manutencao": sistema, minutos e motivo; fim; com acento; texto livre não vira comando', () => {
  assert.deepEqual(parseAgentCommand('agentes manutencao n8n 2 teste'), { action: 'manutencao', target: 'n8n 2 teste' });
  assert.deepEqual(parseAgentCommand('Agentes manutenção n8n 10 Deploy do Workflow'), { action: 'manutencao', target: 'n8n 10 Deploy do Workflow' });
  assert.deepEqual(parseAgentCommand('agentes manutencao fim n8n'), { action: 'manutencao', target: 'fim n8n' });
  assert.deepEqual(parseAgentCommand('agentes manutencao'), { action: 'manutencao', target: '' });
  assert.equal(parseAgentCommand('a manutenção do n8n acabou?'), null);
  assert.equal(parseAgentCommand('manutencao n8n 10'), null, 'sem "agentes" não é comando');
  assert.equal(parseAgentCommand(`agentes manutencao n8n 10 ${'x'.repeat(400)}`).target.length, 200, 'motivo cortado em 200');
});

test('fila de comandos: grava, entrega uma vez e marca como lido', async () => {
  const sqls = [];
  const pool = { async query(sql, params) {
    sqls.push([sql.replace(/\s+/g, ' '), params]);
    if (sql.startsWith('SELECT id, action')) return [[{ id: 7, action: 'pausar', target: 'alertas', at: 10 }]];
    return [{ affectedRows: 1 }];
  } };
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl: null });
  const r = await api.enqueueCommand({ command: { action: 'pausar', target: 'alertas' }, admin: { phone: '+55 87 99624-0000' } });
  assert.equal(r.handled, true);
  assert.match(r.reply, /pausar alertas/);
  const c = await api.commands();
  assert.deepEqual(c.commands, [{ id: 7, action: 'pausar', target: 'alertas', at: 10 }]);
  assert.ok(sqls.some(([q, p]) => q.startsWith('UPDATE agent_monitor_commands SET consumed_at') && p[0][0] === 7));
  assert.ok(sqls.some(([q]) => q.includes('CREATE TABLE IF NOT EXISTS agent_monitor_commands')));
});

test('produtos: busca por termo, centavos viram reais, promoção só dentro do prazo, e o estoque', async () => {
  const pool = { async query(sql, params) {
    assert.match(sql, /status = 'active'/);
    assert.equal(params[0], '%redmi 15%');
    return [[{ id: 'p1', name: 'Redmi 15C 128GB', sku: 'R15', price_retail: '99900.00', price_promo: '89900', promo_start: '2026-01-01', promo_end: '2026-12-31', stock_quantity: 3 },
      { id: 'p2', name: 'Redmi 15 256GB', sku: 'R15B', price_retail: '129900.00', price_promo: '100', promo_start: '2025-01-01', promo_end: '2025-02-01', stock_quantity: 0 }]];
  } };
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl: null, now: () => Date.parse('2026-11-21') });
  const r = await api.products({ q: 'redmi 15' });
  assert.deepEqual(r.products.map((p) => [p.sku, p.price, p.promo_price, p.stock]), [['R15', 999, 899, 3], ['R15B', 1299, null, 0]]);
});

test('produtos: traz a variação (memória e cor) e nunca IMEI ou serial', async () => {
  let sqlVisto = '';
  const pool = { async query(sql) {
    sqlVisto = sql;
    return [[{ id: 'x', name: 'Poco X8 Pro 5G', sku: 'PX8', price_retail: '266000.00', stock_quantity: 1, cor: 'Branco', ram: '8GB', armazenamento: '256GB' },
      { id: 'y', name: 'Capa Poco', sku: 'CP', price_retail: '1490.00', stock_quantity: 2, cor: null, ram: null, armazenamento: null }]];
  } };
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl: null });
  const r = await api.products({ q: 'poco x8 pro' });
  assert.equal(r.products[0].variant, '8GB/256GB Branco');
  assert.equal(r.products[1].variant, null);
  assert.ok(!/imei|serial/i.test(sqlVisto), 'não lê IMEI nem serial');
  assert.ok(!/imei|serial/i.test(JSON.stringify(r)));
});

test('conversa: separa cliente, robô e equipe, em ordem', async () => {
  const pool = { async query() { return [[
    { direction: 'outbound', message_text: 'Oi! Vou chamar alguém', source_node: 'whatsapp-manual-handoff', ts: 3 },
    { direction: 'outbound', message_text: 'Temos sim', source_node: 'Controle Bot - Registrar Saida', ts: 2 },
    { direction: 'inbound', message_text: 'tem capa?', ts: 1 }]]; } };
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl: null });
  const r = await api.conversation({ jid: 'x@s.whatsapp.net' });
  assert.deepEqual(r.messages.map((m) => m.from), ['cliente', 'robo', 'equipe']);
  await assert.rejects(api.conversation({}), /não informada/);
});

test('fechar atendimentos antigos: no mínimo 2 h e conta os fechados', async () => {
  let got;
  const pool = { async query(sql, params) { got = [sql, params]; return [{ affectedRows: 5 }]; } };
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl: null });
  assert.deepEqual(await api.closeHandoffs({ older_than_hours: 1 }), { ok: true, closed: 5, older_than_hours: 2 });
  assert.match(got[0], /status = 'open' AND requested_at < UTC_TIMESTAMP\(\) - INTERVAL \? HOUR/);
});

test('mensagem ao cliente: só para conversa recente e registra como do agente', async () => {
  const sqls = [];
  const pool = { async query(sql, params) { sqls.push(sql); if (sql.startsWith('SELECT phone')) return [params[0] === 'ok@s.whatsapp.net' ? [{ phone: '5587' }] : []]; return [{}]; } };
  const envios = [];
  const fetchImpl = async (url, opt) => { envios.push(JSON.parse(opt.body)); return { ok: true, json: async () => ({ key: { id: 'W1' } }) }; };
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl, evolution: { url: 'https://e', key: 'k', instance: 'bot' } });
  await assert.rejects(api.sendToCustomer({ remote_jid: 'velho@s.whatsapp.net', text: 'oi' }), /7 dias/);
  await assert.rejects(api.sendToCustomer({ remote_jid: 'g@g.us', text: 'oi' }), /inválido/);
  // bot-focus-offer-v1: texto que não é oferta de um aparelho não grava foco (e não mexe no banco)
  assert.deepEqual(await api.sendToCustomer({ remote_jid: 'ok@s.whatsapp.net', text: 'Oi!' }), { ok: true, foco: { gravado: false, motivo: 'não é oferta de um aparelho' } });
  assert.deepEqual(envios, [{ number: 'ok', text: 'Oi!' }]);
  assert.ok(sqls.some((q) => q.includes("'agente-servidor-aprovado'")));
});

test('alerta: manda para os admins ativos, segura repetição e respeita limite por hora', async () => {
  const envios = [];
  const fetchImpl = async (url, opt) => { envios.push({ url, body: JSON.parse(opt.body) }); return { ok: true, json: async () => ({}) }; };
  const pool = { async query(sql) { assert.match(sql, /n8n_bot_admin_numbers WHERE active = 1/); return [[{ phone: '+55 87 99624-0000' }, { phone: '5587996240000' }]]; } };
  let t = 0;
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl, evolution: { url: 'https://e', key: 'k', instance: 'bot' }, now: () => t });
  const r = await api.alert({ text: 'Evolution caiu' });
  assert.deepEqual([r.ok, r.sent, envios.length], [true, 1, 1], 'mesmo número em formatos diferentes vira um só');
  assert.match(envios[0].url, /message\/sendText\/bot$/);
  assert.equal(envios[0].body.number, '5587996240000');
  assert.equal((await api.alert({ text: 'Evolution caiu' })).skipped, 'repetido');
  t = 21 * 60e3;
  assert.equal((await api.alert({ text: 'Evolution caiu' })).sent, 1, 'depois de 20 min pode repetir');
  for (let i = 0; i < 40; i++) await api.alert({ text: `x${i}` });
  assert.equal((await api.alert({ text: 'mais um' })).skipped, 'limite_hora');
  await assert.rejects(api.alert({ text: '  ' }), /vazio/);
});

test('bot-monitor-commands-v2: formas curtas do admin e motivo da recusa', () => {
  const { parseAgentCommand: p } = require('../services/botMonitorApi.cjs');
  assert.deepEqual(p('17 aprovar'), { action: 'aprovar', target: '17' });
  assert.deepEqual(p('aprovar 17'), { action: 'aprovar', target: '17' });
  assert.deepEqual(p('agentes aprovar 17'), { action: 'aprovar', target: '17' });
  assert.deepEqual(p('16 reprovar, se o cliente pediu celular não vamos mostrar capas'), { action: 'recusar', target: '16 se o cliente pediu celular não vamos mostrar capas' });
  assert.deepEqual(p('#16 recusa'), { action: 'recusar', target: '16' });
  assert.deepEqual(p('agentes pausar Alertas'), { action: 'pausar', target: 'alertas' });
  for (const t of ['17', 'aprova o 17?', 'Boa tarde', '2 reais', 'quero aprovar o crédito']) assert.equal(p(t), null, t);
});

test('bot-monitor-commands-v2: comando digitado pela loja na conversa do admin entra na fila', () => {
  const { patch, HANDOFF_MARK } = require('../scripts/deploy-bot-monitor.cjs');
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'vps_server.js'), 'utf8');
  const out = patch(src);
  assert.ok(out.includes(HANDOFF_MARK));
  assert.equal(patch(out), out);
  const i = out.indexOf(HANDOFF_MARK);
  assert.ok(out.indexOf("const handoffBy = String(body.handoffBy", i - 400) < i);
  assert.ok(out.indexOf('INSERT INTO n8n_bot_client_controls', i) > i, 'antes de abrir atendimento humano');
});

test('delivery-alert-v1: "vamos chamar um motoboy" avisa o admin com nome, número e o pedido; o resto não', async () => {
  const sent = [];
  const pool = { query: async (sql) => {
    if (/FROM n8n_bot_admin_numbers/.test(sql)) return [[{ phone: '5587996246812' }]];
    if (/contact_name, message_text/.test(sql)) return [[{ contact_name: 'Daniel', message_text: 'vc entrega hj' }]];
    return [[]];
  } };
  const fetchImpl = async (url, opt) => { sent.push(JSON.parse(opt.body)); return { ok: true, json: async () => ({}) }; };
  const api = createBotMonitorApi({ pool, key: 'k'.repeat(32), fetchImpl, evolution: { url: 'https://e', key: 'k', instance: 'i' } });
  const r = await api.deliveryAlertFromLog({ direction: 'outbound', remoteJid: '558781026485@s.whatsapp.net', message: 'Vamos chamar um motoboy para fazer a sua entrega e já já te confirmo, tá bom? 😊🛵' });
  assert.equal(r.sent, 1);
  assert.match(sent[0].text, /🛵 \*Entrega esperando você\*\nCliente: Daniel · \(87\) 8102-6485\nPediu: "vc entrega hj"/);
  assert.match(sent[0].text, /https:\/\/wa\.me\/558781026485/);
  assert.equal((await api.deliveryAlertFromLog({ direction: 'outbound', remoteJid: 'x@s.whatsapp.net', message: 'Qual é o bairro?' })).skipped, 'texto');
  assert.equal((await api.deliveryAlertFromLog({ direction: 'inbound', remoteJid: 'x@s.whatsapp.net', message: 'chamar um motoboy' })).skipped, 'direcao');
  assert.equal(sent.length, 1);
});

// alert-surrogate-v1: meio emoji não vai para a Evolution.
test('alerta sem meio emoji', async () => {
  const corpos = [];
  const pool = { query: async (sql) => (/n8n_bot_admin_numbers/.test(sql) ? [[{ phone: '5587999990000' }]] : [[]]) };
  const api = createBotMonitorApi({ pool, key: KEY, evolution: { url: 'https://evo.test', key: 'k', instance: 'i' },
    fetchImpl: async (url, opt) => { corpos.push(JSON.parse(opt.body)); return { ok: true, json: async () => ({}) }; } });
  const r = await api.alert({ text: 'lista 📱 ok 📱'.slice(0, 7) + ' fim' });
  assert.equal(r.ok, true);
  assert.equal(corpos[0].text, 'lista  fim');
});

// agent-groups-v1 (02/12/2026): avisos dos agentes no grupo do setor
function apiGrupos({ jids = {}, falhaGrupo = false } = {}) {
  const envios = [];
  const sqls = [];
  const pool = { async query(sql, params) {
    sqls.push(sql);
    if (/CREATE TABLE IF NOT EXISTS agent_monitor_groups/.test(sql)) return [[]];
    if (/FROM agent_monitor_groups/.test(sql)) return [jids[params[0]] ? [{ group_jid: jids[params[0]] }] : []];
    if (/n8n_bot_admin_numbers/.test(sql)) return [[{ phone: '5587999990000' }]];
    throw new Error(`sql inesperado: ${sql}`);
  } };
  const fetchImpl = async (url, opt) => { const b = JSON.parse(opt.body); envios.push(b); return { ok: !(falhaGrupo && /@g\.us$/.test(b.number)), json: async () => ({}) }; };
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl, divisorDelayMs: 0, evolution: { url: 'https://e', key: 'k', instance: 'bot' } });
  return { api, envios, sqls };
}

// divisor-separado-v1 (05/12/2026): o aviso vai sem o divisor e o divisor vai logo depois, numa mensagem só dele.
test('agent-groups-v1: com grupo configurado vai só no grupo; divisor numa mensagem separada', async () => {
  const { api, envios } = apiGrupos({ jids: { atendimento: '120363000000000001@g.us' } });
  const r = await api.alert({ text: 'Cliente esperando', grupo: 'atendimento' });
  assert.deepEqual([r.ok, r.sent, r.grupo], [true, 1, 'atendimento']);
  assert.deepEqual(envios, [
    { number: '120363000000000001@g.us', text: 'Cliente esperando' },
    { number: '120363000000000001@g.us', text: '----------------------------' },
  ]);
});

test('divisor-separado-v1: a Clara guarda o texto do aviso (sem divisor) e o id da mensagem principal', async () => {
  const envios = [];
  const pool = { async query(sql) {
    if (/CREATE TABLE IF NOT EXISTS agent_monitor_groups/.test(sql)) return [[]];
    if (/FROM agent_monitor_groups/.test(sql)) return [[{ group_jid: '120363000000000002@g.us' }]];
    throw new Error(`sql inesperado: ${sql}`);
  } };
  const fetchImpl = async (url, opt) => { const b = JSON.parse(opt.body); envios.push(b.text); return { ok: true, json: async () => ({ key: { id: b.text === '----------------------------' ? 'ID-DIV' : 'ID-AVISO' } }) }; };
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl, divisorDelayMs: 0, evolution: { url: 'https://e', key: 'k', instance: 'bot' } });
  const guardados = [];
  api.onGroupSent = async (x) => { guardados.push(x); };
  await api.alert({ text: 'Proposta #7: corrigir estoque', grupo: 'sistema' });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(envios, ['Proposta #7: corrigir estoque', '----------------------------']);
  assert.deepEqual(guardados, [{ jid: '120363000000000002@g.us', text: 'Proposta #7: corrigir estoque', textoNumerado: 'Proposta #7: corrigir estoque', id: 'ID-AVISO', divisorId: 'ID-DIV' }]); // grupo-limpeza-v1: + id do divisor
});

test('divisor-separado-v1: aviso que falhou no grupo não manda divisor e cai no privado', async () => {
  const t = apiGrupos({ jids: { sistema: '120363000000000002@g.us' }, falhaGrupo: true });
  const r = await t.api.alert({ text: 'b2', grupo: 'sistema' });
  assert.deepEqual(t.envios.map((e) => e.text), ['b2', 'b2']);
  assert.deepEqual([r.sent, r.fallback], [1, 'privado']);
});

test('agent-groups-v1: privado=true vai no grupo e também nos admins (texto sem divisor no privado)', async () => {
  const { api, envios } = apiGrupos({ jids: { sistema: '120363000000000002@g.us' } });
  const r = await api.alert({ text: 'Login estranho', grupo: 'sistema', privado: true });
  assert.equal(r.sent, 2);
  assert.deepEqual(envios.map((e) => e.number), ['120363000000000002@g.us', '120363000000000002@g.us', '5587999990000']);
  assert.deepEqual(envios.map((e) => e.text), ['Login estranho', '----------------------------', 'Login estranho']);
});

test('agent-groups-v1: grupo sem jid ou que falhou cai no privado; setor desconhecido é ignorado', async () => {
  let t = apiGrupos();
  let r = await t.api.alert({ text: 'a', grupo: 'sistema' });
  assert.deepEqual([r.ok, r.grupo, r.fallback, t.envios[0].number], [true, null, 'privado', '5587999990000']);
  t = apiGrupos({ jids: { sistema: '120363000000000002@g.us' }, falhaGrupo: true });
  r = await t.api.alert({ text: 'b', grupo: 'sistema' });
  assert.deepEqual(t.envios.map((e) => e.number), ['120363000000000002@g.us', '5587999990000']);
  assert.equal(r.sent, 1);
  t = apiGrupos({ jids: { vendas: '120363000000000003@g.us' } });
  r = await t.api.alert({ text: 'c', grupo: 'vendas' });
  assert.deepEqual(t.envios.map((e) => e.number), ['5587999990000']);
  assert.ok(!t.sqls.some((s) => /agent_monitor_groups/.test(s)), 'sem setor válido nem consulta a tabela');
  assert.equal(r.grupo, undefined);
});

test('bot-monitor-ajustar-v1: "agentes ajustar 183: …" chega ao painel com o texto inteiro e as maiúsculas', () => {
  const { parseAgentCommand: p } = require('../services/botMonitorApi.cjs');
  assert.deepEqual(p('agentes ajustar 183: Calcule a parcela de 6X'), { action: 'ajustar', target: '183: Calcule a parcela de 6X' });
  assert.deepEqual(p('Agente ajustar #183 - troque para 6x\ne diga o total'), { action: 'ajustar', target: '#183 - troque para 6x e diga o total' });
  const longo = `183: ${'a'.repeat(450)}`;
  assert.equal(p(`agentes ajustar ${longo}`).target, longo, 'pedido longo (até 600) não é cortado nem ignorado');
  assert.deepEqual(p('agentes pausar Alertas'), { action: 'pausar', target: 'alertas' }, 'os outros continuam iguais');
  assert.equal(p('ajustar 183'), null);
});

// grupo-kits-v1 (09/12/2026): propostas de kit e combo vão no grupo 🎁 Kits e Combos MdV
test('grupo-kits-v1: grupo kits configurado recebe o aviso', async () => {
  const { api, envios } = apiGrupos({ jids: { kits: '120363000000000009@g.us' } });
  const r = await api.alert({ text: 'Proposta #300: kit 2', grupo: 'kits' });
  assert.deepEqual([r.ok, r.sent, r.grupo], [true, 1, 'kits']);
  assert.equal(envios[0].number, '120363000000000009@g.us');
});

test('attr-opcao-v1: "383 2" / "#383 2 5" / "383 opção 1" viram o comando opcao; decisão continua igual', () => {
  const { parseAgentCommand } = require('../services/botMonitorApi.cjs');
  assert.deepEqual(parseAgentCommand('383 2'), { action: 'opcao', target: '383 2' });
  assert.deepEqual(parseAgentCommand('#383 2 5'), { action: 'opcao', target: '383 2 5' });
  assert.deepEqual(parseAgentCommand('383 opção 1'), { action: 'opcao', target: '383 1' });
  assert.deepEqual(parseAgentCommand('17 aprovar'), { action: 'aprovar', target: '17' });
  assert.equal(parseAgentCommand('2'), null);
});

test('attr-opcao-v1: "#322 coaxial" é valor escrito; "#16 recusa" continua decisão', () => {
  const { parseAgentCommand } = require('../services/botMonitorApi.cjs');
  assert.deepEqual(parseAgentCommand('#322 coaxial'), { action: 'opcao', target: '322 =coaxial' });
  assert.deepEqual(parseAgentCommand('#16 recusa'), { action: 'recusar', target: '16' });
  assert.equal(parseAgentCommand('322 coaxial'), null, 'sem # não pega conversa comum');
});

test('telegram-pendencias-v1: com o Telegram pareado, o Precisa de você vai inteiro para o bot e o WhatsApp leva só o aviso curto (1 a cada 30 min)', async () => {
  const envios = [];
  const pool = { async query(sql) {
    if (/CREATE TABLE IF NOT EXISTS agent_monitor_groups/.test(sql)) return [[]];
    if (/FROM agent_monitor_groups/.test(sql)) return [[{ group_jid: '120363000000000009@g.us' }]];
    throw new Error(`sql inesperado: ${sql}`);
  } };
  let agora = 1_000_000;
  const fetchImpl = async (url, opt) => { const b = JSON.parse(opt.body); envios.push(b.text); return { ok: true, json: async () => ({ key: { id: 'X' } }) }; };
  const api = createBotMonitorApi({ pool, key: KEY, fetchImpl, divisorDelayMs: 0, now: () => agora, evolution: { url: 'https://e', key: 'k', instance: 'bot' } });
  const noTelegram = [];
  api.telegram = { ativo: async () => true, pendencia: async (t, o) => { noTelegram.push(t); return { ok: true, sent: 1 }; }, link: async () => 'https://t.me/mdv_agentes_bot' };
  const r1 = await api.alert({ text: 'Nova proposta #587\nDescrição precisa de ajuda', grupo: 'precisa' });
  assert.equal(r1.ok, true);
  assert.equal(noTelegram[0], 'Nova proposta #587\nDescrição precisa de ajuda');
  assert.match(envios[0], /Pendência nova no Telegram/);
  assert.match(envios[0], /#587/);
  assert.match(envios[0], /https:\/\/t\.me\/mdv_agentes_bot/);
  const antes = envios.length;
  agora += 60e3;
  const r2 = await api.alert({ text: 'Nova proposta #588\nOutra', grupo: 'precisa' });
  assert.deepEqual([r2.ok, r2.grupo], [true, 'telegram']);
  assert.equal(envios.length, antes, 'dentro de 30 min não manda outro aviso no WhatsApp');
  assert.equal(noTelegram.length, 2);
  agora += 31 * 60e3;
  await api.alert({ text: 'Nova proposta #589\nMais uma', grupo: 'precisa' });
  assert.ok(envios.length > antes, 'depois de 30 min manda de novo');
  // telegram-analisar-v1: resposta de comando que deu certo não vai; erro/ajuste vai para o Telegram
  const nT = noTelegram.length; const nW = envios.length;
  const ok = await api.alert({ text: 'Resposta do comando (16:30)\n\n✅\nAprovada #636: x', grupo: 'precisa' });
  assert.equal(ok.skipped, 'resposta_ok'); assert.equal(noTelegram.length, nT); assert.equal(envios.length, nW);
  agora += 60e3;
  await api.alert({ text: 'Resposta do comando (16:31)\n\n✏️ Antônio refez a #642 (versão 2)', grupo: 'precisa' });
  assert.equal(noTelegram.length, nT + 1);
    // telegram-menu-v1: a situação dos agentes (resposta do /agentes) vai só para o Telegram
  const nW3 = envios.length; const nT3 = noTelegram.length;
  const st = await api.alert({ text: 'Resposta do comando (18:30)\n\n✅ Débora\n\nNada para aprovar.', grupo: 'precisa' });
  assert.equal(st.skipped, 'status'); assert.equal(noTelegram.length, nT3 + 1); assert.equal(envios.length, nW3);
  // telegram-resultados-v1: Resultados também vai para o bot e o WhatsApp leva o aviso curto (contagem própria de 30 min)
  const nW2 = envios.length;
  await api.alert({ text: '🚀 Descrição corrigida no ML (#663)\nhttps://x', grupo: 'resultados' });
  assert.equal(noTelegram.length, nT + 3);
  assert.match(envios[nW2], /Resultado novo no Telegram/);
  agora += 60e3;
  await api.alert({ text: '🚀 Publicado (#664)\nhttps://y', grupo: 'resultados' });
  assert.equal(envios.filter((t) => /Resultado novo no Telegram/.test(t)).length, 1, 'dentro de 30 min, só o Telegram');
  // outros grupos continuam iguais
  await api.alert({ text: 'Resultado #590 publicado', grupo: 'sistema' });
  assert.equal(envios.filter((t) => t === 'Resultado #590 publicado').length, 1);
});
