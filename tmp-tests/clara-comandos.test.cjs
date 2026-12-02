'use strict';
// clara-comandos-v1: 🗂️ Clara dos Comandos. Casos reais de 02/12/2026 (sem dados pessoais: nomes e números inventados).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { interpretar, acharCliente, lerEvento, createClara, PREFIX } = require('../services/claraComandos.cjs');
const { registerEvolutionWebhookRelay, groupJidOf } = require('../services/evolutionWebhookRelay.cjs');
const { patch, RELAY_NEW } = require('../scripts/deploy-clara-comandos.cjs');

const T0 = 1796230000; // 02/12/2026 ~14h (Recife)
const G_ATEND = '120363000000000001@g.us';
const G_FORA = '120363000000000099@g.us';
const ADMIN = '5587900000001@s.whatsapp.net';
const OUTRO = '5587900000002@s.whatsapp.net';
const C1 = { remote_jid: '5587988885382@s.whatsapp.net', phone: '5587988885382', contact_name: 'Joana' };
const C2 = { remote_jid: '5587977777426@s.whatsapp.net', phone: '5587977777426', contact_name: 'Bruna' };
const C3 = { remote_jid: '5587966665382@s.whatsapp.net', phone: '5587966665382', contact_name: 'Marta' };

const AVISO_RITA = '⏱️ *Rita da Resposta*\n• cliente Joana ...5382 espera há 60 min. Última: "E a garantia é de quantos meses"';
const AVISO_QUITERIA = '🔔 *Alice dos Alertas* · Atendimento (1 aviso)\n\n• 📝 *Quitéria da Qualidade*: Nova proposta #138: Robô errou com Bruna · 7426: Deixou sem resposta a pergunta sobre a entrega do aparelho após a aprovação pela PayJoy.\n  ➜ Responda "agentes aprovar 138" ou "agentes recusar 138"';

function montar({ recentes = [C1, C2], humanos = [], avisos = [], travado = false, ia = null, modo = 'ligada' } = {}) {
  const log = new Map();
  const pedidos = [];
  const store = {
    groups: async () => new Map([[G_ATEND, 'atendimento']]),
    saveGroupMessage: async (m) => { avisos.push({ grupo: m.grupo, id: m.id, text: m.texto, at: m.at }); },
    findGroupMessage: async (g, id) => avisos.find((a) => a.grupo === g && a.id === id) || null,
    findProposalNotice: async (n) => avisos.filter((a) => new RegExp(`#${n}(?!\\d)`).test(a.text)).sort((a, b) => b.at - a.at)[0] || null,
    lastNotice: async (g, since) => avisos.filter((a) => a.grupo === g && a.at >= since).sort((a, b) => b.at - a.at)[0] || null,
    claim: async (id) => (log.has(id) ? false : (log.set(id, { id }), true)),
    finish: async (id, f) => { log.set(id, { id, ...f, pendente_aberto: f.pendente ? 1 : 0 }); },
    pendingQuestion: async (g) => { const p = [...log.values()].reverse().find((r) => r.pendente_aberto); return p ? { id: p.id, pendente: p.pendente, contexto: p.citado, contexto_at: p.contextoAt } : null; },
    clearPending: async (id) => { log.get(id).pendente_aberto = 0; },
    recentClients: async () => recentes,
    lastInboundAt: async () => T0 - 3600,
    lastHumanReplyAfter: async (jid, since) => humanos.filter((h) => h.jid === jid && h.at > since).sort((a, b) => b.at - a.at)[0] || null,
    createRequest: async (p) => { pedidos.push(p); return pedidos.length; },
  };
  const out = { grupo: [], clientes: [], registros: [], bloqueios: [], comandos: [], log, pedidos };
  const clara = createClara({
    store, now: () => (T0 + 120) * 1000, mode: () => modo, logger: { warn() {}, error() {} },
    ai: ia || { ligada: false, frase: async () => null, classificar: async () => null },
    findAdmin: async (jid) => (jid === ADMIN ? { phone: '5587900000001', label: 'dono' } : null),
    sendGroup: async (jid, text) => { out.grupo.push({ jid, text }); },
    sendCustomer: async (c, text) => { out.clientes.push({ jid: c.remote_jid, text }); return { ok: true, waMessageId: `W${out.clientes.length}` }; },
    recordTeamReply: async (c, text, id) => { out.registros.push({ jid: c.remote_jid, text, id }); },
    setClientBlocked: async (c, blocked) => { out.bloqueios.push({ jid: c.remote_jid, blocked }); return true; },
    enqueueAgentCommand: async (command) => { out.comandos.push(command); },
    isLocked: async () => travado,
  });
  return { clara, out, avisos };
}

