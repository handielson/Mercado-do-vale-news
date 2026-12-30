'use strict';
// regex-limpa-v1 e memoria-citada-v1 (30/12/2026). A primeira parte vale para qualquer candidato, inclusive os futuros.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { acharRegexQuebrada, assertRegexLimpa } = require('../scripts/lib/n8n-regex-limpa.cjs');
const { patchWorkflow, NODES, MARK, memoriaCitada, memoriaConfere } = require('../scripts/n8n-regex-memoria.cjs');
const { assertParidadeCanais } = require('../scripts/lib/n8n-paridade-canais.cjs');
const { produto, LINHAS, conversa, pede, escolhe } = require('./n8n-conversa-fixture.cjs');
const file = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !file && 'sem snapshot do n8n';
const no = (jsCode) => ({ nodes: [{ name: 'X', parameters: { jsCode } }] });

test('a trava acha barra perdida e caractere de controle, e aceita regex certa', () => {
  for (const ruim of ['const a = /\bfoto\b/.test(t);', 't.match(/(d{2,4})gb/);', 't.replace(/s+/g, " ");', 'id.replace(/D/g, "");', 't.match(/\\b(\\d)s*tb/);', 'x = "\u0007";'])
    assert.throws(() => assertRegexLimpa(no(ruim)), /Regex quebrada/, JSON.stringify(ruim));
  for (const boa of ['/\\b(\\d{2,4})\\s*gb\\b/.test(t);', "/^(?:s+|sim+)$/.test(t);", 't.replace(/\\s+/g, " ");', 'id.replace(/\\D/g, "");', "u.match(/^https:\\/\\/x\\.com\\/images\\//);", 'const s = "linha\\tcom tab";\tx();'])
    assert.deepEqual(acharRegexQuebrada(no(boa)), [], boa);
  assert.match(fs.readFileSync(require.resolve('../scripts/deploy-n8n-meta-attendance.cjs'), 'utf8'), /assertParidadeCanais\(next\);assertRegexLimpa\(next\);/);
});
test('lê a memória e mais nada', () => {
  const le = (t, c = []) => { const r = memoriaCitada(t, c); return r && [r.ram, r.sto]; };
  for (const [t, r] of [['128', [0, 128]], ['128 gb', [0, 128]], ['128GB', [0, 128]], ['8/256', [8, 256]], ['8GB/256GB', [8, 256]], ['8 e 256', [8, 256]], ['o de 256', [0, 256]], ['Quero o de 256gb', [0, 256]], ['1 tb', [0, 1024]], ['12 gb', [12, 0]], ['de 8 de ram e 256', [8, 256]], ['tem de 256?', [0, 256]], ['não, o de 256', [0, 256]]])
    assert.deepEqual(le(t), r, t);
  for (const t of ['2', '26', '17', '128 reais', 'R$ 128', '10x de 128', 'quero 2', '2 de 128', 'rua 256', 'casa 128', 'poco x7 256', 'foto do de 256', 'mais barato de 128', '56310-150', 'sim', '4g', '1 e 2', 'até 512']) assert.equal(le(t), null, t);
  assert.deepEqual(le('redmi note 17 256', ['redmi', 'note', '17']), [0, 256]);
  assert.equal(memoriaConfere({ ram: 0, sto: 128 }, '6GB/128GB'), true); assert.equal(memoriaConfere({ ram: 12, sto: 0 }, '8GB/512GB'), false); assert.equal(memoriaConfere({ ram: 0, sto: 1024 }, '16GB/1TB'), true);
});

