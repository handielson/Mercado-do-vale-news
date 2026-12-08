'use strict';
// n8n-guardiao-v1 (08/12/2026): reinício do n8n às 00:00 e de emergência (memória, lentidão, mensagens presas).
// Caso real de 08/12: 4,3 GB, respostas de 2 a 4 min e mensagens presas em "new".
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'n8n-guardiao.sh');
const AGORA = 1796731200; // 08/12/2026
const decidir = (fake) => execFileSync('bash', [SCRIPT], { env: { PATH: process.env.PATH, MDV_N8N_GUARDIAO_SO_DECIDIR: '1',
  MDV_N8N_GUARDIAO_ESTADO: '/nao/existe', FAKE_AGORA_S: String(AGORA), FAKE_HOJE: '2026-12-08', FAKE_HORA: '14', FAKE_MEM_MB: '900',
  FAKE_MEDIA_S: '12', FAKE_AMOSTRAS: '20', FAKE_PRESAS: '0', FAKE_ULTIMO_REINICIO: '0', FAKE_ULTIMO_NOTURNO: '2026-12-07', ...fake } }).toString().trim();

test('normal: nada a fazer', () => { assert.equal(decidir({}), 'nada'); });

test('00:00: reinício noturno uma vez por dia', () => {
  assert.equal(decidir({ FAKE_HORA: '00' }), 'noturno');
  assert.equal(decidir({ FAKE_HORA: '00', FAKE_ULTIMO_NOTURNO: '2026-12-08' }), 'nada', 'já reiniciou hoje');
});

test('caso de 08/12: memória alta, lento ou mensagens presas reinicia fora de hora', () => {
  assert.match(decidir({ FAKE_MEM_MB: '4397' }), /^memoria 4397 MB/);
  assert.match(decidir({ FAKE_MEDIA_S: '130', FAKE_AMOSTRAS: '36' }), /^lento: mediana 130 s/);
  assert.equal(decidir({ FAKE_MEDIA_S: '130', FAKE_AMOSTRAS: '2' }), 'nada', 'poucas amostras não contam');
  assert.equal(decidir({ FAKE_MEDIA_S: '45', FAKE_AMOSTRAS: '30' }), 'nada', 'normal é ~32 s (rajada + IA)');
  assert.match(decidir({ FAKE_PRESAS: '4' }), /4 mensagens presas/);
});

test('no máximo um reinício de emergência a cada 30 min', () => {
  assert.equal(decidir({ FAKE_MEM_MB: '4397', FAKE_ULTIMO_REINICIO: String(AGORA - 600) }), 'nada');
  assert.match(decidir({ FAKE_MEM_MB: '4397', FAKE_ULTIMO_REINICIO: String(AGORA - 1900) }), /^memoria/);
});

test('protege: espera execução em andamento, trava contra rodada dupla, confere healthz e registra', () => {
  const s = fs.readFileSync(SCRIPT, 'utf8');
  assert.match(s, /flock -n 9/); assert.match(s, /status IN \('new','running'\)/); assert.match(s, /espera=600/);
  assert.match(s, /healthz/); assert.match(s, /docker service update --force --detach=false/); assert.doesNotMatch(s, /SELECT \*/);
});
