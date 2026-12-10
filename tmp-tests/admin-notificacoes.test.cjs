'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdminNotifications, linkDo, partes } = require('../services/adminNotifications.cjs');
const { patch } = require('../scripts/deploy-admin-notificacoes.cjs');

test('admin-notificacoes-v1: título, prévia e link saem do texto do aviso', () => {
  const t = '🚨 *URGENTE: cancele a nota 000929 à mão*\nNota 000929 · pedido 587\nPrazo: até 10/12 23:21\n----------------------------';
  assert.deepEqual(partes(t), { titulo: '🚨 URGENTE: cancele a nota 000929 à mão', previa: 'Nota 000929 · pedido 587\nPrazo: até 10/12 23:21' });
  assert.equal(linkDo('Entre de novo em: servidor.mercadodovale.com.br/bling.html'), 'https://servidor.mercadodovale.com.br/bling.html');
  assert.equal(linkDo('🔗 https://produto.mercadolivre.com.br/MLB-1, veja'), 'https://produto.mercadolivre.com.br/MLB-1');
  assert.equal(linkDo('sem link'), 'https://servidor.mercadodovale.com.br/agentes.html');
});

test('admin-notificacoes-v1: guarda só Precisa/Resultados que foram enviados, sem mudar o envio', async () => {
  const sql = [];
  const pool = { query: async (q, p) => { sql.push([q, p]); return [/^SELECT setor, COUNT/.test(q) ? [{ setor: 'precisa', n: 2 }] : [], {}]; } };
  const rotas = {};
  const fastify = { get: (u, o, h) => { rotas[`GET ${u}`] = o; }, post: (u, o, h) => { rotas[`POST ${u}`] = o; } };
  const api = { alert: async (b) => (b.text === 'repetido' ? { ok: true, skipped: 'repetido', sent: 0 } : { ok: true, sent: 1 }) };
  const req = () => {};
  createAdminNotifications({ pool }).install(fastify, { botMonitorApi: api, requireAdmin: req });
  assert.equal(rotas['GET /admin/notificacoes'].preHandler, req, 'só admin');
  assert.deepEqual(await api.alert({ text: '📥 Proposta #1\nfaltam fotos', grupo: 'precisa' }), { ok: true, sent: 1 });
  await api.alert({ text: 'venda', grupo: 'marketplaces' });
  await api.alert({ text: 'repetido', grupo: 'precisa' });
  await new Promise((r) => setImmediate(r));
  const ins = sql.filter(([q]) => /^INSERT/.test(q));
  assert.equal(ins.length, 1); assert.equal(ins[0][1][0], 'precisa'); assert.equal(ins[0][1][1], '📥 Proposta #1');
  const lista = await createAdminNotifications({ pool }).listar({ aba: 'precisa' });
  assert.deepEqual(lista.naoLidas, { precisa: 2, resultados: 0 });
  assert.ok(!sql.some(([q]) => /SELECT \*/.test(q)));
});

test('admin-notificacoes-v1: patch uma vez', () => {
  const src = 'const botMonitorApiVps = 1;\nasync function requireAdminBearerToken(r) {}\n// combos-auto-v1: Cora dos Combos\n';
  const p = patch(src); assert.match(p, /admin-notificacoes-v1[\s\S]*combos-auto-v1/); assert.equal(patch(p), p);
});