let seq = 0;
const evento = ({ texto, autor = ADMIN, grupo = G_ATEND, fromMe = false, citado = null, at = T0 + 100 }) => ({
  event: 'messages.upsert', instance: 'botmercadodovale',
  data: { key: { remoteJid: grupo, fromMe, id: `MSG${++seq}`, participant: autor }, pushName: 'x', messageTimestamp: at,
    message: citado ? { extendedTextMessage: { text: texto, contextInfo: { stanzaId: citado.id, quotedMessage: { conversation: citado.texto } } } } : { conversation: texto } },
});

test('lê o pedido: aspas vão exatas, "que ..." vira fala, aprovar/recusar/pausar/pedido', () => {
  assert.deepEqual(interpretar('Responda ao cliente "Garantia de 90 dias para Xiaomi e 1 ano para Realme"'),
    { acao: 'responder', texto: 'Garantia de 90 dias para Xiaomi e 1 ano para Realme', exato: true, nome: '' });
  const r = interpretar('Responda ao cliente, que toda venda da PayJoy tem que ser presencial na loja');
  assert.equal(r.acao, 'responder'); assert.equal(r.exato, false); assert.equal(r.texto, 'toda venda da PayJoy tem que ser presencial na loja');
  assert.equal(interpretar('responde a Bruna que chegou').nome, 'Bruna');
  assert.deepEqual(interpretar('aprova 138'), { acao: 'aprovar', proposta: 138 });
  assert.equal(interpretar('pode corrigir').acao, 'aprovar');
  assert.equal(interpretar('recusa').acao, 'recusar');
  assert.equal(interpretar('não aprova essa').acao, 'recusar');
  assert.equal(interpretar('pausa o robô pra esse cliente').acao, 'pausar');
  assert.equal(interpretar('reativa o robô').acao, 'reativar');
  assert.equal(interpretar('isso está errado, corrija').acao, 'pedido');
  assert.equal(interpretar('cria um relatório de vendas por vendedor').acao, 'pedido');
  assert.equal(interpretar('ok').acao, 'ignorar');
  assert.equal(interpretar('👍').acao, 'ignorar');
});

test('acha o cliente pelo aviso (final, nome, wa.me) e não chuta quando há mais de um', () => {
  assert.equal(acharCliente({ contexto: AVISO_RITA, recentes: [C1, C2] }).cliente.remote_jid, C1.remote_jid);
  assert.equal(acharCliente({ contexto: AVISO_QUITERIA, recentes: [C1, C2] }).cliente.remote_jid, C2.remote_jid);
  assert.equal(acharCliente({ contexto: 'Atender: https://wa.me/5587977777426', recentes: [C1, C2] }).cliente.remote_jid, C2.remote_jid);
  assert.equal(acharCliente({ contexto: AVISO_RITA, recentes: [C1, C3] }).ok, true, 'mesmo final, mas o nome Joana desempata');
  assert.equal(acharCliente({ contexto: 'cliente ...5382 espera', recentes: [C1, C3] }).motivo, 'varios');
  assert.equal(acharCliente({ contexto: 'Joana · 5382 e Bruna · 7426', recentes: [C1, C2] }).motivo, 'varios');
  assert.equal(acharCliente({ textoAdmin: 'responde o 7426', contexto: 'Joana · 5382 e Bruna · 7426', recentes: [C1, C2] }).cliente.remote_jid, C2.remote_jid, 'o final que o dono escreveu manda');
  assert.equal(acharCliente({ contexto: '', recentes: [C1] }).motivo, 'sem_pista');
});

