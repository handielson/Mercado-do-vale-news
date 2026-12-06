'use strict';
// debt-reminder-3x-v1: rodar NA HORA DE LIGAR o envio de verdade, antes de tirar o dryRun do cron.
// Marca como skipped ("atrasado antes de ligar") os lembretes pendentes cuja data já passou, para não saírem de uma vez.
// Sem --apply só conta.
// Uso na VPS (pasta /var/www/mdv-api): node scripts/debt-reminders-skip-late.cjs [--apply]
require('dotenv').config({ quiet: true });
const mysql = require('mysql2/promise');
const { skipLateReminders } = require('../services/customerDebtReminderCore.cjs');

async function main() {
  const apply = process.argv.includes('--apply');
  const e = process.env;
  const pool = mysql.createPool({ host: e.DB_HOST, user: e.DB_USER, password: e.DB_PASS, database: e.DB_NAME, connectionLimit: 2 });
  try {
    console.log(JSON.stringify(await skipLateReminders(pool, { apply })));
  } finally { await pool.end(); }
}
main().catch((err) => { console.error(err.message); process.exit(1); });
