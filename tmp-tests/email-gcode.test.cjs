// email-gcode-v1: no grupo 📧 Email GCode, responder citando o aviso "✉️ E-mail <n>" vira resposta do e-mail (o painel envia).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createClara } = require('../services/claraComandos.cjs');

const G = '120363999@g.us';
function montar() {
  const fila = [], grupo = [], fim = [];
  const store = {
    groups: async () => new Map([[G, 'gcode']]), claim: async () => true, finish: async (id, f) => { fim.push(f); },
    apagarPorOk: async () => ({ ok: true, apagadas: 1 }), saveGroupMessage: async () => {},
  };
  const clara = createClara({ store, sendGroup: async (g, t) => { grupo.push(t); }, enqueueAgentCommand: async (c, a) => { fila.push({ c, a }); },
    findAdmin: async () => null, logger: { warn() {}, error() {} } });
  return { clara, fila, grupo, fim };
}
const evento = (texto, citado) => ({ event: 'messages.upsert', data: { key: { remoteJid: G, id: `M${Math.random()}`, fromMe: false, participant: '5587999990001@s.whatsapp.net' },
  pushName: 'Ajudante', message: { extendedTextMessage: { text: texto, ...(citado ? { contextInfo: { stanzaId: 'AVISO1', quotedMessage: { conversation: citado } } } : {}) } }, messageTimestamp: 1796960000 } });
const AVISO = '📧 *Elisa dos E-mails*\n✉️ E-mail 412\nDe: Cliente <cli@x.com>\nAssunto: Orçamento\n\nQuanto custa?\nNº 1301';






test('API: grupo gcode aceito, e-mail longo cabe, limite por hora próprio, fora do fim do dia, alvo do comando cabe a resposta', () => {
  const bm = fs.readFileSync(path.join(__dirname, '../services/botMonitorApi.cjs'), 'utf8');
  assert.match(bm, /GROUP_SETORES = \[[^\]]*'gcode'/);
  assert.match(bm, /slice\(0, ehGcode \? MAX_TEXTO_GCODE : 3500\)/);
  assert.match(bm, /ehGcode \? enviadosGcode : enviados/);
  assert.match(bm, /MODIFY target VARCHAR\(8000\)/);
  const cs = fs.readFileSync(path.join(__dirname, '../services/claraComandosServer.cjs'), 'utf8');
  assert.match(cs, /filter\(\(\[, setor\]\) => setor !== 'gcode'\)/);
});




// email-gcode-limpo-v1: no 📧 Email GCode só os e-mails: sem a linha divisória dos outros grupos.
const { sendWithDivisor } = require('../services/marketplaceSalesGroup.cjs');
test('divisor: false manda só a mensagem; o padrão continua mandando o divisor', async () => {
  const ok = () => ({ ok: true, status: 200, json: async () => ({ key: { id: 'X' } }) });
  const sem = []; await sendWithDivisor(async (j, t) => { sem.push(t); return ok(); }, 'g1@g.us', 'e-mail', { divisorDelayMs: 0, divisor: false, logger: { warn() {} } });
  assert.equal(sem.length, 1);
  const com = []; await sendWithDivisor(async (j, t) => { com.push(t); return ok(); }, 'g2@g.us', 'aviso', { divisorDelayMs: 0, logger: { warn() {} } });
  assert.equal(com.length, 2);
  assert.match(fs.readFileSync(path.join(__dirname, '../services/botMonitorApi.cjs'), 'utf8'), /divisor: !ehGcode/);
});

// ---------- email-gcode-previa-v1: rascunho, prévia, campos numerados, editar, foto, enviar, cancelar ----------
const os = require('node:os');
const R = require('../services/emailGcodeRascunhos.cjs');