test('caso real 1: respondeu à cliente certa com o texto exato e registrou como resposta da equipe', async () => {
  const { clara, out } = montar({ avisos: [{ grupo: G_ATEND, id: 'AV1', text: AVISO_RITA, at: T0 }] });
  const r = await clara.handleWebhook(evento({ texto: 'Responda ao cliente "Garantia de 90 dias para Xiaomi e 1 ano para Realme"' }));
  assert.equal(r.resultado, 'enviado');
  assert.deepEqual(out.clientes, [{ jid: C1.remote_jid, text: 'Garantia de 90 dias para Xiaomi e 1 ano para Realme' }]);
  assert.deepEqual(out.registros, [{ jid: C1.remote_jid, text: 'Garantia de 90 dias para Xiaomi e 1 ano para Realme', id: 'W1' }]);
  assert.equal(out.grupo.length, 1);
  assert.ok(out.grupo[0].text.startsWith(`${PREFIX}\n✅ Respondi a Joana (...5382): "Garantia de 90 dias`), out.grupo[0].text);
  assert.equal(out.grupo[0].jid, G_ATEND, 'responde no mesmo grupo');
});

test('caso real 2: proposta citada → frase curta para a cliente da proposta (sem IA: só o que o dono disse)', async () => {
  const { clara, out } = montar();
  await clara.handleWebhook(evento({ texto: 'Responda ao cliente, que toda venda da PayJoy tem que ser presencial na loja', citado: { id: 'AV2', texto: AVISO_QUITERIA } }));
  assert.deepEqual(out.clientes, [{ jid: C2.remote_jid, text: 'Toda venda da PayJoy tem que ser presencial na loja.' }]);
  assert.match(out.grupo[0].text, /Respondi a Bruna \(\.\.\.7426\)/);
});

