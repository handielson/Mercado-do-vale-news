// agent-commands-v3: "agentes ajustar 183: <pedido>" passa no nó do n8n e bate com a API (bot-monitor-ajustar-v1).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const v2 = require('../scripts/n8n-agent-commands-short.cjs');
const m = require('../scripts/n8n-agent-commands-ajustar.cjs');
const { parseAgentCommand } = require('../services/botMonitorApi.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;

// sem o snapshot do n8n: a linha da v1 (a mesma que a v2 procura) passa pela v2 e pela v3
const V1 = "const source = {};\nconst agentMatchV1 = String(source.conversation || source.text || '').trim().match(/^agentes?(?:\\s+(?:status|pausar|reativar|rodar|aprovar|recusar|ajuda)(?:\\s+[\\s\\S]{1,80})?)?\\s*$/i);\nreturn [];";
const casar = (code) => {
  const line = code.split('\n').filter((l) => /agentTextV2|^\s+\|\| agentTextV2/.test(l)).join('\n');
  return new Function('source', `${line}\nreturn Boolean(agentMatchV1);`);
};
const FRASES = ['agentes ajustar 183: calcule a parcela de 6x', 'Agentes ajustar #183 - Troque para 6X', `agentes ajustar 183: ${'a'.repeat(450)}`,
  '17 aprovar', 'aprovar 17', 'agentes aprovar 17', '16 reprovar, motivo', '#16 recusa', 'agentes', 'agentes pausar alertas',
  '17', 'ajustar 183', 'Boa tarde', 'quero ajustar o pedido', 'agentes vendem muito?'];

test('v3 em cima da v2: o n8n reconhece "agentes ajustar" e o mesmo que a API', () => {
  const code = m.patchComando(v2.patchComando(V1));
  assert.match(code, /agent-commands-v3/);
  const match = casar(code);
  for (const t of FRASES) assert.equal(match({ conversation: t }), Boolean(parseAgentCommand(t)), t);
  assert.equal(m.patchComando(code), code, 'idempotente');
  assert.throws(() => m.patchComando(V1), /publique a v2 antes/);
});

test('snapshot do n8n: só o Comando Admin muda', { skip: !snapshot && 'sem snapshot do n8n' }, () => {
  const before = v2.patchWorkflow(JSON.parse(fs.readFileSync(snapshot, 'utf8')));
  const after = m.patchWorkflow(before);
  assert.deepEqual(m.patchWorkflow(after), after);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.NODE]);
  const match = casar(after.nodes.find((n) => n.name === m.NODE).parameters.jsCode);
  for (const t of FRASES) assert.equal(match({ conversation: t }), Boolean(parseAgentCommand(t)), t);
});
