'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { patchWorkflow, NODES, MARK, MARK_LISTA, ACTIONS, pedeListaCompleta } = require('../scripts/n8n-pos-lista-loop.cjs');
const code = `const allowedActions = new Set(${JSON.stringify([...ACTIONS, 'listar_catalogo', 'perguntar_esclarecimento'])});
const decision = $json.d;
const action = allowedActions.has(String(decision.acao || '')) ? String(decision.acao) : 'perguntar_esclarecimento';
return [{ json: {
    conversationAction: action,
    aiResponseGuidance: 'base',
    conversationDecision: decision,
} }];`;
const busca = `const rawText = $json.t; const SMARTPHONES_CATEGORY_ID = 'cat';
const preparedResultFamilyLineV1 = [{ json: { ...$json.o } }];
return preparedResultFamilyLineV1;`;
const base = () => ({ nodes: [{ name: NODES[0], parameters: { jsCode: code } }, { name: NODES[1], parameters: {} }, { name: NODES[2], parameters: { jsCode: busca } }], connections: {} });
const roda = (acao, volta) => new Function('$json', '$runIndex', patchWorkflow(base()).nodes[0].parameters.jsCode)({ d: { acao } }, volta)[0].json;

test('primeira volta segue igual; a segunda sai da pós-lista', () => {
  for (const a of ACTIONS) {
    assert.equal(roda(a, 0).conversationAction, a);
    assert.equal(roda(a, 0).aiResponseGuidance, 'base');
    const r = roda(a, 1);
    assert.equal(r.conversationAction, 'perguntar_esclarecimento');
    assert.equal(r.conversationDecision.motivo, MARK);
    assert.match(r.aiResponseGuidance, /histórico/);
  }
  assert.equal(roda('listar_catalogo', 1).conversationAction, 'listar_catalogo');
});
test('taxas uma vez, sem mudar a entrada e sem aplicar duas vezes', () => {
  const b = base(); const a = patchWorkflow(b);
  assert.equal(a.nodes[1].executeOnce, true);
  assert.equal(b.nodes[1].executeOnce, undefined);
  assert.deepEqual(patchWorkflow(a), a);
  assert.throws(() => patchWorkflow({ nodes: [b.nodes[1]] }), /nó/);
});
test('lista + marca em mensagens separadas = lista completa', () => {
  const xi = { requestedDeviceBrand: 'xiaomi', requestedDeviceBrandLabel: 'Xiaomi' };
  const caso = 'Quero receber a lista atualizada de celulares.\nQuais são os modelos da xiaomi você\nTem\n?';
  const sim = [caso, 'Tem samsung?\nMe manda a tabela', 'Bom dia\nqueria o catálogo\nxiaomi'];
  const nao = ['Quero a lista de celulares da Xiaomi', 'Oi\nquero a lista de celulares da xiaomi', 'Quais xiaomi vocês têm\n?', 'Me manda a lista\nsó xiaomi',
    'Lista de celulares\nredmi note 17', 'Lista de capinhas\nxiaomi', 'Me manda a lista\nxiaomi até 1000'];
  for (const t of sim) assert.equal(pedeListaCompleta(t, xi), true, t);
  for (const t of nao) assert.equal(pedeListaCompleta(t, xi), false, t);
  assert.equal(pedeListaCompleta(caso, {}), false);
  assert.equal(pedeListaCompleta(caso, { ...xi, specificDeviceModelRequest: true }), false);
  const js = patchWorkflow(base()).nodes[2].parameters.jsCode;
  assert.ok(js.includes(MARK_LISTA));
  const r = new Function('$json', js)({ t: caso, o: xi })[0].json;
  assert.equal(r.requestedDeviceBrand, ''); assert.equal(r.productSearchKind, 'categoria'); assert.equal(r.productCategoryId, 'cat');
  assert.equal(new Function('$json', js)({ t: 'tem xiaomi?', o: xi })[0].json.requestedDeviceBrand, 'xiaomi');
});
test('fluxo real: toda volta da pós-lista passa pelo nó protegido', { skip: !process.env.MDV_N8N_SALES_SNAPSHOT }, () => {
  const w = patchWorkflow(JSON.parse(fs.readFileSync(process.env.MDV_N8N_SALES_SNAPSHOT, 'utf8')));
  const saidas = w.connections['Vendas - Pos Lista resolvido?'].main[1].map((x) => x.node);
  assert.deepEqual(saidas, [NODES[0]]);
  const regras = w.nodes.find((n) => n.name === 'Switch Especialistas').parameters.rules.values;
  const alvo = w.connections['Switch Especialistas'].main;
  const voltam = regras.filter((_, i) => (alvo[i] || []).some((x) => x.node === 'Vendas - Buscar Configuracoes Loja')).map((r) => r.conditions.conditions[0].rightValue);
  assert.deepEqual([...voltam].sort(), [...ACTIONS].sort());
  const esclarecer = regras.findIndex((r) => r.conditions.conditions[0].rightValue === 'perguntar_esclarecimento');
  assert.equal(alvo[esclarecer][0].node, 'Agente Geral - Atendimento');
});
