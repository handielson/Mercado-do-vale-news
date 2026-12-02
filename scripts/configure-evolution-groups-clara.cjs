'use strict';
// clara-comandos-v1: liga (ou desliga) a entrada das mensagens de GRUPO na Evolution (setting groupsIgnore) para a
// 🗂️ Clara dos Comandos. Hoje groupsIgnore=true: nenhuma mensagem de grupo chega ao webhook.
// Travas antes de ligar: o webhook da instância TEM que apontar para o relay da API (que segura os grupos longe do n8n)
// e o relay publicado TEM que estar com a Clara (stats.groupHandler=true). Sem isso, não liga.
// Uso: node scripts/configure-evolution-groups-clara.cjs            (só confere)
//      node scripts/configure-evolution-groups-clara.cjs --apply    (groupsIgnore=false)
//      node scripts/configure-evolution-groups-clara.cjs --revert   (groupsIgnore=true, volta ao de antes)
const { Client } = require('ssh2');
const { getVpsSshConfig } = require('../tmp-tests/vps-ssh-config.cjs');

const INSTANCE = String(process.env.EVOLUTION_INSTANCE_NAME || 'botmercadodovale').trim();
const CONTAINER = String(process.env.EVOLUTION_CONTAINER || 'evolution_api').trim();
const RELAY_URL = 'https://api.xiaomipetrolina.com.br/webhooks/evolution/whatsapp';
const APPLY = process.argv.includes('--apply');
const REVERT = process.argv.includes('--revert');
const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;

function run(conn, command) {
  return new Promise((resolve, reject) => conn.exec(command, (error, stream) => {
    if (error) return reject(error);
    let out = ''; let err = '';
    stream.on('data', (c) => { out += c; }); stream.stderr.on('data', (c) => { err += c; });
    stream.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error((err || out).trim().slice(0, 300) || `código ${code}`))));
  }));
}
function evo(method, pathname, payload = null) {
  const data = payload === null ? '' : ` --header 'Content-Type: application/json' --data-binary "$(printf %s ${q(Buffer.from(JSON.stringify(payload)).toString('base64'))} | base64 -d)"`;
  return ['set -eu', `k=$(docker inspect ${q(CONTAINER)} --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^AUTHENTICATION_API_KEY=//p' | head -n 1)`,
    'test -n "$k"', `curl --fail-with-body -sS --request ${q(method)} --header "apikey: $k"${data} ${q(`http://127.0.0.1:8080${pathname}`)}`].join('; ');
}
const relayStats = ['set -eu', "s=$(grep -h '^SYNC_SECRET=' /var/www/mdv-api/.env | head -n 1 | cut -d= -f2- | tr -d '\"\\r')",
  'curl -sS --max-time 10 -H "x-sync-key: $s" http://127.0.0.1:4000/webhooks/evolution/whatsapp/stats || curl -sS --max-time 10 -H "x-sync-key: $s" https://api.xiaomipetrolina.com.br/webhooks/evolution/whatsapp/stats'].join('; ');
const settingsOf = (p) => { const s = Array.isArray(p) ? p[0] : p; return s?.settings && typeof s.settings === 'object' ? s.settings : s; };
const WRITABLE = ['rejectCall', 'msgCall', 'groupsIgnore', 'alwaysOnline', 'readMessages', 'readStatus', 'syncFullHistory', 'wavoipToken'];

async function main() {
  if (APPLY && REVERT) throw new Error('Use --apply OU --revert.');
  const conn = new Client();
  await new Promise((resolve, reject) => conn.once('ready', resolve).once('error', reject).connect(getVpsSshConfig()));
  try {
    const current = settingsOf(JSON.parse(await run(conn, evo('GET', `/settings/find/${encodeURIComponent(INSTANCE)}`))));
    const hook = JSON.parse(await run(conn, evo('GET', `/webhook/find/${encodeURIComponent(INSTANCE)}`)));
    let stats = {}; try { stats = JSON.parse(await run(conn, relayStats)); } catch {}
    const checks = { webhookNoRelay: hook?.url === RELAY_URL && hook?.enabled === true, relayComClara: stats?.groupHandler === true };
    const report = { instance: INSTANCE, groupsIgnoreAntes: current.groupsIgnore === true, checks, relayGroups: stats?.groups ?? null };
    if (APPLY && !(checks.webhookNoRelay && checks.relayComClara)) throw new Error(`Não liguei: ${JSON.stringify(checks)} (publique a API com --clara-only e confira o webhook).`);
    if (APPLY || REVERT) {
      const desired = {}; for (const k of WRITABLE) if (Object.prototype.hasOwnProperty.call(current, k)) desired[k] = current[k];
      desired.groupsIgnore = REVERT;
      await run(conn, evo('POST', `/settings/set/${encodeURIComponent(INSTANCE)}`, desired));
      const after = settingsOf(JSON.parse(await run(conn, evo('GET', `/settings/find/${encodeURIComponent(INSTANCE)}`))));
      report.groupsIgnoreDepois = after.groupsIgnore === true;
      for (const k of WRITABLE) if (k !== 'groupsIgnore' && JSON.stringify(after[k]) !== JSON.stringify(current[k])) throw new Error(`A Evolution mudou ${k}; confira.`);
      if (report.groupsIgnoreDepois !== REVERT) throw new Error('groupsIgnore não ficou como pedido.');
    }
    console.log(JSON.stringify(report, null, 2));
  } finally { conn.end(); }
}

if (require.main === module) main().catch((error) => { console.error(error.message); process.exit(1); });
module.exports = { RELAY_URL, WRITABLE };