test('com IA: usa a frase da IA, mas recusa se ela inventar número', async () => {
  const boa = montar({ ia: { ligada: true, frase: async () => 'Olá! Toda venda pela PayJoy precisa ser feita presencialmente na loja.', classificar: async () => null } });
  await boa.clara.handleWebhook(evento({ texto: 'Responda ao cliente, que toda venda da PayJoy tem que ser presencial na loja', citado: { id: 'AV2', texto: AVISO_QUITERIA } }));
  assert.equal(boa.out.clientes[0].text, 'Olá! Toda venda pela PayJoy precisa ser feita presencialmente na loja.');
  const { createClaraAi } = require('../services/claraComandos.cjs');
  const ai = createClaraAi({ apiKey: 'k', fetchImpl: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"texto":"Venda PayJoy só na loja, em até 2 dias."}' } }] }) }), logger: { warn() {} } });
  assert.equal(await ai.frase('toda venda da PayJoy tem que ser presencial na loja'), null, 'número inventado: volta para a frase sem IA');
});

test('não manda quando a conversa já teve resposta humana depois do aviso', async () => {
  const { clara, out } = montar({ avisos: [{ grupo: G_ATEND, id: 'AV1', text: AVISO_RITA, at: T0 }], humanos: [{ jid: C1.remote_jid, at: T0 + 60 }] });
  const r = await clara.handleWebhook(evento({ texto: 'Responda ao cliente "Garantia de 90 dias para Xiaomi e 1 ano para Realme"' }));
  assert.equal(r.resultado, 'ja_respondido');
  assert.equal(out.clientes.length, 0, 'nada ao cliente');
  assert.match(out.grupo[0].text, /já foi respondido às \d\d:\d\d/);
});

test('aprova a proposta citada pelo mesmo caminho do "agentes aprovar"', async () => {
  const { clara, out } = montar();
  await clara.handleWebhook(evento({ texto: 'pode corrigir', citado: { id: 'AV2', texto: AVISO_QUITERIA } }));
  assert.deepEqual(out.comandos, [{ action: 'aprovar', target: '138' }]);
  assert.match(out.grupo[0].text, /Aprovei a #138\.\nPorque você escreveu 'pode corrigir' respondendo ao aviso da #138\./);
  assert.match(out.grupo[0].text, /A proposta: #138 · Quitéria · Bruna ·7426: Deixou sem resposta/);
  assert.match(out.grupo[0].text, /Aprovando, o servidor de casa aplica a correção no robô/);
  const b = montar();
  await b.clara.handleWebhook(evento({ texto: 'recusa 138, cliente pediu celular não capa' }));
  assert.equal(b.out.comandos[0].action, 'recusar');
  assert.equal(b.out.comandos[0].target, '138 cliente pediu celular não capa');
  assert.match(b.out.grupo[0].text, /Motivo registrado: 'cliente pediu celular não capa'/);
});

test('ignora quem não é admin, outros grupos e as mensagens do próprio robô', async () => {
  const { clara, out, avisos } = montar();
  assert.equal((await clara.handleWebhook(evento({ texto: 'Responda ao cliente "oi"', autor: OUTRO }))).ignorado, 'nao_admin');
  assert.equal((await clara.handleWebhook(evento({ texto: 'Responda ao cliente "oi"', grupo: G_FORA }))).ignorado, 'grupo_fora');
  assert.equal((await clara.handleWebhook(evento({ texto: AVISO_RITA, fromMe: true }))).ignorado, 'robo');
  assert.equal((await clara.handleWebhook(evento({ texto: `${PREFIX}\n✅ Respondi...`, fromMe: true }))).ignorado, 'robo');
  assert.equal(avisos.length, 1, 'o aviso do robô vira contexto; a resposta da Clara não');
  assert.equal(out.grupo.length + out.clientes.length + out.comandos.length, 0);
});

test('cliente ambíguo: pergunta antes, e manda só depois que o dono diz qual', async () => {
  const { clara, out } = montar({ recentes: [C1, C3], avisos: [{ grupo: G_ATEND, id: 'AV3', text: '⏱️ *Rita da Resposta*\n• cliente ...5382 espera há 60 min', at: T0 }] });
  const r = await clara.handleWebhook(evento({ texto: 'Responda ao cliente "Já te chamo"' }));
  assert.equal(r.acao, 'perguntar');
  assert.equal(out.clientes.length, 0, 'na dúvida não manda');
  assert.match(out.grupo[0].text, /De qual cliente/);
  await clara.handleWebhook(evento({ texto: 'a Marta' }));
  assert.deepEqual(out.clientes, [{ jid: C3.remote_jid, text: 'Já te chamo' }], 'o nome que o dono deu desempata');
  const { clara: c2, out: o2 } = montar({ recentes: [C1, C3, C2], avisos: [{ grupo: G_ATEND, id: 'AV4', text: 'Joana · 5382 e Bruna · 7426 esperando', at: T0 }] });
  await c2.handleWebhook(evento({ texto: 'Responda ao cliente "Já te chamo"' }));
  assert.equal(o2.clientes.length, 0);
  await c2.handleWebhook(evento({ texto: '7426' }));
  assert.deepEqual(o2.clientes, [{ jid: C2.remote_jid, text: 'Já te chamo' }]);
});

test('registra pedido de correção na fila do dono (e vai para o Antônio quando é do robô)', async () => {
  const { clara, out } = montar();
  await clara.handleWebhook(evento({ texto: 'isso está errado, corrija', citado: { id: 'AV2', texto: AVISO_QUITERIA } }));
  assert.equal(out.pedidos.length, 1);
  assert.equal(out.pedidos[0].setor, 'atendimento');
  assert.equal(out.pedidos[0].paraAntonio, true);
  assert.match(out.pedidos[0].contexto, /proposta #138/);
  assert.match(out.grupo[0].text, /Anotei o pedido #1 .*Pedidos do dono.*Antônio Aplicador/s);
  assert.equal(out.clientes.length + out.comandos.length, 0, 'pedido não executa nada');
});

test('pausa o robô para o cliente do aviso; trava de emergência segura envio; mensagem repetida não roda duas vezes', async () => {
  const a = montar({ avisos: [{ grupo: G_ATEND, id: 'AV1', text: AVISO_RITA, at: T0 }] });
  await a.clara.handleWebhook(evento({ texto: 'pausa o robô pra ela' }));
  assert.deepEqual(a.out.bloqueios, [{ jid: C1.remote_jid, blocked: true }]);
  const b = montar({ travado: true, avisos: [{ grupo: G_ATEND, id: 'AV1', text: AVISO_RITA, at: T0 }] });
  const ev = evento({ texto: 'Responda ao cliente "oi"' });
  assert.equal((await b.clara.handleWebhook(ev)).resultado, 'travado');
  assert.equal(b.out.clientes.length, 0);
  assert.equal((await b.clara.handleWebhook(ev)).ignorado, 'repetido');
});

test('evento da Evolution: participante, citação e LID', () => {
  const ev = lerEvento(evento({ texto: 'oi', citado: { id: 'Q1', texto: 'aviso' } }));
  assert.equal(ev.grupo, G_ATEND); assert.equal(ev.citado.id, 'Q1'); assert.deepEqual(ev.autores, [ADMIN]);
  const lid = evento({ texto: 'oi' }); lid.data.key.participant = '123@lid'; lid.data.key.participantAlt = ADMIN;
  assert.deepEqual(lerEvento(lid).autores, [ADMIN, '123@lid'], 'número real primeiro');
  assert.equal(lerEvento({ event: 'messages.upsert', data: { key: { remoteJid: C1.remote_jid } } }), null, 'conversa privada não é da Clara');
});

test('relay: grupo nunca vai ao n8n e chega à Clara depois da resposta', async () => {
  const routes = {};
  const fastify = { post: (u, o, h) => { routes[u] = h; }, get() {} };
  const n8n = []; const clara = [];
  registerEvolutionWebhookRelay(fastify, { targetUrl: 'http://n8n', fetchImpl: async (u, o) => { n8n.push(o.body); return { ok: true }; }, onGroupEvent: async (b) => { clara.push(b); }, logger: { warn() {} } });
  const reply = { code() { return this; }, send(v) { return v; } };
  const r = await routes['/webhooks/evolution/whatsapp']({ body: evento({ texto: 'oi' }) }, reply);
  assert.deepEqual(r, { ok: true, relayed: false, group: true });
  await new Promise((resolve) => setImmediate(resolve)); await new Promise((resolve) => setImmediate(resolve));
  assert.equal(n8n.length, 0); assert.equal(clara.length, 1);
  await routes['/webhooks/evolution/whatsapp']({ body: { event: 'messages.upsert', data: { key: { remoteJid: C1.remote_jid }, message: { conversation: 'oi' } } } }, reply);
  assert.equal(n8n.length, 1, 'conversa privada segue igual para o n8n');
  assert.equal(groupJidOf({ event: 'messages.update', data: { remoteJid: G_ATEND, status: 'READ' } }), G_ATEND);
});

test('deploy: patch do server.js é idempotente e liga o relay à Clara', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'vps_server.js'), 'utf8');
  const out = patch(src);
  assert.equal(patch(out), out);
  assert.ok(out.includes('claraComandosVps.register(fastify);'));
  assert.ok(out.includes(RELAY_NEW));
  assert.ok(out.indexOf('const claraComandosVps') < out.indexOf('onGroupEvent: (body) => claraComandosVps.handleWebhook(body)'));
  const clara = fs.readFileSync(path.join(__dirname, '..', 'services', 'claraComandos.cjs'), 'utf8');
  assert.doesNotMatch(clara, /stock_quantity|UPDATE products|price_retail|publicar\(/, 'a Clara não mexe em estoque, preço nem publicação');
});

test('rotas do painel: só com a chave do monitor; status do pedido só novo/andamento/feito', async () => {
  const { createClaraServer } = require('../services/claraComandosServer.cjs');
  const sql = [];
  const pool = { query: async (q, p) => { sql.push(q); if (/^\s*UPDATE clara_owner_requests/.test(q)) return [{ affectedRows: p[4] === 7 ? 1 : 0 }]; return [[]]; } };
  const monitor = { authorize: (h) => h['x-agent-key'] === 'k', enqueueCommand: async () => ({}), trava: { estado: async () => ({ travado: false }) } };
  const server = createClaraServer({ pool, monitor, findAdminByIdentity: async () => null, sendText: async () => ({ ok: true }), call: async () => ({ status: 200 }), logger: { warn() {}, error() {} } });
  const routes = {};
  server.register({ get: (u, h) => { routes[`GET ${u}`] = h; }, post: (u, h) => { routes[`POST ${u}`] = h; } });
  assert.deepEqual(Object.keys(routes).sort(), ['GET /agent/monitor/clara/historico', 'GET /agent/monitor/clara/pedidos', 'GET /agent/monitor/clara/status', 'POST /agent/monitor/clara/pedidos/:id']);
  const reply = () => ({ code(c) { this.c = c; return this; }, send(v) { return { c: this.c, ...v }; }, header() {} });
  assert.equal((await routes['GET /agent/monitor/clara/pedidos']({ headers: {}, query: {} }, reply())).c, 401);
  assert.equal((await routes['POST /agent/monitor/clara/pedidos/:id']({ headers: { 'x-agent-key': 'k' }, params: { id: '7' }, body: { status: 'apagado' } }, reply())).c, 400);
  assert.deepEqual(await routes['POST /agent/monitor/clara/pedidos/:id']({ headers: { 'x-agent-key': 'k' }, params: { id: '7' }, body: { status: 'andamento', por: 'coordenador' } }, reply()), { ok: true, id: 7 });
  assert.equal((await routes['POST /agent/monitor/clara/pedidos/:id']({ headers: { 'x-agent-key': 'k' }, params: { id: '8' }, body: { status: 'feito' } }, reply())).c, 404);
  assert.ok(sql.some((q) => /CREATE TABLE IF NOT EXISTS clara_owner_requests/.test(q)));
  assert.ok(!sql.some((q) => /\b(DROP|TRUNCATE|ALTER)\b/i.test(q)), 'nada destrutivo');
});

// clara-explica-v1: caso real de 02/12 (clara_command_log id 1). O dono: "traga o porque recusaria".
const AVISO_142 = '🔔 *Alice dos Alertas* · Atendimento (1 aviso)\n\n• 📝 *Quitéria da Qualidade*: Nova proposta #142: Robô errou com Elaine · 0169: Ofereceu o Poco X8 Pro Verde, que está sem estoque.\n  📦 Prova (sistema): estoque 0';

test('caso real: "Reprovar 142" citando "reprovar #141" explica o porquê, o resumo e o efeito (ensaio)', async () => {
  const { clara, out } = montar({ modo: 'ensaio', avisos: [{ grupo: G_ATEND, id: 'AV142', text: AVISO_142, at: T0 - 600 }] });
  const r = await clara.handleWebhook(evento({ texto: 'Reprovar 142', citado: { id: 'X141', texto: 'reprovar #141' } }));
  assert.equal(r.acao, 'recusar'); assert.equal(r.proposta, 142); assert.equal(r.resultado, 'ensaio'); assert.equal(r.motivo, '');
  assert.equal(out.comandos.length, 0, 'ensaio não mexe na fila');
  const t = out.grupo[0].text;
  assert.ok(t.startsWith(`${PREFIX}\n🧪 (ensaio) Eu recusaria a #142.`), t);
  assert.match(t, /Porque você escreveu 'Reprovar 142' \(a mensagem citada fala da #141; vale o número que você escreveu\)\./);
  assert.match(t, /A proposta: #142 · Quitéria · Elaine ·0169: Ofereceu o Poco X8 Pro Verde, que está sem estoque\./);
  assert.match(t, /Recusando, a proposta sai da fila e a correção não vai para o robô\./);
  assert.match(t, /Você não deu motivo; registro sem motivo\./, 'sem motivo: não inventa');
});

test('reprovar/reprova = recusar, com motivo só quando o dono escreve um; sem aviso, diz que não achou', async () => {
  const { motivoDaRecusa, resumoProposta } = require('../services/claraComandos.cjs');
  for (const t of ['Reprovar 142', 'reprova 142', '142 reprovar', 'reprovado #142', 'agentes reprovar 142', 'recusa 142']) {
    assert.deepEqual([interpretar(t).acao, interpretar(t).proposta], ['recusar', 142], t);
    assert.equal(motivoDaRecusa(t), '', t);
  }
  assert.equal(motivoDaRecusa('reprova 142, o robô estava certo'), 'o robô estava certo');
  assert.equal(motivoDaRecusa('142 reprovar, se o cliente pediu celular não vamos mostrar capas'), 'se o cliente pediu celular não vamos mostrar capas');
  assert.equal(motivoDaRecusa('não aprova essa porque o preço mudou'), 'o preço mudou');
  assert.equal(resumoProposta(AVISO_142, 14), '', 'não confunde #14 com #142');
  const ligada = montar();
  await ligada.clara.handleWebhook(evento({ texto: 'reprova 142, o robô estava certo' }));
  assert.deepEqual(ligada.out.comandos, [{ action: 'recusar', target: '142 o robô estava certo' }]);
  assert.match(ligada.out.grupo[0].text, /🚫 Recusei a #142\.\nPorque você escreveu 'reprova 142, o robô estava certo'\.\nNão achei o aviso da #142 aqui; confira no painel/);
  assert.match(ligada.out.grupo[0].text, /Motivo registrado: 'o robô estava certo'/);
});

test('responder e pausar também dizem o porquê e o efeito', async () => {
  const a = montar({ avisos: [{ grupo: G_ATEND, id: 'AV1', text: AVISO_RITA, at: T0 }] });
  await a.clara.handleWebhook(evento({ texto: 'Responda ao cliente "Garantia de 90 dias"' }));
  assert.match(a.out.grupo[0].text, /Porque você escreveu 'Responda ao cliente "Garantia de 90 dias"'; Joana \(\.\.\.5382\) saiu do último aviso do grupo; o texto entre aspas vai igual\./);
  assert.match(a.out.grupo[0].text, /o robô fica 2 h sem falar com esse cliente/);
  const b = montar({ avisos: [{ grupo: G_ATEND, id: 'AV1', text: AVISO_RITA, at: T0 }] });
  await b.clara.handleWebhook(evento({ texto: 'pausa o robô pra ela' }));
  assert.match(b.out.grupo[0].text, /Porque você escreveu 'pausa o robô pra ela'; Joana \(\.\.\.5382\) saiu do último aviso do grupo\.\nPausado, o robô não responde esse cliente até você mandar reativar\./);
});

test('mensagem solta do número do robô (sem assinatura de agente) não vira aviso', async () => {
  const { clara, avisos } = montar();
  await clara.handleWebhook(evento({ texto: 'reprovar #141', fromMe: true }));
  assert.equal(avisos.length, 0);
  await clara.handleWebhook(evento({ texto: AVISO_142, fromMe: true }));
  assert.equal(avisos.length, 1);
});
