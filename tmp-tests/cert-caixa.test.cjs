'use strict';
// cert-caixa-v1: número da caixa escrito no Bling; a linha nunca some; Anatel conferida na base oficial.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { certsDoTexto, comCertificacao, soCertificacao, createPreCadastro } = require('../services/preCadastroBling.cjs');
const { createCertificacao } = require('../services/agentMercadoLivreCertificacao.cjs');

test('lê Inmetro e Anatel escritos de vários jeitos', () => {
  const c = certsDoTexto('<p>Fone</p><p>Inmetro: 012345/2022</p><br>ANATEL nº 12345 20 01234<br>Registro Inmetro 004387 / 2019<br>Anatel: 1234-06-5678');
  assert.deepEqual(c.anatel, ['12345-20-01234', '1234-06-5678']);
  assert.deepEqual(c.inmetro, ['012345/2022', '004387/2019']);
  assert.deepEqual(certsDoTexto('Fone bluetooth 5.3 com 300mAh').anatel, []);
});
test('a descrição nova não apaga a linha da caixa; descrição só com a linha conta como vazia', () => {
  assert.match(comCertificacao('Descrição nova da Débora', 'Inmetro: 012345/2022'), /Débora\n\nInmetro: 012345\/2022$/);
  assert.equal(comCertificacao('Nova\nInmetro: 012345/2022', 'Inmetro: 012345/2022'), 'Nova\nInmetro: 012345/2022');
  assert.equal(soCertificacao('<p>Inmetro: 012345/2022</p>'), true);
  assert.equal(soCertificacao('Fone bom<br>Inmetro 0123/2022'), false);
});
test('modo certificacao lê os números do Bling e o backup mantém a linha', async () => {
  const puts = [];
  const bling = { get: async (u) => (/^produtos\?/.test(u) ? { status: 200, json: { data: [{ id: 9, codigo: 'X1' }] } } : { status: 200, json: { data: { id: 9, situacao: 'A', descricaoCurta: 'Inmetro: 012345/2022', observacoes: 'Anatel 12345-20-01234' } } }),
    put: async (p, b) => { puts.push(b); return { status: 200, json: {} }; } };
  const pool = { query: async (sql) => /bling_id/.test(sql) ? [[{ bling_id: 9 }]] : [[]] };
  const api = createPreCadastro({ pool, bling, logger: { info() {} }, pausaMs: 0 });
  const r = await api.preCadastro({ modo: 'certificacao', skus: ['X1'] });
  assert.deepEqual([r.itens[0]?.anatel, r.itens[0]?.inmetro], [['12345-20-01234'], ['012345/2022']]);
  await api.preCadastro({ modo: 'backup', itens: [{ sku: 'X1', descricao: 'Descrição completa da Débora '.repeat(5) }] });
  assert.match(puts[0]?.descricaoCurta || '', /Inmetro: 012345\/2022$/);
});
test('Anatel: confere na base oficial pelo número', async () => {
  const f = path.join(os.tmpdir(), `anatel-${process.pid}.csv`);
  fs.writeFileSync(f, '﻿Data da Homologação;Número de Homologação;Nome do Solicitante;CNPJ;C;D;V;CS;SC;CR;Situação do Requerimento;Nome do Fabricante;Modelo;Nome Comercial;Categoria do Produto;Tipo do Produto\n'
    + '04/09/2017;123452001234;KAIDI;1;C;d;;;;;Homologação Emitida;Kaidi;KD-750;KD-750;;Fone\n');
  const api = createCertificacao({ pool: { query: async () => [[]] }, anatelCsv: f });
  const r = await api.anatel({ numero: '12345-20-01234' });
  assert.equal(r.achou, true); assert.equal(r.registros[0].modelo, 'KD-750'); assert.equal(r.registros[0].situacao, 'Homologação Emitida'); assert.match(r.fonte, /^https:\/\/dados\.gov\.br/);
  assert.equal((await api.anatel({ numero: '11111-20-01234' })).achou, false);
  await assert.rejects(api.anatel({ numero: '123' }), /12 dígitos/);
  fs.unlinkSync(f);
});

test('cert-caixa-v2: com ou sem "/" e "-", e o número na linha de baixo', () => {
  const casos = [['Anatel 123452001234', ['12345-20-01234'], []], ['Anatel: 12345/20/01234', ['12345-20-01234'], []], ['ANATEL\n123452001234', ['12345-20-01234'], []],
    ['Inmetro 0123452022', [], ['012345/2022']], ['Inmetro 12345 2022', [], ['012345/2022']], ['<p>Inmetro:</p><p>004387-2019</p>', [], ['004387/2019']],
    ['Anatel: 07010-21-10561 12V 1A', ['07010-21-10561'], []], ['Homologação ANATEL: A422-C0294 (Similar)', [], []]];
  for (const [t, a, i] of casos) { const c = certsDoTexto(t); assert.deepEqual([c.anatel, c.inmetro], [a, i], t); }
  assert.match(comCertificacao('Texto novo', '<p>Inmetro:</p><p>0043872019</p>'), /Inmetro: 0043872019$/);
});