test('campos: número, nome ou os dois; linha em branco não troca nada; Texto é o último (e "1 unidade" no texto fica no texto)', () => {
  assert.deepEqual(R.pedidoNovo('Enviar e-mail\n1 Para: Cli@X.com\n\n2 Assunto: Orçamento\n\n3 Texto:\nOlá,\n\n1 unidade custa 50.'),
    { para: 'cli@x.com', assunto: 'Orçamento', texto: 'Olá,\n\n1 unidade custa 50.' });
  assert.deepEqual(R.pedidoNovo('enviar email\n2 Assunto: A\n1 b@c.com\nTexto livre'), { assunto: 'A', para: 'b@c.com', texto: 'Texto livre' });
  assert.deepEqual(R.pedidoNovo('Enviar para a@b.com\nOi'), { texto: 'Oi', para: 'a@b.com' });
  assert.equal(R.pedidoNovo('2 Assunto:\nValor da peça\n1 Para: a@b.com\n3 Texto: oi').assunto, 'Valor da peça');
  assert.equal(R.pedidoNovo('bom dia pessoal'), null);
});

test('editar citando a prévia: só campos com rótulo; remover fotos; conversa não vira edição', () => {
  assert.deepEqual(R.pedidoEdicao('2 Assunto: Novo'), { assunto: 'Novo' });
  assert.deepEqual(R.pedidoEdicao('editar texto:\nnovo\nlinha 2'), { texto: 'novo\nlinha 2' });
  assert.deepEqual(R.pedidoEdicao('1 outro@x.com'), { para: 'outro@x.com' });
  assert.deepEqual(R.pedidoEdicao('remover fotos'), { removerFotos: true });
  assert.equal(R.pedidoEdicao('acho que ficou bom'), null);
});

test('prévia mostra os 3 campos numerados, fotos e o que falta', () => {
  const t = R.textoPrevia({ id: 7, tipo: 'novo', para: 'fulano', assunto: '', texto: '', fotos: [] });
  assert.match(t, /📝 Prévia R7 · e-mail novo\n\n1 Para: fulano\n2 Assunto: G-Code 3D\n3 Texto:\n\(sem texto\)/);
  assert.match(t, /⚠️ Falta corrigir: "fulano" não parece e-mail \(1 Para\); 3 Texto \(ou uma foto\)/);
  assert.doesNotMatch(t, /\*enviar\* para mandar/);
  assert.match(R.textoPrevia({ id: 8, tipo: 'resp', uid: 412, para: 'c@x.com', assunto: 'Re: A', texto: 'ok', fotos: [{}] }), /resposta do E-mail 412[\s\S]*📷 Fotos: 1[\s\S]*\*enviar\* para mandar/);
});

