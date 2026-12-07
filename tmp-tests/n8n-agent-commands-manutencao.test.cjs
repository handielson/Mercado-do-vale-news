// agent-commands-v4: "agentes manutencao ..." passa no nó do n8n e bate com a API (bot-monitor-manutencao-v1).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const v2 = require('../scripts/n8n-agent-commands-short.cjs');
const v3 = require('../scripts/n8n-agent-commands-ajustar.cjs');
const m = require('../scripts/n8n-agent-commands-manutencao.cjs');
const { parseAgentCommand } = require('../services/botMonitorApi.cjs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;

const V1 = "const source = {};\nconst agentMatchV1 = String(source.conversation || source.text || '').trim().match(/^agentes?(?:\\s+(?:status|pausar|reativar|rodar|aprovar|recusar|ajuda)(?:\\s+[\\s\\S]{1,80})?)?\\s*$/i);\nreturn [];";
const casar = (code) => {
  const line = code.split('\n').filter((l) => /agentTextV2|^\s+\|\| agentTextV2/.test(l)).join('\n');
  return new Function('source', `${line}\nreturn Boolean(agentMatchV1);`);
};
const FRASES = ['agentes manutencao n8n 2 teste', 'Agentes manutenção n8n 10 Deploy do workflow', 'agentes manutencao fim n8n', 'agentes manutencao',
  'agentes ajustar 183: calcule a parcela de 6x', '17 aprovar', 'agentes aprovar 17', 'agentes', 'agentes pausar alertas',
  'manutencao n8n 10', 'a manutenção do n8n acabou?', 'Boa tarde', 'agentes vendem muito?'];

test('v4 em cima da v3: o n8n reconhece "agentes manutencao" e o mesmo que a API', () => {
  const code = m.patchComando(v3.patchComando(v2.patchComando(V1)));
  assert.match(code, /agent-commands-v4/);
  const match = casar(code);
  for (const t of FRASES) assert.equal(match({ conversation: t }), Boolean(parseAgentCommand(t)), t);
  assert.equal(match({ conversation: 'agentes manutencao n8n 2 teste' }), true);
  assert.equal(m.patchComando(code), code, 'idempotente');
  assert.throws(() => m.patchComando(v2.patchComando(V1)), /publique a v3 antes/);
});

test('snapshot do n8n: só o Comando Admin muda', { skip: !snapshot && 'sem snapshot do n8n' }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  assert.deepEqual(m.patchWorkflow(after), after);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.NODE]);
  const match = casar(after.nodes.find((n) => n.name === m.NODE).parameters.jsCode);
  for (const t of FRASES) assert.equal(match({ conversation: t }), Boolean(parseAgentCommand(t)), t);
});
