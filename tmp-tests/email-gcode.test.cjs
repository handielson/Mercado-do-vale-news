// email-gcode-v1: no grupo 📧 Email GCode, responder citando o aviso "✉️ E-mail <n>" vira resposta do e-mail (o painel envia).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createClara, refEmailGcode, MAX_RESPOSTA_EMAIL } = require('../services/claraComandos.cjs');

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

test('lê a referência do aviso', () => {
  assert.equal(refEmailGcode(AVISO), 412);
  assert.equal(refEmailGcode('Nº 1301 sem e-mail'), null);
});

test('resposta citando o aviso vai para a fila do painel (qualquer membro, sem ser admin)', async () => {
  const m = montar();
  const r = await m.clara.handleWebhook(evento('Custa R$ 50,00.\nEntrega em 3 dias.', AVISO));
  assert.equal(r.acao, 'email-resp');
  assert.equal(m.fila.length, 1);
  assert.equal(m.fila[0].c.action, 'email-resp');
  assert.deepEqual(JSON.parse(m.fila[0].c.target).uid, 412);
  assert.equal(JSON.parse(m.fila[0].c.target).texto, 'Custa R$ 50,00.\nEntrega em 3 dias.');
  assert.match(m.grupo[0], /Enviando sua resposta do e-mail 412/);
});

test('sem citar, ou citando outra coisa, é conversa: nada vai para a fila', async () => {
  const m = montar();
  assert.equal((await m.clara.handleWebhook(evento('bom dia pessoal'))).ignorado, 'conversa_gcode');
  assert.equal((await m.clara.handleWebhook(evento('isso', 'outra mensagem qualquer'))).ignorado, 'conversa_gcode');
  assert.equal(m.fila.length, 0); assert.equal(m.grupo.length, 0);
});

test('"ok" citando o e-mail apaga o aviso e não responde o e-mail', async () => {
  const m = montar();
  assert.equal((await m.clara.handleWebhook(evento('ok', AVISO))).acao, 'ok');
  assert.equal(m.fila.length, 0);
});

test('resposta grande demais não vai', async () => {
  const m = montar();
  assert.equal((await m.clara.handleWebhook(evento('a'.repeat(MAX_RESPOSTA_EMAIL + 1), AVISO))).acao, 'email-grande');
  assert.equal(m.fila.length, 0);
});

test('API: grupo gcode aceito, e-mail longo cabe, limite por hora próprio, fora do fim do dia, alvo do comando cabe a resposta', () => {
  const bm = fs.readFileSync(path.join(__dirname, '../services/botMonitorApi.cjs'), 'utf8');
  assert.match(bm, /GROUP_SETORES = \[[^\]]*'gcode'/);
  assert.match(bm, /slice\(0, ehGcode \? MAX_TEXTO_GCODE : 3500\)/);
  assert.match(bm, /ehGcode \? enviadosGcode : enviados/);
  assert.match(bm, /MODIFY target VARCHAR\(8000\)/);
  const cs = fs.readFileSync(path.join(__dirname, '../services/claraComandosServer.cjs'), 'utf8');
  assert.match(cs, /filter\(\(\[, setor\]\) => setor !== 'gcode'\)/);
});

// email-gcode-novo-v1: "Enviar para x@y.com" manda e-mail novo pela caixa do G-Code.
const { emailNovoGcode } = require('../services/claraComandos.cjs');

test('e-mail novo: formato com e sem assunto, e-mail inválido e sem texto', () => {
  assert.deepEqual(emailNovoGcode('Enviar para Cliente@X.com\nAssunto: Orçamento\nOlá,\nsegue o valor.'), { para: 'cliente@x.com', assunto: 'Orçamento', texto: 'Olá,\nsegue o valor.' });
  assert.deepEqual(emailNovoGcode('enviar email para cli@x.com.br\nOi!'), { para: 'cli@x.com.br', assunto: 'G-Code 3D', texto: 'Oi!' });
  assert.match(emailNovoGcode('Enviar para fulano\noi').erro, /não parece um e-mail/);
  assert.match(emailNovoGcode('Enviar para a@b.com').erro, /Faltou o texto/);
  assert.equal(emailNovoGcode('vou enviar para ele depois'), null);
});

test('e-mail novo pelo grupo vai para a fila do painel', async () => {
  const m = montar();
  const r = await m.clara.handleWebhook(evento('Enviar para cli@x.com\nAssunto: Pedido\nSeu pedido saiu hoje.'));
  assert.equal(r.acao, 'email-novo');
  assert.equal(m.fila[0].c.action, 'email-novo');
  assert.deepEqual(JSON.parse(m.fila[0].c.target).para, 'cli@x.com');
  assert.match(m.grupo[0], /Enviando e-mail para cli@x\.com/);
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
