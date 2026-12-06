'use strict';
// debt-pix-no-fee-v1 (06/12/2026): decisão do dono — no Pix da parcela não há taxa para o cliente; a loja absorve.
// O cartão continua com a taxa (MP_CARD_FEE_PCT). O rateio continua abatendo o valor da parcela (valor_liquido).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createDebtPixLinkProvider } = require('../services/customerDebtReminderCore.cjs');
const deploy = require('../scripts/deploy-debt-pix-no-fee.cjs');

const AGORA = Date.parse('2026-12-06T13:00:00Z');
function poolCom(intents) {
  return { async query(sql, p) {
    assert.match(sql, /valor_cobrado = valor_liquido/, 'só reaproveita checkout sem acréscimo de taxa');
    const [debtId, valor, minExpira] = p;
    return [intents.filter((i) => i.debt_id === debtId && i.metodo === 'pix' && i.status === 'created' && i.checkout_url
      && Number(i.valor_liquido) === Number(valor) && Number(i.valor_cobrado) === Number(i.valor_liquido) && i.expires_at > minExpira).slice(0, 1)];
  } };
}
const parcela = { id: 'd1', saldo_devedor: 11086 };

test('lembrete: não reaproveita checkout Pix aberto que tem taxa; cria um novo sem taxa', async () => {
  let criados = 0;
  const prov = createDebtPixLinkProvider({ now: () => AGORA,
    pool: poolCom([{ debt_id: 'd1', metodo: 'pix', status: 'created', checkout_url: 'https://mp/com-taxa', valor_liquido: 11086, valor_cobrado: 11200, expires_at: '2026-12-07 12:00:00' }]),
    createIntent: async () => { criados += 1; return { checkout_url: 'https://mp/sem-taxa', valor_liquido: 11086, valor_cobrado: 11086 }; } });
  assert.equal(await prov(parcela), 'https://mp/sem-taxa');
  assert.equal(criados, 1);
});

test('lembrete: checkout aberto sem taxa é reaproveitado', async () => {
  const prov = createDebtPixLinkProvider({ now: () => AGORA,
    pool: poolCom([{ debt_id: 'd1', metodo: 'pix', status: 'created', checkout_url: 'https://mp/ok', valor_liquido: 11086, valor_cobrado: 11086, expires_at: '2026-12-07 12:00:00' }]),
    createIntent: async () => { throw new Error('não devia criar'); } });
  assert.equal(await prov(parcela), 'https://mp/ok');
});

test('lembrete: se o checkout novo vier com taxa (servidor antigo), não usa: vai o portal', async () => {
  const prov = createDebtPixLinkProvider({ now: () => AGORA, pool: poolCom([]),
    createIntent: async () => ({ checkout_url: 'https://mp/com-taxa', valor_liquido: 11086, valor_cobrado: 11200 }) });
  assert.equal(await prov(parcela), null);
});

test('deploy: Pix da parcela com taxa 0 fixa (ignora MP_PIX_FEE_PCT); cartão continua com a taxa; idempotente', () => {
  const src = `a\n${deploy.ANCHOR_TAXA}\nb\n`;
  const out = deploy.patch(src);
  assert.ok(out.includes("const taxa = String(metodo) === 'pix' ? 0 : MP_CARD_FEE_PCT;"));
  assert.ok(!out.includes(deploy.ANCHOR_TAXA), 'a linha antiga sai');
  assert.ok(out.includes(`// ${deploy.MARK}`));
  // a conta do valor cobrado com a linha nova
  const taxa = (metodo, MP_CARD_FEE_PCT = 0.0499) => (String(metodo) === 'pix' ? 0 : MP_CARD_FEE_PCT);
  assert.equal(Math.ceil(11086 / (1 - taxa('pix'))), 11086, 'Pix cobra exatamente o saldo');
  assert.ok(Math.ceil(11086 / (1 - taxa('card'))) > 11086, 'cartão continua com taxa');
  assert.equal(deploy.patch(out), out);
  assert.equal(deploy.patch(out.replace(/\n/g, '\r\n')), out);
  assert.throws(() => deploy.patch('sem âncora'), /anchor drift \(0\)/);
  for (const f of ['vps_server.js', 'vps_server.cjs']) {
    const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.equal(s.split(`// ${deploy.MARK}`).length - 1, 1, `${f} com o patch`);
    assert.ok(!s.includes(deploy.ANCHOR_TAXA), `${f} sem a linha antiga`);
    // debt-reminders-live-v1 (06/12/2026): o dono ligou o envio no cron; a guarda do cron fica em customer-debt-reminders-live.test.cjs.
    assert.match(s, /dryRun: false, \/\/ debt-reminders-live-v1/, `${f}: cron com envio ligado pelo dono`);
  }
});

test('portal do cliente: não diz mais que a taxa entra no Pix', () => {
  const tsx = fs.readFileSync(path.join(__dirname, '..', 'components', 'customer', 'profile', 'FinancialTab.tsx'), 'utf8');
  assert.ok(!tsx.includes('A taxa do Mercado Pago entra no total cobrado do cliente.'));
  assert.ok(tsx.includes('No Pix você paga só o saldo, sem taxa.'));
});
