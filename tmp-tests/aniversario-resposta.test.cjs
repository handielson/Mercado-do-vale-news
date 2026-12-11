// aniversario-resposta-v1: "obrigado" depois dos parabéns de aniversário → 1 resposta própria; depois, silêncio (sem laço infinito).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAniversarioResposta, soAgradecimento, lerMensagem } = require('../services/aniversarioResposta.cjs');
const { registerEvolutionWebhookRelay } = require('../services/evolutionWebhookRelay.cjs');

const ev = (texto, extra = {}) => ({ event: 'messages.upsert', data: { key: { remoteJid: '558791041176@s.whatsapp.net', id: `W${Math.random()}`, fromMe: false, ...extra }, pushName: 'Carlos Silva', message: { conversation: texto } } });
function poolFalso({ parabens = true } = {}) {
  const respostas = new Set(); const historico = [];
  return { historico, async query(sql, p = []) {
    if (/^CREATE TABLE/.test(sql)) return [{}];
    if (/FROM whatsapp_automation_logs/.test(sql)) return [parabens ? [{ created_at: '2026-12-11 11:00:33', rendered_text: '🎉 Parabéns pelo seu dia Carlos Henrique!\n\nA equipe…' }] : []];
    if (/INSERT IGNORE INTO aniversario_respostas/.test(sql)) { const k = p.join('|'); if (respostas.has(k)) return [{ affectedRows: 0 }]; respostas.add(k); return [{ affectedRows: 1 }]; }
    if (/UPDATE aniversario_respostas/.test(sql)) return [{}];
    if (/INSERT INTO n8n_bot_messages/.test(sql)) { historico.push({ direcao: p[2], texto: p[3], fonte: p[4] }); return [{}]; }
    throw new Error(`sql? ${sql.slice(0, 60)}`);
  } };
}

test('só agradecimento conta; pergunta ou pedido junto não', () => {
  for (const t of ['Muito obrigado', 'Obrigada 🙏', 'Amém, obrigado pelo carinho ❤️', '🙏🙏', 'Valeu!!', 'Muito obrigado a toda equipe do Mercado do Vale', 'Deus abençoe vocês 🙏']) assert.equal(soAgradecimento(t), true, t);
  for (const t of ['Obrigado, tem capinha do C85?', 'obrigado, preciso de uma capa', 'oi', 'quanto custa', '']) assert.equal(soAgradecimento(t), false, t);
});

test('caso do Carlos: 1ª vez responde uma mensagem só, com o nome; 2ª e 3ª ficam em silêncio; tudo no histórico', async () => {
  const pool = poolFalso(); const enviados = [];
  const a = createAniversarioResposta({ pool, enviar: async (j, t) => enviados.push({ j, t }), logger: { warn() {} } });
  assert.deepEqual(await a.tratar(ev('Muito obrigado')), { tratou: true, acao: 'respondeu', texto: 'Nós que agradecemos, Carlos! 🥳 Aproveite muito o seu dia! 💚' });
  assert.deepEqual(await a.tratar(ev('🙏')), { tratou: true, acao: 'silencio' });
  assert.deepEqual(await a.tratar(ev('Obrigado de novo')), { tratou: true, acao: 'silencio' });
  assert.equal(enviados.length, 1);
  assert.deepEqual(pool.historico.map((h) => h.direcao), ['outbound', 'inbound', 'outbound', 'inbound', 'inbound']);
  assert.match(pool.historico[0].texto, /Parabéns pelo seu dia/);
});

test('sem parabéns nas últimas 24 h, pergunta, mensagem nossa ou de grupo: segue para o robô', async () => {
  const a = createAniversarioResposta({ pool: poolFalso({ parabens: false }), enviar: async () => {}, logger: { warn() {} } });
  assert.equal((await a.tratar(ev('Muito obrigado'))).tratou, false);
  const b = createAniversarioResposta({ pool: poolFalso(), enviar: async () => {}, logger: { warn() {} } });
  assert.equal((await b.tratar(ev('Obrigado, tem capinha?'))).tratou, false);
  assert.equal(lerMensagem(ev('obrigado', { fromMe: true })), null);
  assert.equal(lerMensagem({ event: 'messages.upsert', data: { key: { remoteJid: '1203@g.us' }, message: { conversation: 'obrigado' } } }), null);
});

test('erro no banco ou no envio nunca prende a mensagem: segue para o robô', async () => {
  const a = createAniversarioResposta({ pool: { query: async () => { throw new Error('mysql fora'); } }, enviar: async () => {}, logger: { warn() {} } });
  assert.deepEqual(await a.tratar(ev('Muito obrigado')), { tratou: false });
});

test('relay: tratado pelo gancho não vai ao n8n; o resto vai', async () => {
  let rota; const n8n = [];
  const fastify = { post: (u, o, h) => { rota = h; }, get: () => {} };
  registerEvolutionWebhookRelay(fastify, { fetchImpl: async (u, o) => { n8n.push(JSON.parse(o.body)); return { ok: true }; }, logger: { warn() {} },
    onDirectMessage: async (b) => ({ tratou: b.data.message.conversation === 'Muito obrigado', acao: 'respondeu' }) });
  const reply = { code() { return this; }, send(v) { return v; } };
  assert.deepEqual(await rota({ body: ev('Muito obrigado') }, reply), { ok: true, relayed: false, tratado: 'respondeu' });
  assert.deepEqual(await rota({ body: ev('tem capinha?') }, reply), { ok: true, relayed: true });
  assert.equal(n8n.length, 1);
});

test('deploy: gancho entra uma vez no relay do server.js', () => {
  const { patch, ANCHOR, MARK } = require('../scripts/deploy-aniversario-resposta.cjs');
  const p = patch(`x\n${ANCHOR}\ny`);
  assert.match(p, new RegExp(`onGroupEvent: \\(body\\) => claraComandosVps\\.handleWebhook\\(body\\),\\n  // ${MARK}[^\\n]*\\n  onDirectMessage: `));
  assert.equal(patch(p), p);
});
