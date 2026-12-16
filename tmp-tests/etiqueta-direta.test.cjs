'use strict';
// etiqueta-direta-v1 + rolo-painel-v1 (dono, 16/12/2026): "quero que imprima e fecha, acho até que não precisa abrir, só mandar o comando e
// seguir com o cadastro" e "a contagem das etiquetas se perdeu? já estávamos com ela ativa" (a contagem é a do Edu, no painel).
process.env.MDV_TESTE = '1';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { createEntradaConferencia } = require('../services/entradaConferenciaServer.cjs');

function montar(fetchFn) {
  const sqls = [];
  const pool = { query: async (sql, args) => { sqls.push({ sql, args }); return [[]]; } };
  const api = createEntradaConferencia({ pool, bling: { get: async () => ({ status: 200, json: { data: [] } }), put() {} }, manualCost: {}, logger: { error() {} }, pausaMs: 0, fetchFn });
  return { api, sqls };
}
test('rolo: lê a contagem do Edu no painel (com a chave do monitor) e não a tabela local', async () => {
  process.env.MDV_MONITOR_KEY = 'k'; const chamadas = [];
  const { api, sqls } = montar(async (u, o) => { chamadas.push({ u, o }); return { ok: true, json: async () => ({ capacidade: 320, usadas: 162, restantes: 158, padrao: 320, nivel: 'ok', trocadoEm: 1796305200000 }) }; });
  const r = await api.rolo({});
  assert.equal(r.conhecido, true); assert.equal(r.restantes, 158); assert.equal(r.fonte, 'painel');
  assert.match(chamadas[0].u, /\/api\/agente\/rolo-p50$/); assert.equal(chamadas[0].o.headers['x-agent-key'], 'k');
  assert.equal(sqls.length, 0);
});
test('"Troquei o rolo" troca no painel; painel fora = tabela local de reserva', async () => {
  process.env.MDV_MONITOR_KEY = 'k'; const chamadas = [];
  const { api } = montar(async (u, o) => { chamadas.push({ u, o }); return { ok: true, json: async () => ({ capacidade: 300, usadas: 0, restantes: 300, padrao: 320 }) }; });
  const r = await api.trocarRolo({ capacidade: 300 }, 'Handielson');
  assert.equal(r.restantes, 300); assert.match(chamadas[0].u, /\/api\/agente\/rolo-p50\/trocar$/); assert.equal(JSON.parse(chamadas[0].o.body).capacidade, 300);
  const fora = montar(async () => { throw new Error('fora'); });
  assert.deepEqual(await fora.api.rolo({}), { printer: 'P50 Printer', conhecido: false, padrao: 320 });
  delete process.env.MDV_MONITOR_KEY;
});
test('Entrada manda as etiquetas direto para a P50, sem abrir a janela', () => {
  const s = fs.readFileSync('components/entrada/ConferenciaBlingPanel.tsx', 'utf8');
  const m = fs.readFileSync('components/products/LabelPrintModal.tsx', 'utf8');
  assert.match(m, /export async function imprimirEtiquetaDireto\(product: Product, copias: number\)/);
  assert.match(s, /await imprimirEtiquetaDireto\(x\.product, x\.copias\)/);
  assert.ok(!/setFila\(/.test(s), 'a fila que abria a janela de etiqueta não volta');
  assert.match(s, /Imprimir agora \(/, 'sem rolo suficiente: botão "Imprimir agora" na própria tela');
  const conf = s.slice(s.indexOf('const imprimirConferindo'), s.indexOf('const trocarRolo'));
  assert.ok(!/setEtiqueta\(/.test(conf), 'a conferência não abre a janela');
});