// banco de mentira (só o que o módulo usa)
function poolFalso() {
  const linhas = new Map(); let seq = 0;
  return { linhas, async query(sql, p = []) {
    if (/^CREATE TABLE/.test(sql)) return [{}];
    if (/^INSERT INTO gcode_email_rascunhos/.test(sql)) { const id = ++seq; linhas.set(id, { id, tipo: p[0], uid: p[1], para: p[2], assunto: p[3], texto: p[4], fotos: p[5], grupo: p[6], autor: p[7], estado: 'aberto', previa_id: null }); return [{ insertId: id }]; }
    if (/^SELECT \* FROM gcode_email_rascunhos WHERE id/.test(sql)) return [[linhas.get(Number(p[0]))].filter(Boolean)];
    if (/SET para = \?, assunto = \?, texto = \?, fotos = \?/.test(sql)) { Object.assign(linhas.get(p[4]), { para: p[0], assunto: p[1], texto: p[2], fotos: p[3] }); return [{}]; }
    if (/SET previa_id = \?/.test(sql)) { linhas.get(p[1]).previa_id = p[0]; return [{}]; }
    if (/SET estado = 'enviando'/.test(sql)) { const l = linhas.get(p[0]); if (l && ['aberto', 'erro'].includes(l.estado)) { l.estado = 'enviando'; return [{ affectedRows: 1 }]; } return [{ affectedRows: 0 }]; }
    if (/SET estado = 'cancelado'/.test(sql)) { const l = linhas.get(p[0]); if (['aberto', 'erro'].includes(l.estado)) l.estado = 'cancelado'; return [{}]; }
    if (/SET estado = 'enviado'/.test(sql)) { linhas.get(p[0]).estado = 'enviado'; return [{}]; }
    if (/SET estado = 'erro'/.test(sql)) { linhas.get(p[1]).estado = 'erro'; return [{}]; }
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
}
function montarGcode() {
  const pool = poolFalso(); const grupo = []; const apagadas = []; const fila = [];
  let msg = 0;
  const g = R.createGcodeEmail({ pool, dirFotos: fs.mkdtempSync(path.join(os.tmpdir(), 'gcf-')), logger: { warn() {} },
    enviarGrupo: async (jid, t) => { grupo.push(t); return `P${++msg}`; }, apagarMensagem: async (jid, id) => { apagadas.push(id); },
    baixarMidia: async () => ({ base64: Buffer.from('foto').toString('base64'), mimetype: 'image/jpeg' }) });
  const ev = (texto, citado = null, extra = {}) => ({ grupo: G, id: `M${Math.random()}`, texto, citado: citado ? { id: 'X', texto: citado } : null, pushName: 'Ana', ...extra });
  const tratar = (e) => g.tratar(e, { enqueue: async (c) => { fila.push(c); } });
  return { g, pool, grupo, apagadas, fila, ev, tratar };
}
const previaDe = (t) => t.split('\n').find((l) => /📝 Prévia R\d+/.test(l));

test('e-mail novo → prévia; nada sai antes do "enviar"; enviar vai para o painel uma vez só', async () => {
  const m = montarGcode();
  const r = await m.tratar(m.ev('Enviar e-mail\n1 Para: cli@x.com\n2 Assunto: Pedido\n3 Texto:\nSaiu hoje.'));
  assert.equal(r.acao, 'previa'); assert.equal(m.fila.length, 0);
  const pv = m.grupo.at(-1);
  assert.match(pv, /1 Para: cli@x\.com\n2 Assunto: Pedido\n3 Texto:\nSaiu hoje\./);
  assert.equal((await m.tratar(m.ev('enviar', pv))).acao, 'email-envia');
  assert.equal(m.fila[0].action, 'email-envia');
  assert.equal(JSON.parse(m.fila[0].target).rascunho, r.rascunho);
  assert.equal((await m.tratar(m.ev('enviar', pv))).acao, 'previa-enviando', 'segundo "enviar" não manda de novo');
  assert.equal(m.fila.length, 1);
});

test('editar: campo novo citando a prévia gera prévia nova e a antiga sai do grupo', async () => {
  const m = montarGcode();
  await m.tratar(m.ev('Enviar e-mail\n1 Para: cli@x.com\n3 Texto: oi'));
  const pv = m.grupo.at(-1);
  assert.equal((await m.tratar(m.ev('2 Assunto: Orçamento da peça', pv))).acao, 'editado');
  assert.match(m.grupo.at(-1), /✏️ Editado\.\n📝 Prévia R1[\s\S]*2 Assunto: Orçamento da peça/);
  assert.deepEqual(m.apagadas, ['P1']);
});

test('e-mail inválido ou sem texto: prévia avisa e "enviar" é bloqueado até corrigir', async () => {
  const m = montarGcode();
  await m.tratar(m.ev('Enviar e-mail\n1 Para: fulano\n2 Assunto: x'));
  const pv = m.grupo.at(-1);
  assert.equal((await m.tratar(m.ev('enviar', pv))).acao, 'enviar-bloqueado');
  assert.equal(m.fila.length, 0);
  await m.tratar(m.ev('1 Para: fulano@x.com\n3 Texto: agora sim', pv));
  assert.equal((await m.tratar(m.ev('enviar', m.grupo.at(-1)))).acao, 'email-envia');
});

test('resposta citando o e-mail: para e assunto vêm do aviso; foto citando a prévia anexa; cancelar descarta', async () => {
  const m = montarGcode();
  const aviso = '✉️ E-mail 412\nDe: Cliente <cli@x.com>\nPara: contato@gcode3d.com.br\nAssunto: Orçamento\n\nquanto custa?';
  await m.tratar(m.ev('Custa R$ 50.', aviso));
  assert.match(m.grupo.at(-1), /resposta do E-mail 412\n\n1 Para: cli@x\.com \(quem mandou o e-mail\)\n2 Assunto: Re: Orçamento/);
  assert.equal((await m.tratar(m.ev('', m.grupo.at(-1), { imagem: true, raw: {} }))).acao, 'foto');
  assert.match(m.grupo.at(-1), /📷 Foto anexada\.[\s\S]*📷 Fotos: 1/);
  const env = await m.g.paraEnvio(1);
  assert.equal(env.fotos.length, 1); assert.equal(env.fotos[0].mime, 'image/jpeg'); assert.equal(env.uid, 412);
  assert.equal((await m.tratar(m.ev('cancelar', m.grupo.at(-1)))).acao, 'cancelado');
  assert.equal(m.pool.linhas.get(1).estado, 'cancelado');
  assert.equal((await m.tratar(m.ev('enviar', m.grupo.at(-2)))).acao, 'previa-fechada');
});

test('foto com legenda no formato = e-mail novo com a foto; resultado enviado apaga a prévia', async () => {
  const m = montarGcode();
  await m.tratar(m.ev('Enviar e-mail\n1 Para: a@b.com\n2 Assunto: Foto da peça', null, { imagem: true, raw: {} }));
  assert.match(m.grupo.at(-1), /📷 Fotos: 1/);
  await m.tratar(m.ev('enviar', m.grupo.at(-1)));
  await m.g.marcar(1, { estado: 'enviado' });
  assert.equal(m.pool.linhas.get(1).estado, 'enviado');
  assert.ok(m.apagadas.includes('P1'));
});

test('Clara no grupo gcode: manda tudo para o gcodeEmail; conversa fica de fora; "ok" citando continua apagando', async () => {
  const chamadas = [];
  const store = { groups: async () => new Map([[G, 'gcode']]), claim: async () => true, finish: async () => {}, apagarPorOk: async () => ({ ok: true }), saveGroupMessage: async () => {} };
  const clara = createClara({ store, sendGroup: async () => {}, enqueueAgentCommand: async () => {}, findAdmin: async () => null, logger: { warn() {}, error() {} },
    gcodeEmail: { tratar: async (e) => { chamadas.push(e); return { acao: 'previa', rascunho: 1 }; } } });
  const ev = (texto, citado, msg = {}) => ({ event: 'messages.upsert', data: { key: { remoteJid: G, id: `M${Math.random()}`, fromMe: false, participant: '5587999990001@s.whatsapp.net' },
    pushName: 'Ana', message: { ...msg, ...(texto != null ? { extendedTextMessage: { text: texto, ...(citado ? { contextInfo: { stanzaId: 'A', quotedMessage: { conversation: citado } } } : {}) } } : {}) } } });
  assert.equal((await clara.handleWebhook(ev('bom dia'))).ignorado, 'conversa_gcode');
  assert.equal((await clara.handleWebhook(ev('Enviar e-mail\n1 Para: a@b.com\n3 Texto: oi'))).acao, 'previa');
  assert.equal((await clara.handleWebhook(ev('Custa 50', '✉️ E-mail 9\nDe: a@b.com'))).acao, 'previa');
  assert.equal((await clara.handleWebhook(ev(null, null, { imageMessage: { caption: 'Enviar e-mail\n1 Para: a@b.com', mimetype: 'image/jpeg' } }))).acao, 'previa');
  assert.equal(chamadas.at(-1).imagem, true); assert.ok(chamadas.at(-1).raw);
  assert.equal((await clara.handleWebhook(ev('ok', '📝 Prévia R1'))).acao, 'ok');
  assert.equal(chamadas.length, 3);
});