const L = [...LINHAS, produto('n17b', 'Redmi Note 17', 'Xiaomi', 8, 256, 'Azul', 169900, 1), produto('n17c', 'Redmi Note 17', 'Xiaomi', 12, 512, 'Preto', 219900, 1)];
test('nós reais', { skip }, async (t) => {
  const antes = JSON.parse(fs.readFileSync(file, 'utf8')); const w = patchWorkflow(antes);
  assert.deepEqual(patchWorkflow(w), w); assert.deepEqual(w.connections, antes.connections); assertParidadeCanais(w); assertRegexLimpa(w);
  assert.ok(w.nodes.find((x) => x.name === NODES[1]).parameters.jsCode.includes(MARK));
  const abre = async (meta, etapa) => { const c = conversa(w, { meta, linhas: L }); const a = await c.diz('modelos da xiaomi', pede('Xiaomi')); // 3 = Note 17 6/128, 4 = 8/256, 5 = 12/512
    assert.deepEqual(a.estado.options.map((o) => o.memory), ['8GB/256GB', '8GB/256GB', '6GB/128GB', '8GB/256GB', '12GB/512GB']); if (etapa) await c.diz('3', escolhe(3)); return c; };
  for (const meta of [false, true]) await t.test((meta ? 'Meta' : 'WhatsApp') + ': memória leva à opção certa', async () => {
    for (const [x, memoria] of [['128', '6GB/128GB'], ['128 gb', '6GB/128GB'], ['6/128', '6GB/128GB'], ['8/256', '8GB/256GB'], ['o de 256', '8GB/256GB'], ['256', '8GB/256GB'], ['não, o de 256', '8GB/256GB'], ['quero o de 512gb', '12GB/512GB']])
      for (const acao of ['indefinido', 'nova_busca', 'pergunta_sobre_item']) {
        const c = await abre(meta, true); const r = await c.diz(x, { intencao: 'vendas_produtos', salesFlowAction: acao }); const st = c.sd.salesPostList['teste@s.whatsapp.net'];
        assert.equal(st.orderDraft?.name + ' ' + st.orderDraft?.memory, 'Redmi Note 17 ' + memoria, x); assert.match(r.msgs.join('\n'), new RegExp('Redmi Note 17\\* · ' + memoria), x);
      }
    // logo depois da lista: só escolhe quando há uma opção com a memória
    const u = await abre(meta); await u.diz('o de 512gb', {}); assert.equal(u.sd.salesPostList['teste@s.whatsapp.net'].orderDraft.memory, '12GB/512GB');
    const v = await abre(meta); const rv = await v.diz('256', {}); assert.doesNotMatch(rv.msgs.join('\n'), /Não encontrei esse número/); assert.equal(v.sd.salesPostList['teste@s.whatsapp.net'].orderDraft, undefined);
  });
  await t.test('número da opção, preço, quantidade e "outro" não viram memória', async () => {
    const c = await abre(false); await c.diz('2', {}); assert.equal(c.sd.salesPostList['teste@s.whatsapp.net'].selectedOptionNumber, 2);
    for (const x of ['128 reais', 'quero 2', '10x de 128', 'outro preto']) { const d = await abre(false, true); const r = await d.diz(x, {}); assert.equal(r.msgs.length, 0, x); assert.equal(d.sd.salesPostList['teste@s.whatsapp.net'].orderDraft.memory, '6GB/128GB', x); }
    const e = await abre(false, true); await e.diz('sim', {}); assert.equal(e.sd.salesPostList['teste@s.whatsapp.net'].step, 'awaiting_fulfillment');
  });
  await t.test('aparelho sem modelo no cadastro: "Note 80" e "Note 80S" não se juntam', async () => {
    const sem = (p) => ({ ...p, model_id: '', model_name: '' });
    const r = await conversa(w, { linhas: [...LINHAS.filter((p) => p.brand !== 'Realme'), sem(produto('n80', 'Note 80', 'Realme', 4, 128, 'Azul', 114900, 1)), sem(produto('n80s', 'Note 80S', 'Realme', 4, 128, 'Azul', 119900, 1))] }).diz('tem realme?', pede('Realme'));
    assert.equal(r.estado.options.length, 2);
  });
});
