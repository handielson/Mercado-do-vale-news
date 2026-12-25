'use strict';
// agent-ml-certificacao-v1 / agent-ml-avisos-v1 (09/12/2026): prova das regras.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createCertificacao } = require(path.join(__dirname, '..', 'services', 'agentMercadoLivreCertificacao.cjs'));

function poolFake(specs) {
  const q = [];
  return { q, query: async (sql, params) => { q.push({ sql, params }); if (/SELECT id, specs/.test(sql)) return [[{ id: 'p1', specs: JSON.stringify(specs) }]]; if (/user_id/.test(sql)) return [[{ user_id: '123' }]]; return [{ affectedRows: 1 }]; } };
}
test('grava número com fonte; recusa sem fonte, número ruim e troca sem o dono', async () => {
  const pool = poolFake({ cor: 'Preto' });
  const api = createCertificacao({ pool, request: async () => ({}) });
  const r = await api.gravar({ productId: 'p1', orgao: 'anatel', numero: '12345-21-01234', fonte: 'https://sistemas.anatel.gov.br/sch/x' });
  assert.equal(r.ok, true);
  const up = pool.q.find((x) => /UPDATE products/.test(x.sql));
  assert.equal(up.params[0], '$.certificacoes.anatel');
  assert.equal(JSON.parse(up.params[1]).numero, '12345-21-01234');
  await assert.rejects(api.gravar({ productId: 'p1', orgao: 'anatel', numero: '12345', fonte: 'http://x' }), /fonte/);
  await assert.rejects(api.gravar({ productId: 'p1', orgao: 'anatel', numero: 'abc', fonte: 'https://x.com' }), /inválido/);
  await assert.rejects(api.gravar({ productId: 'p1', orgao: 'xyz', numero: '12345', fonte: 'https://x.com' }), /Órgão/);
  const api2 = createCertificacao({ pool: poolFake({ certificacoes: { anatel: { numero: '99999-00-00000' } } }), request: async () => ({}) });
  await assert.rejects(api2.gravar({ productId: 'p1', orgao: 'anatel', numero: '12345-21-01234', fonte: 'https://x.com' }), /só o dono/);
  assert.equal((await api2.gravar({ productId: 'p1', orgao: 'anatel', numero: '99999-00-00000', fonte: 'https://x.com' })).igual, true);
});
test('avisos: só o que precisa de correção (sem estoque, pausado pelo vendedor e baixando foto ficam fora)', async () => {
  const itens = { A: { id: 'A', status: 'paused', sub_status: ['waiting_for_patch'], title: 'Controle', attributes: [{ id: 'SELLER_SKU', value_name: 'FBG' }] },
    B: { id: 'B', status: 'paused', sub_status: ['out_of_stock'] }, C: { id: 'C', status: 'paused', sub_status: ['paused_by_seller', 'out_of_stock'] },
    D: { id: 'D', status: 'under_review', sub_status: [], title: 'Fone' }, E: { id: 'E', status: 'paused', sub_status: ['picture_download_pending'] } };
  const request = async (r) => {
    if (/items\/search/.test(r)) return { results: /status=paused/.test(r) ? ['A', 'B', 'C', 'E'] : /under_review/.test(r) ? ['D'] : [] };
    if (/moderations/.test(r)) return { infractions: [{ reason: 'Logo de marca na foto' }] };
    const id = r.split('/items/')[1]; return itens[id];
  };
  const api = createCertificacao({ pool: poolFake({}), request });
  const v = await api.avisos();
  assert.deepEqual(v.itens.map((x) => x.itemId).sort(), ['A', 'D']);
  assert.equal(v.itens.find((x) => x.itemId === 'A').sku, 'FBG');
  assert.match(v.itens.find((x) => x.itemId === 'A').motivo, /Logo/);
});

// ml-anatel-digitos-v1 (25/12/2026, #1436)
test('Anatel vai para o ML só com dígitos; o resto não muda', () => {
  const { atributosParaMl } = require('../services/agentMercadoLivreDraft.cjs');
  assert.deepEqual(atributosParaMl([{ id: 'ANATEL_HOMOLOGATION_NUMBER', value_name: '07723-22-13363' }, { id: 'MODEL', value_name: 'CA15-2' }]),
    [{ id: 'ANATEL_HOMOLOGATION_NUMBER', value_name: '077232213363' }, { id: 'MODEL', value_name: 'CA15-2' }]);
  assert.match(require('node:fs').readFileSync('services/agentMercadoLivrePublish.cjs', 'utf8'), /atributosParaMl\(p\.attributes\)/);
});
