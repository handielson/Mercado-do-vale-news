// store-address-always-v1: teste focado com a ENTRADA REAL da execução 78848 (Vanusa, 01/12 ~14:24).
// Exige MDV_N8N_SALES_SNAPSHOT (fluxo de produção antes do patch) e MDV_N8N_EXEC_VANUSA (execution_data 78848).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const parse = require('./n8n-flatted-parse.cjs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-store-address-always.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_VANUSA: exec } = process.env;
const skip = !(snapshot && exec) && 'sem snapshot/execução real';

test('execução real 78848: antes "vou confirmar" a localização; depois endereço real + Maps, resto igual', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const rd = parse(fs.readFileSync(exec, 'utf8')).resultData.runData;
  const old = runNode(before, m.NODE, rd).map((i) => i.message);
  assert.match(old.join(' '), /localização da loja, vou confirmar/);
  const now = runNode(after, m.NODE, rd);
  const msgs = now.map((i) => i.message);
  assert.doesNotMatch(msgs.join(' '), /vou confirmar|posso confirmar/i);
  const settings = rd['Vendas - Buscar Configuracoes Loja'][0].data.main[0][0].json;
  assert.match(msgs[1], new RegExp('^📍 Nosso endereço: .*' + settings.address_number));
  assert.match(msgs[2], /^📍 Localização da loja: https:\/\/www\.google\.com\/maps\/search\//);
  assert.equal(msgs[0], old[0].replace(/\s*Sobre a localização da loja, vou confirmar essa informação para você\.$/, ''));
  assert.equal(now[0].replyToWaMessageId, runNode(before, m.NODE, rd)[0].replyToWaMessageId, 'marcação igual');
});

test('só o nó Dividir mensagens muda; connections iguais; idempotente', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  assert.deepEqual(after.nodes.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before.nodes[i])).map((n) => n.name), [m.NODE]);
  assert.deepEqual(after.connections, before.connections);
  assert.deepEqual(m.patchWorkflow(after), after);
});
