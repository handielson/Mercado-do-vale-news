'use strict';
// debt-reminders-live-v1 (06/12/2026): o dono autorizou o envio de verdade do lembrete de parcela.
// Guarda: só o cron-dispatcher manda de verdade; a rota manual continua simulando por padrão; nenhum outro dryRun muda.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const deploy = require('../scripts/deploy-debt-reminders-live.cjs');
const { processCustomerDebtReminders } = require('../services/customerDebtReminderCore.cjs');

function blocoDaFuncao(src, inicio) {
  const i = src.indexOf(inicio);
  assert.ok(i >= 0, `achou ${inicio}`);
  return src.slice(i, i + 6000);
}

for (const f of ['vps_server.js', 'vps_server.cjs']) {
  test(`${f}: cron-dispatcher chama o lembrete de parcela com dryRun false`, () => {
    const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.equal(s.split(`// ${deploy.MARK}`).length - 1, 1, 'um trecho só');
    const cron = blocoDaFuncao(s, 'async function handleCronDispatcherVps(request, reply) {');
    const chamada = cron.slice(cron.indexOf('await processCustomerDebtReminders({'));
    assert.match(chamada.slice(0, 400), /dryRun: false, \/\/ debt-reminders-live-v1/);
    assert.ok(!s.includes('dryRun: true, // Estritamente em dry-run ate autorizacao explicita'), 'linha antiga do cron sai');
  });

  test(`${f}: rota manual continua simulando por padrão`, () => {
    const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const rota = blocoDaFuncao(s, "fastify.post('/whatsapp/automation/customer-debts/reminders/run'");
    assert.match(rota.slice(0, 1500), /dryRun: options\.dry_run !== false && options\.dryRun !== false,/);
  });
}

test('deploy: troca só o dryRun do cron; idempotente; âncora única', () => {
  const src = `x\n${deploy.ANCHOR_CRON}\n          limit: 50,\ny\n          dryRun: true,\n`;
  const out = deploy.patch(src);
  assert.ok(out.includes(deploy.NOVO_CRON));
  assert.ok(!out.includes(deploy.ANCHOR_CRON));
  assert.equal(out.split('dryRun: true,').length - 1, 1, 'outro dryRun não muda');
  assert.equal(deploy.patch(out), out);
  assert.equal(deploy.patch(out.replace(/\n/g, '\r\n')), out);
  assert.throws(() => deploy.patch('nada'), /anchor drift \(0\)/);
  assert.throws(() => deploy.patch(`${deploy.ANCHOR_CRON}\n${deploy.ANCHOR_CRON}`), /anchor drift \(2\)/);
});

test('core: envio de verdade fora de 08h-19h59 de Recife não manda nada', async () => {
  let consultas = 0;
  const pool = { async query() { consultas += 1; return [[]]; } };
  const r = await processCustomerDebtReminders({ pool, dryRun: false, now: () => Date.parse('2026-12-06T23:30:00Z'),
    sendWhatsAppMessage: async () => { throw new Error('não devia enviar'); } });
  assert.equal(r.stats.fora_do_horario, true);
  assert.equal(r.stats.sent, 0);
  assert.equal(consultas, 0);
});
