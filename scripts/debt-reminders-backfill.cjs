'use strict';
// debt-reminder-3x-v1: completa os lembretes "3 dias antes" e "3 dias depois" das parcelas FUTURAS que já têm lembrete.
// Não cria nada para parcela vencida nem para parcela que nunca teve lembrete (decisão do dono pendente).
// Idempotente: rodar de novo não duplica. Sem --apply só mostra o plano.
// Uso na VPS (pasta /var/www/mdv-api): node scripts/debt-reminders-backfill.cjs [--apply]
require('dotenv').config({ quiet: true });
const mysql = require('mysql2/promise');
const { planReminderBackfill } = require('../services/customerDebtReminderCore.cjs');

async function main() {
  const apply = process.argv.includes('--apply');
  const e = process.env;
  const pool = mysql.createPool({ host: e.DB_HOST, user: e.DB_USER, password: e.DB_PASS, database: e.DB_NAME, connectionLimit: 2 });
  try {
    const r = await planReminderBackfill(pool, { apply });
    console.log(JSON.stringify({ hoje: r.today, parcelas_futuras_com_lembrete: r.parcelas, lembretes_novos: r.novos.length,
      por_tipo: r.novos.reduce((a, n) => ({ ...a, [n.tipo]: (a[n.tipo] || 0) + 1 }), {}), inseridos: r.inseridos, apply }));
  } finally { await pool.end(); }
}
main().catch((err) => { console.error(err.message); process.exit(1); });
