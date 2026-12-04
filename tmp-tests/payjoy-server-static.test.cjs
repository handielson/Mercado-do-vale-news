const assert = require('node:assert/strict');
const fs = require('node:fs');

const server = fs.readFileSync('vps_server.cjs', 'utf8');
assert.match(server, /payjoy_analysis_url: \(v\) => normalizePayJoyAnalysisUrl\(v\)/);
assert.match(server, /url\.protocol !== 'https:' \|\| !\/\(\^\|\\\.\)payjoy\\\.com\$\/i\.test\(url\.hostname\)/);
assert.match(server, /fastify\.get\('\/n8n-bot\/payjoy\/config', \{ preHandler: requireSyncKey \}/);
assert.match(server, /fastify\.post\('\/n8n-bot\/payjoy\/followups\/schedule', \{ preHandler: requireSyncKey \}/);
assert.match(server, /const delayMinutes = kind === 'analysis_check' \? 30 : 15 \* 24 \* 60/);
// v1.2.964 (regra do dono 04/12): lembretes da PayJoy em linhas curtas, sem parágrafo.
assert.ok(server.includes("analysis_check: 'Oi! 😊\\nConseguiu fazer a análise da PayJoy?\\nSe já apareceu o resultado, me conta por aqui.\\nTe ajudo a seguir com a compra.',"));
assert.ok(server.includes("retry_check: 'Oi! 😊\\nPassando para saber se já dá para fazer uma nova análise pela PayJoy.\\nQue tal tentar novamente?\\nQuem sabe dessa vez dá certo! 🤞📱',"));
assert.doesNotMatch(server, /me conte por aqui que ajudo você a dar sequência/);
assert.match(server, /followup_kind IN \('analysis_check','retry_check'\)/);
assert.match(server, /human_handoff_active/);
assert.match(server, /jobs\.followup_kind='phone_catalog' OR later\.direction='inbound'/);
assert.match(server, /isAutoresponderStoreInHumanHours\(await getCachedAutoresponderStoreStatus\(\)\)/);
assert.match(server, /store_maps_url: storeAddress \?/);
console.log('PayJoy server contract checks passed');
